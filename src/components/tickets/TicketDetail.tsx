"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownWideNarrow,
  ArrowRight,
  ArrowUpNarrowWide,
  Calendar,
  Check,
  ChevronDown,
  Filter,
  Image as ImageIcon,
  Info,
  Lock,
  MessageSquare,
  Mic,
  Paperclip,
  Plus,
  Send,
  Star,
  Video,
  X,
} from "lucide-react";
import { Modal, Field, Feedback } from "@/components/ui/Modal";
import { addTicketComment, changeTicketPriority, changeTicketStatus, setTicketCsat, updateTicketFields } from "@/app/app/tickets/actions";
import type { TicketCategoryRow } from "@/app/app/tickets/category-actions";
import {
  IMPACT_LABELS,
  STATUS_LABELS,
  STATUS_META,
  TYPE_LABELS,
  URGENCY_LABELS,
  formatPriorityLabel,
  formatRemaining,
  type Priority,
  type TicketStatus,
} from "@/lib/crm/sla";
import { fmtDateTime, PRIORITY_STYLES } from "@/lib/crm/format";
import { slaBadge } from "./TicketsManager";
import { TicketCategoriesDrawer } from "./TicketCategoriesDrawer";

export interface TicketFull {
  id: string;
  number: number;
  subject: string;
  description: string | null;
  category: string | null;
  type: string;
  impact: string;
  urgency: string;
  priority: Priority;
  status: TicketStatus;
  channel: string;
  contact_id: string | null;
  company_id: string | null;
  product_id: string | null;
  queue_id: string | null;
  assignee_user_id: string | null;
  conversation_id: string | null;
  first_response_due_at: string | null;
  resolution_due_at: string | null;
  first_response_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  sla_paused_at: string | null;
  sla_paused_minutes: number;
  sla_breached: boolean;
  csat: number | null;
  cause: string | null;
  solution_code: string | null;
  solution: string | null;
  requester_name: string | null;
  requester_email: string | null;
  created_at: string;
  contacts: { id: string; name: string | null; username: string | null; phone_number: string | null; email: string | null } | null;
}

export interface TicketEvent {
  id: string;
  type: string;
  content: string | null;
  from_value: string | null;
  to_value: string | null;
  is_public: boolean;
  author_name: string | null;
  created_at: string;
}

export interface TicketAttachment {
  id: string;
  media_type: "image" | "video" | "audio" | "document" | string;
  mime_type: string | null;
  file_url: string;
  file_name: string | null;
  file_size: number | null;
  transcript: string | null;
  ai_urgency: string | null;
  ai_urgency_reason: string | null;
  created_at: string;
}

type Opt = { id: string; label: string };
type TimelineCommFilter = "all" | "comment" | "internal_note" | "workflow" | "sla";
type TimelineDatePreset = "all" | "today" | "7d" | "30d" | "custom";

const ADD_NEW_CATEGORY_SENTINEL = "__add_new_category__";

const EVENT_LABEL: Record<string, string> = {
  created: "Chamado criado",
  comment: "Resposta ao cliente",
  internal_note: "Nota interna",
  status_change: "Status alterado",
  priority_change: "Prioridade alterada",
  assignment: "Atribuição",
  sla_warning: "Alerta de SLA",
  sla_breach: "SLA violado",
};

const SELECTABLE_STATUSES: TicketStatus[] = [
  "new",
  "triage",
  "in_progress",
  "pending_customer",
  "pending_third_party",
  "escalated",
  "resolved",
  "closed",
  "reopened",
  "cancelled",
];

const SOLUTION_CODES = [
  "Resolvido com orientação",
  "Correção aplicada",
  "Configuração ajustada",
  "Encaminhado a terceiro",
  "Sem defeito encontrado",
  "Duplicado",
  "Outro",
];

export function TicketDetail({
  ticket,
  events,
  attachments = [],
  policy,
  queues,
  contacts,
  companies,
  products,
  members,
  categories: initialCategories = [],
  canEdit,
  isAdmin = false,
}: {
  ticket: TicketFull;
  events: TicketEvent[];
  attachments?: TicketAttachment[];
  policy: { name: string; first_response_minutes: number; resolution_minutes: number; business_hours_only: boolean } | null;
  queues: Opt[];
  contacts: Opt[];
  companies: Opt[];
  products: Opt[];
  members: Opt[];
  categories?: TicketCategoryRow[];
  canEdit: boolean;
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [comment, setComment] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [sendToCustomer, setSendToCustomer] = useState(!!ticket.conversation_id);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [solution, setSolution] = useState(ticket.solution ?? "");
  const [solutionCode, setSolutionCode] = useState(ticket.solution_code ?? SOLUTION_CODES[0]);
  const [cause, setCause] = useState(ticket.cause ?? "");
  const [prioOpen, setPrioOpen] = useState<Priority | null>(null);
  const [prioReason, setPrioReason] = useState("");
  const [statusReasonOpen, setStatusReasonOpen] = useState<TicketStatus | null>(null);
  const [statusReason, setStatusReason] = useState("");

  // Dropdown rico de Status no cabeçalho
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement>(null);

  // Linha do tempo: ordenação (padrão: mais novo -> mais antigo) e filtros
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [commFilter, setCommFilter] = useState<TimelineCommFilter>("all");
  const [datePreset, setDatePreset] = useState<TimelineDatePreset>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Categorias pré-cadastradas + Drawer lateral animado (apenas admin)
  const [categories, setCategories] = useState<TicketCategoryRow[]>(initialCategories);
  const [categoriesDrawerOpen, setCategoriesDrawerOpen] = useState(false);

  useEffect(() => {
    setCategories(initialCategories);
  }, [initialCategories]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false);
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setStatusMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, []);

  const sla = slaBadge(ticket);
  const currentStatusMeta = STATUS_META[ticket.status] ?? STATUS_META.new;
  const memberName = (id?: string | null) => members.find((m) => m.id === id)?.label ?? "—";

  const activeCategories = useMemo(
    () => categories.filter((c) => c.is_active !== false),
    [categories],
  );

  const hasLegacyCategory =
    Boolean(ticket.category) && !activeCategories.some((c) => c.name === ticket.category);

  const filteredEvents = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const fromMs =
      datePreset === "today"
        ? startOfToday
        : datePreset === "7d"
          ? now.getTime() - 7 * 86400_000
          : datePreset === "30d"
            ? now.getTime() - 30 * 86400_000
            : datePreset === "custom" && dateFrom
              ? new Date(`${dateFrom}T00:00:00`).getTime()
              : null;
    const toMs =
      datePreset === "custom" && dateTo
        ? new Date(`${dateTo}T23:59:59.999`).getTime()
        : null;

    const list = events.filter((ev) => {
      if (commFilter === "comment" && ev.type !== "comment") return false;
      if (commFilter === "internal_note" && ev.type !== "internal_note") return false;
      if (
        commFilter === "workflow" &&
        !["created", "status_change", "priority_change", "assignment"].includes(ev.type)
      ) {
        return false;
      }
      if (commFilter === "sla" && !ev.type.startsWith("sla")) return false;

      const ts = new Date(ev.created_at).getTime();
      if (fromMs !== null && ts < fromMs) return false;
      if (toMs !== null && ts > toMs) return false;
      return true;
    });

    return list.sort((a, b) => {
      const ta = new Date(a.created_at).getTime();
      const tb = new Date(b.created_at).getTime();
      return sortOrder === "desc" ? tb - ta : ta - tb;
    });
  }, [events, sortOrder, commFilter, datePreset, dateFrom, dateTo]);

  const hasTimelineFilters =
    commFilter !== "all" || datePreset !== "all" || Boolean(dateFrom) || Boolean(dateTo);

  function clearTimelineFilters() {
    setCommFilter("all");
    setDatePreset("all");
    setDateFrom("");
    setDateTo("");
  }

  function result(r: { ok: boolean; error?: string }, okText: string) {
    setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error ?? "Erro" });
    if (r.ok) router.refresh();
  }

  function setStatus(status: TicketStatus) {
    setStatusMenuOpen(false);
    if (status === ticket.status) return;
    if (status === "resolved") return setResolveOpen(true);
    if (status === "cancelled") {
      setStatusReason("");
      return setStatusReasonOpen(status);
    }
    start(async () => result(await changeTicketStatus({ ticketId: ticket.id, status }), `Status alterado para ${STATUS_LABELS[status]}.`));
  }

  function resolve() {
    start(async () => {
      const r = await changeTicketStatus({ ticketId: ticket.id, status: "resolved", solution, solutionCode, cause });
      result(r, "Chamado resolvido.");
      if (r.ok) setResolveOpen(false);
    });
  }

  function setPriority(p: Priority) {
    if (p === ticket.priority) return;
    if (ticket.priority === "P1") {
      setPrioReason("");
      return setPrioOpen(p);
    }
    start(async () =>
      result(
        await changeTicketPriority({ ticketId: ticket.id, priority: p }),
        `Prioridade alterada para ${formatPriorityLabel(p)}. Prazos recalculados.`,
      ),
    );
  }

  function postComment(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await addTicketComment({ ticketId: ticket.id, content: comment, isPublic, sendToCustomer: isPublic && sendToCustomer });
      if (r.ok) setComment("");
      result(r, r.ok && r.data?.sent ? "Resposta registrada e enviada ao cliente no canal." : "Comentário registrado.");
    });
  }

  function updateField(patch: Parameters<typeof updateTicketFields>[0]) {
    start(async () => result(await updateTicketFields(patch), "Chamado atualizado."));
  }

  function handleCategoryChange(val: string) {
    if (val === ADD_NEW_CATEGORY_SENTINEL) {
      setCategoriesDrawerOpen(true);
      return;
    }
    updateField({ ticketId: ticket.id, category: val || null });
  }

  const firstResponseState = ticket.first_response_at
    ? ticket.first_response_due_at && new Date(ticket.first_response_at) > new Date(ticket.first_response_due_at)
      ? { cls: "text-red-600", label: `Respondido com atraso (${fmtDateTime(ticket.first_response_at)})` }
      : { cls: "text-emerald-600", label: `Respondido em ${fmtDateTime(ticket.first_response_at)}` }
    : ticket.first_response_due_at
      ? new Date(ticket.first_response_due_at) < new Date()
        ? { cls: "text-red-600 font-semibold", label: `Atrasada desde ${fmtDateTime(ticket.first_response_due_at)}` }
        : { cls: "text-amber-600", label: `Até ${fmtDateTime(ticket.first_response_due_at)} (${formatRemaining(Math.round((new Date(ticket.first_response_due_at).getTime() - Date.now()) / 60000))})` }
      : { cls: "text-zinc-400", label: "—" };

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Feedback message={msg} onClose={() => setMsg(null)} />

        {/* Cabeçalho do chamado com dropdown rico de Status */}
        <div className="card space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded px-2 py-0.5 text-xs font-bold ${PRIORITY_STYLES[ticket.priority]}`}>
                {formatPriorityLabel(ticket.priority)}
              </span>
              <span className="text-xs text-zinc-500">
                {TYPE_LABELS[ticket.type] ?? ticket.type} · Impacto {IMPACT_LABELS[ticket.impact as keyof typeof IMPACT_LABELS]} · Urgência {URGENCY_LABELS[ticket.urgency as keyof typeof URGENCY_LABELS]}
              </span>
            </div>

            {/* Dropdown de Status */}
            <div className="relative" ref={statusMenuRef}>
              {canEdit ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setStatusMenuOpen((o) => !o)}
                  aria-haspopup="listbox"
                  aria-expanded={statusMenuOpen}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-xs transition hover:brightness-95 ${currentStatusMeta.badgeClass}`}
                >
                  <span className={`h-2 w-2 rounded-full ${currentStatusMeta.dotClass}`} />
                  <span>{currentStatusMeta.label}</span>
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${statusMenuOpen ? "rotate-180" : ""}`} />
                </button>
              ) : (
                <span className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${currentStatusMeta.badgeClass}`}>
                  <span className={`h-2 w-2 rounded-full ${currentStatusMeta.dotClass}`} />
                  {currentStatusMeta.label}
                </span>
              )}

              {statusMenuOpen && canEdit && (
                <div
                  role="listbox"
                  aria-label="Selecionar status do chamado"
                  className="absolute right-0 top-full z-40 mt-2 w-[340px] max-w-[90vw] overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-white/10 dark:bg-charcoal-900"
                >
                  <div className="border-b border-gray-100 bg-gray-50/80 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Alterar status do chamado
                    </div>
                  </div>
                  <div className="max-h-[380px] overflow-y-auto divide-y divide-gray-100 dark:divide-white/5">
                    {SELECTABLE_STATUSES.map((st) => {
                      const meta = STATUS_META[st];
                      const isCurrent = st === ticket.status;
                      return (
                        <button
                          key={st}
                          type="button"
                          role="option"
                          aria-selected={isCurrent}
                          disabled={pending}
                          onClick={() => setStatus(st)}
                          className={`w-full px-3.5 py-2.5 text-left transition ${
                            isCurrent
                              ? "bg-brand-50/60 dark:bg-brand-500/15"
                              : "hover:bg-gray-50 dark:hover:bg-white/5"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                              {meta.label}
                            </span>
                            {isCurrent && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-brand-600 dark:text-cyan-electric">
                                <Check className="h-3 w-3" /> Atual
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[11px] leading-snug text-gray-600 dark:text-gray-300">
                            {meta.description}
                          </p>
                          <div className="mt-1 flex items-start gap-1 text-[10px] font-medium text-brand-700 dark:text-cyan-electric">
                            <ArrowRight className="mt-0.5 h-3 w-3 shrink-0" />
                            <span>
                              <strong>Próximo passo:</strong> {meta.nextStep}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Guia contextual do status atual (O que significa + Próximo passo) */}
          <div className="flex items-start gap-2.5 rounded-xl border border-gray-100 bg-gray-50/80 px-3.5 py-2.5 text-xs dark:border-white/10 dark:bg-white/[0.03]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-500 dark:text-cyan-electric" />
            <div className="space-y-0.5">
              <p className="text-gray-700 dark:text-gray-200">
                <span className="font-semibold">{currentStatusMeta.label}:</span> {currentStatusMeta.description}
              </p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                <span className="font-semibold text-navy-900 dark:text-white">Próximo passo:</span> {currentStatusMeta.nextStep}
              </p>
            </div>
          </div>

          {ticket.description ? (
            <p className="whitespace-pre-wrap text-sm text-zinc-700 dark:text-gray-200">{ticket.description}</p>
          ) : (
            <p className="text-sm text-zinc-400">Sem descrição.</p>
          )}
          {ticket.requester_name && (
            <p className="text-xs text-zinc-500">
              Solicitante (portal): {ticket.requester_name} {ticket.requester_email ? `· ${ticket.requester_email}` : ""}
            </p>
          )}
          {ticket.solution && (
            <div className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
              <strong>Solução ({ticket.solution_code ?? "—"}):</strong> {ticket.solution}
              {ticket.cause && <div className="mt-1">Causa: {ticket.cause}</div>}
            </div>
          )}

          {attachments.length > 0 && (
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-white/10 dark:bg-white/[0.02]">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-gray-300">
                  <Paperclip className="h-3.5 w-3.5" />
                  Anexos de Mídia ({attachments.length})
                </h3>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="rounded-lg border border-zinc-200 bg-white p-3 text-xs space-y-2 dark:border-white/10 dark:bg-white/[0.04]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-700 dark:text-gray-200">
                        {att.media_type === "image" && <ImageIcon className="h-3.5 w-3.5 text-brand-500" />}
                        {att.media_type === "video" && <Video className="h-3.5 w-3.5 text-indigo-500" />}
                        {att.media_type === "audio" && <Mic className="h-3.5 w-3.5 text-emerald-500" />}
                        {att.file_name || att.media_type.toUpperCase()}
                      </span>
                      {att.ai_urgency && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            att.ai_urgency === "critical"
                              ? "bg-red-100 text-red-700"
                              : att.ai_urgency === "high"
                                ? "bg-amber-100 text-amber-800"
                                : att.ai_urgency === "medium"
                                  ? "bg-sky-100 text-sky-700"
                                  : "bg-zinc-100 text-zinc-600"
                          }`}
                        >
                          Urgência IA: {att.ai_urgency}
                        </span>
                      )}
                    </div>

                    {att.media_type === "image" && (
                      <a href={att.file_url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-zinc-100">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={att.file_url} alt={att.file_name || "Foto do chamado"} className="max-h-52 w-full object-cover hover:opacity-90 transition" />
                      </a>
                    )}
                    {att.media_type === "video" && (
                      <video src={att.file_url} controls className="max-h-52 w-full rounded-lg bg-black" />
                    )}
                    {att.media_type === "audio" && (
                      <audio src={att.file_url} controls className="w-full" />
                    )}

                    {att.ai_urgency_reason && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 rounded px-2 py-1 border border-amber-100">
                        <strong>Avaliação IA:</strong> {att.ai_urgency_reason}
                      </p>
                    )}
                    {att.transcript && (
                      <p className="text-[11px] text-zinc-600 bg-zinc-50 rounded px-2 py-1.5 border border-zinc-100 dark:bg-white/5 dark:text-gray-300">
                        <strong>Transcrição:</strong> {att.transcript}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Linha do tempo com ordenação e filtros */}
        <section className="card space-y-4 p-5">
          {canEdit && (
            <form onSubmit={postComment} className="space-y-2 border-b border-zinc-100 pb-4 dark:border-white/10">
              <div className="flex gap-1 rounded-lg bg-zinc-100 p-1 text-xs dark:bg-white/5">
                <button
                  type="button"
                  onClick={() => setIsPublic(true)}
                  className={`flex-1 rounded-md px-3 py-1.5 transition ${isPublic ? "bg-white font-medium shadow-xs dark:bg-charcoal-800 dark:text-white" : "text-zinc-600 dark:text-gray-400"}`}
                >
                  Responder ao cliente
                </button>
                <button
                  type="button"
                  onClick={() => setIsPublic(false)}
                  className={`flex-1 rounded-md px-3 py-1.5 transition ${!isPublic ? "bg-amber-100 font-medium text-amber-800 dark:bg-amber-500/20 dark:text-amber-300" : "text-zinc-600 dark:text-gray-400"}`}
                >
                  Nota interna
                </button>
              </div>
              <textarea
                className={`input min-h-20 ${!isPublic ? "bg-amber-50/70 dark:bg-amber-500/10" : ""}`}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={isPublic ? "Escreva a resposta ao solicitante..." : "Nota visível apenas para a equipe..."}
                aria-label="Comentário"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                {isPublic && ticket.conversation_id ? (
                  <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-gray-300">
                    <input type="checkbox" checked={sendToCustomer} onChange={(e) => setSendToCustomer(e.target.checked)} />
                    <MessageSquare className="h-3.5 w-3.5" /> Enviar também pelo canal da conversa
                  </label>
                ) : (
                  <span />
                )}
                <button type="submit" className="btn-primary text-xs" disabled={pending || !comment.trim()}>
                  <Send className="h-3.5 w-3.5" /> Registrar
                </button>
              </div>
            </form>
          )}

          {/* Barra de cabeçalho + ordenação + filtros da Linha do Tempo */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-navy-900 dark:text-white">Linha do tempo</h2>
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-white/10 dark:text-gray-300">
                  {filteredEvents.length} de {events.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSortOrder((s) => (s === "desc" ? "asc" : "desc"))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:bg-gray-50 dark:border-white/10 dark:bg-white/5 dark:text-gray-200 dark:hover:bg-white/10"
                  title="Alternar ordenação da linha do tempo"
                >
                  {sortOrder === "desc" ? (
                    <>
                      <ArrowDownWideNarrow className="h-3.5 w-3.5 text-brand-500" />
                      Mais recentes
                    </>
                  ) : (
                    <>
                      <ArrowUpNarrowWide className="h-3.5 w-3.5 text-brand-500" />
                      Mais antigos
                    </>
                  )}
                </button>

                {hasTimelineFilters && (
                  <button
                    type="button"
                    onClick={clearTimelineFilters}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-white/10"
                  >
                    <X className="h-3 w-3" /> Limpar
                  </button>
                )}
              </div>
            </div>

            {/* Filtros por tipo de comunicação e data */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-100 bg-gray-50/70 p-2.5 text-xs dark:border-white/10 dark:bg-white/[0.02]">
              <div className="flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-gray-400" />
                <select
                  aria-label="Filtrar por tipo de comunicação"
                  value={commFilter}
                  onChange={(e) => setCommFilter(e.target.value as TimelineCommFilter)}
                  className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-700 dark:border-white/10 dark:bg-charcoal-900 dark:text-gray-200"
                >
                  <option value="all">Todos os tipos</option>
                  <option value="comment">Respostas ao cliente</option>
                  <option value="internal_note">Notas internas</option>
                  <option value="workflow">Status, prioridade e atribuição</option>
                  <option value="sla">Alertas e SLA</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-gray-400" />
                <select
                  aria-label="Filtrar por período"
                  value={datePreset}
                  onChange={(e) => setDatePreset(e.target.value as TimelineDatePreset)}
                  className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs text-gray-700 dark:border-white/10 dark:bg-charcoal-900 dark:text-gray-200"
                >
                  <option value="all">Todas as datas</option>
                  <option value="today">Hoje</option>
                  <option value="7d">Últimos 7 dias</option>
                  <option value="30d">Últimos 30 dias</option>
                  <option value="custom">Período personalizado</option>
                </select>

                {datePreset === "custom" && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      aria-label="Data inicial"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 dark:border-white/10 dark:bg-charcoal-900 dark:text-gray-200"
                    />
                    <span className="text-gray-400">até</span>
                    <input
                      type="date"
                      aria-label="Data final"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 dark:border-white/10 dark:bg-charcoal-900 dark:text-gray-200"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {filteredEvents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 py-8 text-center text-xs text-gray-500 dark:border-white/10">
              Nenhum item encontrado na linha do tempo com os filtros selecionados.
            </div>
          ) : (
            <ol className="space-y-3 border-l border-zinc-200 pl-4 dark:border-white/10">
              {filteredEvents.map((e) => (
                <li key={e.id} className="relative">
                  <span
                    className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-charcoal-900 ${
                      e.type === "internal_note" ? "bg-amber-500" : e.type.startsWith("sla") ? "bg-red-500" : "bg-brand-500"
                    }`}
                  />
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-zinc-800 dark:text-gray-100">{EVENT_LABEL[e.type] ?? e.type}</span>
                    {e.type === "internal_note" && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 text-[10px] text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                        <Lock className="h-2.5 w-2.5" /> interna
                      </span>
                    )}
                    {e.from_value && e.to_value && e.type === "status_change" && (
                      <span className="text-zinc-500 dark:text-gray-400">
                        {STATUS_LABELS[e.from_value as TicketStatus] ?? e.from_value} → {STATUS_LABELS[e.to_value as TicketStatus] ?? e.to_value}
                      </span>
                    )}
                    {e.type === "priority_change" && (
                      <span className="text-zinc-500 dark:text-gray-400">
                        {e.from_value ? formatPriorityLabel(e.from_value) : ""} → {e.to_value ? formatPriorityLabel(e.to_value) : ""}
                      </span>
                    )}
                    {e.type === "assignment" && <span className="text-zinc-500 dark:text-gray-400">→ {memberName(e.to_value)}</span>}
                    <span className="text-[10px] text-zinc-400">
                      {fmtDateTime(e.created_at)} · {e.author_name ?? "Sistema"}
                    </span>
                  </div>
                  {e.content && (
                    <p
                      className={`mt-1 whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${
                        e.type === "internal_note"
                          ? "bg-amber-50 dark:bg-amber-500/10 dark:text-amber-100"
                          : "bg-zinc-50 dark:bg-white/[0.04] dark:text-gray-200"
                      }`}
                    >
                      {e.content}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <aside className="space-y-4">
        <div className="card space-y-3 p-5">
          <h2 className="text-sm font-semibold">SLA {policy ? `· ${policy.name}` : ""}</h2>
          <div className="text-xs">
            <div className="text-zinc-500">1ª resposta</div>
            <div className={firstResponseState.cls}>{firstResponseState.label}</div>
          </div>
          <div className="text-xs">
            <div className="text-zinc-500">Resolução</div>
            <div className={sla.cls}>{ticket.resolution_due_at ? `${sla.label} · prazo ${fmtDateTime(ticket.resolution_due_at)}` : "Sem SLA"}</div>
            {ticket.resolution_due_at && (
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10">
                <div
                  className={`h-full rounded-full ${sla.ev.percent >= 100 ? "bg-red-500" : sla.ev.percent >= 75 ? "bg-amber-500" : "bg-emerald-500"}`}
                  style={{ width: `${Math.min(100, sla.ev.percent)}%` }}
                />
              </div>
            )}
            {ticket.sla_paused_minutes > 0 && (
              <div className="mt-1 text-[11px] text-sky-600">Pausado por {ticket.sla_paused_minutes} min (aguardando cliente/terceiro)</div>
            )}
            {policy && (
              <div className="mt-1 text-[11px] text-zinc-400">
                {policy.business_hours_only ? "Contado em horário útil" : "Contado em horas corridas"}
              </div>
            )}
          </div>
        </div>

        {/* Classificação e atribuição */}
        <div className="card space-y-3.5 p-5">
          <h2 className="text-sm font-semibold">Classificação e atribuição</h2>

          {/* Prioridade e Responsável na mesma linha */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Prioridade">
              <select
                className="input text-xs"
                value={ticket.priority}
                disabled={!canEdit || pending}
                onChange={(e) => setPriority(e.target.value as Priority)}
              >
                {(["P1", "P2", "P3", "P4"] as Priority[]).map((p) => (
                  <option key={p} value={p}>
                    {formatPriorityLabel(p)}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Responsável">
              <select
                className="input text-xs"
                value={ticket.assignee_user_id ?? ""}
                disabled={!canEdit || pending}
                onChange={(e) => updateField({ ticketId: ticket.id, assignee_user_id: e.target.value || null })}
              >
                <option value="">Não atribuído</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="Fila">
            <select
              className="input"
              value={ticket.queue_id ?? ""}
              disabled={!canEdit || pending}
              onChange={(e) => updateField({ ticketId: ticket.id, queue_id: e.target.value || null })}
            >
              <option value="">—</option>
              {queues.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.label}
                </option>
              ))}
            </select>
          </Field>

          {/* Categoria pré-cadastrada + ação de Admin para abrir Drawer */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-zinc-700 dark:text-gray-300">Categoria</label>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setCategoriesDrawerOpen(true)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-brand-600 transition hover:bg-brand-50 dark:text-cyan-electric dark:hover:bg-brand-500/15"
                >
                  <Plus className="h-3 w-3" /> Adicionar nova categoria
                </button>
              )}
            </div>
            <select
              className="input"
              value={ticket.category ?? ""}
              disabled={!canEdit || pending}
              onChange={(e) => handleCategoryChange(e.target.value)}
            >
              <option value="">Selecionar categoria...</option>
              {activeCategories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
              {hasLegacyCategory && ticket.category && (
                <option value={ticket.category}>{ticket.category} (atual)</option>
              )}
              {isAdmin && (
                <option value={ADD_NEW_CATEGORY_SENTINEL}>+ Adicionar nova categoria...</option>
              )}
            </select>
            {activeCategories.length === 0 && (
              <p className="text-[11px] text-zinc-400">
                {isAdmin
                  ? "Nenhuma categoria cadastrada. Clique em Adicionar nova categoria."
                  : "Nenhuma categoria cadastrada na Administração da empresa."}
              </p>
            )}
          </div>

          <Field label="Solicitante">
            <select
              className="input"
              value={ticket.contact_id ?? ""}
              disabled={!canEdit || pending}
              onChange={(e) => updateField({ ticketId: ticket.id, contact_id: e.target.value || null })}
            >
              <option value="">—</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          {ticket.contact_id && (
            <Link href={`/app/contacts/${ticket.contact_id}`} className="block text-xs text-brand-700 hover:underline dark:text-cyan-electric">
              Ver visão 360° do solicitante →
            </Link>
          )}

          <Field label="Empresa">
            <select
              className="input"
              value={ticket.company_id ?? ""}
              disabled={!canEdit || pending}
              onChange={(e) => updateField({ ticketId: ticket.id, company_id: e.target.value || null })}
            >
              <option value="">—</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Produto/serviço">
            <select
              className="input"
              value={ticket.product_id ?? ""}
              disabled={!canEdit || pending}
              onChange={(e) => updateField({ ticketId: ticket.id, product_id: e.target.value || null })}
            >
              <option value="">—</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {["resolved", "closed"].includes(ticket.status) && (
          <div className="card space-y-2 p-5">
            <h2 className="text-sm font-semibold">Satisfação (CSAT)</h2>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={!canEdit || pending}
                  onClick={() => start(async () => result(await setTicketCsat(ticket.id, n), "CSAT registrado."))}
                  aria-label={`${n} estrelas`}
                >
                  <Star className={`h-6 w-6 ${ticket.csat && n <= ticket.csat ? "fill-amber-400 text-amber-400" : "text-zinc-300"}`} />
                </button>
              ))}
            </div>
          </div>
        )}
      </aside>

      {/* Painel lateral animado à direita para gerenciar categorias (Admin) */}
      {isAdmin && (
        <TicketCategoriesDrawer
          open={categoriesDrawerOpen}
          onClose={() => setCategoriesDrawerOpen(false)}
          categories={categories}
          queues={queues}
          onCategoriesChange={(next) => {
            setCategories(next);
            router.refresh();
          }}
          onSelectCreated={(created) => {
            if (canEdit && created.is_active !== false) {
              updateField({
                ticketId: ticket.id,
                category: created.name,
                ...(!ticket.queue_id && created.default_queue_id ? { queue_id: created.default_queue_id } : {}),
              });
            }
          }}
        />
      )}

      <Modal
        open={resolveOpen}
        onClose={() => setResolveOpen(false)}
        title="Resolver chamado"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setResolveOpen(false)}>
              Cancelar
            </button>
            <button type="button" className="btn-primary" disabled={pending || !solution.trim()} onClick={resolve}>
              Resolver
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-zinc-500">A resolução exige código de solução e descrição (PRD §7.3). A conversa original é preservada.</p>
          <Field label="Código de solução" required>
            <select className="input" value={solutionCode} onChange={(e) => setSolutionCode(e.target.value)}>
              {SOLUTION_CODES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Solução aplicada" required>
            <textarea className="input min-h-24" value={solution} onChange={(e) => setSolution(e.target.value)} />
          </Field>
          <Field label="Causa raiz (opcional)">
            <input className="input" value={cause} onChange={(e) => setCause(e.target.value)} />
          </Field>
        </div>
      </Modal>

      <Modal
        open={!!prioOpen}
        onClose={() => setPrioOpen(null)}
        title="Reduzir prioridade de chamado P1"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setPrioOpen(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={pending || !prioReason.trim()}
              onClick={() =>
                prioOpen &&
                start(async () => {
                  const r = await changeTicketPriority({ ticketId: ticket.id, priority: prioOpen, reason: prioReason });
                  result(r, `Prioridade alterada para ${formatPriorityLabel(prioOpen)}.`);
                  if (r.ok) setPrioOpen(null);
                })
              }
            >
              Confirmar
            </button>
          </>
        }
      >
        <Field label="Motivo (obrigatório e auditado)" required>
          <input className="input" value={prioReason} onChange={(e) => setPrioReason(e.target.value)} autoFocus />
        </Field>
      </Modal>

      <Modal
        open={!!statusReasonOpen}
        onClose={() => setStatusReasonOpen(null)}
        title="Cancelar chamado"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setStatusReasonOpen(null)}>
              Voltar
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={pending || !statusReason.trim()}
              onClick={() =>
                statusReasonOpen &&
                start(async () => {
                  const r = await changeTicketStatus({ ticketId: ticket.id, status: statusReasonOpen, reason: statusReason });
                  result(r, "Chamado cancelado.");
                  if (r.ok) setStatusReasonOpen(null);
                })
              }
            >
              Cancelar chamado
            </button>
          </>
        }
      >
        <Field label="Motivo do cancelamento" required>
          <input className="input" value={statusReason} onChange={(e) => setStatusReason(e.target.value)} autoFocus />
        </Field>
      </Modal>
    </div>
  );
}
