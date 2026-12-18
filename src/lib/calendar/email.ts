import nodemailer from "nodemailer";

export interface CalendarEmailAttachment {
  filename: string;
  content: string;
  contentType: string;
}

export interface CalendarEmailDeliveryResult {
  sent: boolean;
  provider: "resend" | "smtp" | "none";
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

function isSendableEmail(email?: string | null): email is string {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return false;
  if (clean.endsWith(".local") || clean.endsWith("@example.local")) return false;
  return true;
}

async function deliverCalendarEmail(opts: {
  to: string[];
  replyTo?: string | null;
  subject: string;
  text: string;
  html: string;
  senderName: string;
  icsAttachment?: CalendarEmailAttachment;
}): Promise<CalendarEmailDeliveryResult> {
  const recipients = Array.from(new Set(opts.to.filter(isSendableEmail).map((e) => e.trim().toLowerCase())));
  if (recipients.length === 0) {
    console.warn("[calendar/email] Nenhum destinatário válido para envio de convite.");
    return { sent: false, provider: "none", recipients: [], error: "Nenhum destinatário válido." };
  }

  let lastError: string | undefined;
  let lastProvider: "resend" | "smtp" | "none" = "none";

  // 1) Resend API
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    lastProvider = "resend";
    const from =
      process.env.EMAIL_FROM?.trim() ||
      process.env.SMTP_FROM?.trim() ||
      `${opts.senderName} <onboarding@resend.dev>`;
    try {
      const payload: Record<string, unknown> = {
        from,
        to: recipients,
        subject: opts.subject,
        text: opts.text,
        html: opts.html,
      };
      if (isSendableEmail(opts.replyTo)) {
        payload.reply_to = opts.replyTo.trim().toLowerCase();
      }
      if (opts.icsAttachment) {
        payload.attachments = [
          {
            filename: opts.icsAttachment.filename,
            content: Buffer.from(opts.icsAttachment.content, "utf-8").toString("base64"),
            content_type: opts.icsAttachment.contentType,
          },
        ];
      }

      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        return { sent: true, provider: "resend", recipients };
      }
      const body = await res.text().catch(() => "");
      const domainHint =
        res.status === 403 && from.includes("onboarding@resend.dev")
          ? " (configure EMAIL_FROM com um domínio verificado no Resend)"
          : "";
      lastError = `Resend HTTP ${res.status}${domainHint}`;
      console.error("[calendar/email] Resend falhou:", res.status, body.slice(0, 300));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = `Resend erro: ${msg}`;
      console.error("[calendar/email] Erro ao enviar via Resend:", msg);
    }
  }

  // 2) SMTP via Nodemailer (também atua como fallback se Resend falhar)
  const smtpHost = process.env.SMTP_HOST?.trim();
  if (smtpHost) {
    lastProvider = "smtp";
    const smtpPort = Number(process.env.SMTP_PORT || 587);
    const smtpSecure = process.env.SMTP_SECURE === "true" || smtpPort === 465;
    const smtpUser = process.env.SMTP_USER?.trim();
    const smtpPass = process.env.SMTP_PASS?.trim();
    const from =
      process.env.SMTP_FROM?.trim() ||
      process.env.EMAIL_FROM?.trim() ||
      smtpUser ||
      recipients[0];

    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: Number.isFinite(smtpPort) ? smtpPort : 587,
        secure: smtpSecure,
        ...(smtpUser && smtpPass ? { auth: { user: smtpUser, pass: smtpPass } } : {}),
        connectionTimeout: 8_000,
        greetingTimeout: 8_000,
        socketTimeout: 10_000,
      });

      await transporter.sendMail({
        from,
        to: recipients.join(", "),
        ...(isSendableEmail(opts.replyTo) ? { replyTo: opts.replyTo.trim().toLowerCase() } : {}),
        subject: opts.subject,
        text: opts.text,
        html: opts.html,
        ...(opts.icsAttachment
          ? {
              icalEvent: {
                filename: opts.icsAttachment.filename,
                method: opts.icsAttachment.contentType.includes("CANCEL") ? "CANCEL" : "REQUEST",
                content: opts.icsAttachment.content,
              },
            }
          : {}),
      });
      return { sent: true, provider: "smtp", recipients };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = `SMTP erro: ${msg}`;
      console.error("[calendar/email] Erro ao enviar via SMTP:", msg);
    }
  }

  if (lastProvider === "none") {
    lastError = "Provedor de e-mail não configurado (defina RESEND_API_KEY + EMAIL_FROM ou SMTP_HOST/SMTP_USER/SMTP_PASS no servidor).";
    console.error("[calendar/email] Convite NÃO enviado para", recipients.join(", "), "—", lastError);
  }
  return { sent: false, provider: lastProvider, recipients, error: lastError };
}

export async function sendAppointmentInviteEmail(input: {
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

  return deliverCalendarEmail({
    to: recipients,
    replyTo: input.organizerEmail,
    subject,
    text: textLines.join("\n"),
    html,
    senderName: input.organizerName || "Agenda Comercial",
    icsAttachment: {
      filename: "convite.ics",
      content: input.icsContent,
      contentType: "text/calendar; charset=utf-8; method=REQUEST",
    },
  });
}

export async function sendAppointmentCancellationEmail(input: {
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

  return deliverCalendarEmail({
    to: recipients,
    replyTo: input.organizerEmail,
    subject,
    text: textLines.join("\n"),
    html,
    senderName: input.organizerName || "Agenda Comercial",
    icsAttachment: {
      filename: "cancelamento.ics",
      content: input.icsCancelContent,
      contentType: "text/calendar; charset=utf-8; method=CANCEL",
    },
  });
}
