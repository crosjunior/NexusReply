"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send, Lock, Star, MessageSquare } from "lucide-react";
import { Modal, Field, Feedback } from "@/components/ui/Modal";
import { addTicketComment, changeTicketPriority, changeTicketStatus, setTicketCsat, updateTicketFields } from "@/app/app/tickets/actions";
import { IMPACT_LABELS, STATUS_LABELS, TYPE_LABELS, URGENCY_LABELS, formatRemaining, type Priority, type TicketStatus } from "@/lib/crm/sla";
import { fmtDateTime, PRIORITY_STYLES } from "@/lib/crm/format";
import { slaBadge } from "./TicketsManager";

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

type Opt = { id: string; label: string };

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

const SOLUTION_CODES = ["Resolvido com orientação", "Correção aplicada", "Configuração ajustada", "Encaminhado a terceiro", "Sem defeito encontrado", "Duplicado", "Outro"];

export function TicketDetail({
  ticket,
  events,
  policy,
  queues,
  contacts,
  companies,
  products,
  members,
  canEdit,
}: {
  ticket: TicketFull;
  events: TicketEvent[];
  policy: { name: string; first_response_minutes: number; resolution_minutes: number; business_hours_only: boolean } | null;
  queues: Opt[];
  contacts: Opt[];
  companies: Opt[];
  products: Opt[];
  members: Opt[];
  canEdit: boolean;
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

  const sla = slaBadge(ticket);
  const memberName = (id?: string | null) => members.find((m) => m.id === id)?.label ?? "—";

  function result(r: { ok: boolean; error?: string }, okText: string) {
    setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error ?? "Erro" });
    if (r.ok) router.refresh();
  }

  function setStatus(status: TicketStatus) {
    if (status === "resolved") return setResolveOpen(true);
    if (status === "cancelled") {
      setStatusReason("");
      return setStatusReasonOpen(status);
    }
    start(async () => result(await changeTicketStatus({ ticketId: ticket.id, status }), `Status: ${STATUS_LABELS[status]}`));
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
    start(async () => result(await changeTicketPriority({ ticketId: ticket.id, priority: p }), `Prioridade alterada para ${p}. Prazos recalculados.`));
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

        <div className="card space-y-3 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded px-2 py-0.5 text-xs font-bold ${PRIORITY_STYLES[ticket.priority]}`}>{ticket.priority}</span>
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs">{STATUS_LABELS[ticket.status]}</span>
            <span className="text-xs text-zinc-500">{TYPE_LABELS[ticket.type] ?? ticket.type} · Impacto {IMPACT_LABELS[ticket.impact as keyof typeof IMPACT_LABELS]} · Urgência {URGENCY_LABELS[ticket.urgency as keyof typeof URGENCY_LABELS]}</span>
          </div>
          {ticket.description ? <p className="whitespace-pre-wrap text-sm text-zinc-700">{ticket.description}</p> : <p className="text-sm text-zinc-400">Sem descrição.</p>}
          {ticket.requester_name && <p className="text-xs text-zinc-500">Solicitante (portal): {ticket.requester_name} {ticket.requester_email ? `· ${ticket.requester_email}` : ""}</p>}
          {ticket.solution && (
            <div className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">
              <strong>Solução ({ticket.solution_code ?? "—"}):</strong> {ticket.solution}
              {ticket.cause && <div className="mt-1">Causa: {ticket.cause}</div>}
            </div>
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-1.5 border-t border-zinc-100 pt-3">
              {(["triage", "in_progress", "pending_customer", "pending_third_party", "escalated", "resolved", "closed", "reopened", "cancelled"] as TicketStatus[])
                .filter((s) => s !== ticket.status)
                .map((s) => (
                  <button key={s} type="button" disabled={pending} onClick={() => setStatus(s)} className={`rounded-lg border px-2.5 py-1 text-xs ${s === "resolved" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : s === "cancelled" ? "border-red-200 text-red-700" : "border-zinc-200 hover:bg-zinc-50"}`}>
                    {STATUS_LABELS[s]}
                  </button>
                ))}
            </div>
          )}
        </div>

        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold">Linha do tempo</h2>
          <ol className="space-y-3 border-l border-zinc-200 pl-4">
            {events.map((e) => (
              <li key={e.id} className="relative">
                <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white ${e.type === "internal_note" ? "bg-amber-500" : e.type.startsWith("sla") ? "bg-red-500" : "bg-brand-500"}`} />
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-zinc-800">{EVENT_LABEL[e.type] ?? e.type}</span>
                  {e.type === "internal_note" && <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 text-[10px] text-amber-700"><Lock className="h-2.5 w-2.5" /> interna</span>}
                  {e.from_value && e.to_value && e.type === "status_change" && <span className="text-zinc-500">{STATUS_LABELS[e.from_value as TicketStatus] ?? e.from_value} → {STATUS_LABELS[e.to_value as TicketStatus] ?? e.to_value}</span>}
                  {e.type === "priority_change" && <span className="text-zinc-500">{e.from_value ?? ""} → {e.to_value}</span>}
                  {e.type === "assignment" && <span className="text-zinc-500">→ {memberName(e.to_value)}</span>}
                  <span className="text-[10px] text-zinc-400">{fmtDateTime(e.created_at)} · {e.author_name ?? "Sistema"}</span>
                </div>
                {e.content && <p className={`mt-1 whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${e.type === "internal_note" ? "bg-amber-50" : "bg-zinc-50"}`}>{e.content}</p>}
              </li>
            ))}
          </ol>

          {canEdit && (
            <form onSubmit={postComment} className="mt-4 space-y-2 border-t border-zinc-100 pt-4">
              <div className="flex gap-1 rounded-lg bg-zinc-100 p-1 text-xs">
                <button type="button" onClick={() => setIsPublic(true)} className={`flex-1 rounded-md px-3 py-1.5 ${isPublic ? "bg-white font-medium shadow-xs" : "text-zinc-600"}`}>Responder ao cliente</button>
                <button type="button" onClick={() => setIsPublic(false)} className={`flex-1 rounded-md px-3 py-1.5 ${!isPublic ? "bg-amber-100 font-medium text-amber-800" : "text-zinc-600"}`}>Nota interna</button>
              </div>
              <textarea className={`input min-h-24 ${!isPublic ? "bg-amber-50" : ""}`} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={isPublic ? "Escreva a resposta ao solicitante..." : "Nota visível apenas para a equipe..."} aria-label="Comentário" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                {isPublic && ticket.conversation_id ? (
                  <label className="flex items-center gap-2 text-xs text-zinc-600"><input type="checkbox" checked={sendToCustomer} onChange={(e) => setSendToCustomer(e.target.checked)} /><MessageSquare className="h-3.5 w-3.5" /> Enviar também pelo canal da conversa (WhatsApp/Instagram)</label>
                ) : <span />}
                <button type="submit" className="btn-primary text-xs" disabled={pending || !comment.trim()}><Send className="h-4 w-4" /> Registrar</button>
              </div>
            </form>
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
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-100">
                <div className={`h-full rounded-full ${sla.ev.percent >= 100 ? "bg-red-500" : sla.ev.percent >= 75 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, sla.ev.percent)}%` }} />
              </div>
            )}
            {ticket.sla_paused_minutes > 0 && <div className="mt-1 text-[11px] text-sky-600">Pausado por {ticket.sla_paused_minutes} min (aguardando cliente/terceiro)</div>}
            {policy && <div className="mt-1 text-[11px] text-zinc-400">{policy.business_hours_only ? "Contado em horário útil" : "Contado em horas corridas"}</div>}
          </div>
        </div>

        <div className="card space-y-3 p-5">
          <h2 className="text-sm font-semibold">Classificação e atribuição</h2>
          <Field label="Prioridade">
            <select className="input" value={ticket.priority} disabled={!canEdit || pending} onChange={(e) => setPriority(e.target.value as Priority)}>
              {(["P1", "P2", "P3", "P4"] as Priority[]).map((p) => <option key={p}>{p}</option>)}
            </select>
          </Field>
          <Field label="Responsável">
            <select className="input" value={ticket.assignee_user_id ?? ""} disabled={!canEdit || pending} onChange={(e) => updateField({ ticketId: ticket.id, assignee_user_id: e.target.value || null })}>
              <option value="">Não atribuído</option>
              {members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </Field>
          <Field label="Fila">
            <select className="input" value={ticket.queue_id ?? ""} disabled={!canEdit || pending} onChange={(e) => updateField({ ticketId: ticket.id, queue_id: e.target.value || null })}>
              <option value="">—</option>
              {queues.map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}
            </select>
          </Field>
          <Field label="Solicitante">
            <select className="input" value={ticket.contact_id ?? ""} disabled={!canEdit || pending} onChange={(e) => updateField({ ticketId: ticket.id, contact_id: e.target.value || null })}>
              <option value="">—</option>
              {contacts.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </Field>
          {ticket.contact_id && <Link href={`/app/contacts/${ticket.contact_id}`} className="block text-xs text-brand-700 hover:underline">Ver visão 360° do solicitante →</Link>}
          <Field label="Empresa">
            <select className="input" value={ticket.company_id ?? ""} disabled={!canEdit || pending} onChange={(e) => updateField({ ticketId: ticket.id, company_id: e.target.value || null })}>
              <option value="">—</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Produto/serviço">
            <select className="input" value={ticket.product_id ?? ""} disabled={!canEdit || pending} onChange={(e) => updateField({ ticketId: ticket.id, product_id: e.target.value || null })}>
              <option value="">—</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </Field>
          <Field label="Categoria">
            <input className="input" defaultValue={ticket.category ?? ""} disabled={!canEdit || pending} onBlur={(e) => e.target.value !== (ticket.category ?? "") && updateField({ ticketId: ticket.id, category: e.target.value || null })} />
          </Field>
        </div>

        {["resolved", "closed"].includes(ticket.status) && (
          <div className="card space-y-2 p-5">
            <h2 className="text-sm font-semibold">Satisfação (CSAT)</h2>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" disabled={!canEdit || pending} onClick={() => start(async () => result(await setTicketCsat(ticket.id, n), "CSAT registrado."))} aria-label={`${n} estrelas`}>
                  <Star className={`h-6 w-6 ${ticket.csat && n <= ticket.csat ? "fill-amber-400 text-amber-400" : "text-zinc-300"}`} />
                </button>
              ))}
            </div>
          </div>
        )}
      </aside>

      <Modal
        open={resolveOpen}
        onClose={() => setResolveOpen(false)}
        title="Resolver chamado"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setResolveOpen(false)}>Cancelar</button>
            <button type="button" className="btn-primary" disabled={pending || !solution.trim()} onClick={resolve}>Resolver</button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-zinc-500">A resolução exige código de solução e descrição (PRD §7.3). A conversa original é preservada.</p>
          <Field label="Código de solução" required>
            <select className="input" value={solutionCode} onChange={(e) => setSolutionCode(e.target.value)}>
              {SOLUTION_CODES.map((s) => <option key={s}>{s}</option>)}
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
            <button type="button" className="btn-secondary" onClick={() => setPrioOpen(null)}>Cancelar</button>
            <button type="button" className="btn-primary" disabled={pending || !prioReason.trim()} onClick={() => prioOpen && start(async () => { const r = await changeTicketPriority({ ticketId: ticket.id, priority: prioOpen, reason: prioReason }); result(r, `Prioridade alterada para ${prioOpen}.`); if (r.ok) setPrioOpen(null); })}>Confirmar</button>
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
            <button type="button" className="btn-secondary" onClick={() => setStatusReasonOpen(null)}>Voltar</button>
            <button type="button" className="btn-primary" disabled={pending || !statusReason.trim()} onClick={() => statusReasonOpen && start(async () => { const r = await changeTicketStatus({ ticketId: ticket.id, status: statusReasonOpen, reason: statusReason }); result(r, "Chamado cancelado."); if (r.ok) setStatusReasonOpen(null); })}>Cancelar chamado</button>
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
