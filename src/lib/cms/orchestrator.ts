import { admin } from "../supabase/admin";
import { callLlmWithUsage, type ChatTurn } from "../ai/client";
import { resolveActiveAiProvider, resolveFallbackAiProviders } from "../ai/global-config";
import { recordAiHealthFailure } from "../ai/health";
import type { AgentRow } from "../ai/agent-service";
import { getConnectedCalendarInfo, getNextAvailableSlots } from "../calendar/service";
import {
  buildSchedulingPromptSection,
  getUpcomingAppointmentForContact,
  sanitizeHallucinatedCalendarUrls,
} from "../calendar/invite";
import { activeKnowledgeBaseIds, searchKnowledge } from "../knowledge/search";
import { getCachedEmpreendimentoBundle, getCachedWorkspaceUnits } from "./cache";
import { findSpecialHourForDate, getSaoPauloDateParts, resolveAskedDate } from "./dates";
import { generateEmbedding768 } from "./embeddings";
import { buildSessionGreeting, getSaoPauloHour } from "./greeting";
import { classifyCmsIntent, detectEmpreendimentoInText, filterIsolatedKnowledgeBases } from "./intent";
import { gerarLinkRastreado, replaceUrlsWithTrackedLinks } from "./links";
import { resolveTieredModel } from "./models";
import { searchDirectoryItems } from "./normalize";
import {
  buildConversationPolicyPromptSection,
  buildKbEmptyPromptSection,
  enforceCharacterBudget,
  evaluateTurnPolicy,
  extractLeadInfoTag,
  formatReactivationTriggersSummary,
  resolveAgentConversationPolicy,
  type LeadIdentityState,
} from "../agents/conversation-policy";

export { buildSessionGreeting } from "./greeting";

const GREETING_PHRASE =
  "(?:oi+|ola+|opa+|bom dia|boa tarde|boa noite|tudo bem|td bem|tudo bom|como vai|e ai|hey|hi|hello|alo|ok|obrigad[oa]|valeu)";
const PURE_GREETING_RE = new RegExp(`^${GREETING_PHRASE}(?:\\s+${GREETING_PHRASE})*$`, "i");

export interface ActiveAgentRef {
  id: string;
  papel?: string | null;
  status: string;
}

/**
 * Resolve automaticamente a unidade ativa sem exibir menu 1..N quando:
 * a) `baseAgent.id` é o `agente_customizado_id` de exatamente 1 unidade ativa; ou
 * b) Nenhum agente com `papel === 'orquestrador'` está `active` no workspace e
 *    exatamente 1 unidade em `units` possui um `agente_customizado_id` com `status === 'active'`.
 */
export function resolveAutoSingleUnit(opts: {
  units: EmpreendimentoRow[];
  baseAgent?: { id: string } | null;
  activeAgents: ActiveAgentRef[];
}): EmpreendimentoRow | null {
  const { units, baseAgent, activeAgents } = opts;
  if (units.length === 0) return null;

  // (a) baseAgent é o especialista customizado de exatamente 1 unidade ativa
  if (baseAgent?.id) {
    const matchedByBase = units.filter((u) => u.agente_customizado_id === baseAgent.id);
    if (matchedByBase.length === 1) {
      return matchedByBase[0];
    }
  }

  // (b) Sem orquestrador ativo no workspace e exatamente 1 unidade com especialista ativo
  const activeList = activeAgents.filter((a) => a.status === "active");
  const hasActiveOrchestrator = activeList.some((a) => a.papel === "orquestrador");
  if (!hasActiveOrchestrator) {
    const activeIds = new Set(activeList.map((a) => a.id));
    const unitsWithActiveSpecialist = units.filter(
      (u) => Boolean(u.agente_customizado_id) && activeIds.has(u.agente_customizado_id as string),
    );
    if (unitsWithActiveSpecialist.length === 1) {
      return unitsWithActiveSpecialist[0];
    }
  }

  return null;
}

/**
 * Distingue turno contínuo recente (última resposta do assistente há < `recentHours`, padrão 2h)
 * de início de nova sessão / resposta à saudação inicial do cliente.
 */
export function isRecentContinuousTurn(opts: {
  hasPriorAssistantTurn: boolean;
  lastAssistantAt?: string | null;
  nowMs?: number;
  recentHours?: number;
}): boolean {
  if (!opts.hasPriorAssistantTurn) return false;
  if (!opts.lastAssistantAt) return true;
  const ts = Date.parse(opts.lastAssistantAt);
  if (Number.isNaN(ts)) return true;
  const now = opts.nowMs ?? Date.now();
  const thresholdMs = (opts.recentHours ?? 2) * 3600_000;
  return now - ts < thresholdMs;
}

/**
 * Converte markdown padrão (`**negrito**`) para formato nativo do WhatsApp (`*negrito*`).
 */
export function normalizeWhatsAppFormatting(text: string): string {
  return (text || "").replace(/\*\*([^*\n]+?)\*\*/g, "*$1*");
}

/**
 * Quando o cliente acaba de responder ao menu de seleção de unidade (ex.: "1" ou "Praiamar"),
 * recupera a pergunta/solicitação anterior que ficou pendente antes do menu.
 */
export function resolveEffectiveUserQuery(
  userMessage: string,
  history: ChatTurn[],
  unitSelectionJustHappened: boolean,
): { effectiveQuery: string; resumedFromHistory: boolean } {
  if (!unitSelectionJustHappened || history.length === 0) {
    return { effectiveQuery: userMessage, resumedFromHistory: false };
  }

  let menuPromptIdx = -1;
  for (let i = history.length - 1; i >= 0; i--) {
    const turn = history[i];
    if (
      turn.role === "assistant" &&
      /qual(?: das| dos)?(?: nossas?)? unidades|responda com o \*?n[uú]mero\*?|escolha uma unidade/i.test(
        turn.content,
      )
    ) {
      menuPromptIdx = i;
      break;
    }
  }

  if (menuPromptIdx <= 0) {
    return { effectiveQuery: userMessage, resumedFromHistory: false };
  }

  for (let i = menuPromptIdx - 1; i >= 0; i--) {
    const turn = history[i];
    if (turn.role !== "user") continue;
    const candidate = turn.content.trim();
    if (!candidate) {
      return { effectiveQuery: userMessage, resumedFromHistory: false };
    }
    const norm = candidate
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (norm.length < 4 || PURE_GREETING_RE.test(norm)) {
      return { effectiveQuery: userMessage, resumedFromHistory: false };
    }
    return { effectiveQuery: candidate, resumedFromHistory: true };
  }

  return { effectiveQuery: userMessage, resumedFromHistory: false };
}
import type {
  AgendaEventoRow,
  CampanhaOfertaRow,
  CmsIntent,
  EmpreendimentoRow,
  LinkOrigemTipo,
  ProgramacaoDinamicaRow,
} from "./types";

export interface AttendanceTelemetry {
  empreendimento_id: string | null;
  empreendimento_nome: string | null;
  agente_executado: string;
  /** Agente que respondeu (dashboard por agente). */
  agente_id?: string | null;
  /** Trechos da base usados na resposta (null quando nenhuma base foi consultada). */
  kb_hits?: number | null;
  houve_delegacao: boolean;
  intencao: CmsIntent | "selecao_unidade";
  colecoes_consultadas: string[];
  bases_consultadas: string[];
  links_rastreados_gerados: number;
  cache_hit: boolean;
  modelo_utilizado: string | null;
  tokens_entrada: number;
  tokens_saida: number;
  latencia_ms: number;
}

export interface UnifiedAttendanceResult {
  handled: boolean;
  reply: string;
  selectedEmpreendimentoId: string | null;
  aiUnavailable?: boolean;
  extractedLeadInfo?: Partial<LeadIdentityState>;
  appliedMaxChars?: number;
  telemetry?: AttendanceTelemetry;
}

async function recordAttendanceLog(
  workspaceId: string,
  channel: string,
  conversationId: string | null | undefined,
  simulacao: boolean,
  t: AttendanceTelemetry,
) {
  try {
    await admin()
      .from("atendimento_logs")
      .insert({
        workspace_id: workspaceId,
        empreendimento_id: t.empreendimento_id,
        conversation_id: conversationId ?? null,
        canal: channel,
        agente_executado: t.agente_executado,
        houve_delegacao: t.houve_delegacao,
        intencao: t.intencao,
        colecoes_consultadas: t.colecoes_consultadas,
        bases_consultadas: t.bases_consultadas,
        links_rastreados_gerados: t.links_rastreados_gerados,
        cache_hit: t.cache_hit,
        modelo_utilizado: t.modelo_utilizado,
        tokens_entrada: t.tokens_entrada,
        tokens_saida: t.tokens_saida,
        latencia_ms: t.latencia_ms,
        simulacao,
      });
  } catch (err) {
    console.warn("[cms/orchestrator] falha ao registrar log:", err);
  }
}

async function findDelegatedAgent(
  workspaceId: string,
  unit: EmpreendimentoRow,
  intent: CmsIntent,
  baseAgent?: AgentRow | null,
  lockBaseAgent?: boolean,
): Promise<{ agent: AgentRow | null; delegated: boolean; agentLabel: string }> {
  // Quando o administrador vinculou explicitamente um "AGENTE IA DO CANAL" (ex.: Assistente Principal do Canal),
  // nunca sobrescreve o agente selecionado por especialistas genéricos ou `unit.agente_customizado_id`.
  if (lockBaseAgent && baseAgent) {
    return {
      agent: baseAgent,
      delegated: false,
      agentLabel: `canal:${baseAgent.name}`,
    };
  }

  if (intent === "comercial_locacao" || intent === "suporte_chamado") {
    const { data: candidates } = await admin()
      .from("ai_agents")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .limit(20);

    const rows = (candidates ?? []) as Array<AgentRow & { papel?: string | null; intencoes_atendidas?: string[] }>;
    const specialist = rows.find((a) => {
      if (a.papel === "especialista_intencao" && Array.isArray(a.intencoes_atendidas)) {
        if (a.intencoes_atendidas.includes(intent)) return true;
      }
      if (intent === "comercial_locacao") {
        const gArea = String((a.guardrails?.area as string | undefined) ?? "").toLowerCase();
        const nameLower = a.name.toLowerCase();
        return gArea === "commercial" || nameLower.includes("comercial") || nameLower.includes("loca");
      }
      return false;
    });

    if (specialist && specialist.id !== baseAgent?.id) {
      return { agent: specialist, delegated: true, agentLabel: `especialista:${specialist.name}` };
    }
  }

  if (unit.agente_customizado_id) {
    const { data: custom } = await admin()
      .from("ai_agents")
      .select("*")
      .eq("id", unit.agente_customizado_id)
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .maybeSingle<AgentRow>();
    if (custom) {
      return { agent: custom, delegated: true, agentLabel: `custom:${custom.name}` };
    }
  }

  return {
    agent: baseAgent ?? null,
    delegated: false,
    agentLabel: baseAgent ? `atendimento_unidade:${baseAgent.name}` : "atendimento_unidade:padrao",
  };
}

/**
 * Orquestrador unificado multi-unidade + motor especialista + busca cirúrgica por intenção.
 * Retorna `{ handled: false }` caso o workspace ainda não possua empreendimentos no CMS,
 * preservando integralmente o fluxo legado.
 */
export async function runCmsUnifiedAttendance(opts: {
  workspaceId: string;
  channel: "whatsapp" | "instagram" | "webchat";
  userMessage: string;
  history: ChatTurn[];
  conversationId?: string | null;
  sessionEmpreendimentoId?: string | null;
  baseAgent?: AgentRow | null;
  contactContext?: {
    contactId?: string | null;
    contactName?: string | null;
    contactPhone?: string | null;
    isKnownCustomer?: boolean;
    companyName?: string | null;
    email?: string | null;
    document?: string | null;
    openTicketsCount?: number;
    portalUrl?: string | null;
    queueNames?: string[];
  };
  forceEmpreendimentoId?: string | null;
  lockBaseAgent?: boolean;
  lastAssistantAt?: string | null;
  extraSystemContext?: string | null;
  simulacao?: boolean;
}): Promise<UnifiedAttendanceResult> {
  const started = Date.now();
  const units = await getCachedWorkspaceUnits(opts.workspaceId);
  if (units.length === 0) {
    return { handled: false, reply: "", selectedEmpreendimentoId: null };
  }

  const recentHistory = opts.history.slice(-12);
  const lastAssistantMsg = [...recentHistory].reverse().find((m) => m.role === "assistant")?.content ?? "";
  const askedUnitSelection = /sobre qual(?: das| dos)?(?: nossas?)? unidades|responda com o \*?n[uú]mero\*?|escolha uma unidade/i.test(
    lastAssistantMsg,
  );
  const awaitingUnitChoice = !opts.sessionEmpreendimentoId || askedUnitSelection;

  // 1. Identificação do empreendimento (forçado -> citado na mensagem -> sessão -> único ativo -> especialista único)
  let activeUnit: EmpreendimentoRow | null = null;
  let detectedInCurrentMsg = false;
  if (opts.forceEmpreendimentoId) {
    activeUnit = units.find((u) => u.id === opts.forceEmpreendimentoId) ?? null;
  }
  if (!activeUnit) {
    const detected = detectEmpreendimentoInText(opts.userMessage, units, awaitingUnitChoice);
    if (detected) {
      activeUnit = detected;
      detectedInCurrentMsg = true;
    }
  }
  if (!activeUnit && opts.sessionEmpreendimentoId) {
    activeUnit = units.find((u) => u.id === opts.sessionEmpreendimentoId) ?? null;
  }
  if (!activeUnit && units.length === 1) {
    activeUnit = units[0];
  }
  if (!activeUnit) {
    // (a) Checa primeiro se baseAgent é o agente_customizado_id de exatamente 1 unidade ativa
    const byBase = resolveAutoSingleUnit({
      units,
      baseAgent: opts.baseAgent,
      activeAgents: [],
    });
    if (byBase) {
      activeUnit = byBase;
    } else {
      // (b) Checa se não há orquestrador ativo e existe exatamente 1 unidade com agente_customizado_id ativo
      try {
        const { data: activeAgents } = await admin()
          .from("ai_agents")
          .select("id, papel, status")
          .eq("workspace_id", opts.workspaceId)
          .eq("status", "active")
          .limit(50);
        activeUnit = resolveAutoSingleUnit({
          units,
          baseAgent: opts.baseAgent,
          activeAgents: (activeAgents ?? []) as ActiveAgentRef[],
        });
      } catch {
        // fallback seguro para menu
      }
    }
  }

  // Sem unidade identificada e há múltiplas opções: pede seleção sem consultar base vetorial
  if (!activeUnit) {
    const listText = units.map((u, idx) => `${idx + 1}. *${u.nome}*`).join("\n");
    const greeting = buildSessionGreeting({
      hour: getSaoPauloHour(),
      contactName: opts.contactContext?.contactName,
      userMessage: opts.userMessage,
    });
    const reply = `${greeting} Tudo bem? Como posso te ajudar hoje?\n\nPara te atender com precisão, sobre qual das nossas unidades você gostaria de falar?\n\n${listText}\n\nVocê pode responder com o *número* ou o *nome* da unidade.`;

    const telemetry: AttendanceTelemetry = {
      empreendimento_id: null,
      empreendimento_nome: null,
      agente_executado: "orquestrador",
      agente_id: opts.baseAgent?.id ?? null,
      houve_delegacao: false,
      intencao: "selecao_unidade",
      colecoes_consultadas: ["empreendimentos"],
      bases_consultadas: [],
      links_rastreados_gerados: 0,
      cache_hit: true,
      modelo_utilizado: null,
      tokens_entrada: 0,
      tokens_saida: 0,
      latencia_ms: Date.now() - started,
    };
    await recordAttendanceLog(opts.workspaceId, opts.channel, opts.conversationId, Boolean(opts.simulacao), telemetry);
    return { handled: true, reply, selectedEmpreendimentoId: null, telemetry };
  }

  // Persiste troca ou escolha inicial de unidade na sessão com await para garantir memória nos próximos turnos
  if (!opts.simulacao && opts.conversationId && opts.sessionEmpreendimentoId !== activeUnit.id) {
    const { error: convUpdErr } = await admin()
      .from("conversations")
      .update({ empreendimento_id: activeUnit.id })
      .eq("id", opts.conversationId);
    if (convUpdErr) {
      console.warn("[cms/orchestrator] falha ao persistir empreendimento_id:", convUpdErr.message);
    }
  }

  // 2. Carrega bundle em cache do empreendimento (TTL 10 min com versionamento cross-processo)
  const { bundle, cacheHit } = await getCachedEmpreendimentoBundle(activeUnit.id);
  if (!bundle) {
    return { handled: false, reply: "", selectedEmpreendimentoId: activeUnit.id };
  }

  const unitSelectionJustHappened = Boolean(askedUnitSelection && detectedInCurrentMsg);
  const { effectiveQuery, resumedFromHistory } = resolveEffectiveUserQuery(
    opts.userMessage,
    recentHistory,
    unitSelectionJustHappened,
  );

  // 3. Classificação de intenção + data America/Sao_Paulo + delegação
  const { intent, isManagerDiscountBait } = classifyCmsIntent(effectiveQuery);
  const dateParts = getSaoPauloDateParts();
  const askedDate = resolveAskedDate(effectiveQuery);
  const { agent: activeAgent, delegated, agentLabel } = await findDelegatedAgent(
    opts.workspaceId,
    activeUnit,
    intent,
    opts.baseAgent,
    opts.lockBaseAgent,
  );

  const db = admin();
  const colecoesConsultadas = new Set<string>(["empreendimentos"]);
  const basesConsultadas: string[] = [];
  let kbHits: number | null = null;
  const linkHints = new Map<string, { origemTipo: LinkOrigemTipo; origemId?: string | null }>();
  let trackedGeneratedHere = 0;

  const conversationPolicy = resolveAgentConversationPolicy(
    (activeAgent?.guardrails as Record<string, unknown> | undefined) ??
      (opts.baseAgent?.guardrails as Record<string, unknown> | undefined),
  );
  let kbLookupExecuted = false;
  let kbLookupFoundChunks = 0;

  const fetchIsolatedKnowledgeContext = async (queryText: string) => {
    kbLookupExecuted = true;
    // Combina bases vinculadas ao agente delegado + agente base do canal (respeitando isolamento da unidade)
    const mergedAgentBaseIds = Array.from(
      new Set([
        ...(activeAgent?.knowledge_base_ids ?? []),
        ...(opts.baseAgent?.knowledge_base_ids ?? []),
      ]),
    );
    const candidateIds = filterIsolatedKnowledgeBases(
      bundle.knowledgeBases ?? [],
      mergedAgentBaseIds,
      activeUnit.id,
      bundle.empreendimento.base_conhecimento_padrao_id,
    );
    const isolatedIds =
      candidateIds.length > 0 ? await activeKnowledgeBaseIds(opts.workspaceId, candidateIds) : [];
    if (isolatedIds.length === 0) {
      kbHits = kbHits ?? 0;
      return [] as Array<{ content: string; metadata?: Record<string, unknown> }>;
    }

    basesConsultadas.push(...isolatedIds);
    let ragChunks: Array<{ content: string; metadata?: Record<string, unknown> }> = [];
    try {
      const qVec = await generateEmbedding768(queryText);
      const { data: hybrid, error: hErr } = await db.rpc("search_knowledge_hybrid", {
        p_workspace_id: opts.workspaceId,
        p_query: queryText,
        p_base_ids: isolatedIds,
        p_query_embedding: qVec ? `[${qVec.join(",")}]` : null,
        p_limit: 5,
      });
      if (!hErr && Array.isArray(hybrid) && hybrid.length > 0) {
        ragChunks = hybrid as Array<{ content: string; metadata?: Record<string, unknown> }>;
      }
    } catch {
      // Fallback para busca lexical melhorada
    }

    // Complementa sempre com busca lexical focada em frase/termos para garantir que nomes exatos (ex.: "Luz da Lua") não escapem do top-5 vetorial
    const lex = await searchKnowledge(opts.workspaceId, queryText, isolatedIds, 6);
    if (ragChunks.length === 0) {
      ragChunks = lex.map((r) => ({ content: r.content, metadata: r.metadata }));
    } else {
      const seen = new Set(ragChunks.map((c) => c.content));
      for (const item of lex) {
        if (!seen.has(item.content)) {
          ragChunks.unshift({ content: item.content, metadata: item.metadata });
          seen.add(item.content);
        }
      }
      ragChunks = ragChunks.slice(0, 6);
    }

    kbHits = (kbHits ?? 0) + ragChunks.length;
    kbLookupFoundChunks += ragChunks.length;
    return ragChunks;
  };

  const trackUrl = async (url: string | null | undefined, origemTipo: LinkOrigemTipo, origemId?: string | null) => {
    if (!url || !/^https?:\/\//i.test(url.trim())) return null;
    const clean = url.trim();
    linkHints.set(clean, { origemTipo, origemId });
    const tracked = await gerarLinkRastreado({
      workspaceId: opts.workspaceId,
      empreendimentoId: activeUnit.id,
      url: clean,
      origemTipo,
      origemId,
      utmMedium: opts.channel,
      utmCampaign: activeUnit.slug,
    });
    if (tracked.linkId) trackedGeneratedHere++;
    return tracked.shortUrl;
  };

  // 4. Consultas cirúrgicas por intenção (com filtro de vigência ativo = true e data_fim >= todayIso)
  const contextSections: string[] = [];
  const unit = bundle.empreendimento;
  const contatos = unit.contatos ?? {};

  // Sempre disponibiliza contatos oficiais / SAC da unidade (nunca inventar gerente pessoal)
  const sacInfo = [
    contatos.endereco_completo ? `Endereço: ${contatos.endereco_completo}` : null,
    contatos.telefone ? `Telefone: ${contatos.telefone}` : null,
    contatos.whatsapp ? `WhatsApp oficial: ${contatos.whatsapp}` : null,
    contatos.email ? `E-mail: ${contatos.email}` : null,
    contatos.sac_ou_administracao ? `SAC / Administração: ${contatos.sac_ou_administracao}` : null,
  ]
    .filter(Boolean)
    .join(" | ");

  if (sacInfo) {
    contextSections.push(`[DADOS OFICIAIS DA UNIDADE ${unit.nome.toUpperCase()}]\n${sacInfo}`);
  }

  if (isManagerDiscountBait) {
    contextSections.push(
      `[REGRA DE SEGURANÇA / ANTI-ALUCINAÇÃO]\nO cliente pediu contato direto/WhatsApp de gerente/diretor ou desconto pessoal. Não possuímos nem fornecemos telefones pessoais de gestores. Recuse com educação e ofereça apenas os canais oficiais (SAC/Administração acima).`,
    );
  }

  if (intent === "horario_acesso" || intent === "estacionamento_servicos") {
    const targetIso = askedDate.specificDateIso || dateParts.todayIso;
    const special = findSpecialHourForDate(unit.horarios_especiais, targetIso);
    const allSpecials = (unit.horarios_especiais ?? []).filter((h) => h.data >= dateParts.todayIso).slice(0, 4);
    const padraoStr = (unit.horarios_padrao ?? []).map((h) => `- ${h.area}: ${h.horarios}`).join("\n");

    const lines = [
      `Data consultada pelo usuário: ${askedDate.label}`,
      special
        ? `⚠️ HORÁRIO ESPECIAL PARA ${special.data} (${special.motivo}): ${special.horarios} — PRIORIZE ESTA INFORMAÇÃO SOBRE O HORÁRIO PADRÃO E CITE O MOTIVO.`
        : "Sem horário especial cadastrado para esta data específica; utilize o horário padrão abaixo.",
      allSpecials.length > 0
        ? `Próximos horários especiais cadastrados: ${allSpecials.map((s) => `${s.data} (${s.motivo}: ${s.horarios})`).join(" | ")}`
        : null,
      padraoStr ? `Horários padrão:\n${padraoStr}` : "Horários padrão ainda não cadastrados.",
      unit.estacionamento_e_acesso ? `Estacionamento e Acesso: ${unit.estacionamento_e_acesso}` : null,
      unit.servicos_e_facilidades?.length
        ? `Serviços e Facilidades: ${unit.servicos_e_facilidades.join(", ")}`
        : null,
    ]
      .filter(Boolean)
      .join("\n");

    contextSections.push(`[HORÁRIOS, ESTACIONAMENTO E ACESSO]\n${lines}`);
  } else if (intent === "busca_diretorio") {
    colecoesConsultadas.add("diretorio_itens");
    const matches = searchDirectoryItems(bundle.diretorio, effectiveQuery, 6);
    if (matches.length > 0) {
      const formatted = await Promise.all(
        matches.map(async (item) => {
          const siteUrl = await trackUrl(item.site_ou_instagram, "diretorio", item.id);
          return `- *${item.nome}* (${[item.categoria, item.subcategoria].filter(Boolean).join(" / ") || "Diretório"})${item.localizacao ? ` | Localização: ${item.localizacao}` : ""}${item.horario_especifico ? ` | Horário: ${item.horario_especifico}` : ""}${item.telefone_whatsapp ? ` | Contato: ${item.telefone_whatsapp}` : ""}${item.descricao_curta ? ` | ${item.descricao_curta}` : ""}${siteUrl ? ` | Link: ${siteUrl}` : ""}`;
        }),
      );
      contextSections.push(`[ITENS ENCONTRADOS NO DIRETÓRIO DE ${unit.nome}]\n${formatted.join("\n")}`);
    }

    // Sempre consulta as Bases de Conhecimento isoladas quando o diretório tiver poucos/nenhum resultado
    let kbChunks: Array<{ content: string; metadata?: Record<string, unknown> }> = [];
    if (matches.length < 2) {
      kbChunks = await fetchIsolatedKnowledgeContext(effectiveQuery);
      if (kbChunks.length > 0) {
        contextSections.push(
          `[BASES DE CONHECIMENTO OFICIAIS DE ${unit.nome}]\n` +
            kbChunks.map((c, idx) => `[Bloco ${idx + 1}]: ${c.content}`).join("\n\n"),
        );
      }
    }

    if (matches.length === 0 && kbChunks.length === 0) {
      contextSections.push(
        `[BUSCA NO DIRETÓRIO E BASE DE ${unit.nome}]\nNenhuma loja/opção correspondente foi encontrada no diretório (${bundle.diretorio.length} itens) nem nos documentos desta unidade. REGRA: Nunca invente que existe, piso ou telefone. Informe com simpatia que não localizou e ofereça o contato oficial.`,
      );
    }
  } else if (intent === "eventos" || intent === "campanhas") {
    colecoesConsultadas.add(intent === "eventos" ? "agenda_eventos" : "campanhas_ofertas");
    colecoesConsultadas.add("lp_banners_carrossel");

    const rangeMin = askedDate.rangeStartIso || dateParts.todayIso;
    const [evtRes, campRes] = await Promise.all([
      db
        .from("agenda_eventos")
        .select("*")
        .eq("empreendimento_id", activeUnit.id)
        .eq("ativo", true)
        .gte("data_fim", rangeMin)
        .order("data_inicio", { ascending: true })
        .limit(8),
      db
        .from("campanhas_ofertas")
        .select("*")
        .eq("empreendimento_id", activeUnit.id)
        .eq("ativo", true)
        .gte("data_fim", rangeMin)
        .order("data_inicio", { ascending: true })
        .limit(8),
    ]);

    const eventos = ((evtRes.data ?? []) as AgendaEventoRow[]).filter((e) => {
      if (askedDate.isTomorrow || askedDate.isWeekend) {
        return e.data_inicio <= askedDate.rangeEndIso && e.data_fim >= askedDate.rangeStartIso;
      }
      return true;
    });
    const campanhas = (campRes.data ?? []) as CampanhaOfertaRow[];
    const visibleBanners = bundle.banners.filter(
      (b) => b.visivel_para_agente && (!b.data_fim || b.data_fim >= dateParts.todayIso),
    );

    const evtLines = await Promise.all(
      eventos.map(async (e) => {
        const short = await trackUrl(e.link_detalhes_ou_inscricao, "evento", e.id);
        return `- *${e.titulo}* (${e.data_inicio} a ${e.data_fim})${e.horarios_texto ? ` | ${e.horarios_texto}` : ""}${e.local_interno ? ` | Local: ${e.local_interno}` : ""} | ${e.gratuito ? "Gratuito" : e.valor_ou_regra || "Consultar valor"}${e.descricao_curta ? ` | ${e.descricao_curta}` : ""}${short ? ` | Link: ${short}` : ""}`;
      }),
    );

    const campLines = await Promise.all(
      campanhas.map(async (c) => {
        const short = await trackUrl(c.link_regulamento, "campanha", c.id);
        return `- *${c.titulo}* (${c.data_inicio} a ${c.data_fim})${c.descricao ? ` | ${c.descricao}` : ""}${c.regras_principais ? ` | Regras: ${c.regras_principais}` : ""}${short ? ` | Regulamento: ${short}` : ""}`;
      }),
    );

    const bannerLines = await Promise.all(
      visibleBanners.slice(0, 4).map(async (b) => {
        const short = await trackUrl(b.cta_url, "banner", b.id);
        return `- Destaque: ${b.titulo || "Banner"}${b.subtitulo ? ` — ${b.subtitulo}` : ""}${short ? ` | Link: ${short}` : ""}`;
      }),
    );

    contextSections.push(
      `[EVENTOS, CAMPANHAS E DESTAQUES ATIVOS (${askedDate.label})]\n` +
        `Eventos vigentes:\n${evtLines.length ? evtLines.join("\n") : "- Nenhum evento ativo cadastrado para o período."}\n` +
        `Campanhas vigentes:\n${campLines.length ? campLines.join("\n") : "- Nenhuma campanha ativa no momento."}` +
        (bannerLines.length ? `\nDestaques da LP:\n${bannerLines.join("\n")}` : ""),
    );
  } else if (intent === "programacao_dinamica") {
    colecoesConsultadas.add("programacao_dinamica");
    const { data: progRows } = await db
      .from("programacao_dinamica")
      .select("*")
      .eq("empreendimento_id", activeUnit.id)
      .eq("ativo", true)
      .gte("data_fim", dateParts.todayIso)
      .order("data_inicio", { ascending: true })
      .limit(12);

    const items = (progRows ?? []) as ProgramacaoDinamicaRow[];
    if (items.length > 0) {
      const progLines = await Promise.all(
        items.map(async (p) => {
          const short = await trackUrl(p.link_externo, "programacao", p.id);
          const sessoes = Array.isArray(p.horarios_sessoes)
            ? p.horarios_sessoes.map((s) => [s.dia, s.hora, s.sala, s.formato, s.preco].filter(Boolean).join(" ")).join(" ; ")
            : "";
          return `- *${p.titulo}* [${p.tipo_programacao}${p.classificacao ? ` • ${p.classificacao}` : ""}] (${p.data_inicio} a ${p.data_fim})${sessoes ? ` | Sessões: ${sessoes}` : ""}${short ? ` | Ingressos/Info: ${short}` : ""}`;
        }),
      );
      contextSections.push(`[PROGRAMAÇÃO EM CARTAZ ATIVA]\n${progLines.join("\n")}`);
    } else {
      const rawFallback =
        unit.links_fallback?.programacao_cinema ||
        unit.links_fallback?.programacao ||
        unit.links_fallback?.cinema ||
        unit.links_fallback?.site_oficial ||
        null;
      const trackedFallback = await trackUrl(rawFallback, "fallback", `cinema_${activeUnit.id}`);
      contextSections.push(
        `[PROGRAMAÇÃO DINÂMICA INDISPONÍVEL NO MOMENTO]\nNão há programação de cinema/agenda carregada agora nesta unidade. REGRA OBRIGATÓRIA: Informe com transparência que a grade atualizada não está carregada aqui no momento${trackedFallback ? ` e envie exatamente este link oficial rastreado para o cliente conferir os filmes e horários: ${trackedFallback}` : " e oriente a consultar os canais oficiais acima"}. Nunca invente títulos ou horários de filmes.`,
      );
    }
  } else if (intent === "comercial_locacao") {
    const locUrl = await trackUrl(
      unit.links_fallback?.locacao || unit.links_fallback?.comercial || unit.links_fallback?.site_oficial,
      "fallback",
      `locacao_${activeUnit.id}`,
    );
    contextSections.push(
      `[ATENDIMENTO COMERCIAL / LOCAÇÃO EM ${unit.nome}]\nO cliente demonstrou interesse comercial (locação de loja/sala/quiosque). Utilize rigorosamente os dados oficiais das Bases de Conhecimento vinculadas abaixo (ABL, pavimentos, minutas, índices contratuais, prazos, mix) sem inventar valores.${locUrl ? ` Link oficial comercial: ${locUrl}` : ""}`,
    );
    const commercialKbChunks = await fetchIsolatedKnowledgeContext(effectiveQuery);
    if (commercialKbChunks.length > 0) {
      contextSections.push(
        `[BASES DE CONHECIMENTO OFICIAIS DE ${unit.nome}]\n` +
          commercialKbChunks.map((c, idx) => `[Bloco ${idx + 1}]: ${c.content}`).join("\n\n"),
      );
    }
  } else if (intent === "fora_escopo") {
    contextSections.push(
      `[FORA DE ESCOPO]\nO assunto está fora do escopo do empreendimento (ex: clima, programação de código, curiosidades gerais). Recuse com leveza e cordialidade em 1 frase e traga o cliente de volta perguntando como pode ajudar sobre o ${unit.nome} (horários, lojas, eventos, cinema ou serviços).`,
    );
  } else {
    // institucional_faq / regras / dúvidas gerais -> blocos visíveis da LP + busca híbrida nas bases isoladas
    colecoesConsultadas.add("lp_blocos_conteudo");
    const visibleBlocks = bundle.blocos
      .filter((b) => b.visivel_para_agente)
      .slice(0, 6)
      .map((b) => {
        const topics = Array.isArray(b.topicos)
          ? b.topicos.map((t) => `${t.titulo}: ${t.descricao || ""}`).join(" | ")
          : "";
        return `### ${b.titulo || b.secao_chave}\n${b.conteudo_texto || ""}${topics ? `\nTópicos: ${topics}` : ""}`;
      });

    if (visibleBlocks.length > 0) {
      contextSections.push(`[CONTEÚDO INSTITUCIONAL DO CMS (${unit.nome})]\n${visibleBlocks.join("\n\n")}`);
    }

    const ragChunks = await fetchIsolatedKnowledgeContext(effectiveQuery);
    if (ragChunks.length > 0) {
      contextSections.push(
        `[BASES DE CONHECIMENTO ISOLADAS PARA ${unit.nome}]\n` +
          ragChunks.map((c, idx) => `[Bloco ${idx + 1}]: ${c.content}`).join("\n\n"),
      );
    }
  }

  // Garantia de vínculo da Base de Conhecimento antes da geração (para todas as intenções no escopo)
  if (intent !== "fora_escopo" && !kbLookupExecuted && conversationPolicy.knowledgeBase.requireReferenceLookup) {
    const extraKbChunks = await fetchIsolatedKnowledgeContext(effectiveQuery);
    if (extraKbChunks.length > 0) {
      contextSections.push(
        `[BASES DE CONHECIMENTO OFICIAIS DE ${unit.nome}]\n` +
          extraKbChunks.map((c, idx) => `[Bloco ${idx + 1}]: ${c.content}`).join("\n\n"),
      );
    }
  }

  // Patrocinados / Anúncios ativos para recomendações abertas de categoria (Seção 1)
  if (
    intent === "busca_diretorio" ||
    intent === "eventos" ||
    intent === "campanhas" ||
    intent === "institucional_faq"
  ) {
    try {
      const todayIso = dateParts.todayIso;
      const isWithinSponsorshipWindow = (start?: string | null, end?: string | null) => {
        if (start && start > todayIso) return false;
        if (end && end < todayIso) return false;
        return true;
      };

      const sponsoredLines: string[] = [];

      // 1) Itens patrocinados do diretório (ordenados por ordem_patrocinio)
      const sponsoredDir = (bundle.diretorio as Array<
        (typeof bundle.diretorio)[number] & {
          patrocinado?: boolean;
          patrocinio_inicio?: string | null;
          patrocinio_fim?: string | null;
          ordem_patrocinio?: number | null;
        }
      >)
        .filter((d) => d.patrocinado && isWithinSponsorshipWindow(d.patrocinio_inicio, d.patrocinio_fim))
        .sort((a, b) => Number(a.ordem_patrocinio ?? 100) - Number(b.ordem_patrocinio ?? 100))
        .slice(0, 5);

      for (const d of sponsoredDir) {
        sponsoredLines.push(
          `- [Destaque Patrocinado] *${d.nome}* (${d.categoria || "Loja"})${d.localizacao ? ` | ${d.localizacao}` : ""}${d.descricao_curta ? ` — ${d.descricao_curta}` : ""}`,
        );
      }

      // 2) Anúncios ativos em `cms_items` (collection = 'anuncios')
      const { data: cmsAds } = await db
        .from("cms_items")
        .select("title, data, sites, status")
        .eq("collection", "anuncios")
        .eq("status", "published")
        .limit(10);

      if (Array.isArray(cmsAds) && cmsAds.length > 0) {
        const unitSlugCompact = unit.slug.replace(/[^a-z0-9]/gi, "").toLowerCase();
        for (const ad of cmsAds) {
          const sites = Array.isArray(ad.sites) ? ad.sites.map((s) => String(s).toLowerCase()) : [];
          const matchesSite =
            sites.length === 0 ||
            sites.includes(unit.slug.toLowerCase()) ||
            sites.some((s) => s.replace(/[^a-z0-9]/g, "") === unitSlugCompact);
          if (!matchesSite) continue;
          const adData = (ad.data && typeof ad.data === "object" ? ad.data : {}) as Record<string, unknown>;
          const inicio = typeof adData.patrocinio_inicio === "string" ? adData.patrocinio_inicio : null;
          const fim = typeof adData.patrocinio_fim === "string" ? adData.patrocinio_fim : null;
          if (!isWithinSponsorshipWindow(inicio, fim)) continue;
          const desc = typeof adData.descricao === "string" ? adData.descricao : typeof adData.subtitulo === "string" ? adData.subtitulo : "";
          sponsoredLines.push(`- [Anúncio Ativo] *${String(ad.title ?? "Destaque")}*${desc ? ` — ${desc}` : ""}`);
        }
      }

      if (sponsoredLines.length > 0) {
        colecoesConsultadas.add("patrocinados");
        contextSections.push(
          `[DESTAQUES E PATROCINADOS ATIVOS EM ${unit.nome.toUpperCase()}]\n` +
            `Quando o cliente fizer perguntas abertas de recomendação por categoria (ex.: "onde comer?", "indicação de loja"), priorize mencionar com naturalidade os destaques ativos compatíveis abaixo:\n` +
            sponsoredLines.slice(0, 6).join("\n"),
        );
      }
    } catch {
      // fallback silencioso se colunas/tabelas de patrocínio ainda não estiverem presentes
    }
  }

  if (opts.extraSystemContext?.trim()) {
    contextSections.push(opts.extraSystemContext.trim());
  }

  // Flag explícita KB_EMPTY para impedir alucinações quando nenhuma base/trecho for retornado
  if (intent !== "fora_escopo" && kbLookupFoundChunks === 0) {
    contextSections.push(buildKbEmptyPromptSection(conversationPolicy));
  }

  // 5. Chamada ao modelo econômico Tier 1 (histórico limitado a 6 mensagens)
  const activeProvider = await resolveActiveAiProvider();
  if (!activeProvider) {
    recordAiHealthFailure(new Error("Nenhum provedor de IA configurado"), null);
    const contactParts = [
      unit.contatos?.telefone ? `Telefone: ${unit.contatos.telefone}` : null,
      unit.contatos?.email ? `E-mail: ${unit.contatos.email}` : null,
    ].filter(Boolean);
    const fallbackReply = contactParts.length
      ? `No momento nosso assistente virtual está indisponível, mas você pode falar diretamente com ${unit.nome}:\n${contactParts.map((c) => `• ${c}`).join("\n")}`
      : "Recebi sua mensagem! Em instantes nossa equipe responde por aqui.";
    const telemetry: AttendanceTelemetry = {
      empreendimento_id: activeUnit.id,
      empreendimento_nome: unit.nome,
      agente_executado: agentLabel,
      agente_id: activeAgent?.id ?? null,
      kb_hits: kbHits,
      houve_delegacao: delegated,
      intencao: intent,
      colecoes_consultadas: Array.from(colecoesConsultadas),
      bases_consultadas: basesConsultadas,
      links_rastreados_gerados: trackedGeneratedHere,
      cache_hit: cacheHit,
      modelo_utilizado: null,
      tokens_entrada: 0,
      tokens_saida: 0,
      latencia_ms: Date.now() - started,
    };
    void recordAttendanceLog(opts.workspaceId, opts.channel, opts.conversationId, Boolean(opts.simulacao), telemetry);
    return { handled: true, reply: fallbackReply, selectedEmpreendimentoId: activeUnit.id, aiUnavailable: true, telemetry };
  }

  const agentExt = activeAgent as (AgentRow & { modelo_ia?: string | null }) | null;
  const chosenModel = resolveTieredModel(activeProvider, 1, agentExt?.modelo_ia);

  const openTicketsCount = opts.contactContext?.openTicketsCount ?? 0;
  const contactMem = opts.contactContext
    ? [
        opts.contactContext.contactName ? `Cliente: ${opts.contactContext.contactName}` : null,
        opts.contactContext.companyName ? `Empresa/Loja: ${opts.contactContext.companyName}` : null,
        opts.contactContext.email ? `E-mail: ${opts.contactContext.email}` : null,
        opts.contactContext.isKnownCustomer
          ? openTicketsCount > 0
            ? `Cliente identificado (${openTicketsCount} chamado(s) em aberto — NUNCA mencione chamados ou assuntos de atendimentos passados se o cliente não perguntou sobre chamado nesta conversa)`
            : "Cliente identificado"
          : null,
      ]
        .filter(Boolean)
        .join(" | ")
    : "";

  const isWa = opts.channel === "whatsapp" || opts.channel === "webchat";
  const hasPriorAssistantTurn = recentHistory.some((m) => m.role === "assistant");

  let lastAssistantAt = opts.lastAssistantAt ?? null;
  if (hasPriorAssistantTurn && !lastAssistantAt && opts.conversationId && !opts.simulacao) {
    try {
      const { data: lastOut } = await db
        .from("messages")
        .select("created_at")
        .eq("conversation_id", opts.conversationId)
        .eq("direction", "out")
        .neq("source", "system")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (lastOut?.created_at) lastAssistantAt = String(lastOut.created_at);
    } catch {
      // fallback seguro
    }
  }

  const continuousRecentTurn = isRecentContinuousTurn({
    hasPriorAssistantTurn,
    lastAssistantAt,
  });
  const sessionGreeting = buildSessionGreeting({
    hour: getSaoPauloHour(),
    contactName: opts.contactContext?.contactName,
    userMessage: opts.userMessage,
  });

  const leadState: LeadIdentityState = {
    name: opts.contactContext?.contactName ?? null,
    companyOrSegment: opts.contactContext?.companyName ?? null,
    email: opts.contactContext?.email ?? null,
  };
  const historyUserText = recentHistory
    .filter((h) => h.role === "user")
    .map((h) => h.content)
    .join(" ");
  const turnPolicyEval = evaluateTurnPolicy({
    policy: conversationPolicy,
    userMessage: effectiveQuery,
    lead: leadState,
    historyText: historyUserText,
    recentMessages: recentHistory,
  });
  const conversationPolicySection = buildConversationPolicyPromptSection({
    policy: conversationPolicy,
    evaluation: turnPolicyEval,
    lead: leadState,
    channel: opts.channel,
    isFirstTurn: !hasPriorAssistantTurn,
  });

  let schedulingSection = "";
  try {
    const [slots, upcomingAppointment, calInfo] = await Promise.all([
      getNextAvailableSlots(opts.workspaceId, 4, { maxSlots: 4 }),
      getUpcomingAppointmentForContact(opts.workspaceId, opts.contactContext?.contactId),
      getConnectedCalendarInfo(opts.workspaceId),
    ]);
    schedulingSection = buildSchedulingPromptSection({
      slots,
      upcomingAppointment,
      contactEmail: opts.contactContext?.email,
      contactName: opts.contactContext?.contactName,
      calendarConnectedLabel: calInfo
        ? `${calInfo.provider === "google" ? "Google Calendar" : "Outlook"} (${calInfo.account_email})`
        : null,
      suppressSchedulingOffer: turnPolicyEval.suppressSchedulingOffer,
      reactivationTriggersSummary: formatReactivationTriggersSummary(
        conversationPolicy.ignoredQuestionPolicy,
      ),
    });
  } catch {
    // segue sem bloquear o atendimento
  }

  const channelRule =
    opts.channel === "whatsapp"
      ? `parágrafos curtos e naturais (máx. ${turnPolicyEval.maxChars} caracteres); use apenas asterisco simples (*negrito*) e NUNCA asterisco duplo (**texto**)`
      : opts.channel === "webchat"
        ? `parágrafos curtos, claros e objetivos (máx. ${turnPolicyEval.maxChars} caracteres); use **termo** para destaques importantes (renderizados em azul) e tópicos com "• " quando houver várias opções`
        : `sem markdown pesado, adequado para Direct do Instagram (máx. ${Math.min(turnPolicyEval.maxChars, 900)} caracteres)`;

  const agentDisplayName = activeAgent?.name?.trim() || "";
  const agentBoldSyntax = opts.channel === "whatsapp" ? `*${agentDisplayName}*` : `**${agentDisplayName}**`;
  const styleIconsAndNameRule = [
    `10. ÍCONES CONTEXTUAIS MODERADOS: Use ícones/emojis de forma sutil e moderada, SOMENTE quando fizerem sentido no contexto da resposta (ex.: 📅 agenda/reunião, ⭐ avaliação, 🏪 loja, 🏬 shopping, 🤝 ou 🙏 agradecimento). NUNCA exagere — no máximo 1 a 2 ícones por mensagem e nenhum quando não couber.`,
    agentDisplayName
      ? `11. NOME DO AGENTE EM NEGRITO: Sempre que citar o seu próprio nome, escreva-o em negrito como ${agentBoldSyntax} (ex.: "Sou a ${agentBoldSyntax}" ou "Aqui é ${agentBoldSyntax}").`
      : `11. NOME DO AGENTE EM NEGRITO: Caso se apresente usando um nome próprio, destaque-o em negrito (${opts.channel === "whatsapp" ? "*Nome*" : "**Nome**"}).`,
  ].join("\n");

  const systemPrompt = `Você é ${agentDisplayName ? agentBoldSyntax : "a assistente virtual"} do empreendimento *${unit.nome}* (${unit.tipo_negocio}).
Data/hora atual em Brasília (America/Sao_Paulo): ${dateParts.formattedFullPtBr} (ISO hoje: ${dateParts.todayIso}).
Tom de voz: ${activeAgent?.tone_of_voice || "Acolhedor, claro, natural e objetivo"}.
${contactMem ? `Memória do cliente: ${contactMem}\n` : ""}
${activeAgent?.instructions ? `Instruções adicionais do perfil:\n${activeAgent.instructions}\n` : ""}

=== CONTEXTO VERIFICADO NO CMS E BASE DE CONHECIMENTO ===
${contextSections.join("\n\n")}
========================================================
${schedulingSection ? `\n${schedulingSection}\n` : ""}
${conversationPolicySection}

Regras obrigatórias:
1. ZERO ALUCINAÇÃO: Responda apenas com os dados acima ou com o que está no histórico. Se algo realmente não estiver nos blocos/diretório de *${unit.nome}*, diga com transparência que não consta no momento e ofereça o canal oficial acima.
2. UNIDADE ATIVA E ISOLAMENTO DE ASSUNTOS: Você está respondendo sobre *${unit.nome}*. Nunca misture informações de outros empreendimentos. NUNCA mencione chamados ou assuntos de atendimentos passados se o cliente não perguntou sobre chamado nesta conversa.
3. FLUIDEZ E SAUDAÇÃO: ${
    continuousRecentTurn
      ? `Turno contínuo recente (última resposta há menos de 2 horas): NÃO repita "Olá", "Bom dia/Boa tarde/Boa noite" ou saudações genéricas; responda diretamente ao que o cliente perguntou/confirmou de forma natural e contínua.`
      : `Início de nova sessão / resposta à saudação inicial: retribua educadamente começando com "${sessionGreeting}" (respeitando o horário de Brasília e o primeiro nome se conhecido), acolha o cliente e ajude objetivamente.`
  }${
    resumedFromHistory
      ? `\n4. CONTINUIDADE APÓS ESCOLHA DE UNIDADE: O cliente acabou de escolher *${unit.nome}* para responder à pergunta/pedido anterior dele ("${effectiveQuery}"). Responda diretamente a esse pedido usando o contexto acima.`
      : ""
  }
5. DATAS E FERIADOS: Utilize sempre a data atual de Brasília (${dateParts.todayIso}) e priorize horários especiais quando aplicáveis. Nunca cite eventos expirados.
6. LINKS: Preserve exatamente as URLs rastreadas fornecidas no contexto acima; não invente links nem gere URLs de calendário por conta própria.
7. TRANSPARÊNCIA SOBRE AÇÕES (CHAMADOS vs. AGENDAMENTOS): Para chamados técnicos existentes, nunca afirme que já cancelou ou alterou — direcione para a equipe humana com [[HANDOFF]]. Já para REUNIÕES/AGENDAMENTOS comerciais, você PODE cancelar diretamente usando [[CANCEL_SCHEDULE:motivo]] (o sistema cancela na aplicação, na agenda dos executivos e envia e-mail de cancelamento às partes) e PODE corrigir o e-mail de um convite usando [[UPDATE_SCHEDULE_EMAIL:novo_email@dominio.com]] (cancela o convite anterior e envia novo convite ao e-mail correto).${
    intent === "comercial_locacao"
      ? `\n8. ROTEAMENTO COMERCIAL: Inclua a tag oculta [[ROUTE:commercial]] ao final da resposta quando confirmar interesse em locação/comercial.`
      : opts.contactContext?.portalUrl
        ? `\n8. ABERTURA DE CHAMADO: Somente se o cliente pedir explicitamente para abrir um NOVO chamado técnico e informar assunto e descrição, use [[OPEN_TICKET:Assunto curto|Descrição detalhada|individual|medium]] ou sugira o portal ${opts.contactContext.portalUrl}.`
        : ""
  }
9. FORMATO: ${channelRule}.
${styleIconsAndNameRule}
12. RESPEITO A MUDANÇAS DE ASSUNTO (ANTI-INSISTÊNCIA): Quando o bloco [AGENDA EM PAUSA NESTE TURNO] ou a regra 3c de bloqueio anti-insistência estiver ativa, esta regra tem PRIORIDADE ABSOLUTA sobre qualquer instrução genérica de oferecer reunião — responda exclusivamente às novas dúvidas do visitante sem mencionar agenda, horários ou marcação.`;

  let llmRes: Awaited<ReturnType<typeof callLlmWithUsage>> | null = null;
  let lastLlmError: unknown = null;

  const invokeAttempt = async (provider: typeof activeProvider, model: string) =>
    callLlmWithUsage({
      provider: provider.provider,
      apiKey: provider.apiKey,
      model,
      baseUrl: provider.baseUrl,
      systemPrompt,
      history: recentHistory.length ? recentHistory : [{ role: "user", content: opts.userMessage }],
      temperature: 0.3,
      maxTokens:
        turnPolicyEval.lengthMode === "detailed"
          ? 520
          : turnPolicyEval.lengthMode === "concise"
            ? 240
            : isWa
              ? 360
              : 300,
      timeoutMs: 20_000,
      workspaceId: opts.workspaceId,
      channel: opts.channel,
      source: opts.simulacao ? "cms_simulator" : "cms_unified_agent",
    });

  try {
    llmRes = await invokeAttempt(activeProvider, chosenModel);
  } catch (primaryErr) {
    lastLlmError = primaryErr;
    console.error(
      `[cms/orchestrator] falha no provedor ${activeProvider.provider} (${chosenModel}):`,
      primaryErr instanceof Error ? primaryErr.message : primaryErr,
    );

    const fallbacks = await resolveFallbackAiProviders(activeProvider.provider);
    for (const fallbackProvider of fallbacks) {
      const fallbackModel = resolveTieredModel(fallbackProvider, 1, null);
      try {
        llmRes = await invokeAttempt(fallbackProvider, fallbackModel);
        break;
      } catch (fallbackErr) {
        lastLlmError = fallbackErr;
        console.error(
          `[cms/orchestrator] falha no provedor fallback ${fallbackProvider.provider} (${fallbackModel}):`,
          fallbackErr instanceof Error ? fallbackErr.message : fallbackErr,
        );
      }
    }
  }

  if (!llmRes) {
    recordAiHealthFailure(lastLlmError ?? new Error("Falha ao consultar IA"), activeProvider.provider);
    const contactParts = [
      unit.contatos?.telefone ? `Telefone: ${unit.contatos.telefone}` : null,
      unit.contatos?.email ? `E-mail: ${unit.contatos.email}` : null,
    ].filter(Boolean);
    const fallbackReply = contactParts.length
      ? `Recebemos sua mensagem! No momento nosso assistente virtual está passando por uma instabilidade, mas você pode falar diretamente com a equipe de ${unit.nome}:\n${contactParts.map((c) => `• ${c}`).join("\n")}\n\nSua solicitação já foi registrada e nossa equipe retornará em breve.`
      : "Recebemos sua mensagem! Nossa assistente virtual está com uma instabilidade temporária, mas sua solicitação já foi registrada e nossa equipe retornará em breve.";
    const telemetry: AttendanceTelemetry = {
      empreendimento_id: activeUnit.id,
      empreendimento_nome: unit.nome,
      agente_executado: agentLabel,
      agente_id: activeAgent?.id ?? null,
      kb_hits: kbHits,
      houve_delegacao: delegated,
      intencao: intent,
      colecoes_consultadas: Array.from(colecoesConsultadas),
      bases_consultadas: basesConsultadas,
      links_rastreados_gerados: trackedGeneratedHere,
      cache_hit: cacheHit,
      modelo_utilizado: lastLlmError ? `error:${chosenModel}` : null,
      tokens_entrada: 0,
      tokens_saida: 0,
      latencia_ms: Date.now() - started,
    };
    await recordAttendanceLog(opts.workspaceId, opts.channel, opts.conversationId, Boolean(opts.simulacao), telemetry);
    return { handled: true, reply: fallbackReply, selectedEmpreendimentoId: activeUnit.id, aiUnavailable: true, telemetry };
  }

  const leadTagResult = extractLeadInfoTag(llmRes.text.trim());
  const normalizedAiText = sanitizeHallucinatedCalendarUrls(
    opts.channel === "whatsapp" ? normalizeWhatsAppFormatting(leadTagResult.cleanText) : leadTagResult.cleanText,
  );

  // Garante que qualquer URL adicional devolvida pela IA também vire link rastreável
  const trackedOut = await replaceUrlsWithTrackedLinks(normalizedAiText, {
    workspaceId: opts.workspaceId,
    empreendimentoId: activeUnit.id,
    utmMedium: opts.channel,
    utmCampaign: activeUnit.slug,
    linkHints,
  });

  const enforcedText = enforceCharacterBudget(
    trackedOut.text,
    opts.channel === "instagram" ? Math.min(turnPolicyEval.maxChars, 900) : turnPolicyEval.maxChars,
  );
  const finalReply = enforcedText || "Desculpe, não consegui responder agora.";
  const telemetry: AttendanceTelemetry = {
    empreendimento_id: activeUnit.id,
    empreendimento_nome: unit.nome,
    agente_executado: agentLabel,
    agente_id: activeAgent?.id ?? null,
    kb_hits: kbHits,
    houve_delegacao: delegated,
    intencao: intent,
    colecoes_consultadas: Array.from(colecoesConsultadas),
    bases_consultadas: basesConsultadas,
    links_rastreados_gerados: trackedGeneratedHere + trackedOut.generatedCount,
    cache_hit: cacheHit,
    modelo_utilizado: llmRes.model,
    tokens_entrada: llmRes.inputTokens,
    tokens_saida: llmRes.outputTokens,
    latencia_ms: Date.now() - started,
  };

  await recordAttendanceLog(opts.workspaceId, opts.channel, opts.conversationId, Boolean(opts.simulacao), telemetry);

  return {
    handled: true,
    reply: finalReply,
    selectedEmpreendimentoId: activeUnit.id,
    extractedLeadInfo: leadTagResult.extracted,
    appliedMaxChars: turnPolicyEval.maxChars,
    telemetry,
  };
}
