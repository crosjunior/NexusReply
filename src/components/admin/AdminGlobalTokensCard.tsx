"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Cpu } from "lucide-react";
import { formatBrl, formatTokens, formatUsd } from "@/lib/ai/pricing";
import { AiTokenUsageModal, type ActiveModelFilterOption } from "./AiTokenUsageModal";

export function AdminGlobalTokensCard({
  totalInputTokens,
  totalOutputTokens,
  totalEstimatedUsd,
  totalCalls,
  activeModels,
  currentMonth,
}: {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedUsd: number;
  totalCalls: number;
  activeModels: ActiveModelFilterOption[];
  currentMonth: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="card group flex flex-col justify-between p-4 text-left transition hover:border-brand-400 hover:shadow-sm"
        title="Clique para detalhar consumo mensal, diário e por modelo"
      >
        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-brand-700">
          <span className="flex items-center gap-1.5">
            <Cpu className="h-4 w-4" /> Tokens IA (In / Out)
          </span>
          <span className="text-[10px] font-medium text-zinc-400 group-hover:text-brand-600">Detalhes →</span>
        </div>

        <div className="mt-2 flex items-baseline gap-3">
          <span className="inline-flex items-center gap-0.5 text-base font-bold text-zinc-900" title="Tokens de entrada">
            <ArrowDownLeft className="h-3.5 w-3.5 text-sky-600" />
            {formatTokens(totalInputTokens)}
          </span>
          <span className="inline-flex items-center gap-0.5 text-base font-bold text-zinc-900" title="Tokens de saída">
            <ArrowUpRight className="h-3.5 w-3.5 text-violet-600" />
            {formatTokens(totalOutputTokens)}
          </span>
        </div>

        <div className="mt-0.5 text-[11px] text-zinc-500">
          {totalCalls} chamadas · Est. <strong className="text-emerald-700">{formatUsd(totalEstimatedUsd)}</strong> ({formatBrl(totalEstimatedUsd)})
        </div>
      </button>

      <AiTokenUsageModal
        open={open}
        onClose={() => setOpen(false)}
        activeModels={activeModels}
        currentMonth={currentMonth}
      />
    </>
  );
}
