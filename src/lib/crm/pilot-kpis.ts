import { admin } from "../supabase/admin";

export type PilotChannelFilter = "all" | "whatsapp" | "instagram";

export interface PilotGoals {
  new_leads?: number | null;
  qualified_leads?: number | null;
  meetings_scheduled?: number | null;
  deals_won?: number | null;
  bot_first_response_sec?: number | null;
  human_first_response_sec?: number | null;
}

export interface PilotConfig {
  workspace_id: string;
  pilot_start_date: string; // YYYY-MM-DD
  goals: PilotGoals;
  updated_at: string | null;
}

export interface FirstResponseStats {
  bot_median_sec: number | null;
  bot_p90_sec: number | null;
  bot_samples: number;
  human_median_sec: number | null;
  human_p90_sec: number | null;
  human_samples: number;
}

export interface QualificationStats {
  new_leads: number;
  qualified_leads: number;
  qualification_rate_pct: number;
}

export interface MeetingStats {
  scheduled: number;
  completed: number;
  no_show: number;
  cancelled: number;
  completion_rate_pct: number;
  no_show_rate_pct: number;
}

export interface FunnelStageStat {
  stage_id: string;
  name: string;
  color: string;
  position: number;
  count: number;
  value: number;
}

export interface FunnelStats {
  total_deals: number;
  open_count: number;
  won_count: number;
  lost_count: number;
  won_value: number;
  conversion_rate_pct: number;
  by_stage: FunnelStageStat[];
}

export interface AgentPerformanceRow {
  user_id: string;
  name: string;
  conversations: number;
  deals_total: number;
  deals_won: number;
  won_value: number;
  meetings_scheduled: number;
  meetings_completed: number;
}

export interface AiActivityStats {
  bot_messages: number;
  handoffs: number;
  proactive_sent: number;
  token_cost_usd: number;
}

export interface WeeklyEvolutionPoint {
  week_start: string; // YYYY-MM-DD (segunda-feira UTC)
  new_leads: number;
  qualified_leads: number;
  meetings_scheduled: number;
  deals_won: number;
}

export interface PilotKpisPayload {
  period_start: string;
  period_end: string;
  first_response: FirstResponseStats;
  leads: QualificationStats;
  meetings: MeetingStats;
  funnel: FunnelStats;
  agents_performance: AgentPerformanceRow[];
  ai_activity: AiActivityStats;
  weekly_evolution: WeeklyEvolutionPoint[];
}

export interface PilotMessageSample {
  conversation_id: string;
  direction: "in" | "out";
  source: "user" | "bot" | "agent" | "system" | string;
  created_at: string;
}

export interface PilotAppointmentSample {
  status: string;
  attendance_status?: string | null;
}

export const MAX_PILOT_RANGE_DAYS = 90;

export const DEFAULT_PILOT_GOALS: Required<PilotGoals> = {
  new_leads: 100,
  qualified_leads: 35,
  meetings_scheduled: 15,
  deals_won: 5,
  bot_first_response_sec: 15,
  human_first_response_sec: 1800,
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Garante janela válida e limita o período máximo a 90 dias para proteger o banco. */
export function clampPilotRange(
  startIso: string,
  endIso: string,
  maxDays = MAX_PILOT_RANGE_DAYS,
): { startIso: string; endIso: string } {
  const endMsRaw = Date.parse(endIso);
  const endMs = Number.isFinite(endMsRaw) ? endMsRaw : Date.now();
  const minStartMs = endMs - maxDays * 86_400_000;
  const startMsRaw = Date.parse(startIso);
  let startMs = Number.isFinite(startMsRaw) ? startMsRaw : endMs - 30 * 86_400_000;
  if (startMs > endMs) startMs = endMs - 7 * 86_400_000;
  if (startMs < minStartMs) startMs = minStartMs;
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

/** Percentil contínuo (mesma interpolação linear do Postgres `percentile_cont`). */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return round1(sorted[0]);
  const pos = p * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return round1(sorted[lo]);
  const weight = pos - lo;
  return round1(sorted[lo] * (1 - weight) + sorted[hi] * weight);
}

/**
 * Calcula tempo de primeira resposta separando bot (`source='bot'`) e humano (`source='agent'`)
 * em segundos (mediana e p90) a partir da primeira mensagem recebida (`direction='in'`) de cada conversa.
 */
export function computeFirstResponseStats(messages: PilotMessageSample[]): FirstResponseStats {
  const byConv = new Map<
    string,
    { firstInMs: number | null; outBotMs: number[]; outHumanMs: number[] }
  >();

  for (const m of messages) {
    const ts = Date.parse(m.created_at);
    if (!Number.isFinite(ts)) continue;
    let entry = byConv.get(m.conversation_id);
    if (!entry) {
      entry = { firstInMs: null, outBotMs: [], outHumanMs: [] };
      byConv.set(m.conversation_id, entry);
    }
    if (m.direction === "in") {
      if (entry.firstInMs === null || ts < entry.firstInMs) {
        entry.firstInMs = ts;
      }
    } else if (m.direction === "out") {
      if (m.source === "bot") entry.outBotMs.push(ts);
      else if (m.source === "agent") entry.outHumanMs.push(ts);
    }
  }

  const botDiffs: number[] = [];
  const humanDiffs: number[] = [];

  for (const entry of byConv.values()) {
    if (entry.firstInMs === null) continue;
    const firstBot = entry.outBotMs.filter((t) => t >= entry.firstInMs!).sort((a, b) => a - b)[0];
    if (firstBot !== undefined) {
      botDiffs.push(Math.max(0, (firstBot - entry.firstInMs) / 1000));
    }
    const firstHuman = entry.outHumanMs.filter((t) => t >= entry.firstInMs!).sort((a, b) => a - b)[0];
    if (firstHuman !== undefined) {
      humanDiffs.push(Math.max(0, (firstHuman - entry.firstInMs) / 1000));
    }
  }

  return {
    bot_median_sec: percentile(botDiffs, 0.5),
    bot_p90_sec: percentile(botDiffs, 0.9),
    bot_samples: botDiffs.length,
    human_median_sec: percentile(humanDiffs, 0.5),
    human_p90_sec: percentile(humanDiffs, 0.9),
    human_samples: humanDiffs.length,
  };
}

export function computeQualificationRate(newLeads: number, qualifiedLeads: number): QualificationStats {
  const safeNew = Math.max(0, Math.round(newLeads));
  const safeQual = Math.max(0, Math.min(safeNew, Math.round(qualifiedLeads)));
  const rate = safeNew > 0 ? round1((safeQual / safeNew) * 100) : 0;
  return {
    new_leads: safeNew,
    qualified_leads: safeQual,
    qualification_rate_pct: rate,
  };
}

export function computeMeetingStats(appointments: PilotAppointmentSample[]): MeetingStats {
  let scheduled = 0;
  let completed = 0;
  let noShow = 0;
  let cancelled = 0;

  for (const a of appointments) {
    if (a.status === "cancelled") {
      cancelled += 1;
      continue;
    }
    scheduled += 1;
    if (a.attendance_status === "completed") completed += 1;
    else if (a.attendance_status === "no_show") noShow += 1;
  }

  return {
    scheduled,
    completed,
    no_show: noShow,
    cancelled,
    completion_rate_pct: scheduled > 0 ? round1((completed / scheduled) * 100) : 0,
    no_show_rate_pct: scheduled > 0 ? round1((noShow / scheduled) * 100) : 0,
  };
}

function weekStartUtcKey(iso: string): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  const day = d.getUTCDay(); // 0=Dom..6=Sab
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + diffToMonday));
  return monday.toISOString().slice(0, 10);
}

/** Constrói série semanal (segunda-feira UTC) cobrindo todo o período solicitado. */
export function buildWeeklyEvolution(input: {
  startIso: string;
  endIso: string;
  leads: Array<{ created_at: string; qualified?: boolean }>;
  meetings: Array<{ start_time: string; status?: string }>;
  wonDeals: Array<{ closed_at: string }>;
}): WeeklyEvolutionPoint[] {
  const startKey = weekStartUtcKey(input.startIso);
  const endKey = weekStartUtcKey(input.endIso);
  if (!startKey || !endKey) return [];

  const buckets = new Map<string, WeeklyEvolutionPoint>();
  let cursor = new Date(`${startKey}T00:00:00.000Z`);
  const endDate = new Date(`${endKey}T00:00:00.000Z`);
  let guard = 0;
  while (cursor <= endDate && guard < 20) {
    const key = cursor.toISOString().slice(0, 10);
    buckets.set(key, {
      week_start: key,
      new_leads: 0,
      qualified_leads: 0,
      meetings_scheduled: 0,
      deals_won: 0,
    });
    cursor = new Date(cursor.getTime() + 7 * 86_400_000);
    guard += 1;
  }

  for (const l of input.leads) {
    const k = weekStartUtcKey(l.created_at);
    const b = k ? buckets.get(k) : undefined;
    if (b) {
      b.new_leads += 1;
      if (l.qualified) b.qualified_leads += 1;
    }
  }
  for (const m of input.meetings) {
    if (m.status === "cancelled") continue;
    const k = weekStartUtcKey(m.start_time);
    const b = k ? buckets.get(k) : undefined;
    if (b) b.meetings_scheduled += 1;
  }
  for (const d of input.wonDeals) {
    const k = weekStartUtcKey(d.closed_at);
    const b = k ? buckets.get(k) : undefined;
    if (b) b.deals_won += 1;
  }

  return Array.from(buckets.values());
}

export function sanitizePilotGoals(raw: unknown): PilotGoals {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const num = (v: unknown, max = 1_000_000): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.min(max, Math.round(n));
  };
  return {
    new_leads: num(obj.new_leads),
    qualified_leads: num(obj.qualified_leads),
    meetings_scheduled: num(obj.meetings_scheduled),
    deals_won: num(obj.deals_won),
    bot_first_response_sec: num(obj.bot_first_response_sec, 86_400),
    human_first_response_sec: num(obj.human_first_response_sec, 604_800),
  };
}

export function normalizeChannelFilter(raw?: string | null): PilotChannelFilter {
  if (raw === "whatsapp" || raw === "instagram") return raw;
  return "all";
}

/** Carrega configuração do piloto do workspace (degrada com segurança se migration 0034 não aplicada). */
export async function loadPilotConfig(workspaceId: string): Promise<PilotConfig> {
  const fallback: PilotConfig = {
    workspace_id: workspaceId,
    pilot_start_date: new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10),
    goals: { ...DEFAULT_PILOT_GOALS },
    updated_at: null,
  };
  try {
    const { data, error } = await admin()
      .from("pilot_configs")
      .select("workspace_id, pilot_start_date, goals, updated_at")
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (error || !data) return fallback;
    return {
      workspace_id: workspaceId,
      pilot_start_date: String(data.pilot_start_date || fallback.pilot_start_date).slice(0, 10),
      goals: { ...DEFAULT_PILOT_GOALS, ...sanitizePilotGoals(data.goals) },
      updated_at: (data.updated_at as string | null) ?? null,
    };
  } catch {
    return fallback;
  }
}

function emptyPayload(startIso: string, endIso: string): PilotKpisPayload {
  return {
    period_start: startIso,
    period_end: endIso,
    first_response: {
      bot_median_sec: null,
      bot_p90_sec: null,
      bot_samples: 0,
      human_median_sec: null,
      human_p90_sec: null,
      human_samples: 0,
    },
    leads: { new_leads: 0, qualified_leads: 0, qualification_rate_pct: 0 },
    meetings: { scheduled: 0, completed: 0, no_show: 0, cancelled: 0, completion_rate_pct: 0, no_show_rate_pct: 0 },
    funnel: { total_deals: 0, open_count: 0, won_count: 0, lost_count: 0, won_value: 0, conversion_rate_pct: 0, by_stage: [] },
    agents_performance: [],
    ai_activity: { bot_messages: 0, handoffs: 0, proactive_sent: 0, token_cost_usd: 0 },
    weekly_evolution: buildWeeklyEvolution({ startIso, endIso, leads: [], meetings: [], wonDeals: [] }),
  };
}

/**
 * Carrega KPIs do piloto via RPC `get_pilot_kpis` (agregado no Postgres).
 * Se a migration 0034 ainda não tiver sido aplicada, cai em fallback seguro e escopado por `workspace_id`.
 */
export async function loadPilotKpis(opts: {
  workspaceId: string;
  workspaceIds?: string[];
  startIso: string;
  endIso: string;
  channel?: PilotChannelFilter;
  ownerId?: string | null;
}): Promise<{ kpis: PilotKpisPayload; source: "rpc" | "fallback" }> {
  const { startIso, endIso } = clampPilotRange(opts.startIso, opts.endIso);
  const channel = normalizeChannelFilter(opts.channel);
  const ownerId = opts.ownerId?.trim() || null;
  const ids = Array.from(
    new Set((opts.workspaceIds && opts.workspaceIds.length > 0 ? opts.workspaceIds : [opts.workspaceId]).filter(Boolean)),
  );
  const db = admin();

  if (ids.length === 1) {
    try {
      const { data, error } = await db.rpc("get_pilot_kpis", {
        p_workspace_id: ids[0],
        p_start: startIso,
        p_end: endIso,
        p_channel: channel === "all" ? null : channel,
        p_owner_id: ownerId,
      });
      if (!error && data && typeof data === "object") {
        return { kpis: data as PilotKpisPayload, source: "rpc" };
      }
    } catch {
      // segue para fallback abaixo
    }
  }

  try {
    const [convsRes, contactsRes, dealsRes, stagesRes, apptsRes, membersRes, usageRes] = await Promise.all([
      db
        .from("conversations")
        .select("id, channel, assigned_to, human_handoff, created_at")
        .in("workspace_id", ids)
        .gte("created_at", startIso)
        .lte("created_at", endIso)
        .limit(1500),
      db
        .from("contacts")
        .select("id, channel, owner_user_id, created_at")
        .in("workspace_id", ids)
        .is("deleted_at", null)
        .gte("created_at", startIso)
        .lte("created_at", endIso)
        .limit(1500),
      db
        .from("deals")
        .select("id, contact_id, stage_id, owner_user_id, status, value, created_at, closed_at, updated_at")
        .in("workspace_id", ids)
        .is("deleted_at", null)
        .gte("created_at", startIso)
        .lte("created_at", endIso)
        .limit(1500),
      db
        .from("pipeline_stages")
        .select("id, name, color, position")
        .in("workspace_id", ids)
        .order("position"),
      db
        .from("appointments")
        .select("id, contact_id, user_id, status, attendance_status, start_time")
        .in("workspace_id", ids)
        .gte("start_time", startIso)
        .lte("start_time", endIso)
        .limit(1500),
      db
        .from("workspace_members")
        .select("user_id, display_name, email")
        .in("workspace_id", ids),
      db
        .from("ai_token_usage")
        .select("estimated_usd, channel")
        .in("workspace_id", ids)
        .gte("created_at", startIso)
        .lte("created_at", endIso)
        .limit(3000),
    ]);

    const convs = (convsRes.data ?? []).filter(
      (c) =>
        (channel === "all" || c.channel === channel) &&
        (!ownerId || c.assigned_to === ownerId),
    );
    const convIds = convs.map((c) => c.id as string);

    const messages: PilotMessageSample[] = [];
    for (let i = 0; i < convIds.length; i += 150) {
      const chunk = convIds.slice(i, i + 150);
      const { data: msgRows } = await db
        .from("messages")
        .select("conversation_id, direction, source, created_at")
        .in("workspace_id", ids)
        .in("conversation_id", chunk)
        .limit(10_000);
      for (const m of msgRows ?? []) {
        messages.push({
          conversation_id: String(m.conversation_id),
          direction: m.direction as "in" | "out",
          source: String(m.source),
          created_at: String(m.created_at),
        });
      }
    }

    const contacts = (contactsRes.data ?? []).filter(
      (ct) =>
        (channel === "all" || ct.channel === channel) &&
        (!ownerId || ct.owner_user_id === ownerId),
    );
    const contactChannelMap = new Map((contactsRes.data ?? []).map((ct) => [String(ct.id), String(ct.channel || "")]));

    const qualifiedSet = new Set<string>();
    try {
      const { data: qCfgs } = await db
        .from("qualification_configs")
        .select("workspace_id, min_handoff_score")
        .in("workspace_id", ids);
      const minScoreByWs = new Map<string, number>();
      for (const cfg of qCfgs ?? []) {
        if (cfg.workspace_id) minScoreByWs.set(String(cfg.workspace_id), Number(cfg.min_handoff_score) || 70);
      }
      const { data: qRows } = await db
        .from("qualification_responses")
        .select("contact_id, workspace_id, score")
        .in("workspace_id", ids)
        .limit(2000);
      for (const q of qRows ?? []) {
        const minScore = (q.workspace_id && minScoreByWs.get(String(q.workspace_id))) || 70;
        if (q.contact_id && Number(q.score ?? 0) >= minScore) qualifiedSet.add(String(q.contact_id));
      }
    } catch {
      // tabela P7 opcional no fallback
    }

    const qualifiedCount = contacts.filter((ct) => qualifiedSet.has(String(ct.id))).length;
    const leadsStats = computeQualificationRate(contacts.length, qualifiedCount);

    const appts = (apptsRes.error ? [] : (apptsRes.data ?? [])).filter((a) => {
      const ctCh = a.contact_id ? contactChannelMap.get(String(a.contact_id)) : null;
      return (channel === "all" || !ctCh || ctCh === channel) && (!ownerId || a.user_id === ownerId);
    });
    const meetingsStats = computeMeetingStats(
      appts.map((a) => ({
        status: String(a.status || "scheduled"),
        attendance_status: (a.attendance_status as string | null) ?? null,
      })),
    );

    const deals = (dealsRes.data ?? []).filter((d) => {
      const ctCh = d.contact_id ? contactChannelMap.get(String(d.contact_id)) : null;
      return (channel === "all" || !ctCh || ctCh === channel) && (!ownerId || d.owner_user_id === ownerId);
    });
    const wonDeals = deals.filter((d) => d.status === "won");
    const openDeals = deals.filter((d) => d.status === "open");
    const lostDeals = deals.filter((d) => d.status === "lost");
    const wonValue = wonDeals.reduce((sum, d) => sum + (Number(d.value) || 0), 0);

    const byStage: FunnelStageStat[] = (() => {
      if (ids.length <= 1) {
        return (stagesRes.data ?? [])
          .map((s) => {
            const matching = deals.filter((d) => d.stage_id === s.id);
            return {
              stage_id: String(s.id),
              name: String(s.name),
              color: String(s.color || "#3B82F6"),
              position: Number(s.position) || 0,
              count: matching.length,
              value: matching.reduce((sum, d) => sum + (Number(d.value) || 0), 0),
            };
          })
          .filter((s) => s.count > 0);
      }
      const grouped = new Map<string, FunnelStageStat>();
      for (const s of stagesRes.data ?? []) {
        const matching = deals.filter((d) => d.stage_id === s.id);
        if (matching.length === 0) continue;
        const key = String(s.name || "").trim().toLowerCase();
        const prev = grouped.get(key) ?? {
          stage_id: String(s.id),
          name: String(s.name),
          color: String(s.color || "#3B82F6"),
          position: Number(s.position) || 0,
          count: 0,
          value: 0,
        };
        prev.count += matching.length;
        prev.value += matching.reduce((sum, d) => sum + (Number(d.value) || 0), 0);
        grouped.set(key, prev);
      }
      return Array.from(grouped.values()).sort((a, b) => a.position - b.position);
    })();

    const uniqueMembersMap = new Map<string, { user_id: string; display_name?: string | null; email?: string | null }>();
    for (const m of membersRes.data ?? []) {
      const uid = String(m.user_id || "");
      if (!uid || (ownerId && uid !== ownerId)) continue;
      if (!uniqueMembersMap.has(uid)) {
        uniqueMembersMap.set(uid, m as { user_id: string; display_name?: string | null; email?: string | null });
      }
    }
    const members = Array.from(uniqueMembersMap.values());
    const agentsPerf: AgentPerformanceRow[] = members
      .map((m) => {
        const uid = String(m.user_id);
        const mDeals = deals.filter((d) => d.owner_user_id === uid);
        const mWon = mDeals.filter((d) => d.status === "won");
        const mAppts = appts.filter((a) => a.user_id === uid);
        return {
          user_id: uid,
          name: String(m.display_name || String(m.email || "").split("@")[0] || "Usuário"),
          conversations: convs.filter((c) => c.assigned_to === uid).length,
          deals_total: mDeals.length,
          deals_won: mWon.length,
          won_value: mWon.reduce((sum, d) => sum + (Number(d.value) || 0), 0),
          meetings_scheduled: mAppts.filter((a) => a.status !== "cancelled").length,
          meetings_completed: mAppts.filter((a) => a.attendance_status === "completed").length,
        };
      })
      .sort((a, b) => b.deals_won - a.deals_won || b.conversations - a.conversations || a.name.localeCompare(b.name));

    const botMessages = messages.filter((m) => m.direction === "out" && m.source === "bot").length;
    const handoffs = convs.filter((c) => Boolean(c.human_handoff)).length;
    const tokenCostUsd = (usageRes.data ?? [])
      .filter((u) => channel === "all" || !u.channel || u.channel === channel)
      .reduce((sum, u) => sum + (Number(u.estimated_usd) || 0), 0);

    const weekly = buildWeeklyEvolution({
      startIso,
      endIso,
      leads: contacts.map((ct) => ({
        created_at: String(ct.created_at),
        qualified: qualifiedSet.has(String(ct.id)),
      })),
      meetings: appts.map((a) => ({
        start_time: String(a.start_time),
        status: String(a.status || "scheduled"),
      })),
      wonDeals: wonDeals.map((d) => ({
        closed_at: String(d.closed_at || d.updated_at || d.created_at),
      })),
    });

    return {
      source: "fallback",
      kpis: {
        period_start: startIso,
        period_end: endIso,
        first_response: computeFirstResponseStats(messages),
        leads: leadsStats,
        meetings: meetingsStats,
        funnel: {
          total_deals: deals.length,
          open_count: openDeals.length,
          won_count: wonDeals.length,
          lost_count: lostDeals.length,
          won_value: wonValue,
          conversion_rate_pct: deals.length > 0 ? round1((wonDeals.length / deals.length) * 100) : 0,
          by_stage: byStage,
        },
        agents_performance: agentsPerf,
        ai_activity: {
          bot_messages: botMessages,
          handoffs,
          proactive_sent: 0,
          token_cost_usd: Math.round(tokenCostUsd * 10_000) / 10_000,
        },
        weekly_evolution: weekly,
      },
    };
  } catch {
    return { source: "fallback", kpis: emptyPayload(startIso, endIso) };
  }
}
