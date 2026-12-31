import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { NextResponse, type NextRequest } from "next/server";
import {
  buildFriendlyErrorMessage,
  generateErrorProtocol,
  isValidErrorProtocol,
  sanitizeLogText,
} from "./types";

export interface TableAccess {
  table: string;
  operation: string;
  durationMs?: number;
  failed?: boolean;
}

export interface RequestAuditStore {
  correlationId: string;
  feature?: string;
  route: string;
  userId?: string;
  collections: TableAccess[];
  logs: Array<{ ts: string; level: string; msg: string }>;
}

export const auditContext = new AsyncLocalStorage<RequestAuditStore>();

export function trackCollectionAccess(entry: TableAccess): void {
  const store = auditContext.getStore();
  if (!store) return;
  if (store.collections.length < 100) {
    store.collections.push(entry);
  }
}

export function appendAuditLog(level: "info" | "warn" | "error", msg: string): void {
  const store = auditContext.getStore();
  if (!store) return;
  if (store.logs.length < 60) {
    store.logs.push({
      ts: new Date().toISOString(),
      level,
      msg: sanitizeLogText(msg, 400),
    });
  }
}

export function getTrackedCollectionNames(): string[] {
  const store = auditContext.getStore();
  if (!store) return [];
  const unique = new Set<string>();
  for (const item of store.collections) {
    if (item.table) unique.add(item.table);
  }
  return Array.from(unique);
}

/**
 * Envolve um cliente supabase-js em um Proxy leve que registra automaticamente
 * chamadas `.from(tabela)` e `.rpc(fn)` no AsyncLocalStorage ativo.
 * Fora de um `auditContext.run`, o overhead é apenas um `getStore()` nulo.
 */
export function wrapSupabaseWithAuditTracking<T extends object>(client: T): T {
  return new Proxy(client, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop === "from" && typeof value === "function") {
        return (...args: unknown[]) => {
          const relation = typeof args[0] === "string" ? args[0] : "";
          if (relation && auditContext.getStore()) {
            trackCollectionAccess({ table: relation, operation: "from" });
          }
          return value.apply(target, args);
        };
      }
      if (prop === "rpc" && typeof value === "function") {
        return (...args: unknown[]) => {
          const fn = typeof args[0] === "string" ? args[0] : "";
          if (fn && auditContext.getStore()) {
            trackCollectionAccess({ table: `rpc:${fn}`, operation: "rpc" });
          }
          return value.apply(target, args);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

export interface WithAuditContextOptions {
  feature?: string;
  onUnhandledError?: (err: unknown, store: RequestAuditStore) => Promise<void> | void;
}

export async function withAuditContext(
  req: NextRequest,
  handler: (store: RequestAuditStore) => Promise<NextResponse>,
  opts?: WithAuditContextOptions,
): Promise<NextResponse> {
  const headerReqId = req.headers.get("x-request-id")?.trim();
  const correlationId = isValidErrorProtocol(headerReqId)
    ? headerReqId
    : generateErrorProtocol();

  const store: RequestAuditStore = {
    correlationId,
    feature: opts?.feature ?? (req.headers.get("x-feature-id")?.trim() || undefined),
    route: `${req.method} ${req.nextUrl.pathname}`,
    collections: [],
    logs: [],
  };

  return auditContext.run(store, async () => {
    try {
      const res = await handler(store);
      if (!res.headers.get("x-request-id")) {
        res.headers.set("x-request-id", correlationId);
      }
      return res;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      appendAuditLog("error", errMsg);
      if (opts?.onUnhandledError) {
        try {
          await opts.onUnhandledError(err, store);
        } catch {
          // nunca mascara resposta amigável
        }
      } else {
        console.error(
          `[audit-context] exceção não tratada (${correlationId}) ${store.route}:`,
          sanitizeLogText(errMsg, 500),
        );
      }
      const res = NextResponse.json(
        {
          ok: false,
          code: "INTERNAL_UNEXPECTED_ERROR",
          correlationId,
          protocolo: correlationId,
          message: buildFriendlyErrorMessage(correlationId),
        },
        { status: 500 },
      );
      res.headers.set("x-request-id", correlationId);
      return res;
    }
  });
}
