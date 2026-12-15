"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Plus, Pencil, Trash2, Search, Package, Wrench, MapPin, Eye, X, ChevronLeft, ChevronRight } from "lucide-react";
import { useConfirm } from "@/context/ConfirmContext";
import { Modal, Field, Feedback } from "@/components/ui/Modal";
import { EmptyState, Badge } from "@/components/ui/page";
import { deleteProduct, saveProduct, type ProductInput } from "@/app/app/crm/actions";
import { CompanyOwnershipField } from "@/components/company/CompanyOwnershipField";
import { formatOwnershipBadge, type DomainOwnershipOptions, type DomainVisibilityScope } from "@/lib/company/rules";
import { fmtMoney } from "@/lib/crm/format";
import {
  AVAILABILITY_LABELS,
  AVAILABILITY_STYLES,
  OFFER_TYPE_LABELS,
  normalizeSearchText,
  type AvailabilityStatus,
  type OfferType,
} from "@/lib/crm/products";

export interface ProductRow {
  id: string;
  workspace_id?: string;
  visibility_scope?: DomainVisibilityScope;
  shared_workspace_ids?: string[];
  owner_group_id?: string | null;
  owner_badge?: string;
  can_edit_record?: boolean;
  name: string;
  sku: string | null;
  kind: "product" | "service";
  category: string | null;
  subcategory: string | null;
  location: string | null;
  availability_status: AvailabilityStatus;
  offer_type: OfferType;
  tags: string[];
  attributes: Record<string, string>;
  summary: string;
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

const PAGE_SIZE = 24;

const EMPTY: ProductInput = {
  name: "",
  sku: "",
  kind: "product",
  category: "",
  subcategory: "",
  location: "",
  availability_status: "available",
  offer_type: "sale",
  tags: [],
  attributes: {},
  price: 0,
  recurrence: "one_time",
  sla_hours: null,
  description: "",
  documentation_url: "",
  status: "active",
};

export function ProductsManager({
  initial,
  canCreate,
  canEdit,
  canDelete,
  ownershipOptions,
}: {
  initial: ProductRow[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  ownershipOptions?: DomainOwnershipOptions;
}) {
  const confirmDialog = useConfirm();
  const [items, setItems] = useState<ProductRow[]>(initial);
  useEffect(() => setItems(initial), [initial]);

  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"all" | "product" | "service">("all");
  const [availFilter, setAvailFilter] = useState<"all" | AvailabilityStatus>("all");
  const [catFilter, setCatFilter] = useState("");
  const [page, setPage] = useState(1);

  const [open, setOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<ProductRow | null>(null);
  const [form, setForm] = useState<ProductInput>(EMPTY);
  const [tagsText, setTagsText] = useState("");
  const [attrRows, setAttrRows] = useState<{ key: string; value: string }[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const categories = useMemo(
    () => [...new Set(items.map((p) => p.category).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b)),
    [items],
  );

  const counts = useMemo(() => {
    let available = 0;
    let negotiating = 0;
    let sold = 0;
    for (const p of items) {
      if (p.availability_status === "available") available++;
      else if (p.availability_status === "negotiating" || p.availability_status === "reserved") negotiating++;
      else if (p.availability_status === "sold") sold++;
    }
    return { total: items.length, available, negotiating, sold };
  }, [items]);

  const qNorm = normalizeSearchText(q);
  const filtered = useMemo(() => {
    return items.filter((p) => {
      if (kind !== "all" && p.kind !== kind) return false;
      if (availFilter !== "all" && p.availability_status !== availFilter) return false;
      if (catFilter && p.category !== catFilter) return false;
      if (!qNorm) return true;
      const hay = normalizeSearchText(
        p.name,
        p.sku,
        p.category,
        p.subcategory,
        p.location,
        p.summary,
        ...p.tags,
        ...Object.entries(p.attributes).flat(),
      );
      return hay.includes(qNorm);
    });
  }, [items, kind, availFilter, catFilter, qNorm]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [q, kind, availFilter, catFilter]);

  function openNew() {
    setForm({
      ...EMPTY,
      target_workspace_id: ownershipOptions?.activeWorkspaceId,
      visibility_scope: "company",
      shared_workspace_ids: [],
      owner_group_id: null,
    });
    setTagsText("");
    setAttrRows([]);
    setMsg(null);
    setOpen(true);
  }

  function edit(p: ProductRow) {
    setForm({
      id: p.id,
      target_workspace_id: p.workspace_id || ownershipOptions?.activeWorkspaceId,
      visibility_scope: p.visibility_scope ?? "company",
      shared_workspace_ids: p.shared_workspace_ids ?? [],
      owner_group_id: p.owner_group_id ?? null,
      name: p.name,
      sku: p.sku ?? "",
      kind: p.kind,
      category: p.category ?? "",
      subcategory: p.subcategory ?? "",
      location: p.location ?? "",
      availability_status: p.availability_status,
      offer_type: p.offer_type,
      tags: p.tags,
      attributes: p.attributes,
      price: p.price,
      recurrence: p.recurrence,
      sla_hours: p.sla_hours,
      description: p.summary,
      documentation_url: p.documentation_url ?? "",
      status: p.status,
    });
    setTagsText(p.tags.join(", "));
    setAttrRows(Object.entries(p.attributes).map(([key, value]) => ({ key, value })));
    setMsg(null);
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const tags = tagsText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const attributes: Record<string, string> = {};
    for (const row of attrRows) {
      const k = row.key.trim();
      const v = row.value.trim();
      if (k && v) attributes[k] = v;
    }
    const payload: ProductInput = { ...form, tags, attributes };

    start(async () => {
      const r = await saveProduct(payload);
      if (r.ok && r.data) {
        const ownerWs = form.target_workspace_id || ownershipOptions?.activeWorkspaceId || "";
        const scope = form.visibility_scope ?? "company";
        const sharedIds = form.shared_workspace_ids ?? [];
        const groupId = form.owner_group_id ?? null;
        const updated: ProductRow = {
          id: r.data.id,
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
            : undefined,
          can_edit_record: true,
          name: form.name.trim(),
          sku: form.sku?.trim() || null,
          kind: form.kind === "service" ? "service" : "product",
          category: form.category?.trim() || null,
          subcategory: form.subcategory?.trim() || null,
          location: form.location?.trim() || null,
          availability_status: form.availability_status ?? "available",
          offer_type: form.offer_type ?? "sale",
          tags,
          attributes,
          summary: form.description?.trim() || "",
          price: Number(form.price) || 0,
          currency: "BRL",
          recurrence: form.recurrence || "one_time",
          sla_hours: form.sla_hours ? Number(form.sla_hours) : null,
          description: form.description?.trim() || null,
          documentation_url: form.documentation_url?.trim() || null,
          status: form.status === "inactive" ? "inactive" : "active",
        };
        setItems((prev) => (form.id ? prev.map((x) => (x.id === updated.id ? updated : x)) : [updated, ...prev]));
        setOpen(false);
      } else if (!r.ok) setMsg({ ok: false, text: r.error });
    });
  }

  async function remove(p: ProductRow) {
    const ok = await confirmDialog({
      title: "Excluir item do catálogo",
      description: `Deseja excluir "${p.name}"?`,
      confirmLabel: "Excluir",
      danger: true,
    });
    if (!ok) return;
    start(async () => {
      const r = await deleteProduct(p.id);
      if (!r.ok) {
        setMsg({ ok: false, text: r.error });
      } else if (r.message) {
        setItems((prev) => prev.map((x) => (x.id === p.id ? { ...x, status: "inactive" } : x)));
        setMsg({ ok: true, text: r.message });
      } else {
        setItems((prev) => prev.filter((x) => x.id !== p.id));
      }
    });
  }

  return (
    <div className="space-y-4">
      {items.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => setAvailFilter("all")}
            className={`card p-3 text-left transition ${availFilter === "all" ? "border-brand-500 ring-2 ring-brand-100" : "hover:border-zinc-300"}`}
          >
            <div className="text-[11px] font-medium text-zinc-500">Total no catálogo</div>
            <div className="text-xl font-bold text-zinc-900">{counts.total}</div>
          </button>
          <button
            type="button"
            onClick={() => setAvailFilter("available")}
            className={`card p-3 text-left transition ${availFilter === "available" ? "border-emerald-500 ring-2 ring-emerald-100" : "hover:border-zinc-300"}`}
          >
            <div className="text-[11px] font-medium text-emerald-700">Disponíveis</div>
            <div className="text-xl font-bold text-emerald-700">{counts.available}</div>
          </button>
          <button
            type="button"
            onClick={() => setAvailFilter("negotiating")}
            className={`card p-3 text-left transition ${availFilter === "negotiating" ? "border-amber-500 ring-2 ring-amber-100" : "hover:border-zinc-300"}`}
          >
            <div className="text-[11px] font-medium text-amber-700">Em negociação</div>
            <div className="text-xl font-bold text-amber-700">{counts.negotiating}</div>
          </button>
          <button
            type="button"
            onClick={() => setAvailFilter("sold")}
            className={`card p-3 text-left transition ${availFilter === "sold" ? "border-sky-500 ring-2 ring-sky-100" : "hover:border-zinc-300"}`}
          >
            <div className="text-[11px] font-medium text-sky-700">Vendidas / locadas</div>
            <div className="text-xl font-bold text-sky-700">{counts.sold}</div>
          </button>
        </div>
      )}

      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            className="input pl-9"
            placeholder="Buscar por código/SKU, nome, operação, piso, âncora ou atributo..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Buscar produtos"
          />
        </label>
        <select className="input lg:w-44" value={availFilter} onChange={(e) => setAvailFilter(e.target.value as "all" | AvailabilityStatus)} aria-label="Filtrar disponibilidade">
          <option value="all">Todos os status</option>
          {Object.entries(AVAILABILITY_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        {categories.length > 0 && (
          <select className="input lg:w-48" value={catFilter} onChange={(e) => setCatFilter(e.target.value)} aria-label="Filtrar categoria">
            <option value="">Todas as categorias</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1" role="tablist">
          {(["all", "product", "service"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${kind === k ? "bg-white shadow-xs" : "text-zinc-600"}`}
            >
              {k === "all" ? "Todos" : k === "product" ? "Produtos" : "Serviços"}
            </button>
          ))}
        </div>
        {canCreate && (
          <button type="button" className="btn-primary shrink-0" onClick={openNew}>
            <Plus className="h-4 w-4" /> Novo item
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="Nenhum item encontrado" description="Cadastre produtos, serviços ou unidades comerciais para usar em negócios, chamados e respostas da IA." />
      ) : (
        <>
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>
              Exibindo {visible.length} de {filtered.length} item(ns)
            </span>
            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-zinc-200 bg-white p-1 hover:bg-zinc-50 disabled:opacity-40"
                  aria-label="Página anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-2 font-medium text-zinc-700">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-lg border border-zinc-200 bg-white p-1 hover:bg-zinc-50 disabled:opacity-40"
                  aria-label="Próxima página"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((p) => {
              const area = p.attributes["Área (ABL)"];
              const op = p.attributes["Operação atual"];
              return (
                <div key={p.id} className={`card flex flex-col gap-2 p-4 transition hover:border-zinc-300 ${p.status === "inactive" ? "opacity-60" : ""}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${p.kind === "service" ? "bg-sky-50 text-sky-700" : "bg-brand-50 text-brand-700"}`}>
                        {p.kind === "service" ? <Wrench className="h-4 w-4" /> : <Package className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-zinc-900">{p.name}</div>
                        <div className="truncate text-[11px] text-zinc-500">{[p.sku, p.category].filter(Boolean).join(" · ") || "—"}</div>
                      </div>
                    </div>
                    <Badge className={AVAILABILITY_STYLES[p.availability_status]}>{AVAILABILITY_LABELS[p.availability_status]}</Badge>
                  </div>

                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="text-base font-bold text-emerald-700">
                      {p.price > 0 ? (
                        <>
                          {fmtMoney(p.price, p.currency)}{" "}
                          <span className="text-xs font-normal text-zinc-500">{RECURRENCE_LABELS[p.recurrence] ?? p.recurrence}</span>
                        </>
                      ) : (
                        <span className="text-xs font-semibold text-zinc-600">{OFFER_TYPE_LABELS[p.offer_type]} · Sob consulta</span>
                      )}
                    </div>
                    {area && <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-zinc-700">{area}</span>}
                  </div>

                  {op && <div className="text-xs font-medium text-zinc-800">Operação: {op}</div>}
                  {p.location && (
                    <div className="flex items-center gap-1 truncate text-[11px] text-zinc-500">
                      <MapPin className="h-3 w-3 shrink-0" />
                      <span className="truncate">{p.location}</span>
                    </div>
                  )}
                  {p.summary && <p className="line-clamp-2 text-xs text-zinc-600">{p.summary}</p>}

                  <div className="mt-auto flex items-center justify-between gap-2 pt-2 text-[11px] text-zinc-500">
                    <span className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="truncate">{p.sla_hours ? `SLA ${p.sla_hours}h` : p.subcategory || OFFER_TYPE_LABELS[p.offer_type]}</span>
                      {p.owner_badge && (
                        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600">
                          {p.owner_badge}
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 gap-1">
                      <button type="button" onClick={() => setDetailItem(p)} className="rounded-lg border border-zinc-200 p-1.5 hover:bg-zinc-100" aria-label={`Detalhes de ${p.name}`} title="Ver ficha completa">
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      {canEdit && p.can_edit_record !== false && (
                        <button type="button" onClick={() => edit(p)} className="rounded-lg border border-zinc-200 p-1.5 hover:bg-zinc-100" aria-label={`Editar ${p.name}`} title="Editar">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {canDelete && p.can_edit_record !== false && (
                        <button type="button" disabled={pending} onClick={() => remove(p)} className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-600 hover:bg-red-100" aria-label={`Excluir ${p.name}`} title="Excluir">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Modal Ficha Técnica Completa */}
      <Modal
        open={!!detailItem}
        onClose={() => setDetailItem(null)}
        title={detailItem?.name ?? "Ficha do item"}
        subtitle={[detailItem?.sku, detailItem?.category, detailItem?.subcategory].filter(Boolean).join(" · ")}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setDetailItem(null)}>
              Fechar
            </button>
            {canEdit && detailItem && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  const target = detailItem;
                  setDetailItem(null);
                  edit(target);
                }}
              >
                <Pencil className="h-3.5 w-3.5" /> Editar item
              </button>
            )}
          </>
        }
      >
        {detailItem && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={AVAILABILITY_STYLES[detailItem.availability_status]}>{AVAILABILITY_LABELS[detailItem.availability_status]}</Badge>
              <Badge className="bg-zinc-100 text-zinc-700">{OFFER_TYPE_LABELS[detailItem.offer_type]}</Badge>
              {detailItem.location && (
                <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-0.5 text-zinc-700">
                  <MapPin className="h-3 w-3" /> {detailItem.location}
                </span>
              )}
              {detailItem.price > 0 && (
                <span className="ml-auto text-sm font-bold text-emerald-700">
                  {fmtMoney(detailItem.price, detailItem.currency)} ({RECURRENCE_LABELS[detailItem.recurrence] ?? detailItem.recurrence})
                </span>
              )}
            </div>
            {Object.keys(detailItem.attributes).length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2">
                {Object.entries(detailItem.attributes).map(([k, v]) => (
                  <div key={k} className="rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">{k}</div>
                    <div className="mt-0.5 font-medium text-zinc-900">{v}</div>
                  </div>
                ))}
              </div>
            )}
            {detailItem.summary && <p className="whitespace-pre-wrap rounded-lg border border-zinc-200 p-3 text-zinc-700">{detailItem.summary}</p>}
            {detailItem.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {detailItem.tags.map((t) => (
                  <span key={t} className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-medium text-brand-700">
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Modal Criar / Editar Genérico */}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "Editar item do catálogo" : "Novo produto ou serviço"}
        subtitle="Estrutura flexível para lojas, imóveis, planos, produtos ou serviços"
        size="xl"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
              Cancelar
            </button>
            <button type="submit" form="product-form" className="btn-primary" disabled={pending}>
              {pending ? "Salvando..." : "Salvar"}
            </button>
          </>
        }
      >
        <form id="product-form" onSubmit={submit} className="space-y-3">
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
          <div className="grid gap-2.5 sm:grid-cols-4">
            <Field label="Nome" required className="sm:col-span-2">
              <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </Field>
            <Field label="SKU / código">
              <input className="input font-mono" value={form.sku ?? ""} onChange={(e) => setForm({ ...form, sku: e.target.value })} placeholder="Ex.: VM-1001" />
            </Field>
            <Field label="Status comercial">
              <select
                className="input"
                value={form.availability_status ?? "available"}
                onChange={(e) => setForm({ ...form, availability_status: e.target.value as AvailabilityStatus })}
              >
                {Object.entries(AVAILABILITY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Tipo">
              <select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "product" | "service" })}>
                <option value="product">Produto</option>
                <option value="service">Serviço</option>
              </select>
            </Field>
            <Field label="Modalidade">
              <select className="input" value={form.offer_type ?? "sale"} onChange={(e) => setForm({ ...form, offer_type: e.target.value as OfferType })}>
                {Object.entries(OFFER_TYPE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Categoria">
              <input className="input" value={form.category ?? ""} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Ex.: 1º Piso · Megaloja" />
            </Field>
            <Field label="Subcategoria / classe">
              <input className="input" value={form.subcategory ?? ""} onChange={(e) => setForm({ ...form, subcategory: e.target.value })} placeholder="Ex.: Satélite, Âncora, SaaS" />
            </Field>

            <Field label="Preço (R$)">
              <input className="input" type="number" min={0} step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} />
            </Field>
            <Field label="Recorrência">
              <select className="input" value={form.recurrence} onChange={(e) => setForm({ ...form, recurrence: e.target.value })}>
                {Object.entries(RECURRENCE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Localização / Setor">
              <input className="input" value={form.location ?? ""} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Ex.: Extremidade Kennedy" />
            </Field>
            <Field label="SLA (horas) · Ativo">
              <div className="flex gap-2">
                <input
                  className="input w-24"
                  type="number"
                  min={0}
                  placeholder="SLA"
                  value={form.sla_hours ?? ""}
                  onChange={(e) => setForm({ ...form, sla_hours: e.target.value ? Number(e.target.value) : null })}
                />
                <select className="input flex-1" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as "active" | "inactive" })}>
                  <option value="active">Ativo</option>
                  <option value="inactive">Inativo</option>
                </select>
              </div>
            </Field>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <Field label="Tags (separadas por vírgula)">
              <input className="input" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="ex: destaque, categoria-a, promocao" />
            </Field>
            <Field label="URL de documentação / planta / ficha">
              <input className="input" value={form.documentation_url ?? ""} onChange={(e) => setForm({ ...form, documentation_url: e.target.value })} placeholder="https://" />
            </Field>
          </div>

          <div className="space-y-2 rounded-xl border border-zinc-200/80 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">Atributos específicos (opcionais)</span>
              <button
                type="button"
                onClick={() => setAttrRows((prev) => [...prev, { key: "", value: "" }])}
                className="text-xs font-semibold text-brand-700 hover:underline"
              >
                + Adicionar atributo
              </button>
            </div>
            {attrRows.length === 0 ? (
              <p className="text-[11px] text-zinc-400">Ex.: Área (ABL), Piso, Formato, Operação atual, Dimensões, Voltagem...</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {attrRows.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      className="input w-40 text-xs"
                      placeholder="Campo"
                      value={row.key}
                      onChange={(e) => setAttrRows((prev) => prev.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x)))}
                    />
                    <input
                      className="input flex-1 text-xs"
                      placeholder="Valor"
                      value={row.value}
                      onChange={(e) => setAttrRows((prev) => prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)))}
                    />
                    <button
                      type="button"
                      onClick={() => setAttrRows((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-zinc-400 hover:text-red-600"
                      aria-label="Remover atributo"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <Field label="Observações / Descrição livre">
            <textarea rows={2} className="input" value={form.description ?? ""} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
