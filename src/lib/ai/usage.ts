import { admin } from "../supabase/admin";
import { brDateKey, currentMonthKey, estimateCostUsd } from "./pricing";

export interface AiUsageRecord {
  id: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  source: string;
  channel: string | null;
  latencyMs: number | null;
  createdAt: string;
}

export interface ProviderUsageTotals {
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  calls: number;
  models: string[];
}

export interface GlobalAiUsageSummary {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedUsd: number;
  totalCalls: number;
  byProvider: Record<string, ProviderUsageTotals>;
  months: string[];
  currentMonth: string;
}

export interface MonthlyUsageGroup {
  month: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
}

export interface DailyUsageGroup {
  date: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
}

export interface AiUsageDetailPage {
  month: string;
  months: MonthlyUsageGroup[];
  dailySummary: DailyUsageGroup[];
  records: AiUsageRecord[];
  totalCount: number;
  page: number;
  totalPages: number;
  pageSize: number;
  monthInputTokens: number;
  monthOutputTokens: number;
  monthEstimatedUsd: number;
}

const g = globalThis as unknown as { __nxAiUsageHas0012?: boolean };

async function hasUsageTable(): Promise<boolean> {
  if (g.__nxAiUsageHas0012 !== undefined) return g.__nxAiUsageHas0012;
  const { error } = await admin().from("ai_token_usage").select("id").limit(1);
  if (!error) {
    g.__nxAiUsageHas0012 = true;
    return true;
  }
  if (/relation|does not exist|schema cache/i.test(error.message ?? "")) {
    g.__nxAiUsageHas0012 = false;
    return false;
  }
  return false;
}

function monthBoundsIso(month: string): { startIso: string; endIso: string } {
  const m = month.match(/^(\d{4})-(\d{2})$/);
  const nowYm = currentMonthKey();
  const [yStr, mStr] = m ? [m[1], m[2]] : nowYm.split("-");
  const y = Number(yStr);
  const mon = Number(mStr);
  const nextY = mon === 12 ? y + 1 : y;
  const nextM = mon === 12 ? 1 : mon + 1;
  return {
    startIso: `${yStr}-${mStr}-01T00:00:00-03:00`,
    endIso: `${String(nextY).padStart(4, "0")}-${String(nextM).padStart(2, "0")}-01T00:00:00-03:00`,
  };
}

function mapAuditRow(r: Record<string, unknown>): AiUsageRecord {
  const after = ((r.after as Record<string, unknown>) ?? {}) as Record<string, unknown>;
  const provider = String(after.provider ?? "gemini");
  const model = String(after.model ?? "");
  const inputTokens = Number(after.input_tokens) || 0;
  const outputTokens = Number(after.output_tokens) || 0;
  const estimatedUsd =
    after.estimated_usd !== undefined ? Number(after.estimated_usd) || 0 : estimateCostUsd(provider, model, inputTokens, outputTokens);
  return {
    id: String(r.id),
    provider,
    model,
    inputTokens,
    outputTokens,
    estimatedUsd,
    source: String(after.call_source ?? "chat"),
    channel: (after.channel as string | null) ?? null,
    latencyMs: after.latency_ms !== undefined && after.latency_ms !== null ? Number(after.latency_ms) : null,
    createdAt: String(r.created_at),
  };
}

function mapNativeRow(r: Record<string, unknown>): AiUsageRecord {
  return {
    id: String(r.id),
    provider: String(r.provider ?? "gemini"),
    model: String(r.model ?? ""),
    inputTokens: Number(r.input_tokens) || 0,
    outputTokens: Number(r.output_tokens) || 0,
    estimatedUsd: Number(r.estimated_usd) || 0,
    source: String(r.source ?? "chat"),
    channel: (r.channel as string | null) ?? null,
    latencyMs: r.latency_ms !== undefined && r.latency_ms !== null ? Number(r.latency_ms) : null,
    createdAt: String(r.created_at),
  };
}

async function resolveFallbackWorkspaceId(workspaceId?: string | null): Promise<string | null> {
  if (workspaceId) return workspaceId;
  const { data } = await admin().from("workspaces").select("id").order("created_at", { ascending: true }).limit(1).maybeSingle();
  return (data?.id as string) ?? null;
}

/**
 * Registra o consumo real de tokens de entrada/saída e custo estimado de uma chamada LLM.
 * Nunca propaga exceção para não impactar o atendimento.
 */
export async function recordAiTokenUsage(input: {
  workspaceId?: string | null;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  source?: string;
  channel?: string | null;
  latencyMs?: number | null;
}): Promise<void> {
  try {
    const inputTokens = Math.max(0, Math.round(input.inputTokens));
    const outputTokens = Math.max(0, Math.round(input.outputTokens));
    const estimatedUsd = estimateCostUsd(input.provider, input.model, inputTokens, outputTokens);
    const db = admin();

    if (await hasUsageTable()) {
      const { error } = await db.from("ai_token_usage").insert({
        workspace_id: input.workspaceId ?? null,
        provider: input.provider,
        model: input.model,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        estimated_usd: estimatedUsd,
        source: input.source ?? "chat",
        channel: input.channel ?? null,
        latency_ms: input.latencyMs ?? null,
      });
      if (!error) return;
    }

    const wsId = await resolveFallbackWorkspaceId(input.workspaceId);
    if (!wsId) return;
    await db.from("audit_logs").insert({
      workspace_id: wsId,
      action: "llm_call",
      entity: "ai_token_usage",
      entity_id: `${input.provider}:${input.model}`,
      summary: `${input.provider}/${input.model} · in:${inputTokens} out:${outputTokens}`,
      after: {
        provider: input.provider,
        model: input.model,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        estimated_usd: estimatedUsd,
        call_source: input.source ?? "chat",
        channel: input.channel ?? null,
        latency_ms: input.latencyMs ?? null,
      },
      source: "ai",
      severity: "info",
    });
  } catch (err) {
    console.warn("[ai-usage] falha ao registrar tokens:", err);
  }
}

async function fetchAllUsageMeta(opts?: { startIso?: string; endIso?: string; provider?: string; model?: string }): Promise<AiUsageRecord[]> {
  const db = admin();
  const native = await hasUsageTable();
  if (native) {
    let q = db
      .from("ai_token_usage")
      .select("id, provider, model, input_tokens, output_tokens, estimated_usd, source, channel, latency_ms, created_at")
      .order("created_at", { ascending: false })
      .limit(5000);
    if (opts?.startIso) q = q.gte("created_at", opts.startIso);
    if (opts?.endIso) q = q.lt("created_at", opts.endIso);
    if (opts?.provider) q = q.eq("provider", opts.provider);
    if (opts?.model) q = q.eq("model", opts.model);
    const { data } = await q;
    return (data ?? []).map((r) => mapNativeRow(r as Record<string, unknown>));
  }

  let q = db
    .from("audit_logs")
    .select("id, after, created_at")
    .eq("entity", "ai_token_usage")
    .order("created_at", { ascending: false })
    .limit(5000);
  if (opts?.startIso) q = q.gte("created_at", opts.startIso);
  if (opts?.endIso) q = q.lt("created_at", opts.endIso);
  const { data } = await q;
  return (data ?? [])
    .map((r) => mapAuditRow(r as Record<string, unknown>))
    .filter((r) => (!opts?.provider || r.provider === opts.provider) && (!opts?.model || r.model === opts.model));
}

/** Resumo leve para o topo e cards do Console Global (sem carregar histórico completo no cliente). */
export async function getGlobalAiUsageSummary(): Promise<GlobalAiUsageSummary> {
  const currentMonth = currentMonthKey();
  const rows = await fetchAllUsageMeta();

  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalEstimatedUsd = 0;
  const byProvider: Record<string, ProviderUsageTotals> = {};
  const monthsSet = new Set<string>([currentMonth]);

  for (const r of rows) {
    totalInputTokens += r.inputTokens;
    totalOutputTokens += r.outputTokens;
    totalEstimatedUsd += r.estimatedUsd;
    monthsSet.add(brDateKey(r.createdAt).slice(0, 7));

    const entry = (byProvider[r.provider] ??= {
      inputTokens: 0,
      outputTokens: 0,
      estimatedUsd: 0,
      calls: 0,
      models: [],
    });
    entry.inputTokens += r.inputTokens;
    entry.outputTokens += r.outputTokens;
    entry.estimatedUsd += r.estimatedUsd;
    entry.calls += 1;
    if (r.model && !entry.models.includes(r.model)) entry.models.push(r.model);
  }

  return {
    totalInputTokens,
    totalOutputTokens,
    totalEstimatedUsd: Number(totalEstimatedUsd.toFixed(6)),
    totalCalls: rows.length,
    byProvider,
    months: [...monthsSet].sort((a, b) => b.localeCompare(a)),
    currentMonth,
  };
}

/**
 * Consulta detalhada paginada (30 registros por página) filtrada pelo mês selecionado
 * (padrão: mês atual), modelo ativo e/ou provedor, retornando apenas os 30 itens da página atual.
 */
export async function getAiUsageDetailPage(params: {
  month?: string;
  provider?: string;
  model?: string;
  page?: number;
  pageSize?: number;
}): Promise<AiUsageDetailPage> {
  const pageSize = Math.min(50, Math.max(1, params.pageSize ?? 30));
  const month = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : currentMonthKey();
  const { startIso, endIso } = monthBoundsIso(month);
  const provider = params.provider?.trim() || undefined;
  const model = params.model?.trim() || undefined;

  // 1. Agrupamento mensal (respeitando filtro de provedor/modelo quando ativo)
  const allForMonthly = await fetchAllUsageMeta({ provider, model });
  const monthlyMap = new Map<string, MonthlyUsageGroup>();
  monthlyMap.set(month, { month, calls: 0, inputTokens: 0, outputTokens: 0, estimatedUsd: 0 });
  const curMonth = currentMonthKey();
  if (!monthlyMap.has(curMonth)) {
    monthlyMap.set(curMonth, { month: curMonth, calls: 0, inputTokens: 0, outputTokens: 0, estimatedUsd: 0 });
  }
  for (const r of allForMonthly) {
    const ym = brDateKey(r.createdAt).slice(0, 7);
    const gMonth = monthlyMap.get(ym) ?? { month: ym, calls: 0, inputTokens: 0, outputTokens: 0, estimatedUsd: 0 };
    gMonth.calls += 1;
    gMonth.inputTokens += r.inputTokens;
    gMonth.outputTokens += r.outputTokens;
    gMonth.estimatedUsd = Number((gMonth.estimatedUsd + r.estimatedUsd).toFixed(6));
    monthlyMap.set(ym, gMonth);
  }
  const months = [...monthlyMap.values()].sort((a, b) => b.month.localeCompare(a.month));

  // 2. Registros do mês selecionado para consumo diário e paginação (30 por página)
  const monthRows = allForMonthly.filter((r) => r.createdAt >= startIso && r.createdAt < endIso);

  const dailyMap = new Map<string, DailyUsageGroup>();
  let monthInputTokens = 0;
  let monthOutputTokens = 0;
  let monthEstimatedUsd = 0;
  for (const r of monthRows) {
    monthInputTokens += r.inputTokens;
    monthOutputTokens += r.outputTokens;
    monthEstimatedUsd += r.estimatedUsd;
    const dk = brDateKey(r.createdAt);
    const dGroup = dailyMap.get(dk) ?? { date: dk, calls: 0, inputTokens: 0, outputTokens: 0, estimatedUsd: 0 };
    dGroup.calls += 1;
    dGroup.inputTokens += r.inputTokens;
    dGroup.outputTokens += r.outputTokens;
    dGroup.estimatedUsd = Number((dGroup.estimatedUsd + r.estimatedUsd).toFixed(6));
    dailyMap.set(dk, dGroup);
  }
  const dailySummary = [...dailyMap.values()].sort((a, b) => b.date.localeCompare(a.date));

  const totalCount = monthRows.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const page = Math.min(totalPages, Math.max(1, params.page ?? 1));
  const offset = (page - 1) * pageSize;

  let records: AiUsageRecord[];
  if (await hasUsageTable()) {
    let q = admin()
      .from("ai_token_usage")
      .select("id, provider, model, input_tokens, output_tokens, estimated_usd, source, channel, latency_ms, created_at")
      .gte("created_at", startIso)
      .lt("created_at", endIso)
      .order("created_at", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (provider) q = q.eq("provider", provider);
    if (model) q = q.eq("model", model);
    const { data } = await q;
    records = (data ?? []).map((r) => mapNativeRow(r as Record<string, unknown>));
  } else {
    records = monthRows.slice(offset, offset + pageSize);
  }

  return {
    month,
    months,
    dailySummary,
    records,
    totalCount,
    page,
    totalPages,
    pageSize,
    monthInputTokens,
    monthOutputTokens,
    monthEstimatedUsd: Number(monthEstimatedUsd.toFixed(6)),
  };
}
