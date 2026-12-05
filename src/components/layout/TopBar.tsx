"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { Bell, Search, LogOut, CheckCheck } from "lucide-react";
import { listNotifications, markNotificationsRead, type NotificationItem } from "@/app/app/notifications-actions";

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
}: {
  userEmail: string;
  unreadCount: number;
  signOutAction: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [unread, setUnread] = useState(unreadCount);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLDivElement>(null);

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
            placeholder="Buscar contatos, empresas, negócios, chamados..."
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-2 pl-9 pr-3 text-sm outline-none focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100"
          />
        </label>
      </form>

      <div className="relative ml-auto" ref={ref}>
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
