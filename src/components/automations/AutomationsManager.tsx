"use client";

import { useEffect, useState, useTransition } from "react";
import { Plus, Play, Pause, Trash2, Pencil, FlaskConical, X, Sparkles } from "lucide-react";
import { useConfirm } from "@/context/ConfirmContext";
import { Modal, Field, Feedback } from "@/components/ui/Modal";
import { EmptyState, Badge } from "@/components/ui/page";
import { deleteAutomation, dryRunAutomation, saveAutomation, setAutomationStatus, type AutomationInput } from "@/app/app/automations/actions";
import { ACTION_TYPES, TRIGGERS, type ActionType, type ConditionOp, type TriggerType } from "@/lib/crm/automation";
import { fmtDateTime } from "@/lib/crm/format";

export interface AutomationRow extends AutomationInput {
  id: string;
  version: number;
  run_count: number;
  last_run_at: string | null;
  updated_at: string;
}

export interface RunRow {
  id: string;
  automation_id: string | null;
  trigger_type: string;
  entity_type: string | null;
  entity_id: string | null;
  status: string;
  steps: { description: string; ok?: boolean; error?: string }[];
  error: string | null;
  created_at: string;
}

const OPS: { key: ConditionOp; label: string }[] = [
  { key: "eq", label: "é igual a" },
  { key: "neq", label: "é diferente de" },
  { key: "contains", label: "contém" },
  { key: "gt", label: "maior que" },
  { key: "lt", label: "menor que" },
  { key: "in", label: "está em (lista)" },
  { key: "exists", label: "está preenchido" },
];

const FIELD_HINTS: Record<string, string[]> = {
  ticket: ["priority", "status", "category", "channel", "type", "impact", "urgency", "subject"],
  deal: ["value", "status", "stage_name", "source", "title", "lost_reason"],
  contact: ["channel", "lead_source", "interest", "lifecycle_stage", "tags", "email"],
  conversation: ["channel", "status"],
};

const TEMPLATES: AutomationInput[] = [
  {
    name: "P1 aberto → alerta imediato à equipe",
    trigger_type: "ticket_created",
    conditions: [{ field: "priority", op: "eq", value: "P1" }],
    actions: [{ type: "notify", params: { title: "🚨 P1 #{{number}}: {{subject}}", body: "Chamado crítico aberto via {{channel}}." } }],
    status: "active",
  },
  {
    name: "Negócio ganho → chamado de onboarding",
    trigger_type: "deal_won",
    conditions: [],
    actions: [
      { type: "create_ticket", params: { subject: "Onboarding: {{title}}", priority: "P3" } },
      { type: "add_tag", params: { tag: "cliente" } },
    ],
    status: "active",
  },
  {
    name: "SLA violado → escalar chamado",
    trigger_type: "ticket_sla_breached",
    conditions: [],
    actions: [
      { type: "set_ticket_status", params: { status: "escalated" } },
      { type: "notify", params: { title: "SLA violado no chamado #{{number}}", body: "{{subject}}" } },
    ],
    status: "active",
  },
  {
    name: "Novo negócio acima de R$ 50 mil → tarefa de qualificação",
    trigger_type: "deal_created",
    conditions: [{ field: "value", op: "gt", value: 50000 }],
    actions: [{ type: "create_activity", params: { title: "Qualificar oportunidade: {{title}}", due_hours: "4" } }],
    status: "active",
  },
];

const EMPTY: AutomationInput = { name: "", trigger_type: "ticket_created", conditions: [], actions: [{ type: "notify", params: { title: "" } }], status: "draft" };

export function AutomationsManager({ initial, runs, canEdit, canPublish }: { initial: AutomationRow[]; runs: RunRow[]; canEdit: boolean; canPublish: boolean }) {
  const confirmDialog = useConfirm();
  const [items, setItems] = useState<AutomationRow[]>(initial);
  useEffect(() => setItems(initial), [initial]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<AutomationInput>(EMPTY);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [dry, setDry] = useState<{ matched: boolean; sample: string; steps: string[] } | null>(null);
  const [pending, start] = useTransition();

  const entity = TRIGGERS.find((t) => t.key === form.trigger_type)?.entity ?? "ticket";
  const nameById = new Map(items.map((a) => [a.id, a.name]));

  function edit(a?: AutomationInput) {
    setForm(a ? JSON.parse(JSON.stringify(a)) : EMPTY);
    setMsg(null);
    setDry(null);
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveAutomation(form);
      if (r.ok && r.data) {
        const nowIso = new Date().toISOString();
        setItems((prev) => {
          const existing = prev.find((x) => x.id === r.data!.id);
          const row: AutomationRow = {
            ...form,
            id: r.data!.id,
            name: form.name.trim(),
            version: existing ? existing.version + 1 : 1,
            run_count: existing?.run_count ?? 0,
            last_run_at: existing?.last_run_at ?? null,
            updated_at: nowIso,
          };
          return existing ? prev.map((x) => (x.id === row.id ? row : x)) : [row, ...prev];
        });
        setOpen(false);
      } else if (!r.ok) setMsg({ ok: false, text: r.error });
    });
  }

  function toggleStatus(id: string, nextStatus: "active" | "paused") {
    const prevItems = items;
    setItems((prev) => prev.map((x) => (x.id === id ? { ...x, status: nextStatus } : x)));
    start(async () => {
      const r = await setAutomationStatus(id, nextStatus);
      if (!r.ok) setItems(prevItems);
    });
  }

  async function removeAutomation(a: AutomationRow) {
    const ok = await confirmDialog({
      title: "Excluir automação",
      description: `Deseja excluir permanentemente a automação "${a.name}"?`,
      confirmLabel: "Excluir automação",
      danger: true,
    });
    if (!ok) return;
    const prevItems = items;
    setItems((prev) => prev.filter((x) => x.id !== a.id));
    start(async () => {
      const r = await deleteAutomation(a.id);
      if (!r.ok) setItems(prevItems);
    });
  }

  function runDry() {
    start(async () => {
      const r = await dryRunAutomation(form);
      if (r.ok && r.data) setDry(r.data);
      else if (!r.ok) setMsg({ ok: false, text: r.error });
    });
  }

  return (
    <div className="space-y-6">
      {canEdit && (
        <div className="card space-y-3 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4 text-brand-600" /> Modelos prontos</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {TEMPLATES.map((t) => (
              <button key={t.name} type="button" onClick={() => edit({ ...t, status: canPublish ? t.status : "draft" })} className="rounded-lg border border-zinc-200 px-3 py-2 text-left text-xs hover:border-brand-300 hover:bg-brand-50">
                <div className="font-medium text-zinc-900">{t.name}</div>
                <div className="text-zinc-500">Gatilho: {TRIGGERS.find((x) => x.key === t.trigger_type)?.label}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Automações configuradas ({items.length})</h2>
        {canEdit && <button type="button" className="btn-primary text-xs" onClick={() => edit()}><Plus className="h-4 w-4" /> Nova automação</button>}
      </div>

      {items.length === 0 ? (
        <EmptyState title="Nenhuma automação" description="Use um modelo pronto acima ou crie sua própria regra." />
      ) : (
        <div className="space-y-2">
          {items.map((a) => (
            <div key={a.id} className="card flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{a.name}</span>
                  <Badge className={a.status === "active" ? "bg-emerald-50 text-emerald-700" : a.status === "paused" ? "bg-amber-50 text-amber-700" : "bg-zinc-100 text-zinc-600"}>{a.status === "active" ? "Ativa" : a.status === "paused" ? "Pausada" : "Rascunho"}</Badge>
                  <span className="text-[11px] text-zinc-400">v{a.version}</span>
                </div>
                <div className="mt-0.5 text-xs text-zinc-500">
                  Quando <strong>{TRIGGERS.find((t) => t.key === a.trigger_type)?.label}</strong>
                  {a.conditions.length > 0 && ` e ${a.conditions.map((c) => `${c.field} ${OPS.find((o) => o.key === c.op)?.label} ${c.value ?? ""}`).join(" e ")}`}
                  {" → "}
                  {a.actions.map((x) => ACTION_TYPES.find((t) => t.key === x.type)?.label).join(", ")}
                </div>
                <div className="text-[11px] text-zinc-400">{a.run_count} execução(ões){a.last_run_at ? ` · última ${fmtDateTime(a.last_run_at)}` : ""}</div>
              </div>
              {canEdit && (
                <div className="flex gap-1">
                  {a.status === "active" ? (
                    <button type="button" disabled={pending} onClick={() => toggleStatus(a.id, "paused")} className="btn-secondary text-xs" title="Pausar (kill switch)"><Pause className="h-3.5 w-3.5" /> Pausar</button>
                  ) : canPublish ? (
                    <button type="button" disabled={pending} onClick={() => toggleStatus(a.id, "active")} className="btn-secondary text-xs"><Play className="h-3.5 w-3.5" /> Ativar</button>
                  ) : null}
                  <button type="button" onClick={() => edit(a)} className="rounded-lg border border-zinc-200 p-2 hover:bg-zinc-100" aria-label="Editar"><Pencil className="h-3.5 w-3.5" /></button>
                  <button type="button" disabled={pending} onClick={() => removeAutomation(a)} className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-600" aria-label="Excluir"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Execuções recentes</h2>
        {runs.length === 0 ? <p className="text-xs text-zinc-500">Nenhuma execução registrada.</p> : (
          <div className="card overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-zinc-50 text-left text-zinc-500"><tr><th className="px-3 py-2">Quando</th><th className="px-3 py-2">Automação</th><th className="px-3 py-2">Gatilho</th><th className="px-3 py-2">Resultado</th><th className="px-3 py-2">Passos</th></tr></thead>
              <tbody className="divide-y divide-zinc-100">
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap px-3 py-2">{fmtDateTime(r.created_at)}</td>
                    <td className="px-3 py-2">{nameById.get(r.automation_id ?? "") ?? (r.status === "dry_run" ? "Simulação" : "—")}</td>
                    <td className="px-3 py-2">{TRIGGERS.find((t) => t.key === r.trigger_type)?.label ?? r.trigger_type}</td>
                    <td className="px-3 py-2"><Badge className={r.status === "success" ? "bg-emerald-50 text-emerald-700" : r.status === "failed" ? "bg-red-50 text-red-700" : r.status === "dry_run" ? "bg-sky-50 text-sky-700" : "bg-zinc-100 text-zinc-600"}>{r.status === "success" ? "Sucesso" : r.status === "failed" ? "Falhou" : r.status === "dry_run" ? "Dry-run" : "Ignorada"}</Badge></td>
                    <td className="px-3 py-2 text-zinc-600">{(r.steps ?? []).map((s) => `${s.ok === false ? "✗" : "✓"} ${s.description}`).join(" · ")}{r.error ? ` — ${r.error}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "Editar automação" : "Nova automação"}
        size="xl"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={runDry} disabled={pending}><FlaskConical className="h-4 w-4" /> Dry-run</button>
            <button type="submit" form="automation-form" className="btn-primary" disabled={pending}>{pending ? "Salvando..." : "Salvar"}</button>
          </>
        }
      >
        <form id="automation-form" onSubmit={submit} className="space-y-3">
          <Feedback message={msg} onClose={() => setMsg(null)} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Nome" required><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
            <Field label="Status">
              <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as AutomationInput["status"] })}>
                <option value="draft">Rascunho</option>
                {canPublish && <option value="active">Ativa (publicada)</option>}
                <option value="paused">Pausada</option>
              </select>
            </Field>
            <Field label="1. Gatilho (quando)">
              <select className="input" value={form.trigger_type} onChange={(e) => setForm({ ...form, trigger_type: e.target.value as TriggerType })}>
                {TRIGGERS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between"><span className="label mb-0">2. Condições (todas devem ser verdadeiras)</span>
              <button type="button" className="text-xs font-medium text-brand-700" onClick={() => setForm({ ...form, conditions: [...form.conditions, { field: FIELD_HINTS[entity]?.[0] ?? "", op: "eq", value: "" }] })}>+ condição</button>
            </div>
            {form.conditions.length === 0 && <p className="text-xs text-zinc-400">Sem condições: executa sempre que o gatilho ocorrer.</p>}
            {form.conditions.map((c, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <input className="input w-40" list={`fields-${entity}`} value={c.field} onChange={(e) => setForm({ ...form, conditions: form.conditions.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)) })} aria-label="Campo" />
                <select className="input w-40" value={c.op} onChange={(e) => setForm({ ...form, conditions: form.conditions.map((x, j) => (j === i ? { ...x, op: e.target.value as ConditionOp } : x)) })} aria-label="Operador">
                  {OPS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
                {c.op !== "exists" && <input className="input flex-1" value={String(c.value ?? "")} onChange={(e) => setForm({ ...form, conditions: form.conditions.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} aria-label="Valor" />}
                <button type="button" onClick={() => setForm({ ...form, conditions: form.conditions.filter((_, j) => j !== i) })} className="p-1 text-zinc-400 hover:text-red-600" aria-label="Remover condição"><X className="h-4 w-4" /></button>
              </div>
            ))}
            <datalist id={`fields-${entity}`}>{(FIELD_HINTS[entity] ?? []).map((f) => <option key={f} value={f} />)}</datalist>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between"><span className="label mb-0">3. Ações (em ordem)</span>
              <button type="button" className="text-xs font-medium text-brand-700" onClick={() => setForm({ ...form, actions: [...form.actions, { type: "notify", params: {} }] })}>+ ação</button>
            </div>
            {form.actions.map((a, i) => {
              const def = ACTION_TYPES.find((t) => t.key === a.type);
              return (
                <div key={i} className="space-y-2 rounded-lg border border-zinc-200 p-3">
                  <div className="flex items-center gap-2">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-100 text-[10px] font-bold text-brand-700">{i + 1}</span>
                    <select className="input flex-1" value={a.type} onChange={(e) => setForm({ ...form, actions: form.actions.map((x, j) => (j === i ? { type: e.target.value as ActionType, params: {} } : x)) })} aria-label="Tipo de ação">
                      {ACTION_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                    </select>
                    <button type="button" onClick={() => setForm({ ...form, actions: form.actions.filter((_, j) => j !== i) })} className="p-1 text-zinc-400 hover:text-red-600" aria-label="Remover ação"><X className="h-4 w-4" /></button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {def?.params.map((p) => (
                      <input key={p.key} className="input text-xs" placeholder={`${p.label}${p.placeholder ? ` — ex.: ${p.placeholder}` : ""}`} value={a.params?.[p.key] ?? ""} onChange={(e) => setForm({ ...form, actions: form.actions.map((x, j) => (j === i ? { ...x, params: { ...x.params, [p.key]: e.target.value } } : x)) })} aria-label={p.label} />
                    ))}
                  </div>
                </div>
              );
            })}
            <p className="text-[11px] text-zinc-400">Use variáveis como {"{{subject}}"}, {"{{number}}"}, {"{{title}}"}, {"{{name}}"} nos textos.</p>
          </div>

          {dry && (
            <div className={`rounded-lg p-3 text-xs ${dry.matched ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
              <div className="font-semibold">Dry-run sobre {dry.sample}: {dry.matched ? "condições atendidas ✓" : "condições NÃO atendidas"}</div>
              {dry.steps.length > 0 && <ul className="mt-1 list-disc pl-4">{dry.steps.map((s, i) => <li key={i}>{s}</li>)}</ul>}
              <div className="mt-1 opacity-70">Nenhuma ação foi executada.</div>
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}
