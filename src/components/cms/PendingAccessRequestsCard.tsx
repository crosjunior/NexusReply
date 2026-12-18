"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Btn, fmtDateTime } from "@/components/cms-v2/ui";
import { toast } from "@/lib/cms-v2/store";

export interface PendingAccessRequest {
  id: string;
  empreendimento_id: string;
  empreendimento_nome: string;
  nome: string;
  email: string;
  telefone: string;
  unidade_identificacao: string;
  perfil_solicitado: string;
  status: string;
  criado_em: string;
}

export function PendingAccessRequestsCard({
  empreendimentoId,
  canWrite = true,
  onChanged,
}: {
  empreendimentoId: string;
  canWrite?: boolean;
  onChanged?: () => void;
}) {
  const [requests, setRequests] = useState<PendingAccessRequest[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadRequests = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (empreendimentoId && empreendimentoId !== "todos") {
        qs.set("empreendimentoId", empreendimentoId);
      }
      const res = await fetch(`/api/cms/access-requests?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as { requests?: PendingAccessRequest[] };
      const pending = (json.requests ?? []).filter((r) => r.status === "pendente");
      setRequests(pending);
    } catch {
      // Silencia erro de rede temporário para não bloquear o dashboard
    }
  }, [empreendimentoId]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleDecision = async (reqItem: PendingAccessRequest, action: "approve" | "reject") => {
    setBusyId(reqItem.id);
    try {
      const res = await fetch("/api/cms/access-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: reqItem.id, action }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Não foi possível processar a solicitação.");
      setRequests((prev) => prev.filter((r) => r.id !== reqItem.id));
      toast(
        action === "approve"
          ? `Acesso aprovado para ${reqItem.nome} (${reqItem.unidade_identificacao}).`
          : `Solicitação de ${reqItem.nome} recusada.`,
        "ok",
      );
      onChanged?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao decidir solicitação.", "error");
    } finally {
      setBusyId(null);
    }
  };

  if (requests.length === 0) return null;

  return (
    <div className="mb-6 rounded-2xl border-2 border-amber-300 bg-amber-50/90 p-5 shadow-xs dark:border-amber-500/50 dark:bg-amber-950/25">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-200/80 text-lg dark:bg-amber-500/20">
            🔔
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-amber-950 dark:text-amber-100">
                Solicitações de Acesso Aguardando Liberação
              </h2>
              <Badge color="warning">{requests.length}</Badge>
            </div>
            <p className="text-xs text-amber-800/80 dark:text-amber-200/75">
              Lojistas e colaboradores aguardando liberação para abertura de chamados via IA.
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-2.5">
        {requests.map((r) => {
          const isBusy = busyId === r.id;
          return (
            <div
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200/90 bg-white/95 px-4 py-3 dark:border-amber-900/60 dark:bg-gray-900/90"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-gray-900 dark:text-white">{r.nome}</span>
                  <Badge color="brand">{r.empreendimento_nome}</Badge>
                  <span className="text-xs font-medium text-gray-600 dark:text-gray-300">
                    {r.unidade_identificacao}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  {r.email} · {r.telefone} · Perfil: {r.perfil_solicitado} ·{" "}
                  {fmtDateTime(r.criado_em)}
                </p>
              </div>

              {canWrite && (
                <div className="flex items-center gap-2">
                  <Btn
                    size="sm"
                    disabled={isBusy}
                    onClick={() => handleDecision(r, "approve")}
                    className="bg-emerald-600 hover:bg-emerald-700"
                  >
                    {isBusy ? "..." : "Aprovar"}
                  </Btn>
                  <Btn
                    variant="danger"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => handleDecision(r, "reject")}
                  >
                    Recusar
                  </Btn>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
