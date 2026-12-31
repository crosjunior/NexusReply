import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionContext } from "@/lib/supabase/server";
import { dispatchStandaloneSupportEmail, reportPlatformError } from "@/lib/errors/service";
import { appendAuditLog, getTrackedCollectionNames, withAuditContext } from "@/lib/errors/request-context";
import {
  buildFriendlyErrorMessage,
  isValidErrorProtocol,
  sanitizeLogText,
} from "@/lib/errors/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reportSchema = z.object({
  codigo: z.string().min(2).max(40).optional(),
  correlationId: z.string().max(60).optional().nullable(),
  protocolo: z.string().max(60).optional().nullable(),
  feature: z.string().max(120).optional().nullable(),
  screen: z.string().max(300).optional().nullable(),
  actionTrigger: z.string().max(200).optional().nullable(),
  screenData: z.record(z.string(), z.unknown()).optional().nullable(),
  collections: z.array(z.string().max(80)).max(30).optional().nullable(),
  logs: z.string().max(4000).optional().nullable(),
  stack: z.string().max(4000).optional().nullable(),
  digest: z.string().max(120).optional().nullable(),
  message: z.string().max(1000).optional().nullable(),
});

// Rate limit simples em memória por IP para proteger contra abuso/tempestade de alertas
const rateMap = new Map<string, { count: number; resetAt: number }>();

function allowRate(ip: string): boolean {
  const now = Date.now();
  const entry = rateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 20) return false;
  entry.count += 1;
  return true;
}

export async function POST(req: NextRequest) {
  return withAuditContext(
    req,
    async (store) => {
      try {
        const ip =
          req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          req.headers.get("x-real-ip") ||
          "unknown";
        if (!allowRate(ip)) {
          return NextResponse.json(
            { ok: false, error: "rate_limited", protocolo: store.correlationId },
            { status: 429 },
          );
        }

        const body = await req.json().catch(() => null);
        const parsed = reportSchema.safeParse(body);
        if (!parsed.success) {
          return NextResponse.json(
            { ok: false, error: "invalid_payload", protocolo: store.correlationId },
            { status: 400 },
          );
        }

        const data = parsed.data;
        const requestedProtocol =
          data.correlationId || data.protocolo || req.headers.get("x-request-id") || store.correlationId;
        const protocolo = isValidErrorProtocol(requestedProtocol)
          ? requestedProtocol.trim()
          : store.correlationId;
        store.correlationId = protocolo;

        appendAuditLog("info", `client error report received: ${data.feature || "unknown"}`);

        const session = await getSessionContext().catch(() => null);
        const workspaceId = session?.workspaceId ?? process.env.DEFAULT_ERROR_WORKSPACE_ID ?? null;
        const mergedCollections = Array.from(
          new Set([...(data.collections ?? []), ...getTrackedCollectionNames()].filter(Boolean)),
        );

        const forensic = {
          feature: data.feature || "ui.error_boundary",
          screen: data.screen || null,
          actionTrigger: data.actionTrigger || null,
          screenData: data.screenData ?? null,
          collections: mergedCollections,
          logs: data.logs || data.message || null,
          stack: data.stack || null,
        };

        const descricao = data.message
          ? `Falha na interface: ${sanitizeLogText(data.message, 220)}`
          : "Falha inesperada na renderização da interface.";
        const relatorio = data.digest ? `Digest Next.js: ${sanitizeLogText(data.digest, 120)}` : null;

        if (!workspaceId) {
          const standalone = await dispatchStandaloneSupportEmail({
            protocolo,
            codigo: data.codigo || "[UI:RENDER_ERR]",
            descricao,
            origem: data.screen || req.headers.get("referer") || null,
            canal: "crm",
            severidade: "high",
            relatorio,
            forensic,
            reportadoPorEmail: session?.user?.email ?? null,
          });

          const res = NextResponse.json({
            ok: true,
            protocolo: standalone.protocolo,
            correlationId: standalone.protocolo,
            deduplicated: standalone.deduplicated,
            emailSent: Boolean(standalone.emailResult?.sent),
          });
          res.headers.set("x-request-id", standalone.protocolo);
          return res;
        }

        const resReport = await reportPlatformError({
          workspaceId,
          workspaceName: session?.workspaceName ?? null,
          protocolo,
          codigo: data.codigo || "[UI:RENDER_ERR]",
          descricao,
          origem: data.screen || req.headers.get("referer") || null,
          canal: "crm",
          severidade: "high",
          relatorio,
          reportadoPorUserId: session?.user?.id ?? null,
          reportadoPorEmail: session?.user?.email ?? null,
          forensic,
          deduplicateWindowHours: 24,
          sendEmail: true,
        });

        const finalProtocol = resReport.ticket?.protocolo ?? protocolo;
        const res = NextResponse.json({
          ok: true,
          protocolo: finalProtocol,
          correlationId: finalProtocol,
          deduplicated: resReport.deduplicated,
          emailSent: Boolean(resReport.emailResult?.sent),
        });
        res.headers.set("x-request-id", finalProtocol);
        return res;
      } catch (err) {
        console.error(
          "[api/errors/report] erro interno:",
          err instanceof Error ? sanitizeLogText(err.message, 400) : String(err),
        );
        const res = NextResponse.json(
          {
            ok: false,
            code: "INTERNAL_UNEXPECTED_ERROR",
            protocolo: store.correlationId,
            correlationId: store.correlationId,
            message: buildFriendlyErrorMessage(store.correlationId),
          },
          { status: 500 },
        );
        res.headers.set("x-request-id", store.correlationId);
        return res;
      }
    },
    { feature: "errors.report" },
  );
}
