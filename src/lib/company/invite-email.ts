import { createHash, randomBytes, timingSafeEqual } from "crypto";

export const INVITE_TTL_HOURS = 72;

export interface PendingInviteMetadata {
  token_hash: string;
  workspace_id: string;
  company_slug: string | null;
  company_name: string;
  job_title: string | null;
  access_profile: string;
  expires_at: string;
  created_at: string;
}

export function generateInviteToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashInviteToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashInviteToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim()).digest("hex");
}

export function verifyInviteTokenHash(rawToken: string, expectedHash: string): boolean {
  if (!rawToken || !expectedHash) return false;
  const actual = Buffer.from(hashInviteToken(rawToken), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const PROFILE_LABELS: Record<string, string> = {
  administrador: "Administrador",
  diretor: "Diretor",
  gestor: "Gestor",
  supervisor: "Supervisor",
  coordenador: "Coordenador",
  analista: "Analista",
  atendente: "Atendente",
  visualizador: "Visualizador",
};

export function buildMemberInviteEmail(opts: {
  recipientName: string;
  recipientEmail: string;
  companyName: string;
  companyLogoUrl?: string | null;
  primaryColor?: string | null;
  jobTitle?: string | null;
  accessProfile: string;
  confirmUrl: string;
  loginUrl: string;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(opts.recipientName);
  const safeCompany = escapeHtml(opts.companyName);
  const safeEmail = escapeHtml(opts.recipientEmail);
  const safeJobTitle = opts.jobTitle ? escapeHtml(opts.jobTitle) : null;
  const profileLabel = PROFILE_LABELS[opts.accessProfile] || opts.accessProfile;
  const safeProfile = escapeHtml(profileLabel);
  const brandColor = /^#[0-9a-fA-F]{6}$/.test(opts.primaryColor || "") ? opts.primaryColor! : "#0B3B8C";
  const safeConfirmUrl = escapeHtml(opts.confirmUrl);
  const safeLoginUrl = escapeHtml(opts.loginUrl);

  const subject = `Confirme seu cadastro em ${opts.companyName}`;

  const logoBlock = opts.companyLogoUrl
    ? `<img src="${escapeHtml(opts.companyLogoUrl)}" alt="${safeCompany}" style="max-height:56px;max-width:220px;object-fit:contain;margin-bottom:16px;display:block;" />`
    : `<div style="font-size:20px;font-weight:800;color:#ffffff;margin-bottom:8px;">${safeCompany}</div>`;

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="utf-8" /><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background-color:#f4f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f6fa;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 20px rgba(15,23,42,0.06);">
          <tr>
            <td style="background-color:${brandColor};padding:28px 32px;color:#ffffff;">
              ${logoBlock}
              <h1 style="margin:0;font-size:20px;font-weight:700;color:#ffffff;">Bem-vindo(a) à ${safeCompany}</h1>
              <p style="margin:6px 0 0;font-size:13px;color:rgba(255,255,255,0.88);">Convite para acesso à plataforma corporativa</p>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">Olá, <strong>${safeName}</strong>!</p>
              <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#334155;">
                Seu cadastro profissional foi realizado na empresa <strong>${safeCompany}</strong>. Para ativar seu acesso, confirme seu e-mail e defina sua senha clicando no botão abaixo:
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;margin:0 0 24px;">
                <tr>
                  <td style="padding:14px 18px;font-size:13px;line-height:1.7;color:#334155;">
                    <div><strong>E-mail de acesso:</strong> ${safeEmail}</div>
                    <div><strong>Empresa:</strong> ${safeCompany}</div>
                    ${safeJobTitle ? `<div><strong>Cargo:</strong> ${safeJobTitle}</div>` : ""}
                    <div><strong>Perfil de acesso:</strong> ${safeProfile}</div>
                  </td>
                </tr>
              </table>

              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px;">
                <tr>
                  <td align="center" style="border-radius:10px;background-color:${brandColor};">
                    <a href="${safeConfirmUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;">
                      Confirmar cadastro e criar senha
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 12px;font-size:12px;line-height:1.5;color:#64748b;">
                Se o botão não funcionar, copie e cole este link no navegador:<br />
                <a href="${safeConfirmUrl}" style="color:${brandColor};word-break:break-all;">${safeConfirmUrl}</a>
              </p>

              <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;" />

              <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;">
                Após confirmar sua conta e definir sua senha, você será direcionado(a) para a página de login exclusiva da empresa:<br />
                <a href="${safeLoginUrl}" style="color:${brandColor};font-weight:600;word-break:break-all;">${safeLoginUrl}</a>
              </p>
              <p style="margin:12px 0 0;font-size:11px;color:#94a3b8;">
                Este link de confirmação expira em ${INVITE_TTL_HOURS} horas e pode ser utilizado apenas uma vez.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `Olá, ${opts.recipientName}!`,
    ``,
    `Seu cadastro profissional foi realizado na empresa ${opts.companyName}.`,
    `E-mail de acesso: ${opts.recipientEmail}`,
    opts.jobTitle ? `Cargo: ${opts.jobTitle}` : null,
    `Perfil de acesso: ${profileLabel}`,
    ``,
    `Para confirmar seu cadastro e definir sua senha, acesse:`,
    opts.confirmUrl,
    ``,
    `Após confirmar, faça login na página personalizada da empresa:`,
    opts.loginUrl,
    ``,
    `Este link expira em ${INVITE_TTL_HOURS} horas.`,
  ]
    .filter((l): l is string => l !== null)
    .join("\n");

  return { subject, html, text };
}
