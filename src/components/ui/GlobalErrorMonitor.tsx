"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, X } from "lucide-react";
import {
  FRIENDLY_INSTABILITY_MESSAGE,
  generateErrorProtocol,
  isValidErrorProtocol,
  sanitizeLogText,
} from "@/lib/errors/types";
import {
  collectSanitizedScreenData,
  flushPendingClientReports,
  getLastActionTrigger,
  recordBreadcrumb,
  reportClientError,
} from "@/lib/errors/client-tracker";

interface ActiveAlert {
  protocolo: string;
}

function describeClickedElement(target: EventTarget | null): string {
  if (!(target instanceof Element)) return "";
  const interactive = target.closest("button, a, [role='button'], input[type='submit']");
  if (!interactive) return "";
  const label =
    interactive.getAttribute("aria-label") ||
    interactive.textContent?.trim() ||
    interactive.getAttribute("title") ||
    interactive.getAttribute("name") ||
    interactive.tagName.toLowerCase();
  return label.replace(/\s+/g, " ").trim().slice(0, 120);
}

function isSameOriginApi(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.origin === window.location.origin && parsed.pathname.startsWith("/api/");
  } catch {
    return false;
  }
}

export function GlobalErrorMonitor() {
  const [alert, setAlert] = useState<ActiveAlert | null>(null);

  useEffect(() => {
    const showFriendlyAlert = (protocolo: string) => {
      setAlert({ protocolo });
    };

    // 1. Breadcrumbs de clique (captura antes de event handlers)
    const onClick = (ev: MouseEvent) => {
      const desc = describeClickedElement(ev.target);
      if (desc) recordBreadcrumb("click", desc);
    };
    document.addEventListener("click", onClick, true);

    // 2. Breadcrumbs de console.error (sem alterar comportamento original)
    const originalConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      try {
        const text = args
          .map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : String(a)))
          .join(" ");
        recordBreadcrumb("console.error", text);
      } catch {
        // ignore
      }
      originalConsoleError.apply(console, args);
    };

    // 3. Camada global: erros JS síncronos e promises não tratadas
    const onWindowError = (ev: ErrorEvent) => {
      const msg = ev.message || ev.error?.message || "Erro inesperado de execução";
      // Ignora ruídos benignos de ResizeObserver
      if (/ResizeObserver loop/i.test(msg)) return;
      const protocolo = generateErrorProtocol();
      showFriendlyAlert(protocolo);
      void reportClientError({
        codigo: "[UI:WINDOW_ERR]",
        correlationId: protocolo,
        feature: "ui.global_error_listener",
        message: msg,
        stack: ev.error?.stack || `${ev.filename || ""}:${ev.lineno || 0}:${ev.colno || 0}`,
      });
    };

    const onUnhandledRejection = (ev: PromiseRejectionEvent) => {
      const reason = ev.reason;
      const msg =
        reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "Rejeição assíncrona não tratada";
      if (/AbortError/i.test(msg) && navigator.onLine !== false) return;
      const protocolo = generateErrorProtocol();
      showFriendlyAlert(protocolo);
      void reportClientError({
        codigo: "[UI:PROMISE_ERR]",
        correlationId: protocolo,
        feature: "ui.unhandled_rejection",
        message: msg,
        stack: reason instanceof Error ? reason.stack : undefined,
      });
    };

    window.addEventListener("error", onWindowError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);

    // 4. Camada de chamadas assíncronas (fetch same-origin /api/*)
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const rawUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;

      if (!isSameOriginApi(rawUrl)) {
        return originalFetch(input, init);
      }

      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      const isSilent = headers.get("x-silent-error") === "1";
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
      let pathname = rawUrl;
      try {
        pathname = new URL(rawUrl, window.location.origin).pathname;
      } catch {
        // ignore
      }

      if (
        isSilent ||
        pathname.startsWith("/api/errors/report") ||
        (method === "GET" && pathname === "/api/health")
      ) {
        return originalFetch(input, init);
      }

      const existingReqId = headers.get("x-request-id");
      const reqId = isValidErrorProtocol(existingReqId)
        ? existingReqId
        : generateErrorProtocol();
      headers.set("x-request-id", reqId);

      const nextInit: RequestInit = { ...init, headers };
      recordBreadcrumb("fetch", `${method} ${pathname}`);

      try {
        const res = await originalFetch(input, nextInit);
        if (res.status >= 500) {
          const headerCorr = res.headers.get("x-request-id");
          let bodyCorr: string | null = null;
          try {
            const cloned = (await res.clone().json()) as Record<string, unknown> | null;
            if (cloned && typeof cloned.correlationId === "string") bodyCorr = cloned.correlationId;
            else if (cloned && typeof cloned.protocolo === "string") bodyCorr = cloned.protocolo;
          } catch {
            // resposta não é JSON
          }
          const finalProtocol = isValidErrorProtocol(headerCorr)
            ? headerCorr
            : isValidErrorProtocol(bodyCorr)
              ? bodyCorr
              : reqId;

          showFriendlyAlert(finalProtocol);
          void reportClientError({
            codigo: `[API:HTTP_${res.status}]`,
            correlationId: finalProtocol,
            feature: `api:${method} ${pathname}`,
            screen: window.location.pathname,
            actionTrigger: getLastActionTrigger(),
            screenData: collectSanitizedScreenData(),
            message: `HTTP ${res.status} em ${method} ${pathname}`,
            logs: [`HTTP ${res.status} ${sanitizeLogText(pathname, 200)}`],
          });
        }
        return res;
      } catch (err) {
        const errName = err instanceof Error ? err.name : "";
        const errMsg = err instanceof Error ? err.message : String(err);
        // Não dispara alerta para abort intencional com rede online
        if (errName === "AbortError" && navigator.onLine !== false) {
          throw err;
        }
        const finalProtocol = reqId;
        showFriendlyAlert(finalProtocol);
        void reportClientError({
          codigo: navigator.onLine === false ? "[NET:OFFLINE]" : "[NET:TIMEOUT_ERR]",
          correlationId: finalProtocol,
          feature: `api:${method} ${pathname}`,
          screen: window.location.pathname,
          actionTrigger: getLastActionTrigger(),
          screenData: collectSanitizedScreenData(),
          message: `Falha de rede/timeout em ${method} ${pathname}: ${errMsg}`,
          stack: err instanceof Error ? err.stack : undefined,
        });
        throw err;
      }
    };

    // 5. Reenvia relatórios enfileirados quando a conexão voltar
    const onOnline = () => {
      void flushPendingClientReports();
    };
    window.addEventListener("online", onOnline);

    return () => {
      document.removeEventListener("click", onClick, true);
      console.error = originalConsoleError;
      window.removeEventListener("error", onWindowError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
      window.fetch = originalFetch;
      window.removeEventListener("online", onOnline);
    };
  }, []);

  if (!alert) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed inset-x-4 bottom-4 z-[9999] mx-auto max-w-lg rounded-2xl border border-amber-300 bg-white p-4 shadow-xl dark:border-amber-500/40 dark:bg-zinc-900"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
            Possível instabilidade temporária
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
            {FRIENDLY_INSTABILITY_MESSAGE}
          </p>
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 font-mono text-[11px] text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
            Protocolo: <strong>{alert.protocolo}</strong>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-white dark:text-zinc-900"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Recarregar página
            </button>
            <button
              type="button"
              onClick={() => setAlert(null)}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
            >
              Fechar
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setAlert(null)}
          aria-label="Fechar aviso"
          className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
