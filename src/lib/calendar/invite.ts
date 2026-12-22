import { admin } from "../supabase/admin";
import { readState, signState } from "../crypto";
import { env } from "../env";
import { notify } from "../crm/audit";
import { sendAppointmentCancellationEmail, sendAppointmentInviteEmail } from "./email";
import type {
  cancelOrRescheduleAppointment as CancelOrRescheduleFn,
  createAppointment as CreateAppointmentFn,
} from "./service";
import type { Appointment, AvailableSlot } from "./types";

const TZ = "America/Sao_Paulo";
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const RESCHEDULE_RE =
  /\b(remarc|reagend|alterar\s+hor[aá]rio|mudar\s+hor[aá]rio|trocar\s+hor[aá]rio|outro\s+hor[aá]rio|outra\s+data|cancelar\s+reuni[aã]o|desmarc)/i;

const HALLUCINATED_GCAL_MD_RE =
  /\[[^\]]*\]\(https?:\/\/calendar\.google\.com\/calendar\/render\?[^\s)]*action=TEMPLATE[^\s)]*\)/gi;
const HALLUCINATED_GCAL_URL_RE =
  /https?:\/\/calendar\.google\.com\/calendar\/render\?[^\s)\]>"]*action=TEMPLATE[^\s)\]>"]*/gi;
const HALLUCINATED_OUTLOOK_MD_RE =
  /\[[^\]]*\]\(https?:\/\/outlook\.live\.com\/calendar\/0\/deeplink\/compose\?[^\s)]*\)/gi;
const HALLUCINATED_OUTLOOK_URL_RE =
  /https?:\/\/outlook\.live\.com\/calendar\/0\/deeplink\/compose\?[^\s)\]>"]*/gi;

const ICS_TOKEN_MAX_AGE_MS = 90 * 24 * 3600_000; // 90 dias

function formatIcsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function sanitizeCn(value: string): string {
  return value.replace(/["\r\n;]/g, " ").replace(/\s+/g, " ").trim() || "Participante";
}

export function formatSaoPauloDateTime(value: string | Date): string {
  const dt = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toLocaleString("pt-BR", {
    timeZone: TZ,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function extractEmailFromText(text?: string | null): string | null {
  if (!text) return null;
  const m = text.match(EMAIL_RE);
  return m ? m[0].toLowerCase() : null;
}

export function extractEmailFromConversation(
  userMessage: string,
  history?: Array<{ role: string; content: string }>,
): string | null {
  const direct = extractEmailFromText(userMessage);
  if (direct) return direct;
  if (!Array.isArray(history)) return null;
  for (let i = history.length - 1; i >= 0; i--) {
    const turn = history[i];
    if (turn.role !== "user") continue;
    const found = extractEmailFromText(turn.content);
    if (found) return found;
  }
  return null;
}

export function isRescheduleRequest(userMessage?: string | null): boolean {
  return Boolean(userMessage && RESCHEDULE_RE.test(userMessage));
}

/**
 * Remove qualquer URL crua `calendar.google.com/calendar/render?action=TEMPLATE...`
 * ou deeplink genérico de Outlook que o LLM eventualmente alucine.
 */
export function sanitizeHallucinatedCalendarUrls(text: string): string {
  if (!text) return "";
  return text
    .replace(HALLUCINATED_GCAL_MD_RE, "")
    .replace(HALLUCINATED_GCAL_URL_RE, "")
    .replace(HALLUCINATED_OUTLOOK_MD_RE, "")
    .replace(HALLUCINATED_OUTLOOK_URL_RE, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function isTemplateCalendarUrl(url?: string | null): boolean {
  if (!url) return false;
  return (
    /calendar\.google\.com\/calendar\/render/i.test(url) && /action=TEMPLATE/i.test(url)
  ) || /outlook\.live\.com\/calendar\/0\/deeplink\/compose/i.test(url);
}

/** Busca agendamento futuro confirmado (status = 'scheduled') para o contato. */
export async function getUpcomingAppointmentForContact(
  workspaceId: string,
  contactId?: string | null,
): Promise<Appointment | null> {
  if (!workspaceId || !contactId) return null;
  try {
    const { data, error } = await admin()
      .from("appointments")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("contact_id", contactId)
      .eq("status", "scheduled")
      .gte("start_time", new Date().toISOString())
      .order("start_time", { ascending: true })
      .limit(1)
      .maybeSingle<Appointment>();
    if (error) return null;
    return data ?? null;
  } catch {
    return null;
  }
}

/** Verifica se já existe agendamento confirmado criado nos últimos `withinMinutes` minutos. */
export async function hasRecentScheduledAppointment(
  workspaceId: string,
  contactId?: string | null,
  withinMinutes = 30,
): Promise<Appointment | null> {
  if (!workspaceId || !contactId) return null;
  try {
    const sinceIso = new Date(Date.now() - withinMinutes * 60_000).toISOString();
    const { data, error } = await admin()
      .from("appointments")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("contact_id", contactId)
      .eq("status", "scheduled")
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<Appointment>();
    if (error) return null;
    return data ?? null;
  } catch {
    return null;
  }
}

export interface SignedIcsPayload {
  appointmentId: string;
  workspaceId: string;
  attendeeEmail?: string;
  attendeeName?: string;
  organizerEmail?: string;
  organizerName?: string;
}

export function signAppointmentIcsToken(payload: SignedIcsPayload): string {
  const clean: Record<string, string> = {
    a: payload.appointmentId,
    w: payload.workspaceId,
  };
  if (payload.attendeeEmail) clean.ae = payload.attendeeEmail;
  if (payload.attendeeName) clean.an = payload.attendeeName.slice(0, 80);
  if (payload.organizerEmail) clean.oe = payload.organizerEmail;
  if (payload.organizerName) clean.on = payload.organizerName.slice(0, 80);
  return signState(clean);
}

export function verifyAppointmentIcsToken(
  token: string | null | undefined,
  expectedAppointmentId?: string,
): SignedIcsPayload | null {
  if (!token) return null;
  try {
    const data = readState(token, ICS_TOKEN_MAX_AGE_MS);
    if (!data || !data.a || !data.w) return null;
    if (expectedAppointmentId && data.a !== expectedAppointmentId) return null;
    return {
      appointmentId: data.a,
      workspaceId: data.w,
      attendeeEmail: data.ae || undefined,
      attendeeName: data.an || undefined,
      organizerEmail: data.oe || undefined,
      organizerName: data.on || undefined,
    };
  } catch {
    return null;
  }
}

export function buildSignedAppointmentIcsUrl(opts: SignedIcsPayload & { appUrl?: string }): string {
  const base = (opts.appUrl || env.appUrl).replace(/\/+$/, "");
  const token = signAppointmentIcsToken(opts);
  return `${base}/api/public/appointments/${encodeURIComponent(opts.appointmentId)}/ics?t=${encodeURIComponent(token)}`;
}

/**
 * Gera conteúdo `.ics` RFC 5545 (`METHOD:REQUEST`) com remetente (`ORGANIZER`)
 * e destinatário (`ATTENDEE`) reais.
 */
export function buildAppointmentIcs(opts: {
  uid: string;
  title: string;
  description?: string | null;
  startTime: string | Date;
  endTime: string | Date;
  organizerName: string;
  organizerEmail: string;
  attendeeName?: string | null;
  attendeeEmail?: string | null;
  location?: string | null;
  meetingUrl?: string | null;
}): string {
  const start = typeof opts.startTime === "string" ? new Date(opts.startTime) : opts.startTime;
  const end = typeof opts.endTime === "string" ? new Date(opts.endTime) : opts.endTime;
  const safeStart = Number.isNaN(start.getTime()) ? new Date() : start;
  const safeEnd = Number.isNaN(end.getTime()) ? new Date(safeStart.getTime() + 30 * 60_000) : end;

  const orgName = sanitizeCn(opts.organizerName);
  const orgEmail = (opts.organizerEmail || "agenda@empresa.local").trim().toLowerCase();
  const attName = sanitizeCn(opts.attendeeName || "Convidado");
  const attEmail = (opts.attendeeEmail || "").trim().toLowerCase();

  const descParts = [opts.description?.trim() || "Reunião agendada pelo atendimento."];
  if (opts.meetingUrl && !isTemplateCalendarUrl(opts.meetingUrl)) {
    descParts.push(`Link da sala: ${opts.meetingUrl}`);
  }

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NexusReply//Agenda//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${opts.uid}@nexusreply`,
    `DTSTAMP:${formatIcsUtc(new Date())}`,
    `DTSTART:${formatIcsUtc(safeStart)}`,
    `DTEND:${formatIcsUtc(safeEnd)}`,
    `SUMMARY:${escapeIcsText(opts.title || "Reunião")}`,
    `DESCRIPTION:${escapeIcsText(descParts.join("\n"))}`,
  ];

  const location = opts.location || (opts.meetingUrl && !isTemplateCalendarUrl(opts.meetingUrl) ? opts.meetingUrl : null);
  if (location) {
    lines.push(`LOCATION:${escapeIcsText(location)}`);
  }

  lines.push(`ORGANIZER;CN="${orgName}":mailto:${orgEmail}`);
  if (attEmail) {
    lines.push(`ATTENDEE;CN="${attName}";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${attEmail}`);
  }
  lines.push("STATUS:CONFIRMED", "SEQUENCE:0", "END:VEVENT", "END:VCALENDAR", "");

  return lines.join("\r\n");
}

/**
 * Gera conteúdo `.ics` RFC 5545 (`METHOD:CANCEL`) para cancelar o evento
 * na agenda do lead e dos executivos.
 */
export function buildAppointmentCancelIcs(opts: {
  uid: string;
  title: string;
  startTime: string | Date;
  endTime: string | Date;
  organizerName: string;
  organizerEmail: string;
  attendeeName?: string | null;
  attendeeEmail?: string | null;
  reason?: string | null;
}): string {
  const start = typeof opts.startTime === "string" ? new Date(opts.startTime) : opts.startTime;
  const end = typeof opts.endTime === "string" ? new Date(opts.endTime) : opts.endTime;
  const safeStart = Number.isNaN(start.getTime()) ? new Date() : start;
  const safeEnd = Number.isNaN(end.getTime()) ? new Date(safeStart.getTime() + 30 * 60_000) : end;

  const orgName = sanitizeCn(opts.organizerName);
  const orgEmail = (opts.organizerEmail || "agenda@empresa.local").trim().toLowerCase();
  const attName = sanitizeCn(opts.attendeeName || "Convidado");
  const attEmail = (opts.attendeeEmail || "").trim().toLowerCase();

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NexusReply//Agenda//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:CANCEL",
    "BEGIN:VEVENT",
    `UID:${opts.uid}@nexusreply`,
    `DTSTAMP:${formatIcsUtc(new Date())}`,
    `DTSTART:${formatIcsUtc(safeStart)}`,
    `DTEND:${formatIcsUtc(safeEnd)}`,
    `SUMMARY:${escapeIcsText(opts.title || "Reunião")}`,
    `DESCRIPTION:${escapeIcsText(opts.reason?.trim() || "Reunião cancelada conforme solicitação.")}`,
    `ORGANIZER;CN="${orgName}":mailto:${orgEmail}`,
  ];
  if (attEmail) {
    lines.push(`ATTENDEE;CN="${attName}";ROLE=REQ-PARTICIPANT:mailto:${attEmail}`);
  }
  lines.push("STATUS:CANCELLED", "SEQUENCE:1", "END:VEVENT", "END:VCALENDAR", "");
  return lines.join("\r\n");
}

/**
 * Monta um bloco limpo de confirmação de agendamento para o chat,
 * exibindo data/hora uma única vez e botão azul de orientação (sem exibir URL crua nem baixar .ics).
 */
export function formatAppointmentConfirmationBlock(opts: {
  startTime: string | Date;
  organizerLabel: string;
  attendeeEmail?: string | null;
  roomUrl?: string | null;
  icsUrl?: string | null;
  sentViaProvider?: boolean;
  emailDelivered?: boolean;
  emailError?: string | null;
  channel?: "whatsapp" | "instagram" | "webchat";
}): string {
  const when = formatSaoPauloDateTime(opts.startTime);
  const inviteSent = Boolean(opts.sentViaProvider || opts.emailDelivered);
  const lines = [
    `📅 Data e horário: ${when} (horário de Brasília)`,
    `👤 Organizador: ${opts.organizerLabel}`,
  ];
  if (opts.attendeeEmail) {
    lines.push(
      inviteSent
        ? `✉️ Convite enviado para: ${opts.attendeeEmail}`
        : `✉️ E-mail registrado: ${opts.attendeeEmail}`,
    );
  }
  if (opts.roomUrl && !isTemplateCalendarUrl(opts.roomUrl) && !opts.roomUrl.includes("/ics")) {
    lines.push(`🎥 Link da sala: ${opts.roomUrl}`);
  }
  if (inviteSent) {
    if (opts.channel === "whatsapp" || opts.channel === "instagram") {
      lines.push(
        opts.attendeeEmail
          ? `📌 Para adicionar à sua agenda, abra o convite enviado para ${opts.attendeeEmail} e clique em "Sim / Aceitar".`
          : `📌 Para adicionar à sua agenda, abra o convite enviado no seu e-mail e clique em "Sim / Aceitar".`,
      );
    } else {
      const emailArg = opts.attendeeEmail?.trim() || "";
      lines.push(`[[CALENDAR_CTA:Confirmar convite na agenda|${emailArg}]]`);
    }
  } else if (opts.icsUrl) {
    if (opts.channel === "whatsapp" || opts.channel === "instagram") {
      lines.push(
        `⚠️ O envio automático do convite por e-mail está temporariamente indisponível. Você pode adicionar a reunião diretamente à sua agenda pelo link: ${opts.icsUrl}`,
      );
    } else {
      lines.push(
        `⚠️ O envio automático do convite por e-mail está temporariamente indisponível. Você pode adicionar a reunião diretamente à sua agenda clicando aqui: [Adicionar à agenda (.ics)](${opts.icsUrl})`,
      );
    }
  } else {
    lines.push(
      opts.attendeeEmail
        ? `⚠️ Sua reunião está registrada em nossa agenda, mas o envio automático do e-mail está indisponível no momento. Nossa equipe enviará o convite para ${opts.attendeeEmail} em seguida.`
        : `⚠️ Sua reunião está registrada em nossa agenda, mas o envio automático do e-mail está indisponível no momento. Nossa equipe confirmará o convite em seguida.`,
    );
  }
  return lines.join("\n");
}

/**
 * Monta o bloco de instruções de agendamento inteligente para os prompts
 * de `orchestrator.ts` e `agent-service.ts`.
 */
export function buildSchedulingPromptSection(opts: {
  slots: AvailableSlot[];
  upcomingAppointment?: Appointment | null;
  contactEmail?: string | null;
  contactName?: string | null;
  calendarConnectedLabel?: string | null;
  /** Quando true, suprime a exibição de horários e proíbe insistir em agendamento neste turno. */
  suppressSchedulingOffer?: boolean;
  /** Resumo dos gatilhos que reativam a oferta de agenda (valores, agenda, falar com alguém). */
  reactivationTriggersSummary?: string | null;
}): string {
  if (opts.upcomingAppointment) {
    const when = formatSaoPauloDateTime(opts.upcomingAppointment.start_time);
    return [
      `[REUNIÃO JÁ AGENDADA: ${when} — "${opts.upcomingAppointment.title}"]`,
      opts.contactEmail ? `E-mail atual do convite: ${opts.contactEmail}` : "",
      `PROIBIDO emitir a tag [[SCHEDULE:...]] ou repetir links de agenda/convite nesta resposta, pois a reunião já está confirmada.`,
      `REGRAS PARA ALTERAÇÃO / CORREÇÃO / CANCELAMENTO:`,
      `(1) Se o cliente informar que o e-mail está errado e ainda NÃO passou o e-mail correto: peça o e-mail correto com cordialidade.`,
      `(2) Assim que o cliente informar o e-mail correto: confirme que cancelará o convite anterior e enviará um novo convite para o e-mail correto (SEM repetir a data/hora no texto introdutório) e emita [[UPDATE_SCHEDULE_EMAIL:novo_email@dominio.com]].`,
      `(3) Se o cliente informar que deseja cancelar a reunião: confirme o cancelamento com empatia, avise que a reunião foi cancelada na agenda e que ambos receberão a confirmação por e-mail, e emita [[CANCEL_SCHEDULE:Solicitado pelo lead]].`,
      `(4) Somente ofereça novos horários ou emita [[SCHEDULE:...]] se o cliente pedir explicitamente para remarcar/alterar o horário.`,
    ]
      .filter(Boolean)
      .join("\n");
  }

  if (opts.suppressSchedulingOffer) {
    const triggers =
      opts.reactivationTriggersSummary?.trim() ||
      "valores/preços, agendamento/reunião ou pedido para conversar com alguém";
    return [
      `[AGENDA EM PAUSA NESTE TURNO — NÃO OFERECER HORÁRIOS]`,
      `O cliente já recebeu uma oferta de agenda/reunião anteriormente, ignorou essa oferta e iniciou outras perguntas.`,
      `PROIBIDO mencionar reunião, agenda, marcação, opções de horário ou perguntar "qual horário fica melhor" nesta resposta. NÃO emita [[SCHEDULE:...]].`,
      `Responda de forma cordial, clara e completa APENAS à dúvida atual do cliente. Só retome o assunto de agenda em turnos futuros se o cliente acionar um destes gatilhos: ${triggers}.`,
    ].join("\n");
  }

  const topSlots = opts.slots.slice(0, 4);
  const slotsText = topSlots.length
    ? topSlots.map((s, idx) => `${idx + 1}. ${s.label} (ISO: ${s.start})`).join("\n")
    : "Consulte disponibilidade com a equipe comercial.";

  const emailStatus = opts.contactEmail
    ? `E-mail já informado pelo cliente: ${opts.contactEmail} (ANTES de agendar e emitir [[SCHEDULE:...]], confirme explicitamente: "O convite será enviado para o e-mail ${opts.contactEmail}. Esse e-mail está correto?").`
    : "E-mail do cliente ainda não cadastrado (se o cliente aceitar a reunião, solicite o e-mail dele ANTES de emitir [[SCHEDULE:...]]).";

  return [
    `[AGENDA E HORÁRIOS DISPONÍVEIS (America/Sao_Paulo)]`,
    opts.calendarConnectedLabel ? `Agenda conectada: ${opts.calendarConnectedLabel}` : "Agenda corporativa ativa para emissão de convite oficial.",
    `Próximos horários disponíveis:\n${slotsText}`,
    emailStatus,
    `REGRAS ESTRITAS DE AGENDAMENTO:`,
    `(a) NUNCA gere links de calendário por conta própria (jamais escreva URLs calendar.google.com, outlook.live.com ou links .ics) e NUNCA diga "escolha o horário no link abaixo".`,
    `(b) QUALIFICAÇÃO OBRIGATÓRIA ANTES DE OFERECER AGENDA: NUNCA ofereça reunião nem exiba os horários disponíveis acima na primeira interação ou quando o lead estiver apenas sondando/com curiosidade. Antes de sugerir reunião, entenda o real interesse e maturidade do lead (dimensões/metragem e preferência de piso/posição, se já tem empresa criada, se possui outras lojas ou é a primeira, expectativa de valor, se já tem plano de negócio/planejamento e se o projeto é concreto). SOMENTE depois dessa qualificação confirmar interesse real, ofereça a reunião listando 3 a 4 opções disponíveis acima.`,
    `(c) CONFIRMAÇÃO DE E-MAIL ANTES DO CONVITE: Se o lead aceitar a reunião, solicite o e-mail caso não tenha informado. Se já informou o e-mail anteriormente, pergunte explicitamente antes de enviar: "O convite será enviado para o e-mail X. Esse e-mail está correto?".`,
    `(d) EMISSÃO SEM DUPLICAR DATA/HORA: SOMENTE DEPOIS que o cliente escolher o horário E confirmar/informar o e-mail, emita UMA ÚNICA VEZ a tag [[SCHEDULE:ISO_DO_HORARIO|Título|email_do_cliente]] (ex.: [[SCHEDULE:2026-12-16T14:00:00-03:00|Reunião Comercial com ${opts.contactName || "Cliente"}|${opts.contactEmail || "email@cliente.com"}]]). NO TEXTO ANTES DA TAG, NÃO repita a data nem o horário e NÃO afirme que o e-mail já foi enviado — diga apenas que a reunião foi agendada com sucesso, pois a data, o horário e a confirmação real do convite aparecerão automaticamente no bloco abaixo da tag.`,
    `(e) ANTI-INSISTÊNCIA NA AGENDA: Se o cliente ignorar uma oferta de agenda anterior e começar a fazer outras perguntas, NÃO volte a oferecer horários nem repita "qual horário fica melhor" nas mensagens seguintes. Responda apenas às novas perguntas e só retome a agenda se o cliente mencionar valores, agendamento/reunião ou pedir para conversar com alguém.`,
  ].join("\n");
}

async function resolveOrganizerInfo(
  workspaceId: string,
  calendarConnectionId?: string | null,
  fallbackName?: string | null,
  fallbackEmail?: string | null,
): Promise<{ name: string; email: string; defaultMeetingUrl: string | null }> {
  let orgName = fallbackName?.trim() || "";
  let orgEmail = fallbackEmail?.trim() || "";
  let defaultMeetingUrl: string | null = null;

  try {
    const db = admin();
    const [wsRes, calRes] = await Promise.all([
      db.from("workspaces").select("name").eq("id", workspaceId).maybeSingle(),
      calendarConnectionId
        ? db.from("calendar_connections").select("account_email, settings").eq("id", calendarConnectionId).maybeSingle()
        : db
            .from("calendar_connections")
            .select("account_email, settings")
            .eq("workspace_id", workspaceId)
            .eq("status", "active")
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
    ]);

    if (!orgName && wsRes.data?.name) orgName = String(wsRes.data.name).trim();
    if (!orgEmail && calRes.data?.account_email) orgEmail = String(calRes.data.account_email).trim();
    const calSettings = (calRes.data?.settings ?? {}) as { default_meeting_url?: string };
    if (calSettings.default_meeting_url && !isTemplateCalendarUrl(calSettings.default_meeting_url)) {
      defaultMeetingUrl = calSettings.default_meeting_url;
    }
  } catch {
    // fallback silencioso
  }

  return {
    name: orgName || "Equipe Comercial",
    email: orgEmail || "agenda@atendimento.local",
    defaultMeetingUrl,
  };
}

const MAX_DOSSIER_CHARS = 6500;

function stripInternalTagsForTranscript(text: string): string {
  return text
    .replace(/\[\[SCHEDULE:[^\]]+\]\]/gi, "")
    .replace(/\[\[CANCEL_SCHEDULE(?::[^\]]*)?\]\]/gi, "")
    .replace(/\[\[UPDATE_SCHEDULE_EMAIL:[^\]]+\]\]/gi, "")
    .replace(/\[\[CALENDAR_CTA:[^\]]+\]\]/gi, "")
    .replace(/\[\[SEND_IMAGE:[^\]]+\]\]/gi, "[imagem enviada]")
    .replace(/\[\[QUALIFY:[^\]]+\]\]/gi, "")
    .replace(/\[\[ROUTE:(?:commercial|relationship|public)\]\]/gi, "")
    .replace(/\[\[OPEN_TICKET:[^\]]+\]\]/gi, "")
    .replace(/\[\[HANDOFF\]\]/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface AppointmentDossierInput {
  title: string;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  leadSource?: string | null;
  interest?: string | null;
  channel?: "whatsapp" | "instagram" | "webchat" | string | null;
  qualificationAnswers?: Record<string, string> | null;
  qualificationScore?: number | null;
  qualificationSummary?: string | null;
  transcript?: Array<{ role: "user" | "assistant" | string; content: string }>;
  crmLink?: string | null;
}

/**
 * Monta o dossiê completo da reunião para o corpo do convite (Google Calendar / Outlook / .ics)
 * e para o registro interno do Executivo de Vendas: dados do lead, interesse/qualificação e
 * transcrição organizada da conversa realizada pelo agente de IA.
 */
export function buildAppointmentDossierDescription(input: AppointmentDossierInput): string {
  const sections: string[] = [];

  const headerLines = [
    `📋 DOSSIÊ DO LEAD — ${input.title || "Reunião Comercial"}`,
    `• Nome: ${input.contactName?.trim() || "Não informado"}`,
  ];
  if (input.contactPhone?.trim()) headerLines.push(`• Telefone / WhatsApp: ${input.contactPhone.trim()}`);
  if (input.contactEmail?.trim()) headerLines.push(`• E-mail: ${input.contactEmail.trim()}`);
  if (input.leadSource?.trim()) headerLines.push(`• Origem do Lead: ${input.leadSource.trim()}`);
  if (input.channel?.trim()) {
    const chLabel =
      input.channel === "whatsapp"
        ? "WhatsApp"
        : input.channel === "instagram"
          ? "Instagram"
          : input.channel === "webchat"
            ? "Chatbot do Site"
            : input.channel;
    headerLines.push(`• Canal de atendimento: ${chLabel}`);
  }
  if (input.interest?.trim()) headerLines.push(`• Interesse principal: ${input.interest.trim()}`);
  if (input.crmLink?.trim()) headerLines.push(`• Abrir no CRM: ${input.crmLink.trim()}`);
  sections.push(headerLines.join("\n"));

  const qEntries = Object.entries(input.qualificationAnswers ?? {}).filter(
    ([, val]) => typeof val === "string" && val.trim().length > 0,
  );
  if (qEntries.length > 0 || (input.qualificationScore && input.qualificationScore > 0) || input.qualificationSummary?.trim()) {
    const qualLines: string[] = ["🎯 QUALIFICAÇÃO & INTERESSE"];
    if (input.qualificationScore && input.qualificationScore > 0) {
      qualLines.push(`• Pontuação de qualificação: ${input.qualificationScore}/100`);
    }
    for (const [k, v] of qEntries) {
      qualLines.push(`• ${k}: ${v.trim()}`);
    }
    if (input.qualificationSummary?.trim()) {
      qualLines.push(`• Resumo: ${input.qualificationSummary.trim()}`);
    }
    sections.push(qualLines.join("\n"));
  }

  const cleanTurns = (input.transcript ?? [])
    .map((t) => ({
      role: t.role === "user" ? "Lead" : "Agente IA",
      content: stripInternalTagsForTranscript(String(t.content ?? "")),
    }))
    .filter((t) => t.content.length > 0);

  if (cleanTurns.length > 0) {
    const baseText = sections.join("\n\n");
    const transcriptHeader = "💬 CONVERSA REALIZADA COM O AGENTE IA";
    const budget = Math.max(400, MAX_DOSSIER_CHARS - baseText.length - transcriptHeader.length - 32);

    const formattedLines: string[] = [];
    let used = 0;
    // Prioriza manter as mensagens mais recentes caso ultrapasse o limite do provedor de calendário
    for (let i = cleanTurns.length - 1; i >= 0; i--) {
      const line = `${cleanTurns[i].role}: ${cleanTurns[i].content.slice(0, 600)}`;
      if (used + line.length + 1 > budget && formattedLines.length > 0) {
        formattedLines.unshift("(... mensagens anteriores disponíveis no Inbox do CRM ...)");
        break;
      }
      formattedLines.unshift(line);
      used += line.length + 1;
    }

    sections.push(`${transcriptHeader}\n${formattedLines.join("\n")}`);
  }

  return sections.join("\n\n").slice(0, MAX_DOSSIER_CHARS);
}

/**
 * Processa tags `[[SCHEDULE:ISO|Título|email_opcional]]` no texto gerado pela IA (CMS ou agente),
 * aplicando trava anti-repetição (30 min), sanitização de URLs `action=TEMPLATE` alucinadas,
 * atualização best-effort de `contacts.email`, montagem do dossiê completo da conversa para o
 * convite do executivo e geração de convite oficial (OAuth ou `.ics` assinado).
 */
export async function processScheduleTagsInReply(opts: {
  reply: string;
  workspaceId: string;
  contactId: string;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  conversationId?: string | null;
  leadSource?: string | null;
  interest?: string | null;
  channel?: "whatsapp" | "instagram" | "webchat";
  userMessage: string;
  history?: Array<{ role: string; content: string }>;
  organizerFallbackName?: string | null;
  organizerFallbackEmail?: string | null;
  appUrl?: string;
  createAppointmentFn?: typeof CreateAppointmentFn;
  cancelAppointmentFn?: typeof CancelOrRescheduleFn;
  getUpcomingAppointmentFn?: typeof getUpcomingAppointmentForContact;
  hasRecentAppointmentFn?: typeof hasRecentScheduledAppointment;
  sendInviteEmailFn?: typeof sendAppointmentInviteEmail;
  sendCancelEmailFn?: typeof sendAppointmentCancellationEmail;
}): Promise<{
  reply: string;
  scheduled: boolean;
  cancelled?: boolean;
  emailUpdated?: boolean;
  emailDelivered?: boolean;
  emailError?: string | null;
  resolvedEmail?: string | null;
  appointmentId: string | null;
  blockedDuplicate: boolean;
}> {
  let text = sanitizeHallucinatedCalendarUrls(opts.reply);

  const cancelRe = /\[\[CANCEL_SCHEDULE(?::([^\]]*))?\]\]/gi;
  const updateEmailRe = /\[\[UPDATE_SCHEDULE_EMAIL:([^\]]+)\]\]/gi;
  const scheduleRe = /\[\[SCHEDULE:([^|\]]+)(?:\|([^|\]]*))?(?:\|([^\]]*))?\]\]/g;

  const cancelMatches = [...text.matchAll(cancelRe)];
  const updateEmailMatches = [...text.matchAll(updateEmailRe)];
  const scheduleMatches = [...text.matchAll(scheduleRe)];

  // 1) Correção de e-mail do convite: cancela o convite anterior e envia um novo para o e-mail correto
  if (updateEmailMatches.length > 0) {
    const primaryUpdate = updateEmailMatches[0];
    const correctedEmail =
      extractEmailFromText(primaryUpdate[1]) || extractEmailFromText(opts.userMessage);

    if (correctedEmail) {
      try {
        const fetchUpcoming = opts.getUpcomingAppointmentFn ?? getUpcomingAppointmentForContact;
        const existingAppt = await fetchUpcoming(opts.workspaceId, opts.contactId);
        const serviceMod =
          opts.cancelAppointmentFn && opts.createAppointmentFn ? null : await import("./service");
        const canceller = opts.cancelAppointmentFn ?? serviceMod!.cancelOrRescheduleAppointment;
        const creator = opts.createAppointmentFn ?? serviceMod!.createAppointment;
        const sendCancel = opts.sendCancelEmailFn ?? sendAppointmentCancellationEmail;
        const sendInvite = opts.sendInviteEmailFn ?? sendAppointmentInviteEmail;

        const oldEmail =
          opts.contactEmail?.trim() ||
          extractEmailFromConversation("", opts.history) ||
          null;

        // Atualiza contacts.email para o e-mail correto
        if (opts.contactId) {
          try {
            await admin()
              .from("contacts")
              .update({ email: correctedEmail })
              .eq("id", opts.contactId)
              .eq("workspace_id", opts.workspaceId);
          } catch {
            // best-effort
          }
        }

        if (existingAppt) {
          const organizer = await resolveOrganizerInfo(
            opts.workspaceId,
            existingAppt.calendar_connection_id,
            opts.organizerFallbackName,
            opts.organizerFallbackEmail,
          );

          // Cancela convite anterior na aplicação e na agenda do executivo
          await canceller({
            workspaceId: opts.workspaceId,
            appointmentId: existingAppt.id,
            action: "cancel",
          });

          // Envia cancelamento para o e-mail anterior (e executivo)
          const cancelIcs = buildAppointmentCancelIcs({
            uid: existingAppt.id,
            title: existingAppt.title,
            startTime: existingAppt.start_time,
            endTime: existingAppt.end_time,
            organizerName: organizer.name,
            organizerEmail: organizer.email,
            attendeeName: opts.contactName,
            attendeeEmail: oldEmail,
            reason: `Correção de e-mail do convidado para ${correctedEmail}`,
          });
          const cancelEmailRes = await sendCancel({
            workspaceId: opts.workspaceId,
            title: existingAppt.title,
            whenFormatted: formatSaoPauloDateTime(existingAppt.start_time),
            organizerName: organizer.name,
            organizerEmail: organizer.email,
            attendeeName: opts.contactName,
            attendeeEmail: oldEmail && oldEmail !== correctedEmail ? oldEmail : null,
            reason: `Convite reemitido para o e-mail corrigido (${correctedEmail}).`,
            icsCancelContent: cancelIcs,
          }).catch((err) => {
            const msg = err instanceof Error ? err.message : String(err);
            console.error("[calendar/invite] Erro ao enviar e-mail de cancelamento (correção de e-mail):", msg);
            return { sent: false, provider: "none" as const, recipients: [], error: msg };
          });
          if (!cancelEmailRes.sent && oldEmail && oldEmail !== correctedEmail) {
            console.warn("[calendar/invite] E-mail de cancelamento anterior não entregue:", cancelEmailRes.error);
          }

          // Cria novo agendamento no mesmo horário com o e-mail corrigido
          const durationMinutes = Math.max(
            15,
            Math.round(
              (Date.parse(existingAppt.end_time) - Date.parse(existingAppt.start_time)) / 60_000,
            ) || 30,
          );
          const newAppt = await creator({
            workspaceId: opts.workspaceId,
            contactId: opts.contactId,
            attendeeEmail: correctedEmail,
            title: existingAppt.title,
            description: existingAppt.description ?? undefined,
            startTime: existingAppt.start_time,
            durationMinutes,
            preferIcsInvite: true,
            source: "agent",
          });

          const isOAuthReal = Boolean(
            newAppt.provider_event_id &&
              !/^(google|outlook)_\d+$/.test(newAppt.provider_event_id) &&
              newAppt.meeting_url &&
              !isTemplateCalendarUrl(newAppt.meeting_url),
          );

          const roomUrl =
            newAppt.meeting_url &&
            !isTemplateCalendarUrl(newAppt.meeting_url) &&
            !newAppt.meeting_url.includes("/ics")
              ? newAppt.meeting_url
              : organizer.defaultMeetingUrl;

          let updateEmailDelivered = isOAuthReal;
          let updateEmailError: string | null = null;
          let updateIcsUrl: string | null = null;

          if (!isOAuthReal) {
            updateIcsUrl = buildSignedAppointmentIcsUrl({
              appointmentId: newAppt.id,
              workspaceId: opts.workspaceId,
              attendeeEmail: correctedEmail,
              attendeeName: opts.contactName ?? undefined,
              organizerEmail: organizer.email,
              organizerName: organizer.name,
              appUrl: opts.appUrl,
            });
            const inviteIcs = buildAppointmentIcs({
              uid: newAppt.id,
              title: newAppt.title,
              description: newAppt.description,
              startTime: newAppt.start_time,
              endTime: newAppt.end_time,
              organizerName: organizer.name,
              organizerEmail: organizer.email,
              attendeeName: opts.contactName,
              attendeeEmail: correctedEmail,
              meetingUrl: roomUrl,
            });
            const inviteRes = await sendInvite({
              workspaceId: opts.workspaceId,
              title: newAppt.title,
              whenFormatted: formatSaoPauloDateTime(newAppt.start_time),
              organizerName: organizer.name,
              organizerEmail: organizer.email,
              attendeeName: opts.contactName,
              attendeeEmail: correctedEmail,
              roomUrl,
              icsContent: inviteIcs,
            }).catch((err) => {
              const msg = err instanceof Error ? err.message : String(err);
              console.error("[calendar/invite] Erro ao reenviar convite por e-mail:", msg);
              return { sent: false, provider: "none" as const, recipients: [], error: msg };
            });
            updateEmailDelivered = Boolean(inviteRes?.sent);
            updateEmailError = inviteRes?.error ?? null;
            if (!updateEmailDelivered) {
              console.error("[calendar/invite] Convite (correção de e-mail) NÃO enviado:", {
                appointmentId: newAppt.id,
                attendeeEmail: correctedEmail,
                provider: inviteRes?.provider,
                error: updateEmailError,
              });
            }
          }

          const confirmationBlock = formatAppointmentConfirmationBlock({
            startTime: newAppt.start_time,
            organizerLabel:
              organizer.email && organizer.email !== "agenda@atendimento.local"
                ? `${organizer.name} (${organizer.email})`
                : organizer.name,
            attendeeEmail: correctedEmail,
            roomUrl,
            icsUrl: updateIcsUrl,
            sentViaProvider: isOAuthReal,
            emailDelivered: updateEmailDelivered,
            emailError: updateEmailError,
            channel: opts.channel,
          });

          if (!updateEmailDelivered) {
            const beforeTag = text.slice(0, primaryUpdate.index ?? 0).trim();
            if (/envi(?:amos|ei)\s+(?:um\s+novo\s+|o\s+)?convite|convite\s+(?:oficial\s+)?(?:foi\s+)?enviado/i.test(beforeTag)) {
              text = `E-mail da reunião atualizado para ${correctedEmail}!\n\n${confirmationBlock}`;
            } else {
              text = text.replace(primaryUpdate[0], confirmationBlock);
            }
          } else {
            text = text.replace(primaryUpdate[0], confirmationBlock);
          }
          text = text
            .replace(updateEmailRe, "")
            .replace(cancelRe, "")
            .replace(scheduleRe, "")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
          return {
            reply: text,
            scheduled: true,
            emailUpdated: true,
            emailDelivered: updateEmailDelivered,
            emailError: updateEmailError,
            resolvedEmail: correctedEmail,
            appointmentId: newAppt.id,
            blockedDuplicate: false,
          };
        }
      } catch (err) {
        console.error("[calendar/invite] Falha ao processar [[UPDATE_SCHEDULE_EMAIL]]:", err);
      }
    }
    text = text.replace(updateEmailRe, "").replace(/\n{3,}/g, "\n\n").trim();
    if (scheduleMatches.length === 0 && cancelMatches.length === 0) {
      return { reply: text, scheduled: false, appointmentId: null, blockedDuplicate: false };
    }
  }

  // 2) Cancelamento de reunião na aplicação, agenda dos executivos e por e-mail às partes
  if (cancelMatches.length > 0 && scheduleMatches.length === 0) {
    const reason = cancelMatches[0][1]?.trim() || "Solicitado pelo lead no atendimento";
    try {
      const fetchUpcoming = opts.getUpcomingAppointmentFn ?? getUpcomingAppointmentForContact;
      const existingAppt = await fetchUpcoming(opts.workspaceId, opts.contactId);
      if (existingAppt) {
        const serviceMod = opts.cancelAppointmentFn ? null : await import("./service");
        const canceller = opts.cancelAppointmentFn ?? serviceMod!.cancelOrRescheduleAppointment;
        const sendCancel = opts.sendCancelEmailFn ?? sendAppointmentCancellationEmail;

        const organizer = await resolveOrganizerInfo(
          opts.workspaceId,
          existingAppt.calendar_connection_id,
          opts.organizerFallbackName,
          opts.organizerFallbackEmail,
        );

        await canceller({
          workspaceId: opts.workspaceId,
          appointmentId: existingAppt.id,
          action: "cancel",
        });

        const attendeeEmail =
          opts.contactEmail?.trim() ||
          extractEmailFromConversation(opts.userMessage, opts.history) ||
          null;

        const cancelIcs = buildAppointmentCancelIcs({
          uid: existingAppt.id,
          title: existingAppt.title,
          startTime: existingAppt.start_time,
          endTime: existingAppt.end_time,
          organizerName: organizer.name,
          organizerEmail: organizer.email,
          attendeeName: opts.contactName,
          attendeeEmail,
          reason,
        });

        const cancelEmailRes = await sendCancel({
          workspaceId: opts.workspaceId,
          title: existingAppt.title,
          whenFormatted: formatSaoPauloDateTime(existingAppt.start_time),
          organizerName: organizer.name,
          organizerEmail: organizer.email,
          attendeeName: opts.contactName,
          attendeeEmail,
          reason,
          icsCancelContent: cancelIcs,
        }).catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          console.error("[calendar/invite] Erro ao enviar e-mail de cancelamento:", msg);
          return { sent: false, provider: "none" as const, recipients: [], error: msg };
        });
        if (!cancelEmailRes.sent) {
          console.warn("[calendar/invite] E-mail de cancelamento não entregue:", cancelEmailRes.error);
        }

        await notify(opts.workspaceId, {
          type: "appointment_cancelled",
          title: `Reunião cancelada: ${existingAppt.title}`,
          body: `${formatSaoPauloDateTime(existingAppt.start_time)}${attendeeEmail ? ` · Lead: ${attendeeEmail}` : ""} · ${reason}`,
          link: "/app/calendar",
          severity: "warning",
          userId: existingAppt.user_id ?? null,
        }).catch(() => {});

        text = text.replace(cancelRe, "").replace(/\n{3,}/g, "\n\n").trim();
        return {
          reply: text,
          scheduled: false,
          cancelled: true,
          appointmentId: existingAppt.id,
          blockedDuplicate: false,
        };
      }
    } catch (err) {
      console.error("[calendar/invite] Falha ao processar [[CANCEL_SCHEDULE]]:", err);
    }
    text = text.replace(cancelRe, "").replace(/\n{3,}/g, "\n\n").trim();
    return { reply: text, scheduled: false, cancelled: false, appointmentId: null, blockedDuplicate: false };
  }

  const matches = scheduleMatches;
  if (matches.length === 0) {
    return { reply: text, scheduled: false, appointmentId: null, blockedDuplicate: false };
  }

  const checkRecent = opts.hasRecentAppointmentFn ?? hasRecentScheduledAppointment;
  if (!isRescheduleRequest(opts.userMessage)) {
    const recent = await checkRecent(opts.workspaceId, opts.contactId, 30);
    if (recent) {
      text = text.replace(scheduleRe, "").replace(/\n{3,}/g, "\n\n").trim();
      return { reply: text, scheduled: false, appointmentId: recent.id, blockedDuplicate: true };
    }
  }

  const primary = matches[0];
  const isoStart = primary[1].trim();
  const title = (primary[2]?.trim() || `Reunião com ${opts.contactName || "Cliente"}`).trim();
  const tagEmail = extractEmailFromText(primary[3]);
  const convEmail = extractEmailFromConversation(opts.userMessage, opts.history);
  const resolvedEmail = tagEmail || opts.contactEmail?.trim() || convEmail || null;

  // Atualiza contacts.email em try/catch se estava vazio e o cliente informou agora
  if (resolvedEmail && !opts.contactEmail?.trim() && opts.contactId) {
    try {
      await admin()
        .from("contacts")
        .update({ email: resolvedEmail })
        .eq("id", opts.contactId)
        .eq("workspace_id", opts.workspaceId);
    } catch {
      // ignora silenciosamente caso coluna/mock não suporte
    }
  }

  try {
    // Enriquecimento best-effort para montar o dossiê completo do convite (dados + qualificação + conversa)
    let resolvedName = opts.contactName?.trim() || null;
    let resolvedPhone = opts.contactPhone?.trim() || null;
    let resolvedLeadSource = opts.leadSource?.trim() || null;
    let resolvedInterest = opts.interest?.trim() || null;
    let qualificationAnswers: Record<string, string> | null = null;
    let qualificationScore: number | null = null;
    let qualificationSummary: string | null = null;
    let transcript: Array<{ role: string; content: string }> = Array.isArray(opts.history)
      ? [...opts.history]
      : [];

    try {
      const db = admin();
      const [contactRes, qualRes, msgsRes] = await Promise.all([
        opts.contactId
          ? db
              .from("contacts")
              .select("name, phone_number, lead_source, interest")
              .eq("id", opts.contactId)
              .eq("workspace_id", opts.workspaceId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        opts.conversationId
          ? db
              .from("qualification_responses")
              .select("answers, score, summary")
              .eq("workspace_id", opts.workspaceId)
              .eq("conversation_id", opts.conversationId)
              .maybeSingle()
          : opts.contactId
            ? db
                .from("qualification_responses")
                .select("answers, score, summary")
                .eq("workspace_id", opts.workspaceId)
                .eq("contact_id", opts.contactId)
                .order("updated_at", { ascending: false })
                .limit(1)
                .maybeSingle()
            : Promise.resolve({ data: null }),
        opts.conversationId
          ? db
              .from("messages")
              .select("direction, text")
              .eq("conversation_id", opts.conversationId)
              .order("created_at", { ascending: true })
              .limit(40)
          : Promise.resolve({ data: null }),
      ]);

      const cRow = contactRes?.data as {
        name?: string | null;
        phone_number?: string | null;
        lead_source?: string | null;
        interest?: string | null;
      } | null;
      if (cRow) {
        if (!resolvedName && cRow.name) resolvedName = String(cRow.name).trim();
        if (!resolvedPhone && cRow.phone_number) resolvedPhone = String(cRow.phone_number).trim();
        if (!resolvedLeadSource && cRow.lead_source) resolvedLeadSource = String(cRow.lead_source).trim();
        if (!resolvedInterest && cRow.interest) resolvedInterest = String(cRow.interest).trim();
      }

      const qRow = qualRes?.data as {
        answers?: Record<string, string> | null;
        score?: number | null;
        summary?: string | null;
      } | null;
      if (qRow) {
        if (qRow.answers && typeof qRow.answers === "object" && !Array.isArray(qRow.answers)) {
          qualificationAnswers = qRow.answers;
        }
        if (typeof qRow.score === "number") qualificationScore = qRow.score;
        if (qRow.summary) qualificationSummary = String(qRow.summary);
      }

      const dbMsgs = Array.isArray(msgsRes?.data)
        ? (msgsRes.data as Array<{ direction?: string; text?: string | null }>)
        : [];
      if (dbMsgs.length > 0) {
        transcript = dbMsgs
          .filter((m) => typeof m.text === "string" && m.text.trim().length > 0)
          .map((m) => ({
            role: m.direction === "in" ? "user" : "assistant",
            content: String(m.text),
          }));
      }
    } catch {
      // fallback silencioso usando opts.history / props já recebidos
    }

    // Garante que a última mensagem do usuário conste na transcrição se ainda não estiver lá
    const trimmedUserMsg = opts.userMessage?.trim();
    if (
      trimmedUserMsg &&
      !transcript.some((t) => t.role === "user" && t.content.trim() === trimmedUserMsg)
    ) {
      transcript.push({ role: "user", content: trimmedUserMsg });
    }

    const baseAppUrl = (opts.appUrl || env.appUrl || "").replace(/\/+$/, "");
    const crmLink = baseAppUrl && opts.contactId ? `${baseAppUrl}/app/contacts/${opts.contactId}` : null;

    const dossierDescription = buildAppointmentDossierDescription({
      title,
      contactName: resolvedName,
      contactPhone: resolvedPhone,
      contactEmail: resolvedEmail,
      leadSource: resolvedLeadSource,
      interest: resolvedInterest,
      channel: opts.channel ?? null,
      qualificationAnswers,
      qualificationScore,
      qualificationSummary,
      transcript,
      crmLink,
    });

    const serviceMod = opts.createAppointmentFn ? null : await import("./service");

    // Revalidação em tempo real contra a agenda interna/importada/OAuth antes de confirmar a reserva
    if (serviceMod) {
      const startDate = new Date(isoStart);
      if (!Number.isNaN(startDate.getTime())) {
        const endDate = new Date(startDate.getTime() + 30 * 60_000);
        const avail = await serviceMod.checkSlotAvailability(
          opts.workspaceId,
          startDate.toISOString(),
          endDate.toISOString(),
        );
        if (!avail.available) {
          const nextSlots = await serviceMod.getNextAvailableSlots(opts.workspaceId, 5, { maxSlots: 3 });
          const suggestions =
            nextSlots.length > 0
              ? `\n\nHorários disponíveis agora:\n${nextSlots.map((s) => `• ${s.label}`).join("\n")}`
              : "";
          const cleaned = text.replace(scheduleRe, "").replace(/\n{3,}/g, "\n\n").trim();
          const conflictNotice = `⚠️ Esse horário acabou de ficar indisponível na nossa agenda.${suggestions}\n\nQual dessas opções fica melhor para você?`;
          return {
            reply: cleaned ? `${cleaned}\n\n${conflictNotice}` : conflictNotice,
            scheduled: false,
            appointmentId: null,
            blockedDuplicate: false,
          };
        }
      }
    }

    const creator = opts.createAppointmentFn ?? serviceMod!.createAppointment;
    const appt = await creator({
      workspaceId: opts.workspaceId,
      contactId: opts.contactId,
      attendeeEmail: resolvedEmail,
      title,
      description: dossierDescription,
      startTime: isoStart,
      preferIcsInvite: true,
      source: "agent",
    });

    const organizer = await resolveOrganizerInfo(
      opts.workspaceId,
      appt.calendar_connection_id,
      opts.organizerFallbackName,
      opts.organizerFallbackEmail,
    );

    const isOAuthRealEvent = Boolean(
      appt.provider_event_id &&
        !/^(google|outlook)_\d+$/.test(appt.provider_event_id) &&
        appt.meeting_url &&
        !isTemplateCalendarUrl(appt.meeting_url),
    );

    let confirmationBlock = "";
    let emailDelivered = isOAuthRealEvent;
    let emailError: string | null = null;

    if (isOAuthRealEvent) {
      confirmationBlock = formatAppointmentConfirmationBlock({
        startTime: appt.start_time,
        organizerLabel: organizer.email && organizer.email !== "agenda@atendimento.local"
          ? `${organizer.name} (${organizer.email})`
          : organizer.name,
        attendeeEmail: resolvedEmail,
        roomUrl: appt.meeting_url,
        sentViaProvider: true,
        emailDelivered: true,
        channel: opts.channel,
      });
    } else {
      const icsUrl = buildSignedAppointmentIcsUrl({
        appointmentId: appt.id,
        workspaceId: opts.workspaceId,
        attendeeEmail: resolvedEmail ?? undefined,
        attendeeName: opts.contactName ?? undefined,
        organizerEmail: organizer.email,
        organizerName: organizer.name,
        appUrl: opts.appUrl,
      });

      // Atualiza meeting_url para o link .ics assinado (em vez de action=TEMPLATE)
      if (!appt.meeting_url || isTemplateCalendarUrl(appt.meeting_url)) {
        try {
          await admin()
            .from("appointments")
            .update({ meeting_url: icsUrl })
            .eq("id", appt.id)
            .eq("workspace_id", opts.workspaceId);
        } catch {
          // best-effort
        }
      }

      const roomUrl =
        appt.meeting_url && !isTemplateCalendarUrl(appt.meeting_url) && !appt.meeting_url.includes("/ics")
          ? appt.meeting_url
          : organizer.defaultMeetingUrl;

      // Envia convite oficial com arquivo .ics por e-mail para o lead e executivo
      if (resolvedEmail) {
        const sendInvite = opts.sendInviteEmailFn ?? sendAppointmentInviteEmail;
        const inviteIcs = buildAppointmentIcs({
          uid: appt.id,
          title: appt.title,
          description: dossierDescription,
          startTime: appt.start_time,
          endTime: appt.end_time,
          organizerName: organizer.name,
          organizerEmail: organizer.email,
          attendeeName: resolvedName,
          attendeeEmail: resolvedEmail,
          meetingUrl: roomUrl,
        });
        const inviteRes = await sendInvite({
          workspaceId: opts.workspaceId,
          title: appt.title,
          whenFormatted: formatSaoPauloDateTime(appt.start_time),
          organizerName: organizer.name,
          organizerEmail: organizer.email,
          attendeeName: resolvedName,
          attendeeEmail: resolvedEmail,
          roomUrl,
          icsContent: inviteIcs,
        }).catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          console.error("[calendar/invite] Exceção ao enviar convite por e-mail:", msg);
          return { sent: false, provider: "none" as const, recipients: [], error: msg };
        });
        emailDelivered = Boolean(inviteRes?.sent);
        emailError = inviteRes?.error ?? null;
        if (!emailDelivered) {
          console.error("[calendar/invite] Convite de reunião NÃO enviado por e-mail:", {
            appointmentId: appt.id,
            attendeeEmail: resolvedEmail,
            provider: inviteRes?.provider,
            error: emailError,
          });
        }
      } else {
        emailDelivered = false;
        emailError = "E-mail do convidado não informado.";
      }

      confirmationBlock = formatAppointmentConfirmationBlock({
        startTime: appt.start_time,
        organizerLabel: organizer.email && organizer.email !== "agenda@atendimento.local"
          ? `${organizer.name} (${organizer.email})`
          : organizer.name,
        attendeeEmail: resolvedEmail,
        roomUrl,
        icsUrl,
        sentViaProvider: false,
        emailDelivered,
        emailError,
        channel: opts.channel,
      });
    }

    if (!emailDelivered) {
      const beforeTag = text.slice(0, primary.index ?? 0).trim();
      if (/envi(?:amos|ei)\s+(?:o\s+)?convite|convite\s+(?:oficial\s+)?(?:foi\s+)?enviado/i.test(beforeTag)) {
        const afterTag = text.slice((primary.index ?? 0) + primary[0].length).trim();
        text = [`📅 Reunião agendada com sucesso!`, confirmationBlock, afterTag].filter(Boolean).join("\n\n");
      } else {
        text = text.replace(primary[0], confirmationBlock);
      }
    } else {
      text = text.replace(primary[0], confirmationBlock);
    }
    // Remove eventuais tags duplicadas na mesma resposta
    text = text.replace(scheduleRe, "").replace(cancelRe, "").replace(updateEmailRe, "");
    text = sanitizeHallucinatedCalendarUrls(text);

    return {
      reply: text,
      scheduled: true,
      emailDelivered,
      emailError,
      resolvedEmail,
      appointmentId: appt.id,
      blockedDuplicate: false,
    };
  } catch (err) {
    console.error("[calendar/invite] Falha ao processar [[SCHEDULE]]:", err);
    text = text.replace(scheduleRe, "").replace(/\n{3,}/g, "\n\n").trim();
    return { reply: text, scheduled: false, appointmentId: null, blockedDuplicate: false };
  }
}
