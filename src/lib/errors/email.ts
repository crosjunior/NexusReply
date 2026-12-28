import "server-only";
import { env } from "@/lib/env";
import { sendCompanyEmail, type EmailProviderKind } from "@/lib/email/workspace-mailer";
import {
  ERROR_SEVERITY_META,
  ERROR_TICKET_STATUS_META,
  getChannelLabel,
  getTechSupportEmail,
  type ErrorTicketRow,
} from "./types";

export interface ErrorSupportEmailResult {
  sent: boolean;
  provider: EmailProviderKind;
  recipient: string;
  subject: string;
  ticketUrl: string;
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

function formatBrDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function buildErrorTicketUrl(ticketId: string, appBaseUrl = env.appUrl): string {
  return `${appBaseUrl.replace(/\/+$/, "")}/app/admin/errors?id=${encodeURIComponent(ticketId)}`;
}

export function buildErrorSupportEmailContent(opts: {
  ticket: ErrorTicketRow;
  appName: string;
  triggeredBy?: string | null;
  extraMessage?: string | null;
  appBaseUrl?: string;
}) {
  const { ticket, appName, triggeredBy, extraMessage } = opts;
  const ticketUrl = buildErrorTicketUrl(ticket.id, opts.appBaseUrl);
  const statusLabel = ERROR_TICKET_STATUS_META[ticket.status]?.label ?? ticket.status;
  const severityLabel = ERROR_SEVERITY_META[ticket.severidade]?.label ?? ticket.severidade;
  const channelLabel = getChannelLabel(ticket.canal);
  const occurredBr = formatBrDateTime(ticket.ocorrencia_at);
  const companyName = ticket.workspace_name || ticket.workspace_id;
  const meta = (ticket.meta && typeof ticket.meta === "object" ? ticket.meta : {}) as Record<string, unknown>;
  const forensic = (meta.forensic && typeof meta.forensic === "object"
    ? meta.forensic
    : {}) as Record<string, unknown>;
  const fFeature = typeof forensic.feature === "string" ? forensic.feature : null;
  const fScreen = typeof forensic.screen === "string" ? forensic.screen : null;
  const fAction = typeof forensic.actionTrigger === "string" ? forensic.actionTrigger : null;
  const fCollections = Array.isArray(forensic.collections)
    ? forensic.collections.map((c) => String(c)).filter(Boolean)
    : [];
  const fScreenData =
    forensic.screenData && typeof forensic.screenData === "object"
      ? JSON.stringify(forensic.screenData, null, 2).slice(0, 2500)
      : null;
  const fLogs = Array.isArray(forensic.logs)
    ? forensic.logs.map((l) => String(l)).join("\n").slice(0, 3500)
    : typeof forensic.logs === "string"
      ? forensic.logs.slice(0, 3500)
      : null;

  // Assunto obrigatório: nome da aplicação, nome da empresa e código do erro
  const subject = `[${appName}] ${companyName} — Erro ${ticket.codigo} (${ticket.protocolo})`;

  const textLines = [
    `ALERTA DE FALHA / CHAMADO DE SUPORTE TÉCNICO — ${appName}`,
    "",
    `Protocolo: ${ticket.protocolo}`,
    `Código do Erro: ${ticket.codigo}`,
    `Descrição: ${ticket.descricao}`,
    `Empresa: ${companyName} (ID: ${ticket.workspace_id})`,
    `Canal: ${channelLabel}`,
    `Origem: ${ticket.origem || "Não informada"}`,
    fFeature ? `Funcionalidade: ${fFeature}` : null,
    fScreen ? `Tela: ${fScreen}` : null,
    fAction ? `Botão / Ação acionada: ${fAction}` : null,
    fCollections.length > 0 ? `Coleções / Tabelas acessadas: ${fCollections.join(", ")}` : null,
    `Data/Hora: ${occurredBr} (Brasília)`,
    `Status: ${statusLabel}`,
    `Severidade: ${severityLabel}`,
    `Ocorrências registradas: ${ticket.ocorrencias_count}`,
    triggeredBy ? `Acionado por: ${triggeredBy}` : null,
    ticket.relatorio ? `\nRelatório / Detalhes:\n${ticket.relatorio}` : null,
    fScreenData ? `\nDados da Tela (sanitizados):\n${fScreenData}` : null,
    fLogs ? `\nLogs / Stack Trace:\n${fLogs}` : null,
    extraMessage ? `\nObservação adicional do administrador:\n${extraMessage}` : null,
    ticket.imagem_url ? `\nPrint / Evidência: ${ticket.imagem_url}` : null,
    "",
    `Acessar chamado na plataforma: ${ticketUrl}`,
  ].filter((l): l is string => l !== null);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #18181b; max-width: 640px; margin: 0 auto;">
      <div style="background: #0f172a; color: #ffffff; padding: 18px 22px; border-radius: 12px 12px 0 0;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #38bdf8; font-weight: 700;">
          ${escapeHtml(appName)} • Central de Gestão de Erros
        </div>
        <h1 style="margin: 6px 0 0; font-size: 18px; font-weight: 700;">
          ${escapeHtml(ticket.codigo)} — ${escapeHtml(ticket.descricao)}
        </h1>
      </div>

      <div style="border: 1px solid #e4e4e7; border-top: none; border-radius: 0 0 12px 12px; padding: 20px 22px; background: #ffffff;">
        <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 16px;">
          <tr><td style="padding: 6px 0; color: #71717a; width: 150px;"><strong>Protocolo:</strong></td><td style="padding: 6px 0; font-family: monospace;">${escapeHtml(ticket.protocolo)}</td></tr>
          <tr><td style="padding: 6px 0; color: #71717a;"><strong>Código do erro:</strong></td><td style="padding: 6px 0; font-family: monospace; font-weight: 700; color: #b91c1c;">${escapeHtml(ticket.codigo)}</td></tr>
          <tr><td style="padding: 6px 0; color: #71717a;"><strong>Empresa:</strong></td><td style="padding: 6px 0;">${escapeHtml(companyName)} <span style="color:#71717a;font-size:11px;">(${escapeHtml(ticket.workspace_id)})</span></td></tr>
          <tr><td style="padding: 6px 0; color: #71717a;"><strong>Canal:</strong></td><td style="padding: 6px 0;">${escapeHtml(channelLabel)}</td></tr>
          <tr><td style="padding: 6px 0; color: #71717a;"><strong>Origem:</strong></td><td style="padding: 6px 0; word-break: break-all;">${escapeHtml(ticket.origem || "Não informada")}</td></tr>
          <tr><td style="padding: 6px 0; color: #71717a;"><strong>Data e Hora:</strong></td><td style="padding: 6px 0;">${escapeHtml(occurredBr)} (Brasília)</td></tr>
          <tr><td style="padding: 6px 0; color: #71717a;"><strong>Status:</strong></td><td style="padding: 6px 0;"><strong>${escapeHtml(statusLabel)}</strong> • Severidade: ${escapeHtml(severityLabel)} • Ocorrências: ${ticket.ocorrencias_count}</td></tr>
          ${fFeature ? `<tr><td style="padding: 6px 0; color: #71717a;"><strong>Funcionalidade:</strong></td><td style="padding: 6px 0; font-family: monospace;">${escapeHtml(fFeature)}</td></tr>` : ""}
          ${fScreen ? `<tr><td style="padding: 6px 0; color: #71717a;"><strong>Tela:</strong></td><td style="padding: 6px 0; font-family: monospace;">${escapeHtml(fScreen)}</td></tr>` : ""}
          ${fAction ? `<tr><td style="padding: 6px 0; color: #71717a;"><strong>Botão / Ação:</strong></td><td style="padding: 6px 0;">${escapeHtml(fAction)}</td></tr>` : ""}
          ${fCollections.length > 0 ? `<tr><td style="padding: 6px 0; color: #71717a;"><strong>Coleções acessadas:</strong></td><td style="padding: 6px 0; font-family: monospace; font-size: 12px;">${escapeHtml(fCollections.join(", "))}</td></tr>` : ""}
          ${triggeredBy ? `<tr><td style="padding: 6px 0; color: #71717a;"><strong>Acionado por:</strong></td><td style="padding: 6px 0;">${escapeHtml(triggeredBy)}</td></tr>` : ""}
        </table>

        ${
          fScreenData
            ? `<div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin-bottom: 14px;">
                 <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #475569; margin-bottom: 6px;">Dados da Tela (sanitizados)</div>
                 <pre style="font-size: 11px; line-height: 1.45; white-space: pre-wrap; margin: 0; overflow-x: auto;">${escapeHtml(fScreenData)}</pre>
               </div>`
            : ""
        }

        ${
          fLogs
            ? `<div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 12px 14px; margin-bottom: 14px;">
                 <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #991b1b; margin-bottom: 6px;">Logs / Stack Trace</div>
                 <pre style="font-size: 11px; line-height: 1.45; white-space: pre-wrap; margin: 0; overflow-x: auto;">${escapeHtml(fLogs)}</pre>
               </div>`
            : ""
        }

        ${
          ticket.relatorio
            ? `<div style="background: #f4f4f5; border-radius: 8px; padding: 12px 14px; margin-bottom: 14px;">
                 <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #52525b; margin-bottom: 6px;">Relatório / Detalhes</div>
                 <div style="font-size: 13px; line-height: 1.5; white-space: pre-wrap;">${escapeHtml(ticket.relatorio)}</div>
               </div>`
            : ""
        }

        ${
          extraMessage
            ? `<div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 12px 14px; margin-bottom: 14px;">
                 <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #92400e; margin-bottom: 6px;">Mensagem do Administrador</div>
                 <div style="font-size: 13px; line-height: 1.5; white-space: pre-wrap;">${escapeHtml(extraMessage)}</div>
               </div>`
            : ""
        }

        ${
          ticket.imagem_url
            ? `<div style="margin-bottom: 16px;">
                 <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: #52525b; margin-bottom: 6px;">Print da Tela</div>
                 <a href="${escapeHtml(ticket.imagem_url)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; font-size: 12px; color: #2563eb; margin-bottom: 6px;">Abrir imagem em tamanho original</a>
                 <div><img src="${escapeHtml(ticket.imagem_url)}" alt="Print do erro" style="max-width: 100%; border-radius: 8px; border: 1px solid #e4e4e7;" /></div>
               </div>`
            : ""
        }

        <div style="margin-top: 18px; text-align: center;">
          <a href="${escapeHtml(ticketUrl)}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 13px; padding: 11px 22px; border-radius: 8px;">
            Abrir chamado na plataforma (${escapeHtml(ticket.protocolo)})
          </a>
        </div>
      </div>
    </div>
  `.trim();

  return { subject, text: textLines.join("\n"), html, ticketUrl };
}

/**
 * Envia o chamado de falha/erro para suporte@nexusia.work (ou TECH_SUPPORT_EMAIL).
 * Usa Resend (RESEND_API_KEY) ou SMTP (SMTP_HOST) sem bloquear o fluxo em caso de ausência de SMTP.
 */
export async function sendTechSupportErrorEmail(opts: {
  ticket: ErrorTicketRow;
  appName: string;
  triggeredBy?: string | null;
  extraMessage?: string | null;
  replyTo?: string | null;
}): Promise<ErrorSupportEmailResult> {
  const recipient = getTechSupportEmail();
  const { subject, text, html, ticketUrl } = buildErrorSupportEmailContent(opts);

  const res = await sendCompanyEmail({
    workspaceId: opts.ticket.workspace_id,
    to: recipient,
    replyTo: opts.replyTo,
    subject,
    text,
    html,
    fromName: `${opts.appName} Alertas`,
  });

  return {
    sent: res.sent,
    provider: res.provider,
    recipient,
    subject,
    ticketUrl,
    ...(res.error ? { error: res.error } : {}),
  };
}
