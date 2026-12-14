"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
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
} from "lucide-react";
import { listNotifications, markNotificationsRead, type NotificationItem } from "@/app/app/notifications-actions";
import { switchActiveCompanyAction } from "@/app/app/company/multi-company-actions";
import { accessLevelLabel, type AccessibleCompany, type UserProfileRecord } from "@/lib/company/rules";
import { stripTenantPrefix, toTenantHref } from "@/lib/company/slug";
import { getPageHelp } from "@/lib/help/page-help";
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
  critical: "bg-red-500",
  warning: "bg-amber-500",
  info: "bg-brand-500",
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
}) {
  const router = useRouter();
  const rawPathname = usePathname() ?? "/app";
  const pathname = stripTenantPrefix(rawPathname, activeSlug);
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [unread, setUnread] = useState(unreadCount);
  const [pending, start] = useTransition();
  const [switchingCompany, startSwitch] = useTransition();
  const notifRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const pageHelp = getPageHelp(pathname, searchParams?.toString());

  function onCompanyChange(nextId: string) {
    if (!nextId || nextId === activeWorkspaceId) return;
    startSwitch(async () => {
      const res = await switchActiveCompanyAction(nextId);
      if (res.ok) {
        const nextSlug = res.data?.slug;
        if (nextSlug && activeSlug && rawPathname.startsWith(`/${activeSlug}`)) {
          const rest = rawPathname.slice(`/${activeSlug}`.length);
          router.replace(`/${nextSlug}${rest}${searchParams?.toString() ? `?${searchParams.toString()}` : ""}`);
        } else if (nextSlug && rawPathname.startsWith("/app")) {
          router.replace(toTenantHref(rawPathname, nextSlug));
        }
        router.refresh();
      }
    });
  }

  useEffect(() => setUnread(unreadCount), [unreadCount]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setOpen(false);
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) setUserMenuOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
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
  const companyFullName = activeCompanyLegalName || (activeEntry?.name && activeEntry.name !== companyDisplayName ? activeEntry.name : null);
  const userDisplayName = userProfile?.full_name?.trim() || userEmail.split("@")[0] || "Usuário";
  const userInitial = userDisplayName.slice(0, 1).toUpperCase();

  return (
    <header className="sticky top-0 z-20 flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-zinc-200 bg-white/95 px-3 py-1.5 backdrop-blur sm:px-4">
      {/* Esquerda: Seletor / Identificação da Empresa */}
      <div className="flex min-w-0 items-center gap-2.5">
        {activeCompanyLogoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={activeCompanyLogoUrl}
            alt={companyDisplayName}
            className="h-8 w-8 shrink-0 rounded-lg border border-zinc-200 bg-white object-contain p-0.5"
          />
        ) : (
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700 border border-brand-200/70">
            <Building2 className="h-4 w-4" />
          </div>
        )}
        <div className="min-w-0">
          {accessibleCompanies.length > 1 ? (
            <label className="flex items-center gap-1">
              <span className="sr-only">Selecionar empresa</span>
              <select
                value={activeWorkspaceId ?? accessibleCompanies[0]?.workspaceId ?? ""}
                disabled={switchingCompany}
                onChange={(e) => onCompanyChange(e.target.value)}
                aria-label="Filtrar aplicação por empresa"
                className="max-w-52 truncate bg-transparent text-sm font-bold text-zinc-900 outline-none cursor-pointer disabled:opacity-60"
              >
                {accessibleCompanies.map((c) => (
                  <option key={c.workspaceId} value={c.workspaceId}>
                    {(c.tradeName || c.name)} ({accessLevelLabel(c.accessLevel)})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="truncate text-sm font-bold text-zinc-900 leading-tight">
              {companyDisplayName}
            </div>
          )}
          {companyFullName && companyFullName !== companyDisplayName && (
            <div className="truncate text-[11px] font-medium text-zinc-600 leading-tight">
              {companyFullName}
            </div>
          )}
          {activeCompanySlogan && (
            <div className="truncate text-[11px] text-zinc-400 leading-tight">
              {activeCompanySlogan}
            </div>
          )}
        </div>

        {isReadOnlyGroupViewer && (
          <span
            className="hidden lg:inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
            title="Visualização pelo Grupo em modo somente leitura"
          >
            <Eye className="h-3 w-3" />
            Somente leitura
          </span>
        )}
      </div>

      {/* Centro: Barra de pesquisa centralizada */}
      <form action={toTenantHref("/app/search", activeSlug)} method="get" className="hidden md:flex flex-1 justify-center px-2" role="search">
        <label className="relative flex w-full max-w-md items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-400" />
          <span className="sr-only">Busca global</span>
          <input
            name="q"
            placeholder="Buscar contatos, clientes, negócios, chamados..."
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-1.5 pl-9 pr-3 text-sm outline-none focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100"
          />
        </label>
      </form>

      {/* Direita: Ajuda, Notificações e Menu do Usuário */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
          title="Ajuda sobre esta página"
          aria-label="Ajuda sobre esta página"
        >
          <HelpCircle className="h-4 w-4" />
          <span className="hidden sm:inline">Ajuda</span>
        </button>

        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={toggleNotif}
            className="relative rounded-lg p-2 text-zinc-600 hover:bg-zinc-100"
            aria-label={`Notificações${unread ? ` (${unread} não lidas)` : ""}`}
            aria-expanded={open}
          >
            <Bell className="h-5 w-5" />
            {unread > 0 && (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </button>
          {open && (
            <div className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg">
              <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2">
                <span className="text-sm font-semibold">Notificações</span>
                <button type="button" onClick={markAll} disabled={pending} className="flex items-center gap-1 text-[11px] font-medium text-brand-600 hover:text-brand-800">
                  <CheckCheck className="h-3.5 w-3.5" /> Marcar como lidas
                </button>
              </div>
              <ul className="max-h-96 divide-y divide-zinc-100 overflow-y-auto">
                {items === null && <li className="p-4 text-center text-xs text-zinc-500">Carregando...</li>}
                {items?.length === 0 && <li className="p-4 text-center text-xs text-zinc-500">Nenhuma notificação.</li>}
                {items?.map((n) => {
                  const content = (
                    <div className={`flex gap-2 px-3 py-2.5 hover:bg-zinc-50 ${n.read_at ? "opacity-60" : ""}`}>
                      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${SEVERITY_DOT[n.severity] ?? SEVERITY_DOT.info}`} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-zinc-900">{n.title}</div>
                        {n.body && <div className="line-clamp-2 text-[11px] text-zinc-500">{n.body}</div>}
                        <div className="mt-0.5 text-[10px] text-zinc-400">{ago(n.created_at)}</div>
                      </div>
                    </div>
                  );
                  return <li key={n.id}>{n.link ? <Link href={toTenantHref(n.link, activeSlug)} onClick={() => setOpen(false)}>{content}</Link> : content}</li>;
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Menu do Usuário (Foto + Nome) */}
        <div className="relative" ref={userMenuRef}>
          <button
            type="button"
            onClick={() => setUserMenuOpen((v) => !v)}
            className="flex items-center gap-2 rounded-lg border border-zinc-200/80 bg-zinc-50/70 px-2 py-1 text-left hover:border-brand-300 hover:bg-white transition-colors"
            aria-expanded={userMenuOpen}
            aria-label="Menu do usuário"
          >
            {userProfile?.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={userProfile.avatar_url}
                alt={userDisplayName}
                className="h-7 w-7 shrink-0 rounded-lg border border-zinc-200 object-cover"
              />
            ) : (
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-xs font-bold text-brand-700">
                {userInitial}
              </div>
            )}
            <div className="hidden sm:block max-w-32">
              <div className="truncate text-xs font-semibold text-zinc-800 leading-tight">{userDisplayName}</div>
              {userProfile?.job_title && (
                <div className="truncate text-[10px] text-zinc-500 leading-tight">{userProfile.job_title}</div>
              )}
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
          </button>

          {userMenuOpen && (
            <div className="absolute right-0 top-full z-50 mt-2 w-60 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl">
              <div className="border-b border-zinc-100 px-3.5 py-2.5">
                <div className="truncate text-xs font-bold text-zinc-900">{userDisplayName}</div>
                <div className="truncate text-[11px] text-zinc-500">{userEmail}</div>
              </div>
              <div className="p-1.5 space-y-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    setProfileModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-700 hover:bg-zinc-100"
                >
                  <UserCircle className="h-4 w-4 text-brand-600" />
                  <span>Perfil</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    setSecurityModalOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-700 hover:bg-zinc-100"
                >
                  <ShieldCheck className="h-4 w-4 text-brand-600" />
                  <span>Segurança</span>
                </button>
                <div className="my-1 border-t border-zinc-100" />
                <form action={signOutAction}>
                  <button
                    type="submit"
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-red-600 hover:bg-red-50"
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

      {/* Modal de Ajuda (Portal centralizado com fade) */}
      <CenteredModalPortal open={helpOpen} onClose={() => setHelpOpen(false)} maxWidthClass="max-w-lg">
        <div className="flex items-start justify-between border-b border-zinc-100 bg-zinc-50/80 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
              <HelpCircle className="h-5 w-5" />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-brand-700">{pageHelp.module}</div>
              <h2 className="text-base font-bold text-zinc-900">{pageHelp.title}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setHelpOpen(false)}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700"
            aria-label="Fechar ajuda"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-sm">
          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-zinc-500">O que esta página faz</div>
            <p className="mt-1 text-zinc-700 leading-relaxed">{pageHelp.whatItDoes}</p>
          </div>

          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-zinc-500">Objetivo</div>
            <p className="mt-1 text-zinc-700 leading-relaxed">{pageHelp.objective}</p>
          </div>

          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-zinc-500">Informações necessárias e como usar</div>
            <ul className="mt-1.5 space-y-1.5">
              {pageHelp.requiredInfo.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2 text-zinc-700">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {pageHelp.tips && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{pageHelp.tips}</span>
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-zinc-100 bg-zinc-50/60 px-5 py-3">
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
