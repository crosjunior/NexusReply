"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  Calendar,
  Camera,
  GitBranch,
  Globe,
  MessageCircle,
  ShieldCheck,
} from "lucide-react";

export type ConnectionTabId =
  | "whatsapp-evo"
  | "whatsapp-meta"
  | "instagram"
  | "webchat"
  | "calendar"
  | "routing";

interface TabDef {
  id: ConnectionTabId;
  label: string;
  icon: typeof MessageCircle;
  badge?: string | number | null;
  activeDot?: boolean;
  accentClass: string;
}

export function ConnectionsTabs({
  initialTab = "whatsapp-evo",
  evoActiveCount,
  metaActiveCount,
  igActiveCount,
  webchatEnabled,
  calendarActiveCount,
  routingCount = 0,
  hideRoutingTab = false,
  hideWebchatTab = false,
  urlParam = "tab",
  slots,
}: {
  initialTab?: ConnectionTabId;
  evoActiveCount: number;
  metaActiveCount: number;
  igActiveCount: number;
  webchatEnabled: boolean;
  calendarActiveCount: number;
  routingCount?: number;
  hideRoutingTab?: boolean;
  hideWebchatTab?: boolean;
  urlParam?: string;
  slots: Partial<Record<ConnectionTabId, ReactNode>>;
}) {
  const safeInitial: ConnectionTabId =
    (hideRoutingTab && initialTab === "routing") || (hideWebchatTab && initialTab === "webchat")
      ? "whatsapp-evo"
      : initialTab;
  const [activeTab, setActiveTab] = useState<ConnectionTabId>(safeInitial);

  useEffect(() => {
    function onNav(ev: Event) {
      const detail = (ev as CustomEvent<{ tab?: string; subtab?: ConnectionTabId }>).detail;
      if (detail?.tab === "connections" && detail?.subtab) {
        if (hideRoutingTab && detail.subtab === "routing") return;
        if (hideWebchatTab && detail.subtab === "webchat") return;
        setActiveTab(detail.subtab);
      }
    }
    window.addEventListener("nexus:agents-hub-nav", onNav);
    return () => window.removeEventListener("nexus:agents-hub-nav", onNav);
  }, [hideRoutingTab, hideWebchatTab]);

  const tabs: TabDef[] = [
    {
      id: "whatsapp-evo",
      label: "WhatsApp (Evolution)",
      icon: MessageCircle,
      badge: evoActiveCount > 0 ? evoActiveCount : null,
      activeDot: evoActiveCount > 0,
      accentClass: "text-emerald-600 dark:text-emerald-400",
    },
    {
      id: "whatsapp-meta",
      label: "WhatsApp Oficial",
      icon: ShieldCheck,
      badge: metaActiveCount > 0 ? metaActiveCount : null,
      activeDot: metaActiveCount > 0,
      accentClass: "text-violet-600 dark:text-violet-400",
    },
    {
      id: "instagram",
      label: "Instagram Direct",
      icon: Camera,
      badge: igActiveCount > 0 ? igActiveCount : null,
      activeDot: igActiveCount > 0,
      accentClass: "text-pink-600 dark:text-pink-400",
    },
    ...(!hideWebchatTab
      ? [
          {
            id: "webchat" as ConnectionTabId,
            label: "Chatbot do Site",
            icon: Globe,
            badge: webchatEnabled ? "Ativo" : null,
            activeDot: webchatEnabled,
            accentClass: "text-indigo-600 dark:text-indigo-400",
          },
        ]
      : []),
    {
      id: "calendar",
      label: "Agenda & E-mail",
      icon: Calendar,
      badge: calendarActiveCount > 0 ? calendarActiveCount : null,
      activeDot: calendarActiveCount > 0,
      accentClass: "text-sky-600 dark:text-sky-400",
    },
    ...(!hideRoutingTab
      ? [
          {
            id: "routing" as ConnectionTabId,
            label: "Roteamento",
            icon: GitBranch,
            badge: routingCount > 0 ? routingCount : null,
            activeDot: false,
            accentClass: "text-brand-600 dark:text-cyan-electric",
          },
        ]
      : []),
  ];

  function selectTab(id: ConnectionTabId) {
    setActiveTab(id);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set(urlParam, id);
      window.history.replaceState({}, "", url.toString());
    }
  }

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Canais de Conexão"
        className="flex flex-wrap gap-2 rounded-2xl border border-gray-200 bg-gray-50/90 p-1.5 dark:border-white/10 dark:bg-white/[0.03]"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => selectTab(tab.id)}
              className={`group relative flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold transition-all ${
                isSelected
                  ? "bg-navy-900 text-white shadow-sm ring-2 ring-brand-500/35 dark:bg-brand-600 dark:text-white dark:ring-cyan-electric/40"
                  : "text-gray-600 hover:bg-white hover:text-navy-900 hover:shadow-xs dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-white"
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 transition-transform ${
                  isSelected ? "text-cyan-electric scale-105" : tab.accentClass
                }`}
              />
              <span className="whitespace-nowrap">{tab.label}</span>
              {tab.badge !== null && tab.badge !== undefined && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                    isSelected
                      ? "bg-white/15 text-cyan-electric"
                      : tab.activeDot
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "bg-gray-200/80 text-gray-700 dark:bg-white/10 dark:text-gray-300"
                  }`}
                >
                  {tab.activeDot && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isSelected ? "bg-emerald-400" : "bg-emerald-500"
                      }`}
                    />
                  )}
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" className="min-h-[320px]">
        {slots[activeTab]}
      </div>
    </div>
  );
}
