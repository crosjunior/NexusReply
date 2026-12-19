"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { PortalStoreEntry, PortalStoresPayload } from "@/lib/portal/stores";
import { buildWhatsAppHref } from "@/lib/portal/store-lp";

function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || "")
    .join("")
    .toUpperCase();
}

function formatUnitLabel(store: PortalStoreEntry): string {
  if (store.unit) {
    if (store.kind === "Q") return `Quiosque ${store.unit}`;
    if (store.kind === "E") return /^\d/.test(store.unit) ? `Sala ${store.unit}` : store.unit;
    return `Loja ${store.unit}`;
  }
  if (store.kind === "Q") return "Quiosque";
  if (store.kind === "E") return "Unidade";
  return "Loja";
}

export default function StoreLandingPageClient({
  payload,
  store,
  isPreview = false,
}: {
  payload: PortalStoresPayload;
  store: PortalStoreEntry;
  isPreview?: boolean;
}) {
  const { theme, brand } = payload;
  const isDark = theme.mode === "dark";

  const [bannerError, setBannerError] = useState(false);
  const [logoError, setLogoError] = useState(false);

  const lojasHref = `/lp/${encodeURIComponent(payload.portalSlug)}/lojas`;
  const mapaHref = `/lp/${encodeURIComponent(payload.portalSlug)}/mapa?destino=${encodeURIComponent(store.name)}`;
  const homeHref = `/lp/${encodeURIComponent(payload.portalSlug)}`;

  const heroBanner = !bannerError ? store.bannerUrl || store.imageUrl : null;
  const heroLogo = !logoError ? store.logoUrl || (!store.bannerUrl ? null : store.imageUrl) : null;
  const whatsappHref = buildWhatsAppHref(store.whatsapp, store.name);
  const phoneDigits = store.phone.replace(/\D/g, "");
  const phoneHref = phoneDigits.length >= 8 ? `tel:+55${phoneDigits.replace(/^55/, "")}` : null;
  const unitLabel = formatUnitLabel(store);

  const socialItems = [
    { key: "instagram", label: "Instagram", href: store.socials.instagram, icon: "📸" },
    { key: "facebook", label: "Facebook", href: store.socials.facebook, icon: "📘" },
    { key: "tiktok", label: "TikTok", href: store.socials.tiktok, icon: "🎵" },
    { key: "youtube", label: "YouTube", href: store.socials.youtube, icon: "▶️" },
  ].filter((s) => Boolean(s.href));

  const hasContactInfo = Boolean(
    whatsappHref || phoneHref || store.email || store.website || socialItems.length > 0,
  );

  const sectionLinks = [
    { id: "sobre", label: "Sobre a loja" },
    ...(store.offers.length > 0 ? [{ id: "ofertas", label: `Ofertas e Cupons (${store.offers.length})` }] : []),
    { id: "localizacao", label: "Localização" },
    ...(store.otherUnits.length > 0 ? [{ id: "unidades", label: "Outras unidades" }] : []),
    ...(hasContactInfo ? [{ id: "contato", label: "Contato e Redes" }] : []),
  ];

  return (
    <div style={{ background: theme.pageBg, color: theme.ink, minHeight: "calc(100dvh - 74px)" }}>
      {/* Faixa de pré-visualização quando LP ainda está desativada */}
      {isPreview && (
        <div
          className="px-4 py-2.5 text-center text-xs sm:text-sm font-semibold"
          style={{ background: "#fef3c7", color: "#92400e", borderBottom: "1px solid #f59e0b" }}
        >
          Modo pré-visualização: esta Landing Page está desativada para o público. Ative-a no painel de gestão para torná-la clicável na página de lojas.
        </div>
      )}

      {/* Menu secundário da loja (sticky) */}
      <div
        className="sticky top-0 z-30 backdrop-blur-md"
        style={{
          background: isDark ? "rgba(11,10,8,0.9)" : "rgba(255,255,255,0.92)",
          borderBottom: `1px solid ${theme.border}`,
        }}
      >
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href={lojasHref}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition hover:opacity-85"
              style={{
                background: isDark ? "rgba(255,255,255,0.08)" : "#eef3f8",
                color: theme.primary,
                textDecoration: "none",
              }}
            >
              ← Todas as lojas
            </Link>
            <span
              className="hidden sm:inline truncate text-sm font-extrabold"
              style={{ color: theme.ink, fontFamily: "Sora, Manrope, system-ui, sans-serif" }}
            >
              {store.name}
            </span>
          </div>

          <nav
            aria-label={`Navegação da loja ${store.name}`}
            className="hidden md:flex items-center gap-1 overflow-x-auto"
          >
            {sectionLinks.map((sec) => (
              <a
                key={sec.id}
                href={`#${sec.id}`}
                className="rounded-full px-3 py-1.5 text-xs font-semibold transition hover:opacity-80 whitespace-nowrap"
                style={{ color: theme.muted, textDecoration: "none" }}
              >
                {sec.label}
              </a>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {whatsappHref && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold text-white transition hover:opacity-90"
                style={{ background: "#16a34a", textDecoration: "none" }}
              >
                <span>💬</span>
                <span>WhatsApp</span>
              </a>
            )}
            <a
              href={mapaHref}
              className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition hover:opacity-90"
              style={{
                background: theme.accent,
                color: theme.accentText,
                textDecoration: "none",
              }}
            >
              📍 Rota 3D
            </a>
          </div>
        </div>
      </div>

      {/* Hero + Banner + Logo & Nome em destaque */}
      <section className="relative overflow-hidden">
        {/* Camada do Banner */}
        <div
          className="relative h-[240px] sm:h-[320px] lg:h-[380px] w-full overflow-hidden"
          style={{ background: theme.heroBg }}
        >
          {heroBanner && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={heroBanner}
              alt={`Banner ${store.name}`}
              onError={() => setBannerError(true)}
              className="h-full w-full object-cover"
            />
          )}
          <div
            className="absolute inset-0"
            style={{
              background: heroBanner
                ? "linear-gradient(180deg, rgba(10,18,45,0.22) 0%, rgba(10,18,45,0.58) 65%, rgba(10,18,45,0.86) 100%)"
                : "radial-gradient(circle at 80% 20%, rgba(255,255,255,0.14), transparent 55%)",
            }}
          />
        </div>

        {/* Cartão de Identidade da Loja sobreposto ao Banner */}
        <div className="relative z-10 mx-auto -mt-24 sm:-mt-28 max-w-[1240px] px-4 sm:px-6 lg:px-8">
          <div
            className="rounded-3xl p-5 sm:p-7 lg:p-8 shadow-xl"
            style={{
              background: theme.surfaceBg,
              border: `1px solid ${theme.border}`,
            }}
          >
            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                {/* Logo em destaque */}
                <div
                  className="flex h-24 w-24 sm:h-28 sm:w-28 shrink-0 items-center justify-center overflow-hidden rounded-2xl shadow-md"
                  style={{
                    background: isDark ? "#1e1a14" : "#ffffff",
                    border: `2px solid ${theme.border}`,
                  }}
                >
                  {heroLogo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={heroLogo}
                      alt={`Logo ${store.name}`}
                      onError={() => setLogoError(true)}
                      className="h-full w-full object-contain p-2.5"
                    />
                  ) : (
                    <span
                      className="text-3xl sm:text-4xl font-extrabold tracking-tight"
                      style={{
                        color: theme.primary,
                        fontFamily: "Sora, Manrope, system-ui, sans-serif",
                      }}
                    >
                      {getInitials(store.name)}
                    </span>
                  )}
                </div>

                {/* Nome, categoria e pills de localização */}
                <div className="min-w-0">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-full px-3 py-1 text-xs font-bold"
                      style={{
                        background: isDark ? "rgba(212,175,106,0.18)" : "#eef3f8",
                        color: isDark ? theme.accent : theme.primary,
                      }}
                    >
                      {brand.name}
                    </span>
                    {store.category && (
                      <span
                        className="rounded-full px-3 py-1 text-xs font-semibold"
                        style={{
                          background: isDark ? "rgba(255,255,255,0.06)" : "#f1f5f9",
                          color: theme.muted,
                        }}
                      >
                        {store.category}
                      </span>
                    )}
                    {store.floor && (
                      <span
                        className="rounded-full px-3 py-1 text-xs font-bold"
                        style={{
                          background: theme.primary,
                          color: "#ffffff",
                        }}
                      >
                        {store.floor}
                      </span>
                    )}
                    {unitLabel && (
                      <span
                        className="rounded-full px-3 py-1 text-xs font-bold"
                        style={{
                          background: theme.accent,
                          color: theme.accentText,
                        }}
                      >
                        {unitLabel}
                      </span>
                    )}
                  </div>

                  <h1
                    className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight"
                    style={{
                      color: theme.ink,
                      fontFamily: "Sora, Manrope, system-ui, sans-serif",
                    }}
                  >
                    {store.name}
                  </h1>

                  {store.segment && store.segment !== store.category && (
                    <p className="mt-1.5 text-sm sm:text-base" style={{ color: theme.muted }}>
                      {store.segment}
                    </p>
                  )}
                </div>
              </div>

              {/* Botões de ação rápida no Hero */}
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {whatsappHref && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:opacity-90"
                    style={{ background: "#16a34a", textDecoration: "none" }}
                  >
                    <span>💬</span>
                    <span>Falar no WhatsApp</span>
                  </a>
                )}
                <a
                  href={mapaHref}
                  className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-bold shadow-sm transition hover:opacity-90"
                  style={{
                    background: theme.accent,
                    color: theme.accentText,
                    textDecoration: "none",
                  }}
                >
                  <span>🗺️</span>
                  <span>Como chegar no Mapa 3D</span>
                </a>
                {store.website && (
                  <a
                    href={store.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-bold transition hover:opacity-90"
                    style={{
                      background: isDark ? "rgba(255,255,255,0.07)" : "#eef3f8",
                      color: theme.primary,
                      border: `1px solid ${theme.border}`,
                      textDecoration: "none",
                    }}
                  >
                    <span>🌐</span>
                    <span>Visitar site</span>
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="mx-auto max-w-[1240px] space-y-10 px-4 py-10 sm:px-6 lg:px-8 lg:py-12">
        {/* Sobre a loja + Resumo rápido */}
        <section id="sobre" className="scroll-mt-24 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div
            className="rounded-3xl p-6 sm:p-8"
            style={{
              background: theme.surfaceBg,
              border: `1px solid ${theme.border}`,
            }}
          >
            <p className="text-xs font-extrabold uppercase tracking-wider" style={{ color: theme.primary }}>
              Sobre a loja
            </p>
            <h2
              className="mt-1.5 text-xl sm:text-2xl font-extrabold"
              style={{ color: theme.ink, fontFamily: "Sora, Manrope, system-ui, sans-serif" }}
            >
              Conheça a {store.name}
            </h2>
            {store.description ? (
              <div
                className="mt-4 space-y-3 text-sm sm:text-base leading-relaxed whitespace-pre-line"
                style={{ color: theme.muted }}
              >
                {store.description}
              </div>
            ) : (
              <p className="mt-4 text-sm sm:text-base leading-relaxed" style={{ color: theme.muted }}>
                A {store.name} está presente no {brand.name}
                {store.floor ? `, localizada no ${store.floor}` : ""}
                {store.unit ? ` (${unitLabel})` : ""}. Venha conhecer nossas novidades, atendimento especializado e ofertas exclusivas.
              </p>
            )}
          </div>

          <div
            className="flex flex-col justify-between gap-4 rounded-3xl p-6 sm:p-7"
            style={{
              background: theme.surfaceBg,
              border: `1px solid ${theme.border}`,
            }}
          >
            <div className="space-y-4">
              <p className="text-xs font-extrabold uppercase tracking-wider" style={{ color: theme.primary }}>
                Informações rápidas
              </p>

              <div className="space-y-3 text-sm">
                <div className="flex items-start gap-3">
                  <span className="text-lg" aria-hidden="true">📍</span>
                  <div>
                    <p className="font-bold" style={{ color: theme.ink }}>
                      Localização no shopping
                    </p>
                    <p style={{ color: theme.muted }}>
                      {[store.floor, unitLabel].filter(Boolean).join(" · ") || brand.name}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <span className="text-lg" aria-hidden="true">🕒</span>
                  <div>
                    <p className="font-bold" style={{ color: theme.ink }}>
                      Horário de funcionamento
                    </p>
                    <p style={{ color: theme.muted }}>
                      {store.openingHours || brand.openingHours || "Conforme horário do shopping"}
                    </p>
                  </div>
                </div>

                {store.segment && (
                  <div className="flex items-start gap-3">
                    <span className="text-lg" aria-hidden="true">🛍️</span>
                    <div>
                      <p className="font-bold" style={{ color: theme.ink }}>
                        Segmento
                      </p>
                      <p style={{ color: theme.muted }}>{store.segment}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <a
              href={mapaHref}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold transition hover:opacity-90"
              style={{
                background: theme.pillActiveBg,
                color: theme.pillActiveText,
                textDecoration: "none",
              }}
            >
              🗺️ Ver localização exata no mapa
            </a>
          </div>
        </section>

        {/* Seção de Ofertas, Promoções e Cupons (até 8 cards, 1:1 1080×1080) */}
        {store.offers.length > 0 && (
          <section id="ofertas" className="scroll-mt-24">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider" style={{ color: theme.primary }}>
                  Ofertas, Promoções &amp; Cupons
                </p>
                <h2
                  className="mt-1 text-2xl sm:text-3xl font-extrabold"
                  style={{ color: theme.ink, fontFamily: "Sora, Manrope, system-ui, sans-serif" }}
                >
                  Destaques exclusivos da {store.name}
                </h2>
              </div>
              <span
                className="rounded-full px-3.5 py-1.5 text-xs font-bold"
                style={{
                  background: isDark ? "rgba(212,175,106,0.16)" : "#eef3f8",
                  color: isDark ? theme.accent : theme.primary,
                }}
              >
                {store.offers.length} {store.offers.length === 1 ? "oferta disponível" : "ofertas disponíveis"}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {store.offers.map((offer) => (
                <article
                  key={offer.id}
                  className="group flex flex-col overflow-hidden rounded-3xl transition duration-300 hover:-translate-y-1 hover:shadow-lg"
                  style={{
                    background: theme.cardBg,
                    border: `1px solid ${theme.border}`,
                  }}
                >
                  {/* Imagem quadrada 1:1 (1080x1080) */}
                  <div
                    className="relative aspect-square w-full overflow-hidden"
                    style={{
                      background: isDark
                        ? "linear-gradient(135deg,#1d1912,#2b2316)"
                        : "linear-gradient(135deg,#e7eef6,#f6f3ec)",
                    }}
                  >
                    {offer.imagem ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={offer.imagem}
                        alt={offer.titulo}
                        loading="lazy"
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <div
                        className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center"
                        style={{ color: theme.primary }}
                      >
                        <span className="text-4xl" aria-hidden="true">🏷️</span>
                        <span className="text-xs font-bold uppercase tracking-wide opacity-75">
                          {store.name}
                        </span>
                      </div>
                    )}

                    {offer.badge && (
                      <span
                        className="absolute left-3 top-3 rounded-full px-3 py-1 text-xs font-extrabold shadow-md"
                        style={{
                          background: theme.accent,
                          color: theme.accentText,
                        }}
                      >
                        {offer.badge}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col p-5">
                    <h3
                      className="text-base font-extrabold leading-snug"
                      style={{
                        color: theme.ink,
                        fontFamily: "Sora, Manrope, system-ui, sans-serif",
                      }}
                    >
                      {offer.titulo}
                    </h3>

                    {offer.descricao && (
                      <p
                        className="mt-2 text-xs sm:text-[13.5px] leading-relaxed"
                        style={{ color: theme.muted }}
                      >
                        {offer.descricao}
                      </p>
                    )}

                    {offer.link && (
                      <div className="mt-auto pt-4">
                        <a
                          href={offer.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-xs sm:text-sm font-bold transition hover:opacity-90"
                          style={{
                            background: theme.pillActiveBg,
                            color: theme.pillActiveText,
                            textDecoration: "none",
                          }}
                        >
                          <span>{offer.cta_texto || "Aproveitar oferta"}</span>
                          <span aria-hidden="true">↗</span>
                        </a>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Localização no Shopping */}
        <section
          id="localizacao"
          className="scroll-mt-24 rounded-3xl p-6 sm:p-8"
          style={{
            background: theme.heroBg,
            color: "#ffffff",
          }}
        >
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <p className="text-xs font-extrabold uppercase tracking-wider" style={{ color: theme.accent }}>
                Localização no Shopping
              </p>
              <h2
                className="mt-1.5 text-2xl sm:text-3xl font-extrabold"
                style={{ fontFamily: "Sora, Manrope, system-ui, sans-serif" }}
              >
                Encontre a {store.name} no {brand.name}
              </h2>
              <p className="mt-2.5 text-sm sm:text-base text-white/85 leading-relaxed">
                {[store.floor, unitLabel].filter(Boolean).join(" · ")}
                {brand.address ? ` — ${brand.address}` : ""}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <a
                href={mapaHref}
                className="inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-extrabold shadow-md transition hover:opacity-90"
                style={{
                  background: theme.accent,
                  color: theme.accentText,
                  textDecoration: "none",
                }}
              >
                🗺️ Traçar rota no Mapa Virtual 3D
              </a>
            </div>
          </div>
        </section>

        {/* Outras Unidades (exibido apenas se houver cadastradas) */}
        {store.otherUnits.length > 0 && (
          <section id="unidades" className="scroll-mt-24">
            <div className="mb-5">
              <p className="text-xs font-extrabold uppercase tracking-wider" style={{ color: theme.primary }}>
                Presença da marca
              </p>
              <h2
                className="mt-1 text-2xl font-extrabold"
                style={{ color: theme.ink, fontFamily: "Sora, Manrope, system-ui, sans-serif" }}
              >
                Outras unidades
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {store.otherUnits.map((u, idx) => (
                <div
                  key={`${u.nome}-${idx}`}
                  className="flex flex-col justify-between rounded-2xl p-5"
                  style={{
                    background: theme.surfaceBg,
                    border: `1px solid ${theme.border}`,
                  }}
                >
                  <div>
                    <h3
                      className="text-base font-bold"
                      style={{ color: theme.ink, fontFamily: "Sora, Manrope, system-ui, sans-serif" }}
                    >
                      {u.nome}
                    </h3>
                    {u.endereco && (
                      <p className="mt-1.5 text-sm leading-relaxed" style={{ color: theme.muted }}>
                        📍 {u.endereco}
                      </p>
                    )}
                    {u.telefone && (
                      <p className="mt-1 text-sm font-semibold" style={{ color: theme.ink }}>
                        📞 {u.telefone}
                      </p>
                    )}
                  </div>
                  {u.link && (
                    <a
                      href={u.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-4 inline-flex items-center gap-1 text-xs font-bold hover:underline"
                      style={{ color: theme.primary, textDecoration: "none" }}
                    >
                      Ver unidade / endereço ↗
                    </a>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Contato e Redes Sociais */}
        {hasContactInfo && (
          <section id="contato" className="scroll-mt-24">
            <div
              className="rounded-3xl p-6 sm:p-8"
              style={{
                background: theme.surfaceBg,
                border: `1px solid ${theme.border}`,
              }}
            >
              <p className="text-xs font-extrabold uppercase tracking-wider" style={{ color: theme.primary }}>
                Canais oficiais
              </p>
              <h2
                className="mt-1 text-2xl font-extrabold"
                style={{ color: theme.ink, fontFamily: "Sora, Manrope, system-ui, sans-serif" }}
              >
                Contato e Redes Sociais
              </h2>

              <div className="mt-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                {whatsappHref && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-2xl p-4 transition hover:opacity-90"
                    style={{
                      background: isDark ? "rgba(22,163,74,0.16)" : "#f0fdf4",
                      border: "1px solid rgba(22,163,74,0.3)",
                      color: isDark ? "#86efac" : "#15803d",
                      textDecoration: "none",
                    }}
                  >
                    <span className="text-2xl" aria-hidden="true">💬</span>
                    <div className="min-w-0">
                      <span className="block text-[11px] font-bold uppercase opacity-75">WhatsApp</span>
                      <span className="block truncate text-sm font-extrabold">{store.whatsapp}</span>
                    </div>
                  </a>
                )}

                {phoneHref && (
                  <a
                    href={phoneHref}
                    className="flex items-center gap-3 rounded-2xl p-4 transition hover:opacity-90"
                    style={{
                      background: isDark ? "rgba(255,255,255,0.05)" : "#f8fafc",
                      border: `1px solid ${theme.border}`,
                      color: theme.ink,
                      textDecoration: "none",
                    }}
                  >
                    <span className="text-2xl" aria-hidden="true">📞</span>
                    <div className="min-w-0">
                      <span className="block text-[11px] font-bold uppercase" style={{ color: theme.muted }}>
                        Telefone
                      </span>
                      <span className="block truncate text-sm font-extrabold">{store.phone}</span>
                    </div>
                  </a>
                )}

                {store.email && (
                  <a
                    href={`mailto:${store.email}`}
                    className="flex items-center gap-3 rounded-2xl p-4 transition hover:opacity-90"
                    style={{
                      background: isDark ? "rgba(255,255,255,0.05)" : "#f8fafc",
                      border: `1px solid ${theme.border}`,
                      color: theme.ink,
                      textDecoration: "none",
                    }}
                  >
                    <span className="text-2xl" aria-hidden="true">✉️</span>
                    <div className="min-w-0">
                      <span className="block text-[11px] font-bold uppercase" style={{ color: theme.muted }}>
                        E-mail
                      </span>
                      <span className="block truncate text-sm font-extrabold">{store.email}</span>
                    </div>
                  </a>
                )}

                {store.website && (
                  <a
                    href={store.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-2xl p-4 transition hover:opacity-90"
                    style={{
                      background: isDark ? "rgba(255,255,255,0.05)" : "#f8fafc",
                      border: `1px solid ${theme.border}`,
                      color: theme.ink,
                      textDecoration: "none",
                    }}
                  >
                    <span className="text-2xl" aria-hidden="true">🌐</span>
                    <div className="min-w-0">
                      <span className="block text-[11px] font-bold uppercase" style={{ color: theme.muted }}>
                        Site / Link
                      </span>
                      <span className="block truncate text-sm font-extrabold">
                        {store.website.replace(/^https?:\/\//i, "").replace(/\/$/, "")}
                      </span>
                    </div>
                  </a>
                )}
              </div>

              {socialItems.length > 0 && (
                <div className="mt-5 flex flex-wrap items-center gap-2.5 pt-5" style={{ borderTop: `1px solid ${theme.border}` }}>
                  <span className="text-xs font-bold uppercase tracking-wider mr-1" style={{ color: theme.muted }}>
                    Redes sociais:
                  </span>
                  {socialItems.map((s) => (
                    <a
                      key={s.key}
                      href={s.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-bold transition hover:opacity-85"
                      style={{
                        background: isDark ? "rgba(212,175,106,0.14)" : "#eef3f8",
                        color: isDark ? theme.accent : theme.primary,
                        textDecoration: "none",
                      }}
                    >
                      <span aria-hidden="true">{s.icon}</span>
                      <span>{s.label}</span>
                      <span aria-hidden="true">↗</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Rodapé de navegação */}
        <div
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5"
          style={{
            background: theme.surfaceBg,
            border: `1px solid ${theme.border}`,
          }}
        >
          <div>
            <p className="text-sm font-bold" style={{ color: theme.ink }}>
              Continue explorando o {brand.name}
            </p>
            <p className="text-xs" style={{ color: theme.muted }}>
              Veja todas as lojas, gastronomia, serviços e entretenimento do empreendimento.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href={lojasHref}
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs sm:text-sm font-bold transition hover:opacity-90"
              style={{
                background: theme.pillActiveBg,
                color: theme.pillActiveText,
                textDecoration: "none",
              }}
            >
              ← Ver todas as lojas
            </Link>
            <a
              href={homeHref}
              className="inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs sm:text-sm font-bold transition hover:opacity-90"
              style={{
                background: "transparent",
                color: theme.ink,
                border: `1px solid ${theme.border}`,
                textDecoration: "none",
              }}
            >
              Página inicial do shopping
            </a>
          </div>
        </div>
      </main>
    </div>
  );
}
