"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  CmsTenantProvider,
  setCurrent,
  siteModules,
  useCmsHref,
  useMeta,
} from "@/lib/cms-v2/store";
import { CmsHelpButton } from "./help";
import { Badge, cn, Toasts } from "./ui";

function CmsShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/app/cms";
  const router = useRouter();
  const cmsHref = useCmsHref();
  const { collections, sites, current, isOwner, canWrite, loaded } = useMeta();
  const [navOpen, setNavOpen] = useState(false);

  const curSite = sites.find((s) => s.slug === current);
  const mods = curSite ? siteModules(curSite, collections) : null;
  const visibleCols = mods ? collections.filter((c) => mods.includes(c.key)) : collections;

  const isActive = (subPath: string) => {
    const target = cmsHref(subPath);
    if (subPath === "/") return pathname === target;
    return pathname === target || pathname.startsWith(`${target}/`);
  };

  const handleSiteChange = (slug: string) => {
    setCurrent(slug);
    if (pathname.includes("/cms/paginas/") && slug) {
      router.push(cmsHref(`/paginas/${slug}`));
      return;
    }
    if (pathname.includes("/cms/c/")) {
      const qs = slug ? `?site=${encodeURIComponent(slug)}` : "";
      router.replace(`${pathname}${qs}`, { scroll: false });
    }
  };

  const navLinkCls = (active: boolean) =>
    cn(
      "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition",
      active
        ? "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400"
        : "text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5",
    );

  const sidebarContent = (
    <nav className="space-y-5 text-sm">
      <div>
        <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-gray-400 uppercase">
          Visão Geral
        </p>
        <Link href={cmsHref("/")} onClick={() => setNavOpen(false)} className={navLinkCls(isActive("/"))}>
          <span aria-hidden>📊</span>
          <span>Painel CMS</span>
        </Link>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between px-3">
          <p className="text-[11px] font-semibold tracking-wider text-gray-400 uppercase">
            Landing Pages
          </p>
          {isOwner && (
            <Link
              href={cmsHref("/nova-pagina")}
              onClick={() => setNavOpen(false)}
              className="text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
            >
              ＋ Nova
            </Link>
          )}
        </div>
        <div className="space-y-0.5">
          {sites.map((s) => (
            <Link
              key={s.slug}
              href={cmsHref(`/paginas/${s.slug}`)}
              onClick={() => {
                setCurrent(s.slug);
                setNavOpen(false);
              }}
              className={navLinkCls(isActive(`/paginas/${s.slug}`))}
            >
              <span aria-hidden>🌐</span>
              <span className="truncate">{s.name}</span>
            </Link>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-gray-400 uppercase">
          Conteúdo {curSite ? `· ${curSite.name.split(" ")[0]}` : ""}
        </p>
        <div className="space-y-0.5">
          {visibleCols.map((c) => (
            <Link
              key={c.key}
              href={cmsHref(`/c/${c.key}`)}
              onClick={() => setNavOpen(false)}
              className={navLinkCls(isActive(`/c/${c.key}`))}
            >
              <span className="w-5 text-center" aria-hidden>
                {c.icon || "📄"}
              </span>
              <span className="truncate">{c.name}</span>
            </Link>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-gray-400 uppercase">
          Diretório, Mapa &amp; Totens
        </p>
        <div className="space-y-0.5">
          <Link
            href={cmsHref("/lojistas")}
            onClick={() => setNavOpen(false)}
            className={navLinkCls(isActive("/lojistas"))}
          >
            <span aria-hidden>🏪</span>
            <span>Landing Pages de Lojistas</span>
          </Link>
          <Link
            href={cmsHref("/wayfinding")}
            onClick={() => setNavOpen(false)}
            className={navLinkCls(isActive("/wayfinding"))}
          >
            <span aria-hidden>🗺️</span>
            <span>Mapa &amp; Diretório</span>
          </Link>
          <Link
            href={cmsHref("/totens")}
            onClick={() => setNavOpen(false)}
            className={navLinkCls(isActive("/totens"))}
          >
            <span aria-hidden>🖥️</span>
            <span>Gestão de Totens</span>
          </Link>
        </div>
      </div>

      <div>
        <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-gray-400 uppercase">
          Publicidade &amp; Mídia
        </p>
        <div className="space-y-0.5">
          <Link
            href={cmsHref("/publicidade")}
            onClick={() => setNavOpen(false)}
            className={navLinkCls(isActive("/publicidade"))}
          >
            <span aria-hidden>📣</span>
            <span>Publicidade &amp; Anunciantes</span>
          </Link>
          <Link
            href={cmsHref("/midia")}
            onClick={() => setNavOpen(false)}
            className={navLinkCls(isActive("/midia"))}
          >
            <span aria-hidden>🖼️</span>
            <span>Biblioteca de mídia</span>
          </Link>
        </div>
      </div>

      <div>
        <p className="mb-1.5 px-3 text-[11px] font-semibold tracking-wider text-gray-400 uppercase">
          Governança &amp; Sistema
        </p>
        <div className="space-y-0.5">
          {isOwner && (
            <Link
              href={cmsHref("/colecoes")}
              onClick={() => setNavOpen(false)}
              className={navLinkCls(isActive("/colecoes"))}
            >
              <span aria-hidden>🧩</span>
              <span>Coleções e campos</span>
            </Link>
          )}
          <Link
            href={cmsHref("/contatos-autorizados")}
            onClick={() => setNavOpen(false)}
            className={navLinkCls(isActive("/contatos-autorizados"))}
          >
            <span aria-hidden>🔐</span>
            <span>Contatos Autorizados</span>
          </Link>
          <Link
            href={cmsHref("/admins")}
            onClick={() => setNavOpen(false)}
            className={navLinkCls(isActive("/admins"))}
          >
            <span aria-hidden>🛡️</span>
            <span>Administradores</span>
          </Link>
          <Link
            href={cmsHref("/historico")}
            onClick={() => setNavOpen(false)}
            className={navLinkCls(isActive("/historico"))}
          >
            <span aria-hidden>🕓</span>
            <span>Histórico</span>
          </Link>
          <Link
            href={cmsHref("/unidades")}
            onClick={() => setNavOpen(false)}
            className={navLinkCls(isActive("/unidades"))}
          >
            <span aria-hidden>🤖</span>
            <span>Unidades IA & Webhooks</span>
          </Link>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-[calc(100vh-4rem)] flex-col bg-gray-50/50 dark:bg-transparent">
      {/* Barra superior compacta do módulo CMS */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-gray-800 dark:bg-gray-900/95 sm:px-6">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setNavOpen((v) => !v)}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 lg:hidden dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300"
            aria-label="Menu do CMS"
          >
            ☰ Menu CMS
          </button>

          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
            <span className="hidden text-xs font-semibold tracking-wide text-gray-400 uppercase sm:inline">
              Empreendimento
            </span>
            <select
              value={current}
              onChange={(e) => handleSiteChange(e.target.value)}
              aria-label="Filtrar empreendimento no CMS"
              className="h-10 min-w-48 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-800 focus:border-brand-400 focus:outline-hidden dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
            >
              <option value="">Todos os empreendimentos</option>
              {sites.map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>

          {curSite?.url && (
            <a
              href={curSite.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-brand-600 hover:border-brand-300 hover:bg-brand-50/50 dark:border-gray-800 dark:bg-gray-900 dark:text-brand-400"
            >
              Ver LP ↗
            </a>
          )}
        </div>

        <div className="flex items-center gap-2">
          {loaded && !canWrite && <Badge color="warning">Somente leitura</Badge>}
          <CmsHelpButton />
        </div>
      </div>

      {/* Menu móvel expansível */}
      {navOpen && (
        <div className="border-b border-gray-200 bg-white p-4 lg:hidden dark:border-gray-800 dark:bg-gray-900">
          {sidebarContent}
        </div>
      )}

      {/* Layout principal: sub-menu lateral (desktop) + conteúdo */}
      <div className="flex flex-1">
        <aside className="hidden w-64 shrink-0 border-r border-gray-200 bg-white p-4 lg:block dark:border-gray-800 dark:bg-gray-900/60">
          <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto pe-1">
            {sidebarContent}
          </div>
        </aside>

        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>

      <Toasts />
    </div>
  );
}

export function CmsShell({
  activeSlug,
  children,
}: {
  activeSlug: string | null;
  children: ReactNode;
}) {
  return (
    <CmsTenantProvider value={activeSlug}>
      <CmsShellInner>{children}</CmsShellInner>
    </CmsTenantProvider>
  );
}
