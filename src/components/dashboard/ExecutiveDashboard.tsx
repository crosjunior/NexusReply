"use client";

import { useMemo, useState, useTransition } from "react";
import {
  Bot,
  CalendarDays,
  Check,
  CheckCircle2,
  Flame,
  Focus,
  Kanban,
  MessageSquare,
  Send,
  Sparkles,
  Target,
  Video,
} from "lucide-react";
import { Badge, ComponentCard, StatCard } from "@/components/ui/page";
import { fmtDateTime, fmtMoney, timeAgo } from "@/lib/crm/format";
import { completeFupActivityAction, sendWarmingMaterialAction } from "@/app/app/dashboard-actions";
import type { ChatDrawerTarget, ProfileDashboardData } from "@/lib/dashboard/types";
import { GoalProgressBar, PipelineHealthBars } from "./DashboardCharts";

type ActionTab = "fup" | "messages" | "warming";

export function ExecutiveDashboard({
  data,
  userName,
  isReadOnly,
  onOpenChat,
  onMutated,
  hideSalesGoals = true,
}: {
  data: ProfileDashboardData;
  userName: string;
  isReadOnly: boolean;
  onOpenChat: (target: ChatDrawerTarget) => void;
  onMutated: () => void;
  hideSalesGoals?: boolean;
}) {
  const [activeTab, setActiveTab] = useState<ActionTab>("fup");
  const [agendaFilter, setAgendaFilter] = useState<"today" | "week">("today");
  const [completedIds, setCompletedIds] = useState<string[]>([]);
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

  const visibleFups = useMemo(
    () => data.fup_queue.filter((f) => !completedIds.includes(f.id)),
    [data.fup_queue, completedIds],
  );

  const visibleMeetings = useMemo(
    () =>
      agendaFilter === "today"
        ? data.meetings_schedule.filter((m) => m.is_today)
        : data.meetings_schedule,
    [data.meetings_schedule, agendaFilter],
  );

  const handleCompleteFup = (activityId: string) => {
    if (isReadOnly) return;
    setCompletedIds((prev) => [...prev, activityId]);
    setPendingId(activityId);
    setFeedback(null);
    startTransition(async () => {
      const res = await completeFupActivityAction(activityId);
      setPendingId(null);
      if (!res.ok) {
        setCompletedIds((prev) => prev.filter((id) => id !== activityId));
        setFeedback({ ok: false, text: res.error });
      } else {
        setFeedback({ ok: true, text: "Follow-up marcado como concluído!" });
        onMutated();
      }
    });
  };

  const handleSendMaterial = (contactId: string, conversationId: string | null) => {
    if (isReadOnly) return;
    setPendingId(contactId);
    setFeedback(null);
    startTransition(async () => {
      const res = await sendWarmingMaterialAction({
        contactId,
        conversationId,
        materialLabel: "Book Comercial e Planta 3D",
      });
      setPendingId(null);
      setFeedback({ ok: res.ok, text: res.ok ? (res.message || "Enviado.") : res.error });
      if (res.ok) onMutated();
    });
  };

  return (
    <div className="space-y-6">
      {/* A. Cabeçalho de Foco + Mini Meta Individual */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="card-highlight flex flex-col justify-between gap-3 p-5 lg:col-span-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-cyan-electric">
              <Focus className="h-5 w-5" />
            </span>
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-brand-600 dark:text-cyan-electric">
                Modo Foco Ativo
              </span>
              <h2 className="text-sm font-bold text-navy-900 dark:text-white">
                Exibindo apenas carteira de {userName}
              </h2>
            </div>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Isolamento estrito de carteira ativo no servidor e no RLS: somente seus alertas da IA, FUPs, leads e agenda aparecem aqui.
          </p>
        </div>

        {!hideSalesGoals && (
        <div className="card flex flex-col justify-between p-5 lg:col-span-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400">
              <Target className="h-4 w-4 text-brand-500" /> Minha Meta Mensal
            </span>
            <span className="text-sm font-bold text-navy-900 dark:text-white">
              {fmtMoney(goal.realized)}
            </span>
          </div>
          <div className="mt-2.5">
            <GoalProgressBar
              planned={goal.planned}
              realized={goal.realized}
              attainmentPct={goal.attainment_pct}
              compact
            />
          </div>
        </div>
        )}

        <div className="lg:col-span-3">
          <StatCard
            icon={Kanban}
            tone="cyan"
            label="Minha Carteira Ativa"
            value={fmtMoney(pipeline.total_open)}
            hint={`${pipeline.open_count} negócio(s) · Ponderado ${fmtMoney(pipeline.weighted_open)}`}
          />
        </div>
      </div>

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

      {/* B. Bloco 1 (Topo): Alertas da Milla IA — Ação Humana Necessária */}
      <ComponentCard
        title="Alertas da Milla IA — Ação Humana Necessária"
        desc="Leads da sua carteira que pediram atendimento humano ou aguardam resposta urgente."
        highlight={data.handoff_alerts.length > 0}
        actions={
          <Badge color={data.handoff_alerts.length > 0 ? "error" : "success"} variant="solid">
            <Bot className="h-3.5 w-3.5" /> {data.handoff_alerts.length} alerta(s)
          </Badge>
        }
      >
        {data.handoff_alerts.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-dashed border-gray-200 px-4 py-5 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
            <CheckCircle2 className="h-4 w-4 text-success-500" />
            Nenhum alerta pendente da Milla IA na sua carteira agora.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {data.handoff_alerts.map((h) => (
              <div
                key={h.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-error-200 bg-error-50/40 p-4 dark:border-error-500/30 dark:bg-error-500/10"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="truncate text-sm font-bold text-navy-900 dark:text-white">
                        {h.lead_name}
                      </h4>
                      {h.brand_info && (
                        <p className="truncate text-[11px] font-medium text-gray-600 dark:text-gray-300">
                          {h.brand_info}
                        </p>
                      )}
                    </div>
                    <Badge color="info" variant="light">
                      {h.channel.toUpperCase()}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {h.propensity_pct > 0 && (
                      <Badge color="cyan" variant="light">
                        Propensão {h.propensity_pct}%
                      </Badge>
                    )}
                    {h.lead_score > 0 && (
                      <Badge color="primary" variant="light">
                        Score {h.lead_score}
                      </Badge>
                    )}
                    <span className="text-gray-400">{timeAgo(h.last_message_at)}</span>
                  </div>
                  <p className="rounded-xl bg-white/80 p-2.5 text-xs text-gray-700 dark:bg-charcoal-950/60 dark:text-gray-200">
                    <span className="font-semibold text-brand-600 dark:text-cyan-electric">Milla IA: </span>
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
                  className="btn-navy w-full justify-center py-2 text-xs"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-cyan-electric" />
                  Responder Agora
                </button>
              </div>
            ))}
          </div>
        )}
      </ComponentCard>

      {/* C. Bloco 2 (Esquerda): Fila de Ação Diária (3 Abas) + D. Bloco 3 (Direita): Minha Agenda + Meu Funil */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="card lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-5 py-3.5 dark:border-gray-800">
            <h3 className="text-base font-semibold text-navy-900 dark:text-white">
              Fila de Ação Diária
            </h3>
            <div className="inline-flex flex-wrap rounded-xl border border-gray-200 bg-gray-50 p-1 text-xs dark:border-white/10 dark:bg-white/5">
              <button
                type="button"
                onClick={() => setActiveTab("fup")}
                className={`cursor-pointer rounded-lg px-3 py-1.5 font-semibold transition ${
                  activeTab === "fup"
                    ? "bg-white text-navy-900 shadow-xs dark:bg-navy-800 dark:text-white"
                    : "text-gray-500 hover:text-navy-900 dark:text-gray-400"
                }`}
              >
                Follow-Up ({visibleFups.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("messages")}
                className={`cursor-pointer rounded-lg px-3 py-1.5 font-semibold transition ${
                  activeTab === "messages"
                    ? "bg-white text-navy-900 shadow-xs dark:bg-navy-800 dark:text-white"
                    : "text-gray-500 hover:text-navy-900 dark:text-gray-400"
                }`}
              >
                Responder Mensagens ({data.unread_conversations.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("warming")}
                className={`cursor-pointer rounded-lg px-3 py-1.5 font-semibold transition ${
                  activeTab === "warming"
                    ? "bg-white text-navy-900 shadow-xs dark:bg-navy-800 dark:text-white"
                    : "text-gray-500 hover:text-navy-900 dark:text-gray-400"
                }`}
              >
                Aquecimento IA ({data.lead_intelligence.length})
              </button>
            </div>
          </div>

          <div className="p-5">
            {activeTab === "fup" && (
              visibleFups.length === 0 ? (
                <div className="flex items-center gap-2 rounded-xl border border-dashed border-gray-200 px-4 py-6 text-xs text-gray-500 dark:border-gray-800">
                  <CheckCircle2 className="h-4 w-4 text-success-500" />
                  Todos os follow-ups de hoje e atrasados estão em dia!
                </div>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-white/5">
                  {visibleFups.map((fup) => (
                    <li key={fup.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <button
                          type="button"
                          disabled={isReadOnly || (isPending && pendingId === fup.id)}
                          onClick={() => handleCompleteFup(fup.id)}
                          aria-label={`Concluir ${fup.title}`}
                          className="mt-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md border border-gray-300 bg-white text-transparent transition hover:border-success-500 hover:bg-success-50 hover:text-success-600 dark:border-gray-600 dark:bg-charcoal-950"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-navy-900 dark:text-white">
                              {fup.title}
                            </span>
                            {fup.is_overdue && (
                              <Badge color="error" variant="solid">
                                Atrasado
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                            {fup.contact_name || "Lead"}{fup.contact_company ? ` · ${fup.contact_company}` : ""} · Prazo:{" "}
                            {fmtDateTime(fup.due_at)}
                          </p>
                        </div>
                      </div>
                      {fup.conversation_id && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenChat({
                              conversationId: fup.conversation_id!,
                              leadName: fup.contact_name || fup.title,
                              channel: "whatsapp",
                              brandInfo: fup.contact_company,
                            })
                          }
                          className="btn-secondary shrink-0 px-2.5 py-1.5 text-[11px]"
                        >
                          <MessageSquare className="h-3.5 w-3.5 text-emerald-600" /> WhatsApp
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )
            )}

            {activeTab === "messages" && (
              data.unread_conversations.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 px-4 py-6 text-center text-xs text-gray-400 dark:border-gray-800">
                  Nenhuma conversa não lida na sua carteira.
                </div>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-white/5">
                  {data.unread_conversations.map((cv) => (
                    <li key={cv.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-navy-900 dark:text-white">
                            {cv.lead_name}
                          </span>
                          <Badge color="primary" variant="solid">
                            {cv.unread_count} nova(s)
                          </Badge>
                          <Badge color="neutral" variant="light">
                            {cv.channel}
                          </Badge>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-gray-500 dark:text-gray-400">
                          {cv.last_message_preview || "Mensagem recebida"} · {timeAgo(cv.last_message_at)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenChat({
                            conversationId: cv.id,
                            leadName: cv.lead_name,
                            channel: cv.channel,
                            brandInfo: cv.brand_info,
                          })
                        }
                        className="btn-navy shrink-0 px-3 py-1.5 text-[11px]"
                      >
                        Abrir Chat
                      </button>
                    </li>
                  ))}
                </ul>
              )
            )}

            {activeTab === "warming" && (
              data.lead_intelligence.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 px-4 py-6 text-center text-xs text-gray-400 dark:border-gray-800">
                  Nenhum lead priorizado na sua carteira ainda.
                </div>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-white/5">
                  {data.lead_intelligence.map((lead, idx) => (
                    <li key={lead.contact_id} className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-navy-900 text-[11px] font-bold text-cyan-electric">
                            #{idx + 1}
                          </span>
                          <span className="text-xs font-bold text-navy-900 dark:text-white">
                            {lead.lead_name}
                          </span>
                          {lead.brand_info && (
                            <span className="text-[11px] text-gray-500">· {lead.brand_info}</span>
                          )}
                          <Badge color="cyan" variant="light">
                            <Flame className="h-3 w-3" /> Score {lead.priority_score}/100
                          </Badge>
                          {lead.propensity_pct > 0 && (
                            <Badge color="success" variant="light">
                              Propensão {lead.propensity_pct}%
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {(Array.isArray(lead.reason_codes) ? lead.reason_codes : []).slice(0, 3).map((rc, i) => {
                            const label =
                              typeof rc === "string"
                                ? rc
                                : rc.label || rc.code || "Sinal de compra";
                            return (
                              <span
                                key={i}
                                className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-600 dark:bg-white/10 dark:text-gray-300"
                              >
                                <Sparkles className="h-2.5 w-2.5 text-brand-500" />
                                {label}
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isReadOnly || (isPending && pendingId === lead.contact_id)}
                        onClick={() => handleSendMaterial(lead.contact_id, lead.conversation_id)}
                        className="btn-secondary shrink-0 px-3 py-1.5 text-[11px] disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5 text-brand-500" />
                        Enviar Book / Planta 3D
                      </button>
                    </li>
                  ))}
                </ul>
              )
            )}
          </div>
        </div>

        {/* Bloco 3 (Lateral Direita): Minha Agenda + Meu Funil Simplificado */}
        <div className="space-y-5 lg:col-span-4">
          <ComponentCard
            title="Minha Agenda"
            desc="Apenas reuniões confirmadas para você."
            actions={
              <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-[11px] dark:border-white/10 dark:bg-white/5">
                <button
                  type="button"
                  onClick={() => setAgendaFilter("today")}
                  className={`cursor-pointer rounded-md px-2 py-1 font-semibold ${
                    agendaFilter === "today"
                      ? "bg-white text-navy-900 shadow-xs dark:bg-navy-800 dark:text-white"
                      : "text-gray-500"
                  }`}
                >
                  Hoje
                </button>
                <button
                  type="button"
                  onClick={() => setAgendaFilter("week")}
                  className={`cursor-pointer rounded-md px-2 py-1 font-semibold ${
                    agendaFilter === "week"
                      ? "bg-white text-navy-900 shadow-xs dark:bg-navy-800 dark:text-white"
                      : "text-gray-500"
                  }`}
                >
                  Semana
                </button>
              </div>
            }
          >
            {visibleMeetings.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-200 px-3 py-5 text-center text-xs text-gray-400 dark:border-gray-800">
                <CalendarDays className="mx-auto mb-1.5 h-5 w-5 text-gray-300" />
                Nenhuma reunião confirmada {agendaFilter === "today" ? "para hoje" : "nesta semana"}.
              </div>
            ) : (
              <ul className="space-y-2.5">
                {visibleMeetings.map((m) => (
                  <li
                    key={m.id}
                    className="rounded-xl border border-gray-100 bg-gray-50/70 p-3 text-xs dark:border-white/5 dark:bg-white/[0.02]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-navy-900 dark:text-white">{m.lead_name}</div>
                        <div className="text-[11px] text-gray-500">{fmtDateTime(m.scheduled_at)}</div>
                      </div>
                      {m.meeting_url && (
                        <a
                          href={m.meeting_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-navy shrink-0 px-2.5 py-1 text-[11px]"
                        >
                          <Video className="h-3 w-3 text-cyan-electric" /> Entrar
                        </a>
                      )}
                    </div>
                    {(m.brand_name || m.notes) && (
                      <p className="mt-1.5 text-[11px] text-gray-600 dark:text-gray-300">
                        {m.brand_name ? `Marca: ${m.brand_name}` : ""}
                        {m.brand_name && m.notes ? " · " : ""}
                        {m.notes || ""}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </ComponentCard>

          <ComponentCard
            title="Meu Funil Simplificado"
            desc="Etapas ativas da sua carteira."
          >
            <PipelineHealthBars
              stages={pipeline.stages}
              stalledTotal={pipeline.stalled_count}
              compact
            />
          </ComponentCard>
        </div>
      </div>
    </div>
  );
}
