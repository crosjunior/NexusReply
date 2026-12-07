import Link from "next/link";
import { BarChart3, BookOpen, Bot, Kanban, MessageSquare, ShieldCheck, Ticket, TrendingUp } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { fmtMoney, pct } from "@/lib/crm/format";
import { forecastByMonth, weightedValue } from "@/lib/crm/pipelines";
import { AREA_META, SERVICE_AREAS, isValidAreaFilter, resolveConversationArea } from "@/lib/crm/areas";
import { BarList, PageHeader, StatCard } from "@/components/ui/page";

export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ area?: string }>;
}) {
  const params = await searchParams;
  const areaFilter = isValidAreaFilter(params.area) ? params.area : "all";
  const ctx = await getCrmContext();
  const db = admin();

  const [
    dealsRes,
    stagesRes,
    ticketsRes,
    convsRes,
    queuesRes,
    kbDocsRes,
    automationsRes,
    auditRes,
    privacyRes,
  ] = await Promise.all([
    db
      .from("deals")
      .select("id, value, status, stage_id, expected_close_date")
      .eq("workspace_id", ctx.workspaceId)
      .is("deleted_at", null),
    db
      .from("pipeline_stages")
      .select("id, name, probability, color")
      .eq("workspace_id", ctx.workspaceId),
    db
      .from("tickets")
      .select("id, status, priority, channel, sla_breached, csat, queue_id")
      .eq("workspace_id", ctx.workspaceId)
      .is("deleted_at", null),
    db
      .from("conversations")
      .select("id, channel, status, queue_id, conv_tags")
      .eq("workspace_id", ctx.workspaceId)
      .limit(1000),
    db.from("queues").select("id, name").eq("workspace_id", ctx.workspaceId),
    db
      .from("knowledge_documents")
      .select("id, status, valid_until")
      .eq("workspace_id", ctx.workspaceId),
    db
      .from("automations")
      .select("id, status, run_count")
      .eq("workspace_id", ctx.workspaceId),
    db
      .from("audit_logs")
      .select("id, action, entity, summary, created_at, severity")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(8),
    db
      .from("privacy_requests")
      .select("id, status")
      .eq("workspace_id", ctx.workspaceId),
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

  const stageBreakdown = stages
    .map((s) => {
      const matching = openDeals.filter((d) => d.stage_id === s.id);
      return {
        label: `${s.name} (${matching.length})`,
        value: matching.reduce((acc, d) => acc + (Number(d.value) || 0), 0),
        color: (s.color as string) || "#7c3aed",
      };
    })
    .filter((i) => i.value > 0);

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

  // Canais & Áreas
  const allConvs = convsRes.data ?? [];
  const queues = queuesRes.data ?? [];
  const queueNameMap = new Map(queues.map((q) => [q.id as string, q.name as string]));

  const convs =
    areaFilter === "all"
      ? allConvs
      : allConvs.filter((c) => resolveConversationArea({ conv_tags: (c.conv_tags as string[]) ?? [] }) === areaFilter);

  const convByChannel = [
    { label: "WhatsApp", value: convs.filter((c) => c.channel === "whatsapp").length, color: "#16a34a" },
    { label: "Instagram", value: convs.filter((c) => c.channel === "instagram").length, color: "#db2777" },
  ];

  const convByArea = SERVICE_AREAS.map((ak) => ({
    label: AREA_META[ak].label,
    value: allConvs.filter((c) => resolveConversationArea({ conv_tags: (c.conv_tags as string[]) ?? [] }) === ak).length,
    color: ak === "commercial" ? "#d97706" : ak === "relationship" ? "#e11d48" : "#0284c7",
  }));

  const convByQueue = queues
    .map((q) => ({
      label: q.name as string,
      value: convs.filter((c) => c.queue_id === q.id).length,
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
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={BarChart3}
        title="Relatórios e Analytics"
        description="Visão consolidada de receita, funil comercial, SLA de chamados, canais, conhecimento, IA e governança."
        breadcrumb={[{ label: "Operação" }, { label: "Relatórios" }]}
      />

      {/* Filtro por Módulo / Área */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { key: "all", label: "Visão Geral" },
          ...SERVICE_AREAS.map((ak) => ({ key: ak, label: AREA_META[ak].label })),
        ].map((tab) => {
          const active = areaFilter === tab.key;
          return (
            <Link
              key={tab.key}
              href={tab.key === "all" ? "/app/reports" : `/app/reports?area=${tab.key}`}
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
