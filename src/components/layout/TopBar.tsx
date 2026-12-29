"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { CATEGORY_LABELS, searchHelpGlossary } from "@/lib/help/knowledge-glossary";
import {
  Bell,
  Search,
  LogOut,
  CheckCheck,
  HelpCircle,
  X,
  CheckCircle2,
  Lightbulb,
  Building2,
  Eye,
  ShieldCheck,
  UserCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Menu,
  FolderKanban,
  Filter,
  Check,
  Layers,
} from "lucide-react";
import { listNotifications, markNotificationsRead, type NotificationItem } from "@/app/app/notifications-actions";
import {
  setWorkspaceViewScopeAction,
  switchActiveCompanyAction,
} from "@/app/app/company/multi-company-actions";
import {
  accessLevelLabel,
  type AccessibleCompany,
  type UserProfileRecord,
  type WorkspaceViewMode,
} from "@/lib/company/rules";
import { stripTenantPrefix, toTenantHref } from "@/lib/company/slug";
import { getPageHelp } from "@/lib/help/page-help";
import { useSidebar } from "@/context/SidebarContext";
import { ThemeToggleButton } from "@/components/ui/ThemeToggleButton";
import { BackButton } from "./BackButton";
import { CenteredModalPortal } from "./CenteredModalPortal";
import type { CompanyRoleMemberOption } from "./UserMenuModals";

const UserProfileModal = dynamic(
  () => import("./UserMenuModals").then((m) => m.UserProfileModal),
  { ssr: false },
);
const UserSecurityModal = dynamic(
  () => import("./UserMenuModals").then((m) => m.UserSecurityModal),
  { ssr: false },
);

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "agora";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return new Date(iso).toLocaleDateString("pt-BR");
}

const SEVERITY_DOT: Record<string, string> = {
  critical: "bg-error-500",
  warning: "bg-warning-500",
  info: "bg-cyan-electric",
};

export function TopBar({
  userEmail,
  unreadCount,
  signOutAction,
  activeWorkspaceId,
  activeCompanyName = "",
  activeCompanyLegalName,
  activeCompanySlogan,
  activeCompanyLogoUrl,
  activeSlug,
  accessibleCompanies = [],
  isReadOnlyGroupViewer = false,
  userProfile,
  companyDepartments = [],
  companyMembers = [],
  currentUserId = "",
  viewMode = "company",
  selectedWorkspaceIds = [],
  isWorkspaceAdmin = false,
  workspaceGroupName = "Workspace",
  workspaceGroupLogoUrl = null,
  allowedRoutes = [],
  isSuperAdmin = false,
}: {
  userEmail: string;
  unreadCount: number;
  signOutAction: () => Promise<void>;
  activeWorkspaceId?: string;
  activeCompanyName?: string;
  activeCompanyLegalName?: string | null;
  activeCompanySlogan?: string | null;
  activeCompanyLogoUrl?: string | null;
  activeSlug?: string | null;
  accessibleCompanies?: AccessibleCompany[];
  isReadOnlyGroupViewer?: boolean;
  userProfile?: UserProfileRecord;
  companyDepartments?: string[];
  companyMembers?: CompanyRoleMemberOption[];
  currentUserId?: string;
  viewMode?: WorkspaceViewMode;
  selectedWorkspaceIds?: string[];
  isWorkspaceAdmin?: boolean;
  workspaceGroupName?: string;
  workspaceGroupLogoUrl?: string | null;
  allowedRoutes?: string[];
  isSuperAdmin?: boolean;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const searchContainerRef = useRef<HTMLFormElement>(null);
  const glossaryMatches = useMemo(
    () => searchHelpGlossary(searchQuery, allowedRoutes, isSuperAdmin, 5),
    [searchQuery, allowedRoutes, isSuperAdmin],
  );
  const router = useRouter();
  const rawPathname = usePathname() ?? "/app";
  const pathname = stripTenantPrefix(rawPathname, activeSlug);
  const searchParams = useSearchParams();
  const { isExpanded, isMobileOpen, toggleSidebar, toggleMobileSidebar } = useSidebar();
  const [open, setOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [wsFilterOpen, setWsFilterOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [unread, setUnread] = useState(unreadCount);
  const [pending, start] = useTransition();
  const [switchingCompany, startSwitch] = useTransition();
  const [draftSelectedIds, setDraftSelectedIds] = useState<string[]>(selectedWorkspaceIds);
  const [navDepth, setNavDepth] = useState(1);
  const lastTrackedPathRef = useRef<string>(rawPathname);
  const notifRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const wsFilterRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const pageHelp = getPageHelp(pathname, searchParams?.toString());

  useEffect(() => {
    if (rawPathname !== lastTrackedPathRef.current) {
      lastTrackedPathRef.current = rawPathname;
      setNavDepth((d) => d + 1);
    }
  }, [rawPathname]);

  useEffect(() => {
    setDraftSelectedIds(
      selectedWorkspaceIds.length > 0
        ? selectedWorkspaceIds
        : accessibleCompanies.map((c) => c.workspaceId),
    );
  }, [selectedWorkspaceIds, accessibleCompanies]);

  function handleSidebarToggle() {
    if (window.innerWidth >= 1280) {
      toggleSidebar();
    } else {
      toggleMobileSidebar();
    }
  }

  function currentNeutralAppPath() {
    const qs = searchParams?.toString();
    const base = pathname.startsWith("/app") ? pathname : "/app";
    return qs ? `${base}?${qs}` : base;
  }

  function onCompanyChange(nextId: string) {
    if (!nextId) return;
    if (viewMode === "company" && nextId === activeWorkspaceId) return;
    startSwitch(async () => {
      setUserMenuOpen(false);
      setWsFilterOpen(false);
      const res = await switchActiveCompanyAction(nextId);
      if (res.ok) {
        const nextSlug = res.data?.slug;
        const appPath = pathname.startsWith("/app") ? pathname : "/app";
        const qs = searchParams?.toString();
        const target = nextSlug ? toTenantHref(appPath, nextSlug) : appPath;
        router.replace(qs ? `${target}?${qs}` : target);
        router.refresh();
      }
    });
  }

  function onEnterWorkspaceMode(targetIds?: string[]) {
    startSwitch(async () => {
      setUserMenuOpen(false);
      setWsFilterOpen(false);
      const allIds = accessibleCompanies.map((c) => c.workspaceId);
      const ids = targetIds && targetIds.length > 0 ? targetIds : allIds;
      const res = await setWorkspaceViewScopeAction({
        mode: "workspace",
        selectedWorkspaceIds: ids,
      });
      if (res.ok) {
        if (activeSlug && rawPathname.startsWith(`/${activeSlug}`)) {
          router.replace(currentNeutralAppPath());
        }
        router.refresh();
      }
    });
  }

  function toggleDraftCompany(id: string) {
    setDraftSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  useEffect(() => setUnread(unreadCount), [unreadCount]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setOpen(false);
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) setUserMenuOpen(false);
      if (wsFilterRef.current && !wsFilterRef.current.contains(e.target as Node)) setWsFilterOpen(false);
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) setSearchDropdownOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  function toggleNotif() {
    const next = !open;
    setOpen(next);
    if (next && items === null) start(async () => setItems(await listNotifications()));
  }

  function markAll() {
    start(async () => {
      await markNotificationsRead();
      setUnread(0);
      setItems(await listNotifications());
    });
  }

  const activeEntry = accessibleCompanies.find((c) => c.workspaceId === activeWorkspaceId) ?? accessibleCompanies[0];
  const companyDisplayName = activeEntry?.tradeName || activeEntry?.name || activeCompanyName || "Empresa";
  const companyFullName =
    activeCompanyLegalName ||
    (activeEntry?.name && activeEntry.name !== companyDisplayName ? activeEntry.name : null);
  const userDisplayName = userProfile?.full_name?.trim() || userEmail.split("@")[0] || "Usuário";
  const userInitial = userDisplayName.slice(0, 1).toUpperCase();

  const totalCompanies = accessibleCompanies.length;
  const effectiveSelected =
    selectedWorkspaceIds.length > 0
      ? selectedWorkspaceIds
      : accessibleCompanies.map((c) => c.workspaceId);

  let workspaceFilterSummary = `Todas as empresas (${totalCompanies})`;
  if (totalCompanies > 0 && effectiveSelected.length === 1 && totalCompanies > 1) {
    const single = accessibleCompanies.find((c) => c.workspaceId === effectiveSelected[0]);
    workspaceFilterSummary = `Filtrado: ${single?.tradeName || single?.name || "1 empresa"} (1 de ${totalCompanies})`;
  } else if (totalCompanies > 0 && effectiveSelected.length < totalCompanies) {
    workspaceFilterSummary = `${effectiveSelected.length} de ${totalCompanies} empresas selecionadas`;
  }

  const workspaceDisplayTitle =
    workspaceGroupName && workspaceGroupName !== "Workspace"
      ? `Workspace · ${workspaceGroupName}`
      : "Workspace";

  return (
    <header className="sticky top-0 z-30 flex min-h-16 shrink-0 items-center justify-between gap-3 border-b border-gray-200 bg-white/95 px-4 py-1.5 backdrop-blur sm:px-6 dark:border-gray-800 dark:bg-charcoal-900/95">
      {/* Esquerda: Botão Sidebar TailAdmin + Identificação Workspace ou Empresa */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={handleSidebarToggle}
          title={isExpanded ? "Recolher menu" : "Expandir menu"}
          aria-label={
            isMobileOpen
              ? "Fechar menu lateral"
              : isExpanded
                ? "Recolher menu lateral"
                : "Expandir menu lateral"
          }
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 shadow-theme-xs transition hover:bg-gray-100 hover:text-navy-900 dark:border-gray-800 dark:bg-charcoal-900 dark:text-gray-400 dark:hover:bg-white/5 dark:hover:text-white"
        >
          <span className="hidden xl:inline-flex">
            {isExpanded ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </span>
          <span className="inline-flex xl:hidden">
            {isMobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </span>
        </button>

        <BackButton fallbackHref={toTenantHref("/app", activeSlug)} navDepth={navDepth} />

        <span className="hidden h-5 w-px shrink-0 bg-gray-200 sm:block dark:bg-gray-800" aria-hidden="true" />

        {viewMode === "workspace" ? (
          <div className="relative flex min-w-0 items-center gap-2.5" ref={wsFilterRef}>
            {workspaceGroupLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={workspaceGroupLogoUrl}
                alt={workspaceDisplayTitle}
                className="h-11 w-auto max-w-[175px] shrink-0 rounded-xl border border-gray-200/80 bg-white object-contain px-1 py-0 sm:h-12 sm:max-w-[215px] dark:border-gray-700"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-cyan-electric ring-1 ring-cyan-electric/35">
                <FolderKanban className="h-5 w-5" />
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-bold leading-tight text-navy-900 dark:text-white">
                  {workspaceDisplayTitle}
                </span>
                <span className="hidden rounded-full bg-cyan-50 px-2 py-0.5 text-[10px] font-semibold text-cyan-700 ring-1 ring-cyan-electric/30 sm:inline-flex dark:bg-cyan-electric/15 dark:text-cyan-electric">
                  Consolidado
                </span>
              </div>

              <button
                type="button"
                disabled={switchingCompany}
                onClick={() => setWsFilterOpen((v) => !v)}
                aria-expanded={wsFilterOpen}
                className="mt-0.5 inline-flex max-w-full items-center gap-1.5 rounded-md text-[11px] font-medium text-brand-600 transition hover:text-brand-700 disabled:opacity-60 dark:text-cyan-electric dark:hover:text-cyan-300"
                title="Filtrar quais empresas entram na visão consolidada"
              >
                <Filter className="h-3 w-3 shrink-0" />
                <span className="truncate">{workspaceFilterSummary}</span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </button>
            </div>

            {wsFilterOpen && (
              <div className="absolute start-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-theme-xl dark:border-gray-800 dark:bg-charcoal-900">
                <div className="flex items-center justify-between border-b border-gray-100 bg-navy-900 px-4 py-3 text-white dark:border-gray-800">
                  <div>
                    <div className="text-xs font-bold">Filtrar empresas do Workspace</div>
                    <div className="text-[11px] text-slate-300">Selecione 1, várias ou todas para consolidar</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWsFilterOpen(false)}
                    className="rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white"
                    aria-label="Fechar filtro"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between border-b border-gray-100 bg-gray-50/70 px-3 py-2 text-[11px] dark:border-gray-800 dark:bg-white/[0.02]">
                  <button
                    type="button"
                    onClick={() => setDraftSelectedIds(accessibleCompanies.map((c) => c.workspaceId))}
                    className="font-semibold text-brand-600 hover:underline dark:text-cyan-electric"
                  >
                    Todas ({totalCompanies})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraftSelectedIds([])}
                    className="font-medium text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white"
                  >
                    Limpar seleção
                  </button>
                </div>

                <div className="max-h-60 divide-y divide-gray-100 overflow-y-auto dark:divide-gray-800">
                  {accessibleCompanies.map((c) => {
                    const checked = draftSelectedIds.includes(c.workspaceId);
                    return (
                      <label
                        key={c.workspaceId}
                        className="flex cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-xs hover:bg-gray-50 dark:hover:bg-white/[0.03]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDraftCompany(c.workspaceId)}
                            className="h-4 w-4 shrink-0 rounded border-gray-300 accent-brand-500"
                          />
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-navy-900 dark:text-white">
                              {c.tradeName || c.name}
                            </div>
                            <div className="truncate text-[10px] text-gray-500 dark:text-gray-400">
                              {accessLevelLabel(c.accessLevel)}
                            </div>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-gray-100 bg-gray-50/80 px-3.5 py-2.5 dark:border-gray-800 dark:bg-white/[0.02]">
                  <span className="text-[11px] text-gray-500 dark:text-gray-400">
                    {draftSelectedIds.length} selecionada(s)
                  </span>
                  <button
                    type="button"
                    disabled={switchingCompany || draftSelectedIds.length === 0}
                    onClick={() => onEnterWorkspaceMode(draftSelectedIds)}
                    className="btn-primary px-3 py-1.5 text-xs"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Aplicar filtro
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            {activeCompanyLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={activeCompanyLogoUrl}
                alt={companyDisplayName}
                className="h-11 w-auto max-w-[175px] shrink-0 rounded-xl border border-gray-200/80 bg-white object-contain px-1 py-0 sm:h-12 sm:max-w-[225px] dark:border-gray-700"
              />
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-brand-200/80 bg-brand-50 text-brand-600 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-cyan-electric">
                <Building2 className="h-5 w-5" />
              </div>
            )}

            <div className="min-w-0">
              <div className="truncate text-sm font-bold leading-tight text-navy-900 dark:text-white">
                {companyDisplayName}
              </div>
              {companyFullName && companyFullName !== companyDisplayName && (
                <div className="truncate text-[11px] font-medium leading-tight text-gray-500 dark:text-gray-400">
                  {companyFullName}
                </div>
              )}
              {activeCompanySlogan && (
                <div className="truncate text-[11px] leading-tight text-gray-400 dark:text-gray-500">
                  {activeCompanySlogan}
                </div>
              )}
            </div>

            {isReadOnlyGroupViewer && (
              <span
                className="hidden items-center gap-1 rounded-lg border border-warning-200 bg-warning-50 px-2.5 py-0.5 text-[11px] font-semibold text-warning-800 lg:inline-flex dark:border-warning-500/30 dark:bg-warning-500/15 dark:text-warning-300"
                title="Visualização pelo Grupo em modo somente leitura"
              >
                <Eye className="h-3 w-3" />
                Somente leitura
              </span>
            )}
          </>
        )}
      </div>

      {/* Centro: Barra de pesquisa global (Registros CRM + Dúvidas sobre telas e campos) */}
      <form
        ref={searchContainerRef}
        action={toTenantHref("/app/search", activeSlug)}
        method="get"
        onSubmit={() => setSearchDropdownOpen(false)}
        className="hidden flex-1 justify-center px-2 md:flex"
        role="search"
      >
        <div className="relative flex w-full max-w-md items-center">
          <Search className="pointer-events-none absolute start-3.5 h-4 w-4 text-gray-400 dark:text-gray-500" />
          <span className="sr-only">Busca global</span>
          <input
            ref={searchInputRef}
            name="q"
            value={searchQuery}
            onFocus={() => setSearchDropdownOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchDropdownOpen(true);
            }}
            placeholder="Buscar contatos, negócios ou tirar dúvida sobre campos..."
            className="h-10 w-full rounded-xl border border-gray-200 bg-gray-50/80 py-2 ps-10 pe-16 text-sm text-navy-900 shadow-theme-xs outline-none transition placeholder:text-gray-400 focus:border-brand-500 focus:bg-white focus:ring-3 focus:ring-brand-500/15 dark:border-gray-800 dark:bg-white/[0.03] dark:text-white/90 dark:placeholder:text-gray-500 dark:focus:border-cyan-electric"
          />
          <kbd className="pointer-events-none absolute end-2.5 hidden items-center gap-0.5 rounded-lg border border-gray-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-gray-500 sm:inline-flex dark:border-gray-700 dark:bg-charcoal-800 dark:text-gray-400">
            ⌘ K
          </kbd>

          {searchDropdownOpen && searchQuery.trim().length >= 2 && (
            <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-theme-xl dark:border-gray-800 dark:bg-charcoal-900">
              {glossaryMatches.length > 0 && (
                <div className="border-b border-gray-100 p-2 dark:border-gray-800">
                  <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-brand-600 dark:text-cyan-electric">
                    Ajuda rápida (seu perfil)
                  </div>
                  <ul className="space-y-0.5">
                    {glossaryMatches.map((entry) => (
                      <li key={entry.id}>
                        <Link
                          href={toTenantHref(entry.href, activeSlug)}
                          onClick={() => setSearchDropdownOpen(false)}
                          className="block rounded-xl px-2.5 py-2 transition hover:bg-gray-50 dark:hover:bg-white/5"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-navy-900 dark:text-white">
                            <span>{entry.title}</span>
                            <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-gray-500 dark:bg-charcoal-800">
                              {CATEGORY_LABELS[entry.category]}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-gray-500 dark:text-gray-400">
                            {entry.summary}
                          </p>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <button
                type="submit"
                className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-semibold text-brand-600 hover:bg-brand-50 dark:text-cyan-electric dark:hover:bg-white/5"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Buscar registros no CRM por &ldquo;{searchQuery.trim()}&rdquo;</span>
              </button>
            </div>
          )}
        </div>
      </form>

      {/* Direita: Tema, Ajuda (somente ícone), Notificações e Usuário */}
      <div className="flex shrink-0 items-center gap-2">
        <ThemeToggleButton />

        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-theme-xs transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600 dark:border-gray-800 dark:bg-charcoal-900 dark:text-gray-300 dark:hover:border-cyan-electric/40 dark:hover:bg-white/5 dark:hover:text-cyan-electric"
          title="Ajuda sobre esta página"
          aria-label="Ajuda sobre esta página"
        >
          <HelpCircle className="h-4 w-4" />
        </button>

        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={toggleNotif}
            className="relative flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 shadow-theme-xs transition hover:bg-gray-100 hover:text-navy-900 dark:border-gray-800 dark:bg-charcoal-900 dark:text-gray-300 dark:hover:bg-white/5 dark:hover:text-white"
            aria-label={`Notificações${unread ? ` (${unread} não lidas)` : ""}`}
            aria-expanded={open}
          >
            <Bell className="h-4 w-4" />
            {unread > 0 && (
              <span className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-error-500 px-1 text-[9px] font-bold text-white ring-2 ring-white dark:ring-charcoal-900">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>
          {open && (
            <div className="absolute end-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-theme-lg dark:border-gray-800 dark:bg-charcoal-900">
              <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-gray-800">
                <span className="text-sm font-semibold text-navy-900 dark:text-white">Notificações</span>
                <button
                  type="button"
                  onClick={markAll}
                  disabled={pending}
                  className="flex items-center gap-1 text-[11px] font-medium text-brand-500 hover:text-brand-700 dark:text-cyan-electric"
                >
                  <CheckCheck className="h-3.5 w-3.5" /> Marcar como lidas
                </button>
              </div>
              <ul className="max-h-96 divide-y divide-gray-100 overflow-y-auto dark:divide-gray-800">
                {items === null && <li className="p-4 text-center text-xs text-gray-500">Carregando...</li>}
                {items?.length === 0 && <li className="p-4 text-center text-xs text-gray-500">Nenhuma notificação.</li>}
                {items?.map((n) => {
                  const content = (
                    <div className={`flex gap-2.5 px-4 py-3 hover:bg-gray-50 dark:hover:bg-white/[0.03] ${n.read_at ? "opacity-60" : ""}`}>
                      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${SEVERITY_DOT[n.severity] ?? SEVERITY_DOT.info}`} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-navy-900 dark:text-white/90">{n.title}</div>
                        {n.body && <div className="line-clamp-2 text-[11px] text-gray-500 dark:text-gray-400">{n.body}</div>}
                        <div className="mt-0.5 text-[10px] text-gray-400 dark:text-gray-500">{ago(n.created_at)}</div>
                      </div>
                    </div>
                  );
                  return (
                    <li key={n.id}>
                      {n.link ? (
                        <Link href={toTenantHref(n.link, activeSlug)} onClick={() => setOpen(false)}>
                          {content}
                        </Link>
                      ) : (
                        content
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Menu do Usuário (Padrão TailAdmin + Seletor Workspace / Empresas para Admin) */}
        <div className="relative" ref={userMenuRef}>
          <button
            type="button"
            onClick={() => setUserMenuOpen((v) => !v)}
            className="flex items-center gap-2.5 rounded-xl border border-gray-200 bg-white py-1 ps-1 pe-2.5 text-start shadow-theme-xs transition-colors hover:border-brand-300 hover:bg-gray-50 dark:border-gray-800 dark:bg-charcoal-900 dark:hover:border-cyan-electric/40 dark:hover:bg-white/5"
            aria-expanded={userMenuOpen}
            aria-label="Menu do usuário"
          >
            {userProfile?.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={userProfile.avatar_url}
                alt={userDisplayName}
                className="h-9 w-9 shrink-0 rounded-xl border border-gray-200 object-cover dark:border-gray-700"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-xs font-bold text-white ring-1 ring-cyan-electric/30 dark:bg-brand-500">
                {userInitial}
              </div>
            )}
            <div className="hidden max-w-32 sm:block">
              <div className="truncate text-xs font-semibold leading-tight text-navy-900 dark:text-white/90">{userDisplayName}</div>
              {userProfile?.job_title && (
                <div className="truncate text-[10px] leading-tight text-gray-500 dark:text-gray-400">{userProfile.job_title}</div>
              )}
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
          </button>

          {userMenuOpen && (
            <div className="absolute end-0 top-full z-50 mt-2 w-72 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-theme-xl dark:border-gray-800 dark:bg-charcoal-900">
              <div className="border-b border-gray-100 bg-navy-900 px-4 py-3 text-white dark:border-gray-800">
                <div className="truncate text-xs font-bold">{userDisplayName}</div>
                <div className="truncate text-[11px] text-gray-300">{userEmail}</div>
              </div>

              {isWorkspaceAdmin && accessibleCompanies.length > 0 && (
                <div className="border-b border-gray-100 p-2 dark:border-gray-800">
                  <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                    Workspace & Empresas
                  </div>
                  <button
                    type="button"
                    disabled={switchingCompany}
                    onClick={() => onEnterWorkspaceMode()}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                      viewMode === "workspace"
                        ? "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-cyan-electric"
                        : "text-navy-900 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/5"
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Layers className="h-4 w-4 shrink-0" />
                      <span className="truncate">Modo Workspace (Consolidado)</span>
                    </span>
                    {viewMode === "workspace" && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>

                  <div className="mt-1.5 px-2 pb-1 text-[10px] font-medium text-gray-400 dark:text-gray-500">
                    Acessar empresa individual
                  </div>
                  <div className="max-h-44 space-y-0.5 overflow-y-auto">
                    {accessibleCompanies.map((c) => {
                      const isCurrentSingle = viewMode === "company" && c.workspaceId === activeWorkspaceId;
                      return (
                        <button
                          key={c.workspaceId}
                          type="button"
                          disabled={switchingCompany}
                          onClick={() => onCompanyChange(c.workspaceId)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-start text-xs transition ${
                            isCurrentSingle
                              ? "bg-brand-50 font-semibold text-brand-600 dark:bg-brand-500/15 dark:text-cyan-electric"
                              : "text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Building2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span className="truncate">{c.tradeName || c.name}</span>
                          </span>
                          {isCurrentSingle && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-0.5 p-2 text-xs">
                <Link
                  href={toTenantHref("/app/profile", activeSlug)}
                  onClick={() => setUserMenuOpen(false)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/5"
                >
                  <UserCircle className="h-4 w-4 text-brand-500 dark:text-cyan-electric" />
                  <span>Meu Perfil</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    setSecurityModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-white/5"
                >
                  <ShieldCheck className="h-4 w-4 text-brand-500 dark:text-cyan-electric" />
                  <span>Segurança</span>
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-gray-800" />
                <form action={signOutAction}>
                  <button
                    type="submit"
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-error-600 hover:bg-error-50 dark:text-error-400 dark:hover:bg-error-500/15"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Sair</span>
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal de Ajuda (Cabeçalho Institucional Deep Navy) */}
      <CenteredModalPortal open={helpOpen} onClose={() => setHelpOpen(false)} maxWidthClass="max-w-lg">
        <div className="flex items-start justify-between border-b border-cyan-electric/25 bg-navy-900 px-6 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-cyan-electric ring-1 ring-cyan-electric/30">
              <HelpCircle className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-electric">{pageHelp.module}</div>
              <h2 className="text-base font-bold text-white">{pageHelp.title}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setHelpOpen(false)}
            className="rounded-lg p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white"
            aria-label="Fechar ajuda"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6 text-sm">
          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">O que esta página faz</div>
            <p className="mt-1 leading-relaxed text-gray-700 dark:text-gray-200">{pageHelp.whatItDoes}</p>
          </div>

          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">Objetivo</div>
            <p className="mt-1 leading-relaxed text-gray-700 dark:text-gray-200">{pageHelp.objective}</p>
          </div>

          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">Informações necessárias e como usar</div>
            <ul className="mt-1.5 space-y-1.5">
              {pageHelp.requiredInfo.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2 text-gray-700 dark:text-gray-200">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success-600 dark:text-success-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {pageHelp.tips && (
            <div className="flex items-start gap-2 rounded-xl border border-warning-200 bg-warning-50 p-3 text-xs text-warning-900 dark:border-warning-500/30 dark:bg-warning-500/15 dark:text-warning-200">
              <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-warning-600 dark:text-warning-400" />
              <span>{pageHelp.tips}</span>
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-gray-100 bg-gray-50/80 px-6 py-3 dark:border-gray-800 dark:bg-white/[0.02]">
          <button type="button" onClick={() => setHelpOpen(false)} className="btn-primary text-xs">
            Entendi
          </button>
        </div>
      </CenteredModalPortal>

      {profileModalOpen && userProfile && (
        <UserProfileModal
          open={profileModalOpen}
          onClose={() => setProfileModalOpen(false)}
          profile={userProfile}
          departments={companyDepartments}
          members={companyMembers}
          currentUserId={currentUserId}
          accessibleCompanies={accessibleCompanies}
          isWorkspaceAdmin={isWorkspaceAdmin}
        />
      )}

      {securityModalOpen && (
        <UserSecurityModal
          open={securityModalOpen}
          onClose={() => setSecurityModalOpen(false)}
        />
      )}
    </header>
  );
}
