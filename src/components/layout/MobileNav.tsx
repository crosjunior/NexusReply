"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Home, Inbox, Users, Ticket, Menu, X } from "lucide-react";
import { NAV_GROUPS, isActive } from "./nav-config";
import { stripTenantPrefix, toTenantHref } from "@/lib/company/slug";

/** Navegação inferior mobile (PRD §16.4): Início, Inbox, CRM, Chamados e Mais. */
export function MobileNav({
  allowed,
  isSuperAdmin,
  activeSlug,
}: {
  allowed: string[];
  isSuperAdmin: boolean;
  activeSlug?: string | null;
}) {
  const rawPath = usePathname();
  const path = stripTenantPrefix(rawPath, activeSlug);
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";
  const [open, setOpen] = useState(false);
  const allowedSet = new Set(allowed);
  const allowedBaseSet = new Set(allowed.map((h) => h.split("?")[0]));

  useEffect(() => setOpen(false), [path]);

  if (/^\/app\/flows\/.+/.test(path)) return null;

  const quick = [
    { href: "/app", label: "Início", icon: Home, exact: true },
    { href: "/app/inbox?area=commercial", label: "Inbox", icon: Inbox },
    { href: "/app/contacts", label: "CRM", icon: Users },
    { href: "/app/tickets", label: "Chamados", icon: Ticket },
  ].filter((i) => i.href === "/app" || allowedSet.has(i.href) || allowedBaseSet.has(i.href.split("?")[0]));

  return (
    <>
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid border-t border-gray-200 bg-white/95 backdrop-blur md:hidden dark:border-gray-800 dark:bg-charcoal-900/95"
        style={{ gridTemplateColumns: `repeat(${quick.length + 1}, minmax(0, 1fr))` }}
        aria-label="Navegação inferior"
      >
        {quick.map((i) => {
          const active = isActive(path, i.href, i.exact, search);
          return (
            <Link
              key={i.href}
              href={toTenantHref(i.href, activeSlug)}
              className={`relative flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[10px] transition-colors ${
                active
                  ? "font-semibold text-brand-500 dark:text-cyan-electric"
                  : "text-gray-500 dark:text-gray-400"
              }`}
            >
              {active && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-cyan-electric" />}
              <i.icon className="h-5 w-5" />
              {i.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[10px] text-gray-500 dark:text-gray-400"
          aria-label="Abrir menu completo"
        >
          <Menu className="h-5 w-5" />
          Mais
        </button>
      </nav>

      {open && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-navy-950/60 backdrop-blur-xs" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 max-h-[82vh] overflow-y-auto rounded-t-3xl border-t border-gray-200 bg-white p-5 pb-8 shadow-theme-xl dark:border-gray-800 dark:bg-charcoal-900">
            <div className="mb-4 flex items-center justify-between border-b border-gray-100 pb-3 dark:border-gray-800">
              <span className="text-sm font-bold text-navy-900 dark:text-white">Menu da Plataforma</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-white/5"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {NAV_GROUPS.map((g) => {
              const items = g.items.filter((i) => (i.superAdminOnly ? isSuperAdmin : allowedSet.has(i.href)));
              if (!items.length) return null;
              return (
                <div key={g.key} className="mb-4">
                  {g.label && (
                    <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                      {g.label}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {items.map((i) => {
                      const active = isActive(path, i.href, i.exact, search);
                      return (
                        <Link
                          key={i.href}
                          href={toTenantHref(i.href, activeSlug)}
                          className={`flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                            active
                              ? "border-brand-300 bg-brand-50 text-brand-600 dark:border-cyan-electric/40 dark:bg-brand-500/15 dark:text-cyan-electric"
                              : "border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-gray-800 dark:text-gray-200 dark:hover:bg-white/5"
                          }`}
                        >
                          <i.icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{i.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
