"use client";

import { useState, type ReactNode } from "react";
import { Bot, Plug, Route } from "lucide-react";

export type AgentsHubTabKey = "agents" | "connections" | "routing";

export function AgentsHubTabs({
  initialTab = "agents",
  canViewAgents = true,
  canViewChannels = true,
  activeAgentsCount,
  activeConnectionsCount,
  routingChannelsCount,
  agentsSlot,
  connectionsSlot,
  routingSlot,
}: {
  initialTab?: AgentsHubTabKey;
  canViewAgents?: boolean;
  canViewChannels?: boolean;
  activeAgentsCount: number;
  activeConnectionsCount: number;
  routingChannelsCount: number;
  agentsSlot: ReactNode;
  connectionsSlot: ReactNode;
  routingSlot: ReactNode;
}) {
  const availableTabs: AgentsHubTabKey[] = [
    ...(canViewAgents ? (["agents"] as const) : []),
    ...(canViewChannels ? (["connections", "routing"] as const) : []),
  ];

  const defaultTab: AgentsHubTabKey = availableTabs.includes(initialTab)
    ? initialTab
    : (availableTabs[0] ?? "agents");

  const [tab, setTab] = useState<AgentsHubTabKey>(defaultTab);

  function selectTab(next: AgentsHubTabKey) {
    setTab(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      if (next !== "connections") {
        url.searchParams.delete("subtab");
      }
      window.history.replaceState(null, "", url.toString());
    }
  }

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Agentes, Conexões e Roteamento"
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
              {activeConnectionsCount} ativas
            </span>
          </button>
        )}

        {canViewChannels && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "routing"}
            onClick={() => selectTab("routing")}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
              tab === "routing"
                ? "bg-navy-900 text-white shadow-sm"
                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            }`}
          >
            <Route className="h-4 w-4" />
            <span>Roteamento por Canal</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                tab === "routing" ? "bg-white/20 text-white" : "bg-zinc-100 text-zinc-600"
              }`}
            >
              {routingChannelsCount}
            </span>
          </button>
        )}
      </div>

      {canViewAgents && <div className={tab === "agents" ? "block" : "hidden"}>{agentsSlot}</div>}
      {canViewChannels && <div className={tab === "connections" ? "block" : "hidden"}>{connectionsSlot}</div>}
      {canViewChannels && <div className={tab === "routing" ? "block" : "hidden"}>{routingSlot}</div>}
    </div>
  );
}
