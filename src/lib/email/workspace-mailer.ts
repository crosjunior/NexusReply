import nodemailer from "nodemailer";
import { admin } from "../supabase/admin";
import { decrypt, encrypt } from "../crypto";

export type EmailProviderKind = "workspace_smtp" | "resend" | "smtp" | "none";

export interface WorkspaceSmtpConfig {
  workspace_id: string;
  enabled: boolean;
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  smtp_pass: string;
  smtp_from: string;
  smtp_secure: boolean;
  updated_at: string | null;
  updated_by: string | null;
}

export interface WorkspaceSmtpPublicConfig {
  workspace_id: string;
  enabled: boolean;
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  has_password: boolean;
  smtp_from: string;
  smtp_secure: boolean;
  updated_at: string | null;
  active_provider: EmailProviderKind;
  env_resend_configured: boolean;
  env_smtp_configured: boolean;
}

export interface SaveWorkspaceSmtpInput {
  enabled: boolean;
  smtp_host?: string | null;
  smtp_port?: number | string | null;
  smtp_user?: string | null;
  /** Deixe em branco/undefined para preservar a senha já salva. */
  smtp_pass?: string | null;
  smtp_from?: string | null;
  smtp_secure?: boolean;
}

export interface CompanyEmailAttachment {
  filename: string;
  content: string;
  contentType: string;
}

export interface SendCompanyEmailInput {
  workspaceId?: string | null;
  to: string | string[];
  replyTo?: string | null;
  subject: string;
  html?: string;
  text: string;
  attachments?: CompanyEmailAttachment[];
  icsContent?: string;
  icsFilename?: string;
  icsMethod?: "REQUEST" | "CANCEL";
  fromName?: string | null;
  /** Quando false, não faz fallback para Resend/SMTP global se o SMTP da empresa falhar. */
  allowFallback?: boolean;
}

export interface SendCompanyEmailResult {
  sent: boolean;
  provider: EmailProviderKind;
  recipients: string[];
  error?: string;
}

interface WorkspaceSmtpRow {
  workspace_id: string;
  enabled: boolean;
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_user: string | null;
  smtp_pass_enc: string | null;
  smtp_from: string | null;
  smtp_secure: boolean | null;
  updated_at: string | null;
  updated_by: string | null;
}

export interface WorkspaceMailerDeps {
  loadRow?: (workspaceId: string) => Promise<WorkspaceSmtpRow | null>;
  upsertRow?: (row: Omit<WorkspaceSmtpRow, "updated_at"> & { updated_at: string }) => Promise<void>;
  sendResend?: (payload: {
    apiKey: string;
    from: string;
    to: string[];
    replyTo?: string;
    subject: string;
    text: string;
    html?: string;
    attachments?: Array<{ filename: string; content: string; content_type: string }>;
  }) => Promise<{ ok: boolean; status: number; bodyText?: string }>;
  sendSmtp?: (opts: {
    host: string;
    port: number;
    secure: boolean;
    user?: string;
    pass?: string;
    from: string;
    to: string[];
    replyTo?: string;
    subject: string;
    text: string;
    html?: string;
    attachments?: CompanyEmailAttachment[];
    icsAttachment?: { filename: string; method: "REQUEST" | "CANCEL"; content: string };
  }) => Promise<void>;
  encryptFn?: (plain: string) => string;
  decryptFn?: (enc: string) => string;
  env?: Record<string, string | undefined>;
}

export function isSendableEmail(email?: string | null): email is string {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return false;
  if (clean.endsWith(".local") || clean.endsWith("@example.local")) return false;
  return true;
}

function isWorkspaceSmtpComplete(cfg: WorkspaceSmtpConfig | null): cfg is WorkspaceSmtpConfig {
  return Boolean(
    cfg &&
      cfg.enabled &&
      cfg.smtp_host.trim() &&
      cfg.smtp_user.trim() &&
      cfg.smtp_pass.trim() &&
      cfg.smtp_from.trim(),
  );
}

async function defaultLoadRow(workspaceId: string): Promise<WorkspaceSmtpRow | null> {
  try {
    const db = admin();
    const { data, error } = await db
      .from("workspace_email_settings")
      .select(
        "workspace_id, enabled, smtp_host, smtp_port, smtp_user, smtp_pass_enc, smtp_from, smtp_secure, updated_at, updated_by",
      )
      .eq("workspace_id", workspaceId)
      .maybeSingle<WorkspaceSmtpRow>();
    if (error) {
      // Tabela pode ainda não ter sido migrada em ambientes antigos
      if (!/relation .*workspace_email_settings.* does not exist/i.test(error.message ?? "")) {
        console.warn("[email/workspace-mailer] erro ao carregar workspace_email_settings:", error.message);
      }
      return null;
    }
    return data ?? null;
  } catch {
    return null;
  }
}

async function defaultUpsertRow(
  row: Omit<WorkspaceSmtpRow, "updated_at"> & { updated_at: string },
): Promise<void> {
  const db = admin();
  const { error } = await db
    .from("workspace_email_settings")
    .upsert(row, { onConflict: "workspace_id" });
  if (error) {
    throw new Error(`Falha ao salvar configuração SMTP da empresa: ${error.message}`);
  }
}

async function defaultSendResend(payload: {
  apiKey: string;
  from: string;
  to: string[];
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: Array<{ filename: string; content: string; content_type: string }>;
}): Promise<{ ok: boolean; status: number; bodyText?: string }> {
  const body: Record<string, unknown> = {
    from: payload.from,
    to: payload.to,
    subject: payload.subject,
    text: payload.text,
  };
  if (payload.html) body.html = payload.html;
  if (payload.replyTo) body.reply_to = payload.replyTo;
  if (payload.attachments && payload.attachments.length > 0) {
    body.attachments = payload.attachments;
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${payload.apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const bodyText = res.ok ? "" : await res.text().catch(() => "");
  return { ok: res.ok, status: res.status, bodyText };
}

async function defaultSendSmtp(opts: {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
  to: string[];
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: CompanyEmailAttachment[];
  icsAttachment?: { filename: string; method: "REQUEST" | "CANCEL"; content: string };
}): Promise<void> {
  const transporter = nodemailer.createTransport({
    host: opts.host,
    port: Number.isFinite(opts.port) ? opts.port : 587,
    secure: opts.secure,
    ...(opts.user && opts.pass ? { auth: { user: opts.user, pass: opts.pass } } : {}),
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 10_000,
  });

  await transporter.sendMail({
    from: opts.from,
    to: opts.to.join(", "),
    ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
    subject: opts.subject,
    text: opts.text,
    ...(opts.html ? { html: opts.html } : {}),
    ...(opts.attachments && opts.attachments.length > 0
      ? {
          attachments: opts.attachments.map((a) => ({
            filename: a.filename,
            content: a.content,
            contentType: a.contentType,
          })),
        }
      : {}),
    ...(opts.icsAttachment
      ? {
          icalEvent: {
            filename: opts.icsAttachment.filename,
            method: opts.icsAttachment.method,
            content: opts.icsAttachment.content,
          },
        }
      : {}),
  });
}

function formatFromAddress(rawFrom: string, fromName?: string | null): string {
  const trimmed = rawFrom.trim();
  if (!trimmed) return "";
  if (trimmed.includes("<") && trimmed.includes(">")) return trimmed;
  const cleanName = fromName?.replace(/[\r\n"<>]/g, " ").trim();
  if (cleanName) return `${cleanName} <${trimmed}>`;
  return trimmed;
}

export async function getWorkspaceSmtpConfig(
  workspaceId: string,
  deps?: WorkspaceMailerDeps,
): Promise<WorkspaceSmtpConfig | null> {
  if (!workspaceId) return null;
  const loadRow = deps?.loadRow ?? defaultLoadRow;
  const decryptFn = deps?.decryptFn ?? decrypt;

  const row = await loadRow(workspaceId);
  if (!row) return null;

  let plainPass = "";
  if (row.smtp_pass_enc) {
    try {
      plainPass = decryptFn(row.smtp_pass_enc);
    } catch (err) {
      console.warn(
        "[email/workspace-mailer] falha ao descriptografar smtp_pass_enc:",
        err instanceof Error ? err.message : String(err),
      );
      plainPass = "";
    }
  }

  const port = Number(row.smtp_port ?? 587);
  return {
    workspace_id: row.workspace_id,
    enabled: Boolean(row.enabled),
    smtp_host: (row.smtp_host ?? "").trim(),
    smtp_port: Number.isFinite(port) && port >= 1 && port <= 65535 ? port : 587,
    smtp_user: (row.smtp_user ?? "").trim(),
    smtp_pass: plainPass,
    smtp_from: (row.smtp_from ?? "").trim(),
    smtp_secure: Boolean(row.smtp_secure) || port === 465,
    updated_at: row.updated_at ?? null,
    updated_by: row.updated_by ?? null,
  };
}

export async function getWorkspaceSmtpPublicConfig(
  workspaceId: string,
  deps?: WorkspaceMailerDeps,
): Promise<WorkspaceSmtpPublicConfig> {
  const runtimeEnv = deps?.env ?? process.env;
  const loadRow = deps?.loadRow ?? defaultLoadRow;
  const row = workspaceId ? await loadRow(workspaceId) : null;

  const envResend = Boolean(runtimeEnv.RESEND_API_KEY?.trim());
  const envSmtp = Boolean(runtimeEnv.SMTP_HOST?.trim());

  const host = (row?.smtp_host ?? "").trim();
  const user = (row?.smtp_user ?? "").trim();
  const from = (row?.smtp_from ?? "").trim();
  const hasPassword = Boolean(row?.smtp_pass_enc);
  const enabled = Boolean(row?.enabled);
  const port = Number(row?.smtp_port ?? 587);
  const safePort = Number.isFinite(port) && port >= 1 && port <= 65535 ? port : 587;

  const wsReady = Boolean(enabled && host && user && hasPassword && from);
  const active_provider: EmailProviderKind = wsReady
    ? "workspace_smtp"
    : envResend
      ? "resend"
      : envSmtp
        ? "smtp"
        : "none";

  return {
    workspace_id: workspaceId,
    enabled,
    smtp_host: host,
    smtp_port: safePort,
    smtp_user: user,
    has_password: hasPassword,
    smtp_from: from,
    smtp_secure: Boolean(row?.smtp_secure),
    updated_at: row?.updated_at ?? null,
    active_provider,
    env_resend_configured: envResend,
    env_smtp_configured: envSmtp,
  };
}

export async function saveWorkspaceSmtpConfig(
  workspaceId: string,
  input: SaveWorkspaceSmtpInput,
  updatedBy?: string | null,
  deps?: WorkspaceMailerDeps,
): Promise<WorkspaceSmtpPublicConfig> {
  if (!workspaceId) {
    throw new Error("workspaceId obrigatório.");
  }

  const loadRow = deps?.loadRow ?? defaultLoadRow;
  const upsertRow = deps?.upsertRow ?? defaultUpsertRow;
  const encryptFn = deps?.encryptFn ?? encrypt;

  const existing = await loadRow(workspaceId);

  const enabled = Boolean(input.enabled);
  const smtp_host = (input.smtp_host ?? "").trim();
  const rawPort = input.smtp_port === undefined || input.smtp_port === null || input.smtp_port === ""
    ? 587
    : Number(input.smtp_port);
  if (!Number.isInteger(rawPort) || rawPort < 1 || rawPort > 65535) {
    throw new Error("Porta SMTP inválida (informe um número entre 1 e 65535).");
  }
  const smtp_user = (input.smtp_user ?? "").trim();
  const smtp_from = (input.smtp_from ?? "").trim();
  const smtp_secure = Boolean(input.smtp_secure);

  // Preserva senha criptografada existente se smtp_pass vier vazio/omitido
  const incomingPass = typeof input.smtp_pass === "string" ? input.smtp_pass.trim() : "";
  const smtp_pass_enc = incomingPass
    ? encryptFn(incomingPass)
    : existing?.smtp_pass_enc ?? null;

  if (enabled) {
    if (!smtp_host) {
      throw new Error("Informe o servidor SMTP (SMTP_HOST) para ativar o SMTP da empresa.");
    }
    if (!smtp_user) {
      throw new Error("Informe o usuário SMTP (SMTP_USER) para ativar o SMTP da empresa.");
    }
    if (!smtp_pass_enc) {
      throw new Error("Informe a senha SMTP (SMTP_PASS) para ativar o SMTP da empresa.");
    }
    if (!smtp_from || !smtp_from.includes("@")) {
      throw new Error("Informe um remetente válido (SMTP_FROM) para ativar o SMTP da empresa.");
    }
  }

  const nowIso = new Date().toISOString();
  await upsertRow({
    workspace_id: workspaceId,
    enabled,
    smtp_host: smtp_host || null,
    smtp_port: rawPort,
    smtp_user: smtp_user || null,
    smtp_pass_enc,
    smtp_from: smtp_from || null,
    smtp_secure,
    updated_at: nowIso,
    updated_by: updatedBy ?? null,
  });

  const runtimeEnv = deps?.env ?? process.env;
  const envResend = Boolean(runtimeEnv.RESEND_API_KEY?.trim());
  const envSmtp = Boolean(runtimeEnv.SMTP_HOST?.trim());
  const wsReady = Boolean(enabled && smtp_host && smtp_user && smtp_pass_enc && smtp_from);

  return {
    workspace_id: workspaceId,
    enabled,
    smtp_host,
    smtp_port: rawPort,
    smtp_user,
    has_password: Boolean(smtp_pass_enc),
    smtp_from,
    smtp_secure,
    updated_at: nowIso,
    active_provider: wsReady ? "workspace_smtp" : envResend ? "resend" : envSmtp ? "smtp" : "none",
    env_resend_configured: envResend,
    env_smtp_configured: envSmtp,
  };
}

export async function isAnyEmailConfigured(
  workspaceId?: string | null,
  deps?: WorkspaceMailerDeps,
): Promise<boolean> {
  const runtimeEnv = deps?.env ?? process.env;
  if (runtimeEnv.RESEND_API_KEY?.trim() || runtimeEnv.SMTP_HOST?.trim()) {
    return true;
  }
  if (workspaceId) {
    const cfg = await getWorkspaceSmtpConfig(workspaceId, deps);
    if (isWorkspaceSmtpComplete(cfg)) return true;
  }
  return false;
}

/**
 * Dispara e-mails corporativos seguindo a prioridade:
 * 1) SMTP da Empresa (`workspace_email_settings`, quando `enabled = true` e completo)
 * 2) Resend Global (`RESEND_API_KEY` + `EMAIL_FROM`)
 * 3) SMTP Global (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`)
 *
 * Com fallback automático entre camadas quando `allowFallback !== false`.
 */
export async function sendCompanyEmail(
  input: SendCompanyEmailInput,
  deps?: WorkspaceMailerDeps,
): Promise<SendCompanyEmailResult> {
  const rawTo = Array.isArray(input.to) ? input.to : [input.to];
  const recipients = Array.from(
    new Set(rawTo.filter(isSendableEmail).map((e) => e.trim().toLowerCase())),
  );
  if (recipients.length === 0) {
    console.warn("[email/workspace-mailer] Nenhum destinatário válido para envio.");
    return { sent: false, provider: "none", recipients: [], error: "Nenhum destinatário válido." };
  }

  const runtimeEnv = deps?.env ?? process.env;
  const sendResend = deps?.sendResend ?? defaultSendResend;
  const sendSmtp = deps?.sendSmtp ?? defaultSendSmtp;
  const allowFallback = input.allowFallback !== false;
  const cleanReplyTo = isSendableEmail(input.replyTo) ? input.replyTo.trim().toLowerCase() : undefined;

  const icsMethod = input.icsMethod ?? (input.icsContent?.includes("METHOD:CANCEL") ? "CANCEL" : "REQUEST");
  const icsFilename = input.icsFilename ?? (icsMethod === "CANCEL" ? "cancelamento.ics" : "convite.ics");
  const icsContentType = `text/calendar; charset=utf-8; method=${icsMethod}`;

  let lastError: string | undefined;
  let lastProvider: EmailProviderKind = "none";

  // 0) Opt-in estrito para homologação/testes locais (EMAIL_FORCE_SMTP=1): força SMTP Global
  // antes de Workspace SMTP ou Resend para permitir captura em caixa local (Mailpit/local-email-sink).
  const forceSmtp = runtimeEnv.EMAIL_FORCE_SMTP === "1" && Boolean(runtimeEnv.SMTP_HOST?.trim());
  if (forceSmtp) {
    lastProvider = "smtp";
    const smtpHost = runtimeEnv.SMTP_HOST!.trim();
    const smtpPort = Number(runtimeEnv.SMTP_PORT || 587);
    const smtpSecure = runtimeEnv.SMTP_SECURE === "true" || smtpPort === 465;
    const smtpUser = runtimeEnv.SMTP_USER?.trim();
    const smtpPass = runtimeEnv.SMTP_PASS?.trim();
    const baseFrom =
      runtimeEnv.SMTP_FROM?.trim() ||
      runtimeEnv.EMAIL_FROM?.trim() ||
      smtpUser ||
      recipients[0];
    const from = formatFromAddress(baseFrom, input.fromName);

    try {
      await sendSmtp({
        host: smtpHost,
        port: Number.isFinite(smtpPort) ? smtpPort : 587,
        secure: smtpSecure,
        user: smtpUser,
        pass: smtpPass,
        from,
        to: recipients,
        replyTo: cleanReplyTo,
        subject: input.subject,
        text: input.text,
        html: input.html,
        attachments: input.attachments,
        ...(input.icsContent
          ? {
              icsAttachment: {
                filename: icsFilename,
                method: icsMethod,
                content: input.icsContent,
              },
            }
          : {}),
      });
      return { sent: true, provider: "smtp", recipients };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = `SMTP forçado erro: ${msg}`;
      console.error("[email/workspace-mailer] Erro ao enviar via SMTP forçado:", msg);
      return { sent: false, provider: "smtp", recipients, error: lastError };
    }
  }

  // 1) Workspace SMTP (prioridade máxima)
  if (input.workspaceId) {
    const wsCfg = await getWorkspaceSmtpConfig(input.workspaceId, deps);
    if (isWorkspaceSmtpComplete(wsCfg)) {
      lastProvider = "workspace_smtp";
      const from = formatFromAddress(wsCfg.smtp_from, input.fromName);
      try {
        await sendSmtp({
          host: wsCfg.smtp_host,
          port: wsCfg.smtp_port,
          secure: wsCfg.smtp_secure || wsCfg.smtp_port === 465,
          user: wsCfg.smtp_user,
          pass: wsCfg.smtp_pass,
          from,
          to: recipients,
          replyTo: cleanReplyTo,
          subject: input.subject,
          text: input.text,
          html: input.html,
          attachments: input.attachments,
          ...(input.icsContent
            ? {
                icsAttachment: {
                  filename: icsFilename,
                  method: icsMethod,
                  content: input.icsContent,
                },
              }
            : {}),
        });
        return { sent: true, provider: "workspace_smtp", recipients };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastError = `SMTP da Empresa erro: ${msg}`;
        console.error("[email/workspace-mailer] Erro ao enviar via SMTP da Empresa:", msg);
        if (!allowFallback) {
          return { sent: false, provider: "workspace_smtp", recipients, error: lastError };
        }
      }
    }
  }

  // 2) Resend Global
  const resendKey = runtimeEnv.RESEND_API_KEY?.trim();
  if (resendKey) {
    lastProvider = "resend";
    const baseFrom =
      runtimeEnv.EMAIL_FROM?.trim() ||
      runtimeEnv.SMTP_FROM?.trim() ||
      runtimeEnv.RESEND_FROM_EMAIL?.trim() ||
      `${input.fromName?.trim() || "Atendimento"} <onboarding@resend.dev>`;
    const from = formatFromAddress(baseFrom, input.fromName);

    try {
      const resendAttachments: Array<{ filename: string; content: string; content_type: string }> = [];
      if (input.attachments) {
        for (const a of input.attachments) {
          resendAttachments.push({
            filename: a.filename,
            content: Buffer.from(a.content, "utf-8").toString("base64"),
            content_type: a.contentType,
          });
        }
      }
      if (input.icsContent) {
        resendAttachments.push({
          filename: icsFilename,
          content: Buffer.from(input.icsContent, "utf-8").toString("base64"),
          content_type: icsContentType,
        });
      }

      const res = await sendResend({
        apiKey: resendKey,
        from,
        to: recipients,
        replyTo: cleanReplyTo,
        subject: input.subject,
        text: input.text,
        html: input.html,
        ...(resendAttachments.length > 0 ? { attachments: resendAttachments } : {}),
      });
      if (res.ok) {
        return { sent: true, provider: "resend", recipients };
      }
      const domainHint =
        res.status === 403 && from.includes("onboarding@resend.dev")
          ? " (configure EMAIL_FROM com um domínio verificado no Resend)"
          : "";
      lastError = `Resend HTTP ${res.status}${domainHint}`;
      console.error("[email/workspace-mailer] Resend falhou:", res.status, (res.bodyText ?? "").slice(0, 300));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = `Resend erro: ${msg}`;
      console.error("[email/workspace-mailer] Erro ao enviar via Resend:", msg);
    }
  }

  // 3) Global SMTP via Nodemailer
  const smtpHost = runtimeEnv.SMTP_HOST?.trim();
  if (smtpHost) {
    lastProvider = "smtp";
    const smtpPort = Number(runtimeEnv.SMTP_PORT || 587);
    const smtpSecure = runtimeEnv.SMTP_SECURE === "true" || smtpPort === 465;
    const smtpUser = runtimeEnv.SMTP_USER?.trim();
    const smtpPass = runtimeEnv.SMTP_PASS?.trim();
    const baseFrom =
      runtimeEnv.SMTP_FROM?.trim() ||
      runtimeEnv.EMAIL_FROM?.trim() ||
      smtpUser ||
      recipients[0];
    const from = formatFromAddress(baseFrom, input.fromName);

    try {
      await sendSmtp({
        host: smtpHost,
        port: Number.isFinite(smtpPort) ? smtpPort : 587,
        secure: smtpSecure,
        user: smtpUser,
        pass: smtpPass,
        from,
        to: recipients,
        replyTo: cleanReplyTo,
        subject: input.subject,
        text: input.text,
        html: input.html,
        attachments: input.attachments,
        ...(input.icsContent
          ? {
              icsAttachment: {
                filename: icsFilename,
                method: icsMethod,
                content: input.icsContent,
              },
            }
          : {}),
      });
      return { sent: true, provider: "smtp", recipients };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = `SMTP erro: ${msg}`;
      console.error("[email/workspace-mailer] Erro ao enviar via SMTP Global:", msg);
    }
  }

  if (lastProvider === "none") {
    lastError =
      "Provedor de e-mail não configurado (configure o SMTP da empresa em Administração/Conexões ou defina RESEND_API_KEY + EMAIL_FROM ou SMTP_HOST/SMTP_USER/SMTP_PASS no servidor).";
    console.error("[email/workspace-mailer] E-mail NÃO enviado para", recipients.join(", "), "—", lastError);
  }
  return { sent: false, provider: lastProvider, recipients, error: lastError };
}
