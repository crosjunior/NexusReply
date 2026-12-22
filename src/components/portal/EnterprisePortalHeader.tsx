"use client";

import React, { useState } from "react";
import type { EnterpriseBrandTheme } from "@/lib/wayfinding/types";

interface NavItem {
  label: string;
  href: string;
  active?: boolean;
}

interface PortalHeaderPreset {
  bg: string;
  border: string;
  linkColor: string;
  activeBg: string;
  activeColor: string;
  logoSrc: string;
  logoAlt: string;
  ctaLabel: string;
  ctaHref: string;
  ctaStyle: React.CSSProperties;
  items: NavItem[];
}

export type PortalActivePage = "mapa" | "lojas" | "grupo-mendes";

function resolvePortalPreset(
  portalSlug: string,
  brand: EnterpriseBrandTheme,
  activePage: PortalActivePage,
): PortalHeaderPreset {
  const base = `/lp/${encodeURIComponent(portalSlug)}`;
  const mapaHref = `${base}/mapa`;
  const lojasHref = `${base}/lojas`;
  const low = portalSlug.toLowerCase();

  if (low.includes("brisamar")) {
    return {
      bg: "#071A4D",
      border: "rgba(255,255,255,0.12)",
      linkColor: "#dfe7ff",
      activeBg: "rgba(247,147,30,0.22)",
      activeColor: "#F7931E",
      logoSrc: "/cms-sites/brisamar/img/logo-brisamar-branco.webp",
      logoAlt: "Brisamar Shopping",
      ctaLabel: "Seja nosso parceiro",
      ctaHref: `${base}#comercial`,
      ctaStyle: {
        background: "#F7931E",
        color: "#1b1100",
        fontWeight: 700,
      },
      items: [
        { label: "O Brisamar", href: `${base}#sobre` },
        { label: "Vantagens", href: `${base}#vantagens` },
        { label: "Lojas e Serviços", href: lojasHref, active: activePage === "lojas" },
        { label: "Mapa Virtual", href: mapaHref, active: activePage === "mapa" },
        { label: "Campanhas", href: `${base}#campanhas` },
        { label: "Grupo Mendes", href: `${base}/grupo-mendes`, active: activePage === "grupo-mendes" },
        { label: "Notícias", href: `${base}#noticias` },
        { label: "Localização", href: `${base}#local` },
        { label: "Fale conosco", href: `${base}#contato` },
      ],
    };
  }

  if (low.includes("corporate")) {
    return {
      bg: "#0b0a08",
      border: "rgba(212,175,106,0.25)",
      linkColor: "#cfc6b4",
      activeBg: "rgba(212,175,106,0.18)",
      activeColor: "#e6c989",
      logoSrc: "/cms-sites/praiamarcorporate/img/logo-praiamar-corporate.png",
      logoAlt: "Praiamar Corporate",
      ctaLabel: "Agendar visita",
      ctaHref: `${base}#contato`,
      ctaStyle: {
        background: "linear-gradient(135deg,#c9a255,#ebd08a)",
        color: "#14110b",
        fontWeight: 700,
      },
      items: [
        { label: "O Corporate", href: `${base}#corporate` },
        { label: "Diferenciais", href: `${base}#diferenciais` },
        { label: "Serviços", href: `${base}#servicos` },
        { label: "Empresas", href: lojasHref, active: activePage === "lojas" },
        { label: "Mapa Virtual", href: mapaHref, active: activePage === "mapa" },
        { label: "Comercialização", href: `${base}#comercializacao` },
        { label: "Localização", href: `${base}#localizacao` },
        { label: "Contato", href: `${base}#contato` },
      ],
    };
  }

  if (low.includes("praiamar")) {
    return {
      bg: "#04213b",
      border: "rgba(255,255,255,0.12)",
      linkColor: "#d6e3f1",
      activeBg: "rgba(212,175,106,0.22)",
      activeColor: "#f3d58d",
      logoSrc: "/cms-sites/praiamarshopping/img/logo-praiamar-shopping.webp",
      logoAlt: "Praiamar Shopping",
      ctaLabel: "Encontrar uma loja",
      ctaHref: lojasHref,
      ctaStyle: {
        background: "linear-gradient(135deg,#c69c3d,#ebd08a)",
        color: "#1a1306",
        fontWeight: 700,
      },
      items: [
        { label: "Natal", href: `${base}#natal` },
        { label: "Agenda", href: `${base}#agenda` },
        { label: "Cinema", href: `${base}#cinema` },
        { label: "Lojas", href: lojasHref, active: activePage === "lojas" },
        { label: "Mapa Virtual", href: mapaHref, active: activePage === "mapa" },
        { label: "Gastronomia", href: `${base}#gastronomia` },
        { label: "Serviços", href: `${base}#servicos` },
        { label: "Como chegar", href: `${base}#chegar` },
      ],
    };
  }

  if (low.includes("villamar")) {
    return {
      bg: "#202e65",
      border: "rgba(255,255,255,0.14)",
      linkColor: "#dce6ff",
      activeBg: "rgba(0,174,239,0.22)",
      activeColor: "#38bdf8",
      logoSrc: "/cms-sites/villamar/assets/logos/villamar-branco.png",
      logoAlt: "Villamar Shopping",
      ctaLabel: "Quero abrir uma loja",
      ctaHref: `${base}#contato`,
      ctaStyle: {
        background: "#00aeef",
        color: "#061529",
        fontWeight: 700,
      },
      items: [
        { label: "O Shopping", href: `${base}#projeto` },
        { label: "Lojas", href: lojasHref, active: activePage === "lojas" },
        { label: "Mapa Virtual", href: mapaHref, active: activePage === "mapa" },
        { label: "Localização", href: `${base}#localizacao` },
        { label: "Mercado", href: `${base}#mercado` },
        { label: "Marcas", href: `${base}#marcas` },
        { label: "Galeria", href: `${base}#galeria` },
        { label: "Grupo Mendes", href: `${base}/grupo-mendes`, active: activePage === "grupo-mendes" },
        { label: "Imprensa", href: `${base}#imprensa` },
        { label: "Contato", href: `${base}#contato` },
      ],
    };
  }

  return {
    bg: brand.primaryColor || "#0f172a",
    border: "rgba(255,255,255,0.14)",
    linkColor: "#e2e8f0",
    activeBg: "rgba(255,255,255,0.18)",
    activeColor: "#ffffff",
    logoSrc: brand.logoUrl || "",
    logoAlt: brand.name,
    ctaLabel: "Voltar ao portal",
    ctaHref: base,
    ctaStyle: {
      background: brand.accentColor || "#465fff",
      color: "#ffffff",
      fontWeight: 700,
    },
    items: [
      { label: "Início", href: base },
      { label: "Lojas", href: lojasHref, active: activePage === "lojas" },
      { label: "Mapa Virtual", href: mapaHref, active: activePage === "mapa" },
    ],
  };
}

export default function EnterprisePortalHeader({
  portalSlug,
  brand,
  activePage = "mapa",
}: {
  portalSlug: string;
  brand: EnterpriseBrandTheme;
  activePage?: PortalActivePage;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const preset = resolvePortalPreset(portalSlug, brand, activePage);
  const homeHref = `/lp/${encodeURIComponent(portalSlug)}`;

  return (
    <header
      style={{
        background: preset.bg,
        borderBottom: `1px solid ${preset.border}`,
        position: "relative",
        zIndex: 60,
        flexShrink: 0,
      }}
    >
      <div
        style={{
          maxWidth: 1340,
          margin: "0 auto",
          height: 74,
          padding: "0 clamp(14px, 4vw, 28px)",
          display: "flex",
          alignItems: "center",
          gap: 16,
          color: "#fff",
        }}
      >
        <a
          href={homeHref}
          aria-label={`${preset.logoAlt} — voltar para início`}
          style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", color: "#fff", flexShrink: 0 }}
        >
          {preset.logoSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={preset.logoSrc}
              alt={preset.logoAlt}
              style={{ height: 44, width: "auto", objectFit: "contain" }}
            />
          ) : (
            <span style={{ fontWeight: 800, fontSize: 18 }}>{brand.name}</span>
          )}
        </a>

        {/* Menu desktop */}
        <nav
          aria-label="Navegação principal do portal"
          className="hidden lg:flex items-center gap-0.5 ml-auto overflow-x-auto"
        >
          {preset.items.map((item) => (
            <a
              key={item.label}
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              style={{
                color: item.active ? preset.activeColor : preset.linkColor,
                background: item.active ? preset.activeBg : "transparent",
                fontWeight: item.active ? 700 : 600,
                fontSize: 13.5,
                padding: "9px 11px",
                borderRadius: 999,
                whiteSpace: "nowrap",
                textDecoration: "none",
                transition: "background 0.2s, color 0.2s",
              }}
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* CTA desktop */}
        <a
          href={preset.ctaHref}
          className="hidden lg:inline-flex items-center justify-center rounded-full px-4 py-2.5 text-[13.5px] whitespace-nowrap shrink-0 transition-opacity hover:opacity-90"
          style={{ textDecoration: "none", ...preset.ctaStyle }}
        >
          {preset.ctaLabel}
        </a>

        {/* Botão voltar rápido + Hamburger no mobile */}
        <div className="flex lg:hidden items-center gap-2 ml-auto">
          <a
            href={homeHref}
            className="rounded-full px-3 py-1.5 text-xs font-semibold border border-white/25 text-white/95"
            style={{ textDecoration: "none" }}
          >
            ← Portal
          </a>
          <button
            type="button"
            aria-label="Abrir menu do portal"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
            style={{
              width: 42,
              height: 42,
              borderRadius: 11,
              border: "1px solid rgba(255,255,255,0.28)",
              background: "transparent",
              color: "#fff",
              fontSize: 20,
              cursor: "pointer",
            }}
          >
            {menuOpen ? "✕" : "☰"}
          </button>
        </div>
      </div>

      {/* Gaveta mobile */}
      {menuOpen && (
        <nav
          aria-label="Menu mobile do portal"
          className="lg:hidden px-4 pb-4 pt-2 flex flex-col gap-1"
          style={{
            background: preset.bg,
            borderTop: `1px solid ${preset.border}`,
          }}
        >
          {preset.items.map((item) => (
            <a
              key={item.label}
              href={item.href}
              onClick={() => setMenuOpen(false)}
              style={{
                color: item.active ? preset.activeColor : preset.linkColor,
                background: item.active ? preset.activeBg : "transparent",
                fontWeight: item.active ? 700 : 600,
                fontSize: 15,
                padding: "10px 12px",
                borderRadius: 10,
                textDecoration: "none",
              }}
            >
              {item.label}
            </a>
          ))}
          <a
            href={preset.ctaHref}
            onClick={() => setMenuOpen(false)}
            className="mt-2 inline-flex items-center justify-center rounded-full px-4 py-2.5 text-sm"
            style={{ textDecoration: "none", ...preset.ctaStyle }}
          >
            {preset.ctaLabel}
          </a>
        </nav>
      )}
    </header>
  );
}
