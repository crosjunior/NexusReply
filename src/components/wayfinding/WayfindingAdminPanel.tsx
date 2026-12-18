"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Accessibility,
  BarChart3,
  Download,
  ExternalLink,
  FileText,
  Flame,
  Layers,
  MapPin,
  Pencil,
  Plus,
  QrCode,
  SearchX,
  Sparkles,
  Store,
  Trash2,
  TrendingUp,
  Upload,
} from "lucide-react";
import { Badge, Btn, Card, Empty, inputCls, Label, Modal, PageHeader, Spinner, Toggle } from "@/components/cms-v2/ui";
import { useConfirm } from "@/context/ConfirmContext";
import { toast, useMeta } from "@/lib/cms-v2/store";
import { downloadQrPdfPoster, downloadQrPng } from "@/lib/wayfinding/qr-export";
import type {
  EnterpriseBrandTheme,
  WayfindingEdge,
  WayfindingFloor,
  WayfindingNode,
  WayfindingStore,
} from "@/lib/wayfinding/types";
import { FloorPlanUploaderModal } from "./FloorPlanUploaderModal";
import { QrCodePreview } from "./QrCodeCanvas";
import { WayfindingCanvasEditor } from "./WayfindingCanvasEditor";

type TabKey = "floors" | "editor" | "stores_qr" | "analytics";

interface AnalyticsData {
  totalEvents: number;
  totalSearches: number;
  totalRoutes: number;
  demandaReprimida: Array<{ term: string; count: number }>;
  topStores: Array<{ storeId: string; name: string; category: string; count: number; routes: number }>;
  topCategories: Array<{ category: string; count: number }>;
  originsHeatmap: Array<{ nodeId: string; label: string; nodeType: string; totem: number; mobile: number; total: number }>;
  deviceBreakdown: { totem: number; mobile: number };
  accessibility: { accessibleRoutes: number; totalRoutes: number; percentage: number };
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `Erro HTTP ${res.status}`);
  return data;
}

async function parseSvgDimensions(file: File): Promise<{ width: number; height: number }> {
  try {
    const text = await file.text();
    const vbMatch = text.match(/viewBox\s*=\s*["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
    if (vbMatch) {
      return {
        width: Math.max(100, Math.round(Number(vbMatch[1]))),
        height: Math.max(100, Math.round(Number(vbMatch[2]))),
      };
    }
    const wMatch = text.match(/\bwidth\s*=\s*["']([\d.]+)/i);
    const hMatch = text.match(/\bheight\s*=\s*["']([\d.]+)/i);
    if (wMatch && hMatch) {
      return {
        width: Math.max(100, Math.round(Number(wMatch[1]))),
        height: Math.max(100, Math.round(Number(hMatch[2]))),
      };
    }
  } catch {
    // fallback padrão
  }
  return { width: 1000, height: 650 };
}

export function WayfindingAdminPanel() {
  const { sites, current, loaded } = useMeta();
  const askConfirm = useConfirm();
  const activeSiteSlug = current || sites[0]?.slug || "";

  const [tab, setTab] = useState<TabKey>("floors");
  const [loading, setLoading] = useState(true);
  const [migrationReady, setMigrationReady] = useState(true);
  const [canWrite, setCanWrite] = useState(false);
  const [brand, setBrand] = useState<EnterpriseBrandTheme | null>(null);

  const [floors, setFloors] = useState<WayfindingFloor[]>([]);
  const [nodes, setNodes] = useState<WayfindingNode[]>([]);
  const [edges, setEdges] = useState<WayfindingEdge[]>([]);
  const [stores, setStores] = useState<WayfindingStore[]>([]);

  // Analytics
  const [days, setDays] = useState<"7" | "30" | "90" | "all">("30");
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  // Modais
  const [floorModal, setFloorModal] = useState<Partial<WayfindingFloor> | null>(null);
  const [storeModal, setStoreModal] = useState<Partial<WayfindingStore> | null>(null);
  const [uploaderOpen, setUploaderOpen] = useState(false);
  const [uploaderReplaceId, setUploaderReplaceId] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const originBase =
    typeof window !== "undefined" ? window.location.origin : "https://app.nexusia.work";

  const loadBundle = useCallback(async () => {
    if (!activeSiteSlug) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await apiJson<{
        migrationReady: boolean;
        canWrite: boolean;
        brand: EnterpriseBrandTheme;
        floors: WayfindingFloor[];
        nodes: WayfindingNode[];
        edges: WayfindingEdge[];
        stores: WayfindingStore[];
      }>(`/api/cms/wayfinding?site=${encodeURIComponent(activeSiteSlug)}`);
      setMigrationReady(data.migrationReady);
      setCanWrite(data.canWrite);
      setBrand(data.brand);
      setFloors(data.floors ?? []);
      setNodes(data.nodes ?? []);
      setEdges(data.edges ?? []);
      setStores(data.stores ?? []);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao carregar mapa", "error");
    } finally {
      setLoading(false);
    }
  }, [activeSiteSlug]);

  const loadAnalytics = useCallback(async () => {
    if (!activeSiteSlug || !migrationReady) return;
    setLoadingAnalytics(true);
    try {
      const data = await apiJson<AnalyticsData>(
        `/api/cms/wayfinding/analytics?site=${encodeURIComponent(activeSiteSlug)}&days=${days}`,
      );
      setAnalytics(data);
    } catch {
      setAnalytics(null);
    } finally {
      setLoadingAnalytics(false);
    }
  }, [activeSiteSlug, days, migrationReady]);

  useEffect(() => {
    loadBundle();
  }, [loadBundle]);

  useEffect(() => {
    if (tab === "analytics") loadAnalytics();
  }, [tab, loadAnalytics]);

  const floorById = useMemo(() => new Map(floors.map((f) => [f.id, f])), [floors]);
  const qrOriginNodes = useMemo(
    () =>
      nodes.filter(
        (n) => n.node_type === "totem" || n.node_type === "qr_point" || n.node_type === "entrance",
      ),
    [nodes],
  );
  const storeNodes = useMemo(() => nodes.filter((n) => n.node_type === "store"), [nodes]);

  const uploadMedia = async (file: File, folder: "plantas" | "lojas"): Promise<string> => {
    setUploadingFile(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folder", folder);
      const res = await apiJson<{ url: string }>("/api/cms/media", { method: "POST", body: fd });
      return res.url;
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSeedDemo = async (action: "seed_demo" | "seed_praiamar_3d" = "seed_demo") => {
    if (!activeSiteSlug) return;
    setSeeding(true);
    try {
      await apiJson("/api/cms/wayfinding", {
        method: "POST",
        body: JSON.stringify({ site: activeSiteSlug, action }),
      });
      toast(
        action === "seed_praiamar_3d"
          ? "Modelo 3D Praiamar (2º Piso) carregado com sucesso!"
          : "Mapa demonstrativo de 2 pisos criado com sucesso!",
      );
      await loadBundle();
      if (action === "seed_demo") setTab("editor");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao gerar mapa demonstrativo", "error");
    } finally {
      setSeeding(false);
    }
  };

  const saveFloor = async () => {
    if (!floorModal || !activeSiteSlug) return;
    try {
      const method = floorModal.id ? "PATCH" : "POST";
      await apiJson("/api/cms/wayfinding/floors", {
        method,
        body: JSON.stringify({ site: activeSiteSlug, ...floorModal }),
      });
      toast(floorModal.id ? "Piso atualizado." : "Piso criado com sucesso!");
      setFloorModal(null);
      await loadBundle();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao salvar piso", "error");
    }
  };

  const deleteFloor = async (id: string) => {
    const ok = await askConfirm({
      title: "Remover piso",
      description: "Remover este piso e todos os pontos/rotas vinculados a ele?",
      confirmLabel: "Remover",
      danger: true,
    });
    if (!ok) return;
    try {
      await apiJson(
        `/api/cms/wayfinding/floors?site=${encodeURIComponent(activeSiteSlug)}&id=${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      toast("Piso removido.");
      await loadBundle();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao remover piso", "error");
    }
  };

  const saveStore = async () => {
    if (!storeModal || !activeSiteSlug) return;
    try {
      const method = storeModal.id ? "PATCH" : "POST";
      await apiJson("/api/cms/wayfinding/stores", {
        method,
        body: JSON.stringify({ site: activeSiteSlug, ...storeModal }),
      });
      toast(storeModal.id ? "Loja atualizada." : "Loja cadastrada!");
      setStoreModal(null);
      await loadBundle();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao salvar loja", "error");
    }
  };

  const deleteStore = async (id: string) => {
    const ok = await askConfirm({
      title: "Remover loja",
      description: "Remover esta loja do diretório?",
      confirmLabel: "Remover",
      danger: true,
    });
    if (!ok) return;
    try {
      await apiJson(
        `/api/cms/wayfinding/stores?site=${encodeURIComponent(activeSiteSlug)}&id=${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      toast("Loja removida.");
      await loadBundle();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao remover loja", "error");
    }
  };

  if (!loaded || loading) return <Spinner />;

  if (!activeSiteSlug) {
    return (
      <Empty icon="🗺️">
        Selecione ou crie um empreendimento no topo do CMS para configurar o Diretório e o Mapa Wayfinding.
      </Empty>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Mapa & Wayfinding · ${brand?.name || activeSiteSlug}`}
        desc="Gerencie plantas em SVG ou PDF (piso por piso ou PDF completo), grafo de corredores 3D, lojas do diretório, QR Codes e inteligência comercial."
        actions={
          <div className="flex flex-wrap gap-2">
            <a
              href={`/lp/${encodeURIComponent(activeSiteSlug)}/mapa`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <ExternalLink className="h-4 w-4" />
              Abrir Mapa 3D Público
            </a>
            <a
              href={`/lp/${encodeURIComponent(activeSiteSlug)}/mapa?modo=totem`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 text-sm font-medium text-white shadow-xs hover:bg-brand-600"
            >
              🖥️ Preview Modo Totem
            </a>
          </div>
        }
      />

      {!migrationReady && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>Migration pendente no Supabase:</strong> aplique{" "}
          <code className="rounded bg-amber-100 px-1.5 py-0.5 text-xs">
            supabase/migrations/0061_wayfinding_and_totems.sql
          </code>{" "}
          no seu banco PostgreSQL para habilitar a persistência das tabelas <code>crmv2_map_*</code>,{" "}
          <code>crmv2_stores</code> e <code>crmv2_totems</code>.
        </div>
      )}

      {/* Navegação das 4 Abas */}
      <div className="flex flex-wrap gap-2 border-b border-gray-200 pb-3 dark:border-gray-800">
        {(
          [
            ["floors", "1. Pisos & Plantas", Layers, floors.length],
            ["editor", "2. Editor Visual de Mapa", MapPin, nodes.length],
            ["stores_qr", "3. Lojas & QR Codes", Store, stores.length],
            ["analytics", "4. Inteligência Comercial", BarChart3, null],
          ] as const
        ).map(([k, label, Icon, count]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition ${
              tab === k
                ? "bg-brand-500 text-white shadow-xs"
                : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300"
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
            {count !== null && (
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${
                  tab === k ? "bg-white/20 text-white" : "bg-gray-100 text-gray-600"
                }`}
              >
                {count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ABA 1: PISOS & PLANTAS */}
      {tab === "floors" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-500">
              Faça upload ou substitua plantas baixas em <strong>.SVG</strong> ou <strong>.PDF</strong> (piso por piso ou um PDF único com todos os pisos).
            </p>
            <div className="flex flex-wrap gap-2">
              {canWrite && (
                <Btn
                  variant="outline"
                  disabled={seeding || !migrationReady}
                  onClick={() => handleSeedDemo("seed_praiamar_3d")}
                >
                  <Sparkles className="h-4 w-4 text-sky-500" />
                  {seeding ? "Carregando..." : "Carregar Modelo 3D Praiamar"}
                </Btn>
              )}
              {canWrite && floors.length === 0 && (
                <Btn variant="outline" disabled={seeding || !migrationReady} onClick={() => handleSeedDemo("seed_demo")}>
                  <Sparkles className="h-4 w-4 text-amber-500" />
                  {seeding ? "Gerando..." : "Carregar Mapa Demo (2 Pisos)"}
                </Btn>
              )}
              {canWrite && (
                <Btn
                  disabled={!migrationReady}
                  onClick={() => {
                    setUploaderReplaceId(null);
                    setUploaderOpen(true);
                  }}
                >
                  <Upload className="h-4 w-4" /> Importar SVG / PDF
                </Btn>
              )}
              {canWrite && (
                <Btn
                  variant="outline"
                  disabled={!migrationReady}
                  onClick={() =>
                    setFloorModal({
                      name: `Piso ${floors.length + 1}`,
                      level_order: floors.length + 1,
                      svg_url: "/wayfinding-samples/piso-1-terreo.svg",
                      width_px: 1000,
                      height_px: 650,
                      meters_per_px: 0.08,
                      is_active: true,
                    })
                  }
                >
                  <Plus className="h-4 w-4" /> Novo Piso Manual
                </Btn>
              )}
            </div>
          </div>

          {floors.length === 0 ? (
            <Empty icon="📐">
              Nenhum piso cadastrado para este empreendimento. Clique em <strong>Novo Piso</strong> ou carregue o{" "}
              <strong>Mapa Demonstrativo (2 Pisos)</strong> para testar imediatamente.
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {floors.map((fl) => (
                <Card
                  key={fl.id}
                  title={fl.name}
                  actions={
                    <div className="flex items-center gap-1.5">
                      <Badge color={fl.is_active ? "success" : "gray"}>
                        {fl.is_active ? "Ativo" : "Inativo"}
                      </Badge>
                      <Badge color="blue">Ordem {fl.level_order}</Badge>
                    </div>
                  }
                >
                  <div className="mb-3 overflow-hidden rounded-xl border border-gray-200 bg-slate-50 p-2">
                    <img
                      src={fl.svg_url}
                      alt={fl.name}
                      className="h-40 w-full object-contain"
                    />
                  </div>
                  <div className="mb-3 flex flex-wrap gap-3 text-xs text-gray-500">
                    <span>
                      Dimensão: <strong>{fl.width_px}×{fl.height_px}px</strong>
                    </span>
                    <span>
                      Escala: <strong>{fl.meters_per_px} m/px</strong>
                    </span>
                    <span>
                      Nós: <strong>{nodes.filter((n) => n.floor_id === fl.id).length}</strong>
                    </span>
                    {fl.source_file_type && (
                      <span>
                        Origem: <strong className="uppercase">{fl.source_file_type}</strong>
                        {fl.source_page_number ? ` (Pág. ${fl.source_page_number})` : ""}
                      </span>
                    )}
                    {fl.plan_data && <Badge color="blue">Planta 3D</Badge>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Btn size="sm" variant="outline" className="flex-1" onClick={() => setTab("editor")}>
                      Abrir no Editor
                    </Btn>
                    {canWrite && (
                      <>
                        <Btn
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setUploaderReplaceId(fl.id);
                            setUploaderOpen(true);
                          }}
                          title="Substituir planta (SVG ou PDF)"
                        >
                          <Upload className="h-3.5 w-3.5" /> Substituir
                        </Btn>
                        <Btn size="sm" variant="outline" onClick={() => setFloorModal(fl)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Btn>
                        <Btn size="sm" variant="danger" onClick={() => deleteFloor(fl.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Btn>
                      </>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ABA 2: EDITOR VISUAL DE MAPA */}
      {tab === "editor" && (
        <WayfindingCanvasEditor
          siteSlug={activeSiteSlug}
          canWrite={canWrite && migrationReady}
          floors={floors}
          nodes={nodes}
          edges={edges}
          stores={stores}
          onCreateNode={async (payload) => {
            const created = await apiJson<WayfindingNode>("/api/cms/wayfinding/nodes", {
              method: "POST",
              body: JSON.stringify({ site: activeSiteSlug, ...payload }),
            });
            setNodes((prev) => [...prev, created]);
            toast(`Ponto "${created.label}" adicionado.`);
          }}
          onUpdateNode={async (id, patch) => {
            const updated = await apiJson<WayfindingNode>("/api/cms/wayfinding/nodes", {
              method: "PATCH",
              body: JSON.stringify({ site: activeSiteSlug, id, ...patch }),
            });
            setNodes((prev) => prev.map((n) => (n.id === id ? updated : n)));
            toast("Ponto atualizado.");
          }}
          onDeleteNode={async (id) => {
            await apiJson(
              `/api/cms/wayfinding/nodes?site=${encodeURIComponent(activeSiteSlug)}&id=${encodeURIComponent(id)}`,
              { method: "DELETE" },
            );
            setNodes((prev) => prev.filter((n) => n.id !== id));
            setEdges((prev) => prev.filter((e) => e.from_node_id !== id && e.to_node_id !== id));
            toast("Ponto removido.");
          }}
          onCreateEdge={async (payload) => {
            const created = await apiJson<WayfindingEdge>("/api/cms/wayfinding/edges", {
              method: "POST",
              body: JSON.stringify({ site: activeSiteSlug, ...payload }),
            });
            setEdges((prev) => [...prev, created]);
            toast("Conexão criada.");
          }}
          onUpdateEdge={async (id, patch) => {
            const updated = await apiJson<WayfindingEdge>("/api/cms/wayfinding/edges", {
              method: "PATCH",
              body: JSON.stringify({ site: activeSiteSlug, id, ...patch }),
            });
            setEdges((prev) => prev.map((e) => (e.id === id ? updated : e)));
            toast("Conexão atualizada.");
          }}
          onDeleteEdge={async (id) => {
            await apiJson(
              `/api/cms/wayfinding/edges?site=${encodeURIComponent(activeSiteSlug)}&id=${encodeURIComponent(id)}`,
              { method: "DELETE" },
            );
            setEdges((prev) => prev.filter((e) => e.id !== id));
            toast("Conexão removida.");
          }}
        />
      )}

      {/* ABA 3: LOJAS & QR CODES */}
      {tab === "stores_qr" && (
        <div className="space-y-6">
          <Card
            title={`Diretório de Lojas (${stores.length})`}
            actions={
              canWrite && (
                <Btn
                  size="sm"
                  disabled={!migrationReady}
                  onClick={() =>
                    setStoreModal({
                      name: "",
                      category: "Moda & Vestuário",
                      floor_id: floors[0]?.id ?? null,
                      node_id: null,
                      search_tags: [],
                      unit_number: "",
                      opening_hours: "Seg a Sáb 10h–22h",
                      whatsapp: "",
                      logo_url: "",
                      storefront_image_url: "",
                      description: "",
                      is_featured: false,
                      is_active: true,
                    })
                  }
                >
                  <Plus className="h-4 w-4" /> Nova Loja
                </Btn>
              )
            }
          >
            {stores.length === 0 ? (
              <Empty icon="🏪">Nenhuma loja cadastrada ainda.</Empty>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {stores.map((st) => {
                  const fl = st.floor_id ? floorById.get(st.floor_id) : null;
                  const linkedNode = st.node_id ? nodes.find((n) => n.id === st.node_id) : null;
                  return (
                    <div
                      key={st.id}
                      className="flex flex-col justify-between rounded-xl border border-gray-200 p-4 transition hover:border-brand-300 dark:border-gray-800"
                    >
                      <div>
                        <div className="mb-2 flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[11px] font-semibold tracking-wide text-gray-400 uppercase">
                              {st.category}
                            </p>
                            <h4 className="font-semibold text-gray-900 dark:text-white/90">{st.name}</h4>
                          </div>
                          <div className="flex gap-1">
                            {st.is_featured && <Badge color="warning">Destaque</Badge>}
                            <Badge color={linkedNode ? "success" : "error"}>
                              {linkedNode ? "Mapeada" : "Sem PIN"}
                            </Badge>
                          </div>
                        </div>
                        <p className="text-xs text-gray-500">
                          {fl?.name || "Sem piso"} {st.unit_number ? `· Loja ${st.unit_number}` : ""}
                        </p>
                        {st.search_tags.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {st.search_tags.slice(0, 6).map((t) => (
                              <span
                                key={t}
                                className="rounded-md bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      {canWrite && (
                        <div className="mt-3 flex gap-2 border-t border-gray-100 pt-3">
                          <Btn size="sm" variant="outline" className="flex-1" onClick={() => setStoreModal(st)}>
                            Editar
                          </Btn>
                          <Btn size="sm" variant="danger" onClick={() => deleteStore(st.id)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Btn>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* QR Codes de Totens, QR Points e Entradas */}
          <Card
            title={
              <span className="flex items-center gap-2">
                <QrCode className="h-5 w-5 text-brand-500" />
                QR Codes de Localização Física ({qrOriginNodes.length})
              </span>
            }
          >
            {qrOriginNodes.length === 0 ? (
              <Empty icon="📱">
                Adicione nós do tipo <strong>Totem</strong>, <strong>Ponto QR</strong> ou <strong>Entrada</strong> no
                Editor Visual de Mapa para gerar QR Codes automaticamente.
              </Empty>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {qrOriginNodes.map((n) => {
                  const slug = n.qr_slug || n.id;
                  const mobileUrl = `${originBase}/mapa/${encodeURIComponent(activeSiteSlug)}?origem=${encodeURIComponent(slug)}&device=mobile`;
                  const totemUrl = `${originBase}/mapa/${encodeURIComponent(activeSiteSlug)}?origem=${encodeURIComponent(slug)}&device=totem`;
                  const flName = floorById.get(n.floor_id)?.name ?? "";

                  return (
                    <div
                      key={n.id}
                      className="flex flex-col items-center rounded-2xl border border-gray-200 bg-gray-50/50 p-4 text-center dark:border-gray-800"
                    >
                      <Badge color={n.node_type === "totem" ? "success" : "blue"}>
                        {n.node_type === "totem" ? "🖥️ Totem" : n.node_type === "entrance" ? "🚪 Entrada" : "📱 Ponto QR"}
                      </Badge>
                      <h4 className="mt-2 font-semibold text-gray-900">{n.label}</h4>
                      <p className="mb-3 text-xs text-gray-500">
                        {flName} · <code className="text-[11px]">{slug}</code>
                      </p>

                      <QrCodePreview url={mobileUrl} size={156} alt={`QR Code ${n.label}`} />

                      <div className="mt-3 flex w-full flex-wrap gap-2">
                        <Btn
                          size="sm"
                          variant="outline"
                          className="flex-1"
                          onClick={() => downloadQrPng(mobileUrl, `qr-${slug}.png`)}
                        >
                          <Download className="h-3.5 w-3.5" /> PNG
                        </Btn>
                        <Btn
                          size="sm"
                          className="flex-1"
                          onClick={() =>
                            downloadQrPdfPoster({
                              url: mobileUrl,
                              enterpriseName: brand?.name || activeSiteSlug,
                              pointLabel: n.label,
                              floorName: flName,
                              qrSlug: slug,
                              primaryColor: brand?.primaryColor,
                              filename: `placa-qr-${slug}.pdf`,
                            })
                          }
                        >
                          <FileText className="h-3.5 w-3.5" /> PDF Impressão
                        </Btn>
                      </div>

                      <div className="mt-2 flex w-full justify-between text-[11px] text-brand-600">
                        <a href={mobileUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                          Abrir Mobile ↗
                        </a>
                        {n.node_type === "totem" && (
                          <a href={totemUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                            Abrir Totem ↗
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ABA 4: INTELIGÊNCIA COMERCIAL */}
      {tab === "analytics" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-500">
              Telemetria em tempo real coletada em <code>crmv2_map_search_logs</code> (Totens + Celular).
            </p>
            <div className="flex items-center gap-2">
              {(
                [
                  ["7", "7 dias"],
                  ["30", "30 dias"],
                  ["90", "90 dias"],
                  ["all", "Todo período"],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDays(val)}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium ${
                    days === val ? "bg-brand-500 text-white" : "border border-gray-200 bg-white text-gray-700"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {loadingAnalytics || !analytics ? (
            <Spinner />
          ) : (
            <>
              {/* KPIs Resumo */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  ["Buscas registradas", analytics.totalSearches, "Consultas com debounce 800ms"],
                  ["Rotas geradas", analytics.totalRoutes, "Trajetos calculados no mapa"],
                  [
                    "Totem vs. Mobile",
                    `${analytics.deviceBreakdown.totem} / ${analytics.deviceBreakdown.mobile}`,
                    "Interações por canal",
                  ],
                  [
                    "Índice de Acessibilidade",
                    `${analytics.accessibility.percentage}%`,
                    `${analytics.accessibility.accessibleRoutes} de ${analytics.accessibility.totalRoutes} rotas`,
                  ],
                ].map(([label, val, sub]) => (
                  <div
                    key={String(label)}
                    className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]"
                  >
                    <p className="text-xs font-medium text-gray-500">{label}</p>
                    <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-white/90">{val}</p>
                    <p className="mt-0.5 text-[11px] text-gray-400">{sub}</p>
                  </div>
                ))}
              </div>

              {/* 4 Blocos Comerciais */}
              <div className="grid gap-6 lg:grid-cols-2">
                {/* 1. Demanda Reprimida */}
                <Card
                  title={
                    <span className="flex items-center gap-2">
                      <SearchX className="h-4 w-4 text-rose-500" />
                      1. Demanda Reprimida (Top 10 buscas sem resultado)
                    </span>
                  }
                >
                  {analytics.demandaReprimida.length === 0 ? (
                    <Empty icon="✅">Nenhuma busca sem resultado registrada neste período.</Empty>
                  ) : (
                    <div className="space-y-2.5">
                      {analytics.demandaReprimida.map((row, idx) => (
                        <div key={row.term} className="flex items-center justify-between rounded-lg bg-rose-50/60 px-3 py-2 text-sm">
                          <span className="font-medium text-gray-800">
                            {idx + 1}. “{row.term}”
                          </span>
                          <Badge color="error">{row.count} busca(s)</Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                {/* 2. Termômetro de Interesse */}
                <Card
                  title={
                    <span className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-brand-500" />
                      2. Termômetro de Interesse (Lojas &amp; Categorias)
                    </span>
                  }
                >
                  {analytics.topStores.length === 0 ? (
                    <Empty icon="📈">Ainda não há consultas de lojas neste período.</Empty>
                  ) : (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <p className="text-xs font-semibold tracking-wide text-gray-400 uppercase">Lojas mais procuradas</p>
                        {analytics.topStores.slice(0, 6).map((st) => {
                          const max = analytics.topStores[0]?.count || 1;
                          return (
                            <div key={st.storeId} className="space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="font-medium text-gray-800">
                                  {st.name} <span className="text-gray-400">· {st.category}</span>
                                </span>
                                <span className="font-semibold text-gray-700">
                                  {st.count} ({st.routes} rotas)
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-gray-100">
                                <div
                                  className="h-2 rounded-full bg-brand-500"
                                  style={{ width: `${Math.max(8, Math.round((st.count / max) * 100))}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {analytics.topCategories.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 border-t border-gray-100 pt-3">
                          {analytics.topCategories.map((c) => (
                            <Badge key={c.category} color="blue">
                              {c.category}: {c.count}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </Card>

                {/* 3. Mapa de Calor de Origens */}
                <Card
                  title={
                    <span className="flex items-center gap-2">
                      <Flame className="h-4 w-4 text-amber-500" />
                      3. Mapa de Calor de Origens (Totem vs. Mobile QR)
                    </span>
                  }
                >
                  {analytics.originsHeatmap.length === 0 ? (
                    <Empty icon="📍">Nenhuma origem registrada ainda.</Empty>
                  ) : (
                    <div className="space-y-2.5">
                      {analytics.originsHeatmap.map((orig) => (
                        <div
                          key={orig.nodeId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 bg-gray-50/70 px-3 py-2 text-xs"
                        >
                          <span className="font-semibold text-gray-800">{orig.label}</span>
                          <div className="flex items-center gap-2">
                            <Badge color="success">🖥️ Totem: {orig.totem}</Badge>
                            <Badge color="blue">📱 Mobile: {orig.mobile}</Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                {/* 4. Índice de Acessibilidade */}
                <Card
                  title={
                    <span className="flex items-center gap-2">
                      <Accessibility className="h-4 w-4 text-purple-600" />
                      4. Índice de Acessibilidade
                    </span>
                  }
                >
                  <div className="flex flex-col items-center justify-center py-4 text-center">
                    <div className="text-4xl font-extrabold text-purple-600">
                      {analytics.accessibility.percentage}%
                    </div>
                    <p className="mt-1 text-sm text-gray-600">
                      das rotas solicitadas utilizaram o filtro <strong>♿ Rota Acessível (Elevador)</strong>
                    </p>
                    <div className="mt-4 h-3 w-full max-w-sm overflow-hidden rounded-full bg-purple-100">
                      <div
                        className="h-3 rounded-full bg-purple-600 transition-all"
                        style={{ width: `${Math.min(100, analytics.accessibility.percentage)}%` }}
                      />
                    </div>
                    <p className="mt-2 text-xs text-gray-400">
                      {analytics.accessibility.accessibleRoutes} rota(s) acessível(is) de{" "}
                      {analytics.accessibility.totalRoutes} rota(s) no período
                    </p>
                  </div>
                </Card>
              </div>
            </>
          )}
        </div>
      )}

      {/* MODAL: CRIAR / EDITAR PISO */}
      <Modal
        open={Boolean(floorModal)}
        onClose={() => setFloorModal(null)}
        title={floorModal?.id ? "Editar Piso & Planta SVG" : "Novo Piso & Planta SVG"}
        footer={
          <>
            <Btn variant="outline" onClick={() => setFloorModal(null)}>
              Cancelar
            </Btn>
            <Btn onClick={saveFloor} disabled={uploadingFile}>
              Salvar Piso
            </Btn>
          </>
        }
      >
        {floorModal && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Nome do Piso *</Label>
                <input
                  value={floorModal.name ?? ""}
                  onChange={(e) => setFloorModal({ ...floorModal, name: e.target.value })}
                  placeholder="Ex: Piso 1 (Térreo)"
                  className={inputCls}
                />
              </div>
              <div>
                <Label>Ordem (level_order) *</Label>
                <input
                  type="number"
                  value={floorModal.level_order ?? 1}
                  onChange={(e) => setFloorModal({ ...floorModal, level_order: Number(e.target.value) })}
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <Label>Planta Baixa (.SVG) *</Label>
              <div className="flex flex-wrap gap-2">
                <input
                  value={floorModal.svg_url ?? ""}
                  onChange={(e) => setFloorModal({ ...floorModal, svg_url: e.target.value })}
                  placeholder="https://... ou /wayfinding-samples/piso-1-terreo.svg"
                  className={`${inputCls} flex-1`}
                />
                <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50">
                  <Upload className="h-4 w-4" />
                  {uploadingFile ? "Enviando..." : "Upload SVG"}
                  <input
                    type="file"
                    accept=".svg,image/svg+xml"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const dims = await parseSvgDimensions(file);
                        const url = await uploadMedia(file, "plantas");
                        setFloorModal((prev) =>
                          prev ? { ...prev, svg_url: url, width_px: dims.width, height_px: dims.height } : prev,
                        );
                        toast("Planta SVG enviada!");
                      } catch (err) {
                        toast(err instanceof Error ? err.message : "Erro no upload", "error");
                      }
                    }}
                  />
                </label>
              </div>
              <div className="mt-1.5 flex gap-3 text-xs text-brand-600">
                <button
                  type="button"
                  className="cursor-pointer hover:underline"
                  onClick={() =>
                    setFloorModal({
                      ...floorModal,
                      svg_url: "/wayfinding-samples/piso-1-terreo.svg",
                      width_px: 1000,
                      height_px: 650,
                    })
                  }
                >
                  Usar SVG Exemplo Piso 1
                </button>
                <button
                  type="button"
                  className="cursor-pointer hover:underline"
                  onClick={() =>
                    setFloorModal({
                      ...floorModal,
                      svg_url: "/wayfinding-samples/piso-2-alimentacao.svg",
                      width_px: 1000,
                      height_px: 650,
                    })
                  }
                >
                  Usar SVG Exemplo Piso 2
                </button>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label>Largura (px)</Label>
                <input
                  type="number"
                  value={floorModal.width_px ?? 1000}
                  onChange={(e) => setFloorModal({ ...floorModal, width_px: Number(e.target.value) })}
                  className={inputCls}
                />
              </div>
              <div>
                <Label>Altura (px)</Label>
                <input
                  type="number"
                  value={floorModal.height_px ?? 650}
                  onChange={(e) => setFloorModal({ ...floorModal, height_px: Number(e.target.value) })}
                  className={inputCls}
                />
              </div>
              <div>
                <Label>Escala (m/px)</Label>
                <input
                  type="number"
                  step="0.01"
                  value={floorModal.meters_per_px ?? 0.1}
                  onChange={(e) => setFloorModal({ ...floorModal, meters_per_px: Number(e.target.value) })}
                  className={inputCls}
                />
              </div>
            </div>

            <Toggle
              checked={floorModal.is_active !== false}
              onChange={(v) => setFloorModal({ ...floorModal, is_active: v })}
              label="Piso ativo e visível para visitantes"
            />
          </div>
        )}
      </Modal>

      {/* MODAL: CRIAR / EDITAR LOJA */}
      <Modal
        open={Boolean(storeModal)}
        onClose={() => setStoreModal(null)}
        title={storeModal?.id ? "Editar Loja" : "Nova Loja no Diretório"}
        footer={
          <>
            <Btn variant="outline" onClick={() => setStoreModal(null)}>
              Cancelar
            </Btn>
            <Btn onClick={saveStore} disabled={uploadingFile}>
              Salvar Loja
            </Btn>
          </>
        }
      >
        {storeModal && (
          <div className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Nome da Loja *</Label>
                <input
                  value={storeModal.name ?? ""}
                  onChange={(e) => setStoreModal({ ...storeModal, name: e.target.value })}
                  placeholder="Ex: Adidas Originals"
                  className={inputCls}
                />
              </div>
              <div>
                <Label>Categoria *</Label>
                <input
                  value={storeModal.category ?? ""}
                  onChange={(e) => setStoreModal({ ...storeModal, category: e.target.value })}
                  placeholder="Ex: Moda Jovem, Esporte"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label>Piso</Label>
                <select
                  value={storeModal.floor_id ?? ""}
                  onChange={(e) => setStoreModal({ ...storeModal, floor_id: e.target.value || null })}
                  className={inputCls}
                >
                  <option value="">Selecionar piso...</option>
                  {floors.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Ponto no Mapa (Nó Loja)</Label>
                <select
                  value={storeModal.node_id ?? ""}
                  onChange={(e) => {
                    const nid = e.target.value || null;
                    const nd = nodes.find((x) => x.id === nid);
                    setStoreModal({
                      ...storeModal,
                      node_id: nid,
                      floor_id: nd?.floor_id ?? storeModal.floor_id ?? null,
                    });
                  }}
                  className={inputCls}
                >
                  <option value="">Sem vínculo no mapa</option>
                  {storeNodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      [{floorById.get(n.floor_id)?.name}] {n.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Nº da Loja / LUC</Label>
                <input
                  value={storeModal.unit_number ?? ""}
                  onChange={(e) => setStoreModal({ ...storeModal, unit_number: e.target.value })}
                  placeholder="Ex: 104"
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <Label>Tags de Busca (produtos e serviços separados por vírgula)</Label>
              <input
                value={(storeModal.search_tags ?? []).join(", ")}
                onChange={(e) =>
                  setStoreModal({
                    ...storeModal,
                    search_tags: e.target.value.split(",").map((s) => s.trim()),
                  })
                }
                placeholder="tênis, corrida, camisa, chuteira, mochila"
                className={inputCls}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Foto da Fachada (Card estilo BH Shopping)</Label>
                <div className="flex gap-2">
                  <input
                    value={storeModal.storefront_image_url ?? ""}
                    onChange={(e) => setStoreModal({ ...storeModal, storefront_image_url: e.target.value })}
                    placeholder="https://..."
                    className={inputCls}
                  />
                  <label className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-gray-300 px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                    <Upload className="h-4 w-4" />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const url = await uploadMedia(f, "lojas");
                        setStoreModal((prev) => (prev ? { ...prev, storefront_image_url: url } : prev));
                      }}
                    />
                  </label>
                </div>
              </div>
              <div>
                <Label>Logo da Marca</Label>
                <div className="flex gap-2">
                  <input
                    value={storeModal.logo_url ?? ""}
                    onChange={(e) => setStoreModal({ ...storeModal, logo_url: e.target.value })}
                    placeholder="https://..."
                    className={inputCls}
                  />
                  <label className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-gray-300 px-2.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                    <Upload className="h-4 w-4" />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const url = await uploadMedia(f, "lojas");
                        setStoreModal((prev) => (prev ? { ...prev, logo_url: url } : prev));
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Horário de Funcionamento</Label>
                <input
                  value={storeModal.opening_hours ?? ""}
                  onChange={(e) => setStoreModal({ ...storeModal, opening_hours: e.target.value })}
                  placeholder="Seg a Sáb 10h–22h · Dom 14h–20h"
                  className={inputCls}
                />
              </div>
              <div>
                <Label>WhatsApp da Loja</Label>
                <input
                  value={storeModal.whatsapp ?? ""}
                  onChange={(e) => setStoreModal({ ...storeModal, whatsapp: e.target.value })}
                  placeholder="(13) 99999-9999"
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <Label>Descrição breve</Label>
              <textarea
                rows={2}
                value={storeModal.description ?? ""}
                onChange={(e) => setStoreModal({ ...storeModal, description: e.target.value })}
                className={`${inputCls} h-auto py-2`}
                placeholder="Diferenciais, mix de produtos ou serviços..."
              />
            </div>

            <div className="flex flex-wrap gap-6 pt-1">
              <Toggle
                checked={Boolean(storeModal.is_featured)}
                onChange={(v) => setStoreModal({ ...storeModal, is_featured: v })}
                label="Loja em destaque"
              />
              <Toggle
                checked={storeModal.is_active !== false}
                onChange={(v) => setStoreModal({ ...storeModal, is_active: v })}
                label="Ativa no diretório"
              />
            </div>
          </div>
        )}
      </Modal>

      <FloorPlanUploaderModal
        open={uploaderOpen}
        siteSlug={activeSiteSlug}
        floors={floors}
        initialReplaceFloorId={uploaderReplaceId}
        onClose={() => {
          setUploaderOpen(false);
          setUploaderReplaceId(null);
        }}
        onImported={loadBundle}
      />
    </div>
  );
}
