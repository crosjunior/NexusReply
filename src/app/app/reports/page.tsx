import Link from "next/link";
import { BarChart3, BookOpen, Bot, CheckCircle2, Clock, Coins, Kanban, MessageSquare, RotateCcw, ShieldCheck, Ticket, TrendingUp, Timer } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { fmtMoney, pct } from "@/lib/crm/format";
import { forecastByMonth, weightedValue } from "@/lib/crm/pipelines";
import { AREA_META, SERVICE_AREAS, isValidAreaFilter, resolveConversationArea } from "@/lib/crm/areas";
import {
  classifyConversationTopic,
  computeAgentAnalytics,
  formatMinutesCompact,
  formatSecondsCompact,
  type AnalyticsConversationRow,
} from "@/lib/crm/agent-analytics";
import { loadWorkspaceActiveChannels } from "@/lib/channels/active-channels";
import { BarList, Badge, PageHeader, StatCard } from "@/components/ui/page";
import {
  CommercialPerformancePanel,
  type CommercialPerformanceData,
} from "@/components/reports/CommercialPerformancePanel";

export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ area?: string; period?: string; channel?: string }>;
}) {
  const [params, ctx] = await Promise.all([searchParams, getCrmContext()]);
  const areaFilter = isValidAreaFilter(params.area) ? params.area : "all";
  const periodDays = params.period === "7d" ? 7 : params.period === "90d" ? 90 : 30;
  const channelFilter =
    params.channel === "whatsapp" || params.channel === "instagram" || params.channel === "site"
      ? params.channel
      : "all";
  const sinceIso = new Date(Date.now() - periodDays * 86400_000).toISOString();

  const db = admin();
  const scopeIds = ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];

  type RpcReportSummary = {
    deals?: {
      open_count?: number;
      won_count?: number;
      lost_count?: number;
      open_value?: number;
      weighted_value?: number;
      won_value?: number;
      by_stage?: Array<{ stage_id: string; name: string; color: string; count: number; value: number }>;
      open_forecast_rows?: Array<{
        value: number;
        expected_close_date: string | null;
        status: string;
        probability: number;
      }>;
    };
    tickets?: {
      total?: number;
      breached?: number;
      csat_avg?: number | null;
      csat_count?: number;
      p1?: number;
      p2?: number;
      p3?: number;
      p4?: number;
    };
    ai_costs?: Array<{ channel?: string | null; total_usd?: number | null }>;
    kb?: { total?: number; ready?: number; expired?: number };
    automations?: { active_count?: number; total_runs?: number };
    privacy?: { open_count?: number };
    audit?: Array<{ id: string; action: string; entity: string; summary: string | null; created_at: string; severity: string | null }>;
    queues?: Array<{ id: string; name: string }>;
  };

  // Onda única: RPC agregada de relatórios + RPC de performance comercial (RBAC) + conversas + canais ativos
  const [rpcRes, perfRpcRes, convsRes, activeChInfo] = await Promise.all([
    db.rpc("get_reports_summary", { p_workspace_ids: scopeIds, p_since: sinceIso }),
    db.rpc("get_commercial_performance_report", {
      p_workspace_ids: scopeIds,
      p_user_id: ctx.userId,
      p_role: ctx.isSuperAdmin ? "administrador" : ctx.profile,
      p_from: sinceIso,
      p_to: new Date().toISOString(),
      p_pipeline_id: null,
    }),
    db
      .from("conversations")
      .select("id, channel, status, queue_id, conv_tags, last_message_preview, created_at, last_message_at, topic, first_inbound_at, first_response_at, resolved_at, human_handoff, reopen_count")
      .in("workspace_id", scopeIds)
      .gte("last_message_at", sinceIso)
      .limit(1000),
    loadWorkspaceActiveChannels(ctx.workspaceId),
  ]);

  let commercialPerformance: CommercialPerformanceData | null =
    !perfRpcRes.error && perfRpcRes.data && typeof perfRpcRes.data === "object"
      ? (perfRpcRes.data as CommercialPerformanceData)
      : null;

  // Fallback TypeScript caso a migration 0076 ainda não esteja aplicada no banco
  if (!commercialPerformance) {
    const roleNorm = (ctx.isSuperAdmin ? "administrador" : ctx.profile).toLowerCase();
    const scopeMode: CommercialPerformanceData["scope_mode"] =
      roleNorm === "administrador" || roleNorm === "diretor"
        ? "all"
        : roleNorm === "gestor" || roleNorm === "supervisor" || roleNorm === "coordenador"
          ? "team"
          : "self";
    const [memRes, dealsFbRes, actsFbRes, stagesFbRes] = await Promise.all([
      db.from("workspace_members").select("user_id, display_name, email, job_title").in("workspace_id", scopeIds).eq("status", "active").limit(200),
      db.from("deals").select("id, owner_user_id, stage_id, status, value, created_at, updated_at, closed_at").in("workspace_id", scopeIds).is("deleted_at", null).gte("created_at", sinceIso).limit(2000),
      db.from("activities").select("owner_user_id, type").in("workspace_id", scopeIds).in("type", ["call", "meeting", "message", "email"]).gte("created_at", sinceIso).limit(3000),
      db.from("pipeline_stages").select("id, name, color, position, is_won, is_lost, pipeline_id, pipelines!inner(workspace_id)").in("pipelines.workspace_id", scopeIds).order("position", { ascending: true }).limit(50),
    ]);
    const allowedSet = scopeMode === "self" ? new Set([ctx.userId]) : null;
    const rawDeals = ((dealsFbRes.data ?? []) as Array<{ id: string; owner_user_id: string | null; stage_id: string | null; status: string; value: number | null; created_at: string; updated_at: string; closed_at: string | null }>).filter((d) => !allowedSet || (d.owner_user_id && allowedSet.has(d.owner_user_id)));
    const rawActs = ((actsFbRes.data ?? []) as Array<{ owner_user_id: string | null }>).filter((a) => !allowedSet || (a.owner_user_id && allowedSet.has(a.owner_user_id)));
    const byUser = new Map<string, { name: string; job_title: string | null; won: number; open: number; lost: number; wonVal: number; openVal: number; prospects: number; cycleSum: number }>();
    for (const m of (memRes.data ?? []) as Array<{ user_id: string; display_name: string | null; email: string | null; job_title: string | null }>) {
      if (allowedSet && !allowedSet.has(m.user_id)) continue;
      if (!byUser.has(m.user_id)) {
        byUser.set(m.user_id, { name: m.display_name || m.email || "Profissional", job_title: m.job_title, won: 0, open: 0, lost: 0, wonVal: 0, openVal: 0, prospects: 0, cycleSum: 0 });
      }
    }
    for (const d of rawDeals) {
      if (!d.owner_user_id) continue;
      const entry = byUser.get(d.owner_user_id);
      if (!entry) continue;
      const v = Number(d.value) || 0;
      if (d.status === "won") {
        entry.won += 1;
        entry.wonVal += v;
        const days = Math.max(0, (new Date(d.closed_at || d.updated_at).getTime() - new Date(d.created_at).getTime()) / 86_400_000);
        entry.cycleSum += days;
      } else if (d.status === "lost") {
        entry.lost += 1;
      } else {
        entry.open += 1;
        entry.openVal += v;
      }
    }
    for (const a of rawActs) {
      if (a.owner_user_id && byUser.has(a.owner_user_id)) byUser.get(a.owner_user_id)!.prospects += 1;
    }
    const ranking = Array.from(byUser.entries()).map(([user_id, s]) => {
      const total = s.won + s.open + s.lost;
      return {
        user_id,
        name: s.name,
        avatar_url: null,
        job_title: s.job_title,
        signed_contracts: s.won,
        prospecting_count: s.prospects,
        open_deals: s.open,
        lost_deals: s.lost,
        won_value: s.wonVal,
        open_value: s.openVal,
        avg_cycle_days: s.won > 0 ? Number((s.cycleSum / s.won).toFixed(1)) : 0,
        conversion_pct: total > 0 ? Number(((s.won / total) * 100).toFixed(1)) : 0,
      };
    });
    const stagesRaw = (stagesFbRes.data ?? []) as Array<{ id: string; name: string; color: string | null; position: number; is_won: boolean | null; is_lost: boolean | null }>;
    const stageCounts = new Map<string, { count: number; value: number }>();
    for (const d of rawDeals) {
      if (!d.stage_id) continue;
      const cur = stageCounts.get(d.stage_id) ?? { count: 0, value: 0 };
      cur.count += 1;
      cur.value += Number(d.value) || 0;
      stageCounts.set(d.stage_id, cur);
    }
    commercialPerformance = {
      scope_mode: scopeMode,
      ranking,
      status_breakdown: {
        open_count: rawDeals.filter((d) => d.status === "open").length,
        open_value: rawDeals.filter((d) => d.status === "open").reduce((s, d) => s + (Number(d.value) || 0), 0),
        won_count: rawDeals.filter((d) => d.status === "won").length,
        won_value: rawDeals.filter((d) => d.status === "won").reduce((s, d) => s + (Number(d.value) || 0), 0),
        lost_count: rawDeals.filter((d) => d.status === "lost").length,
        lost_value: rawDeals.filter((d) => d.status === "lost").reduce((s, d) => s + (Number(d.value) || 0), 0),
        total_count: rawDeals.length,
      },
      funnel_evolution: stagesRaw.map((st) => {
        const agg = stageCounts.get(st.id) ?? { count: 0, value: 0 };
        return {
          stage_id: st.id,
          name: st.name,
          color: st.color || "#3B82F6",
          position: st.position,
          is_won: Boolean(st.is_won),
          is_lost: Boolean(st.is_lost),
          entered_count: agg.count,
          current_count: agg.count,
          current_value: agg.value,
          avg_days: 0,
          median_days: 0,
          conversion_to_next_pct: null,
          is_bottleneck: false,
        };
      }),
    };
  }

  let openDealsCount = 0;
  let wonDealsCount = 0;
  let closedDealsCount = 0;
  let totalOpenValue = 0;
  let totalWeightedValue = 0;
  let totalWonValue = 0;
  let stageBreakdown: Array<{ label: string; value: number; color: string }> = [];
  let forecast: ReturnType<typeof forecastByMonth> = [];

  let ticketsTotal = 0;
  let breached = 0;
  let slaCompliance = 100;
  let avgCsat = "—";
  let ticketByPriority: Array<{ label: string; value: number; color: string }> = [];

  let queues: Array<{ id: string; name: string }> = [];
  let totalAiCostUsd = 0;
  let kbTotal = 0;
  let kbReady = 0;
  let expiredDocs = 0;
  let activeAutosCount = 0;
  let totalAutoRuns = 0;
  let openPrivacy = 0;
  let auditRows: Array<{ id: string; action: string; entity: string; summary: string | null; created_at: string; severity?: string | null }> = [];

  if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object") {
    const s = rpcRes.data as RpcReportSummary;
    const d = s.deals ?? {};
    openDealsCount = Number(d.open_count ?? 0);
    wonDealsCount = Number(d.won_count ?? 0);
    closedDealsCount = wonDealsCount + Number(d.lost_count ?? 0);
    totalOpenValue = Number(d.open_value ?? 0);
    totalWeightedValue = Number(d.weighted_value ?? 0);
    totalWonValue = Number(d.won_value ?? 0);

    const byStage = d.by_stage ?? [];
    if (scopeIds.length <= 1) {
      stageBreakdown = byStage
        .filter((st) => Number(st.value) > 0)
        .map((st) => ({
          label: `${st.name} (${Number(st.count) || 0})`,
          value: Number(st.value) || 0,
          color: st.color || "#3B82F6",
        }));
    } else {
      const grouped = new Map<string, { name: string; count: number; value: number; color: string }>();
      for (const st of byStage) {
        const val = Number(st.value) || 0;
        if (val <= 0) continue;
        const key = String(st.name || "").trim().toLowerCase();
        const prev = grouped.get(key) ?? {
          name: String(st.name || ""),
          count: 0,
          value: 0,
          color: st.color || "#3B82F6",
        };
        prev.count += Number(st.count) || 0;
        prev.value += val;
        grouped.set(key, prev);
      }
      stageBreakdown = Array.from(grouped.values()).map((g) => ({
        label: `${g.name} (${g.count})`,
        value: g.value,
        color: g.color,
      }));
    }

    forecast = forecastByMonth(
      (d.open_forecast_rows ?? []).map((row) => ({
        value: Number(row.value) || 0,
        expected_close_date: row.expected_close_date ?? null,
        status: row.status || "open",
        probability: Number(row.probability) || 0,
      })),
    );

    const t = s.tickets ?? {};
    ticketsTotal = Number(t.total ?? 0);
    breached = Number(t.breached ?? 0);
    slaCompliance = ticketsTotal ? Math.round(((ticketsTotal - breached) / ticketsTotal) * 100) : 100;
    avgCsat = t.csat_avg !== null && t.csat_avg !== undefined && Number(t.csat_count ?? 0) > 0 ? Number(t.csat_avg).toFixed(1) : "—";
    ticketByPriority = [
      { label: "P1", value: Number(t.p1 ?? 0), color: "#dc2626" },
      { label: "P2", value: Number(t.p2 ?? 0), color: "#d97706" },
      { label: "P3", value: Number(t.p3 ?? 0), color: "#2563eb" },
      { label: "P4", value: Number(t.p4 ?? 0), color: "#71717a" },
    ];

    totalAiCostUsd = (s.ai_costs ?? [])
      .filter((u) => channelFilter === "all" || !u.channel || u.channel === channelFilter)
      .reduce((acc, u) => acc + (Number(u.total_usd) || 0), 0);

    queues = s.queues ?? [];
    kbTotal = Number(s.kb?.total ?? 0);
    kbReady = Number(s.kb?.ready ?? 0);
    expiredDocs = Number(s.kb?.expired ?? 0);
    activeAutosCount = Number(s.automations?.active_count ?? 0);
    totalAutoRuns = Number(s.automations?.total_runs ?? 0);
    openPrivacy = Number(s.privacy?.open_count ?? 0);
    auditRows = s.audit ?? [];
  } else {
    // Fallback defensivo caso a RPC ainda não exista no banco
    const [dealsRes, stagesRes, ticketsRes, aiUsageRes, queuesRes, kbDocsRes, automationsRes, auditRes, privacyRes] =
      await Promise.all([
        db.from("deals").select("id, value, status, stage_id, expected_close_date").in("workspace_id", scopeIds).is("deleted_at", null).limit(2000),
        db.from("pipeline_stages").select("id, name, probability, color").in("workspace_id", scopeIds).limit(300),
        db.from("tickets").select("id, status, priority, channel, sla_breached, csat, queue_id").in("workspace_id", scopeIds).is("deleted_at", null).limit(2000),
        db.from("ai_token_usage").select("estimated_usd, channel").in("workspace_id", scopeIds).gte("created_at", sinceIso).limit(2000),
        db.from("queues").select("id, name").in("workspace_id", scopeIds).limit(200),
        db.from("knowledge_documents").select("id, status, valid_until").in("workspace_id", scopeIds).limit(500),
        db.from("automations").select("id, status, run_count").in("workspace_id", scopeIds).limit(200),
        db.from("audit_logs").select("id, action, entity, summary, created_at, severity").in("workspace_id", scopeIds).order("created_at", { ascending: false }).limit(8),
        db.from("privacy_requests").select("id, status").in("workspace_id", scopeIds).limit(500),
      ]);

    const deals = dealsRes.data ?? [];
    const stages = stagesRes.data ?? [];
    const stageMap = new Map(stages.map((st) => [st.id as string, { name: st.name as string, probability: Number(st.probability) || 0, color: st.color as string }]));
    const openDeals = deals.filter((d) => d.status === "open");
    const wonDeals = deals.filter((d) => d.status === "won");
    const lostDeals = deals.filter((d) => d.status === "lost");
    openDealsCount = openDeals.length;
    wonDealsCount = wonDeals.length;
    closedDealsCount = wonDeals.length + lostDeals.length;
    totalOpenValue = openDeals.reduce((sum, d) => sum + (Number(d.value) || 0), 0);
    totalWeightedValue = openDeals.reduce((sum, d) => sum + weightedValue(Number(d.value) || 0, stageMap.get(d.stage_id as string)?.probability ?? 0), 0);
    totalWonValue = wonDeals.reduce((sum, d) => sum + (Number(d.value) || 0), 0);

    const openDealsByStage = new Map<string, { count: number; value: number }>();
    for (const d of openDeals) {
      const sid = d.stage_id as string;
      const prev = openDealsByStage.get(sid) ?? { count: 0, value: 0 };
      prev.count += 1;
      prev.value += Number(d.value) || 0;
      openDealsByStage.set(sid, prev);
    }
    stageBreakdown = stages
      .map((st) => {
        const agg = openDealsByStage.get(st.id as string);
        return { label: `${st.name} (${agg?.count ?? 0})`, value: agg?.value ?? 0, color: (st.color as string) || "#3B82F6" };
      })
      .filter((i) => i.value > 0);
    forecast = forecastByMonth(
      openDeals.map((d) => ({
        value: Number(d.value) || 0,
        expected_close_date: (d.expected_close_date as string) ?? null,
        status: d.status as string,
        probability: stageMap.get(d.stage_id as string)?.probability ?? 0,
      })),
    );

    const tickets = ticketsRes.data ?? [];
    ticketsTotal = tickets.length;
    breached = tickets.filter((t) => !!t.sla_breached).length;
    slaCompliance = ticketsTotal ? Math.round(((ticketsTotal - breached) / ticketsTotal) * 100) : 100;
    const csatScores = tickets.map((t) => t.csat).filter((v): v is number => typeof v === "number" && v > 0);
    avgCsat = csatScores.length ? (csatScores.reduce((a, b) => a + b, 0) / csatScores.length).toFixed(1) : "—";
    ticketByPriority = ["P1", "P2", "P3", "P4"].map((p) => ({
      label: p,
      value: tickets.filter((t) => t.priority === p).length,
      color: p === "P1" ? "#dc2626" : p === "P2" ? "#d97706" : p === "P3" ? "#2563eb" : "#71717a",
    }));

    const aiUsageRows = (aiUsageRes.data ?? []) as Array<{ estimated_usd?: number | null; channel?: string | null }>;
    totalAiCostUsd = aiUsageRows
      .filter((u) => channelFilter === "all" || !u.channel || u.channel === channelFilter)
      .reduce((acc, u) => acc + (Number(u.estimated_usd) || 0), 0);

    queues = (queuesRes.data ?? []) as Array<{ id: string; name: string }>;
    const kbDocs = kbDocsRes.data ?? [];
    const todayIso = new Date().toISOString().slice(0, 10);
    kbTotal = kbDocs.length;
    kbReady = kbDocs.filter((d) => d.status === "ready").length;
    expiredDocs = kbDocs.filter((d) => d.valid_until && String(d.valid_until) < todayIso).length;
    activeAutosCount = (automationsRes.data ?? []).filter((a) => a.status === "active").length;
    totalAutoRuns = (automationsRes.data ?? []).reduce((sum, a) => sum + (Number(a.run_count) || 0), 0);
    openPrivacy = (privacyRes.data ?? []).filter((p) => p.status === "open" || p.status === "in_progress").length;
    auditRows = (auditRes.data ?? []) as typeof auditRows;
  }

  // Canais & Áreas (com fallback caso migration 0015 ainda não tenha sido aplicada)
  let rawConvs = (convsRes.data ?? []) as Array<
    AnalyticsConversationRow & { queue_id?: string | null; conv_tags?: string[] | null; last_message_preview?: string | null }
  >;
  if (convsRes.error) {
    const fb = await db
      .from("conversations")
      .select("id, channel, status, queue_id, conv_tags, last_message_preview, created_at, last_message_at")
      .in("workspace_id", scopeIds)
      .gte("last_message_at", sinceIso)
      .limit(1000);
    rawConvs = ((fb.data ?? []) as typeof rawConvs).map((c) => ({
      ...c,
      topic: classifyConversationTopic(c.last_message_preview),
      human_handoff: c.status === "human",
      reopen_count: 0,
    }));
  }

  const allConvs = rawConvs.map((c) => ({
    ...c,
    topic: c.topic || classifyConversationTopic(c.last_message_preview),
  }));
  const queueNameMap = new Map(queues.map((q) => [q.id, q.name]));

  const areaConvs =
    areaFilter === "all"
      ? allConvs
      : allConvs.filter((c) => resolveConversationArea({ conv_tags: (c.conv_tags as string[]) ?? [] }) === areaFilter);

  const convs =
    channelFilter === "all"
      ? areaConvs
      : areaConvs.filter((c) => (c.channel || "instagram") === channelFilter);

  const agentAnalytics = computeAgentAnalytics(convs, totalAiCostUsd);

  const convByChannel = [
    { label: "WhatsApp", value: convs.filter((c) => c.channel === "whatsapp").length, color: "#16a34a" },
    { label: "Instagram", value: convs.filter((c) => c.channel === "instagram").length, color: "#db2777" },
    ...(convs.some((c) => c.channel === "site")
      ? [{ label: "Site", value: convs.filter((c) => c.channel === "site").length, color: "#00D4FF" }]
      : []),
  ];

  const areaCounts = new Map<string, number>();
  for (const c of allConvs) {
    const ak = resolveConversationArea({ conv_tags: (c.conv_tags as string[]) ?? [] });
    areaCounts.set(ak, (areaCounts.get(ak) ?? 0) + 1);
  }

  const convByArea = SERVICE_AREAS.map((ak) => ({
    label: AREA_META[ak].label,
    value: areaCounts.get(ak) ?? 0,
    color: ak === "commercial" ? "#d97706" : ak === "relationship" ? "#e11d48" : "#0284c7",
  }));

  const queueCounts = new Map<string, number>();
  for (const c of convs) {
    if (c.queue_id) {
      queueCounts.set(c.queue_id, (queueCounts.get(c.queue_id) ?? 0) + 1);
    }
  }

  const convByQueue = queues
    .map((q) => ({
      label: q.name,
      value: queueCounts.get(q.id) ?? 0,
      color: "#6366f1",
    }))
    .filter((item) => item.value > 0);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <PageHeader
        icon={BarChart3}
        title="Relatórios e Analytics"
        description="Visão consolidada de receita, funil comercial, SLA de chamados, canais, conhecimento, IA e governança."
        breadcrumb={[{ label: "Operação" }, { label: "Relatórios" }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {ctx.viewMode === "workspace" && (
              <Badge color="cyan" variant="light">
                Consolidado: {scopeIds.length} {scopeIds.length === 1 ? "empresa" : "empresas"}
              </Badge>
            )}
            <Link href="/app/reports/pilot" className="btn-secondary text-xs">
              Dashboard do Piloto
            </Link>
          </div>
        }
      />

      {commercialPerformance && (areaFilter === "all" || areaFilter === "commercial") && (
        <CommercialPerformancePanel data={commercialPerformance} />
      )}

      {/* Filtros por Módulo / Área, Período e Canal */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { key: "all", label: "Visão Geral" },
            ...SERVICE_AREAS.map((ak) => ({ key: ak, label: AREA_META[ak].label })),
          ].map((tab) => {
            const active = areaFilter === tab.key;
            return (
              <Link
                key={tab.key}
                href={`/app/reports?area=${tab.key}&period=${periodDays}d&channel=${channelFilter}`}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-brand-600 bg-brand-600 text-white shadow-xs"
                    : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5 text-xs">
            {[
              { key: "all", label: "Todos canais" },
              ...activeChInfo.activeChannels.map((c) => ({ key: c.id, label: c.shortLabel })),
              ...(channelFilter === "site" && !activeChInfo.hasSite
                ? [{ key: "site", label: "Chatbot do Site" }]
                : []),
            ].map((ch) => (
              <Link
                key={ch.key}
                href={`/app/reports?area=${areaFilter}&period=${periodDays}d&channel=${ch.key}`}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  channelFilter === ch.key ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                {ch.label}
              </Link>
            ))}
          </div>

          <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5 text-xs">
            {[7, 30, 90].map((d) => (
              <Link
                key={d}
                href={`/app/reports?area=${areaFilter}&period=${d}d&channel=${channelFilter}`}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  periodDays === d ? "bg-brand-600 text-white" : "text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                {d}d
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Painel: Eficiência e Eficácia do Agente de Atendimento */}
      <section className="card space-y-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-zinc-900">
              <Bot className="h-4 w-4 text-brand-600" /> Eficiência e Eficácia do Agente de Atendimento ({periodDays} dias)
            </h2>
            <p className="text-xs text-zinc-500">
              Indicadores pré-agregados de volume por assunto, velocidade, resolução autônoma sem humano, reaberturas e custo por resultado.
            </p>
          </div>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
            Custo total IA: US$ {agentAnalytics.totalAiCostUsd.toFixed(4)}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
            <div className="flex items-center justify-between text-[11px] font-medium text-zinc-500">
              <span>Conversas</span>
              <MessageSquare className="h-3.5 w-3.5 text-brand-600" />
            </div>
            <div className="mt-1 text-xl font-extrabold text-zinc-900">{agentAnalytics.totalConversations}</div>
            <div className="text-[11px] text-zinc-500">{agentAnalytics.resolvedCount} encerradas</div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
            <div className="flex items-center justify-between text-[11px] font-medium text-zinc-500">
              <span>1ª Resposta</span>
              <Timer className="h-3.5 w-3.5 text-sky-600" />
            </div>
            <div className="mt-1 text-xl font-extrabold text-zinc-900">
              {formatSecondsCompact(agentAnalytics.avgFirstResponseSec)}
            </div>
            <div className="text-[11px] text-zinc-500">Média entrada → resposta</div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
            <div className="flex items-center justify-between text-[11px] font-medium text-zinc-500">
              <span>Tempo Resolução</span>
              <Clock className="h-3.5 w-3.5 text-indigo-600" />
            </div>
            <div className="mt-1 text-xl font-extrabold text-zinc-900">
              {formatMinutesCompact(agentAnalytics.avgResolutionMin)}
            </div>
            <div className="text-[11px] text-zinc-500">Início → encerramento</div>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
            <div className="flex items-center justify-between text-[11px] font-medium text-emerald-700">
              <span>Sem Humano</span>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            </div>
            <div className="mt-1 text-xl font-extrabold text-emerald-800">{agentAnalytics.autonomousPct}%</div>
            <div className="text-[11px] text-emerald-700">
              {agentAnalytics.autonomousResolvedCount} resolvidas pelo agente
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
            <div className="flex items-center justify-between text-[11px] font-medium text-amber-800">
              <span>Reaberturas</span>
              <RotateCcw className="h-3.5 w-3.5 text-amber-600" />
            </div>
            <div className="mt-1 text-xl font-extrabold text-amber-900">{agentAnalytics.reopenRatePct}%</div>
            <div className="text-[11px] text-amber-800">
              {agentAnalytics.reopenedConversations} conversa(s) · {agentAnalytics.totalReopens}x
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
            <div className="flex items-center justify-between text-[11px] font-medium text-zinc-500">
              <span>Custo / Resultado</span>
              <Coins className="h-3.5 w-3.5 text-emerald-600" />
            </div>
            <div className="mt-1 text-xl font-extrabold text-zinc-900">
              {agentAnalytics.costPerResultUsd !== null ? `US$ ${agentAnalytics.costPerResultUsd.toFixed(4)}` : "—"}
            </div>
            <div className="text-[11px] text-zinc-500">Custo ÷ resolvidas</div>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Volume por Assunto</h3>
            <BarList
              items={agentAnalytics.byTopic.map((t) => ({
                label: t.label,
                value: t.total,
                color: t.color,
              }))}
            />
          </div>

          <div className="lg:col-span-2 overflow-x-auto">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-500">
              Eficiência por Assunto
            </h3>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-[10px] font-semibold uppercase text-zinc-500">
                <tr>
                  <th className="px-2.5 py-2">Assunto</th>
                  <th className="px-2 py-2 text-right">Vol.</th>
                  <th className="px-2 py-2 text-right">1ª Resp.</th>
                  <th className="px-2 py-2 text-right">Resolução</th>
                  <th className="px-2 py-2 text-right">Sem Humano</th>
                  <th className="px-2 py-2 text-right">Reabert.</th>
                  <th className="px-2 py-2 text-right">Custo/Res.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {agentAnalytics.byTopic.map((t) => (
                  <tr key={t.topic} className="hover:bg-zinc-50/70">
                    <td className="px-2.5 py-2 font-semibold text-zinc-800">
                      <span className="inline-block h-2 w-2 rounded-full mr-1.5" style={{ backgroundColor: t.color }} />
                      {t.label}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono">{t.total}</td>
                    <td className="px-2.5 py-2 text-right font-mono">{formatSecondsCompact(t.avgFirstResponseSec)}</td>
                    <td className="px-2.5 py-2 text-right font-mono">{formatMinutesCompact(t.avgResolutionMin)}</td>
                    <td className="px-2.5 py-2 text-right font-semibold text-emerald-700">{t.autonomousPct}%</td>
                    <td className="px-2.5 py-2 text-right text-amber-700">{t.reopenPct}%</td>
                    <td className="px-2.5 py-2 text-right font-mono">
                      {t.costPerResultUsd !== null ? `$${t.costPerResultUsd.toFixed(4)}` : "—"}
                    </td>
                  </tr>
                ))}
                {agentAnalytics.byTopic.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-6 text-center text-zinc-400">
                      Nenhuma conversa registrada no período selecionado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard
          icon={TrendingUp}
          label="Pipeline em aberto"
          value={fmtMoney(totalOpenValue)}
          hint={`Ponderado: ${fmtMoney(totalWeightedValue)} · ${openDealsCount} negócios`}
          tone="brand"
          href="/app/deals"
        />
        <StatCard
          icon={Kanban}
          label="Receita ganha"
          value={fmtMoney(totalWonValue)}
          hint={`Taxa de conversão: ${pct(wonDealsCount, closedDealsCount)}% (${wonDealsCount} ganhos)`}
          tone="emerald"
          href="/app/deals"
        />
        <StatCard
          icon={Ticket}
          label="Cumprimento de SLA"
          value={`${pct(ticketsTotal - breached, ticketsTotal)}%`}
          hint={`${ticketsTotal} chamados · CSAT médio: ${avgCsat}`}
          tone={slaCompliance < 85 ? "amber" : "sky"}
          href="/app/tickets"
        />
        <StatCard
          icon={Bot}
          label="Automações & Conhecimento"
          value={`${totalAutoRuns} execuções`}
          hint={`${activeAutosCount} automações ativas · ${expiredDocs} docs vencidos`}
          tone="zinc"
          href="/app/automations"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-zinc-900">1. Pipeline aberto por etapa</h2>
            <Link href="/app/deals" className="text-xs font-medium text-brand-700 hover:underline">
              Ver Kanban →
            </Link>
          </div>
          <BarList items={stageBreakdown} format={(v) => fmtMoney(v)} />
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="text-sm font-bold text-zinc-900">2. Forecast comercial por mês</h2>
          <BarList
            items={forecast.map((f) => ({
              label: `${f.month} (${f.count} neg. · bruto ${fmtMoney(f.total)})`,
              value: f.weighted,
              color: "#059669",
            }))}
            format={(v) => fmtMoney(v)}
          />
        </section>

        <section className="card space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-zinc-900">3. Chamados por prioridade</h2>
            <Link href="/app/tickets" className="text-xs font-medium text-brand-700 hover:underline">
              Abrir fila →
            </Link>
          </div>
          <BarList items={ticketByPriority} />
        </section>

        <section className="card space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <MessageSquare className="h-4 w-4 text-brand-600" /> 4. Volume de conversas por canal ({convs.length})
            </h2>
            <Link
              href={areaFilter === "all" ? "/app/inbox" : `/app/inbox?area=${areaFilter}`}
              className="text-xs font-medium text-brand-700 hover:underline"
            >
              Abrir Inbox →
            </Link>
          </div>
          <BarList items={convByChannel} />
        </section>

        <section className="card space-y-3 p-5">
          <h2 className="text-sm font-bold text-zinc-900">5. Atendimentos por Módulo / Área</h2>
          <BarList items={convByArea} />
        </section>

        <section className="card space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-zinc-900">6. Atendimentos por Fila Operacional</h2>
            <Link href="/app/company" className="text-xs font-medium text-brand-700 hover:underline">
              Gerenciar filas →
            </Link>
          </div>
          {convByQueue.length > 0 ? (
            <BarList items={convByQueue} />
          ) : (
            <p className="text-xs text-zinc-400">
              Nenhuma conversa atribuída a filas operacionais neste filtro ({queueNameMap.size} filas configuradas).
            </p>
          )}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <BookOpen className="h-4 w-4 text-brand-600" /> 5. Saúde da Base de Conhecimento
            </h2>
            <Link href="/app/knowledge" className="text-xs font-medium text-brand-700 hover:underline">
              Gerenciar →
            </Link>
          </div>
          <div className="grid grid-cols-3 gap-3 text-center text-xs">
            <div className="rounded-xl bg-zinc-50 p-3">
              <div className="text-lg font-extrabold text-zinc-900">{kbTotal}</div>
              <div className="text-zinc-500">Documentos</div>
            </div>
            <div className="rounded-xl bg-emerald-50 p-3">
              <div className="text-lg font-extrabold text-emerald-700">
                {kbReady}
              </div>
              <div className="text-emerald-700">Indexados</div>
            </div>
            <div className="rounded-xl bg-amber-50 p-3">
              <div className="text-lg font-extrabold text-amber-700">{expiredDocs}</div>
              <div className="text-amber-700">Vencidos</div>
            </div>
          </div>
        </section>

        <section className="card space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <ShieldCheck className="h-4 w-4 text-brand-600" /> 6. Governança, Auditoria & LGPD
            </h2>
            <Link href="/app/company" className="text-xs font-medium text-brand-700 hover:underline">
              Administração →
            </Link>
          </div>
          <p className="text-xs text-zinc-500">
            Solicitações LGPD pendentes: <span className="font-bold text-zinc-900">{openPrivacy}</span>
          </p>
          <div className="space-y-1.5 text-xs">
            {auditRows.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg bg-zinc-50 px-2.5 py-1.5">
                <span className="truncate text-zinc-700">{a.summary || `${a.action} ${a.entity}`}</span>
                <span className="shrink-0 text-[11px] text-zinc-400">
                  {new Date(a.created_at).toLocaleDateString("pt-BR")}
                </span>
              </div>
            ))}
            {auditRows.length === 0 && <p className="text-xs text-zinc-400">Sem eventos recentes.</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
