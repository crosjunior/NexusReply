"use client";

import { useMemo, useState, useTransition } from "react";
import {
  Archive,
  Bot,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  Filter,
  Flame,
  MessageSquare,
  Send,
  UserCheck,
} from "lucide-react";
import { Badge, ComponentCard, StatCard } from "@/components/ui/page";
import { fmtDateTime } from "@/lib/crm/format";
import {
  completeFupActivityAction,
  sendWarmingMaterialAction,
  triageContactAction,
} from "@/app/app/dashboard-actions";
import { DemandRadarCard } from "@/components/dashboard/DemandRadarCard";
import type { ChatDrawerTarget, ProfileDashboardData } from "@/lib/dashboard/types";
import { SlaCountdownBadge } from "./DashboardCharts";

function detectChecklistTag(title: string, desc: string | null): {
  label: string;
  color: "primary" | "warning" | "info" | "cyan";
} {
  const txt = `${title} ${desc ?? ""}`.toLowerCase();
  if (/(reuni[ãa]o|confirm|agenda)/.test(txt)) return { label: "Reuniões", color: "cyan" };
  if (/(jur[ií]dic|contrat|ressalv)/.test(txt)) return { label: "Jurídico", color: "warning" };
  if (/(t[ée]cnic|planta|obra|engenharia)/.test(txt)) return { label: "Técnico", color: "info" };
  return { label: "Cadastro", color: "primary" };
}

export function AnalystDashboard({
  data,
  isReadOnly,
  onOpenChat,
  onMutated,
}: {
  data: ProfileDashboardData;
  isReadOnly: boolean;
  onOpenChat: (target: ChatDrawerTarget) => void;
  onMutated: () => void;
}) {
  const [doneActivities, setDoneActivities] = useState<string[]>([]);
  const [removedTriage, setRemovedTriage] = useState<string[]>([]);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const visibleTriage = useMemo(
    () => data.triage_queue.filter((t) => !removedTriage.includes(t.contact_id)),
    [data.triage_queue, removedTriage],
  );

  const visibleChecklist = useMemo(
    () => data.fup_queue.filter((a) => !doneActivities.includes(a.id)),
    [data.fup_queue, doneActivities],
  );

  const handleTriage = (
    contactId: string,
    action: "send_form" | "qualify" | "archive",
    conversationId: string | null,
  ) => {
    if (isReadOnly) return;
    setPendingId(contactId);
    setFeedback(null);
    startTransition(async () => {
      const res = await triageContactAction(contactId, action, conversationId);
      setPendingId(null);
      setFeedback({ ok: res.ok, text: res.ok ? (res.message || "Atualizado.") : res.error });
      if (res.ok) {
        if (action === "archive" || action === "qualify") {
          setRemovedTriage((prev) => [...prev, contactId]);
        }
        onMutated();
      }
    });
  };

  const handleCadence = (contactId: string, conversationId: string | null, step: string) => {
    if (isReadOnly) return;
    setPendingId(contactId);
    setFeedback(null);
    const material =
      step === "D+7"
        ? "Tour Virtual + Condições Especiais"
        : step === "D+3"
          ? "Planta 3D e Disponibilidades"
          : "Book Comercial Completo";
    startTransition(async () => {
      const res = await sendWarmingMaterialAction({
        contactId,
        conversationId,
        materialLabel: `Cadência ${step} (${material})`,
      });
      setPendingId(null);
      setFeedback({ ok: res.ok, text: res.ok ? (res.message || "Cadência disparada.") : res.error });
      if (res.ok) onMutated();
    });
  };

  const handleCompleteChecklist = (activityId: string) => {
    if (isReadOnly) return;
    setDoneActivities((prev) => [...prev, activityId]);
    setPendingId(activityId);
    startTransition(async () => {
      const res = await completeFupActivityAction(activityId);
      setPendingId(null);
      if (!res.ok) {
        setDoneActivities((prev) => prev.filter((id) => id !== activityId));
        setFeedback({ ok: false, text: res.error });
      } else {
        setFeedback({ ok: true, text: "Item operacional concluído." });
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

      {/* A. KPIs Operacionais (4 Cards) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 md:gap-5">
        <StatCard
          icon={Filter}
          tone={visibleTriage.length > 0 ? "amber" : "emerald"}
          label="Fila de Triagem"
          value={visibleTriage.length}
          hint="Dados incompletos ou formulário pendente"
        />
        <StatCard
          icon={CalendarCheck2}
          tone="cyan"
          highlight={data.analyst_kpis.meetings_tomorrow > 0}
          label="Reuniões Amanhã"
          value={data.analyst_kpis.meetings_tomorrow}
          hint="Confirmar presença com os leads"
        />
        <StatCard
          icon={Flame}
          tone="brand"
          label="Esteira de Aquecimento"
          value={data.cadence_queue.length}
          hint="Leads em nutrição ativa (D+1 / D+3 / D+7)"
        />
        <StatCard
          icon={FileCheck2}
          tone={data.analyst_kpis.registration_pending_count > 0 ? "red" : "emerald"}
          label="Cadastro & Ressalvas"
          value={data.analyst_kpis.registration_pending_count}
          hint="Análise PJ/PF/Fiador · SLA 2 dias úteis"
        />
      </div>

      {/* B1. Fila de Triagem & Limpeza de Base + B2. Esteira de Aquecimento */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <ComponentCard
          title="Fila de Triagem & Limpeza de Base"
          desc="Contatos sem telefone/e-mail ou reuniões aguardando formulário."
          className="lg:col-span-6"
          actions={
            <Badge color={visibleTriage.length > 0 ? "warning" : "success"} variant="light">
              {visibleTriage.length} contato(s)
            </Badge>
          }
        >
          {visibleTriage.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-dashed border-gray-200 px-4 py-6 text-xs text-gray-500 dark:border-gray-800">
              <CheckCircle2 className="h-4 w-4 text-success-500" />
              Base higienizada — nenhum contato pendente de triagem!
            </div>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-white/5">
              {visibleTriage.slice(0, 8).map((c) => {
                const busy = isPending && pendingId === c.contact_id;
                return (
                  <li key={c.contact_id} className="space-y-2 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-navy-900 dark:text-white">
                          {c.lead_name}
                        </span>
                        <span className="ml-2 text-[11px] text-gray-400">{c.channel.toUpperCase()}</span>
                      </div>
                      <Badge color="warning" variant="light">
                        {c.missing_reason}
                      </Badge>
                    </div>
                    {!isReadOnly && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleTriage(c.contact_id, "send_form", c.conversation_id)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-100 disabled:opacity-50 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-cyan-electric"
                        >
                          <Send className="h-3 w-3" /> Enviar Formulário
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleTriage(c.contact_id, "qualify", c.conversation_id)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-success-200 bg-success-50 px-2.5 py-1 text-[11px] font-semibold text-success-700 hover:bg-success-100 disabled:opacity-50 dark:border-success-500/30 dark:bg-success-500/15 dark:text-success-300"
                        >
                          <UserCheck className="h-3 w-3" /> Qualificar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleTriage(c.contact_id, "archive", c.conversation_id)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-charcoal-900 dark:text-gray-300"
                        >
                          <Archive className="h-3 w-3" /> Arquivar Ruído
                        </button>
                        {c.conversation_id && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenChat({
                                conversationId: c.conversation_id!,
                                leadName: c.lead_name,
                                channel: c.channel,
                                brandInfo: c.brand_info,
                              })
                            }
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-gray-200 px-2 py-1 text-[11px] font-semibold text-gray-600 hover:text-brand-600 dark:border-gray-700 dark:text-gray-300"
                          >
                            <MessageSquare className="h-3 w-3" /> Chat
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </ComponentCard>

        <ComponentCard
          title="Esteira de Aquecimento & Materiais"
          desc="Leads aguardando disparo de cadência (Book, Planta 3D, Tour Virtual)."
          className="lg:col-span-6"
          actions={
            <Badge color="cyan" variant="light">
              D+1 · D+3 · D+7
            </Badge>
          }
        >
          {data.cadence_queue.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 px-4 py-6 text-center text-xs text-gray-400 dark:border-gray-800">
              Nenhum lead aguardando cadência no momento.
            </div>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-white/5">
              {data.cadence_queue.slice(0, 8).map((lead) => {
                const busy = isPending && pendingId === lead.contact_id;
                return (
                  <li key={lead.contact_id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          color={
                            lead.cadence_step === "D+7"
                              ? "error"
                              : lead.cadence_step === "D+3"
                                ? "warning"
                                : "primary"
                          }
                          variant="solid"
                        >
                          {lead.cadence_step}
                        </Badge>
                        <span className="truncate text-xs font-bold text-navy-900 dark:text-white">
                          {lead.lead_name}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-gray-500 dark:text-gray-400">
                        {lead.brand_info || lead.channel.toUpperCase()} · {lead.days_since_touch} dia(s) sem contato
                      </p>
                    </div>
                    {!isReadOnly && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleCadence(lead.contact_id, lead.conversation_id, lead.cadence_step)}
                        className="btn-navy shrink-0 px-3 py-1.5 text-[11px] disabled:opacity-50"
                      >
                        <Send className="h-3 w-3 text-cyan-electric" /> Disparar Cadência
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </ComponentCard>
      </div>

      {/* B3. Checklist Operacional do Dia + Fila Bot Nível 1 + Apoio a Reuniões/Distribuição */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <ComponentCard
          title="Checklist Operacional do Dia"
          desc="Tarefas operacionais com tags de Reuniões, Cadastro, Técnico e Jurídico."
          className="lg:col-span-5"
          actions={
            <Badge color="primary" variant="light">
              <ClipboardCheck className="h-3 w-3" /> {visibleChecklist.length} aberta(s)
            </Badge>
          }
        >
          {visibleChecklist.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-dashed border-gray-200 px-4 py-5 text-xs text-gray-500 dark:border-gray-800">
              <CheckCircle2 className="h-4 w-4 text-success-500" />
              Checklist operacional do dia zerado!
            </div>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-white/5">
              {visibleChecklist.slice(0, 8).map((item) => {
                const tag = detectChecklistTag(item.title, item.description);
                return (
                  <li key={item.id} className="flex items-start gap-2.5 py-2.5">
                    <button
                      type="button"
                      disabled={isReadOnly || (isPending && pendingId === item.id)}
                      onClick={() => handleCompleteChecklist(item.id)}
                      aria-label={`Concluir ${item.title}`}
                      className="mt-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-md border border-gray-300 bg-white text-transparent transition hover:border-success-500 hover:bg-success-50 hover:text-success-600 dark:border-gray-600 dark:bg-charcoal-950"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-navy-900 dark:text-white">
                          {item.title}
                        </span>
                        <Badge color={tag.color} variant="light">
                          {tag.label}
                        </Badge>
                        {item.is_overdue && (
                          <Badge color="error" variant="light">
                            Vencido
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-gray-500">
                        {item.contact_name || "Operação"} · {fmtDateTime(item.due_at)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </ComponentCard>

        <ComponentCard
          title="Bot Nível 1 · Alertas de Atendimento"
          desc="Triagem inicial de conversas que pediram apoio humano."
          className="lg:col-span-4"
          actions={
            <Badge color={data.handoff_alerts.length > 0 ? "warning" : "success"} variant="light">
              <Bot className="h-3 w-3" /> {data.handoff_alerts.length}
            </Badge>
          }
        >
          {data.handoff_alerts.length === 0 ? (
            <p className="text-xs text-gray-400">Sem alertas pendentes na fila Nível 1.</p>
          ) : (
            <ul className="space-y-2">
              {data.handoff_alerts.slice(0, 6).map((h) => (
                <li
                  key={h.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-gray-100 p-2.5 dark:border-white/5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-navy-900 dark:text-white">
                      {h.lead_name}
                    </div>
                    <p className="line-clamp-2 text-[11px] text-gray-500">{h.ai_handoff_reason}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenChat({
                        conversationId: h.id,
                        leadName: h.lead_name,
                        channel: h.channel,
                        brandInfo: h.brand_info,
                        handoffReason: h.ai_handoff_reason,
                      })
                    }
                    className="btn-navy shrink-0 px-2.5 py-1 text-[11px]"
                  >
                    Triar
                  </button>
                </li>
              ))}
            </ul>
          )}
        </ComponentCard>

        <ComponentCard
          title="Apoio · Reuniões & Distribuição"
          desc="Confirmação de presença e leads aguardando atribuição."
          className="lg:col-span-3"
        >
          <div className="space-y-3 text-xs">
            {data.distribution_queue.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-[11px] font-bold uppercase text-warning-700 dark:text-warning-300">
                  Aguardando Gerente ({data.distribution_queue.length})
                </span>
                {data.distribution_queue.slice(0, 3).map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-1.5 rounded-lg border border-warning-200/70 bg-warning-50/40 p-2 dark:border-warning-500/20 dark:bg-warning-500/5"
                  >
                    <span className="truncate font-medium text-navy-900 dark:text-white">{d.lead_name}</span>
                    <SlaCountdownBadge slaDueIso={d.sla_assign_due_at} createdAtIso={d.created_at} />
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1.5">
              <span className="text-[11px] font-bold uppercase text-gray-500">
                Próximas Confirmadas ({data.meetings_schedule.length})
              </span>
              {data.meetings_schedule.length === 0 ? (
                <p className="text-[11px] text-gray-400">Sem reuniões confirmadas.</p>
              ) : (
                data.meetings_schedule.slice(0, 4).map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border border-gray-100 p-2 dark:border-white/5"
                  >
                    <div className="truncate font-semibold text-navy-900 dark:text-white">{m.lead_name}</div>
                    <div className="text-[11px] text-gray-500">
                      {fmtDateTime(m.scheduled_at)} · {m.executive_name}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </ComponentCard>
      </div>

      {/* B4. Radar de Demandas & Lacunas da IA (reaproveita DemandRadarCard existente) */}
      <DemandRadarCard
        initialItems={data.demand_radar_open}
        initialHistoryItems={data.demand_radar_history}
        canWrite={!isReadOnly}
      />
    </div>
  );
}
