"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Accessibility,
  Clock,
  Compass,
  Filter,
  Footprints,
  MapPin,
  MessageCircle,
  Navigation,
  Search,
  Smartphone,
  Sparkles,
  Store,
  X,
} from "lucide-react";
import { filterWayfindingStores, findShortestPath } from "@/lib/wayfinding/engine";
import type {
  PublicWayfindingPayload,
  TotemAdvertiserSlide,
  WayfindingNode,
  WayfindingStore,
} from "@/lib/wayfinding/types";
import { QrCodePreview } from "./QrCodeCanvas";
import { WayfindingRouteMiniMap } from "./WayfindingRouteMiniMap";

interface Props {
  payload: PublicWayfindingPayload;
  initialOriginSlug?: string | null;
  initialTotemCode?: string | null;
  initialDestinationStoreId?: string | null;
  initialSearch?: string | null;
  embedded?: boolean;
  deviceType: "totem" | "mobile";
}

function cleanPhoneForWa(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  return digits.startsWith("55") ? digits : `55${digits}`;
}

export function PublicWayfindingDirectory({
  payload,
  initialOriginSlug,
  initialTotemCode,
  initialDestinationStoreId,
  initialSearch,
  embedded = false,
  deviceType,
}: Props) {
  const { brand, floors, nodes, edges, stores, totems, resolvedAds } = payload;

  const floorById = useMemo(() => new Map(floors.map((f) => [f.id, f])), [floors]);
  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // Identifica totem ativo (caso device=totem ou ?totem=CODE ou ?origem=slug vinculado ao totem)
  const activeTotem = useMemo(() => {
    if (initialTotemCode) {
      const hit = totems.find((t) => t.code.toLowerCase() === initialTotemCode.trim().toLowerCase());
      if (hit) return hit;
    }
    if (initialOriginSlug) {
      const originNd = nodes.find(
        (n) =>
          n.qr_slug?.toLowerCase() === initialOriginSlug.trim().toLowerCase() ||
          n.id === initialOriginSlug,
      );
      if (originNd) {
        const linked = totems.find((t) => t.node_id === originNd.id);
        if (linked) return linked;
      }
    }
    if (deviceType === "totem") {
      return totems.find((t) => t.status === "online") ?? totems[0] ?? null;
    }
    return null;
  }, [totems, nodes, initialTotemCode, initialOriginSlug, deviceType]);

  // Resolve nó de origem inicial
  const initialOriginNodeId = useMemo(() => {
    if (initialOriginSlug) {
      const clean = initialOriginSlug.trim().toLowerCase();
      const bySlug = nodes.find((n) => n.qr_slug?.toLowerCase() === clean || n.id === initialOriginSlug);
      if (bySlug) return bySlug.id;
    }
    if (activeTotem?.node_id && nodeById.has(activeTotem.node_id)) {
      return activeTotem.node_id;
    }
    if (deviceType === "totem") {
      return nodes.find((n) => n.node_type === "totem")?.id ?? null;
    }
    return null;
  }, [initialOriginSlug, activeTotem, nodeById, nodes, deviceType]);

  const [originNodeId, setOriginNodeId] = useState<string | null>(initialOriginNodeId);
  const [showOriginPicker, setShowOriginPicker] = useState(false);
  const [brandLogoFailed, setBrandLogoFailed] = useState(false);
  const [failedStoreImages, setFailedStoreImages] = useState<Record<string, true>>({});

  // Busca & Filtros (visual BH Shopping)
  const [search, setSearch] = useState(() => initialSearch?.trim() || "");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [floorFilter, setFloorFilter] = useState<string>("all");
  const [onlyFeatured, setOnlyFeatured] = useState(false);

  // Modal da Loja + Rota
  const [selectedStore, setSelectedStore] = useState<WayfindingStore | null>(() => {
    if (initialDestinationStoreId) {
      return stores.find((s) => s.id === initialDestinationStoreId) ?? null;
    }
    if (initialSearch?.trim()) {
      const qNorm = initialSearch.trim().toLowerCase();
      const exact = stores.find((s) => s.name.trim().toLowerCase() === qNorm);
      if (exact) return exact;
    }
    return null;
  });
  const [requireAccessible, setRequireAccessible] = useState(false);
  const [modalMapTab, setModalMapTab] = useState<"route" | "3d">(() => (brand.map3dUrl ? "3d" : "route"));

  useEffect(() => {
    if (selectedStore) {
      setModalMapTab(brand.map3dUrl && !originNodeId ? "3d" : "route");
    }
  }, [selectedStore, brand.map3dUrl, originNodeId]);

  // Modo Totem: Screensaver / Ociosidade & Carrossel de Anunciantes
  const [isIdle, setIsIdle] = useState(false);
  const [adSlideIndex, setAdSlideIndex] = useState(0);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Slides de publicidade resolvidos para o totem (anunciantes exclusivos + anúncios do CMS)
  const totemAdSlides = useMemo<TotemAdvertiserSlide[]>(() => {
    if (!activeTotem || !activeTotem.ads_enabled) return [];
    const selectedCmsAds =
      activeTotem.ad_item_ids.length > 0
        ? resolvedAds.filter((a) => a.id && activeTotem.ad_item_ids.includes(a.id))
        : resolvedAds;
    return [...(activeTotem.ad_advertisers ?? []), ...selectedCmsAds];
  }, [activeTotem, resolvedAds]);

  // Timer de ociosidade (exclusivo modo Totem)
  const resetIdleTimer = useCallback(() => {
    if (deviceType !== "totem") return;
    setIsIdle(false);
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    const timeoutMs = Math.max(15, activeTotem?.idle_timeout_seconds ?? 60) * 1000;
    idleTimerRef.current = setTimeout(() => {
      setSelectedStore(null);
      setSearch("");
      setSelectedCategory("all");
      setFloorFilter("all");
      setIsIdle(true);
    }, timeoutMs);
  }, [deviceType, activeTotem?.idle_timeout_seconds]);

  useEffect(() => {
    if (deviceType !== "totem") return;
    resetIdleTimer();
    const events = ["pointerdown", "keydown", "touchstart", "wheel"];
    events.forEach((ev) => window.addEventListener(ev, resetIdleTimer, { passive: true }));
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetIdleTimer));
    };
  }, [deviceType, resetIdleTimer]);

  // Rotação automática dos anunciantes
  useEffect(() => {
    if (totemAdSlides.length <= 1) return;
    const ms = Math.max(3, activeTotem?.ad_rotation_seconds ?? 10) * 1000;
    const timer = setInterval(() => {
      setAdSlideIndex((prev) => (prev + 1) % totemAdSlides.length);
    }, ms);
    return () => clearInterval(timer);
  }, [totemAdSlides.length, activeTotem?.ad_rotation_seconds]);

  // Categorias únicas ordenadas (estilo BH Shopping)
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const st of stores) {
      if (st.category?.trim()) set.add(st.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [stores]);

  // Pontos de referência selecionáveis quando visitante no celular não escaneou QR Code
  const quickOriginOptions = useMemo(() => {
    const priorityTypes = new Set(["totem", "entrance", "qr_point"]);
    const primary = nodes.filter((n) => priorityTypes.has(n.node_type));
    const anchorStores = nodes.filter((n) => n.node_type === "store").slice(0, 6);
    return [...primary, ...anchorStores];
  }, [nodes]);

  // Lojas filtradas em tempo real
  const filteredStores = useMemo(
    () =>
      filterWayfindingStores(stores, search, {
        category: selectedCategory,
        floorId: floorFilter,
        onlyFeatured,
      }),
    [stores, search, selectedCategory, floorFilter, onlyFeatured],
  );

  // Envio assíncrono de telemetria (nunca trava UI)
  const logEvent = useCallback(
    (data: {
      search_term?: string;
      matched_store_id?: string | null;
      results_count?: number;
      route_generated?: boolean;
      is_accessible_route?: boolean;
    }) => {
      fetch(`/api/public/wayfinding/${encodeURIComponent(brand.slug)}/log`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enterprise_id: brand.enterpriseId,
          origin_node_id: originNodeId,
          device_type: deviceType,
          ...data,
        }),
      }).catch(() => {});
    },
    [brand.slug, brand.enterpriseId, originNodeId, deviceType],
  );

  // Debounce de 800ms para gravar buscas em crmv2_map_search_logs (captura Demanda Reprimida)
  const lastLoggedTermRef = useRef("");
  useEffect(() => {
    const clean = search.trim();
    if (clean.length < 2 || clean === lastLoggedTermRef.current) return;
    const timer = setTimeout(() => {
      lastLoggedTermRef.current = clean;
      logEvent({
        search_term: clean,
        results_count: filteredStores.length,
        matched_store_id: filteredStores.length === 1 ? filteredStores[0].id : null,
        route_generated: false,
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [search, filteredStores, logEvent]);

  // Cálculo instantâneo de rota (100% client-side, 0 API calls!)
  const activeRoute = useMemo(() => {
    if (!selectedStore?.node_id || !originNodeId) return null;
    return findShortestPath({ floors, nodes, edges }, originNodeId, selectedStore.node_id, {
      requireAccessible,
      destinationName: selectedStore.name,
    });
  }, [selectedStore, originNodeId, floors, nodes, edges, requireAccessible]);

  // Registra evento de rota gerada quando abre loja ou alterna acessibilidade
  useEffect(() => {
    if (!selectedStore || !activeRoute?.found) return;
    logEvent({
      search_term: search.trim() || selectedStore.name,
      matched_store_id: selectedStore.id,
      results_count: 1,
      route_generated: true,
      is_accessible_route: requireAccessible,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStore?.id, requireAccessible, originNodeId]);

  // Distância rápida em metros para exibir nos cards quando origem está definida
  const distanceByStoreId = useMemo(() => {
    const map = new Map<string, { meters: number; label: string }>();
    if (!originNodeId) return map;
    for (const st of filteredStores) {
      if (!st.node_id) continue;
      const r = findShortestPath({ floors, nodes, edges }, originNodeId, st.node_id, {
        requireAccessible,
      });
      if (r.found) {
        map.set(st.id, { meters: Math.round(r.totalDistanceMeters), label: r.estimatedWalkLabel });
      }
    }
    return map;
  }, [filteredStores, originNodeId, floors, nodes, edges, requireAccessible]);

  const originNode = originNodeId ? nodeById.get(originNodeId) ?? null : null;
  const originSlugForTransfer = originNode?.qr_slug || originNode?.id || "";
  const originBase =
    typeof window !== "undefined" ? window.location.origin : "https://app.nexusia.work";

  const handoffMobileUrl =
    selectedStore && originSlugForTransfer
      ? `${originBase}/mapa/${encodeURIComponent(brand.slug)}?origem=${encodeURIComponent(originSlugForTransfer)}&destino=${encodeURIComponent(selectedStore.id)}&device=mobile`
      : selectedStore
        ? `${originBase}/mapa/${encodeURIComponent(brand.slug)}?destino=${encodeURIComponent(selectedStore.id)}&device=mobile`
        : "";

  // Tela de Manutenção / Totem Desligado
  if (deviceType === "totem" && activeTotem && activeTotem.status !== "online") {
    const fallbackUrl = `${originBase}/diretorio/${encodeURIComponent(brand.slug)}${originSlugForTransfer ? `?origem=${encodeURIComponent(originSlugForTransfer)}&device=mobile` : ""}`;
    return (
      <div
        className="flex min-h-screen flex-col items-center justify-center p-8 text-center text-white"
        style={{ backgroundColor: brand.primaryColor }}
      >
        <div className="max-w-md space-y-5 rounded-3xl bg-white/10 p-8 backdrop-blur-md">
          {brand.logoUrl && (
            <img src={brand.logoUrl} alt={brand.name} className="mx-auto h-12 object-contain" />
          )}
          <h1 className="text-2xl font-bold">{brand.name}</h1>
          <p className="text-sm text-white/85">
            {activeTotem.status === "maintenance"
              ? "Este totem está em manutenção momentânea. Escaneie o QR Code abaixo para continuar buscando lojas e traçando rotas pelo seu celular."
              : "Este totem está temporariamente desligado. Use o QR Code abaixo no seu celular."}
          </p>
          <div className="flex justify-center">
            <QrCodePreview url={fallbackUrl} size={190} />
          </div>
          <p className="text-xs text-white/70">Código do Totem: {activeTotem.code}</p>
        </div>
      </div>
    );
  }

  const currentAd = totemAdSlides[adSlideIndex] ?? null;

  return (
    <div className="min-h-screen bg-[#f8f9fb] text-slate-900">
      {/* TELA OCIOSA / SCREENSAVER ANIMADO (MODO TOTEM) */}
      {deviceType === "totem" && isIdle && (
        <div
          onClick={() => resetIdleTimer()}
          className="fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-between overflow-hidden p-10 text-center text-white"
          style={{
            background: `linear-gradient(135deg, ${brand.primaryColor}, ${brand.accentColor})`,
          }}
        >
          {currentAd?.media_url || activeTotem?.idle_media_url ? (
            <img
              src={currentAd?.media_url || activeTotem?.idle_media_url || ""}
              alt={currentAd?.title || brand.name}
              className={`pointer-events-none absolute inset-0 h-full w-full object-cover opacity-45 transition-all duration-1000 ${
                activeTotem?.idle_animation === "ken_burns" ? "scale-105" : ""
              }`}
            />
          ) : null}

          <div className="relative z-10 flex w-full max-w-4xl items-center justify-between">
            {brand.logoUrl ? (
              <img src={brand.logoUrl} alt={brand.name} className="h-12 object-contain brightness-0 invert" />
            ) : (
              <span className="text-2xl font-extrabold tracking-tight">{brand.name}</span>
            )}
            {currentAd && (
              <span className="rounded-full bg-white/20 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider backdrop-blur">
                Patrocinado · {currentAd.advertiser_name}
              </span>
            )}
          </div>

          <div className="relative z-10 max-w-2xl space-y-4">
            {currentAd ? (
              <>
                <p className="text-sm font-semibold uppercase tracking-widest text-white/80">
                  {currentAd.advertiser_name}
                </p>
                <h2 className="text-4xl font-extrabold leading-tight sm:text-5xl">{currentAd.title}</h2>
                {currentAd.subtitle && <p className="text-lg text-white/90">{currentAd.subtitle}</p>}
              </>
            ) : (
              <>
                <h2 className="text-4xl font-extrabold leading-tight sm:text-5xl">
                  {activeTotem?.idle_headline || `Bem-vindo ao ${brand.name}`}
                </h2>
                <p className="text-lg text-white/90">
                  Encontre lojas, gastronomia, serviços e a menor rota pelo shopping.
                </p>
              </>
            )}
          </div>

          <div className="relative z-10">
            <span className="inline-flex animate-pulse items-center gap-3 rounded-full bg-white px-8 py-4 text-lg font-bold text-slate-900 shadow-2xl">
              👆 Toque na tela para começar
            </span>
          </div>
        </div>
      )}

      {/* CABEÇALHO COM IDENTIDADE DO SHOPPING */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className={`mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 sm:px-6 ${embedded ? "py-2.5" : "py-3.5"}`}>
          <div className="flex items-center gap-3">
            {brand.logoUrl && !brandLogoFailed ? (
              <img
                src={brand.logoUrl}
                alt={brand.name}
                onError={() => setBrandLogoFailed(true)}
                className="h-9 max-w-[150px] object-contain"
              />
            ) : (
              <span
                className="flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-xs"
                style={{ backgroundColor: brand.primaryColor }}
              >
                <Store className="h-5 w-5" />
              </span>
            )}
            <div>
              <p className="text-base font-bold leading-tight text-slate-900">{brand.name}</p>
              <p className="text-xs text-slate-500">
                Diretório de Lojas &amp; Rotas {deviceType === "totem" ? "· Modo Totem" : ""}
              </p>
            </div>
          </div>

          {/* Indicador de Localização Atual ("Você está aqui") */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowOriginPicker((v) => !v)}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition ${
                originNode
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  : "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              {originNode ? (
                <span>
                  Você está em: <strong>{originNode.label}</strong>
                </span>
              ) : (
                <span>Informar onde estou no shopping</span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* BANNER PUBLICITÁRIO DO TOTEM (quando formato = split_banner) */}
      {deviceType === "totem" && activeTotem?.ads_enabled && activeTotem.ad_display_format === "split_banner" && currentAd && (
        <div
          className="border-b border-slate-200 text-white"
          style={{ background: `linear-gradient(90deg, ${brand.primaryColor}, ${brand.accentColor})` }}
        >
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              {currentAd.media_url && (
                <img
                  src={currentAd.media_url}
                  alt={currentAd.title}
                  className="h-12 w-20 rounded-lg object-cover shadow-xs"
                />
              )}
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-white/80">
                  Destaque · {currentAd.advertiser_name}
                </span>
                <p className="text-sm font-bold">{currentAd.title}</p>
              </div>
            </div>
            {currentAd.store_id && (
              <button
                type="button"
                onClick={() => {
                  const st = stores.find((s) => s.id === currentAd.store_id);
                  if (st) setSelectedStore(st);
                }}
                className="cursor-pointer rounded-full bg-white px-4 py-1.5 text-xs font-bold text-slate-900 shadow-xs"
              >
                {currentAd.cta_label || "Traçar rota →"}
              </button>
            )}
          </div>
        </div>
      )}

      {/* SELETOR RÁPIDO DE ORIGEM (1 CLIQUE PARA CELULAR SEM QR CODE) */}
      {(!originNode || showOriginPicker) && quickOriginOptions.length > 0 && (
        <div className="border-b border-slate-200 bg-white">
          <div className="mx-auto max-w-7xl px-4 py-3.5 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-700">
                📍 Perto de qual entrada, praça ou loja você está agora?{" "}
                <span className="font-normal text-slate-500">
                  (Toque em 1 ponto para traçarmos a menor rota)
                </span>
              </p>
              {originNode && (
                <button
                  type="button"
                  onClick={() => setShowOriginPicker(false)}
                  className="cursor-pointer text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Fechar
                </button>
              )}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {quickOriginOptions.map((n: WayfindingNode) => {
                const isSelected = originNodeId === n.id;
                const fl = floorById.get(n.floor_id)?.name;
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      setOriginNodeId(n.id);
                      setShowOriginPicker(false);
                    }}
                    style={isSelected ? { backgroundColor: brand.primaryColor, color: "#fff" } : undefined}
                    className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                      isSelected
                        ? "shadow-xs"
                        : "border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    {n.label}
                    {fl ? <span className="ml-1 opacity-70">· {fl}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* CONTEÚDO PRINCIPAL — VISUAL ESTILO BH SHOPPING */}
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {/* Destaques do Totem (quando configurados) */}
        {deviceType === "totem" && activeTotem && activeTotem.highlights.length > 0 && (
          <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {activeTotem.highlights.map((hl, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  if (hl.store_id) {
                    const st = stores.find((s) => s.id === hl.store_id);
                    if (st) setSelectedStore(st);
                  }
                }}
                className="flex cursor-pointer items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-2xs transition hover:shadow-md"
              >
                <div>
                  {hl.badge && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase text-white"
                      style={{ backgroundColor: brand.accentColor }}
                    >
                      <Sparkles className="h-3 w-3" /> {hl.badge}
                    </span>
                  )}
                  <p className="mt-1.5 font-bold text-slate-900">{hl.title}</p>
                  {hl.subtitle && <p className="text-xs text-slate-500">{hl.subtitle}</p>}
                </div>
                <Navigation className="h-5 w-5 shrink-0 text-slate-400" />
              </button>
            ))}
          </div>
        )}

        {/* Título + Busca + Botão Filtros Avançados */}
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-medium text-slate-400">
              Home &gt; Lojas
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              Nossas Lojas
            </h1>
          </div>

          <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center md:max-w-xl">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar loja, categoria ou produto (ex: tênis, café, cinema)..."
                className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm text-slate-900 shadow-2xs outline-none transition focus:border-slate-400"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowAdvancedFilters((v) => !v)}
              className={`inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 text-sm font-medium transition ${
                showAdvancedFilters || floorFilter !== "all" || onlyFeatured
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Filter className="h-4 w-4" />
              Filtros avançados
            </button>
          </div>
        </div>

        {/* Painel de Filtros Avançados */}
        {showAdvancedFilters && (
          <div className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-500">Piso:</span>
              <button
                type="button"
                onClick={() => setFloorFilter("all")}
                style={floorFilter === "all" ? { backgroundColor: brand.primaryColor, color: "#fff" } : undefined}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ${
                  floorFilter === "all" ? "" : "bg-slate-100 text-slate-700"
                }`}
              >
                Todos os pisos
              </button>
              {floors.map((fl) => (
                <button
                  key={fl.id}
                  type="button"
                  onClick={() => setFloorFilter(fl.id)}
                  style={floorFilter === fl.id ? { backgroundColor: brand.primaryColor, color: "#fff" } : undefined}
                  className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold ${
                    floorFilter === fl.id ? "" : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {fl.name}
                </button>
              ))}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={onlyFeatured}
                onChange={(e) => setOnlyFeatured(e.target.checked)}
              />
              Somente lojas em destaque
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={requireAccessible}
                onChange={(e) => setRequireAccessible(e.target.checked)}
              />
              ♿ Priorizar Rota Acessível (Elevador)
            </label>
          </div>
        )}

        {/* BARRA HORIZONTAL DE CATEGORIAS (ESTILO BH SHOPPING) */}
        <div className="mt-6 flex items-center gap-1 overflow-x-auto border-b border-slate-200 pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedCategory("all")}
            style={
              selectedCategory === "all"
                ? { borderBottomColor: brand.primaryColor, color: brand.primaryColor }
                : undefined
            }
            className={`shrink-0 cursor-pointer border-b-2 px-4 py-3 text-sm font-semibold transition ${
              selectedCategory === "all"
                ? ""
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            Todas ({stores.length})
          </button>
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                style={
                  active
                    ? { borderBottomColor: brand.primaryColor, color: brand.primaryColor }
                    : undefined
                }
                className={`shrink-0 cursor-pointer border-b-2 px-4 py-3 text-sm font-medium transition ${
                  active ? "font-semibold" : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {/* GRID DE CARDS DE LOJAS (ESTILO BH SHOPPING COM IDENTIDADE DO EMPREENDIMENTO) */}
        {filteredStores.length === 0 ? (
          <div className="mt-10 rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <p className="text-base font-semibold text-slate-800">
              Nenhuma loja encontrada para “{search}”
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Tente buscar outro termo, categoria ou limpar os filtros selecionados.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSelectedCategory("all");
                setFloorFilter("all");
                setOnlyFeatured(false);
              }}
              style={{ backgroundColor: brand.primaryColor }}
              className="mt-4 cursor-pointer rounded-full px-5 py-2 text-xs font-semibold text-white"
            >
              Ver todas as lojas
            </button>
          </div>
        ) : (
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredStores.map((store) => {
              const fl = store.floor_id ? floorById.get(store.floor_id) : null;
              const dist = distanceByStoreId.get(store.id);

              return (
                <button
                  key={store.id}
                  type="button"
                  onClick={() => setSelectedStore(store)}
                  className="group flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-left shadow-2xs transition hover:-translate-y-0.5 hover:shadow-lg"
                >
                  {/* Foto da fachada ou Vitrine estilizada com cores do shopping */}
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100">
                    {store.storefront_image_url && !failedStoreImages[`sf:${store.id}`] ? (
                      <img
                        src={store.storefront_image_url}
                        alt={store.name}
                        loading="lazy"
                        onError={() => setFailedStoreImages((prev) => ({ ...prev, [`sf:${store.id}`]: true }))}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div
                        className="flex h-full w-full flex-col items-center justify-center p-5 text-center"
                        style={{
                          background: `linear-gradient(135deg, ${brand.primaryColor}14, ${brand.accentColor}22)`,
                        }}
                      >
                        {store.logo_url && !failedStoreImages[`lg:${store.id}`] ? (
                          <img
                            src={store.logo_url}
                            alt={store.name}
                            loading="lazy"
                            onError={() => setFailedStoreImages((prev) => ({ ...prev, [`lg:${store.id}`]: true }))}
                            className="max-h-20 max-w-[78%] rounded-lg object-contain"
                          />
                        ) : (
                          <span
                            className="flex h-14 w-14 items-center justify-center rounded-2xl text-xl font-extrabold text-white shadow-sm"
                            style={{ backgroundColor: brand.primaryColor }}
                          >
                            {store.name.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Badge de Piso + Distância */}
                    <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                      {fl && (
                        <span className="rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-semibold text-slate-800 shadow-xs backdrop-blur">
                          {fl.name}
                        </span>
                      )}
                      {store.is_featured && (
                        <span
                          className="rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs"
                          style={{ backgroundColor: brand.accentColor }}
                        >
                          Destaque
                        </span>
                      )}
                    </div>

                    {dist && (
                      <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-slate-900/80 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
                        <Footprints className="h-3 w-3 text-emerald-400" />
                        {dist.meters}m
                      </span>
                    )}
                  </div>

                  {/* Corpo do Card (identidade limpa BH Shopping) */}
                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <p className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                        {store.category}
                      </p>
                      <h2 className="mt-1 text-base font-extrabold tracking-tight text-slate-900 group-hover:opacity-85">
                        {store.name}
                      </h2>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
                      <span className="text-slate-500">
                        {store.unit_number ? `Loja ${store.unit_number}` : fl?.name || "Ver mapa"}
                      </span>
                      <span
                        className="inline-flex items-center gap-1 font-semibold"
                        style={{ color: brand.primaryColor }}
                      >
                        <MapPin className="h-3.5 w-3.5" />
                        Como chegar
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* CARD FLUTUANTE DE ANUNCIANTE NO TOTEM (quando formato = corner_card ou sidebar_ticker) */}
      {deviceType === "totem" &&
        activeTotem?.ads_enabled &&
        (activeTotem.ad_display_format === "corner_card" || activeTotem.ad_display_format === "sidebar_ticker") &&
        currentAd &&
        !isIdle && (
          <div className="fixed bottom-5 right-5 z-30 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            {currentAd.media_url && (
              <img src={currentAd.media_url} alt={currentAd.title} className="h-28 w-full object-cover" />
            )}
            <div className="p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Anunciante · {currentAd.advertiser_name}
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900">{currentAd.title}</p>
              {currentAd.store_id && (
                <button
                  type="button"
                  onClick={() => {
                    const st = stores.find((s) => s.id === currentAd.store_id);
                    if (st) setSelectedStore(st);
                  }}
                  style={{ backgroundColor: brand.primaryColor }}
                  className="mt-2.5 w-full cursor-pointer rounded-lg py-2 text-xs font-semibold text-white"
                >
                  {currentAd.cta_label || "Ver rota até esta loja"}
                </button>
              )}
            </div>
          </div>
        )}

      {/* MODAL DE DETALHES DA LOJA + MINI-MAPA + MENOR ROTA + QR TRANSFER */}
      {selectedStore && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-6"
          onClick={() => setSelectedStore(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
          >
            {/* Topo do Modal */}
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                {selectedStore.logo_url ? (
                  <img
                    src={selectedStore.logo_url}
                    alt={selectedStore.name}
                    className="h-11 w-11 rounded-xl border border-slate-200 bg-white object-contain p-1"
                  />
                ) : (
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold text-white"
                    style={{ backgroundColor: brand.primaryColor }}
                  >
                    {selectedStore.name.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                    {selectedStore.category}
                  </p>
                  <h2 className="truncate text-xl font-extrabold text-slate-900">
                    {selectedStore.name}
                  </h2>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedStore(null)}
                className="cursor-pointer rounded-full border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Fechar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Corpo Rolável do Modal */}
            <div className="grid flex-1 gap-6 overflow-y-auto p-5 lg:grid-cols-12">
              {/* Coluna Esquerda: Informações da Loja + QR Code (no modo Totem) */}
              <div className="space-y-4 lg:col-span-5">
                {selectedStore.storefront_image_url && (
                  <img
                    src={selectedStore.storefront_image_url}
                    alt={selectedStore.name}
                    className="aspect-[16/9] w-full rounded-2xl object-cover shadow-xs"
                  />
                )}

                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
                  <div className="flex items-center gap-2 text-slate-700">
                    <MapPin className="h-4 w-4 shrink-0" style={{ color: brand.primaryColor }} />
                    <span>
                      <strong>{floorById.get(selectedStore.floor_id ?? "")?.name || "Localização"}</strong>
                      {selectedStore.unit_number ? ` · Loja ${selectedStore.unit_number}` : ""}
                    </span>
                  </div>
                  {selectedStore.opening_hours && (
                    <div className="flex items-center gap-2 text-slate-700">
                      <Clock className="h-4 w-4 shrink-0 text-slate-400" />
                      <span>{selectedStore.opening_hours}</span>
                    </div>
                  )}
                  {selectedStore.description && (
                    <p className="pt-1 text-xs leading-relaxed text-slate-600">
                      {selectedStore.description}
                    </p>
                  )}
                  {selectedStore.search_tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {selectedStore.search_tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {selectedStore.whatsapp && (
                  <a
                    href={`https://wa.me/${cleanPhoneForWa(selectedStore.whatsapp)}?text=${encodeURIComponent(
                      `Olá! Encontrei a ${selectedStore.name} no diretório do ${brand.name}.`,
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Falar no WhatsApp da loja
                  </a>
                )}

                {/* MODO TOTEM: QR Code Dinâmico "Levar rota para o celular" */}
                {deviceType === "totem" && handoffMobileUrl && (
                  <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-slate-900 p-4 text-white">
                    <QrCodePreview url={handoffMobileUrl} size={112} className="shrink-0" />
                    <div className="space-y-1">
                      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
                        <Smartphone className="h-3.5 w-3.5" />
                        Levar para o celular
                      </p>
                      <p className="text-sm font-bold leading-snug">
                        Escaneie e leve esta rota pronta no seu celular
                      </p>
                      <p className="text-[11px] text-slate-300">
                        Abre direto com sua localização atual e o caminho até {selectedStore.name}.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Coluna Direita: Mini-Mapa Interativo + Filtro Acessível + Passo a Passo */}
              <div className="space-y-4 lg:col-span-7">
                {brand.map3dUrl && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setModalMapTab("route")}
                        className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                          modalMapTab === "route"
                            ? "text-white shadow-xs"
                            : "bg-white text-slate-600 hover:bg-slate-100"
                        }`}
                        style={modalMapTab === "route" ? { backgroundColor: brand.primaryColor } : undefined}
                      >
                        📍 Trajeto & Rota
                      </button>
                      <button
                        type="button"
                        onClick={() => setModalMapTab("3d")}
                        className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                          modalMapTab === "3d"
                            ? "text-white shadow-xs"
                            : "bg-white text-slate-600 hover:bg-slate-100"
                        }`}
                        style={modalMapTab === "3d" ? { backgroundColor: brand.primaryColor } : undefined}
                      >
                        🧊 Mapa 3D Interativo
                      </button>
                    </div>
                    <a
                      href={`${brand.map3dUrl}?store=${encodeURIComponent(selectedStore.name)}${
                        selectedStore.unit_number ? `&unit=${encodeURIComponent(selectedStore.unit_number)}` : ""
                      }`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-slate-600 underline hover:text-slate-900"
                    >
                      Abrir 3D em tela cheia ↗
                    </a>
                  </div>
                )}

                {brand.map3dUrl && modalMapTab === "3d" ? (
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-xs">
                    <iframe
                      title={`Mapa 3D — ${selectedStore.name}`}
                      src={`${brand.map3dUrl}?embed=1&store=${encodeURIComponent(selectedStore.name)}${
                        selectedStore.unit_number ? `&unit=${encodeURIComponent(selectedStore.unit_number)}` : ""
                      }`}
                      className="h-[430px] w-full border-0"
                      allow="fullscreen"
                    />
                  </div>
                ) : (
                <>
                {/* Barra de origem + Toggle Rota Acessível */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-600">Partindo de:</span>
                    <select
                      value={originNodeId ?? ""}
                      onChange={(e) => setOriginNodeId(e.target.value || null)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                    >
                      <option value="">Selecionar minha localização...</option>
                      {quickOriginOptions.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label} ({floorById.get(n.floor_id)?.name})
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 rounded-full border border-purple-200 bg-purple-50 px-3 py-1.5 text-xs font-semibold text-purple-800">
                    <input
                      type="checkbox"
                      checked={requireAccessible}
                      onChange={(e) => setRequireAccessible(e.target.checked)}
                    />
                    <Accessibility className="h-3.5 w-3.5" />
                    Rota Acessível
                  </label>
                </div>

                {/* Mini-mapa SVG interativo */}
                <WayfindingRouteMiniMap
                  floors={floors}
                  nodes={nodes}
                  edges={edges}
                  originNodeId={originNodeId}
                  destinationNodeId={selectedStore.node_id}
                  destinationLabel={selectedStore.name}
                  route={activeRoute}
                  primaryColor={brand.primaryColor}
                  accentColor={brand.accentColor}
                />

                {/* Detalhes da Direção Passo a Passo */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  {!selectedStore.node_id ? (
                    <p className="text-xs text-slate-500">
                      Esta loja está localizada no{" "}
                      <strong>{floorById.get(selectedStore.floor_id ?? "")?.name || "shopping"}</strong>, mas ainda
                      não possui ponto de rota vinculado no mapa.
                    </p>
                  ) : !originNodeId ? (
                    <div className="text-center text-xs text-slate-600">
                      <p className="font-semibold text-slate-800">
                        Selecione acima o ponto mais próximo de você para traçarmos a menor rota até{" "}
                        {selectedStore.name}.
                      </p>
                    </div>
                  ) : activeRoute?.found ? (
                    <>
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <span className="text-sm font-bold text-slate-900">
                          Passo a passo até {selectedStore.name}
                        </span>
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <span
                            className="rounded-full px-2.5 py-0.5 text-white"
                            style={{ backgroundColor: brand.primaryColor }}
                          >
                            {Math.round(activeRoute.totalDistanceMeters)} metros
                          </span>
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800">
                            {activeRoute.estimatedWalkLabel}
                          </span>
                        </div>
                      </div>

                      <ol className="space-y-2 text-xs text-slate-700">
                        {activeRoute.steps.map((step) => (
                          <li key={step.index} className="flex items-start gap-2.5">
                            <span
                              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${
                                step.kind === "start"
                                  ? "bg-emerald-500"
                                  : step.kind === "arrive"
                                    ? "bg-rose-500"
                                    : step.kind === "transition"
                                      ? "bg-amber-500"
                                      : "bg-slate-700"
                              }`}
                            >
                              {step.index + 1}
                            </span>
                            <span className="leading-relaxed">{step.instruction}</span>
                          </li>
                        ))}
                      </ol>
                    </>
                  ) : (
                    <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
                      <p className="font-semibold">
                        Não encontramos uma rota {requireAccessible ? "acessível " : ""}até esta loja a partir do ponto
                        selecionado.
                      </p>
                      {activeRoute?.nonAccessibleFallbackExists && (
                        <button
                          type="button"
                          onClick={() => setRequireAccessible(false)}
                          className="mt-2 cursor-pointer font-bold text-amber-950 underline"
                        >
                          Ver rota padrão (usando escada rolante)
                        </button>
                      )}
                    </div>
                  )}
                </div>
                </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
