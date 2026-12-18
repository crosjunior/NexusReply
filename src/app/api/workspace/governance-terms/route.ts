import { NextResponse, type NextRequest } from "next/server";
import { getSessionContext } from "@/lib/supabase/server";
import { normalizeProfile } from "@/lib/crm/rbac";
import { logAudit } from "@/lib/crm/audit";
import {
  DEFAULT_EMAIL_LEGAL_FOOTER,
  DEFAULT_TERMS_CONTENT,
  DEFAULT_TERMS_TITLE,
  DEFAULT_TERMS_VERSION,
  GOVERNANCE_CHANNELS,
  listGovernanceConsentLogs,
  listWorkspaceGovernance,
  upsertChannelGovernance,
  type GovernanceChannel,
  type UpsertChannelGovernanceInput,
} from "@/lib/governance/terms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_PROFILES = new Set(["administrador", "diretor", "gestor"]);

async function authorizeGovernanceAdmin(requireWrite: boolean) {
  const ctx = await getSessionContext();
  if (!ctx) {
    return { error: NextResponse.json({ error: "Não autenticado." }, { status: 401 }) };
  }

  const profile = ctx.workspace.isSuperAdmin
    ? "administrador"
    : normalizeProfile(ctx.accessProfile ?? undefined, ctx.role ?? undefined);

  const isAllowed =
    ctx.workspace.isSuperAdmin ||
    ctx.role === "owner" ||
    ctx.role === "admin" ||
    ALLOWED_PROFILES.has(profile);

  if (!isAllowed) {
    return {
      error: NextResponse.json(
        { error: "Apenas administradores ou gestores podem gerenciar governança e termos da empresa." },
        { status: 403 },
      ),
    };
  }

  if (requireWrite && ctx.isReadOnlyGroupViewer) {
    return {
      error: NextResponse.json(
        { error: "Modo somente leitura no grupo. Apenas administradores desta empresa podem editar os termos." },
        { status: 403 },
      ),
    };
  }

  return { ctx };
}

export async function GET(req: NextRequest) {
  const auth = await authorizeGovernanceAdmin(false);
  if ("error" in auth) return auth.error;

  const limitParam = Number(req.nextUrl.searchParams.get("limit") || 50);
  const limit = Number.isFinite(limitParam) ? Math.min(200, Math.max(10, limitParam)) : 50;

  try {
    const [configs, logs] = await Promise.all([
      listWorkspaceGovernance(auth.ctx.workspaceId),
      listGovernanceConsentLogs(auth.ctx.workspaceId, limit),
    ]);

    return NextResponse.json({
      ok: true,
      configs,
      logs,
      defaults: {
        terms_version: DEFAULT_TERMS_VERSION,
        terms_title: DEFAULT_TERMS_TITLE,
        terms_content: DEFAULT_TERMS_CONTENT,
        email_legal_footer: DEFAULT_EMAIL_LEGAL_FOOTER,
      },
      workspaceName: auth.ctx.workspaceName,
      canEdit: !auth.ctx.isReadOnlyGroupViewer,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro ao carregar governança e termos.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await authorizeGovernanceAdmin(true);
  if ("error" in auth) return auth.error;

  let body: Partial<UpsertChannelGovernanceInput> & { channel?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const rawChannel = String(body.channel ?? "").trim().toLowerCase();
  if (!(GOVERNANCE_CHANNELS as readonly string[]).includes(rawChannel)) {
    return NextResponse.json(
      { error: "Canal inválido. Use webchat, whatsapp, instagram ou default." },
      { status: 400 },
    );
  }
  const channel = rawChannel as GovernanceChannel;

  try {
    const config = await upsertChannelGovernance(
      auth.ctx.workspaceId,
      channel,
      {
        require_terms_acceptance: Boolean(body.require_terms_acceptance),
        show_terms_link: Boolean(body.show_terms_link),
        allow_email_transcript: Boolean(body.allow_email_transcript),
        terms_version: String(body.terms_version ?? DEFAULT_TERMS_VERSION),
        terms_title: String(body.terms_title ?? ""),
        terms_content: String(body.terms_content ?? ""),
        email_legal_footer: String(body.email_legal_footer ?? ""),
      },
      auth.ctx.user.id,
    );

    await logAudit(auth.ctx.workspaceId, {
      actorUserId: auth.ctx.user.id,
      actorEmail: auth.ctx.user.email ?? undefined,
      action: "update",
      entity: "workspace_channel_governance",
      summary: `Termos de governança atualizados para o canal ${channel} (v${config.terms_version})`,
      after: {
        channel,
        require_terms_acceptance: config.require_terms_acceptance,
        show_terms_link: config.show_terms_link,
        allow_email_transcript: config.allow_email_transcript,
        terms_version: config.terms_version,
        terms_title: config.terms_title,
      },
    }).catch(() => {});

    const configs = await listWorkspaceGovernance(auth.ctx.workspaceId);

    return NextResponse.json({ ok: true, config, configs });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Falha ao salvar governança do canal.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
