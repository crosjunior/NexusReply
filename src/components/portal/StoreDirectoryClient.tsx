"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { PortalStoreEntry, PortalStoresPayload } from "@/lib/portal/stores";

function norm(s: string): string {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || "")
    .join("")
    .toUpperCase();
}

export default function StoreDirectoryClient({
  payload,
  initialQuery = "",
  initialCategory = "Todas",
  initialFloor = "Todos",
}: {
  payload: PortalStoresPayload;
  initialQuery?: string;
  initialCategory?: string;
  initialFloor?: string;
}) {
  const { theme } = payload;
  const isDark = theme.mode === "dark";

  // Resolve categoria inicial case/accent-insensitive
  const resolvedInitCat = useMemo(() => {
    if (!initialCategory || norm(initialCategory) === "todas" || norm(initialCategory) === "todos") {
      return "Todas";
    }
    const exact = payload.categories.find((c) => norm(c) === norm(initialCategory));
    if (exact) return exact;
    const partial = payload.categories.find((c) => norm(c).includes(norm(initialCategory)));
    return partial || "Todas";
  }, [initialCategory, payload.categories]);

  const resolvedInitFloor = useMemo(() => {
    if (!initialFloor || norm(initialFloor) === "todos") return "Todos";
    const exact = payload.floors.find((f) => norm(f) === norm(initialFloor));
    return exact || "Todos";
  }, [initialFloor, payload.floors]);

  const [query, setQuery] = useState(initialQuery);
  const [selectedFloor, setSelectedFloor] = useState(resolvedInitFloor);
  const [selectedCategory, setSelectedCategory] = useState(resolvedInitCat);
  const [limit, setLimit] = useState(24);
  const [showAllMobileCats, setShowAllMobileCats] = useState(false);

  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Contagem por categoria respeitando piso e busca atual
  const categoryCounts = useMemo(() => {
    const t = norm(query.trim());
    const counts = new Map<string, number>();
    let total = 0;
    for (const st of payload.stores) {
      if (selectedFloor !== "Todos" && st.floor !== selectedFloor) continue;
      if (t) {
        const hay = norm(`${st.name} ${st.category} ${st.segment} ${st.floor} ${st.unit} ${st.phone}`);
        if (!hay.includes(t)) continue;
      }
      total += 1;
      counts.set(st.category, (counts.get(st.category) ?? 0) + 1);
    }
    return { total, counts };
  }, [payload.stores, selectedFloor, query]);

  const filteredStores = useMemo(() => {
    const t = norm(query.trim());
    let list = payload.stores.filter((st) => {
      if (selectedFloor !== "Todos" && st.floor !== selectedFloor) return false;
      if (selectedCategory !== "Todas" && st.category !== selectedCategory) return false;
      if (t) {
        const hay = norm(`${st.name} ${st.category} ${st.segment} ${st.floor} ${st.unit} ${st.phone}`);
        if (!hay.includes(t)) return false;
      }
      return true;
    });

    // Ordenação alfabética mantendo patrocinada no topo quando sem filtros
    list = [...list].sort((a, b) => a.name.localeCompare(b.name, "pt"));
    if (!t && selectedFloor === "Todos" && selectedCategory === "Todas") {
      const sponsored = list.find((s) => s.sponsored);
      if (sponsored) {
        list = [sponsored, ...list.filter((s) => s.id !== sponsored.id)];
      }
    }
    return list;
  }, [payload.stores, selectedFloor, selectedCategory, query]);

  // Telemetria leve de buscas na página de lojas
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      fetch("/api/public/lp/analytics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteSlug: payload.siteSlug,
          sessionId: `lojas_${Date.now().toString(36)}`,
          eventType: "search",
          pagePath: `/lp/${payload.portalSlug}/lojas`,
          sectionKey: "lojas",
          searchQuery: trimmed.slice(0, 160),
          resultsCount: filteredStores.length,
        }),
      }).catch(() => {});
    }, 900);
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [query, filteredStores.length, payload.siteSlug, payload.portalSlug]);

  const visibleStores = filteredStores.slice(0, limit);
  const mapaBaseHref = `/lp/${encodeURIComponent(payload.portalSlug)}/mapa`;
  const homeHref = `/lp/${encodeURIComponent(payload.portalSlug)}`;

  const hasManyCategories = payload.categories.length > 1;
  const MOBILE_CAT_LIMIT = 7;

  return (
    <div style={{ background: theme.pageBg, color: theme.ink, minHeight: "calc(100dvh - 74px)" }}>
      {/* Hero compacto do diretório */}
      <section
        style={{
          background: theme.heroBg,
          color: "#ffffff",
          padding: "clamp(32px, 5vw, 56px) clamp(16px, 4vw, 32px)",
        }}
      >
        <div className="mx-auto max-w-[1240px] flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <div className="mb-3 inline-flex items-center gap-2.5 text-xs font-bold tracking-wider uppercase" style={{ color: theme.accent }}>
              <span className="inline-block h-0.5 w-6 rounded-full" style={{ background: theme.accent }} />
              {payload.kicker}
            </div>
            <h1
              className="text-3xl font-extrabold tracking-tight sm:text-4xl lg:text-[44px] leading-[1.1]"
              style={{ fontFamily: "Sora, Manrope, system-ui, sans-serif" }}
            >
              {payload.headingPrefix}
              <span style={{ color: theme.accent }}>{payload.headingHighlight}</span>
              {payload.headingSuffix}
            </h1>
            <p className="mt-3 text-sm sm:text-base text-white/80 leading-relaxed max-w-xl">
              {payload.lead}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href={mapaBaseHref}
              className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold transition hover:opacity-90"
              style={{
                background: theme.accent,
                color: theme.accentText,
                textDecoration: "none",
              }}
            >
              🗺️ Abrir Mapa Virtual 3D
            </a>
            <a
              href={homeHref}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/15"
              style={{ textDecoration: "none" }}
            >
              ← Voltar ao início
            </a>
          </div>
        </div>
      </section>

      {/* Conteúdo do Diretório */}
      <main className="mx-auto max-w-[1240px] px-4 py-7 sm:px-6 lg:px-8 lg:py-10">
        {/* Caixa de Filtros */}
        <div
          className="rounded-2xl p-4 sm:p-5 lg:p-6 shadow-sm"
          style={{
            background: theme.surfaceBg,
            border: `1px solid ${theme.border}`,
          }}
        >
          {/* Linha 1: Busca + Pisos */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1 min-w-0">
              <label htmlFor="portal-store-search" className="sr-only">
                Buscar {payload.itemLabelSingular}
              </label>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 opacity-50"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" />
              </svg>
              <input
                id="portal-store-search"
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLimit(24);
                }}
                placeholder={payload.searchPlaceholder}
                autoComplete="off"
                className="w-full rounded-full py-3 pl-12 pr-4 text-sm sm:text-base outline-none transition"
                style={{
                  background: isDark ? "rgba(255,255,255,0.05)" : "#ffffff",
                  color: theme.ink,
                  border: `1.5px solid ${theme.border}`,
                }}
              />
            </div>

            {payload.floors.length > 0 && (
              <div
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-label="Filtrar por piso"
              >
                {["Todos", ...payload.floors].map((floor) => {
                  const active = selectedFloor === floor;
                  return (
                    <button
                      key={floor}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedFloor(floor);
                        setLimit(24);
                      }}
                      className="shrink-0 cursor-pointer rounded-full px-3.5 py-2 text-xs sm:text-sm font-semibold transition whitespace-nowrap"
                      style={{
                        background: active ? theme.pillActiveBg : theme.pillBg,
                        color: active ? theme.pillActiveText : theme.ink,
                        border: active ? "1.5px solid transparent" : `1.5px solid ${theme.border}`,
                      }}
                    >
                      {floor}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Linha 2+: Categorias em múltiplas linhas bem organizadas (sem sobreposição em desktop, tablet e mobile) */}
          {hasManyCategories && (
            <div className="mt-4 pt-4" style={{ borderTop: `1px solid ${theme.border}` }}>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider" style={{ color: theme.muted }}>
                  Categorias ({payload.categories.length})
                </span>
                {selectedCategory !== "Todas" && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory("Todas");
                      setLimit(24);
                    }}
                    className="cursor-pointer text-xs font-semibold underline underline-offset-2"
                    style={{ color: theme.primary }}
                  >
                    Limpar categoria
                  </button>
                )}
              </div>

              <div
                className="flex flex-wrap items-center gap-2"
                role="group"
                aria-label="Filtrar por categoria"
              >
                {["Todas", ...payload.categories].map((cat, idx) => {
                  const active = selectedCategory === cat;
                  const count =
                    cat === "Todas" ? categoryCounts.total : (categoryCounts.counts.get(cat) ?? 0);
                  const hideOnMobile =
                    !showAllMobileCats && idx > MOBILE_CAT_LIMIT && !active;
                  return (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedCategory(cat);
                        setLimit(24);
                      }}
                      className={`shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs sm:text-[13.5px] font-semibold transition whitespace-nowrap ${
                        hideOnMobile ? "hidden sm:inline-flex" : "inline-flex"
                      }`}
                      style={{
                        background: active ? theme.pillActiveBg : theme.pillBg,
                        color: active ? theme.pillActiveText : theme.ink,
                        border: active ? "1.5px solid transparent" : `1.5px solid ${theme.border}`,
                      }}
                    >
                      <span>{cat}</span>
                      <span
                        className="rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none"
                        style={{
                          background: active
                            ? isDark
                              ? "rgba(20,17,11,0.18)"
                              : "rgba(255,255,255,0.2)"
                            : isDark
                              ? "rgba(255,255,255,0.08)"
                              : "rgba(15,31,51,0.07)",
                          color: active ? theme.pillActiveText : theme.muted,
                        }}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {payload.categories.length > MOBILE_CAT_LIMIT && (
                <div className="mt-3 sm:hidden">
                  <button
                    type="button"
                    onClick={() => setShowAllMobileCats((v) => !v)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold"
                    style={{
                      background: isDark ? "rgba(255,255,255,0.08)" : "rgba(15,31,51,0.06)",
                      color: theme.ink,
                    }}
                  >
                    {showAllMobileCats
                      ? "Mostrar menos categorias ▲"
                      : `Ver todas as ${payload.categories.length} categorias ▼`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Barra de resumo */}
        <div className="mt-5 mb-4 flex flex-wrap items-center justify-between gap-2 text-sm" style={{ color: theme.muted }}>
          <p>
            Exibindo{" "}
            <strong style={{ color: theme.ink }}>{Math.min(limit, filteredStores.length)}</strong> de{" "}
            <strong style={{ color: theme.ink }}>{filteredStores.length}</strong>{" "}
            {filteredStores.length === 1 ? payload.itemLabelSingular : payload.itemLabelPlural}
            {selectedCategory !== "Todas" ? ` em ${selectedCategory}` : ""}
            {selectedFloor !== "Todos" ? ` · ${selectedFloor}` : ""}
          </p>
          {(query || selectedCategory !== "Todas" || selectedFloor !== "Todos") && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSelectedCategory("Todas");
                setSelectedFloor("Todos");
                setLimit(24);
              }}
              className="cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition"
              style={{
                border: `1px solid ${theme.border}`,
                background: theme.surfaceBg,
                color: theme.ink,
              }}
            >
              Limpar filtros
            </button>
          )}
        </div>

        {/* Grade de Lojas */}
        {visibleStores.length === 0 ? (
          <div
            className="rounded-2xl p-10 text-center"
            style={{
              background: theme.surfaceBg,
              border: `1px dashed ${theme.border}`,
              color: theme.muted,
            }}
          >
            <p className="text-base font-semibold" style={{ color: theme.ink }}>
              Nenhuma {payload.itemLabelSingular} encontrada.
            </p>
            <p className="mt-1 text-sm">
              Tente buscar outro nome, trocar a categoria ou limpar os filtros.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {visibleStores.map((st, idx) => (
              <StoreCard
                key={st.id}
                store={st}
                portalSlug={payload.portalSlug}
                theme={theme}
                mapaBaseHref={mapaBaseHref}
                highlightSponsored={
                  idx === 0 &&
                  st.sponsored &&
                  !query.trim() &&
                  selectedFloor === "Todos" &&
                  selectedCategory === "Todas"
                }
              />
            ))}
          </div>
        )}

        {/* Paginação */}
        {filteredStores.length > limit && (
          <div className="mt-8 flex justify-center">
            <button
              type="button"
              onClick={() => setLimit((prev) => prev + 24)}
              className="cursor-pointer rounded-full px-7 py-3 text-sm font-bold shadow-sm transition hover:opacity-90"
              style={{
                background: theme.pillActiveBg,
                color: theme.pillActiveText,
              }}
            >
              Ver mais {payload.itemLabelPlural} ({filteredStores.length - limit} restantes)
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

function StoreCard({
  store,
  portalSlug,
  theme,
  mapaBaseHref,
  highlightSponsored,
}: {
  store: PortalStoreEntry;
  portalSlug: string;
  theme: PortalStoresPayload["theme"];
  mapaBaseHref: string;
  highlightSponsored: boolean;
}) {
  const isDark = theme.mode === "dark";
  const [imgFailed, setImgFailed] = useState(false);
  const cardImg = store.imageUrl || store.logoUrl;
  const showImage = Boolean(cardImg && !imgFailed);
  const canOpenLp = Boolean(store.lpActive && store.slug);
  const storeLpHref = `/lp/${encodeURIComponent(portalSlug)}/lojas/${encodeURIComponent(store.slug)}`;

  const unitLabel = store.unit
    ? store.kind === "Q"
      ? `Quiosque ${store.unit}`
      : store.kind === "E"
        ? /^\d/.test(store.unit)
          ? `Sala ${store.unit}`
          : store.unit
        : `Loja ${store.unit}`
    : store.kind === "Q"
      ? "Quiosque"
      : store.kind === "E"
        ? ""
        : "Loja";

  return (
    <article
      className={`group relative flex flex-col overflow-hidden rounded-2xl transition duration-300 ${
        canOpenLp ? "hover:-translate-y-1 hover:shadow-lg cursor-pointer" : ""
      }`}
      style={{
        background: theme.cardBg,
        border: highlightSponsored ? `2px solid ${theme.accent}` : `1px solid ${theme.border}`,
      }}
    >
      {/* Overlay clicável somente quando a Landing Page da loja estiver ativa */}
      {canOpenLp && (
        <Link
          href={storeLpHref}
          aria-label={`Abrir página da loja ${store.name}`}
          className="absolute inset-0 z-10 rounded-2xl focus:outline-none focus-visible:ring-2"
        />
      )}

      {highlightSponsored && (
        <span
          className="pointer-events-none absolute left-2.5 top-2.5 z-20 rounded-full px-2.5 py-1 text-[11px] font-extrabold shadow-sm"
          style={{
            background: theme.accent,
            color: theme.accentText,
          }}
        >
          ★ Loja patrocinada
        </span>
      )}

      {canOpenLp && store.offers.length > 0 && (
        <span
          className="pointer-events-none absolute right-2.5 top-2.5 z-20 rounded-full px-2.5 py-1 text-[11px] font-extrabold shadow-sm"
          style={{
            background: theme.primary,
            color: "#ffffff",
          }}
        >
          🏷️ {store.offers.length} {store.offers.length === 1 ? "oferta" : "ofertas"}
        </span>
      )}

      {/* Fachada / Logo / Monograma */}
      {(showImage || store.kind !== "E") && (
        <div
          className="relative aspect-[4/3] w-full overflow-hidden"
          style={{
            background: isDark
              ? "linear-gradient(135deg,#1d1912,#2b2316)"
              : "linear-gradient(135deg,#e7eef6,#f6f3ec)",
          }}
        >
          {showImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cardImg!}
              alt={`Fachada ${store.name}`}
              loading="lazy"
              onError={() => setImgFailed(true)}
              className={`h-full w-full ${
                !store.imageUrl && store.logoUrl ? "object-contain p-6" : "object-cover"
              } transition duration-500 ${canOpenLp ? "group-hover:scale-105" : ""}`}
            />
          ) : (
            <div
              className="flex h-full w-full items-center justify-center text-3xl font-extrabold tracking-tight"
              style={{
                color: theme.primary,
                fontFamily: "Sora, Manrope, system-ui, sans-serif",
              }}
            >
              {getInitials(store.name)}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h2
            className="text-[15.5px] font-bold leading-snug"
            style={{
              color: theme.ink,
              fontFamily: "Sora, Manrope, system-ui, sans-serif",
            }}
          >
            {store.name}
          </h2>
          {canOpenLp && (
            <span
              className="shrink-0 text-xs font-bold transition-transform group-hover:translate-x-0.5"
              style={{ color: theme.primary }}
              aria-hidden="true"
            >
              →
            </span>
          )}
        </div>

        {store.segment && (
          <p className="mt-1 text-xs sm:text-[13px] leading-snug" style={{ color: theme.muted }}>
            {store.segment}
          </p>
        )}

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {store.floor && (
            <span
              className="rounded-full px-2.5 py-0.5 text-[11.5px] font-bold"
              style={{
                background: isDark ? "rgba(212,175,106,0.14)" : "#eef3f8",
                color: isDark ? theme.accent : theme.primary,
              }}
            >
              {store.floor}
            </span>
          )}
          {unitLabel && (
            <span
              className="rounded-full px-2.5 py-0.5 text-[11.5px] font-bold"
              style={{
                background: isDark ? "rgba(255,255,255,0.08)" : "#eef3f8",
                color: isDark ? theme.ink : theme.primary,
              }}
            >
              {unitLabel}
            </span>
          )}
        </div>

        <div className="mt-auto pt-3 flex flex-wrap items-center justify-between gap-2">
          {canOpenLp ? (
            <span
              className="text-xs font-bold"
              style={{ color: theme.primary }}
            >
              Ver página da loja
            </span>
          ) : store.phone ? (
            <a
              href={`tel:+55${store.phone.replace(/\D/g, "")}`}
              className="relative z-20 text-xs sm:text-[13px] font-bold hover:underline"
              style={{ color: theme.primary, textDecoration: "none" }}
            >
              {store.phone}
            </a>
          ) : (
            <span />
          )}

          <a
            href={`${mapaBaseHref}?destino=${encodeURIComponent(store.name)}`}
            className="relative z-20 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition hover:opacity-90"
            style={{
              background: isDark ? "rgba(212,175,106,0.16)" : "#f6f3ec",
              color: isDark ? theme.accent : theme.primary,
              border: `1px solid ${theme.border}`,
              textDecoration: "none",
            }}
          >
            📍 Ver rota no mapa
          </a>
        </div>
      </div>
    </article>
  );
}
