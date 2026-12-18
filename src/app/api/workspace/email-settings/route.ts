import { NextResponse, type NextRequest } from "next/server";
import { getSessionContext } from "@/lib/supabase/server";
import { normalizeProfile } from "@/lib/crm/rbac";
import { logAudit } from "@/lib/crm/audit";
import {
  getWorkspaceSmtpPublicConfig,
  isSendableEmail,
  saveWorkspaceSmtpConfig,
  sendCompanyEmail,
  type SaveWorkspaceSmtpInput,
} from "@/lib/email/workspace-mailer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_PROFILES = new Set(["administrador", "diretor", "gestor"]);

async function authorizeEmailAdmin(requireWrite: boolean) {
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
        { error: "Apenas administradores ou gestores podem gerenciar o e-mail/SMTP da empresa." },
        { status: 403 },
      ),
    };
  }

  if (requireWrite && ctx.isReadOnlyGroupViewer) {
    return {
      error: NextResponse.json(
        { error: "Modo somente leitura no grupo. Apenas administradores desta empresa podem alterar o SMTP." },
        { status: 403 },
      ),
    };
  }

  return { ctx };
}

export async function GET() {
  const auth = await authorizeEmailAdmin(false);
  if ("error" in auth) return auth.error;

  try {
    const config = await getWorkspaceSmtpPublicConfig(auth.ctx.workspaceId);
    return NextResponse.json({
      ok: true,
      config,
      workspaceName: auth.ctx.workspaceName,
      canEdit: !auth.ctx.isReadOnlyGroupViewer,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro ao carregar configurações de e-mail.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = await authorizeEmailAdmin(true);
  if ("error" in auth) return auth.error;

  let body: SaveWorkspaceSmtpInput;
  try {
    body = (await req.json()) as SaveWorkspaceSmtpInput;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  try {
    const config = await saveWorkspaceSmtpConfig(
      auth.ctx.workspaceId,
      {
        enabled: Boolean(body.enabled),
        smtp_host: body.smtp_host ?? "",
        smtp_port: body.smtp_port ?? 587,
        smtp_user: body.smtp_user ?? "",
        smtp_pass: body.smtp_pass,
        smtp_from: body.smtp_from ?? "",
        smtp_secure: Boolean(body.smtp_secure),
      },
      auth.ctx.user.id,
    );

    await logAudit(auth.ctx.workspaceId, {
      actorUserId: auth.ctx.user.id,
      actorEmail: auth.ctx.user.email ?? undefined,
      action: "update",
      entity: "workspace_email_settings",
      summary: config.enabled
        ? `SMTP da empresa ativado (${config.smtp_host}:${config.smtp_port}, remetente ${config.smtp_from})`
        : "SMTP da empresa desativado (usando fallback global se configurado)",
    }).catch(() => {});

    return NextResponse.json({ ok: true, config });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Falha ao salvar configuração SMTP.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await authorizeEmailAdmin(true);
  if ("error" in auth) return auth.error;

  let body: { action?: string; to?: string };
  try {
    body = (await req.json()) as { action?: string; to?: string };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  if (body.action !== "test") {
    return NextResponse.json({ error: "Ação não suportada." }, { status: 400 });
  }

  const targetEmail = (body.to ?? "").trim();
  if (!isSendableEmail(targetEmail)) {
    return NextResponse.json({ error: "Informe um endereço de e-mail válido para o teste." }, { status: 400 });
  }

  const wsName = auth.ctx.workspaceName || "Sua Empresa";
  const nowStr = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const publicCfg = await getWorkspaceSmtpPublicConfig(auth.ctx.workspaceId);

  const result = await sendCompanyEmail({
    workspaceId: auth.ctx.workspaceId,
    to: targetEmail,
    subject: `[Teste de E-mail] ${wsName} — Configuração validada`,
    text: [
      `Olá!`,
      ``,
      `Este é um e-mail de teste disparado pela plataforma para validar o envio da empresa "${wsName}".`,
      `Data/hora: ${nowStr} (Brasília)`,
      ``,
      `Se você recebeu esta mensagem, os convites de agenda, aprovações de acesso e notificações por e-mail estão operando normalmente.`,
    ].join("\n"),
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #18181b; max-width: 560px;">
        <h2 style="margin: 0 0 10px; font-size: 18px; color: #1d4ed8;">Teste de E-mail — ${wsName}</h2>
        <p style="margin: 0 0 12px; font-size: 14px; color: #3f3f46;">
          Este é um e-mail de teste disparado pela plataforma para validar o envio da empresa <strong>${wsName}</strong>.
        </p>
        <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 12px 14px; font-size: 13px; color: #166534;">
          <strong>Status:</strong> Envio realizado com sucesso em ${nowStr} (horário de Brasília).
        </div>
        <p style="margin: 12px 0 0; font-size: 12px; color: #52525b;">
          Convites de reunião (.ics), aprovações de acesso e formulários do site utilizarão esta configuração automaticamente.
        </p>
      </div>
    `.trim(),
    fromName: wsName,
    // Quando o SMTP da empresa está explicitamente ativo, reporta erro direto dele no teste
    allowFallback: !publicCfg.enabled,
  });

  if (!result.sent) {
    return NextResponse.json(
      {
        ok: false,
        sent: false,
        provider: result.provider,
        error: result.error || "Não foi possível enviar o e-mail de teste.",
      },
      { status: 422 },
    );
  }

  return NextResponse.json({
    ok: true,
    sent: true,
    provider: result.provider,
    recipients: result.recipients,
  });
}
