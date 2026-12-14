import "server-only";
import { admin } from "@/lib/supabase/admin";
import { decrypt, encrypt } from "@/lib/crypto";

const META_GRAPH_VERSION = "v21.0";
const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
const DAILY_SYNC_MIN_INTERVAL_MS = 20 * 3_600_000;

export interface MetaAdConnectionRow {
  id: string;
  workspace_id: string;
  ad_account_id: string;
  account_name: string | null;
  access_token_enc: string;
  is_active: boolean;
  last_synced_at: string | null;
  last_error: string | null;
  created_at?: string;
  updated_at?: string;
}

/** Representação segura para UI/API: nunca expõe token bruto nem cifrado. */
export interface MetaAdConnectionPublic {
  id: string;
  workspace_id: string;
  ad_account_id: string;
  account_name: string | null;
  is_active: boolean;
  last_synced_at: string | null;
  last_error: string | null;
  updated_at: string | null;
  has_token: boolean;
}

export interface MetaAdInsightRow {
  workspace_id: string;
  date_start: string;
  campaign_id: string;
  campaign_name: string;
  adset_id: string;
  adset_name: string;
  spend: number;
  impressions: number;
  clicks: number;
  leads: number;
}

export interface MarketingGoalRow {
  id?: string;
  workspace_id: string;
  period_start: string;
  period_end: string;
  target_leads: number | null;
  target_qualified: number | null;
  target_meetings: number | null;
  target_won: number | null;
  updated_at?: string | null;
}

export interface CampaignRoiRow {
  campaign_id: string;
  campaign_name: string;
  spend: number;
  impressions: number;
  clicks: number;
  meta_leads: number;
  crm_leads: number;
  effective_leads: number;
  qualified: number;
  meetings: number;
  cpl: number | null;
  cost_per_qualified: number | null;
  cost_per_meeting: number | null;
}

export interface MarketingGoalProgress {
  metric: "leads" | "qualified" | "meetings" | "won";
  label: string;
  actual: number;
  target: number | null;
  pct: number | null;
  achieved: boolean;
}

export interface CampaignRoiSummary {
  campaigns: CampaignRoiRow[];
  totals: {
    spend: number;
    impressions: number;
    clicks: number;
    meta_leads: number;
    crm_leads: number;
    effective_leads: number;
    qualified: number;
    meetings: number;
    cpl: number | null;
    cost_per_qualified: number | null;
    cost_per_meeting: number | null;
  };
  goalProgress: MarketingGoalProgress[];
}

export interface MetaAdsDashboardData {
  migrationReady: boolean;
  connection: MetaAdConnectionPublic | null;
  goal: MarketingGoalRow | null;
  summary: CampaignRoiSummary;
}

export interface SyncWorkspaceResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  syncedRows: number;
  error?: string;
}

export interface DailyMetaAdsSyncResult {
  ran: boolean;
  reason?: string;
  workspaces: number;
  syncedRows: number;
  errors: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Detecta erro de tabela/coluna ausente antes da aplicação da migration 0038. */
export function isMissingMetaAdsSchemaError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string; details?: string };
  if (e.code === "42P01" || e.code === "42703" || e.code === "PGRST204" || e.code === "PGRST205") {
    return true;
  }
  const msg = `${e.message ?? ""} ${e.details ?? ""}`;
  return (
    /(meta_ad_connections|meta_ad_insights_daily|marketing_goals|utm_source|utm_medium|utm_campaign|utm_content|ad_id)/i.test(
      msg,
    ) && /(does not exist|schema cache|Could not find)/i.test(msg)
  );
}

/** Remove qualquer ocorrência do segredo/token de mensagens de erro ou log. */
export function redactSecret(text: string, secret?: string | null): string {
  let out = String(text || "");
  if (secret && secret.length >= 6) {
    out = out.split(secret).join("[REDACTED]");
  }
  out = out.replace(/access_token=[^&\s"']+/gi, "access_token=[REDACTED]");
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]");
  return out;
}

/** Normaliza ID da conta de anúncios da Meta (`123456` -> `act_123456`). */
export function normalizeAdAccountId(raw: string): string {
  const clean = String(raw || "").trim();
  const withoutPrefix = clean.replace(/^act_/i, "");
  if (!/^\d{4,30}$/.test(withoutPrefix)) {
    throw new Error("ID da conta de anúncios inválido. Use apenas dígitos ou o formato act_123456789.");
  }
  return `act_${withoutPrefix}`;
}

/** Criptografa o token do Business Manager com `crypto.ts`. */
export function encryptMetaAdsToken(plainToken: string): string {
  const clean = String(plainToken || "").trim();
  if (clean.length < 16) {
    throw new Error("Token de sistema do Business Manager inválido.");
  }
  return encrypt(clean);
}

/** Remove `access_token_enc` antes de devolver metadados da conexão à UI/API. */
export function sanitizeConnectionPublic(
  row: Partial<MetaAdConnectionRow> | null | undefined,
): MetaAdConnectionPublic | null {
  if (!row || !row.id || !row.workspace_id || !row.ad_account_id) return null;
  return {
    id: String(row.id),
    workspace_id: String(row.workspace_id),
    ad_account_id: String(row.ad_account_id),
    account_name: row.account_name ? String(row.account_name) : null,
    is_active: row.is_active !== false,
    last_synced_at: row.last_synced_at ? String(row.last_synced_at) : null,
    last_error: row.last_error ? redactSecret(String(row.last_error)) : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
    has_token: Boolean(row.access_token_enc ?? true),
  };
}

export function normalizeUtmKey(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

/** Extrai contagem de leads do array `actions` da Marketing API sem duplicar categorias. */
export function extractMetaLeadsFromActions(
  actions: Array<{ action_type?: string; value?: string | number }> | null | undefined,
): number {
  if (!Array.isArray(actions) || actions.length === 0) return 0;
  const priority = [
    "lead",
    "onsite_conversion.lead_grouped",
    "offsite_conversion.fb_pixel_lead",
    "leadgen_grouped",
  ];
  for (const actionType of priority) {
    const found = actions.find((a) => a.action_type === actionType);
    if (found) {
      const n = Number(found.value);
      if (Number.isFinite(n) && n >= 0) return Math.round(n);
    }
  }
  return 0;
}

export interface AttributedContactInput {
  id: string;
  workspace_id: string;
  utm_campaign?: string | null;
  fields?: Record<string, unknown> | null;
}

/**
 * Agrupa leads, qualificados e reuniões por `utm_campaign` estritamente dentro de um workspace.
 * Usa `utm_campaign` (coluna 0038) com fallback seguro para `fields.utm_campaign`.
 */
export function buildUtmAttributionCounts(
  workspaceId: string,
  contacts: AttributedContactInput[],
  qualifiedContactIds: Set<string>,
  meetingsByContactId: Map<string, number>,
): {
  leadsByCampaign: Record<string, number>;
  qualifiedByCampaign: Record<string, number>;
  meetingsByCampaign: Record<string, number>;
} {
  const leadsByCampaign: Record<string, number> = {};
  const qualifiedByCampaign: Record<string, number> = {};
  const meetingsByCampaign: Record<string, number> = {};

  for (const c of contacts) {
    if (c.workspace_id !== workspaceId) continue;
    const rawUtm =
      c.utm_campaign ||
      (c.fields && typeof c.fields.utm_campaign === "string" ? c.fields.utm_campaign : null);
    const key = normalizeUtmKey(rawUtm);
    if (!key) continue;

    leadsByCampaign[key] = (leadsByCampaign[key] ?? 0) + 1;
    if (qualifiedContactIds.has(c.id)) {
      qualifiedByCampaign[key] = (qualifiedByCampaign[key] ?? 0) + 1;
    }
    const mtgs = meetingsByContactId.get(c.id) ?? 0;
    if (mtgs > 0) {
      meetingsByCampaign[key] = (meetingsByCampaign[key] ?? 0) + mtgs;
    }
  }

  return { leadsByCampaign, qualifiedByCampaign, meetingsByCampaign };
}

function normalizeLookupMap(map: Record<string, number> | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  if (!map) return out;
  for (const [k, v] of Object.entries(map)) {
    const key = normalizeUtmKey(k);
    if (!key) continue;
    const num = Number(v);
    if (!Number.isFinite(num) || num <= 0) continue;
    out.set(key, (out.get(key) ?? 0) + num);
  }
  return out;
}

function consumeCampaignCount(
  lookup: Map<string, number>,
  consumed: Set<string>,
  campaignId: string,
  campaignName: string,
): number {
  const idKey = normalizeUtmKey(campaignId);
  const nameKey = normalizeUtmKey(campaignName);
  let total = 0;

  if (idKey && lookup.has(idKey) && !consumed.has(idKey)) {
    total += lookup.get(idKey) ?? 0;
    consumed.add(idKey);
  }
  if (nameKey && nameKey !== idKey && lookup.has(nameKey) && !consumed.has(nameKey)) {
    total += lookup.get(nameKey) ?? 0;
    consumed.add(nameKey);
  }
  return total;
}

/**
 * Função pura: consolida insights por campanha e cruza com atribuição CRM
 * para calcular CPL, custo por qualificado, custo por reunião e progresso vs metas.
 */
export function computeCampaignRoi(
  insights: Array<
    Pick<
      MetaAdInsightRow,
      "campaign_id" | "campaign_name" | "spend" | "impressions" | "clicks" | "leads"
    >
  >,
  leadsByCampaign: Record<string, number> = {},
  qualifiedByCampaign: Record<string, number> = {},
  meetingsByCampaign: Record<string, number> = {},
  goals?: Pick<
    MarketingGoalRow,
    "target_leads" | "target_qualified" | "target_meetings" | "target_won"
  > | null,
  actuals?: {
    leads?: number;
    qualified?: number;
    meetings?: number;
    won?: number;
  },
): CampaignRoiSummary {
  const grouped = new Map<
    string,
    {
      campaign_id: string;
      campaign_name: string;
      spend: number;
      impressions: number;
      clicks: number;
      meta_leads: number;
    }
  >();

  for (const row of insights) {
    const cid = String(row.campaign_id || "").trim() || "sem_id";
    const cname = String(row.campaign_name || "").trim() || cid;
    const prev = grouped.get(cid);
    const spend = Number(row.spend) || 0;
    const impressions = Math.max(0, Math.round(Number(row.impressions) || 0));
    const clicks = Math.max(0, Math.round(Number(row.clicks) || 0));
    const metaLeads = Math.max(0, Math.round(Number(row.leads) || 0));

    if (prev) {
      prev.spend = round2(prev.spend + spend);
      prev.impressions += impressions;
      prev.clicks += clicks;
      prev.meta_leads += metaLeads;
      if (!prev.campaign_name && cname) prev.campaign_name = cname;
    } else {
      grouped.set(cid, {
        campaign_id: cid,
        campaign_name: cname,
        spend: round2(spend),
        impressions,
        clicks,
        meta_leads: metaLeads,
      });
    }
  }

  const leadsLookup = normalizeLookupMap(leadsByCampaign);
  const qualLookup = normalizeLookupMap(qualifiedByCampaign);
  const mtgLookup = normalizeLookupMap(meetingsByCampaign);

  const consumedLeads = new Set<string>();
  const consumedQual = new Set<string>();
  const consumedMtg = new Set<string>();

  const campaigns: CampaignRoiRow[] = [];

  for (const item of grouped.values()) {
    const crmLeads = consumeCampaignCount(leadsLookup, consumedLeads, item.campaign_id, item.campaign_name);
    const qualified = consumeCampaignCount(qualLookup, consumedQual, item.campaign_id, item.campaign_name);
    const meetings = consumeCampaignCount(mtgLookup, consumedMtg, item.campaign_id, item.campaign_name);
    const effectiveLeads = crmLeads > 0 ? crmLeads : item.meta_leads;

    campaigns.push({
      campaign_id: item.campaign_id,
      campaign_name: item.campaign_name,
      spend: round2(item.spend),
      impressions: item.impressions,
      clicks: item.clicks,
      meta_leads: item.meta_leads,
      crm_leads: crmLeads,
      effective_leads: effectiveLeads,
      qualified,
      meetings,
      cpl: effectiveLeads > 0 ? round2(item.spend / effectiveLeads) : null,
      cost_per_qualified: qualified > 0 ? round2(item.spend / qualified) : null,
      cost_per_meeting: meetings > 0 ? round2(item.spend / meetings) : null,
    });
  }

  // Inclui campanhas UTM registradas no CRM sem gasto correspondente no período
  const extraKeys = new Set<string>([
    ...Array.from(leadsLookup.keys()).filter((k) => !consumedLeads.has(k)),
    ...Array.from(qualLookup.keys()).filter((k) => !consumedQual.has(k)),
    ...Array.from(mtgLookup.keys()).filter((k) => !consumedMtg.has(k)),
  ]);

  for (const key of extraKeys) {
    const crmLeads = leadsLookup.get(key) ?? 0;
    const qualified = qualLookup.get(key) ?? 0;
    const meetings = mtgLookup.get(key) ?? 0;
    campaigns.push({
      campaign_id: `utm:${key}`,
      campaign_name: key,
      spend: 0,
      impressions: 0,
      clicks: 0,
      meta_leads: 0,
      crm_leads: crmLeads,
      effective_leads: crmLeads,
      qualified,
      meetings,
      cpl: null,
      cost_per_qualified: null,
      cost_per_meeting: null,
    });
  }

  campaigns.sort((a, b) => b.spend - a.spend || b.effective_leads - a.effective_leads);

  const totalSpend = round2(campaigns.reduce((s, c) => s + c.spend, 0));
  const totalImpressions = campaigns.reduce((s, c) => s + c.impressions, 0);
  const totalClicks = campaigns.reduce((s, c) => s + c.clicks, 0);
  const totalMetaLeads = campaigns.reduce((s, c) => s + c.meta_leads, 0);
  const totalCrmLeads = campaigns.reduce((s, c) => s + c.crm_leads, 0);
  const totalEffectiveLeads = campaigns.reduce((s, c) => s + c.effective_leads, 0);
  const totalQualified = campaigns.reduce((s, c) => s + c.qualified, 0);
  const totalMeetings = campaigns.reduce((s, c) => s + c.meetings, 0);

  const actualLeads = actuals?.leads ?? totalEffectiveLeads;
  const actualQualified = actuals?.qualified ?? totalQualified;
  const actualMeetings = actuals?.meetings ?? totalMeetings;
  const actualWon = actuals?.won ?? 0;

  const buildProgress = (
    metric: MarketingGoalProgress["metric"],
    label: string,
    actual: number,
    target: number | null | undefined,
  ): MarketingGoalProgress => {
    const cleanTarget =
      typeof target === "number" && Number.isFinite(target) && target > 0 ? Math.round(target) : null;
    const pct = cleanTarget ? Math.min(100, Math.round((actual / cleanTarget) * 100)) : null;
    return {
      metric,
      label,
      actual,
      target: cleanTarget,
      pct,
      achieved: cleanTarget !== null && actual >= cleanTarget,
    };
  };

  const goalProgress: MarketingGoalProgress[] = [
    buildProgress("leads", "Leads", actualLeads, goals?.target_leads),
    buildProgress("qualified", "Qualificados", actualQualified, goals?.target_qualified),
    buildProgress("meetings", "Reuniões", actualMeetings, goals?.target_meetings),
    buildProgress("won", "Contratos ganhos", actualWon, goals?.target_won),
  ];

  return {
    campaigns,
    totals: {
      spend: totalSpend,
      impressions: totalImpressions,
      clicks: totalClicks,
      meta_leads: totalMetaLeads,
      crm_leads: totalCrmLeads,
      effective_leads: totalEffectiveLeads,
      qualified: totalQualified,
      meetings: totalMeetings,
      cpl: totalEffectiveLeads > 0 ? round2(totalSpend / totalEffectiveLeads) : null,
      cost_per_qualified: totalQualified > 0 ? round2(totalSpend / totalQualified) : null,
      cost_per_meeting: totalMeetings > 0 ? round2(totalSpend / totalMeetings) : null,
    },
    goalProgress,
  };
}

interface MetaGraphInsightApiRow {
  date_start?: string;
  campaign_id?: string;
  campaign_name?: string;
  adset_id?: string;
  adset_name?: string;
  spend?: string | number;
  impressions?: string | number;
  clicks?: string | number;
  actions?: Array<{ action_type?: string; value?: string | number }>;
}

/** Consulta insights diários por conjunto de anúncios na Marketing API v21 usando Bearer header. */
export async function fetchMetaAdsInsights(opts: {
  workspaceId: string;
  adAccountId: string;
  accessToken: string;
  since: string;
  until: string;
  fetchImpl?: typeof fetch;
}): Promise<MetaAdInsightRow[]> {
  const fetchFn = opts.fetchImpl ?? fetch;
  const accountId = normalizeAdAccountId(opts.adAccountId);
  const params = new URLSearchParams({
    level: "adset",
    time_increment: "1",
    fields: "campaign_id,campaign_name,adset_id,adset_name,spend,impressions,clicks,actions,date_start",
    time_range: JSON.stringify({ since: opts.since, until: opts.until }),
    limit: "500",
  });

  let nextUrl: string | null = `${META_GRAPH_BASE}/${accountId}/insights?${params.toString()}`;
  const rows: MetaAdInsightRow[] = [];
  let pageCount = 0;

  while (nextUrl && pageCount < 10) {
    pageCount++;
    // Nunca envia access_token em query string mesmo em paginação
    const safeUrl = new URL(nextUrl);
    safeUrl.searchParams.delete("access_token");

    const res = await fetchFn(safeUrl.toString(), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${opts.accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errBody = (await res.json()) as { error?: { message?: string } };
        if (errBody?.error?.message) detail = errBody.error.message;
      } catch {
        // ignora parse de corpo inválido
      }
      throw new Error(redactSecret(`Meta Marketing API falhou: ${detail}`, opts.accessToken));
    }

    const payload = (await res.json()) as {
      data?: MetaGraphInsightApiRow[];
      paging?: { next?: string };
    };

    for (const item of payload.data ?? []) {
      const dateStart = String(item.date_start ?? "").slice(0, 10);
      const campaignId = String(item.campaign_id ?? "").trim();
      if (!dateStart || !campaignId) continue;
      rows.push({
        workspace_id: opts.workspaceId,
        date_start: dateStart,
        campaign_id: campaignId,
        campaign_name: String(item.campaign_name ?? "").trim(),
        adset_id: String(item.adset_id ?? "").trim(),
        adset_name: String(item.adset_name ?? "").trim(),
        spend: round2(Number(item.spend) || 0),
        impressions: Math.max(0, Math.round(Number(item.impressions) || 0)),
        clicks: Math.max(0, Math.round(Number(item.clicks) || 0)),
        leads: extractMetaLeadsFromActions(item.actions),
      });
    }

    nextUrl = payload.paging?.next ?? null;
  }

  return rows;
}

function isoDateDaysAgo(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Sincroniza insights diários da Meta Marketing API para um workspace específico.
 * Se não houver conexão ativa, não faz nada. Erros da Meta ficam isolados em try/catch.
 */
export async function syncMetaAdsForWorkspace(
  workspaceId: string,
  opts?: { since?: string; until?: string; fetchImpl?: typeof fetch },
): Promise<SyncWorkspaceResult> {
  const db = admin();
  const { data: conn, error: connErr } = await db
    .from("meta_ad_connections")
    .select("id, workspace_id, ad_account_id, account_name, access_token_enc, is_active")
    .eq("workspace_id", workspaceId)
    .eq("is_active", true)
    .maybeSingle<MetaAdConnectionRow>();

  if (connErr) {
    if (isMissingMetaAdsSchemaError(connErr)) {
      return { ok: false, skipped: true, reason: "migration_pending", syncedRows: 0 };
    }
    return {
      ok: false,
      error: redactSecret(connErr.message || "Falha ao carregar conexão Meta Ads."),
      syncedRows: 0,
    };
  }

  if (!conn) {
    return { ok: true, skipped: true, reason: "no_active_connection", syncedRows: 0 };
  }

  let plainToken = "";
  try {
    plainToken = decrypt(conn.access_token_enc);
    const since = opts?.since ?? isoDateDaysAgo(7);
    const until = opts?.until ?? isoDateDaysAgo(0);

    const insights = await fetchMetaAdsInsights({
      workspaceId,
      adAccountId: conn.ad_account_id,
      accessToken: plainToken,
      since,
      until,
      fetchImpl: opts?.fetchImpl,
    });

    const nowIso = new Date().toISOString();
    if (insights.length > 0) {
      const { error: upsertErr } = await db.from("meta_ad_insights_daily").upsert(
        insights.map((r) => ({
          ...r,
          updated_at: nowIso,
        })),
        { onConflict: "workspace_id,date_start,campaign_id,adset_id" },
      );
      if (upsertErr) throw new Error(upsertErr.message);
    }

    await db
      .from("meta_ad_connections")
      .update({
        last_synced_at: nowIso,
        last_error: null,
        updated_at: nowIso,
      })
      .eq("id", conn.id)
      .eq("workspace_id", workspaceId);

    return { ok: true, syncedRows: insights.length };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSecret(rawMsg, plainToken).slice(0, 500);
    try {
      await db
        .from("meta_ad_connections")
        .update({
          last_error: safeMsg,
          updated_at: new Date().toISOString(),
        })
        .eq("id", conn.id)
        .eq("workspace_id", workspaceId);
    } catch {
      // ignora erro secundário ao registrar last_error
    }
    console.error("[meta-ads] falha na sincronização do workspace", workspaceId, safeMsg);
    return { ok: false, error: safeMsg, syncedRows: 0 };
  }
}

/**
 * Job diário isolado chamado no `tick` do worker.
 * Protegido por `acquire_lock("job:meta_ads_sync", 3600)` e janela mínima de 20h por workspace.
 */
export async function runDailyMetaAdsSync(opts?: {
  fetchImpl?: typeof fetch;
}): Promise<DailyMetaAdsSyncResult> {
  const db = admin();
  const lockKey = "job:meta_ads_sync";
  const { data: locked, error: lockErr } = await db.rpc("acquire_lock", {
    lock_key: lockKey,
    ttl_seconds: 3600,
  });

  if (lockErr || !locked) {
    return {
      ran: false,
      reason: lockErr ? "lock_error" : "locked",
      workspaces: 0,
      syncedRows: 0,
      errors: 0,
    };
  }

  try {
    const { data: connections, error } = await db
      .from("meta_ad_connections")
      .select("workspace_id, last_synced_at")
      .eq("is_active", true)
      .limit(200);

    if (error) {
      if (isMissingMetaAdsSchemaError(error)) {
        return { ran: false, reason: "migration_pending", workspaces: 0, syncedRows: 0, errors: 0 };
      }
      console.warn("[meta-ads] falha ao listar conexões ativas:", redactSecret(error.message));
      return { ran: false, reason: "query_error", workspaces: 0, syncedRows: 0, errors: 1 };
    }

    const nowMs = Date.now();
    const dueWorkspaces = (connections ?? []).filter((c) => {
      if (!c.last_synced_at) return true;
      const lastMs = Date.parse(String(c.last_synced_at));
      return Number.isNaN(lastMs) || nowMs - lastMs >= DAILY_SYNC_MIN_INTERVAL_MS;
    });

    let syncedRows = 0;
    let errors = 0;
    for (const row of dueWorkspaces) {
      try {
        const res = await syncMetaAdsForWorkspace(String(row.workspace_id), {
          fetchImpl: opts?.fetchImpl,
        });
        syncedRows += res.syncedRows;
        if (!res.ok && !res.skipped) errors++;
      } catch (err) {
        errors++;
        console.error(
          "[meta-ads] erro isolado no workspace",
          row.workspace_id,
          redactSecret(err instanceof Error ? err.message : String(err)),
        );
      }
    }

    return {
      ran: true,
      workspaces: dueWorkspaces.length,
      syncedRows,
      errors,
    };
  } catch (err) {
    console.error("[meta-ads] falha inesperada em runDailyMetaAdsSync:", redactSecret(String(err)));
    return { ran: false, reason: "unexpected_error", workspaces: 0, syncedRows: 0, errors: 1 };
  }
}

/** Carrega conexão (sem segredo), metas e ROI por campanha para o dashboard do piloto. */
export async function loadMetaAdsDashboardData(opts: {
  workspaceId: string;
  startIso: string;
  endIso: string;
  actuals?: {
    leads?: number;
    qualified?: number;
    meetings?: number;
    won?: number;
  };
}): Promise<MetaAdsDashboardData> {
  const db = admin();
  const startDate = opts.startIso.slice(0, 10);
  const endDate = opts.endIso.slice(0, 10);

  const emptySummary = computeCampaignRoi([], {}, {}, {}, null, opts.actuals);

  const { data: connRow, error: connErr } = await db
    .from("meta_ad_connections")
    .select("id, workspace_id, ad_account_id, account_name, is_active, last_synced_at, last_error, updated_at")
    .eq("workspace_id", opts.workspaceId)
    .maybeSingle();

  if (connErr) {
    if (isMissingMetaAdsSchemaError(connErr)) {
      return { migrationReady: false, connection: null, goal: null, summary: emptySummary };
    }
    return { migrationReady: true, connection: null, goal: null, summary: emptySummary };
  }

  const connection = sanitizeConnectionPublic(connRow as Partial<MetaAdConnectionRow> | null);

  // Carrega meta mais recente do workspace (preferindo a que cobre o período)
  const { data: goalRows } = await db
    .from("marketing_goals")
    .select("id, workspace_id, period_start, period_end, target_leads, target_qualified, target_meetings, target_won, updated_at")
    .eq("workspace_id", opts.workspaceId)
    .order("period_end", { ascending: false })
    .limit(5);

  const allGoals = (goalRows ?? []) as MarketingGoalRow[];
  const goal =
    allGoals.find((g) => g.period_start <= endDate && g.period_end >= startDate) ??
    allGoals[0] ??
    null;

  // Insights diários do workspace no período
  let insights: MetaAdInsightRow[] = [];
  if (connection) {
    const { data: insightRows } = await db
      .from("meta_ad_insights_daily")
      .select("workspace_id, date_start, campaign_id, campaign_name, adset_id, adset_name, spend, impressions, clicks, leads")
      .eq("workspace_id", opts.workspaceId)
      .gte("date_start", startDate)
      .lte("date_start", endDate)
      .limit(5000);
    insights = (insightRows ?? []) as MetaAdInsightRow[];
  }

  // Atribuição UTM de contatos no período (com fallback se colunas 0038 ainda não aplicadas)
  let contacts: AttributedContactInput[] = [];
  const { data: utmContacts, error: utmErr } = await db
    .from("contacts")
    .select("id, workspace_id, utm_campaign, fields")
    .eq("workspace_id", opts.workspaceId)
    .is("deleted_at", null)
    .gte("created_at", opts.startIso)
    .lte("created_at", opts.endIso)
    .limit(5000);

  if (!utmErr && utmContacts) {
    contacts = utmContacts as AttributedContactInput[];
  } else if (utmErr && isMissingMetaAdsSchemaError(utmErr)) {
    const { data: legacyContacts } = await db
      .from("contacts")
      .select("id, workspace_id, fields")
      .eq("workspace_id", opts.workspaceId)
      .is("deleted_at", null)
      .gte("created_at", opts.startIso)
      .lte("created_at", opts.endIso)
      .limit(5000);
    contacts = (legacyContacts ?? []) as AttributedContactInput[];
  }

  const contactIds = contacts
    .filter((c) => c.utm_campaign || (c.fields && typeof c.fields.utm_campaign === "string"))
    .map((c) => c.id);

  const qualifiedContactIds = new Set<string>();
  const meetingsByContactId = new Map<string, number>();

  if (contactIds.length > 0) {
    const [qualRes, dealsRes, apptsRes] = await Promise.all([
      db
        .from("qualification_responses")
        .select("contact_id, score")
        .eq("workspace_id", opts.workspaceId)
        .in("contact_id", contactIds)
        .gte("score", 70),
      db
        .from("deals")
        .select("contact_id, qualification_score")
        .eq("workspace_id", opts.workspaceId)
        .is("deleted_at", null)
        .in("contact_id", contactIds)
        .gte("qualification_score", 70),
      db
        .from("appointments")
        .select("contact_id, status")
        .eq("workspace_id", opts.workspaceId)
        .in("contact_id", contactIds)
        .neq("status", "cancelled")
        .gte("start_time", opts.startIso)
        .lte("start_time", opts.endIso),
    ]);

    for (const r of (qualRes.data ?? []) as Array<{ contact_id: string }>) {
      if (r.contact_id) qualifiedContactIds.add(String(r.contact_id));
    }
    for (const d of (dealsRes.data ?? []) as Array<{ contact_id: string | null }>) {
      if (d.contact_id) qualifiedContactIds.add(String(d.contact_id));
    }
    for (const a of (apptsRes.data ?? []) as Array<{ contact_id: string | null }>) {
      if (!a.contact_id) continue;
      const cid = String(a.contact_id);
      meetingsByContactId.set(cid, (meetingsByContactId.get(cid) ?? 0) + 1);
    }
  }

  const { leadsByCampaign, qualifiedByCampaign, meetingsByCampaign } = buildUtmAttributionCounts(
    opts.workspaceId,
    contacts,
    qualifiedContactIds,
    meetingsByContactId,
  );

  const summary = computeCampaignRoi(
    insights,
    leadsByCampaign,
    qualifiedByCampaign,
    meetingsByCampaign,
    goal,
    opts.actuals,
  );

  return {
    migrationReady: true,
    connection,
    goal,
    summary,
  };
}
