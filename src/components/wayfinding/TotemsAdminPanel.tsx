"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Download,
  ExternalLink,
  Megaphone,
  Monitor,
  Pencil,
  Plus,
  Power,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { Badge, Btn, Card, Empty, inputCls, Label, Modal, PageHeader, Spinner, Toggle } from "@/components/cms-v2/ui";
import { useConfirm } from "@/context/ConfirmContext";
import { toast, useCmsHref, useMeta } from "@/lib/cms-v2/store";
import { downloadQrPng } from "@/lib/wayfinding/qr-export";
import type {
  EnterpriseBrandTheme,
  TotemAdDisplayFormat,
  TotemAdvertiserSlide,
  TotemHighlightItem,
  TotemIdleAnimation,
  TotemStatus,
  WayfindingFloor,
  WayfindingNode,
  WayfindingStore,
  WayfindingTotem,
} from "@/lib/wayfinding/types";

const STATUS_META: Record<TotemStatus, { label: string; color: "success" | "gray" | "warning" }> = {
  online: { label: "Ligado", color: "success" },
  offline: { label: "Desligado", color: "gray" },
  maintenance: { label: "Manutenção", color: "warning" },
};

const ANIMATION_LABELS: Record<TotemIdleAnimation, string> = {
  fade: "Transição suave (Fade)",
  slide: "Deslizamento lateral (Slide)",
  ken_burns: "Zoom cinematográfico (Ken Burns)",
  pulse: "Pulso interativo (Convite ao toque)",
  none: "Sem animação (Estático)",
};

const AD_FORMAT_LABELS: Record<TotemAdDisplayFormat, string> = {
  fullscreen_carousel: "Carrossel em Tela Cheia (Ocioso)",
  split_banner: "Banner Superior Dividido",
  sidebar_ticker: "Faixa Lateral Rotativa",
  corner_card: "Card Patrocinado no Rodapé",
};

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

export function TotemsAdminPanel() {
  const { sites, current, loaded } = useMeta();
  const askConfirm = useConfirm();
  const cmsHref = useCmsHref();
  const activeSiteSlug = current || sites[0]?.slug || "";

  const [loading, setLoading] = useState(true);
  const [migrationReady, setMigrationReady] = useState(true);
  const [canWrite, setCanWrite] = useState(false);
  const [brand, setBrand] = useState<EnterpriseBrandTheme | null>(null);
  const [totems, setTotems] = useState<WayfindingTotem[]>([]);
  const [nodes, setNodes] = useState<WayfindingNode[]>([]);
  const [floors, setFloors] = useState<WayfindingFloor[]>([]);
  const [stores, setStores] = useState<WayfindingStore[]>([]);
  const [cmsAds, setCmsAds] = useState<TotemAdvertiserSlide[]>([]);

  const [modal, setModal] = useState<Partial<WayfindingTotem> | null>(null);
  const [uploading, setUploading] = useState(false);

  const originBase =
    typeof window !== "undefined" ? window.location.origin : "https://app.nexusia.work";

  const loadData = useCallback(async () => {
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
        totems: WayfindingTotem[];
        nodes: WayfindingNode[];
        floors: WayfindingFloor[];
        stores: WayfindingStore[];
        cmsAds: TotemAdvertiserSlide[];
      }>(`/api/cms/totens?site=${encodeURIComponent(activeSiteSlug)}`);
      setMigrationReady(data.migrationReady);
      setCanWrite(data.canWrite);
      setBrand(data.brand);
      setTotems(data.totems ?? []);
      setNodes(data.nodes ?? []);
      setFloors(data.floors ?? []);
      setStores(data.stores ?? []);
      setCmsAds(data.cmsAds ?? []);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao carregar totens", "error");
    } finally {
      setLoading(false);
    }
  }, [activeSiteSlug]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const floorById = useMemo(() => new Map(floors.map((f) => [f.id, f])), [floors]);
  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const uploadMedia = async (file: File): Promise<string> => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folder", "totens");
      const res = await apiJson<{ url: string }>("/api/cms/media", { method: "POST", body: fd });
      return res.url;
    } finally {
      setUploading(false);
    }
  };

  const saveTotem = async () => {
    if (!modal || !activeSiteSlug) return;
    try {
      const method = modal.id ? "PATCH" : "POST";
      await apiJson("/api/cms/totens", {
        method,
        body: JSON.stringify({ site: activeSiteSlug, ...modal }),
      });
      toast(modal.id ? "Totem atualizado!" : "Totem cadastrado com sucesso!");
      setModal(null);
      await loadData();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao salvar totem", "error");
    }
  };

  const quickToggleStatus = async (totem: WayfindingTotem) => {
    const nextStatus: TotemStatus = totem.status === "online" ? "offline" : "online";
    try {
      const updated = await apiJson<WayfindingTotem>("/api/cms/totens", {
        method: "PATCH",
        body: JSON.stringify({ site: activeSiteSlug, id: totem.id, status: nextStatus }),
      });
      setTotems((prev) => prev.map((t) => (t.id === totem.id ? updated : t)));
      toast(`Totem "${totem.name}" marcado como ${STATUS_META[nextStatus].label}.`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao alterar status", "error");
    }
  };

  const deleteTotem = async (id: string) => {
    const ok = await askConfirm({
      title: "Remover totem",
      description: "Remover este totem do empreendimento?",
      confirmLabel: "Remover",
      danger: true,
    });
    if (!ok) return;
    try {
      await apiJson(
        `/api/cms/totens?site=${encodeURIComponent(activeSiteSlug)}&id=${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      toast("Totem removido.");
      await loadData();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao remover totem", "error");
    }
  };

  if (!loaded || loading) return <Spinner />;

  if (!activeSiteSlug) {
    return <Empty icon="🖥️">Selecione um empreendimento no topo do CMS para gerenciar seus totens.</Empty>;
  }

  const onlineCount = totems.filter((t) => t.status === "online").length;
  const offlineCount = totems.filter((t) => t.status === "offline").length;
  const maintCount = totems.filter((t) => t.status === "maintenance").length;
  const withAdsCount = totems.filter((t) => t.ads_enabled).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Gestão de Totens · ${brand?.name || activeSiteSlug}`}
        desc="Configure totens físicos do shopping: localização no mapa, status (ligado/desligado), tela ociosa com animações, publicidade com anunciantes do CMS e destaques."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href={cmsHref("/publicidade")}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <Megaphone className="h-4 w-4 text-brand-500" />
              Publicidade &amp; Anunciantes
            </Link>
            {canWrite && (
              <Btn
                disabled={!migrationReady}
                onClick={() =>
                  setModal({
                    code: `TOTEM-${String(totems.length + 1).padStart(2, "0")}`,
                    name: "",
                    node_id: nodes.find((n) => n.node_type === "totem")?.id ?? null,
                    location_description: "",
                    description: "",
                    status: "online",
                    orientation: "vertical",
                    idle_timeout_seconds: 60,
                    idle_animation: "ken_burns",
                    idle_headline: "Toque na tela para encontrar sua loja",
                    idle_media_url: "",
                    ads_enabled: true,
                    ad_item_ids: [],
                    ad_advertisers: [],
                    ad_display_format: "fullscreen_carousel",
                    ad_rotation_seconds: 10,
                    highlights: [],
                  })
                }
              >
                <Plus className="h-4 w-4" /> Novo Totem
              </Btn>
            )}
          </div>
        }
      />

      {!migrationReady && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>Migration pendente:</strong> aplique{" "}
          <code className="rounded bg-amber-100 px-1.5 py-0.5 text-xs">
            supabase/migrations/0061_wayfinding_and_totems.sql
          </code>{" "}
          para habilitar a tabela <code>crmv2_totems</code>.
        </div>
      )}

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Totens Ligados", onlineCount, "Em operação no empreendimento"],
          ["Desligados", offlineCount, "Fora de exibição"],
          ["Em Manutenção", maintCount, "Tela de aviso técnico"],
          ["Com Publicidade", withAdsCount, `${cmsAds.length} anúncio(s) disponíveis no CMS`],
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

      {/* Lista de Totens */}
      {totems.length === 0 ? (
        <Empty icon="🖥️">
          Nenhum totem cadastrado neste empreendimento. Clique em <strong>Novo Totem</strong> ou gere o mapa
          demonstrativo em{" "}
          <Link href={cmsHref("/wayfinding")} className="font-semibold text-brand-600 underline">
            Mapa &amp; Wayfinding
          </Link>
          .
        </Empty>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {totems.map((t) => {
            const linkedNode = t.node_id ? nodeById.get(t.node_id) : null;
            const floorName = linkedNode ? floorById.get(linkedNode.floor_id)?.name : null;
            const statusInfo = STATUS_META[t.status] ?? STATUS_META.online;
            const originParam = linkedNode?.qr_slug || t.code;
            const totemUrl = `${originBase}/mapa/${encodeURIComponent(activeSiteSlug)}?origem=${encodeURIComponent(originParam)}&totem=${encodeURIComponent(t.code)}&device=totem`;
            const mobileQrUrl = `${originBase}/mapa/${encodeURIComponent(activeSiteSlug)}?origem=${encodeURIComponent(originParam)}&device=mobile`;
            const totalAdvertisers = t.ad_item_ids.length + t.ad_advertisers.length;

            return (
              <Card
                key={t.id}
                title={
                  <div className="flex items-center gap-2">
                    <Monitor className="h-4 w-4 text-brand-500" />
                    <span>{t.name}</span>
                    <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-normal text-gray-600">
                      {t.code}
                    </code>
                  </div>
                }
                actions={
                  <div className="flex items-center gap-1.5">
                    <Badge color={statusInfo.color}>{statusInfo.label}</Badge>
                    <Badge color="blue">{t.orientation === "vertical" ? "Vertical" : "Horizontal"}</Badge>
                  </div>
                }
              >
                <div className="space-y-3 text-sm">
                  <div className="text-xs text-gray-600">
                    <p>
                      <strong>Localização física:</strong> {t.location_description || "Não informada"}
                      {floorName ? ` · ${floorName}` : ""}
                    </p>
                    <p className="mt-0.5">
                      <strong>Ponto no mapa:</strong>{" "}
                      {linkedNode ? `${linkedNode.label} (${linkedNode.qr_slug || "sem slug"})` : "Não vinculado"}
                    </p>
                    {t.description && <p className="mt-1 text-gray-500">{t.description}</p>}
                  </div>

                  <div className="grid gap-2 rounded-xl bg-gray-50 p-3 text-xs sm:grid-cols-2 dark:bg-gray-800/40">
                    <div>
                      <p className="font-semibold text-gray-700">Tela Ociosa (Screensaver)</p>
                      <p className="text-gray-500">
                        Após {t.idle_timeout_seconds}s · {ANIMATION_LABELS[t.idle_animation]}
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-gray-700">Publicidade &amp; Destaques</p>
                      <p className="text-gray-500">
                        {t.ads_enabled
                          ? `Ativa (${AD_FORMAT_LABELS[t.ad_display_format]}) · ${totalAdvertisers} anunciante(s)`
                          : "Publicidade desativada"}
                        {t.highlights.length > 0 ? ` · ${t.highlights.length} destaque(s)` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={totemUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-3 text-xs font-semibold text-white hover:bg-brand-600"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Abrir Tela Totem
                    </a>
                    <Btn
                      size="sm"
                      variant="outline"
                      onClick={() => downloadQrPng(mobileQrUrl, `qr-totem-${t.code.toLowerCase()}.png`)}
                    >
                      <Download className="h-3.5 w-3.5" /> QR PNG
                    </Btn>
                    {canWrite && (
                      <>
                        <Btn size="sm" variant="outline" onClick={() => quickToggleStatus(t)}>
                          <Power className="h-3.5 w-3.5" />
                          {t.status === "online" ? "Desligar" : "Ligar"}
                        </Btn>
                        <Btn size="sm" variant="outline" onClick={() => setModal(t)}>
                          <Pencil className="h-3.5 w-3.5" /> Editar
                        </Btn>
                        <Btn size="sm" variant="danger" onClick={() => deleteTotem(t.id)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Btn>
                      </>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* MODAL DE CADASTRO / EDIÇÃO COMPLETA DE TOTEM */}
      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.id ? `Editar Totem · ${modal.code}` : "Cadastrar Novo Totem"}
        footer={
          <>
            <Btn variant="outline" onClick={() => setModal(null)}>
              Cancelar
            </Btn>
            <Btn onClick={saveTotem} disabled={uploading}>
              Salvar Totem
            </Btn>
          </>
        }
      >
        {modal && (
          <div className="space-y-5">
            {/* 1. Identificação & Localização */}
            <section className="space-y-3">
              <h4 className="text-xs font-bold tracking-wider text-gray-400 uppercase">
                1. Informações &amp; Localização
              </h4>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Nome do Totem *</Label>
                  <input
                    value={modal.name ?? ""}
                    onChange={(e) => setModal({ ...modal, name: e.target.value })}
                    placeholder="Ex: Totem Entrada Principal"
                    className={inputCls}
                  />
                </div>
                <div>
                  <Label>Código Único *</Label>
                  <input
                    value={modal.code ?? ""}
                    onChange={(e) => setModal({ ...modal, code: e.target.value.toUpperCase() })}
                    placeholder="Ex: TOTEM-P1-01"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label>Status Operacional</Label>
                  <select
                    value={modal.status ?? "online"}
                    onChange={(e) => setModal({ ...modal, status: e.target.value as TotemStatus })}
                    className={inputCls}
                  >
                    <option value="online">🟢 Ligado (Em operação)</option>
                    <option value="offline">⚫ Desligado</option>
                    <option value="maintenance">🟡 Em Manutenção</option>
                  </select>
                </div>
                <div>
                  <Label>Orientação da Tela</Label>
                  <select
                    value={modal.orientation ?? "vertical"}
                    onChange={(e) => setModal({ ...modal, orientation: e.target.value as "vertical" | "horizontal" })}
                    className={inputCls}
                  >
                    <option value="vertical">Vertical (Retrato 9:16)</option>
                    <option value="horizontal">Horizontal (Paisagem 16:9)</option>
                  </select>
                </div>
                <div>
                  <Label>Nó Vinculado no Mapa</Label>
                  <select
                    value={modal.node_id ?? ""}
                    onChange={(e) => setModal({ ...modal, node_id: e.target.value || null })}
                    className={inputCls}
                  >
                    <option value="">Sem vínculo</option>
                    {nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        [{floorById.get(n.floor_id)?.name}] {n.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Localização Física (Referência)</Label>
                  <input
                    value={modal.location_description ?? ""}
                    onChange={(e) => setModal({ ...modal, location_description: e.target.value })}
                    placeholder="Ex: Piso 1, em frente à escada rolante norte"
                    className={inputCls}
                  />
                </div>
                <div>
                  <Label>Descrição / Observações Técnicas</Label>
                  <input
                    value={modal.description ?? ""}
                    onChange={(e) => setModal({ ...modal, description: e.target.value })}
                    placeholder="Ex: Tela touch 55 polegadas Android/Chrome Kiosk"
                    className={inputCls}
                  />
                </div>
              </div>
            </section>

            {/* 2. Tela Ociosa e Animação */}
            <section className="space-y-3 border-t border-gray-100 pt-4">
              <h4 className="text-xs font-bold tracking-wider text-gray-400 uppercase">
                2. Tela Ociosa &amp; Animação (Screensaver)
              </h4>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Tempo para entrar em modo ocioso (segundos)</Label>
                  <input
                    type="number"
                    min={10}
                    value={modal.idle_timeout_seconds ?? 60}
                    onChange={(e) => setModal({ ...modal, idle_timeout_seconds: Number(e.target.value) })}
                    className={inputCls}
                  />
                </div>
                <div>
                  <Label>Animação da Tela Ociosa</Label>
                  <select
                    value={modal.idle_animation ?? "fade"}
                    onChange={(e) => setModal({ ...modal, idle_animation: e.target.value as TotemIdleAnimation })}
                    className={inputCls}
                  >
                    {(Object.entries(ANIMATION_LABELS) as [TotemIdleAnimation, string][]).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Chamada na Tela Ociosa</Label>
                  <input
                    value={modal.idle_headline ?? ""}
                    onChange={(e) => setModal({ ...modal, idle_headline: e.target.value })}
                    placeholder="Toque na tela para encontrar sua loja"
                    className={inputCls}
                  />
                </div>
                <div>
                  <Label>Imagem / Vídeo de Descanso (Opcional)</Label>
                  <div className="flex gap-2">
                    <input
                      value={modal.idle_media_url ?? ""}
                      onChange={(e) => setModal({ ...modal, idle_media_url: e.target.value })}
                      placeholder="https://..."
                      className={inputCls}
                    />
                    <label className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-gray-300 px-2.5 text-xs hover:bg-gray-50">
                      <Upload className="h-4 w-4" />
                      <input
                        type="file"
                        accept="image/*,video/*"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const url = await uploadMedia(f);
                          setModal((prev) => (prev ? { ...prev, idle_media_url: url } : prev));
                        }}
                      />
                    </label>
                  </div>
                </div>
              </div>
            </section>

            {/* 3. Publicidade & Anunciantes */}
            <section className="space-y-3 border-t border-gray-100 pt-4">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold tracking-wider text-gray-400 uppercase">
                  3. Publicidade &amp; Anunciantes
                </h4>
                <Toggle
                  checked={Boolean(modal.ads_enabled)}
                  onChange={(v) => setModal({ ...modal, ads_enabled: v })}
                  label="Exibir publicidade neste totem"
                />
              </div>

              {modal.ads_enabled && (
                <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50/70 p-3.5">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label>Formato de Apresentação</Label>
                      <select
                        value={modal.ad_display_format ?? "fullscreen_carousel"}
                        onChange={(e) =>
                          setModal({ ...modal, ad_display_format: e.target.value as TotemAdDisplayFormat })
                        }
                        className={inputCls}
                      >
                        {(Object.entries(AD_FORMAT_LABELS) as [TotemAdDisplayFormat, string][]).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <Label>Rotação entre anúncios (segundos)</Label>
                      <input
                        type="number"
                        min={3}
                        value={modal.ad_rotation_seconds ?? 10}
                        onChange={(e) => setModal({ ...modal, ad_rotation_seconds: Number(e.target.value) })}
                        className={inputCls}
                      />
                    </div>
                  </div>

                  {/* Seleção de anúncios já existentes no CMS */}
                  <div>
                    <Label>Anunciantes ativos do CMS (módulo Publicidade)</Label>
                    {cmsAds.length === 0 ? (
                      <p className="text-xs text-gray-500">
                        Nenhum anúncio cadastrado na coleção Publicidade deste empreendimento ainda. Você pode cadastrar
                        anunciantes específicos abaixo.
                      </p>
                    ) : (
                      <div className="mt-1 grid gap-1.5 sm:grid-cols-2">
                        {cmsAds.map((ad) => {
                          const selected = (modal.ad_item_ids ?? []).includes(ad.id || "");
                          return (
                            <label
                              key={ad.id}
                              className="flex cursor-pointer items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-xs"
                            >
                              <input
                                type="checkbox"
                                checked={selected}
                                onChange={(e) => {
                                  const prev = modal.ad_item_ids ?? [];
                                  const next = e.target.checked
                                    ? [...prev, ad.id!]
                                    : prev.filter((x) => x !== ad.id);
                                  setModal({ ...modal, ad_item_ids: next });
                                }}
                              />
                              <span className="truncate font-medium text-gray-800">
                                {ad.advertiser_name} — {ad.title}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Anunciantes específicos do totem */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>Anunciantes &amp; Criativos exclusivos do Totem</Label>
                      <Btn
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setModal({
                            ...modal,
                            ad_advertisers: [
                              ...(modal.ad_advertisers ?? []),
                              {
                                advertiser_name: "",
                                title: "",
                                media_url: "",
                                cta_label: "Ver loja no mapa",
                                store_id: null,
                                duration_seconds: 10,
                                is_highlight: false,
                              },
                            ],
                          })
                        }
                      >
                        ＋ Adicionar Anunciante
                      </Btn>
                    </div>
                    {(modal.ad_advertisers ?? []).map((slide, idx) => (
                      <div key={idx} className="space-y-2 rounded-xl border border-gray-200 bg-white p-3">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            value={slide.advertiser_name}
                            onChange={(e) => {
                              const arr = [...(modal.ad_advertisers ?? [])];
                              arr[idx] = { ...slide, advertiser_name: e.target.value };
                              setModal({ ...modal, ad_advertisers: arr });
                            }}
                            placeholder="Nome do anunciante (Ex: Nike)"
                            className={inputCls}
                          />
                          <input
                            value={slide.title}
                            onChange={(e) => {
                              const arr = [...(modal.ad_advertisers ?? [])];
                              arr[idx] = { ...slide, title: e.target.value };
                              setModal({ ...modal, ad_advertisers: arr });
                            }}
                            placeholder="Chamada / Oferta"
                            className={inputCls}
                          />
                        </div>
                        <div className="grid gap-2 sm:grid-cols-3">
                          <div className="flex gap-1 sm:col-span-2">
                            <input
                              value={slide.media_url}
                              onChange={(e) => {
                                const arr = [...(modal.ad_advertisers ?? [])];
                                arr[idx] = { ...slide, media_url: e.target.value };
                                setModal({ ...modal, ad_advertisers: arr });
                              }}
                              placeholder="URL da imagem/banner do anúncio"
                              className={inputCls}
                            />
                            <label className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-gray-300 px-2 text-xs">
                              <Upload className="h-4 w-4" />
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={async (e) => {
                                  const f = e.target.files?.[0];
                                  if (!f) return;
                                  const url = await uploadMedia(f);
                                  const arr = [...(modal.ad_advertisers ?? [])];
                                  arr[idx] = { ...slide, media_url: url };
                                  setModal({ ...modal, ad_advertisers: arr });
                                }}
                              />
                            </label>
                          </div>
                          <select
                            value={slide.store_id ?? ""}
                            onChange={(e) => {
                              const arr = [...(modal.ad_advertisers ?? [])];
                              arr[idx] = { ...slide, store_id: e.target.value || null };
                              setModal({ ...modal, ad_advertisers: arr });
                            }}
                            className={inputCls}
                          >
                            <option value="">Vincular loja (rota)...</option>
                            {stores.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              const arr = (modal.ad_advertisers ?? []).filter((_, i) => i !== idx);
                              setModal({ ...modal, ad_advertisers: arr });
                            }}
                            className="cursor-pointer text-xs font-medium text-red-600 hover:underline"
                          >
                            Remover criativo
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* 4. Destaques do Totem */}
            <section className="space-y-3 border-t border-gray-100 pt-4">
              <div className="flex items-center justify-between">
                <h4 className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-gray-400 uppercase">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  4. Destaques na Tela Inicial do Totem
                </h4>
                <Btn
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setModal({
                      ...modal,
                      highlights: [
                        ...(modal.highlights ?? []),
                        { title: "", subtitle: "", badge: "Destaque", store_id: null } as TotemHighlightItem,
                      ],
                    })
                  }
                >
                  ＋ Adicionar Destaque
                </Btn>
              </div>
              {(modal.highlights ?? []).map((hl, idx) => (
                <div key={idx} className="grid gap-2 rounded-xl border border-gray-200 p-3 sm:grid-cols-3">
                  <input
                    value={hl.title}
                    onChange={(e) => {
                      const arr = [...(modal.highlights ?? [])];
                      arr[idx] = { ...hl, title: e.target.value };
                      setModal({ ...modal, highlights: arr });
                    }}
                    placeholder="Título (Ex: Cinema VIP)"
                    className={inputCls}
                  />
                  <input
                    value={hl.subtitle ?? ""}
                    onChange={(e) => {
                      const arr = [...(modal.highlights ?? [])];
                      arr[idx] = { ...hl, subtitle: e.target.value };
                      setModal({ ...modal, highlights: arr });
                    }}
                    placeholder="Subtítulo"
                    className={inputCls}
                  />
                  <div className="flex gap-1.5">
                    <select
                      value={hl.store_id ?? ""}
                      onChange={(e) => {
                        const arr = [...(modal.highlights ?? [])];
                        arr[idx] = { ...hl, store_id: e.target.value || null };
                        setModal({ ...modal, highlights: arr });
                      }}
                      className={inputCls}
                    >
                      <option value="">Abrir loja...</option>
                      {stores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        const arr = (modal.highlights ?? []).filter((_, i) => i !== idx);
                        setModal({ ...modal, highlights: arr });
                      }}
                      className="cursor-pointer rounded-lg border border-red-200 px-2 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </section>
          </div>
        )}
      </Modal>
    </div>
  );
}
