"use client";

import { useEffect, useState, useTransition } from "react";
import { Plus, Pencil, Trash2, Search, Package, Wrench } from "lucide-react";
import { Modal, Field, Feedback } from "@/components/ui/Modal";
import { EmptyState, Badge } from "@/components/ui/page";
import { deleteProduct, saveProduct, type ProductInput } from "@/app/app/crm/actions";
import { fmtMoney } from "@/lib/crm/format";

export interface ProductRow {
  id: string;
  name: string;
  sku: string | null;
  kind: "product" | "service";
  category: string | null;
  price: number;
  currency: string;
  recurrence: string;
  sla_hours: number | null;
  description: string | null;
  documentation_url: string | null;
  status: "active" | "inactive";
}

export const RECURRENCE_LABELS: Record<string, string> = {
  one_time: "Pagamento único",
  monthly: "Mensal",
  quarterly: "Trimestral",
  yearly: "Anual",
};

const EMPTY: ProductInput = { name: "", sku: "", kind: "product", category: "", price: 0, recurrence: "one_time", sla_hours: null, description: "", documentation_url: "", status: "active" };

export function ProductsManager({ initial, canCreate, canEdit, canDelete }: { initial: ProductRow[]; canCreate: boolean; canEdit: boolean; canDelete: boolean }) {
  const [items, setItems] = useState<ProductRow[]>(initial);
  useEffect(() => setItems(initial), [initial]);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"all" | "product" | "service">("all");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ProductInput>(EMPTY);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const filtered = items.filter(
    (p) => (kind === "all" || p.kind === kind) && (!q || `${p.name} ${p.sku ?? ""} ${p.category ?? ""}`.toLowerCase().includes(q.toLowerCase())),
  );

  function edit(p: ProductRow) {
    setForm({ ...p, sku: p.sku ?? "", category: p.category ?? "", description: p.description ?? "", documentation_url: p.documentation_url ?? "" });
    setMsg(null);
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveProduct(form);
      if (r.ok && r.data) {
        const row: ProductRow = {
          id: r.data.id,
          name: form.name.trim(),
          sku: form.sku?.trim() || null,
          kind: form.kind === "service" ? "service" : "product",
          category: form.category?.trim() || null,
          price: Number(form.price) || 0,
          currency: "BRL",
          recurrence: form.recurrence || "one_time",
          sla_hours: form.sla_hours ? Number(form.sla_hours) : null,
          description: form.description?.trim() || null,
          documentation_url: form.documentation_url?.trim() || null,
          status: form.status === "inactive" ? "inactive" : "active",
        };
        setItems((prev) => (form.id ? prev.map((x) => (x.id === row.id ? row : x)) : [row, ...prev]));
        setOpen(false);
      } else if (!r.ok) setMsg({ ok: false, text: r.error });
    });
  }

  function remove(p: ProductRow) {
    if (!confirm(`Excluir "${p.name}"?`)) return;
    start(async () => {
      const r = await deleteProduct(p.id);
      if (!r.ok) {
        alert(r.error);
      } else if (r.message) {
        setItems((prev) => prev.map((x) => (x.id === p.id ? { ...x, status: "inactive" } : x)));
        alert(r.message);
      } else {
        setItems((prev) => prev.filter((x) => x.id !== p.id));
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input className="input pl-9" placeholder="Buscar por nome, SKU ou categoria..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar produtos" />
        </label>
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1" role="tablist">
          {(["all", "product", "service"] as const).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-md px-3 py-1.5 text-xs font-medium ${kind === k ? "bg-white shadow-xs" : "text-zinc-600"}`}>
              {k === "all" ? "Todos" : k === "product" ? "Produtos" : "Serviços"}
            </button>
          ))}
        </div>
        {canCreate && (
          <button type="button" className="btn-primary" onClick={() => { setForm(EMPTY); setMsg(null); setOpen(true); }}>
            <Plus className="h-4 w-4" /> Novo item
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="Catálogo vazio" description="Cadastre produtos e serviços para usar em negócios, chamados e respostas do Agente de IA." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => (
            <div key={p.id} className={`card flex flex-col gap-2 p-4 ${p.status === "inactive" ? "opacity-60" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${p.kind === "service" ? "bg-sky-50 text-sky-700" : "bg-brand-50 text-brand-700"}`}>
                    {p.kind === "service" ? <Wrench className="h-4 w-4" /> : <Package className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{p.name}</div>
                    <div className="text-[11px] text-zinc-500">{[p.sku, p.category].filter(Boolean).join(" · ") || "—"}</div>
                  </div>
                </div>
                {p.status === "inactive" && <Badge className="bg-zinc-100 text-zinc-600">Inativo</Badge>}
              </div>
              <div className="text-lg font-bold text-emerald-700">
                {fmtMoney(p.price, p.currency)} <span className="text-xs font-normal text-zinc-500">{RECURRENCE_LABELS[p.recurrence] ?? p.recurrence}</span>
              </div>
              {p.description && <p className="line-clamp-2 text-xs text-zinc-600">{p.description}</p>}
              <div className="mt-auto flex items-center justify-between pt-2 text-[11px] text-zinc-500">
                <span>{p.sla_hours ? `SLA ${p.sla_hours}h` : "SLA padrão"}</span>
                <span className="flex gap-1">
                  {canEdit && (
                    <button type="button" onClick={() => edit(p)} className="rounded-lg border border-zinc-200 p-1.5 hover:bg-zinc-100" aria-label={`Editar ${p.name}`}>
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {canDelete && (
                    <button type="button" disabled={pending} onClick={() => remove(p)} className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-600 hover:bg-red-100" aria-label={`Excluir ${p.name}`}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "Editar item do catálogo" : "Novo produto ou serviço"}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancelar</button>
            <button type="submit" form="product-form" className="btn-primary" disabled={pending}>{pending ? "Salvando..." : "Salvar"}</button>
          </>
        }
      >
        <form id="product-form" onSubmit={submit} className="space-y-3">
          <Feedback message={msg} onClose={() => setMsg(null)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome" required>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </Field>
            <Field label="Tipo">
              <select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "product" | "service" })}>
                <option value="product">Produto</option>
                <option value="service">Serviço</option>
              </select>
            </Field>
            <Field label="SKU / código">
              <input className="input" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
            </Field>
            <Field label="Categoria">
              <input className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            </Field>
            <Field label="Preço (R$)">
              <input className="input" type="number" min={0} step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} />
            </Field>
            <Field label="Recorrência">
              <select className="input" value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value })}>
                {Object.entries(RECURRENCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="SLA de atendimento (horas)" hint="Opcional — usado nos chamados deste item">
              <input className="input" type="number" min={0} value={form.sla_hours ?? ""} onChange={(e) => setForm({ ...form, sla_hours: e.target.value ? Number(e.target.value) : null })} />
            </Field>
            <Field label="Status">
              <select className="input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as "active" | "inactive" })}>
                <option value="active">Ativo</option>
                <option value="inactive">Inativo</option>
              </select>
            </Field>
          </div>
          <Field label="URL de documentação">
            <input className="input" value={form.documentation_url} onChange={(e) => setForm({ ...form, documentation_url: e.target.value })} placeholder="https://" />
          </Field>
          <Field label="Descrição">
            <textarea className="input min-h-20" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
