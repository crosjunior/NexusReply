"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { refreshOnlineKnowledgeSourcesAction } from "@/app/app/knowledge/actions";

export function KnowledgeRefreshButton({ baseId }: { baseId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  function handleRefresh() {
    setStatusMsg(null);
    start(async () => {
      const res = await refreshOnlineKnowledgeSourcesAction(baseId);
      if (!res.ok) {
        setStatusMsg(res.error || "Falha ao atualizar fontes online.");
        return;
      }
      setStatusMsg(
        `Sincronização concluída: ${res.updated} atualizada(s), ${res.created} nova(s) página(s), ${res.skipped} sem alteração.`,
      );
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      <button
        type="button"
        disabled={pending}
        onClick={handleRefresh}
        className="btn-secondary text-xs flex items-center gap-1.5"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${pending ? "animate-spin" : ""}`} />
        {pending ? "Atualizando fontes online..." : "Atualizar fontes online"}
      </button>
      {statusMsg && (
        <span className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
          {statusMsg}
        </span>
      )}
    </div>
  );
}
