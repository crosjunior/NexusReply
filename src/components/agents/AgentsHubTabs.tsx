"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Bot, Plug, Radio } from "lucide-react";

export type AgentsHubTabKey = "agents" | "channels" | "connections";

export function AgentsHubTabs({
  initialTab = "agents",
  canViewAgents = true,
  canViewChannels = true,
  activeAgentsCount,
  activeChannelsCount,
  activeConnectionsCount,
  agentsSlot,
  channelsSlot,
  connectionsSlot,
}: {
  initialTab?: AgentsHubTabKey;
  canViewAgents?: boolean;
  canViewChannels?: boolean;
  activeAgentsCount: number;
  activeChannelsCount: number;
  activeConnectionsCount: number;
  agentsSlot: ReactNode;
  channelsSlot: ReactNode;
  connectionsSlot: ReactNode;
}) {
  const availableTabs: AgentsHubTabKey[] = [
    ...(canViewAgents ? (["agents"] as const) : []),
    ...(canViewChannels ? (["channels", "connections"] as const) : []),
  ];

  const defaultTab: AgentsHubTabKey = availableTabs.includes(initialTab)
    ? initialTab
    : (availableTabs[0] ?? "agents");

  const [tab, setTab] = useState<AgentsHubTabKey>(defaultTab);

  function selectTab(next: AgentsHubTabKey, subtab?: string) {
    if (!availableTabs.includes(next)) return;
    setTab(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      if (next === "connections" && subtab) {
        url.searchParams.set("subtab", subtab);
      } else if (next !== "connections") {
        url.searchParams.delete("subtab");
      }
      if (next !== "channels") {
        url.searchParams.delete("channel");
      }
      window.history.replaceState(null, "", url.toString());
    }
  }

  useEffect(() => {
    function onNav(ev: Event) {
      const detail = (ev as CustomEvent<{ tab?: AgentsHubTabKey; subtab?: string }>).detail;
      if (detail?.tab) {
        selectTab(detail.tab, detail.subtab);
      }
    }
    window.addEventListener("nexus:agents-hub-nav", onNav);
    return () => window.removeEventListener("nexus:agents-hub-nav", onNav);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canViewAgents, canViewChannels]);

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Agentes, Canais de Atendimento e Conexões"
        className="flex flex-wrap gap-2 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-xs"
      >
        {canViewAgents && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "agents"}
            onClick={() => selectTab("agents")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
              tab === "agents"
                ? "bg-navy-900 text-white shadow-sm"
                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            }`}
          >
            <Bot className="h-4 w-4" />
            <span>Agentes</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                tab === "agents" ? "bg-white/20 text-white" : "bg-zinc-100 text-zinc-600"
              }`}
            >
              {activeAgentsCount} ativos
            </span>
          </button>
        )}

        {canViewChannels && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "channels"}
            onClick={() => selectTab("channels")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
              tab === "channels"
                ? "bg-navy-900 text-white shadow-sm"
                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            }`}
          >
            <Radio className="h-4 w-4" />
            <span>Canais de Atendimento</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                tab === "channels" ? "bg-white/20 text-white" : "bg-indigo-50 text-indigo-700"
              }`}
            >
              {activeChannelsCount} ativos
            </span>
          </button>
        )}

        {canViewChannels && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "connections"}
            onClick={() => selectTab("connections")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
              tab === "connections"
                ? "bg-navy-900 text-white shadow-sm"
                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            }`}
          >
            <Plug className="h-4 w-4" />
            <span>Conexões</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                tab === "connections" ? "bg-white/20 text-white" : "bg-emerald-50 text-emerald-700"
              }`}
            >
              {activeConnectionsCount} conectadas
            </span>
          </button>
        )}
      </div>

      {canViewAgents && <div className={tab === "agents" ? "block" : "hidden"}>{agentsSlot}</div>}
      {canViewChannels && <div className={tab === "channels" ? "block" : "hidden"}>{channelsSlot}</div>}
      {canViewChannels && <div className={tab === "connections" ? "block" : "hidden"}>{connectionsSlot}</div>}
    </div>
  );
}
