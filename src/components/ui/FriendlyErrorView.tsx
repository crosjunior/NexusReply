"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, RefreshCw, X } from "lucide-react";
import { FRIENDLY_INSTABILITY_MESSAGE } from "@/lib/errors/types";

interface FriendlyErrorViewProps {
  error: Error & { digest?: string };
  reset?: () => void;
  feature?: string;
}

export function FriendlyErrorView({
  error,
  reset,
  feature = "ui.error_boundary",
}: FriendlyErrorViewProps) {
  const reportedRef = useRef(false);
  const [protocolo, setProtocolo] = useState<string | null>(null);

  useEffect(() => {
    if (reportedRef.current) return;
    reportedRef.current = true;

    const payload = {
      codigo: "[UI:RENDER_ERR]",
      feature,
      screen: typeof window !== "undefined" ? window.location.pathname : null,
      actionTrigger: "Renderização de página / Error Boundary",
      message: error?.message || "Erro inesperado na interface",
      digest: error?.digest || null,
      logs: [error?.name, error?.message, error?.stack].filter(Boolean).join("\n").slice(0, 3500),
    };

    void fetch("/api/errors/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { protocolo?: string | null } | null) => {
        if (json?.protocolo) setProtocolo(json.protocolo);
      })
      .catch(() => undefined);
  }, [error, feature]);

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl border border-amber-200 bg-white p-8 shadow-sm text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600">
          <AlertTriangle className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-semibold text-zinc-900">
          Ops! Tivemos uma instabilidade temporária
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-600">
          {FRIENDLY_INSTABILITY_MESSAGE}
        </p>
        {protocolo ? (
          <div className="mt-4 inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 font-mono text-xs text-zinc-700">
            Protocolo de atendimento: <strong>{protocolo}</strong>
          </div>
        ) : null}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {reset ? (
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800"
            >
              <RefreshCw className="h-4 w-4" />
              Tentar novamente
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50"
          >
            <X className="h-4 w-4" />
            Recarregar página
          </button>
        </div>
      </div>
    </div>
  );
}
