"use client";

import { useMemo, useState, useTransition } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  Bot,
  CalendarDays,
  Check,
  CheckCircle2,
  Eye,
  Kanban,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Users,
  Video,
} from "lucide-react";
import { Badge, ComponentCard, StatCard } from "@/components/ui/page";
import { fmtDateTime, fmtMoney } from "@/lib/crm/format";
import { decideDealApprovalAction, upsertSalesTargetAction } from "@/app/app/dashboard-actions";
import type { ChatDrawerTarget, PipelineStageMetric, ProfileDashboardData } from "@/lib/dashboard/types";
import { PipelineStageModal } from "./PipelineStageModal";
import {
  GoalProgressBar,
  GroupedGoalBarChart,
  PipelineHealthBars,
  SlaCountdownBadge,
} from "./DashboardCharts";

export function DirectorDashboard({
  data,
  isReadOnly,
  onOpenChat,
  onMutated,
  hideSalesGoals = true,
}: {
  data: ProfileDashboardData;
  isReadOnly: boolean;
  onOpenChat: (target: ChatDrawerTarget) => void;
  onMutated: () => void;
  hideSalesGoals?: boolean;
}) {
  const [selectedExec, setSelectedExec] = useState<string>("all");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState(() => String(data.goal?.planned ?? 0));
  const [isPending, startTransition] = useTransition();
  const [inspectedStage, setInspectedStage] = useState<PipelineStageMetric | null>(null);
  const [perfSortKey, setPerfSortKey] = useState<"name" | "focus" | "realized" | "active_leads" | "week_meetings" | "overdue_fups" | "conversion_pct">("active_leads");
  const [perfSortAsc, setPerfSortAsc] = useState(false);

  const togglePerfSort = (key: typeof perfSortKey) => {
    if (perfSortKey === key) setPerfSortAsc((v) => !v);
    else {
      setPerfSortKey(key);
      setPerfSortAsc(key === "name" || key === "focus");
    }
  };

  const sortedPerf = useMemo(() => {
    const copy = [...data.executive_performance];
    copy.sort((a, b) => {
      if (perfSortKey === "name" || perfSortKey === "focus") {
        const cmp = String(a[perfSortKey] ?? "").localeCompare(String(b[perfSortKey] ?? ""), "pt-BR");
        return perfSortAsc ? cmp : -cmp;
      }
      const diff = Number(a[perfSortKey] ?? 0) - Number(b[perfSortKey] ?? 0);
      return perfSortAsc ? diff : -diff;
    });
    return copy;
  }, [data.executive_performance, perfSortKey, perfSortAsc]);

  const totalActiveLeads = useMemo(
    () => data.executive_performance.reduce((s, e) => s + Number(e.active_leads || 0), 0),
    [data.executive_performance],
  );
  const avgConversionPct = useMemo(() => {
    const withLeads = data.executive_performance.filter((e) => e.active_leads > 0 || e.conversion_pct > 0);
    if (withLeads.length === 0) return 0;
    const sum = withLeads.reduce((s, e) => s + Number(e.conversion_pct || 0), 0);
    return Number((sum / withLeads.length).toFixed(1));
  }, [data.executive_performance]);

  const filteredMeetings = useMemo(() => {
    if (selectedExec === "all") return data.meetings_schedule;
    return data.meetings_schedule.filter((m) => m.assigned_user_id === selectedExec);
  }, [data.meetings_schedule, selectedExec]);

  const handleApproval = (dealId: string, decision: "approved" | "revision_requested") => {
    setPendingId(dealId);
    setFeedback(null);
    startTransition(async () => {
      const res = await decideDealApprovalAction(dealId, decision);
      setPendingId(null);
      setFeedback({ ok: res.ok, text: res.ok ? (res.message || "Atualizado.") : res.error });
      if (res.ok) onMutated();
    });
  };

  const handleSaveGlobalTarget = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(targetInput.replace(",", "."));
    if (!Number.isFinite(val) || val < 0) return;
    startTransition(async () => {
      const res = await upsertSalesTargetAction(null, data.month_ref, val);
      setFeedback({ ok: res.ok, text: res.ok ? (res.message || "Meta salva.") : res.error });
      if (res.ok) {
        setEditingTarget(false);
        onMutated();
      }
    });
  };

  const goal = data.goal ?? { month_ref: data.month_ref, planned: 0, realized: 0, attainment_pct: 0 };
  const pipeline = data.pipeline ?? {
    total_open: 0,
    weighted_open: 0,
    open_count: 0,
    stalled_count: 0,
    oldest_stalled_days: 0,
    oldest_stalled_title: null,
    stages: [],
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.ok
              ? "border-success-200 bg-success-50 text-success-700 dark:border-success-500/30 dark:bg-success-500/10 dark:text-success-300"
              : "border-error-200 bg-error-50 text-error-700 dark:border-error-500/30 dark:bg-error-500/10 dark:text-error-300"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* A. Cards de Indicadores (5 cards na mesma linha em telas largas) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {!hideSalesGoals && (
        <div className="card-highlight flex h-full flex-col justify-between p-5">
          <div className="flex items-start justify-between gap-2">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-cyan-electric">
              <Target className="h-5 w-5" />
            </span>
            <div className="text-right">
              <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                Planejado vs. Realizado
              </span>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => {
                    setTargetInput(String(goal.planned));
                    setEditingTarget((v) => !v);
                  }}
                  className="ml-2 cursor-pointer text-[11px] font-semibold text-brand-500 hover:underline dark:text-cyan-electric"
                >
                  {editingTarget ? "Fechar" : "Ajustar meta"}
                </button>
              )}
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold tracking-tight text-navy-900 dark:text-white">
            {fmtMoney(goal.realized)}
          </div>
          <div className="mt-2">
            <GoalProgressBar
              planned={goal.planned}
              realized={goal.realized}
              attainmentPct={goal.attainment_pct}
              compact
            />
          </div>
          {editingTarget && !isReadOnly && (
            <form onSubmit={handleSaveGlobalTarget} className="mt-3 flex gap-1.5">
              <input
                type="number"
                min="0"
                step="100"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                placeholder="Meta R$"
                className="h-8 flex-1 rounded-lg border border-gray-300 bg-white px-2 text-xs text-navy-900 dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
              />
              <button type="submit" disabled={isPending} className="btn-navy h-8 px-2.5 text-[11px]">
                Salvar
              </button>
            </form>
          )}
        </div>
        )}

        <StatCard
          icon={Kanban}
          tone="cyan"
          label="Pipeline Comercial Ativo"
          value={fmtMoney(pipeline.total_open)}
          hint={
            <span>
              {pipeline.open_count} aberto(s) · Ponderado:{" "}
              <strong className="text-navy-900 dark:text-white">{fmtMoney(pipeline.weighted_open)}</strong>
            </span>
          }
        />

        <StatCard
          icon={CalendarDays}
          tone="emerald"
          label="Reuniões & Conversão"
          value={data.meetings_kpi.confirmed_count}
          hint={
            <span>
              Formulário: <strong>{data.meetings_kpi.form_completion_pct}%</strong> · No-show sem.:{" "}
              <strong className={data.meetings_kpi.no_show_week_count > 0 ? "text-error-600 dark:text-error-400" : ""}>
                {data.meetings_kpi.no_show_week_count}
              </strong>
            </span>
          }
        />

        <StatCard
          icon={Bot}
          tone="navy"
          label="Operação IA & Omnichannel"
          value={`${data.omnichannel.total_30d} atend.`}
          hint={
            <div className="space-y-0.5">
              <div>
                IG {data.omnichannel.by_channel.instagram} · WA {data.omnichannel.by_channel.whatsapp} · Site{" "}
                {data.omnichannel.by_channel.webchat}
              </div>
              <div className="font-semibold text-success-600 dark:text-success-400">
                Economia IA: {fmtMoney(data.omnichannel.ai_savings_brl)} ({data.omnichannel.ai_resolved_count} 100% IA)
              </div>
            </div>
          }
        />

        <StatCard
          icon={Users}
          tone="cyan"
          label="Leads Ativos & Conversão"
          value={totalActiveLeads}
          hint={
            <span>
              Conv. média: <strong>{avgConversionPct}%</strong> ·{" "}
              {data.executive_performance.length} profissional(is)
            </span>
          }
        />

        <StatCard
          icon={AlertTriangle}
          tone={data.fup_summary.total_overdue > 0 || pipeline.stalled_count > 0 ? "amber" : "emerald"}
          label="Saúde de FUP & SLA"
          value={data.fup_summary.total_overdue + pipeline.stalled_count}
          hint={
            <span>
              FUPs atrasados: <strong>{data.fup_summary.total_overdue}</strong> · Parados:{" "}
              <strong>{pipeline.stalled_count}</strong>
            </span>
          }
        />
      </div>

      {/* B+C. Esquerda: Planejado vs Realizado compacto + Aprovações & Agenda | Direita: Saúde do Pipeline alinhada */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        <div className="flex flex-col gap-5 lg:col-span-7">
          <ComponentCard
            title="Planejado vs. Realizado (Últimos 6 meses)"
            desc="Evolução mensal de metas do empreendimento versus negócios ganhos (won)."
            actions={
              <Badge color="cyan" variant="light">
                Mês ref. {data.month_ref}
              </Badge>
            }
          >
            <GroupedGoalBarChart
              compact
              data={data.monthly_series.map((m) => ({
                label: m.label,
                planned: Number(m.planned || 0),
                realized: Number(m.realized || 0),
              }))}
            />
          </ComponentCard>

          <div className="grid flex-1 grid-cols-1 gap-5 md:grid-cols-2">
            <ComponentCard
              title="Aprovações Pendentes (Alçada Diretoria)"
              desc="Condições comerciais especiais aguardando decisão de alçada."
              className="h-full"
              highlight={data.pending_approvals.length > 0}
              actions={
                <Badge color={data.pending_approvals.length > 0 ? "warning" : "success"} variant="light">
                  {data.pending_approvals.length} pendente(s)
                </Badge>
              }
            >
              {data.pending_approvals.length === 0 ? (
                <div className="flex items-center gap-2 rounded-xl border border-dashed border-gray-200 px-4 py-6 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
                  <CheckCircle2 className="h-4 w-4 text-success-500" />
                  Nenhuma aprovação pendente de alçada no momento.
                </div>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-white/5">
                  {data.pending_approvals.map((item) => {
                    const busy = isPending && pendingId === item.id;
                    return (
                      <li key={item.id} className="flex flex-col gap-2.5 py-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-navy-900 dark:text-white">{item.title}</span>
                            <Badge color="primary" variant="light">
                              {fmtMoney(item.amount)}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-gray-500 dark:text-gray-400">
                            {item.brand_or_company || item.contact_name} · Executivo: <strong>{item.executive_name}</strong>
                          </p>
                          {item.approval_notes && (
                            <p className="text-[11px] italic text-gray-600 dark:text-gray-300">
                              “{item.approval_notes}”
                            </p>
                          )}
                        </div>
                        {!isReadOnly && (
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleApproval(item.id, "approved")}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-success-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-success-700 disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" /> Aprovar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleApproval(item.id, "revision_requested")}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-warning-300 bg-warning-50 px-3 py-1.5 text-[11px] font-semibold text-warning-800 transition hover:bg-warning-100 disabled:opacity-50 dark:border-warning-500/30 dark:bg-warning-500/10 dark:text-warning-300"
                            >
                              <RotateCcw className="h-3.5 w-3.5" /> Revisar
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </ComponentCard>

            <ComponentCard
              title="Agenda Consolidada da Operação"
              desc="Reuniões confirmadas da semana atual."
              className="h-full"
              actions={
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-gray-400" />
                  <select
                    value={selectedExec}
                    onChange={(e) => setSelectedExec(e.target.value)}
                    aria-label="Filtrar agenda por executivo"
                    className="h-8 rounded-lg border border-gray-200 bg-white px-2.5 text-xs text-navy-900 dark:border-gray-700 dark:bg-charcoal-900 dark:text-white"
                  >
                    <option value="all">Todos executivos</option>
                    {data.executives.map((ex) => (
                      <option key={ex.user_id} value={ex.user_id}>
                        {ex.name}
                      </option>
                    ))}
                  </select>
                </div>
              }
            >
              {filteredMeetings.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 px-4 py-6 text-center text-xs text-gray-400 dark:border-gray-800">
                  Nenhuma reunião confirmada para o filtro selecionado.
                </div>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-white/5">
                  {filteredMeetings.slice(0, 8).map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-navy-900 dark:text-white">
                          <span>{m.lead_name}</span>
                          {m.brand_name && (
                            <Badge color="cyan" variant="light">
                              {m.brand_name}
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                          {fmtDateTime(m.scheduled_at)} · Executivo: <strong>{m.executive_name}</strong>
                        </p>
                      </div>
                      {m.meeting_url ? (
                        <a
                          href={m.meeting_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-secondary shrink-0 px-2.5 py-1.5 text-[11px]"
                        >
                          <Video className="h-3.5 w-3.5 text-brand-500" /> Sala
                        </a>
                      ) : (
                        <Badge color="neutral" variant="light">
                          Confirmada
                        </Badge>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </ComponentCard>
          </div>
        </div>

        <ComponentCard
          title="Saúde do Pipeline por Etapa"
          desc="Ordene, filtre etapas e clique em Detalhes para abrir os negócios."
          className="flex h-full flex-col lg:col-span-5"
          actions={
            pipeline.stalled_count > 0 ? (
              <Badge color="error" variant="light">
                {pipeline.stalled_count} parado(s)
              </Badge>
            ) : (
              <Badge color="success" variant="light">
                Saudável
              </Badge>
            )
          }
        >
          <PipelineHealthBars
            interactive
            stages={pipeline.stages}
            stalledTotal={pipeline.stalled_count}
            onInspectStage={(stage) => setInspectedStage(stage)}
          />
        </ComponentCard>
      </div>

      {inspectedStage && (
        <PipelineStageModal
          stage={inspectedStage}
          onClose={() => setInspectedStage(null)}
        />
      )}

      {/* E. Tabela: Performance da Equipe Comercial */}
      <ComponentCard
        title="Performance da Equipe Comercial"
        desc="Atingimento individual, leads ativos, reuniões na semana, atrasos de FUP e conversão."
        actions={
          <Badge color="neutral" variant="light">
            FUPs atrasados totais: {data.fup_summary.total_overdue}
          </Badge>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-gray-100 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:border-white/10 dark:text-gray-400">
                <th className="py-2.5 pr-3">
                  <button type="button" onClick={() => togglePerfSort("name")} className="inline-flex cursor-pointer items-center gap-1 hover:text-navy-900 dark:hover:text-white">
                    Executivo <ArrowUpDown className={`h-3 w-3 ${perfSortKey === "name" ? "text-brand-600" : "opacity-40"}`} />
                  </button>
                </th>
                <th className="px-3 py-2.5">
                  <button type="button" onClick={() => togglePerfSort("focus")} className="inline-flex cursor-pointer items-center gap-1 hover:text-navy-900 dark:hover:text-white">
                    Carteira / Foco <ArrowUpDown className={`h-3 w-3 ${perfSortKey === "focus" ? "text-brand-600" : "opacity-40"}`} />
                  </button>
                </th>
                {!hideSalesGoals && (
                  <th className="px-3 py-2.5">
                    <button type="button" onClick={() => togglePerfSort("realized")} className="inline-flex cursor-pointer items-center gap-1 hover:text-navy-900 dark:hover:text-white">
                      Meta vs. Realizado <ArrowUpDown className={`h-3 w-3 ${perfSortKey === "realized" ? "text-brand-600" : "opacity-40"}`} />
                    </button>
                  </th>
                )}
                <th className="px-3 py-2.5 text-right">
                  <button type="button" onClick={() => togglePerfSort("active_leads")} className="inline-flex cursor-pointer items-center gap-1 hover:text-navy-900 dark:hover:text-white">
                    Leads Ativos <ArrowUpDown className={`h-3 w-3 ${perfSortKey === "active_leads" ? "text-brand-600" : "opacity-40"}`} />
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right">
                  <button type="button" onClick={() => togglePerfSort("week_meetings")} className="inline-flex cursor-pointer items-center gap-1 hover:text-navy-900 dark:hover:text-white">
                    Reuniões (Sem) <ArrowUpDown className={`h-3 w-3 ${perfSortKey === "week_meetings" ? "text-brand-600" : "opacity-40"}`} />
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right">
                  <button type="button" onClick={() => togglePerfSort("overdue_fups")} className="inline-flex cursor-pointer items-center gap-1 hover:text-navy-900 dark:hover:text-white">
                    FUPs Atrasados <ArrowUpDown className={`h-3 w-3 ${perfSortKey === "overdue_fups" ? "text-brand-600" : "opacity-40"}`} />
                  </button>
                </th>
                <th className="pl-3 py-2.5 text-right">
                  <button type="button" onClick={() => togglePerfSort("conversion_pct")} className="inline-flex cursor-pointer items-center gap-1 hover:text-navy-900 dark:hover:text-white">
                    Conversão <ArrowUpDown className={`h-3 w-3 ${perfSortKey === "conversion_pct" ? "text-brand-600" : "opacity-40"}`} />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-white/5">
              {sortedPerf.length === 0 ? (
                <tr>
                  <td colSpan={hideSalesGoals ? 6 : 7} className="py-6 text-center text-gray-400">
                    Nenhum executivo ativo encontrado neste empreendimento.
                  </td>
                </tr>
              ) : (
                sortedPerf.map((ex) => {
                  const attPct = ex.planned > 0 ? Math.round((ex.realized / ex.planned) * 100) : 0;
                  return (
                    <tr key={ex.user_id} className="hover:bg-gray-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pr-3 font-semibold text-navy-900 dark:text-white">
                        {ex.name}
                      </td>
                      <td className="px-3 py-3 text-gray-500 dark:text-gray-400">{ex.focus}</td>
                      {!hideSalesGoals && (
                        <td className="min-w-[180px] px-3 py-3">
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span className="font-semibold text-navy-900 dark:text-white">
                              {fmtMoney(ex.realized)}
                            </span>
                            <span className="text-gray-400">
                              / {fmtMoney(ex.planned)} ({attPct}%)
                            </span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
                            <div
                              className={`h-full rounded-full ${
                                attPct >= 80
                                  ? "bg-success-500"
                                  : attPct >= 50
                                    ? "bg-warning-500"
                                    : "bg-error-500"
                              }`}
                              style={{ width: `${Math.min(100, attPct)}%` }}
                            />
                          </div>
                        </td>
                      )}
                      <td className="px-3 py-3 text-right tabular-nums font-medium text-gray-700 dark:text-gray-200">
                        {ex.active_leads}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums font-medium text-gray-700 dark:text-gray-200">
                        {ex.week_meetings}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <Badge color={ex.overdue_fups > 0 ? "error" : "success"} variant="light">
                          {ex.overdue_fups}
                        </Badge>
                      </td>
                      <td className="pl-3 py-3 text-right tabular-nums font-bold text-navy-900 dark:text-cyan-electric">
                        {ex.conversion_pct}%
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </ComponentCard>

      {/* F. Supervisão Somente Leitura (Matriz Seção 2): Alertas Críticos IA, Caixa de Distribuição & Carteira */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <ComponentCard
          title="Alertas Críticos da IA"
          desc="Somente leitura (sem ruído operacional)."
          actions={
            <Badge color={data.handoff_alerts.length > 0 ? "warning" : "neutral"} variant="light">
              <AlertTriangle className="h-3 w-3" /> {data.handoff_alerts.length}
            </Badge>
          }
        >
          {data.handoff_alerts.length === 0 ? (
            <p className="text-xs text-gray-400">Nenhum alerta crítico pendente.</p>
          ) : (
            <ul className="space-y-2.5">
              {data.handoff_alerts.slice(0, 5).map((h) => (
                <li
                  key={h.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-gray-100 p-2.5 dark:border-white/5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-navy-900 dark:text-white">
                      {h.lead_name}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-gray-500 dark:text-gray-400">
                      {h.ai_handoff_reason}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenChat({
                        conversationId: h.id,
                        leadName: h.lead_name,
                        channel: h.channel,
                        brandInfo: h.brand_info,
                        leadScore: h.lead_score,
                        dealStage: h.deal_stage,
                        handoffReason: h.ai_handoff_reason,
                      })
                    }
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-gray-200 px-2 py-1 text-[11px] font-semibold text-gray-600 hover:border-brand-300 hover:text-brand-600 dark:border-gray-700 dark:text-gray-300"
                  >
                    <Eye className="h-3 w-3" /> Ver
                  </button>
                </li>
              ))}
            </ul>
          )}
        </ComponentCard>

        <ComponentCard
          title="Caixa de Distribuição"
          desc="Visão somente leitura (gerida pelo Gerente)."
          actions={
            <Badge color={data.distribution_queue.length > 0 ? "warning" : "success"} variant="light">
              {data.distribution_queue.length} na fila
            </Badge>
          }
        >
          {data.distribution_queue.length === 0 ? (
            <p className="text-xs text-gray-400">Caixa zerada — todas as reuniões distribuídas.</p>
          ) : (
            <ul className="space-y-2">
              {data.distribution_queue.slice(0, 5).map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-gray-100 p-2.5 text-xs dark:border-white/5"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-navy-900 dark:text-white">{item.lead_name}</div>
                    <div className="truncate text-[11px] text-gray-500">
                      {item.brand_name || (item.looking_for_franchise ? "Busca franquia" : "Sem marca")}
                    </div>
                  </div>
                  <SlaCountdownBadge slaDueIso={item.sla_assign_due_at} createdAtIso={item.created_at} />
                </li>
              ))}
            </ul>
          )}
        </ComponentCard>

        <ComponentCard
          title="Carteira de Marcas"
          desc="Regras automáticas de roteamento (leitura)."
          actions={
            <Badge color="info" variant="light">
              {data.brand_assignments.length} regra(s)
            </Badge>
          }
        >
          {data.brand_assignments.length === 0 ? (
            <p className="text-xs text-gray-400">Nenhuma marca vinculada ainda.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {data.brand_assignments.slice(0, 6).map((b) => (
                <li
                  key={b.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-2.5 py-2 dark:bg-white/[0.03]"
                >
                  <span className="truncate font-semibold text-navy-900 dark:text-white">{b.brand_name}</span>
                  <span className="shrink-0 text-[11px] text-gray-500 dark:text-gray-400">
                    → {b.executive_name}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </ComponentCard>
      </div>
    </div>
  );
}
