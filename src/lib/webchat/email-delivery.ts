import "server-only";
import { sendCompanyEmail, type EmailProviderKind } from "@/lib/email/workspace-mailer";

export interface SupportContactEmailInput {
  workspaceId?: string | null;
  to: string;
  unitName: string;
  visitorName: string;
  visitorEmail: string;
  visitorPhone?: string | null;
  subject?: string | null;
  message: string;
  sourceUrl?: string | null;
}

export interface SupportContactEmailResult {
  sent: boolean;
  provider: EmailProviderKind;
  error?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildEmailBodies(input: SupportContactEmailInput) {
  const cleanSubject =
    input.subject?.trim() || `Novo contato pelo chat do site — ${input.unitName}`;

  const textLines = [
    `Nova mensagem enviada pelo formulário de contato do chatbot (${input.unitName})`,
    "",
    `Nome: ${input.visitorName}`,
    `E-mail: ${input.visitorEmail}`,
    input.visitorPhone ? `Telefone: ${input.visitorPhone}` : null,
    input.sourceUrl ? `Origem: ${input.sourceUrl}` : null,
    "",
    "Mensagem:",
    input.message,
  ].filter((line): line is string => line !== null);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #18181b; max-width: 600px;">
      <h2 style="margin: 0 0 12px; font-size: 18px; color: #111827;">Novo contato pelo site — ${escapeHtml(input.unitName)}</h2>
      <p style="margin: 0 0 16px; font-size: 13px; color: #52525b;">
        Um visitante enviou uma mensagem pelo formulário de atendimento do chatbot.
      </p>
      <table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 14px;">
        <tr><td style="padding: 6px 0; color: #71717a; width: 110px;"><strong>Nome:</strong></td><td style="padding: 6px 0;">${escapeHtml(input.visitorName)}</td></tr>
        <tr><td style="padding: 6px 0; color: #71717a;"><strong>E-mail:</strong></td><td style="padding: 6px 0;"><a href="mailto:${escapeHtml(input.visitorEmail)}">${escapeHtml(input.visitorEmail)}</a></td></tr>
        ${input.visitorPhone ? `<tr><td style="padding: 6px 0; color: #71717a;"><strong>Telefone:</strong></td><td style="padding: 6px 0;">${escapeHtml(input.visitorPhone)}</td></tr>` : ""}
        ${input.sourceUrl ? `<tr><td style="padding: 6px 0; color: #71717a;"><strong>Origem:</strong></td><td style="padding: 6px 0;">${escapeHtml(input.sourceUrl)}</td></tr>` : ""}
      </table>
      <div style="background: #f4f4f5; border-radius: 8px; padding: 14px; font-size: 14px; line-height: 1.5; white-space: pre-wrap;">${escapeHtml(input.message)}</div>
    </div>
  `.trim();

  return { subject: cleanSubject, text: textLines.join("\n"), html };
}

/**
 * Envia o contato recebido pelo formulário de contingência do chatbot para o e-mail
 * de atendimento geral. Suporta Resend (RESEND_API_KEY) ou SMTP (SMTP_HOST + credenciais).
 * Quando nenhum provedor de e-mail estiver configurado no servidor, retorna `{ sent: false, provider: "none" }`
 * sem lançar exceção para que o registro no CRM continue garantido.
 */
export async function sendSupportContactEmail(
  input: SupportContactEmailInput,
): Promise<SupportContactEmailResult> {
  const recipient = input.to.trim();
  if (!recipient || !recipient.includes("@")) {
    return { sent: false, provider: "none", error: "Destinatário de e-mail inválido." };
  }

  const { subject, text, html } = buildEmailBodies(input);

  const res = await sendCompanyEmail({
    workspaceId: input.workspaceId,
    to: recipient,
    replyTo: input.visitorEmail,
    subject,
    text,
    html,
    fromName: `Atendimento ${input.unitName}`,
  });

  return {
    sent: res.sent,
    provider: res.provider,
    ...(res.error ? { error: res.error } : {}),
  };
}
