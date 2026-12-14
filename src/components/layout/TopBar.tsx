"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Bell, Search, LogOut, CheckCheck, HelpCircle, X, CheckCircle2, Lightbulb, Building2, Eye, ShieldCheck } from "lucide-react";
import { listNotifications, markNotificationsRead, type NotificationItem } from "@/app/app/notifications-actions";
import { switchActiveCompanyAction } from "@/app/app/company/multi-company-actions";
import { accessLevelLabel, type AccessibleCompany } from "@/lib/company/rules";
import { getPageHelp } from "@/lib/help/page-help";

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
  accessibleCompanies = [],
  isReadOnlyGroupViewer = false,
}: {
  userEmail: string;
  unreadCount: number;
  signOutAction: () => Promise<void>;
  activeWorkspaceId?: string;
  accessibleCompanies?: AccessibleCompany[];
  isReadOnlyGroupViewer?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "/app";
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [unread, setUnread] = useState(unreadCount);
  const [pending, start] = useTransition();
  const [switchingCompany, startSwitch] = useTransition();
  const ref = useRef<HTMLDivElement>(null);
  const pageHelp = getPageHelp(pathname, searchParams?.toString());

  function onCompanyChange(nextId: string) {
    if (!nextId || nextId === activeWorkspaceId) return;
    startSwitch(async () => {
      const res = await switchActiveCompanyAction(nextId);
      if (res.ok) router.refresh();
    });
  }

  useEffect(() => setUnread(unreadCount), [unreadCount]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  function toggle() {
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

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-b border-zinc-200 bg-white/90 px-3 backdrop-blur sm:px-4">
      <div className="text-sm font-semibold md:hidden">
        <span className="text-brand-600">Nexus</span>Reply
      </div>

      <form action="/app/search" method="get" className="ml-auto flex max-w-md flex-1 md:ml-0" role="search">
        <label className="relative flex w-full items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-400" />
          <span className="sr-only">Busca global</span>
          <input
            name="q"
            placeholder="Buscar contatos, clientes, negócios, chamados..."
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-2 pl-9 pr-3 text-sm outline-none focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100"
          />
        </label>
      </form>

      <div className="ml-auto flex items-center gap-1.5">
        {accessibleCompanies.length > 1 ? (
          <label className="hidden sm:flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-xs text-zinc-700">
            <Building2 className="h-3.5 w-3.5 text-brand-600 shrink-0" />
            <span className="sr-only">Selecionar empresa</span>
            <select
              value={activeWorkspaceId ?? accessibleCompanies[0]?.workspaceId ?? ""}
              disabled={switchingCompany}
              onChange={(e) => onCompanyChange(e.target.value)}
              aria-label="Filtrar aplicação por empresa"
              className="max-w-44 bg-transparent font-medium text-zinc-800 outline-none cursor-pointer disabled:opacity-60"
            >
              {accessibleCompanies.map((c) => (
                <option key={c.workspaceId} value={c.workspaceId}>
                  {(c.tradeName || c.name)} ({accessLevelLabel(c.accessLevel)})
                </option>
              ))}
            </select>
          </label>
        ) : accessibleCompanies.length === 1 ? (
          <Link
            href="/app/company"
            className="hidden lg:flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:border-brand-300"
            title="Gerenciar empresa, grupo e perfil"
          >
            <Building2 className="h-3.5 w-3.5 text-brand-600" />
            <span className="max-w-36 truncate">{accessibleCompanies[0].tradeName || accessibleCompanies[0].name}</span>
          </Link>
        ) : null}

        {isReadOnlyGroupViewer && (
          <span
            className="hidden md:inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800"
            title="Visualização pelo Grupo em modo somente leitura"
          >
            <Eye className="h-3 w-3" />
            Somente leitura
          </span>
        )}

        <Link
          href="/app/company?aba=user_profile"
          className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
          title="Meu Perfil e MFA"
          aria-label="Meu Perfil e MFA"
        >
          <ShieldCheck className="h-4 w-4" />
          <span className="hidden md:inline">Segurança</span>
        </Link>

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

        <div className="relative" ref={ref}>
        <button
          type="button"
          onClick={toggle}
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
                return <li key={n.id}>{n.link ? <Link href={n.link} onClick={() => setOpen(false)}>{content}</Link> : content}</li>;
              })}
            </ul>
          </div>
        )}
        </div>
      </div>

      {helpOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden">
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
          </div>
        </div>
      )}

      <div className="hidden items-center gap-2 border-l border-zinc-200 pl-3 sm:flex">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700" title={userEmail}>
          {(userEmail || "?").slice(0, 1).toUpperCase()}
        </div>
        <form action={signOutAction}>
          <button className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900" title="Sair" aria-label="Sair">
            <LogOut className="h-4 w-4" />
          </button>
        </form>
      </div>
    </header>
  );
}
