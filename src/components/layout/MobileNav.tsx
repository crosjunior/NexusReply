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
        className="fixed inset-x-0 bottom-0 z-30 grid border-t border-zinc-200 bg-white md:hidden"
        style={{ gridTemplateColumns: `repeat(${quick.length + 1}, minmax(0, 1fr))` }}
        aria-label="Navegação inferior"
      >
        {quick.map((i) => (
          <Link
            key={i.href}
            href={toTenantHref(i.href, activeSlug)}
            className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[10px] ${
              isActive(path, i.href, i.exact, search) ? "font-medium text-brand-600" : "text-zinc-500"
            }`}
          >
            <i.icon className="h-5 w-5" />
            {i.label}
          </Link>
        ))}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-[52px] flex-col items-center justify-center gap-0.5 text-[10px] text-zinc-500"
          aria-label="Abrir menu completo"
        >
          <Menu className="h-5 w-5" />
          Mais
        </button>
      </nav>

      {open && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-2xl bg-white p-4 pb-8 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm font-semibold">Menu</span>
              <button type="button" onClick={() => setOpen(false)} className="rounded-md p-2 hover:bg-zinc-100" aria-label="Fechar">
                <X className="h-4 w-4" />
              </button>
            </div>
            {NAV_GROUPS.map((g) => {
              const items = g.items.filter((i) => (i.superAdminOnly ? isSuperAdmin : allowedSet.has(i.href)));
              if (!items.length) return null;
              return (
                <div key={g.key} className="mb-3">
                  {g.label && <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">{g.label}</div>}
                  <div className="grid grid-cols-2 gap-1.5">
                    {items.map((i) => (
                      <Link
                        key={i.href}
                        href={toTenantHref(i.href, activeSlug)}
                        className={`flex min-h-[44px] items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                          isActive(path, i.href, i.exact, search) ? "border-brand-200 bg-brand-50 text-brand-700" : "border-zinc-200 text-zinc-700"
                        }`}
                      >
                        <i.icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{i.label}</span>
                      </Link>
                    ))}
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
