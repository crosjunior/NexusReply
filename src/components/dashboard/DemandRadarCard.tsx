"use client";

import { useState, useTransition } from "react";
import { Radar, Check, EyeOff, MessageSquareWarning, Loader2 } from "lucide-react";
import type { DemandRadarRow } from "@/lib/security/demand-radar";
import { updateDemandStatusAction } from "@/app/app/demand-radar/actions";

export function DemandRadarCard({ initialItems }: { initialItems: DemandRadarRow[] }) {
  const [items, setItems] = useState<DemandRadarRow[]>(initialItems);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleStatus = (id: string, status: "resolved" | "ignored") => {
    setPendingId(id);
    startTransition(async () => {
      const res = await updateDemandStatusAction(id, status);
      setPendingId(null);
      if (res.ok) {
        setItems((prev) => prev.filter((item) => item.id !== id));
      }
    });
  };

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-theme-xs dark:border-white/10 dark:bg-navy-900/60">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400">
            <Radar className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-navy-900 dark:text-white">
              Radar de Demandas (Perguntas Sem Resposta)
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Dúvidas sobre lojas, serviços ou informações que a IA não encontrou na Base de Conhecimento.
            </p>
          </div>
        </div>
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30">
          {items.length} em aberto
        </span>
      </div>

      {items.length === 0 ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-gray-200 px-4 py-5 text-xs text-gray-500 dark:border-white/10 dark:text-gray-400">
          <MessageSquareWarning className="h-4 w-4 text-gray-400 shrink-0" />
          Nenhuma pergunta sem resposta registrada no momento. Conforme clientes perguntarem algo fora da base, aparecerá aqui.
        </div>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-white/5">
          {items.map((item) => {
            const busy = isPending && pendingId === item.id;
            return (
              <li key={item.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-medium text-navy-900 dark:text-gray-100 break-words">
                    “{item.question}”
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400">
                    <span className="inline-flex items-center rounded-full bg-brand-50 px-2 py-0.5 font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-cyan-electric">
                      {item.occurrences}x solicitada
                    </span>
                    <span className="uppercase">{item.channel}</span>
                    {item.intent && <span>· {item.intent}</span>}
                    <span>· Última vez: {new Date(item.last_asked_at).toLocaleString("pt-BR")}</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatus(item.id, "resolved")}
                    title="Marcar como adicionada à base / resolvida"
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                    Resolver
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatus(item.id, "ignored")}
                    title="Ignorar pergunta"
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:bg-white/5 dark:text-gray-300"
                  >
                    <EyeOff className="h-3 w-3" />
                    Ignorar
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
