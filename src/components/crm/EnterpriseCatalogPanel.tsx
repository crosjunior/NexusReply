"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Plus,
  Search,
  Upload,
  Store,
  Layers,
  Grid3X3,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  X,
  Edit3,
} from "lucide-react";
import { saveProduct, reconcileProductsAblAction } from "@/app/app/crm/actions";
import {
  computeAblReconciliation,
  computeSegmentFloorMix,
  type AblReconciliationRow,
  type ProductType,
} from "@/lib/crm/products";
import type { ProductRow } from "@/components/crm/ProductsManager";
import { MetricTooltip } from "@/components/ui/MetricTooltip";

interface EnterpriseCatalogProps {
  items: ProductRow[];
  canCreate: boolean;
  canEdit: boolean;
}

export function EnterpriseCatalogPanel({ items, canCreate, canEdit }: EnterpriseCatalogProps) {
  const router = useRouter();
  const [selectedEnterpriseId, setSelectedEnterpriseId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"units" | "mix" | "overview">("units");
  const [unitSearch, setUnitSearch] = useState("");
  const [floorFilter, setFloorFilter] = useState("all");
  const [segmentFilter, setSegmentFilter] = useState("all");

  // Modal Empreendimento ou Loja
  const [modalOpen, setModalOpen] = useState<"enterprise" | "unit" | null>(null);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [formName, setFormName] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formArea, setFormArea] = useState("");
  const [formFloor, setFormFloor] = useState("");
  const [formSegment, setFormSegment] = useState("");
  const [formTotalUnits, setFormTotalUnits] = useState("");
  const [formHeight, setFormHeight] = useState("");
  const [formShape, setFormShape] = useState("");
  const [formPosition, setFormPosition] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formImage, setFormImage] = useState("");
  const [formMsg, setFormMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  // Conciliação ABL
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [reconcileMsg, setReconcileMsg] = useState<string | null>(null);

  const enterprises = useMemo(
    () => items.filter((i) => i.product_type === "enterprise"),
    [items],
  );

  const unitsByEnterprise = useMemo(() => {
    const map = new Map<string, ProductRow[]>();
    for (const item of items) {
      if (item.product_type === "unit" && item.parent_product_id) {
        const list = map.get(item.parent_product_id) ?? [];
        list.push(item);
        map.set(item.parent_product_id, list);
      }
    }
    return map;
  }, [items]);

  const selectedEnterprise = enterprises.find((e) => e.id === selectedEnterpriseId) ?? null;
  const enterpriseUnits = useMemo(
    () => (selectedEnterprise ? unitsByEnterprise.get(selectedEnterprise.id) ?? [] : []),
    [selectedEnterprise, unitsByEnterprise],
  );

  const floors = useMemo(
    () => Array.from(new Set(enterpriseUnits.map((u) => u.floor_label?.trim() || "Geral"))).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [enterpriseUnits],
  );
  const segments = useMemo(
    () => Array.from(new Set(enterpriseUnits.map((u) => u.segment?.trim() || "Não classificado"))).sort((a, b) => a.localeCompare(b, "pt-BR")),
    [enterpriseUnits],
  );

  const filteredUnits = useMemo(() => {
    const q = unitSearch.trim().toLowerCase();
    return enterpriseUnits.filter((u) => {
      const f = u.floor_label?.trim() || "Geral";
      const s = u.segment?.trim() || "Não classificado";
      if (floorFilter !== "all" && f !== floorFilter) return false;
      if (segmentFilter !== "all" && s !== segmentFilter) return false;
      if (!q) return true;
      const hay = [u.name, u.unit_code, u.sku, u.floor_label, u.segment, u.description]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [enterpriseUnits, unitSearch, floorFilter, segmentFilter]);

  const mix = useMemo(() => computeSegmentFloorMix(enterpriseUnits), [enterpriseUnits]);

  const parsedAblRows = useMemo<AblReconciliationRow[]>(() => {
    if (!csvText.trim()) return [];
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const rows: AblReconciliationRow[] = [];
    for (const line of lines) {
      const parts = line.split(/[;\t,]/).map((p) => p.trim());
      if (parts.length < 2) continue;
      const code = parts[0];
      const num = Number(parts[1].replace(/\./g, "").replace(",", "."));
      if (!code || !Number.isFinite(num) || num <= 0) continue;
      if (/^(suc|codigo|código|loja)$/i.test(code)) continue;
      rows.push({
        unit_code: code,
        official_area_m2: num,
        floor_label: parts[2] || undefined,
        segment: parts[3] || undefined,
      });
    }
    return rows;
  }, [csvText]);

  const ablDiffs = useMemo(
    () => (selectedEnterprise ? computeAblReconciliation(enterpriseUnits, parsedAblRows) : []),
    [selectedEnterprise, enterpriseUnits, parsedAblRows],
  );

  function openModal(type: "enterprise" | "unit", item?: ProductRow) {
    setFormMsg(null);
    setEditing(item ?? null);
    setModalOpen(type);
    setFormName(item?.name ?? "");
    setFormCode(item?.unit_code ?? item?.sku ?? "");
    setFormArea(item?.area_m2 != null ? String(item.area_m2) : "");
    setFormFloor(item?.floor_label ?? "");
    setFormSegment(item?.segment ?? "");
    setFormTotalUnits(item?.total_units_count != null ? String(item.total_units_count) : "");
    setFormHeight(item?.attributes?.height_m ?? "");
    setFormShape(item?.attributes?.layout_shape ?? "");
    setFormPosition(item?.attributes?.position_label ?? "");
    setFormDesc(item?.summary ?? item?.description ?? "");
    setFormImage(item?.image_url ?? "");
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!modalOpen || !formName.trim()) {
      setFormMsg({ ok: false, text: "Informe o nome/título." });
      return;
    }
    startTransition(async () => {
      const attrs: Record<string, string> = { ...(editing?.attributes ?? {}) };
      if (formHeight.trim()) attrs.height_m = formHeight.trim();
      if (formShape.trim()) attrs.layout_shape = formShape.trim();
      if (formPosition.trim()) attrs.position_label = formPosition.trim();

      const res = await saveProduct({
        id: editing?.id,
        product_type: modalOpen as ProductType,
        parent_product_id: modalOpen === "unit" ? selectedEnterprise?.id ?? null : null,
        name: formName.trim(),
        sku: formCode.trim() || undefined,
        unit_code: modalOpen === "unit" ? formCode.trim() || null : null,
        area_m2: formArea ? Number(formArea.replace(",", ".")) : null,
        floor_label: modalOpen === "unit" ? formFloor.trim() || null : null,
        segment: modalOpen === "unit" ? formSegment.trim() || null : null,
        total_units_count: modalOpen === "enterprise" && formTotalUnits ? Number(formTotalUnits) : null,
        kind: "product",
        price: editing?.price ?? 0,
        description: formDesc.trim(),
        image_url: formImage.trim() || undefined,
        attributes: attrs,
        status: editing?.status ?? "active",
      });
      if (!res.ok) {
        setFormMsg({ ok: false, text: res.error });
        return;
      }
      setModalOpen(null);
      router.refresh();
    });
  }

  function handleApplyAbl() {
    if (!selectedEnterprise) return;
    const toUpdate = ablDiffs
      .filter((d) => d.status === "divergent" && d.product_id)
      .map((d) => ({
        product_id: d.product_id!,
        unit_code: d.unit_code,
        official_area_m2: d.official_area_m2,
      }));
    if (toUpdate.length === 0) {
      setReconcileMsg("Nenhuma divergência com unidade vinculada para atualizar.");
      return;
    }
    startTransition(async () => {
      const res = await reconcileProductsAblAction(selectedEnterprise.id, toUpdate);
      if (!res.ok) {
        setReconcileMsg(res.error);
        return;
      }
      setReconcileMsg(`Conciliação aplicada em ${res.data?.updatedCount ?? 0} unidade(s) com auditoria.`);
      router.refresh();
    });
  }

  // Nível 1 — Cards de Empreendimentos
  if (!selectedEnterprise) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-navy-900 dark:text-white">
              <Building2 className="h-4 w-4 text-brand-600" />
              Empreendimentos e Subprodutos (Lojas / Salas)
              <MetricTooltip
                label="Cadastro unificado auto-referenciado"
                description="Cada empreendimento (ex.: shopping ou prédio comercial) agrupa suas lojas/salas na mesma estrutura de banco, eliminando duplicidades e acelerando a busca."
              />
            </h2>
            <p className="text-xs text-gray-500">
              A disponibilidade comercial das lojas é confirmada pelo executivo no sistema externo.
            </p>
          </div>
          {canCreate && (
            <button
              type="button"
              onClick={() => openModal("enterprise")}
              className="btn-primary inline-flex items-center gap-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Novo Empreendimento
            </button>
          )}
        </div>

        {enterprises.length === 0 ? (
          <div className="card p-8 text-center text-xs text-gray-500">
            Nenhum empreendimento cadastrado ainda. Clique em <strong>Novo Empreendimento</strong> para criar o primeiro (ex.: Shopping Center ou Prédio Comercial) e adicionar suas lojas/subprodutos.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {enterprises.map((ent) => {
              const subUnits = unitsByEnterprise.get(ent.id) ?? [];
              const sumAbl = subUnits.reduce((acc, u) => acc + (Number(u.area_m2) || 0), 0);
              const displayAbl = sumAbl > 0 ? sumAbl : Number(ent.area_m2) || 0;
              return (
                <div
                  key={ent.id}
                  className="card group flex flex-col overflow-hidden transition hover:border-brand-300 hover:shadow-md"
                >
                  {ent.image_url ? (
                    <img src={ent.image_url} alt={ent.name} className="h-36 w-full object-cover" />
                  ) : (
                    <div className="flex h-36 items-center justify-center bg-gradient-to-br from-navy-900 to-brand-700 text-white/80">
                      <Building2 className="h-10 w-10" />
                    </div>
                  )}
                  <div className="flex flex-1 flex-col gap-3 p-4">
                    <div>
                      <h3 className="text-sm font-bold text-navy-900 dark:text-white">{ent.name}</h3>
                      {ent.summary && (
                        <p className="mt-1 line-clamp-2 text-xs text-gray-500">{ent.summary}</p>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-gray-50 p-2.5 text-xs dark:bg-charcoal-950">
                      <div>
                        <div className="text-[10px] uppercase text-gray-500">Lojas / Unidades</div>
                        <div className="font-bold text-navy-900 dark:text-white">
                          {subUnits.length}
                          {ent.total_units_count ? ` / ${ent.total_units_count}` : ""}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-gray-500">ABL Total</div>
                        <div className="font-bold text-navy-900 dark:text-white">
                          {displayAbl.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} m²
                        </div>
                      </div>
                    </div>
                    <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEnterpriseId(ent.id);
                          setDetailTab("units");
                        }}
                        className="btn-primary flex-1 text-xs"
                      >
                        Abrir lojas e detalhes
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openModal("enterprise", ent)}
                          className="btn-secondary p-2 text-xs"
                          title="Editar empreendimento"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {modalOpen && (
          <ProductHierarchyModal
            mode={modalOpen}
            editing={editing}
            pending={pending}
            formMsg={formMsg}
            fields={{ formName, formCode, formArea, formFloor, formSegment, formTotalUnits, formHeight, formShape, formPosition, formDesc, formImage }}
            setters={{ setFormName, setFormCode, setFormArea, setFormFloor, setFormSegment, setFormTotalUnits, setFormHeight, setFormShape, setFormPosition, setFormDesc, setFormImage }}
            onClose={() => setModalOpen(null)}
            onSubmit={handleSave}
          />
        )}
      </div>
    );
  }

  // Nível 2 — Detalhe do Empreendimento
  const totalAblUnits = enterpriseUnits.reduce((s, u) => s + (Number(u.area_m2) || 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSelectedEnterpriseId(null)}
            className="btn-secondary inline-flex items-center gap-1 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Voltar
          </button>
          <div>
            <h2 className="text-base font-bold text-navy-900 dark:text-white">{selectedEnterprise.name}</h2>
            <p className="text-xs text-gray-500">
              {enterpriseUnits.length} unidade(s) cadastrada(s) · ABL somado:{" "}
              <strong>{totalAblUnits.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} m²</strong>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setReconcileMsg(null);
                setReconcileOpen(true);
              }}
              className="btn-secondary inline-flex items-center gap-1.5 text-xs"
            >
              <Upload className="h-3.5 w-3.5" /> Conciliar ABL
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={() => openModal("unit")}
              className="btn-primary inline-flex items-center gap-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Nova Loja / Unidade
            </button>
          )}
        </div>
      </div>

      {/* Tabs do Empreendimento */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-gray-200 bg-gray-100 p-1 w-fit dark:border-gray-700 dark:bg-charcoal-950">
        {[
          { key: "units", label: `Lojas / Subprodutos (${enterpriseUnits.length})`, icon: Store },
          { key: "mix", label: "Mix por Segmento × Piso", icon: Grid3X3 },
          { key: "overview", label: "Visão Geral", icon: Layers },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setDetailTab(t.key as "units" | "mix" | "overview")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              detailTab === t.key
                ? "bg-white text-navy-900 shadow-xs dark:bg-charcoal-800 dark:text-white"
                : "text-gray-600 hover:text-gray-900 dark:text-gray-400"
            }`}
          >
            <t.icon className="h-3.5 w-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {detailTab === "units" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={unitSearch}
                onChange={(e) => setUnitSearch(e.target.value)}
                placeholder="Buscar por SUC, nome, piso ou segmento..."
                className="input w-full pl-9 text-xs"
              />
            </div>
            <select
              value={floorFilter}
              onChange={(e) => setFloorFilter(e.target.value)}
              className="input text-xs"
            >
              <option value="all">Todos os pisos</option>
              {floors.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
            <select
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value)}
              className="input text-xs"
            >
              <option value="all">Todos os segmentos</option>
              {segments.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="card overflow-x-auto">
            {filteredUnits.length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-500">
                Nenhuma loja/unidade encontrada para os filtros aplicados.
              </div>
            ) : (
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-gray-200 bg-gray-50 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                  <tr>
                    <th className="px-4 py-3">SUC / Código</th>
                    <th className="px-4 py-3">Loja / Unidade</th>
                    <th className="px-4 py-3">Piso</th>
                    <th className="px-4 py-3">Segmento</th>
                    <th className="px-4 py-3 text-right">ABL (m²)</th>
                    <th className="px-4 py-3">Detalhes</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredUnits.map((u) => (
                    <tr key={u.id} className="hover:bg-gray-50/70">
                      <td className="px-4 py-3 font-mono font-semibold text-navy-900">
                        {u.unit_code || u.sku || "—"}
                      </td>
                      <td className="px-4 py-3 font-medium text-gray-900">{u.name}</td>
                      <td className="px-4 py-3 text-gray-600">{u.floor_label || "—"}</td>
                      <td className="px-4 py-3 text-gray-600">{u.segment || "—"}</td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold">
                        {u.area_m2 != null ? `${Number(u.area_m2).toLocaleString("pt-BR")} m²` : "—"}
                      </td>
                      <td className="px-4 py-3 text-[11px] text-gray-500">
                        {[
                          u.attributes?.height_m ? `Alt: ${u.attributes.height_m}` : "",
                          u.attributes?.layout_shape ? u.attributes.layout_shape : "",
                          u.attributes?.position_label ? u.attributes.position_label : "",
                        ]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openModal("unit", u)}
                            className="btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[11px]"
                          >
                            <Edit3 className="h-3 w-3" /> Editar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {detailTab === "mix" && (
        <div className="card overflow-x-auto p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-navy-900">
              Ranking por Segmento e Distribuição entre Pisos
              <MetricTooltip
                label="Mix por Segmento × Piso"
                description="Mostra a quantidade de lojas e a soma de ABL (m²) em cada segmento e piso, sem controle de disponibilidade comercial."
              />
            </h3>
            <span className="text-xs text-gray-500">
              Total: <strong>{mix.grandTotalCount}</strong> lojas ·{" "}
              <strong>{mix.grandTotalAreaM2.toLocaleString("pt-BR")} m²</strong>
            </span>
          </div>
          {mix.segments.length === 0 ? (
            <p className="py-6 text-center text-xs text-gray-500">Cadastre unidades com segmento e piso para visualizar o mix.</p>
          ) : (
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-gray-200 bg-gray-50 text-[11px] uppercase text-gray-500">
                <tr>
                  <th className="px-3 py-2.5">Segmento</th>
                  <th className="px-3 py-2.5 text-right">Qtd.</th>
                  <th className="px-3 py-2.5 text-right">ABL (m²)</th>
                  {mix.floors.map((f) => (
                    <th key={f} className="px-3 py-2.5 text-center">{f}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {mix.segments.map((s) => (
                  <tr key={s.segment}>
                    <td className="px-3 py-2.5 font-semibold text-gray-900">{s.segment}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums font-bold">{s.totalCount}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{s.totalAreaM2.toLocaleString("pt-BR")}</td>
                    {mix.floors.map((f) => {
                      const cell = s.byFloor[f];
                      const intensity = cell ? Math.min(1, cell.count / 5) : 0;
                      return (
                        <td
                          key={f}
                          className="px-3 py-2.5 text-center tabular-nums"
                          style={cell ? { backgroundColor: `rgba(59, 130, 246, ${0.12 + intensity * 0.28})` } : undefined}
                        >
                          {cell ? (
                            <span className="font-semibold text-navy-900">
                              {cell.count} <span className="text-[10px] font-normal text-gray-600">({cell.areaM2}m²)</span>
                            </span>
                          ) : (
                            <span className="text-gray-300">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {detailTab === "overview" && (
        <div className="card space-y-3 p-5 text-xs">
          <h3 className="text-sm font-bold text-navy-900">Ficha do Empreendimento</h3>
          <p className="text-gray-600">{selectedEnterprise.summary || selectedEnterprise.description || "Sem descrição cadastrada."}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-gray-50 p-3">
              <div className="text-[10px] uppercase text-gray-500">Unidades cadastradas</div>
              <div className="mt-1 text-base font-bold">{enterpriseUnits.length}</div>
            </div>
            <div className="rounded-xl bg-gray-50 p-3">
              <div className="text-[10px] uppercase text-gray-500">Total previsto</div>
              <div className="mt-1 text-base font-bold">{selectedEnterprise.total_units_count ?? "—"}</div>
            </div>
            <div className="rounded-xl bg-gray-50 p-3">
              <div className="text-[10px] uppercase text-gray-500">ABL somado</div>
              <div className="mt-1 text-base font-bold">{totalAblUnits.toLocaleString("pt-BR")} m²</div>
            </div>
            <div className="rounded-xl bg-gray-50 p-3">
              <div className="text-[10px] uppercase text-gray-500">Pisos</div>
              <div className="mt-1 text-base font-bold">{floors.length}</div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Empreendimento / Loja */}
      {modalOpen && (
        <ProductHierarchyModal
          mode={modalOpen}
          editing={editing}
          pending={pending}
          formMsg={formMsg}
          fields={{ formName, formCode, formArea, formFloor, formSegment, formTotalUnits, formHeight, formShape, formPosition, formDesc, formImage }}
          setters={{ setFormName, setFormCode, setFormArea, setFormFloor, setFormSegment, setFormTotalUnits, setFormHeight, setFormShape, setFormPosition, setFormDesc, setFormImage }}
          onClose={() => setModalOpen(null)}
          onSubmit={handleSave}
        />
      )}

      {/* Modal Conciliação de ABL */}
      {reconcileOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b bg-navy-900 px-5 py-4 text-white">
              <h3 className="text-sm font-bold">Conciliação de ABL (m²) — Tabela Oficial</h3>
              <button type="button" onClick={() => setReconcileOpen(false)} className="text-white/70 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5 text-xs">
              <p className="text-gray-600">
                Cole linhas no formato <code>SUC; ABL_m2</code> (separado por ponto-e-vírgula, vírgula ou tabulação) para comparar com as unidades cadastradas neste empreendimento.
              </p>
              <textarea
                rows={4}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={"SUC-101; 85,50\nSUC-102; 120,00"}
                className="input w-full font-mono text-xs"
              />
              {ablDiffs.length > 0 && (
                <div className="max-h-56 overflow-y-auto rounded-xl border border-gray-200">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-gray-50 uppercase text-gray-500">
                      <tr>
                        <th className="px-3 py-2">SUC</th>
                        <th className="px-3 py-2 text-right">Atual</th>
                        <th className="px-3 py-2 text-right">Oficial</th>
                        <th className="px-3 py-2 text-right">Diferença</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {ablDiffs.map((d, idx) => (
                        <tr key={`${d.unit_code}-${idx}`}>
                          <td className="px-3 py-2 font-mono font-semibold">{d.unit_code}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{d.current_area_m2 ?? "—"}</td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold">{d.official_area_m2}</td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {d.diff_m2 != null ? `${d.diff_m2 > 0 ? "+" : ""}${d.diff_m2} m²` : "—"}
                          </td>
                          <td className="px-3 py-2">
                            {d.status === "match" && (
                              <span className="inline-flex items-center gap-1 text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" /> OK
                              </span>
                            )}
                            {d.status === "divergent" && (
                              <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                                <AlertTriangle className="h-3 w-3" /> Divergente
                              </span>
                            )}
                            {d.status === "new_unit" && (
                              <span className="text-sky-700">Não cadastrada</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {reconcileMsg && (
                <div className="rounded-lg bg-brand-50 px-3 py-2 font-medium text-brand-800">{reconcileMsg}</div>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setReconcileOpen(false)} className="btn-secondary text-xs">
                  Fechar
                </button>
                <button
                  type="button"
                  disabled={pending || ablDiffs.filter((d) => d.status === "divergent" && d.product_id).length === 0}
                  onClick={handleApplyAbl}
                  className="btn-primary inline-flex items-center gap-1.5 text-xs disabled:opacity-60"
                >
                  {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Aplicar divergências aprovadas
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ProductHierarchyModal({
  mode,
  editing,
  pending,
  formMsg,
  fields,
  setters,
  onClose,
  onSubmit,
}: {
  mode: "enterprise" | "unit";
  editing: ProductRow | null;
  pending: boolean;
  formMsg: { ok: boolean; text: string } | null;
  fields: Record<string, string>;
  setters: Record<string, (v: string) => void>;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b bg-navy-900 px-5 py-4 text-white">
          <h3 className="text-sm font-bold">
            {editing ? "Editar" : "Novo"} {mode === "enterprise" ? "Empreendimento" : "Subproduto (Loja / Sala)"}
          </h3>
          <button type="button" onClick={onClose} className="text-white/70 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        <form onSubmit={onSubmit} className="space-y-3 p-5 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold text-gray-700">Título / Nome *</span>
              <input
                required
                value={fields.formName}
                onChange={(e) => setters.setFormName(e.target.value)}
                placeholder={mode === "enterprise" ? "Ex.: Shopping Center Norte" : "Ex.: Loja 104 - Corredor Principal"}
                className="input w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-gray-700">{mode === "enterprise" ? "Código / Sigla" : "Código SUC"}</span>
              <input
                value={fields.formCode}
                onChange={(e) => setters.setFormCode(e.target.value)}
                className="input w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-gray-700">ABL / Metragem (m²)</span>
              <input
                type="number"
                step="0.01"
                value={fields.formArea}
                onChange={(e) => setters.setFormArea(e.target.value)}
                className="input w-full"
              />
            </label>
            {mode === "enterprise" ? (
              <label className="space-y-1">
                <span className="font-semibold text-gray-700">Quantidade total de lojas</span>
                <input
                  type="number"
                  value={fields.formTotalUnits}
                  onChange={(e) => setters.setFormTotalUnits(e.target.value)}
                  className="input w-full"
                />
              </label>
            ) : (
              <>
                <label className="space-y-1">
                  <span className="font-semibold text-gray-700">Piso</span>
                  <input
                    value={fields.formFloor}
                    onChange={(e) => setters.setFormFloor(e.target.value)}
                    placeholder="Ex.: Piso L1"
                    className="input w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-gray-700">Segmento</span>
                  <input
                    value={fields.formSegment}
                    onChange={(e) => setters.setFormSegment(e.target.value)}
                    placeholder="Ex.: Alimentação, Moda"
                    className="input w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-gray-700">Altura / Pé-direito</span>
                  <input
                    value={fields.formHeight}
                    onChange={(e) => setters.setFormHeight(e.target.value)}
                    placeholder="Ex.: 4,2 m"
                    className="input w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-gray-700">Formato</span>
                  <input
                    value={fields.formShape}
                    onChange={(e) => setters.setFormShape(e.target.value)}
                    placeholder="Ex.: Retangular, Esquina"
                    className="input w-full"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="font-semibold text-gray-700">Posição</span>
                  <input
                    value={fields.formPosition}
                    onChange={(e) => setters.setFormPosition(e.target.value)}
                    placeholder="Ex.: Próximo à praça de alimentação"
                    className="input w-full"
                  />
                </label>
              </>
            )}
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold text-gray-700">URL da imagem de capa</span>
              <input
                value={fields.formImage}
                onChange={(e) => setters.setFormImage(e.target.value)}
                placeholder="https://..."
                className="input w-full"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-semibold text-gray-700">Descrição</span>
              <textarea
                rows={2}
                value={fields.formDesc}
                onChange={(e) => setters.setFormDesc(e.target.value)}
                className="input w-full"
              />
            </label>
          </div>
          {formMsg && (
            <div className="rounded-lg border border-error-200 bg-error-50 px-3 py-2 text-error-700">{formMsg.text}</div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary text-xs">Cancelar</button>
            <button type="submit" disabled={pending} className="btn-primary inline-flex items-center gap-1.5 text-xs">
              {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Salvar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
