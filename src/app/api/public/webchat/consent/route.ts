import { NextResponse, type NextRequest } from "next/server";
import { buildPublicCorsHeaders, resolveCorsOrigin } from "@/lib/webchat/public-leads";
import {
  buildBuiltinGovernance,
  extractRequestIp,
  getChannelGovernance,
  normalizeGovernanceChannel,
  recordGovernanceEvent,
  resolvePublicWebchatWorkspace,
} from "@/lib/governance/terms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  return new NextResponse(null, {
    status: 204,
    headers: buildPublicCorsHeaders(origin),
  });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");

  let body: {
    publicKey?: string;
    slug?: string;
    sessionId?: string;
    channel?: string;
    leadName?: string;
    leadEmail?: string;
    termsVersion?: string;
  };

  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "JSON inválido." },
      { status: 400, headers: buildPublicCorsHeaders(origin) },
    );
  }

  const publicKey = (body.publicKey ?? req.headers.get("x-workspace-key") ?? "").trim();
  const slug = (body.slug ?? "").trim();
  const sessionId = (body.sessionId ?? "").trim();

  if (!publicKey && !slug) {
    return NextResponse.json(
      { ok: false, error: "Informe publicKey ou slug do atendimento." },
      { status: 400, headers: buildPublicCorsHeaders(origin) },
    );
  }

  if (!sessionId) {
    return NextResponse.json(
      { ok: false, error: "sessionId é obrigatório para registrar o aceite." },
      { status: 400, headers: buildPublicCorsHeaders(origin) },
    );
  }

  const resolved = await resolvePublicWebchatWorkspace({ publicKey, slug });
  if (!resolved?.workspaceId) {
    return NextResponse.json(
      { ok: false, error: "Widget ou empresa não encontrados." },
      { status: 404, headers: buildPublicCorsHeaders(origin) },
    );
  }

  const corsOrigin = origin ? resolveCorsOrigin(origin, resolved.allowedOrigins) : null;
  const headers = {
    ...buildPublicCorsHeaders(corsOrigin ?? origin),
    "Cache-Control": "no-store, max-age=0",
  };

  const channel = normalizeGovernanceChannel(body.channel ?? "webchat");
  const governance = await getChannelGovernance(resolved.workspaceId, channel).catch(() =>
    buildBuiltinGovernance(resolved.workspaceId, channel),
  );

  const effectiveVersion = (body.termsVersion ?? "").trim() || governance.terms_version;
  const ipAddress = extractRequestIp(req.headers);
  const userAgent = req.headers.get("user-agent");

  const recorded = await recordGovernanceEvent({
    workspaceId: resolved.workspaceId,
    channel,
    eventType: "terms_accepted",
    sessionId,
    leadName: body.leadName ?? null,
    leadEmail: body.leadEmail ?? null,
    termsVersion: effectiveVersion,
    termsSnapshot: governance.terms_content,
    ipAddress,
    userAgent,
    metadata: {
      terms_title: governance.terms_title,
      resolved_from: governance.resolved_from,
      origin: origin ?? null,
      referer: req.headers.get("referer") ?? null,
    },
  });

  return NextResponse.json(
    {
      ok: true,
      acceptedAt: recorded.createdAt,
      termsVersion: effectiveVersion,
    },
    { status: 200, headers },
  );
}
