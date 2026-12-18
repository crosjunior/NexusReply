import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { buildPublicCorsHeaders, resolveCorsOrigin } from "@/lib/webchat/public-leads";
import { isSendableEmail, sendCompanyEmail } from "@/lib/email/workspace-mailer";
import {
  buildBuiltinGovernance,
  buildTranscriptEmailHtmlAndText,
  extractRequestIp,
  getChannelGovernance,
  recordGovernanceEvent,
  resolvePublicWebchatWorkspace,
  type TranscriptMessageInput,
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
    leadName?: string;
    leadEmail?: string;
    messages?: Array<{ role?: string; text?: string; createdAt?: string }>;
    acceptedAt?: string;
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
  const leadName = (body.leadName ?? "").trim();
  const leadEmail = (body.leadEmail ?? "").trim().toLowerCase();

  if (!publicKey && !slug) {
    return NextResponse.json(
      { ok: false, error: "Informe publicKey ou slug do atendimento." },
      { status: 400, headers: buildPublicCorsHeaders(origin) },
    );
  }

  if (leadName.length < 2) {
    return NextResponse.json(
      { ok: false, error: "Informe seu nome completo para receber o registro da conversa." },
      { status: 400, headers: buildPublicCorsHeaders(origin) },
    );
  }

  if (!isSendableEmail(leadEmail)) {
    return NextResponse.json(
      { ok: false, error: "Informe um endereço de e-mail válido." },
      { status: 400, headers: buildPublicCorsHeaders(origin) },
    );
  }

  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  const messages: TranscriptMessageInput[] = rawMessages
    .filter((m) => m && typeof m.text === "string" && m.text.trim().length > 0)
    .map((m) => ({
      role: m.role === "user" ? "user" : "assistant",
      text: String(m.text).trim(),
      createdAt: typeof m.createdAt === "string" ? m.createdAt : undefined,
    }));

  if (messages.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Não há mensagens na conversa para enviar por e-mail." },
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

  const db = admin();
  const [wsRes, governance] = await Promise.all([
    db
      .from("workspaces")
      .select("id, name, trade_name")
      .eq("id", resolved.workspaceId)
      .maybeSingle(),
    getChannelGovernance(resolved.workspaceId, "webchat").catch(() =>
      buildBuiltinGovernance(resolved.workspaceId, "webchat"),
    ),
  ]);

  if (!governance.allow_email_transcript) {
    return NextResponse.json(
      {
        ok: false,
        error: "O envio do registro de conversa por e-mail está desabilitado para este canal.",
      },
      { status: 403, headers },
    );
  }

  const companyName =
    (typeof wsRes.data?.trade_name === "string" && wsRes.data.trade_name.trim()) ||
    (typeof wsRes.data?.name === "string" && wsRes.data.name.trim()) ||
    "Atendimento";

  const effectiveVersion = (body.termsVersion ?? "").trim() || governance.terms_version;

  const { html, text } = buildTranscriptEmailHtmlAndText({
    companyName,
    leadName,
    leadEmail,
    messages,
    legalFooter: governance.email_legal_footer,
    acceptedAt: body.acceptedAt ?? null,
    termsVersion: effectiveVersion,
  });

  const sendResult = await sendCompanyEmail({
    workspaceId: resolved.workspaceId,
    to: leadEmail,
    subject: `Registro da sua conversa — ${companyName}`,
    html,
    text,
    fromName: companyName,
  });

  if (!sendResult.sent) {
    return NextResponse.json(
      {
        ok: false,
        error:
          sendResult.error ||
          "Não foi possível enviar o e-mail com o registro da conversa no momento.",
      },
      { status: 422, headers },
    );
  }

  const sentAt = new Date().toISOString();
  const ipAddress = extractRequestIp(req.headers);
  const userAgent = req.headers.get("user-agent");

  await recordGovernanceEvent({
    workspaceId: resolved.workspaceId,
    channel: "webchat",
    eventType: "transcript_emailed",
    sessionId: body.sessionId?.trim() || null,
    leadName,
    leadEmail,
    termsVersion: effectiveVersion,
    termsSnapshot: governance.email_legal_footer,
    ipAddress,
    userAgent,
    metadata: {
      provider: sendResult.provider,
      messageCount: messages.length,
      acceptedAt: body.acceptedAt ?? null,
      sentAt,
    },
  });

  return NextResponse.json(
    {
      ok: true,
      provider: sendResult.provider,
      sentAt,
    },
    { status: 200, headers },
  );
}
