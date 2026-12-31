import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import {
  buildFriendlyErrorMessage,
  generateErrorProtocol,
  isValidErrorProtocol,
  sanitizeLogText,
} from "./types";
import {
  appendAuditLog,
  auditContext,
  getTrackedCollectionNames,
  trackCollectionAccess,
  wrapSupabaseWithAuditTracking,
  type RequestAuditStore,
  type TableAccess,
} from "./audit-store";

export {
  appendAuditLog,
  auditContext,
  getTrackedCollectionNames,
  trackCollectionAccess,
  wrapSupabaseWithAuditTracking,
  type RequestAuditStore,
  type TableAccess,
};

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
