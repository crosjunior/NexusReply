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
import { BarList, Badge, PageHeader, StatCard } from "@/components/ui/page";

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

  const [
    dealsRes,
    stagesRes,
    ticketsRes,
    convsRes,
    aiUsageRes,
    queuesRes,
    kbDocsRes,
    automationsRes,
    auditRes,
    privacyRes,
  ] = await Promise.all([
    db
      .from("deals")
      .select("id, value, status, stage_id, expected_close_date")
      .in("workspace_id", scopeIds)
      .is("deleted_at", null)
      .limit(2000),
    db
      .from("pipeline_stages")
      .select("id, name, probability, color")
      .in("workspace_id", scopeIds)
      .limit(300),
    db
      .from("tickets")
      .select("id, status, priority, channel, sla_breached, csat, queue_id")
      .in("workspace_id", scopeIds)
      .is("deleted_at", null)
      .limit(2000),
    db
      .from("conversations")
      .select("id, channel, status, queue_id, conv_tags, last_message_preview, created_at, last_message_at, topic, first_inbound_at, first_response_at, resolved_at, human_handoff, reopen_count")
      .in("workspace_id", scopeIds)
      .gte("last_message_at", sinceIso)
      .limit(1000),
    db
      .from("ai_token_usage")
      .select("estimated_usd, channel")
      .in("workspace_id", scopeIds)
      .gte("created_at", sinceIso)
      .limit(2000),
    db.from("queues").select("id, name").in("workspace_id", scopeIds).limit(200),
    db
      .from("knowledge_documents")
      .select("id, status, valid_until")
      .in("workspace_id", scopeIds)
      .limit(500),
    db
      .from("automations")
      .select("id, status, run_count")
      .in("workspace_id", scopeIds)
      .limit(200),
    db
      .from("audit_logs")
      .select("id, action, entity, summary, created_at, severity")
      .in("workspace_id", scopeIds)
      .order("created_at", { ascending: false })
      .limit(8),
    db
      .from("privacy_requests")
      .select("id, status")
      .in("workspace_id", scopeIds)
      .limit(500),
  ]);

  const deals = dealsRes.data ?? [];
  const stages = stagesRes.data ?? [];
  const stageMap = new Map(stages.map((s) => [s.id as string, { name: s.name as string, probability: Number(s.probability) || 0, color: s.color as string }]));

  const openDeals = deals.filter((d) => d.status === "open");
  const wonDeals = deals.filter((d) => d.status === "won");
  const lostDeals = deals.filter((d) => d.status === "lost");
  const closedDealsCount = wonDeals.length + lostDeals.length;

  const totalOpenValue = openDeals.reduce((s, d) => s + (Number(d.value) || 0), 0);
  const totalWeightedValue = openDeals.reduce((s, d) => {
    const prob = stageMap.get(d.stage_id as string)?.probability ?? 0;
    return s + weightedValue(Number(d.value) || 0, prob);
  }, 0);
  const totalWonValue = wonDeals.reduce((s, d) => s + (Number(d.value) || 0), 0);

  const openDealsByStage = new Map<string, { count: number; value: number }>();
  for (const d of openDeals) {
    const sid = d.stage_id as string;
    const prev = openDealsByStage.get(sid) ?? { count: 0, value: 0 };
    prev.count += 1;
    prev.value += Number(d.value) || 0;
    openDealsByStage.set(sid, prev);
  }

  const stageBreakdown = (() => {
    if (scopeIds.length <= 1) {
      return stages
        .map((s) => {
          const agg = openDealsByStage.get(s.id as string);
          return {
            label: `${s.name} (${agg?.count ?? 0})`,
            value: agg?.value ?? 0,
            color: (s.color as string) || "#3B82F6",
          };
        })
        .filter((i) => i.value > 0);
    }
    const grouped = new Map<string, { name: string; count: number; value: number; color: string }>();
    for (const s of stages) {
      const agg = openDealsByStage.get(s.id as string);
      if (!agg || agg.value <= 0) continue;
      const key = String(s.name || "").trim().toLowerCase();
      const prev = grouped.get(key) ?? {
        name: String(s.name),
        count: 0,
        value: 0,
        color: (s.color as string) || "#3B82F6",
      };
      prev.count += agg.count;
      prev.value += agg.value;
      grouped.set(key, prev);
    }
    return Array.from(grouped.values()).map((g) => ({
      label: `${g.name} (${g.count})`,
      value: g.value,
      color: g.color,
    }));
  })();

  const forecast = forecastByMonth(
    openDeals.map((d) => ({
      value: Number(d.value) || 0,
      expected_close_date: (d.expected_close_date as string) ?? null,
      status: d.status as string,
      probability: stageMap.get(d.stage_id as string)?.probability ?? 0,
    })),
  );

  // Suporte & SLA
  const tickets = ticketsRes.data ?? [];
  const breached = tickets.filter((t) => !!t.sla_breached).length;
  const slaCompliance = tickets.length ? Math.round(((tickets.length - breached) / tickets.length) * 100) : 100;
  const csatScores = tickets.map((t) => t.csat).filter((v): v is number => typeof v === "number" && v > 0);
  const avgCsat = csatScores.length ? (csatScores.reduce((a, b) => a + b, 0) / csatScores.length).toFixed(1) : "—";

  const ticketByPriority = ["P1", "P2", "P3", "P4"].map((p) => ({
    label: p,
    value: tickets.filter((t) => t.priority === p).length,
    color: p === "P1" ? "#dc2626" : p === "P2" ? "#d97706" : p === "P3" ? "#2563eb" : "#71717a",
  }));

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
  const queues = queuesRes.data ?? [];
  const queueNameMap = new Map(queues.map((q) => [q.id as string, q.name as string]));

  const areaConvs =
    areaFilter === "all"
      ? allConvs
      : allConvs.filter((c) => resolveConversationArea({ conv_tags: (c.conv_tags as string[]) ?? [] }) === areaFilter);

  const convs =
    channelFilter === "all"
      ? areaConvs
      : areaConvs.filter((c) => (c.channel || "instagram") === channelFilter);

  const aiUsageRows = (aiUsageRes.data ?? []) as Array<{ estimated_usd?: number | null; channel?: string | null }>;
  const totalAiCostUsd = aiUsageRows
    .filter((u) => channelFilter === "all" || !u.channel || u.channel === channelFilter)
    .reduce((acc, u) => acc + (Number(u.estimated_usd) || 0), 0);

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
      label: q.name as string,
      value: queueCounts.get(q.id as string) ?? 0,
      color: "#6366f1",
    }))
    .filter((item) => item.value > 0);

  // Conhecimento & Automações
  const kbDocs = kbDocsRes.data ?? [];
  const todayIso = new Date().toISOString().slice(0, 10);
  const expiredDocs = kbDocs.filter((d) => d.valid_until && String(d.valid_until) < todayIso).length;
  const activeAutos = (automationsRes.data ?? []).filter((a) => a.status === "active");
  const totalAutoRuns = (automationsRes.data ?? []).reduce((s, a) => s + (Number(a.run_count) || 0), 0);
  const openPrivacy = (privacyRes.data ?? []).filter((p) => p.status === "open" || p.status === "in_progress").length;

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
              { key: "whatsapp", label: "WhatsApp" },
              { key: "instagram", label: "Instagram" },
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
          hint={`Ponderado: ${fmtMoney(totalWeightedValue)} · ${openDeals.length} negócios`}
          tone="brand"
          href="/app/deals"
        />
        <StatCard
          icon={Kanban}
          label="Receita ganha"
          value={fmtMoney(totalWonValue)}
          hint={`Taxa de conversão: ${pct(wonDeals.length, closedDealsCount)}% (${wonDeals.length} ganhos)`}
          tone="emerald"
          href="/app/deals"
        />
        <StatCard
          icon={Ticket}
          label="Cumprimento de SLA"
          value={`${pct(tickets.length - breached, tickets.length)}%`}
          hint={`${tickets.length} chamados · CSAT médio: ${avgCsat}`}
          tone={slaCompliance < 85 ? "amber" : "sky"}
          href="/app/tickets"
        />
        <StatCard
          icon={Bot}
          label="Automações & Conhecimento"
          value={`${totalAutoRuns} execuções`}
          hint={`${activeAutos.length} automações ativas · ${expiredDocs} docs vencidos`}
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
              <div className="text-lg font-extrabold text-zinc-900">{kbDocs.length}</div>
              <div className="text-zinc-500">Documentos</div>
            </div>
            <div className="rounded-xl bg-emerald-50 p-3">
              <div className="text-lg font-extrabold text-emerald-700">
                {kbDocs.filter((d) => d.status === "ready").length}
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
            {(auditRes.data ?? []).map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg bg-zinc-50 px-2.5 py-1.5">
                <span className="truncate text-zinc-700">{a.summary || `${a.action} ${a.entity}`}</span>
                <span className="shrink-0 text-[11px] text-zinc-400">
                  {new Date(a.created_at as string).toLocaleDateString("pt-BR")}
                </span>
              </div>
            ))}
            {(auditRes.data ?? []).length === 0 && <p className="text-xs text-zinc-400">Sem eventos recentes.</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
