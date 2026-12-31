"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { NAV_GROUPS, isActive } from "./nav-config";
import { stripTenantPrefix, toTenantHref } from "@/lib/company/slug";
import type { WorkspaceViewMode } from "@/lib/company/rules";
import { useSidebar } from "@/context/SidebarContext";
import { NexusCRMLogo } from "@/components/brand/NexusCRMLogo";

export function Sidebar({
  allowed,
  workspaceName,
  platformAppName = "NexusCRM",
  platformLogoUrl,
  activeSlug,
  isSuperAdmin,
  profileLabel,
  brandColor,
  viewMode = "company",
  selectedCount = 1,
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
  viewMode?: WorkspaceViewMode;
  selectedCount?: number;
}) {
  const router = useRouter();
  const rawPath = usePathname();
  const path = stripTenantPrefix(rawPath, activeSlug);
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";
  const { isExpanded, isMobileOpen, isHovered, setIsHovered, setIsMobileOpen } = useSidebar();
  const [closedGroups, setClosedGroups] = useState<string[]>([]);
  const prefetchedRef = useRef<Set<string>>(new Set());
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleHoverPrefetch = useCallback(
    (targetHref: string) => {
      if (prefetchedRef.current.has(targetHref)) return;
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = setTimeout(() => {
        prefetchedRef.current.add(targetHref);
        router.prefetch(targetHref);
      }, 120);
    },
    [router],
  );

  const cancelHoverPrefetch = useCallback(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => cancelHoverPrefetch(), [cancelHoverPrefetch]);

  useEffect(() => {
    try {
      setClosedGroups(JSON.parse(localStorage.getItem("nx.sidebar.closed") ?? "[]"));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (isMobileOpen) {
      setIsMobileOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawPath]);

  function toggleGroup(key: string) {
    setClosedGroups((cur) => {
      const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
      try {
        localStorage.setItem("nx.sidebar.closed", JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  const allowedSet = useMemo(() => new Set(allowed), [allowed]);
  const showFull = isExpanded || isHovered || isMobileOpen;
  const isDefaultNexusBrand =
    !platformAppName || /^nexus(crm|reply)$/i.test(platformAppName.trim());

  return (
    <aside
      className={`fixed inset-y-0 start-0 z-50 flex flex-col border-e border-gray-200 bg-white px-3.5 text-navy-900 transition-all duration-300 ease-in-out xl:translate-x-0 dark:border-gray-800 dark:bg-charcoal-900 dark:text-white/90 ${
        showFull ? "w-[280px]" : "w-[88px]"
      } ${isMobileOpen ? "translate-x-0 shadow-theme-xl" : "-translate-x-full"}`}
      onMouseEnter={() => !isExpanded && setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      aria-label="Navegação principal"
    >
      {/* Topo institucional TailAdmin */}
      <div
        className={`flex h-16 shrink-0 items-center border-b border-gray-100 px-1.5 dark:border-gray-800 ${
          !showFull ? "xl:justify-center" : "justify-start"
        }`}
      >
        <Link
          href={toTenantHref("/app", activeSlug)}
          prefetch={false}
          onMouseEnter={() => scheduleHoverPrefetch(toTenantHref("/app", activeSlug))}
          onMouseLeave={cancelHoverPrefetch}
          className="flex min-w-0 items-center gap-3"
        >
          {platformLogoUrl ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={platformLogoUrl}
                alt={platformAppName}
                className="h-9 w-9 shrink-0 rounded-xl border border-gray-200 bg-white object-contain p-0.5 dark:border-gray-700"
              />
              {showFull && (
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate text-base font-bold tracking-tight">
                    <span className="truncate text-navy-900 dark:text-white">{platformAppName}</span>
                    {isSuperAdmin && (
                      <span className="shrink-0 rounded-full bg-navy-900 px-2 py-0.5 text-[9px] font-bold tracking-wider text-cyan-electric ring-1 ring-cyan-electric/35 dark:bg-brand-500/20">
                        ADMIN
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[11px] font-medium text-gray-500 dark:text-gray-400">
                    {viewMode === "workspace"
                      ? `Modo Workspace · ${selectedCount} empresa(s)`
                      : `${workspaceName} · ${profileLabel}`}
                  </div>
                </div>
              )}
            </>
          ) : !showFull ? (
            <NexusCRMLogo variant="symbol" tone="auto" className="h-9 w-9 shrink-0" />
          ) : isDefaultNexusBrand ? (
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <NexusCRMLogo
                  variant="horizontal"
                  tone="auto"
                  className="h-7 w-auto max-w-[155px] shrink-0"
                />
                {isSuperAdmin && (
                  <span className="shrink-0 rounded-full bg-navy-900 px-2 py-0.5 text-[9px] font-bold tracking-wider text-cyan-electric ring-1 ring-cyan-electric/35 dark:bg-brand-500/20">
                    ADMIN
                  </span>
                )}
              </div>
              <div className="mt-0.5 truncate text-[11px] font-medium text-gray-500 dark:text-gray-400">
                {viewMode === "workspace"
                  ? `Modo Workspace · ${selectedCount} empresa(s)`
                  : `${workspaceName} · ${profileLabel}`}
              </div>
            </div>
          ) : (
            <>
              <NexusCRMLogo variant="symbol" tone="auto" decorative className="h-9 w-9 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 truncate text-base font-bold tracking-tight">
                  <span className="truncate text-navy-900 dark:text-white">{platformAppName}</span>
                  {isSuperAdmin && (
                    <span className="shrink-0 rounded-full bg-navy-900 px-2 py-0.5 text-[9px] font-bold tracking-wider text-cyan-electric ring-1 ring-cyan-electric/35 dark:bg-brand-500/20">
                      ADMIN
                    </span>
                  )}
                </div>
                <div className="truncate text-[11px] font-medium text-gray-500 dark:text-gray-400">
                  {viewMode === "workspace"
                    ? `Modo Workspace · ${selectedCount} empresa(s)`
                    : `${workspaceName} · ${profileLabel}`}
                </div>
              </div>
            </>
          )}
        </Link>
      </div>

      {/* Navegação agrupada TailAdmin */}
      <nav className="no-scrollbar flex-1 space-y-5 overflow-y-auto py-4">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((i) => (i.superAdminOnly ? isSuperAdmin : allowedSet.has(i.href)));
          if (!items.length) return null;
          const closed = closedGroups.includes(group.key) && showFull;
          const groupActive = items.some((i) => isActive(path, i.href, i.exact, search));

          return (
            <div key={group.key}>
              {group.label && (
                <div className="mb-2">
                  {showFull ? (
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.key)}
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider transition ${
                        groupActive
                          ? "text-brand-600 dark:text-cyan-electric"
                          : "text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
                      }`}
                      aria-expanded={!closed}
                    >
                      <span>{group.label}</span>
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${closed ? "-rotate-90" : ""}`} />
                    </button>
                  ) : (
                    <div className="flex justify-center py-1 text-gray-400 dark:text-gray-600">
                      <MoreHorizontal className="h-4 w-4" />
                    </div>
                  )}
                </div>
              )}

              {!closed && (
                <ul className="flex flex-col gap-1">
                  {items.map((i) => {
                    const active = isActive(path, i.href, i.exact, search);
                    return (
                      <li key={i.href}>
                        <Link
                          href={toTenantHref(i.href, activeSlug)}
                          prefetch={false}
                          onMouseEnter={() => scheduleHoverPrefetch(toTenantHref(i.href, activeSlug))}
                          onMouseLeave={cancelHoverPrefetch}
                          title={!showFull ? i.label : undefined}
                          aria-current={active ? "page" : undefined}
                          onClick={() => {
                            if (isMobileOpen) setIsMobileOpen(false);
                          }}
                          className={`group menu-item ${
                            active
                              ? "menu-item-active before:absolute before:inset-y-1.5 before:start-0 before:w-1 before:rounded-e-full before:bg-cyan-electric"
                              : "menu-item-inactive"
                          } ${!showFull ? "xl:justify-center xl:px-0" : ""}`}
                        >
                          <i.icon
                            className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                              active ? "menu-item-icon-active" : "menu-item-icon-inactive"
                            }`}
                          />
                          {showFull && <span className="truncate">{i.label}</span>}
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
