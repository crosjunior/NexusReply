"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, Table2, LayoutGrid, AlertTriangle, ShieldCheck, PauseCircle, Download } from "lucide-react";
import { Modal, Field, Feedback } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/page";
import { createTicket } from "@/app/app/tickets/actions";
import type { TicketCategoryRow } from "@/app/app/tickets/category-actions";
import { logExportAuditAction } from "@/app/app/company/audit-actions";
import {
  computePriority,
  evaluateSla,
  formatPriorityLabel,
  formatRemaining,
  IMPACT_LABELS,
  STATUS_LABELS,
  TYPE_LABELS,
  URGENCY_LABELS,
  type Impact,
  type TicketStatus,
  type Urgency,
} from "@/lib/crm/sla";
import { TicketCategoriesDrawer } from "./TicketCategoriesDrawer";
import { PRIORITY_STYLES, timeAgo } from "@/lib/crm/format";
import { toCsv } from "@/lib/crm/import";

export interface TicketRow {
  id: string;
  workspace_id?: string | null;
  number: number;
  subject: string;
  category: string | null;
  type: string;
  priority: string;
  status: TicketStatus;
  channel: string;
  impact: Impact;
  urgency: Urgency;
  contact_id: string | null;
  company_id: string | null;
  queue_id: string | null;
  assignee_user_id: string | null;
  resolution_due_at: string | null;
  first_response_due_at: string | null;
  first_response_at: string | null;
  sla_breached: boolean;
  sla_paused_at: string | null;
  sla_paused_minutes: number;
  resolved_at: string | null;
  created_at: string;
  contacts: { name: string | null; username: string | null; phone_number: string | null } | null;
  companies: { name: string; trade_name: string | null } | null;
}

type Opt = { id: string; label: string };

const FILTERS = [
  { key: "open", label: "Em aberto" },
  { key: "mine", label: "Meus" },
  { key: "unassigned", label: "Não atribuídos" },
  { key: "overdue", label: "Atrasados" },
  { key: "critical", label: "Críticos (P1)" },
  { key: "pending", label: "Pendentes" },
  { key: "done", label: "Resolvidos/fechados" },
  { key: "all", label: "Todos" },
] as const;

const BOARD_COLUMNS: TicketStatus[] = ["new", "triage", "in_progress", "pending_customer", "escalated", "resolved"];

export function slaBadge(t: Pick<TicketRow, "created_at" | "resolution_due_at" | "status" | "sla_paused_minutes" | "sla_paused_at" | "resolved_at" | "sla_breached">) {
  const ev = evaluateSla({
    createdAt: new Date(t.created_at),
    dueAt: t.resolution_due_at ? new Date(t.resolution_due_at) : null,
    status: t.status,
    pausedMinutes: t.sla_paused_minutes,
    pausedAt: t.sla_paused_at ? new Date(t.sla_paused_at) : null,
    resolvedAt: t.resolved_at ? new Date(t.resolved_at) : null,
  });
  if (!t.resolution_due_at) return { cls: "text-zinc-400", label: "Sem SLA", icon: ShieldCheck, ev };
  if (ev.state === "breached" || t.sla_breached) return { cls: "text-red-600 font-semibold", label: ev.state === "breached" ? formatRemaining(ev.remainingMinutes) : "Violado", icon: AlertTriangle, ev };
  if (ev.state === "paused") return { cls: "text-sky-600", label: "Pausado", icon: PauseCircle, ev };
  if (ev.state === "met") return { cls: "text-emerald-600", label: "Cumprido", icon: ShieldCheck, ev };
  if (ev.state.startsWith("warning")) return { cls: ev.level >= 90 ? "text-orange-600 font-semibold" : "text-amber-600", label: `${formatRemaining(ev.remainingMinutes)} (${ev.percent}%)`, icon: AlertTriangle, ev };
  return { cls: "text-emerald-600", label: formatRemaining(ev.remainingMinutes), icon: ShieldCheck, ev };
}

export function TicketsManager({
  initial,
  contacts,
  companies,
  products,
  queues,
  members,
  categories: initialCategories = [],
  isAdmin = false,
  currentUserId,
  canCreate,
  canExport = false,
  defaults,
  isWorkspaceMode = false,
  companyNameById = {},
  workspaceOptions = [],
  defaultWorkspaceId = "",
}: {
  initial: TicketRow[];
  contacts: Opt[];
  companies: Opt[];
  products: Opt[];
  queues: Opt[];
  members: Opt[];
  categories?: TicketCategoryRow[];
  isAdmin?: boolean;
  currentUserId: string;
  canCreate: boolean;
  canExport?: boolean;
  defaults?: { contactId?: string; conversationId?: string; subject?: string };
  isWorkspaceMode?: boolean;
  companyNameById?: Record<string, string>;
  workspaceOptions?: Opt[];
  defaultWorkspaceId?: string;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("open");
  const [view, setView] = useState<"list" | "board">("list");
  const [q, setQ] = useState("");
  const [queue, setQueue] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    workspaceId: defaultWorkspaceId || workspaceOptions[0]?.id || "",
    subject: defaults?.subject ?? "",
    description: "",
    category: "",
    type: "incident",
    impact: "individual" as Impact,
    urgency: "medium" as Urgency,
    contactId: defaults?.contactId ?? "",
    companyId: "",
    productId: "",
    queueId: "",
    assigneeUserId: "",
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [categories, setCategories] = useState<TicketCategoryRow[]>(initialCategories);
  const [categoriesDrawerOpen, setCategoriesDrawerOpen] = useState(false);

  const activeCategories = useMemo(() => categories.filter((c) => c.is_active !== false), [categories]);

  const memberName = useMemo(() => new Map(members.map((m) => [m.id, m.label])), [members]);
  const queueName = useMemo(() => new Map(queues.map((m) => [m.id, m.label])), [queues]);

  const filtered = initial.filter((t) => {
    const done = ["resolved", "closed", "cancelled"].includes(t.status);
    const text = `#${t.number} ${t.subject} ${t.category ?? ""} ${t.contacts?.name ?? ""} ${t.companies?.name ?? ""}`.toLowerCase();
    if (q && !text.includes(q.toLowerCase())) return false;
    if (queue && t.queue_id !== queue) return false;
    switch (filter) {
      case "open":
        return !done;
      case "mine":
        return !done && t.assignee_user_id === currentUserId;
      case "unassigned":
        return !done && !t.assignee_user_id;
      case "overdue":
        return !done && (t.sla_breached || slaBadge(t).ev.state === "breached");
      case "critical":
        return !done && t.priority === "P1";
      case "pending":
        return ["pending_customer", "pending_third_party"].includes(t.status);
      case "done":
        return done;
      default:
        return true;
    }
  });

  const previewPriority = computePriority(form.impact, form.urgency);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await createTicket({
        workspaceId: form.workspaceId || undefined,
        subject: form.subject,
        description: form.description,
        category: form.category || null,
        type: form.type,
        impact: form.impact,
        urgency: form.urgency,
        contactId: form.contactId || null,
        companyId: form.companyId || null,
        productId: form.productId || null,
        queueId: form.queueId || null,
        assigneeUserId: form.assigneeUserId || null,
        conversationId: defaults?.conversationId ?? null,
        channel: defaults?.conversationId ? "inbox" : "manual",
      });
      if (r.ok && r.data) {
        setOpen(false);
        router.push(`/app/tickets/${r.data.id}`);
      } else if (!r.ok) setMsg({ ok: false, text: r.error });
    });
  }

  function exportCsv() {
    if (!canExport) return;
    const csv = toCsv(
      ["Número", "Assunto", "Prioridade", "Status", "Categoria", "Solicitante", "Responsável", "Criado em", "Prazo resolução", "SLA violado"],
      filtered.map((t) => [t.number, t.subject, t.priority, STATUS_LABELS[t.status], t.category, t.contacts?.name, memberName.get(t.assignee_user_id ?? "") ?? "", t.created_at, t.resolution_due_at, t.sla_breached ? "sim" : "não"]),
    );
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `chamados-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    void logExportAuditAction({ entity: "tickets", count: filtered.length, format: "CSV" });
  }

  const counts = {
    open: initial.filter((t) => !["resolved", "closed", "cancelled"].includes(t.status)).length,
    overdue: initial.filter((t) => !["resolved", "closed", "cancelled"].includes(t.status) && (t.sla_breached || slaBadge(t).ev.state === "breached")).length,
    p1: initial.filter((t) => t.priority === "P1" && !["resolved", "closed", "cancelled"].includes(t.status)).length,
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <div className="card p-3"><div className="text-[11px] text-zinc-500">Em aberto</div><div className="text-lg font-bold">{counts.open}</div></div>
        <div className="card p-3"><div className="text-[11px] text-zinc-500">SLA violado</div><div className={`text-lg font-bold ${counts.overdue ? "text-red-600" : ""}`}>{counts.overdue}</div></div>
        <div className="card p-3"><div className="text-[11px] text-zinc-500">Críticos P1</div><div className={`text-lg font-bold ${counts.p1 ? "text-red-600" : ""}`}>{counts.p1}</div></div>
      </div>

      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input className="input pl-9" placeholder="Buscar por número, assunto, solicitante..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar chamados" />
        </label>
        <select className="input lg:w-48" value={queue} onChange={(e) => setQueue(e.target.value)} aria-label="Filtrar fila">
          <option value="">Todas as filas</option>
          {queues.map((qq) => <option key={qq.id} value={qq.id}>{qq.label}</option>)}
        </select>
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1">
          <button type="button" title="Lista" onClick={() => setView("list")} className={`rounded-md px-2.5 py-1.5 ${view === "list" ? "bg-white shadow-xs" : "text-zinc-600"}`}><Table2 className="h-4 w-4" /></button>
          <button type="button" title="Quadro" onClick={() => setView("board")} className={`rounded-md px-2.5 py-1.5 ${view === "board" ? "bg-white shadow-xs" : "text-zinc-600"}`}><LayoutGrid className="h-4 w-4" /></button>
        </div>
        {canExport && (
          <button type="button" className="btn-secondary" onClick={exportCsv}><Download className="h-4 w-4" /> Exportar</button>
        )}
        {canCreate && <button type="button" className="btn-primary" onClick={() => { setMsg(null); setOpen(true); }}><Plus className="h-4 w-4" /> Novo chamado</button>}
      </div>

      <div className="flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" onClick={() => setFilter(f.key)} className={`rounded-full px-3 py-1 text-xs ${filter === f.key ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"}`}>
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="Nenhum chamado neste filtro" description="Chamados podem ser abertos manualmente, pelo Inbox, pelo portal do cliente, por automações ou pelo agente de IA no handoff." />
      ) : view === "list" ? (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-medium">#</th>
                <th className="px-4 py-3 font-medium">Assunto</th>
                <th className="px-4 py-3 font-medium">Prior.</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">Status</th>
                <th className="hidden px-4 py-3 font-medium lg:table-cell">Solicitante</th>
                <th className="hidden px-4 py-3 font-medium lg:table-cell">Responsável</th>
                <th className="px-4 py-3 font-medium">SLA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filtered.map((t) => {
                const sla = slaBadge(t);
                return (
                  <tr key={t.id} className={`hover:bg-zinc-50/60 ${sla.ev.state === "breached" ? "bg-red-50/40" : ""}`}>
                    <td className="px-4 py-2.5 font-mono text-xs text-zinc-500">#{t.number}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link href={`/app/tickets/${t.id}`} className="font-medium hover:text-brand-700">{t.subject}</Link>
                        {isWorkspaceMode && t.workspace_id && companyNameById[t.workspace_id] && (
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                            {companyNameById[t.workspace_id]}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-500">{[TYPE_LABELS[t.type] ?? t.type, t.category, queueName.get(t.queue_id ?? ""), timeAgo(t.created_at)].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td className="px-4 py-2.5"><span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${PRIORITY_STYLES[t.priority]}`}>{t.priority}</span></td>
                    <td className="hidden px-4 py-2.5 text-xs md:table-cell">{STATUS_LABELS[t.status]}</td>
                    <td className="hidden px-4 py-2.5 text-xs text-zinc-600 lg:table-cell">{t.contacts?.name || t.contacts?.username || t.companies?.trade_name || t.companies?.name || "—"}</td>
                    <td className="hidden px-4 py-2.5 text-xs text-zinc-600 lg:table-cell">{memberName.get(t.assignee_user_id ?? "") ?? <span className="text-amber-600">Não atribuído</span>}</td>
                    <td className={`px-4 py-2.5 text-xs ${sla.cls}`}><span className="inline-flex items-center gap-1"><sla.icon className="h-3.5 w-3.5" />{sla.label}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {BOARD_COLUMNS.map((col) => {
            const items = filtered.filter((t) => t.status === col || (col === "pending_customer" && t.status === "pending_third_party") || (col === "new" && t.status === "reopened"));
            return (
              <section key={col} className="w-72 shrink-0 rounded-xl bg-zinc-100/70 p-2.5">
                <header className="mb-2 flex items-center justify-between px-1 text-sm font-semibold">
                  {STATUS_LABELS[col]}
                  <span className="rounded-full bg-white px-2 text-[11px] font-medium">{items.length}</span>
                </header>
                <div className="space-y-2">
                  {items.map((t) => {
                    const sla = slaBadge(t);
                    return (
                      <Link key={t.id} href={`/app/tickets/${t.id}`} className="block rounded-lg border border-zinc-200 bg-white p-3 shadow-xs hover:shadow-md">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-zinc-400">#{t.number}</span>
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${PRIORITY_STYLES[t.priority]}`}>{t.priority}</span>
                        </div>
                        <div className="mt-1 text-sm font-medium leading-tight">{t.subject}</div>
                        {isWorkspaceMode && t.workspace_id && companyNameById[t.workspace_id] && (
                          <span className="mt-1 inline-block rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                            {companyNameById[t.workspace_id]}
                          </span>
                        )}
                        <div className={`mt-1.5 flex items-center gap-1 text-[11px] ${sla.cls}`}><sla.icon className="h-3 w-3" />{sla.label}</div>
                      </Link>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Novo chamado"
        size="xl"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancelar</button>
            <button type="submit" form="ticket-form" className="btn-primary" disabled={pending}>{pending ? "Abrindo..." : "Abrir chamado"}</button>
          </>
        }
      >
        <form id="ticket-form" onSubmit={submit} className="space-y-3">
          <Feedback message={msg} onClose={() => setMsg(null)} />
          <div className="grid gap-3 sm:grid-cols-3">
            {workspaceOptions.length > 1 && (
              <Field label="Empresa" required className="sm:col-span-3">
                <select
                  className="input"
                  value={form.workspaceId}
                  onChange={(e) => setForm({ ...form, workspaceId: e.target.value })}
                  required
                >
                  {workspaceOptions.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Assunto" required className="sm:col-span-2">
              <input className="input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} required />
            </Field>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1">
                <label className="text-xs font-medium text-zinc-700">Categoria</label>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setCategoriesDrawerOpen(true)}
                    className="text-[11px] font-semibold text-brand-600 hover:underline"
                  >
                    + Nova
                  </button>
                )}
              </div>
              <select
                className="input"
                value={form.category}
                onChange={(e) => {
                  if (e.target.value === "__add_new_category__") {
                    setCategoriesDrawerOpen(true);
                    return;
                  }
                  setForm({ ...form, category: e.target.value });
                }}
              >
                <option value="">Selecionar categoria...</option>
                {activeCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
                {isAdmin && <option value="__add_new_category__">+ Adicionar nova categoria...</option>}
              </select>
            </div>
            <Field label="Tipo">
              <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Impacto">
              <select className="input" value={form.impact} onChange={(e) => setForm({ ...form, impact: e.target.value as Impact })}>
                {Object.entries(IMPACT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Urgência">
              <select className="input" value={form.urgency} onChange={(e) => setForm({ ...form, urgency: e.target.value as Urgency })}>
                {Object.entries(URGENCY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Fila">
              <select className="input" value={form.queueId} onChange={(e) => setForm({ ...form, queueId: e.target.value })}>
                <option value="">Fila padrão</option>
                {queues.map((qq) => <option key={qq.id} value={qq.id}>{qq.label}</option>)}
              </select>
            </Field>
            <Field label="Solicitante (contato)">
              <select className="input" value={form.contactId} onChange={(e) => setForm({ ...form, contactId: e.target.value })}>
                <option value="">—</option>
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="Empresa">
              <select className="input" value={form.companyId} onChange={(e) => setForm({ ...form, companyId: e.target.value })}>
                <option value="">—</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="Produto/serviço" className="sm:col-span-2">
              <select className="input" value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}>
                <option value="">—</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </Field>
            <Field label="Responsável">
              <select className="input" value={form.assigneeUserId} onChange={(e) => setForm({ ...form, assigneeUserId: e.target.value })}>
                <option value="">Não atribuído (fila)</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-zinc-50 px-3 py-1.5 text-xs">
            <span>Prioridade pela matriz:</span>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${PRIORITY_STYLES[previewPriority]}`}>{formatPriorityLabel(previewPriority)}</span>
            <span className="text-zinc-500">— SLA aplicado automaticamente.</span>
          </div>
          <Field label="Descrição">
            <textarea rows={2} className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </form>
      </Modal>

      {isAdmin && (
        <TicketCategoriesDrawer
          open={categoriesDrawerOpen}
          onClose={() => setCategoriesDrawerOpen(false)}
          categories={categories}
          queues={queues}
          onCategoriesChange={setCategories}
          onSelectCreated={(cat) => setForm((f) => ({ ...f, category: cat.name, queueId: f.queueId || cat.default_queue_id || "" }))}
        />
      )}
    </div>
  );
}
