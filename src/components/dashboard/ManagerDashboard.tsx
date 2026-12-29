"use client";

import { useState, useTransition } from "react";
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Inbox,
  MessageSquare,
  Plus,
  Route,
  Target,
  Trash2,
  UserCheck,
  Video,
} from "lucide-react";
import { Badge, ComponentCard, StatCard } from "@/components/ui/page";
import { fmtDateTime, fmtMoney } from "@/lib/crm/format";
import {
  assignDistributionMeetingAction,
  deleteBrandAssignmentAction,
  upsertBrandAssignmentAction,
  upsertSalesTargetAction,
} from "@/app/app/dashboard-actions";
import { DemandRadarCard } from "@/components/dashboard/DemandRadarCard";
import type { ChatDrawerTarget, ProfileDashboardData } from "@/lib/dashboard/types";
import {
  GoalProgressBar,
  GroupedGoalBarChart,
  SlaCountdownBadge,
} from "./DashboardCharts";

export function ManagerDashboard({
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
  const [assigneeByMeeting, setAssigneeByMeeting] = useState<Record<string, string>>({});
  const [brandInput, setBrandInput] = useState("");
  const [brandExecId, setBrandExecId] = useState(data.executives[0]?.user_id ?? "");
  const [targetExecId, setTargetExecId] = useState(data.executives[0]?.user_id ?? "");
  const [targetAmount, setTargetAmount] = useState("");
  const [showTargetForm, setShowTargetForm] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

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

  const handleAssignMeeting = (meetingId: string) => {
    const execId = assigneeByMeeting[meetingId] || data.executives[0]?.user_id || "";
    if (!execId) {
      setFeedback({ ok: false, text: "Selecione um Executivo Comercial para atribuir." });
      return;
    }
    setPendingId(meetingId);
    setFeedback(null);
    startTransition(async () => {
      const res = await assignDistributionMeetingAction(meetingId, execId);
      setPendingId(null);
      setFeedback({ ok: res.ok, text: res.ok ? (res.message || "Atribuído.") : res.error });
      if (res.ok) onMutated();
    });
  };

  const handleAddBrandRule = (e: React.FormEvent) => {
    e.preventDefault();
    const execId = brandExecId || data.executives[0]?.user_id || "";
    if (!brandInput.trim() || !execId) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await upsertBrandAssignmentAction(brandInput, execId);
      setFeedback({ ok: res.ok, text: res.ok ? (res.message || "Regra salva.") : res.error });
      if (res.ok) {
        setBrandInput("");
        onMutated();
      }
    });
  };

  const handleDeleteBrandRule = (id: string) => {
    setPendingId(id);
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteBrandAssignmentAction(id);
      setPendingId(null);
      setFeedback({ ok: res.ok, text: res.ok ? (res.message || "Regra removida.") : res.error });
      if (res.ok) onMutated();
    });
  };

  const handleSaveExecTarget = (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(targetAmount.replace(",", "."));
    if (!Number.isFinite(val) || val < 0) return;
    startTransition(async () => {
      const res = await upsertSalesTargetAction(targetExecId || null, data.month_ref, val);
      setFeedback({ ok: res.ok, text: res.ok ? (res.message || "Meta atualizada.") : res.error });
      if (res.ok) {
        setTargetAmount("");
        setShowTargetForm(false);
        onMutated();
      }
    });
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

      {/* A. Bloco Prioridade Máxima: Caixa de Distribuição (Marca sem Executivo, SLA 2h) */}
      <ComponentCard
        title="Caixa de Distribuição · Reuniões sem Executivo"
        desc="Leads sem correspondência na Carteira de Marcas aguardando atribuição dentro do SLA de 2 horas."
        highlight={data.distribution_queue.length > 0}
        actions={
          <Badge color={data.distribution_queue.length > 0 ? "error" : "success"} variant="solid">
            <Inbox className="h-3.5 w-3.5" />
            {data.distribution_queue.length} pendente(s)
          </Badge>
        }
      >
        {data.distribution_queue.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-success-200 bg-success-50/40 px-4 py-5 text-xs font-medium text-success-700 dark:border-success-500/20 dark:bg-success-500/5 dark:text-success-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Caixa de Distribuição zerada! Todas as reuniões confirmadas já possuem Executivo Comercial responsável.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {data.distribution_queue.map((item) => {
              const selectedExec = assigneeByMeeting[item.id] ?? data.executives[0]?.user_id ?? "";
              const busy = isPending && pendingId === item.id;
              return (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-warning-200 bg-warning-50/35 p-4 dark:border-warning-500/30 dark:bg-warning-500/5"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-bold text-navy-900 dark:text-white">
                        {item.lead_name}
                      </span>
                      <SlaCountdownBadge
                        slaDueIso={item.sla_assign_due_at}
                        createdAtIso={item.created_at}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <Badge color="navy" variant="light">
                        {item.brand_name
                          ? `Marca: ${item.brand_name}`
                          : item.looking_for_franchise
                            ? "Sem marca • Busca Franquia"
                            : "Sem marca • Novo Negócio"}
                      </Badge>
                      <Badge color="info" variant="light">
                        {item.channel.toUpperCase()}
                      </Badge>
                    </div>
                    <p className="text-xs text-gray-600 dark:text-gray-300">
                      Reunião: <strong>{fmtDateTime(item.scheduled_at)}</strong>
                      {item.lead_phone ? ` · ${item.lead_phone}` : ""}
                    </p>
                  </div>

                  {!isReadOnly && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-warning-200/70 pt-3 dark:border-warning-500/20">
                      <select
                        value={selectedExec}
                        onChange={(e) =>
                          setAssigneeByMeeting((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        aria-label={`Executivo para ${item.lead_name}`}
                        className="h-9 min-w-[150px] flex-1 rounded-xl border border-gray-300 bg-white px-2.5 text-xs text-navy-900 dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
                      >
                        {data.executives.map((ex) => (
                          <option key={ex.user_id} value={ex.user_id}>
                            {ex.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy || !selectedExec}
                        onClick={() => handleAssignMeeting(item.id)}
                        className="btn-navy h-9 px-3.5 text-xs disabled:opacity-50"
                      >
                        <UserCheck className="h-3.5 w-3.5 text-cyan-electric" />
                        Atribuir & Confirmar
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </ComponentCard>

      {/* B. KPIs & Radar de Gargalos (4 Cards) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 md:gap-5">
        {!hideSalesGoals && (
        <div className="card flex h-full flex-col justify-between p-5">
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
                  onClick={() => setShowTargetForm((v) => !v)}
                  className="ml-1.5 cursor-pointer text-[11px] font-semibold text-brand-500 hover:underline dark:text-cyan-electric"
                >
                  {showTargetForm ? "Fechar" : "Metas"}
                </button>
              )}
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold text-navy-900 dark:text-white">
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
          {showTargetForm && !isReadOnly && (
            <form onSubmit={handleSaveExecTarget} className="mt-3 space-y-1.5 border-t border-gray-100 pt-2.5 dark:border-white/10">
              <select
                value={targetExecId}
                onChange={(e) => setTargetExecId(e.target.value)}
                className="h-8 w-full rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
              >
                <option value="">Meta Global da Equipe</option>
                {data.executives.map((ex) => (
                  <option key={ex.user_id} value={ex.user_id}>
                    {ex.name}
                  </option>
                ))}
              </select>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min="0"
                  step="100"
                  required
                  value={targetAmount}
                  onChange={(e) => setTargetAmount(e.target.value)}
                  placeholder="Valor R$"
                  className="h-8 flex-1 rounded-lg border border-gray-300 bg-white px-2 text-xs dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
                />
                <button type="submit" disabled={isPending} className="btn-navy h-8 px-2.5 text-[11px]">
                  Salvar
                </button>
              </div>
            </form>
          )}
        </div>
        )}

        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            const first = data.handoff_alerts[0];
            if (first) {
              onOpenChat({
                conversationId: first.id,
                leadName: first.lead_name,
                channel: first.channel,
                brandInfo: first.brand_info,
                leadScore: first.lead_score,
                dealStage: first.deal_stage,
                handoffReason: first.ai_handoff_reason,
              });
            }
          }}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && data.handoff_alerts[0]) {
              const first = data.handoff_alerts[0];
              onOpenChat({
                conversationId: first.id,
                leadName: first.lead_name,
                channel: first.channel,
                brandInfo: first.brand_info,
                leadScore: first.lead_score,
                dealStage: first.deal_stage,
                handoffReason: first.ai_handoff_reason,
              });
            }
          }}
          className="cursor-pointer"
        >
          <StatCard
            icon={Bot}
            tone={data.omnichannel.handoff_alerts_count > 0 ? "red" : "emerald"}
            highlight={data.omnichannel.handoff_alerts_count > 0}
            label="Alertas IA (Ação Humana)"
            value={data.omnichannel.handoff_alerts_count}
            hint={
              data.handoff_alerts.length > 0
                ? "Clique para intervir no Drawer de Chat"
                : "Sem alertas pendentes na equipe"
            }
          />
        </div>

        <StatCard
          icon={AlertTriangle}
          tone={pipeline.stalled_count > 0 ? "amber" : "cyan"}
          label="Negócios Parados > Limite"
          value={pipeline.stalled_count}
          hint={
            pipeline.oldest_stalled_title
              ? `Mais antigo: ${pipeline.oldest_stalled_title} (${pipeline.oldest_stalled_days}d)`
              : `Pipeline ativo: ${fmtMoney(pipeline.total_open)}`
          }
        />

        <StatCard
          icon={CalendarClock}
          tone={data.fup_summary.total_overdue > 0 ? "red" : "emerald"}
          label="FUPs Vencidos (Equipe)"
          value={data.fup_summary.total_overdue}
          hint={`Hoje: ${data.fup_summary.total_today} · Total pendente: ${data.fup_summary.total_pending}`}
        />
      </div>

      {/* C. Gráfico por Executivo & Agenda Unificada */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <ComponentCard
          title="Planejado vs. Realizado por Executivo"
          desc={`Comparativo individual da equipe comercial no mês ${data.month_ref}.`}
          className="lg:col-span-7"
        >
          <GroupedGoalBarChart
            data={data.executive_performance.map((ex) => ({
              label: ex.name.split(" ")[0] || ex.name,
              planned: Number(ex.planned || 0),
              realized: Number(ex.realized || 0),
            }))}
          />
        </ComponentCard>

        <ComponentCard
          title="Agenda Unificada da Equipe"
          desc="Todas as reuniões confirmadas na semana."
          className="lg:col-span-5"
          actions={
            <Badge color="cyan" variant="light">
              <CalendarDays className="h-3 w-3" /> {data.meetings_schedule.length}
            </Badge>
          }
        >
          {data.meetings_schedule.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 px-4 py-6 text-center text-xs text-gray-400 dark:border-gray-800">
              Nenhuma reunião confirmada nesta semana.
            </div>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-white/5">
              {data.meetings_schedule.slice(0, 7).map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-navy-900 dark:text-white">
                      {m.lead_name}{" "}
                      {m.brand_name && (
                        <span className="font-normal text-brand-600 dark:text-cyan-electric">
                          · {m.brand_name}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      {fmtDateTime(m.scheduled_at)} · {m.executive_name}
                    </p>
                  </div>
                  {m.meeting_url && (
                    <a
                      href={m.meeting_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary shrink-0 px-2 py-1 text-[11px]"
                    >
                      <Video className="h-3 w-3" /> Sala
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </ComponentCard>
      </div>

      {/* D. Gestão de Regras de Roteamento (Carteira de Marcas) + Alertas IA da Equipe */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <ComponentCard
          title="Carteira de Marcas → Executivo (Regras de Roteamento)"
          desc="Normalização automática (sem acentos/maiúsculas) para rotear reuniões instantaneamente."
          className="lg:col-span-7"
          actions={
            <Badge color="primary" variant="light">
              <Route className="h-3 w-3" /> {data.brand_assignments.length} marca(s)
            </Badge>
          }
        >
          {!isReadOnly && (
            <form onSubmit={handleAddBrandRule} className="mb-4 flex flex-wrap items-center gap-2">
              <input
                type="text"
                required
                minLength={2}
                value={brandInput}
                onChange={(e) => setBrandInput(e.target.value)}
                placeholder="Nome da Marca (ex.: Cacau Show, Renner...)"
                className="h-9 min-w-[180px] flex-1 rounded-xl border border-gray-300 bg-white px-3 text-xs text-navy-900 dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
              />
              <select
                value={brandExecId}
                onChange={(e) => setBrandExecId(e.target.value)}
                aria-label="Executivo Responsável"
                className="h-9 min-w-[160px] rounded-xl border border-gray-300 bg-white px-3 text-xs text-navy-900 dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
              >
                {data.executives.map((ex) => (
                  <option key={ex.user_id} value={ex.user_id}>
                    {ex.name}
                  </option>
                ))}
              </select>
              <button type="submit" disabled={isPending || !brandInput.trim()} className="btn-navy h-9 px-3.5 text-xs">
                <Plus className="h-3.5 w-3.5 text-cyan-electric" /> Salvar Regra
              </button>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-[11px] font-semibold uppercase text-gray-500 dark:border-white/10">
                  <th className="py-2 pr-3">Marca</th>
                  <th className="px-3 py-2">Executivo Responsável</th>
                  <th className="px-3 py-2">Roteamento</th>
                  {!isReadOnly && <th className="pl-3 py-2 text-right">Ação</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                {data.brand_assignments.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-5 text-center text-gray-400">
                      Nenhuma marca cadastrada. Cadastre acima para ativar o roteamento automático.
                    </td>
                  </tr>
                ) : (
                  data.brand_assignments.map((b) => (
                    <tr key={b.id} className="hover:bg-gray-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3 font-semibold text-navy-900 dark:text-white">
                        {b.brand_name}
                      </td>
                      <td className="px-3 py-2.5 text-gray-700 dark:text-gray-200">{b.executive_name}</td>
                      <td className="px-3 py-2.5">
                        <Badge color="success" variant="light">
                          Automático
                        </Badge>
                      </td>
                      {!isReadOnly && (
                        <td className="pl-3 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={isPending && pendingId === b.id}
                            onClick={() => handleDeleteBrandRule(b.id)}
                            className="cursor-pointer rounded-lg p-1.5 text-gray-400 transition hover:bg-error-50 hover:text-error-600 dark:hover:bg-error-500/15"
                            title="Remover regra"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </ComponentCard>

        <ComponentCard
          title="Supervisão de Inbox · Alertas Milla IA"
          desc="Todas as conversas da equipe aguardando primeira resposta humana."
          className="lg:col-span-5"
          actions={
            <Badge color={data.handoff_alerts.length > 0 ? "error" : "success"} variant="light">
              {data.handoff_alerts.length} alerta(s)
            </Badge>
          }
        >
          {data.handoff_alerts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 px-4 py-6 text-center text-xs text-gray-400 dark:border-gray-800">
              Nenhum alerta de handoff aberto na equipe.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {data.handoff_alerts.slice(0, 6).map((h) => (
                <li
                  key={h.id}
                  className="flex items-start justify-between gap-2.5 rounded-xl border border-gray-100 p-3 dark:border-white/5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-navy-900 dark:text-white">
                        {h.lead_name}
                      </span>
                      <Badge color="info" variant="light">
                        {h.channel}
                      </Badge>
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] text-gray-500 dark:text-gray-400">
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
                    className="btn-navy shrink-0 px-2.5 py-1.5 text-[11px]"
                  >
                    <MessageSquare className="h-3 w-3 text-cyan-electric" /> Intervir
                  </button>
                </li>
              ))}
            </ul>
          )}
        </ComponentCard>
      </div>

      {/* Visões Somente Leitura (Matriz Seção 2): Aprovações Pendentes + Radar de Demandas */}
      {data.pending_approvals.length > 0 && (
        <ComponentCard
          title="Aprovações Pendentes na Diretoria (Somente Leitura)"
          desc="Acompanhe os negócios da equipe que aguardam alçada da Diretoria."
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.pending_approvals.map((ap) => (
              <div key={ap.id} className="rounded-xl border border-gray-200 p-3 text-xs dark:border-gray-800">
                <div className="font-bold text-navy-900 dark:text-white">{ap.title}</div>
                <div className="mt-0.5 text-[11px] text-gray-500">
                  {ap.executive_name} · <strong>{fmtMoney(ap.amount)}</strong>
                </div>
              </div>
            ))}
          </div>
        </ComponentCard>
      )}

      {(data.demand_radar_open.length > 0 || data.demand_radar_history.length > 0) && (
        <DemandRadarCard
          initialItems={data.demand_radar_open}
          initialHistoryItems={data.demand_radar_history}
          canWrite={false}
        />
      )}
    </div>
  );
}
