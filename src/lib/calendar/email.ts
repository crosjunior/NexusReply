import {
  isSendableEmail,
  sendCompanyEmail,
  type EmailProviderKind,
} from "../email/workspace-mailer";

export interface CalendarEmailAttachment {
  filename: string;
  content: string;
  contentType: string;
}

export interface CalendarEmailDeliveryResult {
  sent: boolean;
  provider: EmailProviderKind;
  recipients: string[];
  error?: string;
}

export function isCalendarEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() || process.env.SMTP_HOST?.trim());
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendAppointmentInviteEmail(input: {
  workspaceId?: string | null;
  title: string;
  whenFormatted: string;
  organizerName: string;
  organizerEmail?: string | null;
  attendeeName?: string | null;
  attendeeEmail?: string | null;
  roomUrl?: string | null;
  icsContent: string;
}): Promise<CalendarEmailDeliveryResult> {
  const recipients = [input.attendeeEmail, input.organizerEmail].filter(isSendableEmail);
  const greetingName = input.attendeeName?.trim() || "Olá";
  const subject = `Convite de reunião: ${input.title} — ${input.whenFormatted}`;

  const textLines = [
    `${greetingName},`,
    "",
    `Sua reunião "${input.title}" está confirmada!`,
    "",
    `Data e horário: ${input.whenFormatted} (horário de Brasília)`,
    `Organizador: ${input.organizerName}`,
    input.attendeeEmail ? `Convidado: ${input.attendeeEmail}` : null,
    input.roomUrl ? `Link da sala: ${input.roomUrl}` : null,
    "",
    "Para adicionar automaticamente à sua agenda, basta clicar em 'Sim' ou 'Aceitar' no convite anexo a este e-mail.",
  ].filter((l): l is string => l !== null);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #18181b; max-width: 600px;">
      <h2 style="margin: 0 0 12px; font-size: 18px; color: #1d4ed8;">Convite de Reunião — ${escapeHtml(input.organizerName)}</h2>
      <p style="margin: 0 0 16px; font-size: 14px; color: #3f3f46;">
        ${escapeHtml(greetingName)}, sua reunião <strong>${escapeHtml(input.title)}</strong> foi agendada com sucesso.
      </p>
      <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 10px; padding: 14px 16px; margin-bottom: 16px; font-size: 14px; line-height: 1.6;">
        <div><strong>📅 Data e horário:</strong> ${escapeHtml(input.whenFormatted)} (horário de Brasília)</div>
        <div><strong>👤 Organizador:</strong> ${escapeHtml(input.organizerName)}</div>
        ${input.attendeeEmail ? `<div><strong>✉️ Convidado:</strong> ${escapeHtml(input.attendeeEmail)}</div>` : ""}
        ${input.roomUrl ? `<div><strong>🎥 Link da sala:</strong> <a href="${escapeHtml(input.roomUrl)}" style="color: #1d4ed8;">${escapeHtml(input.roomUrl)}</a></div>` : ""}
      </div>
      <p style="margin: 0; font-size: 13px; color: #52525b;">
        Para confirmar presença e adicionar automaticamente à sua agenda, clique em <strong>Sim / Aceitar</strong> no convite deste e-mail.
      </p>
    </div>
  `.trim();

  return sendCompanyEmail({
    workspaceId: input.workspaceId,
    to: recipients,
    replyTo: input.organizerEmail,
    subject,
    text: textLines.join("\n"),
    html,
    fromName: input.organizerName || "Agenda Comercial",
    icsContent: input.icsContent,
    icsFilename: "convite.ics",
    icsMethod: "REQUEST",
  });
}

export async function sendAppointmentCancellationEmail(input: {
  workspaceId?: string | null;
  title: string;
  whenFormatted: string;
  organizerName: string;
  organizerEmail?: string | null;
  attendeeName?: string | null;
  attendeeEmail?: string | null;
  reason?: string | null;
  icsCancelContent: string;
}): Promise<CalendarEmailDeliveryResult> {
  const recipients = [input.attendeeEmail, input.organizerEmail].filter(isSendableEmail);
  const subject = `Reunião cancelada: ${input.title} — ${input.whenFormatted}`;

  const textLines = [
    `Informamos que a reunião "${input.title}" foi cancelada.`,
    "",
    `Data e horário originais: ${input.whenFormatted} (horário de Brasília)`,
    `Organizador: ${input.organizerName}`,
    input.attendeeName ? `Participante: ${input.attendeeName}` : null,
    input.attendeeEmail ? `E-mail: ${input.attendeeEmail}` : null,
    input.reason ? `Motivo: ${input.reason}` : null,
    "",
    "Caso deseje agendar um novo horário, estamos à disposição.",
  ].filter((l): l is string => l !== null);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #18181b; max-width: 600px;">
      <h2 style="margin: 0 0 12px; font-size: 18px; color: #b91c1c;">Reunião Cancelada — ${escapeHtml(input.organizerName)}</h2>
      <p style="margin: 0 0 16px; font-size: 14px; color: #3f3f46;">
        Informamos que a reunião <strong>${escapeHtml(input.title)}</strong> foi cancelada na agenda.
      </p>
      <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 10px; padding: 14px 16px; margin-bottom: 16px; font-size: 14px; line-height: 1.6;">
        <div><strong>📅 Data e horário originais:</strong> ${escapeHtml(input.whenFormatted)} (horário de Brasília)</div>
        <div><strong>👤 Organizador:</strong> ${escapeHtml(input.organizerName)}</div>
        ${input.attendeeEmail ? `<div><strong>✉️ Participante:</strong> ${escapeHtml(input.attendeeEmail)}</div>` : ""}
        ${input.reason ? `<div><strong>📝 Motivo:</strong> ${escapeHtml(input.reason)}</div>` : ""}
      </div>
      <p style="margin: 0; font-size: 13px; color: #52525b;">
        Caso deseje escolher um novo horário ou atualizar seus dados, basta responder em nosso atendimento.
      </p>
    </div>
  `.trim();

  return sendCompanyEmail({
    workspaceId: input.workspaceId,
    to: recipients,
    replyTo: input.organizerEmail,
    subject,
    text: textLines.join("\n"),
    html,
    fromName: input.organizerName || "Agenda Comercial",
    icsContent: input.icsCancelContent,
    icsFilename: "cancelamento.ics",
    icsMethod: "CANCEL",
  });
}
