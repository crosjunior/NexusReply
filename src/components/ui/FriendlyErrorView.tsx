"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, RefreshCw, X } from "lucide-react";
import { NexusCRMLogo } from "@/components/brand/NexusCRMLogo";
import {
  FRIENDLY_INSTABILITY_MESSAGE,
  generateErrorProtocol,
} from "@/lib/errors/types";
import {
  collectSanitizedScreenData,
  getLastActionTrigger,
  reportClientError,
} from "@/lib/errors/client-tracker";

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
  const [protocolo, setProtocolo] = useState<string>(() => generateErrorProtocol());

  useEffect(() => {
    if (reportedRef.current) return;
    reportedRef.current = true;

    void reportClientError({
      codigo: "[UI:RENDER_ERR]",
      correlationId: protocolo,
      feature,
      screen: typeof window !== "undefined" ? window.location.pathname : "/",
      actionTrigger: getLastActionTrigger() || "Renderização de página / Error Boundary",
      screenData: collectSanitizedScreenData(),
      message: error?.message || "Erro inesperado na interface",
      stack: [error?.name, error?.message, error?.stack].filter(Boolean).join("\n"),
      logs: error?.digest ? [`Next.js digest: ${error.digest}`] : [],
      bypassDedup: true,
    }).then((finalProtocol) => {
      if (finalProtocol && finalProtocol !== protocolo) {
        setProtocolo(finalProtocol);
      }
    });
  }, [error, feature, protocolo]);

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-6">
      <div
        role="alert"
        aria-live="assertive"
        className="w-full max-w-lg rounded-2xl border border-amber-200 bg-white p-8 shadow-sm text-center"
      >
        <NexusCRMLogo variant="horizontal" tone="light" className="mx-auto mb-5 h-7 w-auto" />
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600">
          <AlertTriangle className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-semibold text-zinc-900">
          Ops! Tivemos uma instabilidade temporária
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-600">
          {FRIENDLY_INSTABILITY_MESSAGE}
        </p>
        <div className="mt-4 inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 font-mono text-xs text-zinc-700">
          Protocolo de atendimento: <strong>{protocolo}</strong>
        </div>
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
