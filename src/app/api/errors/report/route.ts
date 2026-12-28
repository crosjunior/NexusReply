import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionContext } from "@/lib/supabase/server";
import { reportPlatformError } from "@/lib/errors/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reportSchema = z.object({
  codigo: z.string().min(2).max(40).optional(),
  feature: z.string().max(120).optional().nullable(),
  screen: z.string().max(300).optional().nullable(),
  actionTrigger: z.string().max(200).optional().nullable(),
  screenData: z.record(z.string(), z.unknown()).optional().nullable(),
  collections: z.array(z.string().max(80)).max(30).optional().nullable(),
  logs: z.string().max(4000).optional().nullable(),
  digest: z.string().max(120).optional().nullable(),
  message: z.string().max(1000).optional().nullable(),
});

// Simple per-IP rate limit in memory to prevent abuse of public error reporting
const rateMap = new Map<string, { count: number; resetAt: number }>();

function allowRate(ip: string): boolean {
  const now = Date.now();
  const entry = rateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 10) return false;
  entry.count += 1;
  return true;
}

export async function POST(req: NextRequest) {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "unknown";
    if (!allowRate(ip)) {
      return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
    }

    const body = await req.json().catch(() => null);
    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "invalid_payload" }, { status: 400 });
    }

    const session = await getSessionContext().catch(() => null);
    const data = parsed.data;
    const workspaceId = session?.workspaceId ?? process.env.DEFAULT_ERROR_WORKSPACE_ID ?? null;
    if (!workspaceId) {
      // Sem workspace vinculado não há FK válida para platform_error_tickets; loga no servidor.
      console.error("[api/errors/report] unauthenticated client error:", {
        screen: data.screen,
        feature: data.feature,
        message: data.message,
        digest: data.digest,
      });
      return NextResponse.json({ ok: true, protocolo: null });
    }

    const res = await reportPlatformError({
      workspaceId,
      workspaceName: session?.workspaceName ?? null,
      codigo: data.codigo || "[UI:RENDER_ERR]",
      descricao: data.message
        ? `Falha na interface: ${data.message.slice(0, 220)}`
        : "Falha inesperada na renderização da interface.",
      origem: data.screen || req.headers.get("referer") || null,
      canal: "crm",
      severidade: "high",
      relatorio: data.digest ? `Digest Next.js: ${data.digest}` : null,
      reportadoPorUserId: session?.user?.id ?? null,
      reportadoPorEmail: session?.user?.email ?? null,
      forensic: {
        feature: data.feature || "ui.error_boundary",
        screen: data.screen || null,
        actionTrigger: data.actionTrigger || null,
        screenData: data.screenData ?? null,
        collections: data.collections ?? null,
        logs: data.logs || data.message || null,
      },
      deduplicateWindowHours: 24,
      sendEmail: true,
    });

    return NextResponse.json({
      ok: true,
      protocolo: res.ticket?.protocolo ?? null,
    });
  } catch (err) {
    console.error("[api/errors/report] erro interno:", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, protocolo: null }, { status: 500 });
  }
}
