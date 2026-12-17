"use client";

import { useState, type ReactNode } from "react";
import { BellRing, Radio, Zap } from "lucide-react";

export type AutomationsTabKey = "rules" | "reminders" | "proactive";

export function AutomationsTabs({
  initialTab = "rules",
  rulesCount,
  remindersCount = 0,
  rulesSlot,
  remindersSlot,
  proactiveSlot,
}: {
  initialTab?: AutomationsTabKey;
  rulesCount: number;
  remindersCount?: number;
  rulesSlot: ReactNode;
  remindersSlot: ReactNode;
  proactiveSlot: ReactNode;
}) {
  const [tab, setTab] = useState<AutomationsTabKey>(initialTab);

  function selectTab(next: AutomationsTabKey) {
    setTab(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", next);
      window.history.replaceState(null, "", url.toString());
    }
  }

  return (
    <div className="space-y-6">
      <div
        role="tablist"
        aria-label="Módulos de Automações"
        className="flex flex-wrap gap-2 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "rules"}
          onClick={() => selectTab("rules")}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === "rules"
              ? "bg-navy-900 text-white shadow-sm"
              : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
          }`}
        >
          <Zap className="h-4 w-4" />
          <span>Regras de Automação (CRM)</span>
          <span
            className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
              tab === "rules" ? "bg-white/20 text-white" : "bg-zinc-100 text-zinc-600"
            }`}
          >
            {rulesCount}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === "reminders"}
          onClick={() => selectTab("reminders")}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === "reminders"
              ? "bg-navy-900 text-white shadow-sm"
              : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
          }`}
        >
          <BellRing className="h-4 w-4" />
          <span>Lembretes de Agendamento</span>
          {remindersCount > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                tab === "reminders" ? "bg-white/20 text-white" : "bg-zinc-100 text-zinc-600"
              }`}
            >
              {remindersCount}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === "proactive"}
          onClick={() => selectTab("proactive")}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === "proactive"
              ? "bg-navy-900 text-white shadow-sm"
              : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
          }`}
        >
          <Radio className="h-4 w-4" />
          <span>Réguas Proativas</span>
        </button>
      </div>

      <div className={tab === "rules" ? "block" : "hidden"}>{rulesSlot}</div>
      <div className={tab === "reminders" ? "block" : "hidden"}>{remindersSlot}</div>
      <div className={tab === "proactive" ? "block" : "hidden"}>{proactiveSlot}</div>
    </div>
  );
}
