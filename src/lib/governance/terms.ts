import { admin } from "@/lib/supabase/admin";
import { resolvePublicLpSlugCandidates } from "@/lib/cms/public-lp";

export type GovernanceChannel = "webchat" | "whatsapp" | "instagram" | "default";

export const GOVERNANCE_CHANNELS: readonly GovernanceChannel[] = [
  "webchat",
  "whatsapp",
  "instagram",
  "default",
] as const;

export type GovernanceEventType = "terms_accepted" | "transcript_emailed";

export const DEFAULT_TERMS_VERSION = "1.0";

export const DEFAULT_TERMS_TITLE =
  "Termos de Privacidade, Uso de IA e Isenção de Responsabilidade";

export const DEFAULT_TERMS_CONTENT = [
  "1. ATENDIMENTO POR INTELIGÊNCIA ARTIFICIAL AUTÔNOMA",
  "Este canal de atendimento é operado por um agente autônomo de Inteligência Artificial (IA), projetado para auxiliar no esclarecimento inicial de dúvidas e no encaminhamento de solicitações. Por se tratar de sistema automatizado, as respostas geradas pela IA estão sujeitas a erros, omissões, desatualizações ou imprecisões técnicas e comerciais.",
  "",
  "2. AUSÊNCIA DE VALIDADE JURÍDICA E CARÁTER NÃO VINCULANTE",
  "Nenhuma informação, simulação, estimativa, condição, preço, disponibilidade, prazo ou declaração apresentada neste chat possui validade jurídica, nem constitui proposta vinculante, oferta comercial, venda, contrato, reserva, compromisso ou promessa por parte da empresa.",
  "",
  "3. VALIDAÇÃO OBRIGATÓRIA POR ESPECIALISTA HUMANO AUTORIZADO",
  "Todos os detalhes comerciais, contratuais, financeiros, técnicos ou operacionais tratados neste atendimento deverão ser obrigatoriamente conferidos, validados e formalmente aprovados por um especialista humano autorizado da empresa, mediante instrumento ou confirmação oficial pelos canais competentes.",
  "",
  "4. PRIVACIDADE, CONSENTIMENTO E TRATAMENTO DE DADOS (LGPD — LEI Nº 13.709/2018)",
  "Ao iniciar ou prosseguir com este atendimento, o usuário declara que fornece seus dados pessoais e mensagens de forma livre, informada e voluntária, consentindo com o tratamento, armazenamento, envio de notificações relacionadas ao atendimento e compartilhamento interno dos dados no fluxo operacional e comercial da empresa, em conformidade com a Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018 — LGPD). O titular poderá exercer a qualquer momento seus direitos de acesso, correção, revogação de consentimento ou eliminação de dados junto ao Encarregado de Dados (DPO) da empresa.",
].join("\n");

export const DEFAULT_EMAIL_LEGAL_FOOTER = [
  "AVISO JURÍDICO E ISENÇÃO DE RESPONSABILIDADE (LGPD — LEI Nº 13.709/2018):",
  "1. Solicitação pelo próprio usuário: Esta transcrição integral de conversa foi gerada e enviada por solicitação expressa do próprio usuário/lead para o endereço de e-mail informado voluntariamente.",
  "2. Fornecimento livre e consentimento: Todos os dados pessoais, contatos e mensagens constantes neste registro foram fornecidos de forma livre e voluntária pelo usuário, que declarou ciência e aceitou os Termos de Privacidade, Notificações e Compartilhamento de Dados da empresa.",
  "3. Caráter não vinculante: Conversas realizadas com o chatbot autônomo de Inteligência Artificial NÃO criam nem representam compromisso, venda, oferta vinculante, reserva, contrato ou promessa de qualquer natureza.",
  "4. Sujeição a erros e validação humana obrigatória: As respostas automatizadas do chatbot estão sujeitas a erros e imprecisões, somente adquirindo validade após verificação e aprovação formal por um especialista humano autorizado da empresa, ficando o chatbot e a empresa integralmente isentos de responsabilidade por declarações automatizadas não validadas formalmente.",
].join("\n");

export interface WorkspaceChannelGovernanceRow {
  id?: string;
  workspace_id: string;
  channel: GovernanceChannel;
  require_terms_acceptance: boolean;
  show_terms_link: boolean;
  allow_email_transcript: boolean;
  terms_version: string;
  terms_title: string;
  terms_content: string;
  email_legal_footer: string;
  updated_at: string | null;
  updated_by: string | null;
}

export interface ChannelGovernanceConfig extends WorkspaceChannelGovernanceRow {
  is_custom: boolean;
  resolved_from: GovernanceChannel | "builtin";
}

export interface PublicWebchatGovernanceConfig {
  requireTermsAcceptance: boolean;
  showTermsLink: boolean;
  allowEmailTranscript: boolean;
  termsVersion: string;
  termsTitle: string;
  termsContent: string;
}

export interface UpsertChannelGovernanceInput {
  require_terms_acceptance: boolean;
  show_terms_link: boolean;
  allow_email_transcript: boolean;
  terms_version: string;
  terms_title: string;
  terms_content: string;
  email_legal_footer: string;
}

export interface GovernanceConsentLogRow {
  id: string;
  workspace_id: string;
  channel: string;
  event_type: GovernanceEventType;
  session_id: string | null;
  conversation_id: string | null;
  contact_id: string | null;
  lead_name: string | null;
  lead_email: string | null;
  terms_version: string | null;
  terms_snapshot: string | null;
  ip_address: string | null;
  user_agent: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface RecordGovernanceEventInput {
  workspaceId: string;
  channel?: string | null;
  eventType: GovernanceEventType;
  sessionId?: string | null;
  conversationId?: string | null;
  contactId?: string | null;
  leadName?: string | null;
  leadEmail?: string | null;
  termsVersion?: string | null;
  termsSnapshot?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface TranscriptMessageInput {
  role: "user" | "assistant";
  text: string;
  createdAt?: string;
}

export interface BuildTranscriptEmailInput {
  companyName: string;
  leadName: string;
  leadEmail: string;
  messages: TranscriptMessageInput[];
  legalFooter?: string | null;
  acceptedAt?: string | null;
  termsVersion?: string | null;
}

export interface GovernanceDeps {
  loadRows?: (workspaceId: string) => Promise<WorkspaceChannelGovernanceRow[]>;
}

export function normalizeGovernanceChannel(raw?: string | null): GovernanceChannel {
  const clean = String(raw ?? "").trim().toLowerCase();
  if (clean === "webchat" || clean === "whatsapp" || clean === "instagram" || clean === "default") {
    return clean;
  }
  return "webchat";
}

export function buildBuiltinGovernance(
  workspaceId: string,
  channel: GovernanceChannel,
): ChannelGovernanceConfig {
  return {
    workspace_id: workspaceId,
    channel,
    require_terms_acceptance: true,
    show_terms_link: true,
    allow_email_transcript: true,
    terms_version: DEFAULT_TERMS_VERSION,
    terms_title: DEFAULT_TERMS_TITLE,
    terms_content: DEFAULT_TERMS_CONTENT,
    email_legal_footer: DEFAULT_EMAIL_LEGAL_FOOTER,
    updated_at: null,
    updated_by: null,
    is_custom: false,
    resolved_from: "builtin",
  };
}

/**
 * Pure resolver: resolves config in precedence order:
 * requested channel -> 'default' channel -> built-in legal defaults.
 */
export function resolveChannelGovernanceFromRows(
  rows: WorkspaceChannelGovernanceRow[],
  channel: GovernanceChannel,
  workspaceId: string,
): ChannelGovernanceConfig {
  const exact = rows.find((r) => r.channel === channel);
  if (exact) {
    return {
      ...exact,
      workspace_id: exact.workspace_id || workspaceId,
      channel,
      terms_version: (exact.terms_version || DEFAULT_TERMS_VERSION).trim(),
      terms_title: (exact.terms_title || DEFAULT_TERMS_TITLE).trim(),
      terms_content: (exact.terms_content || DEFAULT_TERMS_CONTENT).trim(),
      email_legal_footer: (exact.email_legal_footer || DEFAULT_EMAIL_LEGAL_FOOTER).trim(),
      is_custom: true,
      resolved_from: channel,
    };
  }

  if (channel !== "default") {
    const fallbackDefault = rows.find((r) => r.channel === "default");
    if (fallbackDefault) {
      return {
        ...fallbackDefault,
        workspace_id: fallbackDefault.workspace_id || workspaceId,
        channel,
        terms_version: (fallbackDefault.terms_version || DEFAULT_TERMS_VERSION).trim(),
        terms_title: (fallbackDefault.terms_title || DEFAULT_TERMS_TITLE).trim(),
        terms_content: (fallbackDefault.terms_content || DEFAULT_TERMS_CONTENT).trim(),
        email_legal_footer: (fallbackDefault.email_legal_footer || DEFAULT_EMAIL_LEGAL_FOOTER).trim(),
        is_custom: false,
        resolved_from: "default",
      };
    }
  }

  return buildBuiltinGovernance(workspaceId, channel);
}

export function toPublicWebchatGovernance(
  cfg: ChannelGovernanceConfig,
): PublicWebchatGovernanceConfig {
  return {
    requireTermsAcceptance: Boolean(cfg.require_terms_acceptance),
    showTermsLink: Boolean(cfg.show_terms_link),
    allowEmailTranscript: Boolean(cfg.allow_email_transcript),
    termsVersion: cfg.terms_version || DEFAULT_TERMS_VERSION,
    termsTitle: cfg.terms_title || DEFAULT_TERMS_TITLE,
    termsContent: cfg.terms_content || DEFAULT_TERMS_CONTENT,
  };
}

async function defaultLoadGovernanceRows(
  workspaceId: string,
): Promise<WorkspaceChannelGovernanceRow[]> {
  if (!workspaceId) return [];
  try {
    const db = admin();
    const { data, error } = await db
      .from("workspace_channel_governance")
      .select(
        "id, workspace_id, channel, require_terms_acceptance, show_terms_link, allow_email_transcript, terms_version, terms_title, terms_content, email_legal_footer, updated_at, updated_by",
      )
      .eq("workspace_id", workspaceId);

    if (error) {
      if (!/relation .*workspace_channel_governance.* does not exist/i.test(error.message ?? "")) {
        console.warn("[governance/terms] erro ao carregar workspace_channel_governance:", error.message);
      }
      return [];
    }
    return (data ?? []) as WorkspaceChannelGovernanceRow[];
  } catch {
    return [];
  }
}

export async function getChannelGovernance(
  workspaceId: string,
  channel: GovernanceChannel = "webchat",
  deps?: GovernanceDeps,
): Promise<ChannelGovernanceConfig> {
  const safeChannel = normalizeGovernanceChannel(channel);
  const loadRows = deps?.loadRows ?? defaultLoadGovernanceRows;
  const rows = await loadRows(workspaceId);
  return resolveChannelGovernanceFromRows(rows, safeChannel, workspaceId);
}

export async function listWorkspaceGovernance(
  workspaceId: string,
  deps?: GovernanceDeps,
): Promise<Record<GovernanceChannel, ChannelGovernanceConfig>> {
  const loadRows = deps?.loadRows ?? defaultLoadGovernanceRows;
  const rows = await loadRows(workspaceId);
  return {
    webchat: resolveChannelGovernanceFromRows(rows, "webchat", workspaceId),
    whatsapp: resolveChannelGovernanceFromRows(rows, "whatsapp", workspaceId),
    instagram: resolveChannelGovernanceFromRows(rows, "instagram", workspaceId),
    default: resolveChannelGovernanceFromRows(rows, "default", workspaceId),
  };
}

export async function upsertChannelGovernance(
  workspaceId: string,
  channel: GovernanceChannel,
  input: UpsertChannelGovernanceInput,
  updatedBy?: string | null,
): Promise<ChannelGovernanceConfig> {
  if (!workspaceId) {
    throw new Error("workspaceId obrigatório.");
  }
  const safeChannel = normalizeGovernanceChannel(channel);
  const termsVersion = (input.terms_version ?? "").trim() || DEFAULT_TERMS_VERSION;
  const termsTitle = (input.terms_title ?? "").trim();
  const termsContent = (input.terms_content ?? "").trim();
  const emailLegalFooter = (input.email_legal_footer ?? "").trim();

  if (!termsTitle) {
    throw new Error("Informe o título do termo.");
  }
  if (!termsContent) {
    throw new Error("Informe o conteúdo do termo de privacidade e isenção de IA.");
  }
  if (!emailLegalFooter) {
    throw new Error("Informe o texto jurídico do rodapé do e-mail de transcrição.");
  }

  const nowIso = new Date().toISOString();
  const payload = {
    workspace_id: workspaceId,
    channel: safeChannel,
    require_terms_acceptance: Boolean(input.require_terms_acceptance),
    show_terms_link: Boolean(input.show_terms_link),
    allow_email_transcript: Boolean(input.allow_email_transcript),
    terms_version: termsVersion.slice(0, 40),
    terms_title: termsTitle.slice(0, 240),
    terms_content: termsContent,
    email_legal_footer: emailLegalFooter,
    updated_at: nowIso,
    updated_by: updatedBy ?? null,
  };

  const db = admin();
  const { data, error } = await db
    .from("workspace_channel_governance")
    .upsert(payload, { onConflict: "workspace_id,channel" })
    .select(
      "id, workspace_id, channel, require_terms_acceptance, show_terms_link, allow_email_transcript, terms_version, terms_title, terms_content, email_legal_footer, updated_at, updated_by",
    )
    .single();

  if (error || !data) {
    throw new Error(
      `Falha ao salvar governança do canal (${safeChannel}): ${error?.message ?? "erro desconhecido"}`,
    );
  }

  return {
    ...(data as WorkspaceChannelGovernanceRow),
    is_custom: true,
    resolved_from: safeChannel,
  };
}

export async function recordGovernanceEvent(
  input: RecordGovernanceEventInput,
): Promise<{ id: string | null; createdAt: string }> {
  const nowIso = new Date().toISOString();
  const channel = normalizeGovernanceChannel(input.channel ?? "webchat");
  const leadName = input.leadName?.trim() ? input.leadName.trim().slice(0, 160) : null;
  const leadEmail = input.leadEmail?.trim() ? input.leadEmail.trim().toLowerCase().slice(0, 160) : null;

  let insertedId: string | null = null;
  try {
    const db = admin();
    const { data, error } = await db
      .from("governance_consent_logs")
      .insert({
        workspace_id: input.workspaceId,
        channel,
        event_type: input.eventType,
        session_id: input.sessionId?.trim() || null,
        conversation_id: input.conversationId || null,
        contact_id: input.contactId || null,
        lead_name: leadName,
        lead_email: leadEmail,
        terms_version: input.termsVersion?.trim() || DEFAULT_TERMS_VERSION,
        terms_snapshot: input.termsSnapshot ?? null,
        ip_address: input.ipAddress?.trim() || null,
        user_agent: input.userAgent?.trim()?.slice(0, 500) || null,
        metadata: input.metadata ?? {},
        created_at: nowIso,
      })
      .select("id, created_at")
      .maybeSingle();

    if (error) {
      console.warn("[governance/terms] falha ao gravar governance_consent_logs:", error.message);
    } else if (data?.id) {
      insertedId = String(data.id);
    }
  } catch (err) {
    console.warn("[governance/terms] erro inesperado ao gravar governance_consent_logs:", err);
  }

  const summary =
    input.eventType === "terms_accepted"
      ? `Aceite de Termos registrado (${channel}, v${input.termsVersion || DEFAULT_TERMS_VERSION})${leadEmail ? ` — ${leadEmail}` : ""}`
      : `Transcrição de conversa enviada por e-mail (${channel})${leadEmail ? ` para ${leadEmail}` : ""}`;

  try {
    await admin()
      .from("audit_logs")
      .insert({
        workspace_id: input.workspaceId,
        actor_user_id: null,
        actor_email: leadEmail,
        action: input.eventType,
        entity: "governance_consent_logs",
        entity_id: insertedId,
        summary,
        before: null,
        after: {
          channel,
          event_type: input.eventType,
          session_id: input.sessionId ?? null,
          lead_name: leadName,
          lead_email: leadEmail,
          terms_version: input.termsVersion ?? DEFAULT_TERMS_VERSION,
          ip_address: input.ipAddress ?? null,
        },
        source: "portal",
        severity: "info",
      });
  } catch (err) {
    console.warn("[governance/terms] falha ao gravar audit_logs:", err);
  }

  return { id: insertedId, createdAt: nowIso };
}

export async function listGovernanceConsentLogs(
  workspaceId: string,
  limit = 50,
): Promise<GovernanceConsentLogRow[]> {
  if (!workspaceId) return [];
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)));
  try {
    const db = admin();
    const { data, error } = await db
      .from("governance_consent_logs")
      .select(
        "id, workspace_id, channel, event_type, session_id, conversation_id, contact_id, lead_name, lead_email, terms_version, terms_snapshot, ip_address, user_agent, metadata, created_at",
      )
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(safeLimit);

    if (error) {
      if (!/relation .*governance_consent_logs.* does not exist/i.test(error.message ?? "")) {
        console.warn("[governance/terms] erro ao listar governance_consent_logs:", error.message);
      }
      return [];
    }
    return (data ?? []) as GovernanceConsentLogRow[];
  } catch {
    return [];
  }
}

export interface ResolvedPublicWebchatWorkspace {
  workspaceId: string;
  publicKey: string;
  allowedOrigins: string[];
}

export async function resolvePublicWebchatWorkspace(params: {
  publicKey?: string | null;
  slug?: string | null;
}): Promise<ResolvedPublicWebchatWorkspace | null> {
  const key = (params.publicKey ?? "").trim();
  const slug = (params.slug ?? "").trim();
  if (!key && !slug) return null;

  const db = admin();
  if (key) {
    const { data } = await db
      .from("workspace_public_keys")
      .select("workspace_id, public_key, allowed_origins, is_active")
      .eq("public_key", key)
      .eq("is_active", true)
      .maybeSingle();
    if (data?.workspace_id) {
      return {
        workspaceId: String(data.workspace_id),
        publicKey: String(data.public_key || key),
        allowedOrigins: (data.allowed_origins as string[] | null) ?? [],
      };
    }
    return null;
  }

  const candidates = resolvePublicLpSlugCandidates(slug);
  const searchSlugs = candidates.length > 0 ? candidates : [slug.toLowerCase()];
  let resolvedWorkspaceId: string | null = null;

  const { data: siteRow } = await db
    .from("cms_sites")
    .select("workspace_id")
    .in("slug", searchSlugs)
    .limit(1)
    .maybeSingle();

  if (siteRow?.workspace_id) {
    resolvedWorkspaceId = String(siteRow.workspace_id);
  } else {
    const { data: empRow } = await db
      .from("empreendimentos")
      .select("workspace_id")
      .in("slug", searchSlugs)
      .eq("ativo", true)
      .limit(1)
      .maybeSingle();
    if (empRow?.workspace_id) {
      resolvedWorkspaceId = String(empRow.workspace_id);
    }
  }

  if (!resolvedWorkspaceId) return null;

  const { data } = await db
    .from("workspace_public_keys")
    .select("workspace_id, public_key, allowed_origins, is_active")
    .eq("workspace_id", resolvedWorkspaceId)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!data?.workspace_id || !data.public_key) {
    return {
      workspaceId: resolvedWorkspaceId,
      publicKey: "",
      allowedOrigins: [],
    };
  }

  return {
    workspaceId: String(data.workspace_id),
    publicKey: String(data.public_key),
    allowedOrigins: (data.allowed_origins as string[] | null) ?? [],
  };
}

export function extractRequestIp(headers: Pick<Headers, "get">): string | null {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 100);
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 100);
  return null;
}

export function formatBrDateTime(input?: string | Date | null): string {
  const date = input ? new Date(input) : new Date();
  const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(validDate);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}`;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function textToHtmlParagraphs(raw: string): string {
  return escapeHtml(raw).replace(/\r?\n/g, "<br/>");
}

export function buildTranscriptEmailHtmlAndText(
  input: BuildTranscriptEmailInput,
): { html: string; text: string } {
  const companyName = (input.companyName || "Atendimento").trim();
  const leadName = (input.leadName || "Visitante").trim();
  const leadEmail = (input.leadEmail || "").trim();
  const legalFooter = (input.legalFooter || DEFAULT_EMAIL_LEGAL_FOOTER).trim();
  const termsVersion = (input.termsVersion || DEFAULT_TERMS_VERSION).trim();
  const generatedAt = formatBrDateTime(new Date());
  const acceptedAtFormatted = input.acceptedAt ? formatBrDateTime(input.acceptedAt) : null;

  const textLines: string[] = [
    `REGISTRO DA SUA CONVERSA — ${companyName}`,
    `============================================================`,
    `Solicitante: ${leadName} (${leadEmail})`,
    `Emitido em: ${generatedAt} (Horário de Brasília)`,
    ...(acceptedAtFormatted
      ? [`Aceite dos Termos (v${termsVersion}): ${acceptedAtFormatted} (Horário de Brasília)`]
      : [`Versão dos Termos aplicável: v${termsVersion}`]),
    ``,
    `HISTÓRICO COMPLETO DA CONVERSA:`,
    `------------------------------------------------------------`,
  ];

  const htmlMessageItems: string[] = [];

  for (const msg of input.messages) {
    const isUser = msg.role === "user";
    const senderLabel = isUser ? leadName : `Atendimento IA — ${companyName}`;
    const timestamp = formatBrDateTime(msg.createdAt);
    const bodyText = String(msg.text ?? "").trim();

    textLines.push(`[${timestamp}] ${senderLabel}:`);
    textLines.push(bodyText);
    textLines.push("");

    const bubbleBg = isUser ? "#eff6ff" : "#f8fafc";
    const bubbleBorder = isUser ? "#bfdbfe" : "#e2e8f0";
    const senderColor = isUser ? "#1d4ed8" : "#0f172a";

    htmlMessageItems.push(`
      <div style="margin-bottom: 12px; padding: 12px 14px; border-radius: 10px; background: ${bubbleBg}; border: 1px solid ${bubbleBorder};">
        <div style="margin-bottom: 6px; font-size: 12px;">
          <strong style="color: ${senderColor};">${escapeHtml(senderLabel)}</strong>
          <span style="color: #64748b; margin-left: 8px;">${escapeHtml(timestamp)}</span>
        </div>
        <div style="font-size: 14px; line-height: 1.55; color: #1e293b; word-break: break-word;">
          ${textToHtmlParagraphs(bodyText)}
        </div>
      </div>
    `);
  }

  textLines.push(`------------------------------------------------------------`);
  textLines.push(legalFooter);

  const html = `
<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Registro da sua conversa — ${escapeHtml(companyName)}</title>
  </head>
  <body style="margin: 0; padding: 24px 12px; background: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a;">
    <div style="max-width: 680px; margin: 0 auto; background: #ffffff; border-radius: 14px; overflow: hidden; border: 1px solid #e2e8f0;">
      <div style="background: #0f172a; color: #ffffff; padding: 20px 24px;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #94a3b8; margin-bottom: 4px;">
          Registro de Atendimento
        </div>
        <h1 style="margin: 0; font-size: 19px; font-weight: 700; color: #ffffff;">
          Registro da sua conversa — ${escapeHtml(companyName)}
        </h1>
      </div>

      <div style="padding: 20px 24px;">
        <div style="margin-bottom: 18px; padding: 12px 14px; border-radius: 10px; background: #f8fafc; border: 1px solid #e2e8f0; font-size: 13px; color: #334155; line-height: 1.6;">
          <div><strong>Solicitante:</strong> ${escapeHtml(leadName)} (${escapeHtml(leadEmail)})</div>
          <div><strong>Data/hora da emissão:</strong> ${escapeHtml(generatedAt)} (Horário de Brasília)</div>
          <div>
            <strong>Termos de Privacidade e Uso de IA (v${escapeHtml(termsVersion)}):</strong>
            ${acceptedAtFormatted ? `Aceito em ${escapeHtml(acceptedAtFormatted)} (Horário de Brasília)` : "Aceite registrado no atendimento"}
          </div>
        </div>

        <h2 style="margin: 0 0 12px; font-size: 14px; font-weight: 700; color: #0f172a; text-transform: uppercase; letter-spacing: 0.04em;">
          Histórico Completo da Conversa
        </h2>

        ${htmlMessageItems.join("\n")}

        <div style="margin-top: 24px; padding: 16px; border-radius: 10px; background: #fffbeb; border: 1px solid #fde68a; color: #78350f; font-size: 12px; line-height: 1.6;">
          ${textToHtmlParagraphs(legalFooter)}
        </div>
      </div>
    </div>
  </body>
</html>
  `.trim();

  return {
    html,
    text: textLines.join("\n"),
  };
}
