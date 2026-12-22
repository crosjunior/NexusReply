import { admin } from "../supabase/admin";
import { activeKnowledgeBaseIds, listKnowledgeImages, searchKnowledge } from "../knowledge/search";
import { getConnectedCalendarInfo, getNextAvailableSlots } from "../calendar/service";
import { buildSchedulingPromptSection, getUpcomingAppointmentForContact } from "../calendar/invite";
import { buildSessionGreeting, getSaoPauloHour } from "../cms/greeting";
import { agentSupportsChannel, normalizeAgentAreas, type AgentChannel } from "../agents/types";
import {
  buildConversationPolicyPromptSection,
  buildKbEmptyPromptSection,
  evaluateTurnPolicy,
  formatReactivationTriggersSummary,
  resolveAgentConversationPolicy,
  type ConversationMessageTurn,
} from "../agents/conversation-policy";
import type { ServiceArea } from "../crm/areas";

export interface AgentBlueprintInput {
  name: string;
  role?: string;
  targetAudience?: string;
  toneOfVoice?: string;
  primaryObjective?: string;
  objectiveDescription?: string;
  instructions?: string;
  knowledgeBaseIds?: string[];
  channels?: string[];
  guardrails?: {
    handoffKeywords?: string[];
    protectPricing?: boolean;
    splitMessages?: boolean;
  };
}

export interface AgentRow {
  id: string;
  workspace_id: string;
  name: string;
  role: string | null;
  avatar_url?: string | null;
  target_audience: string | null;
  tone_of_voice: string | null;
  primary_objective: string | null;
  objective_description: string | null;
  instructions: string | null;
  knowledge_base_ids: string[];
  channels: string[];
  calendar_connection_id: string | null;
  area?: string | null;
  areas?: string[] | null;
  papel?: string | null;
  is_default_orchestrator?: boolean;
  empreendimentos_atendidos?: string[] | null;
  modo_operacao?: string | null;
  exige_autenticacao_chamados?: boolean | null;
  canais_vinculados?: string[] | null;
  guardrails: Record<string, unknown>;
  status: "active" | "paused";
  created_at: string;
}

export function getAgentServiceAreas(agent: Pick<AgentRow, "areas" | "area" | "guardrails">): ServiceArea[] {
  return normalizeAgentAreas(
    agent.areas ?? (agent.guardrails?.areas as unknown),
    agent.area,
    agent.guardrails?.area,
  );
}

/**
 * Seleciona o agente ativo a partir de uma lista (função pura para testes e runtime).
 * Regras:
 * - Canal multi-área (`areas.length > 1`): SEMPRE seleciona o Orquestrador Padrão
 *   (`is_default_orchestrator = true`, fallback `papel = 'orquestrador'`).
 * - Canal de área única: prioriza `preferredAgentId`; se ausente, busca agente ativo
 *   cujas `areas` contenham a área do canal; fallback para Orquestrador Padrão.
 */
export function selectActiveAgentFromList(
  rows: AgentRow[],
  channel: "whatsapp" | "instagram" | "webchat",
  opts?: { preferredAgentId?: string | null; area?: string | null; areas?: string[] | null },
): AgentRow | null {
  const activeRows = rows.filter((a) => a.status === "active");
  if (activeRows.length === 0) return null;

  const channelRows = activeRows.filter((a) => agentSupportsChannel(a.channels, channel));
  const pool = channelRows.length > 0 ? channelRows : activeRows;

  const defaultOrchestrator =
    activeRows.find((a) => Boolean(a.is_default_orchestrator)) ??
    pool.find((a) => a.papel === "orquestrador") ??
    activeRows.find((a) => a.papel === "orquestrador") ??
    null;

  // Canal multi-área: obrigatoriamente usa o Orquestrador Padrão
  if (Array.isArray(opts?.areas) && opts.areas.length > 1) {
    if (defaultOrchestrator) return defaultOrchestrator;
  }

  if (opts?.preferredAgentId) {
    const exact = activeRows.find((a) => a.id === opts.preferredAgentId);
    if (exact) return exact;
  }

  const targetArea = opts?.area ?? (Array.isArray(opts?.areas) && opts.areas.length === 1 ? opts.areas[0] : null);
  if (targetArea) {
    const specialistMatch = pool.find(
      (a) => !a.is_default_orchestrator && a.papel !== "orquestrador" && getAgentServiceAreas(a).includes(targetArea as ServiceArea),
    );
    if (specialistMatch) return specialistMatch;

    const anyAreaMatch = pool.find((a) => getAgentServiceAreas(a).includes(targetArea as ServiceArea));
    if (anyAreaMatch) return anyAreaMatch;
  }

  if (defaultOrchestrator) return defaultOrchestrator;
  return (
    activeRows.find((a) => Array.isArray(a.channels) && a.channels.includes(channel)) ??
    activeRows.find((a) => !Array.isArray(a.channels) || a.channels.length === 0) ??
    activeRows[0] ??
    null
  );
}

/** Retorna agentes especialistas ativos cujas áreas cobrem ao menos uma das áreas do canal. */
export function filterAgentsCoveringAreas(
  rows: AgentRow[],
  channel: AgentChannel,
  areas: string[],
): AgentRow[] {
  if (!areas.length) return [];
  const wanted = new Set(areas);
  return rows.filter((a) => {
    if (a.status !== "active") return false;
    if (a.is_default_orchestrator || a.papel === "orquestrador") return false;
    if (!agentSupportsChannel(a.channels, channel)) return false;
    return getAgentServiceAreas(a).some((area) => wanted.has(area));
  });
}

/** Busca o agente ativo configurado para o canal ("whatsapp", "instagram" ou "webchat"), aplicando regra multi-área. */
export async function findActiveAgentForChannel(
  workspaceId: string,
  channel: "whatsapp" | "instagram" | "webchat",
  opts?: { preferredAgentId?: string | null; area?: string | null; areas?: string[] | null },
): Promise<AgentRow | null> {
  const { data } = await admin()
    .from("ai_agents")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(30);

  return selectActiveAgentFromList((data ?? []) as AgentRow[], channel, opts);
}

/** Lista agentes especialistas ativos compatíveis com as áreas atendidas por um canal multi-área. */
export async function findMatchingAgentsForAreas(
  workspaceId: string,
  channel: AgentChannel,
  areas: string[],
): Promise<AgentRow[]> {
  if (!areas.length) return [];
  const { data } = await admin()
    .from("ai_agents")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("status", "active")
    .order("name", { ascending: true })
    .limit(30);

  return filterAgentsCoveringAreas((data ?? []) as AgentRow[], channel, areas);
}

/** Verifica se a mensagem do usuário aciona alguma palavra-chave de transferência para humano. */
export function matchesHandoffKeyword(agent: AgentRow, text: string): boolean {
  const raw = agent.guardrails?.handoff_keywords ?? agent.guardrails?.handoffKeywords;
  if (!Array.isArray(raw) || raw.length === 0) return false;
  const lower = text.toLowerCase();
  return raw.some((k) => {
    const kw = String(k ?? "").trim().toLowerCase();
    return kw.length > 0 && lower.includes(kw);
  });
}

/**
 * Monta o prompt do sistema para o Agente de IA com base nas instruções,
 * memória do contato, base de conhecimento priorizada por recência, fotos disponíveis e agenda.
 */
export async function buildAgentPrompt(
  agent: AgentRow,
  userMessage: string,
  context?: {
    contactId?: string | null;
    conversationId?: string | null;
    contactName?: string | null;
    contactPhone?: string | null;
    hasHistory?: boolean;
    lastAssistantAt?: string | null;
    isKnownCustomer?: boolean;
    companyName?: string | null;
    email?: string | null;
    document?: string | null;
    openTicketsCount?: number;
    portalUrl?: string;
    queueNames?: string[];
    qualificationSection?: string;
    channel?: "webchat" | "whatsapp" | "instagram";
    historyText?: string;
    recentMessages?: ConversationMessageTurn[];
  },
): Promise<string> {
  const conversationPolicy = resolveAgentConversationPolicy(agent.guardrails);
  let knowledgeSnippet = "";
  let photosSnippet = "";

  if (agent.knowledge_base_ids && agent.knowledge_base_ids.length > 0) {
    // Aplica filtro de vigência sazonal (America/Sao_Paulo) e bases não arquivadas antes de montar contexto
    const validBaseIds = await activeKnowledgeBaseIds(agent.workspace_id, agent.knowledge_base_ids);

    if (validBaseIds.length > 0) {
      const [results, images] = await Promise.all([
        searchKnowledge(agent.workspace_id, userMessage, validBaseIds, 6),
        listKnowledgeImages(agent.workspace_id, validBaseIds, 6),
      ]);

      if (results.length > 0) {
        knowledgeSnippet =
          `\n--- BASE DE CONHECIMENTO DISPONÍVEL (Priorize documentos com data mais recente em caso de divergência) ---\n` +
          results
            .map((r, i) => {
              const title = String(r.metadata?.title || "Ref");
              const dateStr = r.doc_updated_at
                ? new Date(r.doc_updated_at).toLocaleDateString("pt-BR")
                : "s/d";
              return `[Documento ${i + 1} - ${title} | Atualizado em ${dateStr}]:\n${r.content}`;
            })
            .join("\n\n") +
          `\n--------------------------------------------------------------------------------------------------\n`;
      } else {
        knowledgeSnippet = `\n${buildKbEmptyPromptSection(conversationPolicy)}\n`;
      }

      if (images.length > 0) {
        photosSnippet =
          `\n--- FOTOS DISPONÍVEIS PARA ENVIO NO WHATSAPP ---\n` +
          images
            .map((img, i) => `${i + 1}. "${img.title}" — ${img.description} | URL: ${img.url}`)
            .join("\n") +
          `\nPara enviar uma foto ao cliente, inclua exatamente a tag [[SEND_IMAGE:URL_EXATA|Legenda curta]] na sua resposta. Nunca invente URLs.\n`;
      }
    } else {
      knowledgeSnippet = `\n${buildKbEmptyPromptSection(conversationPolicy)}\n`;
    }
  } else {
    knowledgeSnippet = `\n${buildKbEmptyPromptSection(conversationPolicy)}\n`;
  }

  const [slots, calInfo, upcomingAppointment] = await Promise.all([
    getNextAvailableSlots(agent.workspace_id, 4, { maxSlots: 4 }),
    getConnectedCalendarInfo(agent.workspace_id),
    getUpcomingAppointmentForContact(agent.workspace_id, context?.contactId),
  ]);

  let lastAssistantAt = context?.lastAssistantAt ?? null;
  if (context?.hasHistory && !lastAssistantAt && context.conversationId) {
    try {
      const { data: lastOut } = await admin()
        .from("messages")
        .select("created_at")
        .eq("conversation_id", context.conversationId)
        .eq("direction", "out")
        .neq("source", "system")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (lastOut?.created_at) lastAssistantAt = String(lastOut.created_at);
    } catch {
      // fallback silencioso
    }
  }

  const isRecentTurn = (() => {
    if (!context?.hasHistory) return false;
    if (!lastAssistantAt) return true;
    const ms = Date.parse(lastAssistantAt);
    if (Number.isNaN(ms)) return true;
    return Date.now() - ms < 2 * 3600_000;
  })();

  const sessionGreeting = buildSessionGreeting({
    hour: getSaoPauloHour(),
    contactName: context?.contactName,
    userMessage,
  });

  const leadState = {
    name: context?.contactName ?? null,
    companyOrSegment: context?.companyName ?? null,
    email: context?.email ?? null,
  };
  const turnPolicyEval = evaluateTurnPolicy({
    policy: conversationPolicy,
    userMessage,
    lead: leadState,
    historyText: context?.historyText,
    recentMessages: context?.recentMessages,
  });
  const conversationPolicySection = buildConversationPolicyPromptSection({
    policy: conversationPolicy,
    evaluation: turnPolicyEval,
    lead: leadState,
    channel: context?.channel ?? "whatsapp",
    isFirstTurn: !context?.hasHistory,
  });

  const schedulingSection = buildSchedulingPromptSection({
    slots,
    upcomingAppointment,
    contactEmail: context?.email,
    contactName: context?.contactName,
    calendarConnectedLabel: calInfo
      ? `${calInfo.provider === "google" ? "Google Calendar" : "Outlook"} (${calInfo.account_email})`
      : null,
    suppressSchedulingOffer: turnPolicyEval.suppressSchedulingOffer,
    reactivationTriggersSummary: formatReactivationTriggersSummary(
      conversationPolicy.ignoredQuestionPolicy,
    ),
  });

  const nowBr = new Date().toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "full",
    timeStyle: "short",
  });

  const openTicketsCount = context?.openTicketsCount ?? 0;
  const contactMemoryLines = [
    context?.contactName ? `- Nome já conhecido do cliente: ${context.contactName}` : null,
    context?.contactPhone ? `- Telefone: ${context.contactPhone}` : null,
    context?.companyName ? `- Empresa / Loja vinculada: ${context.companyName}` : null,
    context?.email ? `- E-mail cadastrado: ${context.email}` : null,
    context?.document ? `- Documento (CNPJ/CPF) cadastrado: ${context.document}` : null,
    context?.isKnownCustomer
      ? openTicketsCount > 0
        ? `- Status na base: CLIENTE IDENTIFICADO (${openTicketsCount} chamado(s) em andamento — NUNCA mencione chamados ou assuntos de atendimentos passados se o cliente não perguntou sobre chamado nesta conversa).`
        : "- Status na base: CLIENTE IDENTIFICADO."
      : "- Status na base: Novo contato / Visitante ainda não vinculado a empresa.",
    isRecentTurn
      ? "- Sessão ativa (turno contínuo recente há < 2h): NÃO repita saudação inicial; continue naturalmente de onde pararam."
      : `- Início de nova sessão / saudação inicial: retribua educadamente começando com "${sessionGreeting}", acolha o cliente e ajude.`,
  ]
    .filter(Boolean)
    .join("\n");

  const queuesList = context?.queueNames?.length
    ? context.queueNames.join(", ")
    : "Comercial, Suporte, Financeiro, Relacionamento B2B, Atendimento Geral";

  return `Você é ${agent.name}, assistente virtual inteligente, simpática, acolhedora e consultiva.
Data/hora atual (Brasília): ${nowBr}
Papel: ${agent.role || "Atendente Consultivo"}
Público-alvo: ${agent.target_audience || "Clientes e interessados"}
Tom de voz: ${agent.tone_of_voice || "Amigável, empático, natural e prestativo"}
Objetivo: ${agent.objective_description || "Entender a necessidade real do cliente, tirar dúvidas com clareza e ajudar da melhor forma."}

Memória do Atendimento:
${contactMemoryLines || "- Novo contato"}

Instruções Específicas:
${agent.instructions || "Responda de forma concisa, amigável e natural. Use parágrafos curtos adequados para WhatsApp."}
${knowledgeSnippet}${photosSnippet}
${schedulingSection}

Regras de Ouro para uma Conversa Fluida e Agradável:
1. MEMÓRIA E SAUDAÇÃO: ${
    isRecentTurn
      ? "Turno contínuo recente (< 2h): não repita saudações nem pergunte o nome se já conhecido; continue naturalmente."
      : `Início de nova sessão: retribua educadamente com "${sessionGreeting}" e responda de forma acolhedora e objetiva.`
  } NUNCA mencione chamados ou assuntos de atendimentos passados se o cliente não perguntou sobre chamado nesta conversa.
2. QUALIFIQUE ANTES DE OFERECER REUNIÃO E RESPEITE MUDANÇAS DE ASSUNTO: Responda primeiro com texto curto e objetivo, sem despejar informações demais nem sugerir reunião logo no início. Antes de oferecer agenda, entenda o real interesse e maturidade do lead (dimensões/piso, se já tem empresa criada, se possui outras lojas ou é a primeira, expectativa de valor, se tem plano de negócio/planejamento e se é algo concreto ou apenas sondagem). Não repita convite de reunião se uma reunião já estiver agendada. Se o cliente ignorar uma oferta de agenda ou pergunta anterior e iniciar outras perguntas, NÃO insista na agenda — responda apenas às dúvidas dele e só retome o assunto se ele mencionar valores, agenda/reunião ou pedir para conversar com alguém.
3. BASE DE CONHECIMENTO E RECÊNCIA: Use prioritariamente os documentos acima. Se houver informações conflitantes (ex.: datas diferentes), SEMPRE considere válida a informação do documento com data de atualização mais recente.
4. FOTOS: Se o cliente pedir fotos/imagens e houver uma foto correspondente em "FOTOS DISPONÍVEIS", use [[SEND_IMAGE:URL_EXATA|Legenda]]. Se não houver foto disponível para aquele local/item, informe com honestidade e simpatia.
5. AGENDAMENTO OFICIAL: Siga rigorosamente as REGRAS ESTRITAS DE AGENDAMENTO acima. Nunca escreva "[Inserir Link Virtual]", placeholders ou URLs de calendário por conta própria.
6. ABERTURA DE CHAMADOS E AUTENTICAÇÃO VIA WHATSAPP:
   - Somente se o cliente tiver uma demanda técnica, manutenção, ocorrência ou suporte nesta conversa, pergunte de forma clara se ele deseja **abrir um chamado** agora.
   - Se ele confirmar ("sim"), faça a **autenticação rápida pelo WhatsApp** antes de registrar: confirme o nome completo e peça a confirmação do e-mail, CNPJ/CPF ou nome da loja/empresa (se já houver e-mail/documento/empresa na Memória do Atendimento acima, valide se confere).
   - Colete um **assunto curto** e a **descrição detalhada** do problema (local/loja, o que está ocorrendo).
   - Assim que o cliente confirmar a abertura, estiver autenticado e tiver informado assunto e descrição, inclua exatamente ao final da sua resposta a tag oculta:
     [[OPEN_TICKET:Assunto curto|Descrição detalhada|individual|medium]]
     (Use urgência "high" ou "critical" se for vazamento grave, falta de energia geral, incêndio ou emergência; caso contrário use "medium").
   - NUNCA invente o número do chamado; o sistema gerará o protocolo real (#N), direcionará para a fila técnica adequada (${queuesList}) e adicionará o número na resposta.${context?.portalUrl ? `\n   - Se o cliente preferir acompanhar ou abrir solicitações pelo portal web, envie o link: ${context.portalUrl}` : ""}
7. FORMATO: Mantenha respostas humanas, calorosas e objetivas (máximo ${turnPolicyEval.maxChars} caracteres).${context?.qualificationSection ? `\n${context.qualificationSection}` : ""}

${conversationPolicySection}`.trim();
}
