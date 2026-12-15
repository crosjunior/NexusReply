"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { Plus, CheckCircle2, Circle, Trash2, Phone, Users, ListChecks, MessageSquare, StickyNote, Mail } from "lucide-react";
import { useConfirm } from "@/context/ConfirmContext";
import { Modal, Field, Feedback } from "@/components/ui/Modal";
import { EmptyState, Badge } from "@/components/ui/page";
import { deleteActivity, saveActivity, toggleActivity, type ActivityInput } from "@/app/app/crm/actions";
import { ACTIVITY_TYPE_LABELS, fmtDateTime } from "@/lib/crm/format";

export interface ActivityRow {
  id: string;
  workspace_id?: string | null;
  type: string;
  title: string;
  description: string | null;
  due_at: string | null;
  completed_at: string | null;
  priority: string;
  result: string | null;
  contact_id: string | null;
  deal_id: string | null;
  ticket_id: string | null;
  owner_user_id: string | null;
  contacts: { name: string | null; username: string | null; phone_number: string | null } | null;
  deals: { title: string } | null;
}

type Opt = { id: string; label: string };

const ICONS: Record<string, typeof Phone> = { call: Phone, meeting: Users, task: ListChecks, message: MessageSquare, note: StickyNote, email: Mail };
const PRIORITY: Record<string, string> = { high: "bg-red-50 text-red-700", medium: "bg-amber-50 text-amber-700", low: "bg-zinc-100 text-zinc-600" };
const PRIORITY_LABEL: Record<string, string> = { high: "Alta", medium: "Média", low: "Baixa" };

const FILTERS = [
  { key: "mine", label: "Minhas pendentes" },
  { key: "overdue", label: "Atrasadas" },
  { key: "today", label: "Hoje" },
  { key: "upcoming", label: "Próximas" },
  { key: "done", label: "Concluídas" },
  { key: "all", label: "Todas" },
] as const;

function toLocalInput(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 16);
}

export function ActivitiesManager({
  initial,
  contacts,
  deals,
  members,
  currentUserId,
  defaultContactId,
  defaultDealId,
  compact,
  isWorkspaceMode = false,
  companyNameById = {},
}: {
  initial: ActivityRow[];
  contacts: Opt[];
  deals: Opt[];
  members: Opt[];
  currentUserId: string;
  defaultContactId?: string;
  defaultDealId?: string;
  compact?: boolean;
  isWorkspaceMode?: boolean;
  companyNameById?: Record<string, string>;
}) {
  const confirmDialog = useConfirm();
  const [items, setItems] = useState<ActivityRow[]>(initial);
  useEffect(() => setItems(initial), [initial]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>(compact ? "all" : "mine");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ActivityInput>({ type: "task", title: "", priority: "medium", contact_id: defaultContactId ?? null, deal_id: defaultDealId ?? null });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const now = new Date();
  const endToday = new Date(now);
  endToday.setHours(23, 59, 59, 999);
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);

  const filtered = items.filter((a) => {
    const due = a.due_at ? new Date(a.due_at) : null;
    switch (filter) {
      case "mine":
        return !a.completed_at && a.owner_user_id === currentUserId;
      case "overdue":
        return !a.completed_at && !!due && due < now;
      case "today":
        return !a.completed_at && !!due && due >= startToday && due <= endToday;
      case "upcoming":
        return !a.completed_at && (!due || due > endToday);
      case "done":
        return !!a.completed_at;
      default:
        return true;
    }
  });

  function newActivity() {
    setForm({ type: "task", title: "", priority: "medium", contact_id: defaultContactId ?? null, deal_id: defaultDealId ?? null, owner_user_id: currentUserId });
    setMsg(null);
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveActivity(form);
      if (r.ok && r.data) {
        const contactLabel = contacts.find((c) => c.id === form.contact_id)?.label ?? null;
        const dealLabel = deals.find((d) => d.id === form.deal_id)?.label ?? null;
        const nextRow: ActivityRow = {
          id: r.data.id,
          type: form.type,
          title: form.title.trim(),
          description: form.description?.trim() || null,
          due_at: form.due_at ? new Date(form.due_at).toISOString() : null,
          completed_at: null,
          priority: form.priority ?? "medium",
          result: null,
          contact_id: form.contact_id ?? null,
          deal_id: form.deal_id ?? null,
          ticket_id: form.ticket_id ?? null,
          owner_user_id: form.owner_user_id || currentUserId,
          contacts: contactLabel ? { name: contactLabel, username: null, phone_number: null } : null,
          deals: dealLabel ? { title: dealLabel } : null,
        };
        setItems((prev) => (form.id ? prev.map((x) => (x.id === form.id ? { ...x, ...nextRow, completed_at: x.completed_at } : x)) : [nextRow, ...prev]));
        setOpen(false);
      } else if (!r.ok) setMsg({ ok: false, text: r.error });
    });
  }

  function toggle(a: ActivityRow) {
    const completedAt = a.completed_at ? null : new Date().toISOString();
    const prevVal = a.completed_at;
    setItems((prev) => prev.map((x) => (x.id === a.id ? { ...x, completed_at: completedAt } : x)));
    start(async () => {
      const r = await toggleActivity(a.id, !prevVal);
      if (!r.ok) {
        setItems((prev) => prev.map((x) => (x.id === a.id ? { ...x, completed_at: prevVal } : x)));
      }
    });
  }

  async function remove(a: ActivityRow) {
    const ok = await confirmDialog({
      title: "Excluir atividade",
      description: `Deseja excluir permanentemente a atividade "${a.title}"?`,
      confirmLabel: "Excluir atividade",
      danger: true,
    });
    if (!ok) return;
    const prevItems = items;
    setItems((prev) => prev.filter((x) => x.id !== a.id));
    start(async () => {
      const r = await deleteActivity(a.id);
      if (!r.ok) setItems(prevItems);
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`rounded-full px-3 py-1 text-xs ${filter === f.key ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={newActivity} className="btn-primary ml-auto text-xs">
          <Plus className="h-4 w-4" /> Nova atividade
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="Nenhuma atividade neste filtro" description="Planeje ligações, reuniões e tarefas para não perder nenhum follow-up." />
      ) : (
        <ul className="card divide-y divide-zinc-100">
          {filtered.map((a) => {
            const Icon = ICONS[a.type] ?? ListChecks;
            const overdue = !a.completed_at && a.due_at && new Date(a.due_at) < now;
            const contactLabel = a.contacts ? a.contacts.name || (a.contacts.username ? `@${a.contacts.username}` : a.contacts.phone_number) : null;
            return (
              <li key={a.id} className="flex items-start gap-3 px-4 py-3">
                <button type="button" onClick={() => toggle(a)} disabled={pending} className="mt-0.5 text-zinc-400 hover:text-emerald-600" aria-label={a.completed_at ? "Reabrir atividade" : "Concluir atividade"}>
                  {a.completed_at ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <Circle className="h-5 w-5" />}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Icon className="h-3.5 w-3.5 text-zinc-500" />
                    <span className={`text-sm font-medium ${a.completed_at ? "text-zinc-400 line-through" : "text-zinc-900"}`}>{a.title}</span>
                    <Badge className={PRIORITY[a.priority] ?? PRIORITY.medium}>{PRIORITY_LABEL[a.priority] ?? a.priority}</Badge>
                    {isWorkspaceMode && a.workspace_id && companyNameById[a.workspace_id] && (
                      <Badge className="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                        {companyNameById[a.workspace_id]}
                      </Badge>
                    )}
                    <span className="text-[11px] text-zinc-400">{ACTIVITY_TYPE_LABELS[a.type] ?? a.type}</span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-zinc-500">
                    {a.due_at && <span className={overdue ? "font-semibold text-red-600" : ""}>{overdue ? "Atrasada · " : ""}{fmtDateTime(a.due_at)}</span>}
                    {contactLabel && a.contact_id && <Link href={`/app/contacts/${a.contact_id}`} className="hover:text-brand-700">👤 {contactLabel}</Link>}
                    {a.deals && a.deal_id && <Link href={`/app/deals/${a.deal_id}`} className="hover:text-brand-700">💼 {a.deals.title}</Link>}
                    {a.ticket_id && <Link href={`/app/tickets/${a.ticket_id}`} className="hover:text-brand-700">🎫 Chamado</Link>}
                    {members.find((m) => m.id === a.owner_user_id) && <span>Resp.: {members.find((m) => m.id === a.owner_user_id)?.label}</span>}
                  </div>
                  {a.description && a.type !== "note" && <p className="mt-1 text-xs text-zinc-600">{a.description}</p>}
                  {a.type === "note" && a.description && a.description !== a.title && <p className="mt-1 whitespace-pre-wrap text-xs text-zinc-600">{a.description}</p>}
                </div>
                <button type="button" onClick={() => remove(a)} className="text-zinc-300 hover:text-red-600" aria-label="Excluir atividade">
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Nova atividade"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancelar</button>
            <button type="submit" form="activity-form" className="btn-primary" disabled={pending}>{pending ? "Salvando..." : "Salvar"}</button>
          </>
        }
      >
        <form id="activity-form" onSubmit={submit} className="space-y-3">
          <Feedback message={msg} onClose={() => setMsg(null)} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Tipo">
              <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {Object.entries(ACTIVITY_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Prioridade">
              <select className="input" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
                <option value="low">Baixa</option>
                <option value="medium">Média</option>
                <option value="high">Alta</option>
              </select>
            </Field>
            <Field label="Prazo">
              <input className="input" type="datetime-local" value={toLocalInput(form.due_at)} onChange={(e) => setForm({ ...form, due_at: e.target.value ? new Date(e.target.value).toISOString() : null })} />
            </Field>
            <Field label="Título" required className="sm:col-span-3">
              <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required placeholder="Ex.: Ligar para apresentar proposta" />
            </Field>
            <Field label="Responsável">
              <select className="input" value={form.owner_user_id ?? ""} onChange={(e) => setForm({ ...form, owner_user_id: e.target.value || null })}>
                {members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </Field>
            <Field label="Contato">
              <select className="input" value={form.contact_id ?? ""} onChange={(e) => setForm({ ...form, contact_id: e.target.value || null })}>
                <option value="">—</option>
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="Negócio">
              <select className="input" value={form.deal_id ?? ""} onChange={(e) => setForm({ ...form, deal_id: e.target.value || null })}>
                <option value="">—</option>
                {deals.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Descrição">
            <textarea rows={2} className="input" value={form.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
