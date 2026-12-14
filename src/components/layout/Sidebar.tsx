"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronDown, PanelLeftClose, PanelLeft } from "lucide-react";
import { NAV_GROUPS, isActive } from "./nav-config";
import { stripTenantPrefix, toTenantHref } from "@/lib/company/slug";

export function Sidebar({
  allowed,
  workspaceName,
  platformAppName = "NexusReply",
  platformLogoUrl,
  activeSlug,
  isSuperAdmin,
  profileLabel,
  brandColor,
}: {
  allowed: string[];
  workspaceName: string;
  platformAppName?: string;
  platformLogoUrl?: string | null;
  activeSlug?: string | null;
  isSuperAdmin: boolean;
  profileLabel: string;
  brandColor?: string | null;
  logoUrl?: string | null;
}) {
  const rawPath = usePathname();
  const path = stripTenantPrefix(rawPath, activeSlug);
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";
  const [collapsed, setCollapsed] = useState(false);
  const [closedGroups, setClosedGroups] = useState<string[]>([]);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("nx.sidebar.collapsed") === "1");
      setClosedGroups(JSON.parse(localStorage.getItem("nx.sidebar.closed") ?? "[]"));
    } catch {
      /* ignore */
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((v) => {
      localStorage.setItem("nx.sidebar.collapsed", v ? "0" : "1");
      return !v;
    });
  }

  function toggleGroup(key: string) {
    setClosedGroups((cur) => {
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
      localStorage.setItem("nx.sidebar.closed", JSON.stringify(next));
      return next;
    });
  }

  const allowedSet = new Set(allowed);

  return (
    <aside
      className={`hidden shrink-0 flex-col border-r border-zinc-200 bg-white transition-[width] duration-200 md:flex ${
        collapsed ? "w-16" : "w-64"
      }`}
      aria-label="Navegação principal"
    >
      <div className="flex h-14 items-center gap-2 border-b border-zinc-100 px-3">
        {!collapsed && (
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {platformLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={platformLogoUrl} alt={platformAppName} className="h-7 w-7 shrink-0 rounded-lg border border-zinc-200 object-contain" />
            ) : (
              <div
                style={brandColor ? { backgroundColor: brandColor } : undefined}
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-black text-white ${brandColor ? "" : "bg-brand-600"}`}
              >
                {platformAppName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-base font-semibold truncate">
                <span className="truncate text-zinc-900">{platformAppName}</span>
                {isSuperAdmin && (
                  <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">ADMIN</span>
                )}
              </div>
              <div className="truncate text-[11px] text-zinc-500">
                {workspaceName} · {profileLabel}
              </div>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          className="ml-auto rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
          aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
          title={collapsed ? "Expandir menu" : "Recolher menu"}
        >
          {collapsed ? <PanelLeft className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      <nav className="flex-1 space-y-3 overflow-y-auto px-2 py-3">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((i) => (i.superAdminOnly ? isSuperAdmin : allowedSet.has(i.href)));
          if (!items.length) return null;
          const closed = closedGroups.includes(group.key) && !collapsed;
          const groupActive = items.some((i) => isActive(path, i.href, i.exact, search));
          return (
            <div key={group.key}>
              {group.label && !collapsed && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className={`mb-1 flex w-full items-center justify-between rounded px-2 py-1 text-[10px] font-semibold uppercase tracking-wider ${
                    groupActive ? "text-brand-700" : "text-zinc-400 hover:text-zinc-600"
                  }`}
                  aria-expanded={!closed}
                >
                  {group.label}
                  <ChevronDown className={`h-3 w-3 transition-transform ${closed ? "-rotate-90" : ""}`} />
                </button>
              )}
              {group.label && collapsed && <div className="mx-3 mb-2 border-t border-zinc-100" />}
              {!closed && (
                <ul className="space-y-0.5">
                  {items.map((i) => {
                    const active = isActive(path, i.href, i.exact, search);
                    return (
                      <li key={i.href}>
                        <Link
                          href={toTenantHref(i.href, activeSlug)}
                          title={collapsed ? i.label : undefined}
                          aria-current={active ? "page" : undefined}
                          className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                            active ? "bg-brand-50 font-medium text-brand-700" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                          } ${collapsed ? "justify-center px-0" : ""}`}
                        >
                          <i.icon className="h-4 w-4 shrink-0" />
                          {!collapsed && <span className="truncate">{i.label}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
