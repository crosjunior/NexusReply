"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  BarChart3,
  Brain,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Megaphone,
  Monitor,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  SearchCheck,
  SearchX,
  Sparkles,
  Star,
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
  TotemAdScheduleSlot,
  TotemAdvertiserSlide,
  TotemHighlightItem,
  TotemIdleAnimation,
  TotemStatus,
  WayfindingFloor,
  WayfindingNode,
  WayfindingStore,
  WayfindingTotem,
} from "@/lib/wayfinding/types";

type PanelTab = "dashboard" | "totems";

interface TotemAnalyticsPayload {
  feedbackTableReady: boolean;
  kpis: {
    totalAccesses: number;
    uniqueSessions: number;
    totalIdleSeconds: number;
    avgIdleSeconds: number;
    totalSearches: number;
    searchesWithResults: number;
    searchesWithoutResults: number;
    searchHitRate: number;
    totalRoutes: number;
    accessibleRoutes: number;
    avgRating: number;
    totalRatings: number;
    satisfactionRate: number;
  };
  totemMetrics: Array<{
    id: string;
    code: string;
    name: string;
    imageUrl: string | null;
    status: string;
    activeDate: string | null;
    locationDescription: string | null;
    adScheduleCount: number;
    accesses: number;
    totalIdleSeconds: number;
    avgIdleSeconds: number;
    searchesWithResults: number;
    searchesWithoutResults: number;
    routes: number;
    avgRating: number;
    ratingsCount: number;
    lastHeartbeatAt: string | null;
  }>;
  topSearches: Array<{ term: string; total: number; withResults: number; withoutResults: number }>;
  foundSearches: Array<{ term: string; total: number; withResults: number; withoutResults: number }>;
  notFoundSearches: Array<{ term: string; total: number; withResults: number; withoutResults: number }>;
  ratingDistribution: Array<{ stars: number; count: number; percentage: number }>;
  topFeedbackTags: Array<{ tag: string; count: number }>;
  recentFeedback: Array<{
    id: string;
    totemId: string | null;
    totemName: string;
    rating: number;
    tags: string[];
    comment: string | null;
    searchTerm: string | null;
    createdAt: string;
  }>;
  demandIntelligence: {
    hourlyActivity: Array<{ hour: number; accesses: number; searches: number; routes: number }>;
    dailyTrend: Array<{ date: string; accesses: number; searches: number; routes: number }>;
    topStores: Array<{ storeId: string; name: string; category: string; count: number; routes: number }>;
    topCategories: Array<{ category: string; count: number }>;
    insights: Array<{
      type: "opportunity" | "warning" | "peak" | "quality";
      title: string;
      detail: string;
    }>;
  };
}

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

const WEEKDAYS = [
  { d: 0, label: "Dom" },
  { d: 1, label: "Seg" },
  { d: 2, label: "Ter" },
  { d: 3, label: "Qua" },
  { d: 4, label: "Qui" },
  { d: 5, label: "Sex" },
  { d: 6, label: "Sáb" },
];

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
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

export function TotemsAdminPanel() {
  const { sites, current, loaded } = useMeta();
  const askConfirm = useConfirm();
  const cmsHref = useCmsHref();
  const activeSiteSlug = current || sites[0]?.slug || "";

  const [activeTab, setActiveTab] = useState<PanelTab>("dashboard");
  const [loading, setLoading] = useState(true);
  const [migrationReady, setMigrationReady] = useState(true);
  const [canWrite, setCanWrite] = useState(false);
  const [brand, setBrand] = useState<EnterpriseBrandTheme | null>(null);
  const [totems, setTotems] = useState<WayfindingTotem[]>([]);
  const [nodes, setNodes] = useState<WayfindingNode[]>([]);
  const [floors, setFloors] = useState<WayfindingFloor[]>([]);
  const [stores, setStores] = useState<WayfindingStore[]>([]);
  const [cmsAds, setCmsAds] = useState<TotemAdvertiserSlide[]>([]);

  // Dashboard analytics state
  const [days, setDays] = useState<"7" | "30" | "90" | "all">("30");
  const [filterTotemId, setFilterTotemId] = useState<string>("");
  const [analytics, setAnalytics] = useState<TotemAnalyticsPayload | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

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

  const loadAnalytics = useCallback(async () => {
    if (!activeSiteSlug || !migrationReady) return;
    setLoadingAnalytics(true);
    try {
      const qs = new URLSearchParams({ site: activeSiteSlug, days });
      if (filterTotemId) qs.set("totem_id", filterTotemId);
      const data = await apiJson<TotemAnalyticsPayload>(`/api/cms/totens/analytics?${qs.toString()}`);
      setAnalytics(data);
    } catch {
      setAnalytics(null);
    } finally {
      setLoadingAnalytics(false);
    }
  }, [activeSiteSlug, days, filterTotemId, migrationReady]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (activeTab === "dashboard") {
      loadAnalytics();
    }
  }, [activeTab, loadAnalytics]);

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

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label} copiado!`);
    } catch {
      toast("Não foi possível copiar automaticamente.", "error");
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
      if (activeTab === "dashboard") await loadAnalytics();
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
      setTotems((prev) => prev.map((t) => (t.id === totem.id ? { ...t, ...updated } : t)));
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

  const openNewTotemModal = () => {
    setModal({
      code: `TOTEM-${String(totems.length + 1).padStart(2, "0")}`,
      name: "",
      node_id: nodes.find((n) => n.node_type === "totem")?.id ?? null,
      location_description: "",
      description: "",
      image_url: "",
      active_date: new Date().toISOString().slice(0, 10),
      status: "online",
      orientation: "vertical",
      idle_timeout_seconds: 60,
      idle_animation: "ken_burns",
      idle_headline: "Toque na tela para encontrar sua loja",
      idle_media_url: "",
      ads_enabled: true,
      ad_item_ids: [],
      ad_advertisers: [],
      ad_schedule: [],
      ad_display_format: "fullscreen_carousel",
      ad_rotation_seconds: 10,
      highlights: [],
    });
  };

  if (!loaded || loading) return <Spinner />;

  if (!activeSiteSlug) {
    return <Empty icon="🖥️">Selecione um empreendimento no topo do CMS para gerenciar seus totens.</Empty>;
  }

  const onlineCount = totems.filter((t) => t.status === "online").length;
  const maxHourEvents = Math.max(
    1,
    ...(analytics?.demandIntelligence.hourlyActivity.map((h) => h.accesses + h.searches + h.routes) ?? [1]),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Totens & Inteligência de Demanda · ${brand?.name || activeSiteSlug}`}
        desc="Acompanhe acessos, tempo de inatividade, pesquisas com e sem retorno, avaliação do atendimento dos visitantes, programação de anúncios e gestão completa dos totens."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href={cmsHref("/publicidade")}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              <Megaphone className="h-4 w-4 text-brand-500" />
              Publicidade
            </Link>
            {canWrite && (
              <Btn disabled={!migrationReady} onClick={openNewTotemModal}>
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
          e{" "}
          <code className="rounded bg-amber-100 px-1.5 py-0.5 text-xs">
            supabase/migrations/0062_totem_analytics_and_3d_map.sql
          </code>{" "}
          no Supabase para habilitar todos os recursos.
        </div>
      )}

      {/* Navegação por Abas */}
      <div className="flex flex-wrap gap-2 border-b border-gray-200 pb-3 dark:border-gray-800">
        <button
          type="button"
          onClick={() => setActiveTab("dashboard")}
          className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === "dashboard"
              ? "bg-brand-500 text-white shadow-xs"
              : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300"
          }`}
        >
          <BarChart3 className="h-4 w-4" />
          Dashboard &amp; Inteligência de Demanda
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("totems")}
          className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
            activeTab === "totems"
              ? "bg-brand-500 text-white shadow-xs"
              : "border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300"
          }`}
        >
          <Monitor className="h-4 w-4" />
          Gestão de Totens ({totems.length})
          <span
            className={`rounded-full px-2 py-0.5 text-xs ${
              activeTab === "totems" ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-700"
            }`}
          >
            {onlineCount} online
          </span>
        </button>
      </div>

      {/* ================================================================= */}
      {/* ABA 1: DASHBOARD DE GESTÃO & INTELIGÊNCIA DE DEMANDA              */}
      {/* ================================================================= */}
      {activeTab === "dashboard" && (
        <div className="space-y-6">
          {/* Filtros do Dashboard */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/[0.03]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">Período:</span>
              {(
                [
                  ["7", "7 dias"],
                  ["30", "30 dias"],
                  ["90", "90 dias"],
                  ["all", "Todo período"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDays(val)}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    days === val
                      ? "bg-brand-500 text-white"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filterTotemId}
                onChange={(e) => setFilterTotemId(e.target.value)}
                className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-xs font-medium text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
              >
                <option value="">Todos os totens ({totems.length})</option>
                {totems.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.code})
                  </option>
                ))}
              </select>
              <Btn size="sm" variant="outline" onClick={loadAnalytics} disabled={loadingAnalytics}>
                <RefreshCw className={`h-3.5 w-3.5 ${loadingAnalytics ? "animate-spin" : ""}`} />
                Atualizar
              </Btn>
            </div>
          </div>

          {analytics && !analytics.feedbackTableReady && (
            <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">
              <strong>Aviso:</strong> execute{" "}
              <code className="rounded bg-sky-100 px-1 py-0.5">
                supabase/migrations/0062_totem_analytics_and_3d_map.sql
              </code>{" "}
              para habilitar o armazenamento de avaliações de atendimento dos visitantes (1–5★) e métricas estendidas de inatividade/ID do totem.
            </div>
          )}

          {loadingAnalytics && !analytics ? (
            <Spinner />
          ) : (
            <>
              {/* 4 KPIs Principais */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-gray-500">Quantidade de Acessos</p>
                    <Activity className="h-4 w-4 text-brand-500" />
                  </div>
                  <p className="mt-2 text-3xl font-extrabold text-gray-900 dark:text-white">
                    {analytics?.kpis.totalAccesses ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    {analytics?.kpis.uniqueSessions ?? 0} sessões · {analytics?.kpis.totalRoutes ?? 0} rotas traçadas
                  </p>
                </div>

                <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-gray-500">Tempo de Inatividade</p>
                    <Clock className="h-4 w-4 text-amber-500" />
                  </div>
                  <p className="mt-2 text-3xl font-extrabold text-gray-900 dark:text-white">
                    {formatDuration(analytics?.kpis.totalIdleSeconds ?? 0)}
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    Média por ciclo ocioso: {formatDuration(analytics?.kpis.avgIdleSeconds ?? 0)}
                  </p>
                </div>

                <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-gray-500">Taxa de Retorno nas Buscas</p>
                    <SearchCheck className="h-4 w-4 text-emerald-500" />
                  </div>
                  <p className="mt-2 text-3xl font-extrabold text-gray-900 dark:text-white">
                    {analytics?.kpis.searchHitRate ?? 100}%
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    <span className="font-semibold text-emerald-600">
                      {analytics?.kpis.searchesWithResults ?? 0} c/ info
                    </span>{" "}
                    ·{" "}
                    <span className="font-semibold text-rose-600">
                      {analytics?.kpis.searchesWithoutResults ?? 0} s/ info
                    </span>
                  </p>
                </div>

                <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-gray-500">Qualidade do Atendimento</p>
                    <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                  </div>
                  <p className="mt-2 text-3xl font-extrabold text-gray-900 dark:text-white">
                    {analytics?.kpis.totalRatings ? `${analytics.kpis.avgRating} ★` : "—"}
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    {analytics?.kpis.totalRatings
                      ? `${analytics.kpis.satisfactionRate}% satisfeitos (${analytics.kpis.totalRatings} avaliações)`
                      : "Aguardando avaliações nos totens"}
                  </p>
                </div>
              </div>

              {/* Inteligência para Análise de Demanda */}
              <Card
                title={
                  <span className="flex items-center gap-2">
                    <Brain className="h-4 w-4 text-brand-500" />
                    Inteligência para Análise de Demanda
                  </span>
                }
              >
                <div className="grid gap-3 md:grid-cols-2">
                  {(analytics?.demandIntelligence.insights ?? []).map((ins, i) => {
                    const tone =
                      ins.type === "opportunity"
                        ? "border-indigo-200 bg-indigo-50/70 text-indigo-950"
                        : ins.type === "peak"
                          ? "border-sky-200 bg-sky-50/70 text-sky-950"
                          : ins.type === "warning"
                            ? "border-amber-200 bg-amber-50/70 text-amber-950"
                            : "border-emerald-200 bg-emerald-50/70 text-emerald-950";
                    return (
                      <div key={i} className={`rounded-xl border p-3.5 text-sm ${tone}`}>
                        <p className="font-bold">{ins.title}</p>
                        <p className="mt-1 text-xs opacity-90">{ins.detail}</p>
                      </div>
                    );
                  })}
                </div>
              </Card>

              {/* Pesquisas: Retornaram Informações vs Não Retornaram Informações */}
              <div className="grid gap-4 lg:grid-cols-3">
                <Card
                  title="Pesquisas Mais Realizadas"
                  actions={<Badge color="blue">{analytics?.kpis.totalSearches ?? 0} buscas</Badge>}
                >
                  {(analytics?.topSearches ?? []).length === 0 ? (
                    <p className="text-xs text-gray-500">Nenhuma pesquisa registrada no período.</p>
                  ) : (
                    <div className="space-y-2">
                      {analytics!.topSearches.map((s) => (
                        <div
                          key={s.term}
                          className="flex items-center justify-between rounded-lg border border-gray-100 px-3 py-2 text-xs dark:border-gray-800"
                        >
                          <span className="font-semibold text-gray-800 dark:text-gray-200">{s.term}</span>
                          <span className="rounded-full bg-gray-100 px-2 py-0.5 font-bold text-gray-700 dark:bg-gray-800 dark:text-gray-200">
                            {s.total}x
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card
                  title={
                    <span className="flex items-center gap-1.5 text-emerald-700">
                      <SearchCheck className="h-4 w-4" />
                      Retornaram Informações
                    </span>
                  }
                  actions={<Badge color="success">{analytics?.kpis.searchesWithResults ?? 0}</Badge>}
                >
                  {(analytics?.foundSearches ?? []).length === 0 ? (
                    <p className="text-xs text-gray-500">Sem buscas atendidas no período.</p>
                  ) : (
                    <div className="space-y-2">
                      {analytics!.foundSearches.map((s) => (
                        <div
                          key={s.term}
                          className="flex items-center justify-between rounded-lg border border-emerald-100 bg-emerald-50/40 px-3 py-2 text-xs"
                        >
                          <span className="font-medium text-emerald-950">{s.term}</span>
                          <span className="font-bold text-emerald-700">{s.withResults}x</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card
                  title={
                    <span className="flex items-center gap-1.5 text-rose-700">
                      <SearchX className="h-4 w-4" />
                      Não Retornaram (Demanda Reprimida)
                    </span>
                  }
                  actions={<Badge color="warning">{analytics?.kpis.searchesWithoutResults ?? 0}</Badge>}
                >
                  {(analytics?.notFoundSearches ?? []).length === 0 ? (
                    <p className="text-xs text-gray-500">
                      Excelente! Nenhuma busca sem retorno registrada no período.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {analytics!.notFoundSearches.map((s) => (
                        <div
                          key={s.term}
                          className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50/60 px-3 py-2 text-xs"
                        >
                          <span className="font-semibold text-rose-950">{s.term}</span>
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 font-bold text-rose-700">
                            {s.withoutResults}x sem resultado
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              {/* Atividade por Hora (Programação de Anúncios) + Avaliação dos Visitantes */}
              <div className="grid gap-4 lg:grid-cols-2">
                <Card title="Atividade por Hora (Melhores Horários para Anúncios)">
                  <div className="flex h-44 items-end gap-1 pt-4">
                    {(analytics?.demandIntelligence.hourlyActivity ?? []).map((h) => {
                      const total = h.accesses + h.searches + h.routes;
                      const pct = Math.max(4, Math.round((total / maxHourEvents) * 100));
                      return (
                        <div
                          key={h.hour}
                          className="group flex flex-1 flex-col items-center justify-end gap-1"
                          title={`${String(h.hour).padStart(2, "0")}h: ${h.accesses} acessos, ${h.searches} buscas, ${h.routes} rotas`}
                        >
                          <div
                            className="w-full rounded-t bg-brand-500/85 transition-all group-hover:bg-brand-600"
                            style={{ height: `${total > 0 ? pct : 3}%`, opacity: total > 0 ? 1 : 0.2 }}
                          />
                          {h.hour % 3 === 0 && (
                            <span className="text-[10px] text-gray-400">{String(h.hour).padStart(2, "0")}h</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {(analytics?.demandIntelligence.topCategories ?? []).length > 0 && (
                    <div className="mt-4 border-t border-gray-100 pt-3 dark:border-gray-800">
                      <p className="mb-2 text-xs font-semibold text-gray-500">Segmentos mais demandados</p>
                      <div className="flex flex-wrap gap-1.5">
                        {analytics!.demandIntelligence.topCategories.map((c) => (
                          <Badge key={c.category} color="blue">
                            {c.category}: {c.count}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </Card>

                <Card title="Avaliação da Qualidade do Atendimento (Visitantes)">
                  <div className="space-y-2.5">
                    {(analytics?.ratingDistribution ?? []).map((row) => (
                      <div key={row.stars} className="flex items-center gap-3 text-xs">
                        <span className="w-10 font-bold text-amber-500">{row.stars} ★</span>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                          <div
                            className="h-full rounded-full bg-amber-400"
                            style={{ width: `${row.percentage}%` }}
                          />
                        </div>
                        <span className="w-16 text-right text-gray-500">
                          {row.count} ({row.percentage}%)
                        </span>
                      </div>
                    ))}
                  </div>

                  {(analytics?.topFeedbackTags ?? []).length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-1.5 border-t border-gray-100 pt-3 dark:border-gray-800">
                      {analytics!.topFeedbackTags.map((t) => (
                        <Badge key={t.tag} color="success">
                          {t.tag} ({t.count})
                        </Badge>
                      ))}
                    </div>
                  )}

                  {(analytics?.recentFeedback ?? []).length > 0 && (
                    <div className="mt-4 max-h-40 space-y-2 overflow-y-auto border-t border-gray-100 pt-3 dark:border-gray-800">
                      {analytics!.recentFeedback.slice(0, 5).map((fb) => (
                        <div key={fb.id} className="rounded-lg bg-gray-50 p-2.5 text-xs dark:bg-gray-800/50">
                          <div className="flex items-center justify-between">
                            <strong className="text-gray-800 dark:text-gray-200">{fb.totemName}</strong>
                            <span className="font-bold text-amber-500">{"★".repeat(fb.rating)}</span>
                          </div>
                          {fb.comment && <p className="mt-1 text-gray-600 dark:text-gray-300">“{fb.comment}”</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>

              {/* Desempenho Individual por Totem */}
              <Card title="Desempenho por Totem (ID, Acessos, Inatividade, Buscas e Avaliação)">
                {(analytics?.totemMetrics ?? []).length === 0 ? (
                  <p className="text-xs text-gray-500">Nenhum totem cadastrado ainda.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-gray-200 text-gray-500 dark:border-gray-800">
                          <th className="py-2 pr-3">Totem &amp; ID</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 pr-3">Acessos</th>
                          <th className="py-2 pr-3">Inatividade</th>
                          <th className="py-2 pr-3">Buscas (Info / Sem Info)</th>
                          <th className="py-2 pr-3">Rotas</th>
                          <th className="py-2 pr-3">Avaliação</th>
                          <th className="py-2">Anúncios Prog.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                        {analytics!.totemMetrics.map((m) => {
                          const st = STATUS_META[(m.status as TotemStatus) ?? "online"] ?? STATUS_META.online;
                          return (
                            <tr key={m.id}>
                              <td className="py-2.5 pr-3">
                                <div className="font-semibold text-gray-900 dark:text-white">
                                  {m.name}{" "}
                                  <code className="rounded bg-gray-100 px-1 py-0.5 text-[10px] font-normal text-gray-600">
                                    {m.code}
                                  </code>
                                </div>
                                <div className="font-mono text-[10px] text-gray-400">ID: {m.id}</div>
                              </td>
                              <td className="py-2.5 pr-3">
                                <Badge color={st.color}>{st.label}</Badge>
                              </td>
                              <td className="py-2.5 pr-3 font-bold">{m.accesses}</td>
                              <td className="py-2.5 pr-3">{formatDuration(m.totalIdleSeconds)}</td>
                              <td className="py-2.5 pr-3">
                                <span className="font-semibold text-emerald-600">{m.searchesWithResults}</span> /{" "}
                                <span className="font-semibold text-rose-600">{m.searchesWithoutResults}</span>
                              </td>
                              <td className="py-2.5 pr-3">{m.routes}</td>
                              <td className="py-2.5 pr-3">
                                {m.ratingsCount > 0 ? (
                                  <span className="font-semibold text-amber-600">
                                    {m.avgRating} ★ ({m.ratingsCount})
                                  </span>
                                ) : (
                                  <span className="text-gray-400">—</span>
                                )}
                              </td>
                              <td className="py-2.5">{m.adScheduleCount} slot(s)</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* ABA 2: GESTÃO COMPLETA DOS TOTENS (CADASTRO, LINK COM ID, AGENDA) */}
      {/* ================================================================= */}
      {activeTab === "totems" && (
        <div className="space-y-4">
          {totems.length === 0 ? (
            <Empty icon="🖥️">
              Nenhum totem cadastrado neste empreendimento. Clique em <strong>Novo Totem</strong> para criar e gerar o link com ID do totem.
            </Empty>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {totems.map((t) => {
                const linkedNode = t.node_id ? nodeById.get(t.node_id) : null;
                const floorName = linkedNode ? floorById.get(linkedNode.floor_id)?.name : null;
                const statusInfo = STATUS_META[t.status] ?? STATUS_META.online;
                const originParam = linkedNode?.qr_slug || t.code;
                const totemUrl = `${originBase}/lp/${encodeURIComponent(activeSiteSlug)}/mapa?totem_id=${encodeURIComponent(t.id)}&totem=${encodeURIComponent(t.code)}&origem=${encodeURIComponent(originParam)}&modo=totem`;
                const mobileQrUrl = `${originBase}/lp/${encodeURIComponent(activeSiteSlug)}/mapa?totem_id=${encodeURIComponent(t.id)}&origem=${encodeURIComponent(originParam)}`;
                const scheduleCount = (t.ad_schedule ?? []).length;
                const totalAdvertisers = t.ad_item_ids.length + t.ad_advertisers.length + scheduleCount;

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
                      <div className="flex gap-3">
                        {t.image_url ? (
                          <img
                            src={t.image_url}
                            alt={t.name}
                            className="h-20 w-20 shrink-0 rounded-xl border border-gray-200 object-cover"
                          />
                        ) : (
                          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-dashed border-gray-300 bg-gray-50 text-gray-400">
                            <ImageIcon className="h-6 w-6" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1 text-xs text-gray-600">
                          <div className="flex items-center gap-1.5">
                            <strong className="text-gray-700">ID:</strong>
                            <code className="truncate rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[11px] text-gray-700">
                              {t.id}
                            </code>
                            <button
                              type="button"
                              onClick={() => copyText(t.id, "ID do totem")}
                              className="cursor-pointer text-brand-600 hover:text-brand-700"
                              title="Copiar ID do totem"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <p>
                            <strong>Localização:</strong> {t.location_description || "Não informada"}
                            {floorName ? ` · ${floorName}` : ""}
                          </p>
                          <p className="flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-gray-400" />
                            <strong>Data:</strong> {t.active_date || t.created_at?.slice(0, 10) || "—"}
                          </p>
                          {t.description && <p className="text-gray-500">{t.description}</p>}
                        </div>
                      </div>

                      <div className="grid gap-2 rounded-xl bg-gray-50 p-3 text-xs sm:grid-cols-2 dark:bg-gray-800/40">
                        <div>
                          <p className="font-semibold text-gray-700">Tela Ociosa</p>
                          <p className="text-gray-500">
                            Após {t.idle_timeout_seconds}s · {ANIMATION_LABELS[t.idle_animation]}
                          </p>
                        </div>
                        <div>
                          <p className="font-semibold text-gray-700">Programação de Anúncios</p>
                          <p className="text-gray-500">
                            {t.ads_enabled
                              ? `${scheduleCount} programado(s) · ${totalAdvertisers} anúncio(s) totais`
                              : "Publicidade desativada"}
                          </p>
                        </div>
                      </div>

                      {/* Link oficial do Totem com totem_id */}
                      <div className="rounded-xl border border-brand-200/70 bg-brand-50/40 p-2.5 text-[11px]">
                        <div className="mb-1 flex items-center justify-between">
                          <span className="font-bold text-brand-800">Link do Totem (envia totem_id na URL)</span>
                          <button
                            type="button"
                            onClick={() => copyText(totemUrl, "Link do totem")}
                            className="inline-flex cursor-pointer items-center gap-1 font-semibold text-brand-700 hover:underline"
                          >
                            <Copy className="h-3 w-3" /> Copiar Link
                          </button>
                        </div>
                        <p className="truncate font-mono text-gray-600" title={totemUrl}>
                          {totemUrl}
                        </p>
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
        </div>
      )}

      {/* MODAL DE CADASTRO / EDIÇÃO COMPLETA DE TOTEM */}
      <Modal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.id ? `Editar Totem · ${modal.code}` : "Cadastrar Novo Totem"}
        wide
        footer={
          <>
            <Btn variant="outline" onClick={() => setModal(null)}>
              Cancelar
            </Btn>
            <Btn onClick={saveTotem} disabled={uploading}>
              <CheckCircle2 className="h-4 w-4" />
              Salvar Totem
            </Btn>
          </>
        }
      >
        {modal && (
          <div className="space-y-5">
            {/* 1. Identificação, Imagem, Status & Data */}
            <section className="space-y-3">
              <h4 className="text-xs font-bold tracking-wider text-gray-400 uppercase">
                1. Identificação, Imagem, Status e Data
              </h4>
              {modal.id && (
                <div className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-xs">
                  <span>
                    <strong>ID do Totem:</strong> <code className="font-mono">{modal.id}</code>
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(modal.id!, "ID do totem")}
                    className="inline-flex cursor-pointer items-center gap-1 font-semibold text-brand-600"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copiar
                  </button>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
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
                    <option value="online">🟢 Ligado (Online)</option>
                    <option value="offline">⚫ Desligado (Offline)</option>
                    <option value="maintenance">🟡 Em Manutenção</option>
                  </select>
                </div>
                <div>
                  <Label>Data de Instalação / Ativação</Label>
                  <input
                    type="date"
                    value={modal.active_date ?? ""}
                    onChange={(e) => setModal({ ...modal, active_date: e.target.value })}
                    className={inputCls}
                  />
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
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Foto / Imagem do Totem</Label>
                  <div className="flex gap-2">
                    <input
                      value={modal.image_url ?? ""}
                      onChange={(e) => setModal({ ...modal, image_url: e.target.value })}
                      placeholder="https://... ou envie uma imagem"
                      className={inputCls}
                    />
                    <label className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-gray-300 px-3 text-xs hover:bg-gray-50">
                      <Upload className="h-4 w-4" />
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const url = await uploadMedia(f);
                          setModal((prev) => (prev ? { ...prev, image_url: url } : prev));
                        }}
                      />
                    </label>
                  </div>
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
                  <Label>Localização Física / Informações</Label>
                  <input
                    value={modal.location_description ?? ""}
                    onChange={(e) => setModal({ ...modal, location_description: e.target.value })}
                    placeholder="Ex: 2º Piso, próximo à escada rolante central"
                    className={inputCls}
                  />
                </div>
                <div>
                  <Label>Observações Técnicas</Label>
                  <input
                    value={modal.description ?? ""}
                    onChange={(e) => setModal({ ...modal, description: e.target.value })}
                    placeholder="Ex: Totem 55&quot; touch capacitivo"
                    className={inputCls}
                  />
                </div>
              </div>
            </section>

            {/* 2. Programação de Anúncios (Agenda por Dia/Horário) */}
            <section className="space-y-3 border-t border-gray-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold tracking-wider text-gray-400 uppercase">
                  2. Programação de Anúncios (Grade por Dia e Horário)
                </h4>
                <Toggle
                  checked={Boolean(modal.ads_enabled)}
                  onChange={(v) => setModal({ ...modal, ads_enabled: v })}
                  label="Publicidade ativa"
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
                      <Label>Tempo de rotação padrão (seg)</Label>
                      <input
                        type="number"
                        min={3}
                        value={modal.ad_rotation_seconds ?? 10}
                        onChange={(e) => setModal({ ...modal, ad_rotation_seconds: Number(e.target.value) || 10 })}
                        className={inputCls}
                      />
                    </div>
                  </div>

                  {/* Grade programada (ad_schedule) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label>Grade Programada de Anúncios</Label>
                      <Btn
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const newSlot: TotemAdScheduleSlot = {
                            id: `slot-${Date.now()}`,
                            title: "",
                            advertiser_name: "",
                            media_url: "",
                            cta_label: "Ver loja no mapa",
                            store_id: null,
                            days_of_week: [0, 1, 2, 3, 4, 5, 6],
                            start_time: "08:00",
                            end_time: "22:00",
                            start_date: null,
                            end_date: null,
                            duration_seconds: 10,
                            active: true,
                          };
                          setModal({
                            ...modal,
                            ad_schedule: [...(modal.ad_schedule ?? []), newSlot],
                          });
                        }}
                      >
                        ＋ Novo Horário de Anúncio
                      </Btn>
                    </div>

                    {(modal.ad_schedule ?? []).length === 0 ? (
                      <p className="text-xs text-gray-500">
                        Nenhuma programação cadastrada. Adicione horários para exibir anúncios específicos por faixa de hora e dias da semana.
                      </p>
                    ) : (
                      (modal.ad_schedule ?? []).map((slot, idx) => (
                        <div key={slot.id || idx} className="space-y-2.5 rounded-xl border border-gray-200 bg-white p-3">
                          <div className="grid gap-2 sm:grid-cols-2">
                            <input
                              value={slot.advertiser_name ?? ""}
                              onChange={(e) => {
                                const arr = [...(modal.ad_schedule ?? [])];
                                arr[idx] = { ...slot, advertiser_name: e.target.value };
                                setModal({ ...modal, ad_schedule: arr });
                              }}
                              placeholder="Anunciante (Ex: Cinemark)"
                              className={inputCls}
                            />
                            <input
                              value={slot.title}
                              onChange={(e) => {
                                const arr = [...(modal.ad_schedule ?? [])];
                                arr[idx] = { ...slot, title: e.target.value };
                                setModal({ ...modal, ad_schedule: arr });
                              }}
                              placeholder="Título da campanha / oferta"
                              className={inputCls}
                            />
                          </div>

                          <div className="grid gap-2 sm:grid-cols-3">
                            <div className="flex gap-1 sm:col-span-2">
                              <input
                                value={slot.media_url ?? ""}
                                onChange={(e) => {
                                  const arr = [...(modal.ad_schedule ?? [])];
                                  arr[idx] = { ...slot, media_url: e.target.value };
                                  setModal({ ...modal, ad_schedule: arr });
                                }}
                                placeholder="URL da imagem/banner do anúncio"
                                className={inputCls}
                              />
                              <label className="inline-flex h-10 cursor-pointer items-center rounded-lg border border-gray-300 px-2.5 text-xs">
                                <Upload className="h-4 w-4" />
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={async (e) => {
                                    const f = e.target.files?.[0];
                                    if (!f) return;
                                    const url = await uploadMedia(f);
                                    const arr = [...(modal.ad_schedule ?? [])];
                                    arr[idx] = { ...slot, media_url: url };
                                    setModal({ ...modal, ad_schedule: arr });
                                  }}
                                />
                              </label>
                            </div>
                            <select
                              value={slot.store_id ?? ""}
                              onChange={(e) => {
                                const arr = [...(modal.ad_schedule ?? [])];
                                arr[idx] = { ...slot, store_id: e.target.value || null };
                                setModal({ ...modal, ad_schedule: arr });
                              }}
                              className={inputCls}
                            >
                              <option value="">Vincular loja...</option>
                              {stores.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="grid gap-2 sm:grid-cols-4">
                            <div>
                              <Label>Início</Label>
                              <input
                                type="time"
                                value={slot.start_time}
                                onChange={(e) => {
                                  const arr = [...(modal.ad_schedule ?? [])];
                                  arr[idx] = { ...slot, start_time: e.target.value };
                                  setModal({ ...modal, ad_schedule: arr });
                                }}
                                className={inputCls}
                              />
                            </div>
                            <div>
                              <Label>Fim</Label>
                              <input
                                type="time"
                                value={slot.end_time}
                                onChange={(e) => {
                                  const arr = [...(modal.ad_schedule ?? [])];
                                  arr[idx] = { ...slot, end_time: e.target.value };
                                  setModal({ ...modal, ad_schedule: arr });
                                }}
                                className={inputCls}
                              />
                            </div>
                            <div>
                              <Label>Data Início</Label>
                              <input
                                type="date"
                                value={slot.start_date ?? ""}
                                onChange={(e) => {
                                  const arr = [...(modal.ad_schedule ?? [])];
                                  arr[idx] = { ...slot, start_date: e.target.value || null };
                                  setModal({ ...modal, ad_schedule: arr });
                                }}
                                className={inputCls}
                              />
                            </div>
                            <div>
                              <Label>Data Fim</Label>
                              <input
                                type="date"
                                value={slot.end_date ?? ""}
                                onChange={(e) => {
                                  const arr = [...(modal.ad_schedule ?? [])];
                                  arr[idx] = { ...slot, end_date: e.target.value || null };
                                  setModal({ ...modal, ad_schedule: arr });
                                }}
                                className={inputCls}
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-1">
                              {WEEKDAYS.map((wd) => {
                                const on = (slot.days_of_week ?? []).includes(wd.d);
                                return (
                                  <button
                                    key={wd.d}
                                    type="button"
                                    onClick={() => {
                                      const prev = slot.days_of_week ?? [];
                                      const next = on ? prev.filter((x) => x !== wd.d) : [...prev, wd.d].sort();
                                      const arr = [...(modal.ad_schedule ?? [])];
                                      arr[idx] = { ...slot, days_of_week: next };
                                      setModal({ ...modal, ad_schedule: arr });
                                    }}
                                    className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-semibold ${
                                      on ? "bg-brand-500 text-white" : "bg-gray-100 text-gray-500"
                                    }`}
                                  >
                                    {wd.label}
                                  </button>
                                );
                              })}
                            </div>
                            <div className="flex items-center gap-3">
                              <Toggle
                                checked={slot.active !== false}
                                onChange={(v) => {
                                  const arr = [...(modal.ad_schedule ?? [])];
                                  arr[idx] = { ...slot, active: v };
                                  setModal({ ...modal, ad_schedule: arr });
                                }}
                                label="Ativo"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const arr = (modal.ad_schedule ?? []).filter((_, i) => i !== idx);
                                  setModal({ ...modal, ad_schedule: arr });
                                }}
                                className="cursor-pointer text-xs font-medium text-red-600 hover:underline"
                              >
                                Remover
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Seleção de anúncios já existentes no CMS */}
                  {cmsAds.length > 0 && (
                    <div>
                      <Label>Anúncios do Módulo Publicidade (CMS)</Label>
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
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 3. Tela Ociosa e Animação */}
            <section className="space-y-3 border-t border-gray-100 pt-4">
              <h4 className="text-xs font-bold tracking-wider text-gray-400 uppercase">
                3. Tela Ociosa &amp; Inatividade (Screensaver)
              </h4>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Tempo para entrar em inatividade (segundos)</Label>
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
                  <Label>Mídia de Descanso (Opcional)</Label>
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

            {/* 4. Destaques do Totem */}
            <section className="space-y-3 border-t border-gray-100 pt-4">
              <div className="flex items-center justify-between">
                <h4 className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-gray-400 uppercase">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  4. Destaques Rápidos no Totem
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
