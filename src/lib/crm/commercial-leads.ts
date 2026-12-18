import { randomInt } from "node:crypto";

/**
 * Alfabeto alfanumérico maiúsculo sem O, I, L para códigos de lead legíveis (#LD-XXXX).
 */
export const LEAD_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const LEAD_CODE_REGEX = /#?(LD-[A-Z0-9]{4,8})/i;

/**
 * Gera código determinístico no formato `LD-XXXX` (4 caracteres alfanuméricos maiúsculos sem O/I/L).
 */
export function generateLeadCode(): string {
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += LEAD_CODE_ALPHABET[randomInt(0, LEAD_CODE_ALPHABET.length)];
  }
  return `LD-${suffix}`;
}

/**
 * Extrai determinísticamente código `#LD-XXXX` ou `LD-XXXX` de qualquer texto.
 */
export function extractLeadCodeFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = text.match(LEAD_CODE_REGEX);
  if (!match) return null;
  return match[1].toUpperCase();
}

export interface CommercialLeadContext {
  id: string;
  workspaceId: string | null;
  empreendimentoId: string | null;
  empreendimentoNome: string | null;
  leadCodigo: string;
  nome: string;
  email: string | null;
  telefone: string | null;
  empresa: string | null;
  interesse: string | null;
  origem: string;
  contactId: string | null;
  conversationId: string | null;
  dealId: string | null;
}

/**
 * Carrega lead de `leads_publicos` pelo `lead_codigo` (+ nome do empreendimento)
 * e registra `whatsapp_iniciado_em` (além de vincular `contact_id` e `conversation_id` se informados).
 */
export async function lookupLeadByCode(
  code: string,
  opts?: {
    workspaceId?: string | null;
    contactId?: string | null;
    conversationId?: string | null;
    markWhatsappStarted?: boolean;
  },
): Promise<CommercialLeadContext | null> {
  const cleanCode = code.trim().replace(/^#/, "").toUpperCase();
  if (!cleanCode) return null;

  const { admin } = await import("@/lib/supabase/admin");
  const db = admin();

  let q = db
    .from("leads_publicos")
    .select(
      "id, workspace_id, empreendimento_id, lead_codigo, nome, email, telefone, empresa, interesse, origem, contact_id, conversation_id, deal_id, whatsapp_iniciado_em",
    )
    .ilike("lead_codigo", cleanCode);

  if (opts?.workspaceId) {
    q = q.eq("workspace_id", opts.workspaceId);
  }

  const { data: lead, error } = await q.limit(1).maybeSingle();
  if (error || !lead) return null;

  let empreendimentoNome: string | null = null;
  if (lead.empreendimento_id) {
    const { data: emp } = await db
      .from("empreendimentos")
      .select("nome")
      .eq("id", lead.empreendimento_id)
      .maybeSingle();
    empreendimentoNome = (emp?.nome as string | null) ?? null;
  }

  const shouldUpdate =
    opts?.markWhatsappStarted !== false ||
    (opts?.contactId && !lead.contact_id) ||
    (opts?.conversationId && !lead.conversation_id);

  if (shouldUpdate) {
    const patch: Record<string, unknown> = {};
    if (opts?.markWhatsappStarted !== false && !lead.whatsapp_iniciado_em) {
      patch.whatsapp_iniciado_em = new Date().toISOString();
    }
    if (opts?.contactId && !lead.contact_id) {
      patch.contact_id = opts.contactId;
    }
    if (opts?.conversationId && !lead.conversation_id) {
      patch.conversation_id = opts.conversationId;
    }
    if (Object.keys(patch).length > 0) {
      await db.from("leads_publicos").update(patch).eq("id", lead.id);
    }
  }

  return {
    id: String(lead.id),
    workspaceId: (lead.workspace_id as string | null) ?? null,
    empreendimentoId: (lead.empreendimento_id as string | null) ?? null,
    empreendimentoNome,
    leadCodigo: String(lead.lead_codigo),
    nome: String(lead.nome),
    email: (lead.email as string | null) ?? null,
    telefone: (lead.telefone as string | null) ?? null,
    empresa: (lead.empresa as string | null) ?? null,
    interesse: (lead.interesse as string | null) ?? null,
    origem: String(lead.origem ?? "lp"),
    contactId: (lead.contact_id as string | null) ?? opts?.contactId ?? null,
    conversationId: (lead.conversation_id as string | null) ?? opts?.conversationId ?? null,
    dealId: (lead.deal_id as string | null) ?? null,
  };
}

/**
 * Monta bloco de contexto estruturado para injetar na conversa / prompt do agente
 * quando um lead `#LD-XXXX` chega pelo WhatsApp.
 */
export function buildCommercialLeadPromptContext(lead: CommercialLeadContext): string {
  const parts = [
    `[LEAD COMERCIAL IDENTIFICADO — #${lead.leadCodigo}]`,
    `Nome: ${lead.nome}`,
    lead.empreendimentoNome ? `Empreendimento de interesse: ${lead.empreendimentoNome}` : null,
    lead.empresa ? `Empresa: ${lead.empresa}` : null,
    lead.interesse ? `Interesse declarado: ${lead.interesse}` : null,
    lead.email ? `E-mail: ${lead.email}` : null,
    `Instrução: Cumprimente ${lead.nome.split(/\s+/)[0]} pelo nome, confirme o interesse${lead.empreendimentoNome ? ` no ${lead.empreendimentoNome}` : ""} e proponha horários disponíveis para agendar uma reunião comercial (agendar_reuniao_comercial / [[SCHEDULE:...]]).`,
  ].filter(Boolean);
  return parts.join("\n");
}

export interface AgendarReuniaoComercialInput {
  workspaceId: string;
  empreendimentoId?: string | null;
  leadCodigo?: string | null;
  leadPublicoId?: string | null;
  contactId?: string | null;
  dealId?: string | null;
  nomeLead: string;
  empresa?: string | null;
  interesse?: string | null;
  attendeeEmail?: string | null;
  dataHoraInicio?: string | null; // ISO 8601
  durationMinutes?: number;
  origem?: "whatsapp" | "webchat" | "lp" | "instagram";
}

export interface AgendarReuniaoComercialResult {
  id: string;
  appointmentId: string | null;
  status: "solicitada" | "confirmada";
  dataHoraInicio: string | null;
  dataHoraFim: string | null;
  meetingUrl?: string | null;
}

/**
 * Registra agendamento comercial em `agendamentos_comerciais` e, quando houver horário
 * (`dataHoraInicio`), cria o compromisso vinculado em `appointments` via `createAppointment`.
 */
export async function agendarReuniaoComercial(
  input: AgendarReuniaoComercialInput,
): Promise<AgendarReuniaoComercialResult> {
  const { admin } = await import("@/lib/supabase/admin");
  const db = admin();

  const duration = input.durationMinutes ?? 30;
  let appointmentId: string | null = null;
  let meetingUrl: string | null = null;
  let dataHoraInicio: string | null = input.dataHoraInicio ?? null;
  let dataHoraFim: string | null = null;
  let status: "solicitada" | "confirmada" = "solicitada";

  if (dataHoraInicio) {
    const startMs = Date.parse(dataHoraInicio);
    if (!Number.isNaN(startMs)) {
      dataHoraInicio = new Date(startMs).toISOString();
      dataHoraFim = new Date(startMs + duration * 60_000).toISOString();

      try {
        const { createAppointment } = await import("@/lib/calendar/service");
        const appt = await createAppointment({
          workspaceId: input.workspaceId,
          contactId: input.contactId ?? undefined,
          dealId: input.dealId ?? null,
          area: "commercial",
          source: "agent",
          attendeeEmail: input.attendeeEmail ?? null,
          title: `Reunião Comercial — ${input.nomeLead}${input.empresa ? ` (${input.empresa})` : ""}`,
          description: [
            input.leadCodigo ? `Código Lead: #${input.leadCodigo}` : null,
            input.interesse ? `Interesse: ${input.interesse}` : null,
          ]
            .filter(Boolean)
            .join("\n"),
          startTime: dataHoraInicio,
          durationMinutes: duration,
        });
        appointmentId = appt.id;
        meetingUrl = appt.meeting_url ?? null;
        status = "confirmada";
      } catch (err) {
        console.warn("[commercial-leads] falha ao vincular appointment, salvando como solicitada:", err);
      }
    }
  }

  const { data: row, error } = await db
    .from("agendamentos_comerciais")
    .insert({
      workspace_id: input.workspaceId,
      empreendimento_id: input.empreendimentoId ?? null,
      lead_codigo: input.leadCodigo ?? null,
      lead_publico_id: input.leadPublicoId ?? null,
      contact_id: input.contactId ?? null,
      appointment_id: appointmentId,
      nome_lead: input.nomeLead,
      empresa: input.empresa ?? null,
      interesse: input.interesse ?? null,
      data_hora_inicio: dataHoraInicio,
      data_hora_fim: dataHoraFim,
      status,
      origem: input.origem ?? "whatsapp",
    })
    .select("id")
    .single();

  if (error || !row) {
    throw new Error(`Falha ao salvar agendamento comercial: ${error?.message ?? "erro desconhecido"}`);
  }

  return {
    id: String(row.id),
    appointmentId,
    status,
    dataHoraInicio,
    dataHoraFim,
    meetingUrl,
  };
}
