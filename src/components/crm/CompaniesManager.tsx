"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Plus, Pencil, Archive, Search, Building2, Download } from "lucide-react";
import { useConfirm } from "@/context/ConfirmContext";
import { Modal, Field, Feedback } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/page";
import { archiveCompany, saveCompany, type CompanyInput } from "@/app/app/crm/actions";
import { logExportAuditAction } from "@/app/app/company/audit-actions";
import { CompanyOwnershipField } from "@/components/company/CompanyOwnershipField";
import { formatOwnershipBadge, type DomainOwnershipOptions, type DomainVisibilityScope } from "@/lib/company/rules";
import { fmtMoney } from "@/lib/crm/format";
import { toCsv } from "@/lib/crm/import";

export interface CompanyRow {
  id: string;
  workspace_id?: string;
  visibility_scope?: DomainVisibilityScope;
  shared_workspace_ids?: string[];
  owner_group_id?: string | null;
  owner_badge?: string;
  can_edit_record?: boolean;
  name: string;
  trade_name: string | null;
  cnpj: string | null;
  segment: string | null;
  size: string | null;
  website: string | null;
  phone: string | null;
  email: string | null;
  parent_id: string | null;
  tags: string[] | null;
  notes: string | null;
  created_at: string;
  contacts_count: number;
  open_pipeline: number;
}

const SIZES = ["MEI", "Micro", "Pequena", "Média", "Grande", "Enterprise"];

function fmtCnpj(c?: string | null) {
  if (!c || c.length !== 14) return c ?? "—";
  return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;
}

const EMPTY: CompanyInput = { name: "", trade_name: "", cnpj: "", segment: "", size: "", website: "", phone: "", email: "", parent_id: null, tags: [], notes: "" };

export function CompaniesManager({
  initial,
  canCreate,
  canEdit,
  canDelete,
  canExport = false,
  ownershipOptions,
}: {
  initial: CompanyRow[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExport?: boolean;
  ownershipOptions?: DomainOwnershipOptions;
}) {
  const confirmDialog = useConfirm();
  const [items, setItems] = useState<CompanyRow[]>(initial);
  useEffect(() => setItems(initial), [initial]);
  const [q, setQ] = useState("");
  const [segment, setSegment] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CompanyInput>(EMPTY);
  const [tagsText, setTagsText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const segments = useMemo(() => [...new Set(items.map((c) => c.segment).filter(Boolean))] as string[], [items]);
  const nameById = useMemo(() => new Map(items.map((c) => [c.id, c.trade_name || c.name])), [items]);

  const filtered = items.filter((c) => {
    const text = `${c.name} ${c.trade_name ?? ""} ${c.cnpj ?? ""} ${c.email ?? ""}`.toLowerCase();
    return (!q || text.includes(q.toLowerCase())) && (!segment || c.segment === segment);
  });

  function openNew() {
    setForm({
      ...EMPTY,
      target_workspace_id: ownershipOptions?.activeWorkspaceId,
      visibility_scope: "company",
      shared_workspace_ids: [],
      owner_group_id: null,
    });
    setTagsText("");
    setMsg(null);
    setOpen(true);
  }

  function openEdit(c: CompanyRow) {
    setForm({
      id: c.id,
      target_workspace_id: c.workspace_id || ownershipOptions?.activeWorkspaceId,
      visibility_scope: c.visibility_scope ?? "company",
      shared_workspace_ids: c.shared_workspace_ids ?? [],
      owner_group_id: c.owner_group_id ?? null,
      name: c.name,
      trade_name: c.trade_name ?? "",
      cnpj: c.cnpj ?? "",
      segment: c.segment ?? "",
      size: c.size ?? "",
      website: c.website ?? "",
      phone: c.phone ?? "",
      email: c.email ?? "",
      parent_id: c.parent_id,
      notes: c.notes ?? "",
    });
    setTagsText((c.tags ?? []).join(", "));
    setMsg(null);
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const tags = tagsText.split(",").map((t) => t.trim()).filter(Boolean);
    start(async () => {
      const r = await saveCompany({ ...form, tags });
      if (r.ok && r.data) {
        const cleanCnpj = form.cnpj?.replace(/\D/g, "") || null;
        const ownerWs = form.target_workspace_id || ownershipOptions?.activeWorkspaceId || "";
        const scope = form.visibility_scope ?? "company";
        const sharedIds = form.shared_workspace_ids ?? [];
        const groupId = form.owner_group_id ?? null;
        setItems((prev) => {
          const existing = prev.find((x) => x.id === r.data!.id);
          const row: CompanyRow = {
            id: r.data!.id,
            workspace_id: ownerWs,
            visibility_scope: scope,
            shared_workspace_ids: sharedIds,
            owner_group_id: groupId,
            owner_badge: ownershipOptions
              ? formatOwnershipBadge({
                  recordWorkspaceId: ownerWs,
                  activeWorkspaceId: ownershipOptions.activeWorkspaceId,
                  visibilityScope: scope,
                  sharedWorkspaceIds: sharedIds,
                  ownerCompanyName: ownershipOptions.companyNamesById[ownerWs],
                  ownerGroupName: groupId ? ownershipOptions.groupNamesById[groupId] : null,
                })
              : existing?.owner_badge,
            can_edit_record: true,
            name: form.name.trim(),
            trade_name: form.trade_name?.trim() || null,
            cnpj: cleanCnpj,
            segment: form.segment?.trim() || null,
            size: form.size?.trim() || null,
            website: form.website?.trim() || null,
            phone: form.phone?.trim() || null,
            email: form.email?.trim() || null,
            parent_id: form.parent_id || null,
            tags,
            notes: form.notes?.trim() || null,
            created_at: existing?.created_at ?? new Date().toISOString(),
            contacts_count: existing?.contacts_count ?? 0,
            open_pipeline: existing?.open_pipeline ?? 0,
          };
          return existing ? prev.map((x) => (x.id === row.id ? row : x)) : [row, ...prev];
        });
        setOpen(false);
      } else if (!r.ok) setMsg({ ok: false, text: r.error });
    });
  }

  async function archive(c: CompanyRow) {
    const ok = await confirmDialog({
      title: "Arquivar cliente",
      description: `Arquivar o cliente "${c.trade_name || c.name}"?\nEle deixará de aparecer nas listas ativas.`,
      confirmLabel: "Arquivar cliente",
      danger: true,
    });
    if (!ok) return;
    const prevItems = items;
    setItems((prev) => prev.filter((x) => x.id !== c.id));
    start(async () => {
      const r = await archiveCompany(c.id);
      if (!r.ok) {
        setItems(prevItems);
        setMsg({ ok: false, text: r.error });
      }
    });
  }

  function exportCsv() {
    if (!canExport) return;
    const csv = toCsv(
      ["Razão social", "Nome fantasia", "CNPJ", "Segmento", "Porte", "Site", "Telefone", "E-mail", "Contatos", "Pipeline aberto"],
      filtered.map((c) => [c.name, c.trade_name, c.cnpj, c.segment, c.size, c.website, c.phone, c.email, c.contacts_count, c.open_pipeline]),
    );
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `clientes-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    void logExportAuditAction({ entity: "companies", count: filtered.length, format: "CSV" });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input className="input pl-9" placeholder="Buscar por nome, CNPJ ou e-mail..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar clientes" />
        </label>
        <select className="input sm:w-48" value={segment} onChange={(e) => setSegment(e.target.value)} aria-label="Filtrar segmento">
          <option value="">Todos os segmentos</option>
          {segments.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        {canExport && (
          <button type="button" onClick={exportCsv} className="btn-secondary">
            <Download className="h-4 w-4" /> Exportar
          </button>
        )}
        {canCreate && (
          <button type="button" onClick={openNew} className="btn-primary">
            <Plus className="h-4 w-4" /> Novo cliente
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="Nenhum cliente encontrado" description="Cadastre clientes B2B para vincular contatos, negócios e chamados." />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-medium">Cliente</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">CNPJ</th>
                <th className="hidden px-4 py-3 font-medium lg:table-cell">Segmento / porte</th>
                <th className="px-4 py-3 font-medium">Contatos</th>
                <th className="hidden px-4 py-3 font-medium sm:table-cell">Pipeline aberto</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filtered.map((c) => {
                const canMutateRow = c.can_edit_record !== false;
                return (
                <tr key={c.id} className="hover:bg-zinc-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/app/crm/companies/${c.id}`} className="flex items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                        <Building2 className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-semibold text-zinc-900 hover:text-brand-700">{c.trade_name || c.name}</span>
                          {c.owner_badge && (
                            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600">
                              {c.owner_badge}
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-xs text-zinc-500">
                          {c.trade_name ? c.name : c.email || c.website || "—"}
                          {c.parent_id && ` · filial de ${nameById.get(c.parent_id) ?? "matriz"}`}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className="hidden px-4 py-3 font-mono text-xs text-zinc-600 md:table-cell">{fmtCnpj(c.cnpj)}</td>
                  <td className="hidden px-4 py-3 text-xs text-zinc-600 lg:table-cell">{[c.segment, c.size].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="px-4 py-3 text-xs">{c.contacts_count}</td>
                  <td className="hidden px-4 py-3 text-xs font-semibold text-emerald-700 sm:table-cell">{fmtMoney(c.open_pipeline)}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      {canEdit && canMutateRow && (
                        <button type="button" onClick={() => openEdit(c)} className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100" title="Editar" aria-label={`Editar ${c.name}`}>
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {canDelete && canMutateRow && (
                        <button type="button" disabled={pending} onClick={() => archive(c)} className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-600 hover:bg-red-100" title="Arquivar" aria-label={`Arquivar ${c.name}`}>
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "Editar cliente" : "Novo cliente"}
        size="xl"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
              Cancelar
            </button>
            <button type="submit" form="company-form" className="btn-primary" disabled={pending}>
              {pending ? "Salvando..." : "Salvar cliente"}
            </button>
          </>
        }
      >
        <form id="company-form" onSubmit={submit} className="space-y-3">
          <Feedback message={msg} onClose={() => setMsg(null)} />
          <CompanyOwnershipField
            options={ownershipOptions}
            allowSharing
            workspaceId={form.target_workspace_id || ownershipOptions?.activeWorkspaceId || ""}
            visibilityScope={form.visibility_scope ?? "company"}
            sharedWorkspaceIds={form.shared_workspace_ids ?? []}
            ownerGroupId={form.owner_group_id ?? null}
            onChange={(next) =>
              setForm({
                ...form,
                target_workspace_id: next.workspaceId,
                visibility_scope: next.visibilityScope,
                shared_workspace_ids: next.sharedWorkspaceIds,
                owner_group_id: next.ownerGroupId,
              })
            }
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Razão social / nome" required>
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </Field>
            <Field label="Nome fantasia">
              <input className="input" value={form.trade_name} onChange={(e) => setForm({ ...form, trade_name: e.target.value })} />
            </Field>
            <Field label="CNPJ" hint="Dígitos verificadores validados">
              <input className="input font-mono" value={form.cnpj} onChange={(e) => setForm({ ...form, cnpj: e.target.value })} placeholder="00.000.000/0000-00" />
            </Field>
            <Field label="Matriz (hierarquia)">
              <select className="input" value={form.parent_id ?? ""} onChange={(e) => setForm({ ...form, parent_id: e.target.value || null })}>
                <option value="">— Independente / matriz —</option>
                {items
                  .filter((c) => c.id !== form.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.trade_name || c.name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Segmento">
              <input className="input" list="segments" value={form.segment} onChange={(e) => setForm({ ...form, segment: e.target.value })} placeholder="Ex.: Varejo, Imobiliário" />
              <datalist id="segments">
                {segments.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </Field>
            <Field label="Porte">
              <select className="input" value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })}>
                <option value="">—</option>
                {SIZES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
            <Field label="Telefone">
              <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="E-mail">
              <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Site">
              <input className="input" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://" />
            </Field>
            <Field label="Tags (separadas por vírgula)" className="sm:col-span-3">
              <input className="input" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="cliente-vip, parceiro" />
            </Field>
          </div>
          <Field label="Observações">
            <textarea rows={2} className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
