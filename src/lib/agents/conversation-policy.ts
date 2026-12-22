/**
 * Política configurável de conversação, qualificação de leads, controle de tamanho
 * de mensagens, encerramento com avaliação e sugestão de reunião para agentes de IA.
 *
 * Módulo puro (sem "server-only") para reuso no cliente (AgentEditor), runtime e testes.
 */

export interface AgentKnowledgeBasePolicy {
  /** Exigir consulta explícita às bases de conhecimento vinculadas antes de gerar a resposta. */
  requireReferenceLookup: boolean;
  /** Impedir respostas inventadas quando a informação não constar na base (injeta flag KB_EMPTY). */
  strictGrounding: boolean;
  /** Mensagem padrão quando a base de conhecimento não contiver a informação solicitada. */
  fallbackWhenMissing: string;
}

export type IgnoredQuestionBehaviorMode =
  | "pause_until_trigger"
  | "retry_once_then_pause"
  | "soft_contextual_nudge";

export interface AgentIgnoredQuestionPolicy {
  /** Ativa a proteção anti-insistência quando o lead/visitante ignora uma pergunta ou oferta anterior. */
  enabled: boolean;
  /** Comportamento adotado quando o visitante ignora uma oferta/pergunta e inicia outras perguntas. */
  mode: IgnoredQuestionBehaviorMode;
  /** Máximo de menções/ofertas consecutivas de agenda antes de pausar (padrão: 1). */
  maxConsecutiveOffers: number;
  /** Pausar oferta de agenda/reunião quando o lead mudar de assunto para outras perguntas. */
  pauseSchedulingOnTopicShift: boolean;
  /** Evitar repetir outras perguntas proativas ignoradas pelo cliente. */
  avoidRepeatingIgnoredQuestions: boolean;
  /** Gatilhos de valores/preços/condições comerciais que reativam a oferta de agenda. */
  reactivationValueKeywords: string[];
  /** Gatilhos de agenda/reunião/marcação que reativam a oferta de agenda. */
  reactivationScheduleKeywords: string[];
  /** Gatilhos de falar com alguém/consultor/equipe comercial que reativam a oferta. */
  reactivationHumanKeywords: string[];
  /** Palavras-chave extras personalizadas pelo administrador para reativar a oferta. */
  customReactivationKeywords: string[];
  /** Orientação adicional livre do administrador sobre como reagir quando uma pergunta é ignorada. */
  customInstruction: string;
}

export interface AgentFormattingPolicy {
  /** Remover símbolos crus de markdown (**, *, #) antes de exibir. */
  stripRawMarkdownSymbols: boolean;
  /** Exibir o nome do cliente/lead sempre em negrito. */
  boldClientName: boolean;
  /** Converter múltiplas opções automaticamente em tópicos. */
  autoBulletMultipleOptions: boolean;
  /** Cor hexadecimal de destaque para palavras-chave no chat web. */
  highlightKeywordsColor: string;
}

export interface AgentConversationPolicy {
  /** Ativa/desativa a política estruturada de conversação. */
  enabled: boolean;
  /** Cumprimentar e perguntar o nome na primeira interação, usando o nome dali em diante. */
  requireNameOnFirstTurn: boolean;
  /** Sempre chamar o cliente/lead pelo nome após identificado. */
  alwaysAddressByName: boolean;
  /** Exigir empresa (ou segmento) e e-mail antes de responder sobre tópicos protegidos (ex.: lojas). */
  requireCompanySegmentAndEmail: boolean;
  /** Palavras-chave que ativam a exigência de empresa/segmento + e-mail antes de detalhar. */
  gatedTopicKeywords: string[];
  /** Limite padrão de caracteres por mensagem (objetiva, com respeito e atenção). */
  defaultMaxChars: number;
  /** Limite quando o usuário pede mais detalhes / explicação completa. */
  detailedMaxChars: number;
  /** Limite quando o usuário pede resposta sucinta / resumida. */
  conciseMaxChars: number;
  /** Palavras/frases que ativam resposta detalhada (até detailedMaxChars). */
  detailedKeywords: string[];
  /** Palavras/frases que ativam resposta sucinta (até conciseMaxChars). */
  conciseKeywords: string[];
  /** Sempre finalizar a resposta com uma pergunta para manter a conversa ativa (exceto encerramento). */
  alwaysEndWithQuestion: boolean;
  /** Palavras/frases que indicam encerramento da conversa. */
  closingKeywords: string[];
  /** Ao encerrar, finalizar com respeito e solicitar avaliação do atendimento. */
  requestRatingOnClose: boolean;
  /** Texto orientador de saudação e pedido de nome na 1ª interação. */
  greetingPrompt: string;
  /** Texto orientador para qualificação (empresa/segmento + e-mail) antes de detalhar lojas. */
  qualificationPrompt: string;
  /** Texto orientador para o pedido de avaliação no encerramento. */
  closingRatingPrompt: string;
  /** Mensagem de agradecimento após o lead enviar a nota de avaliação (1 a 5). */
  ratingThanks: string;
  /** Sugerir reunião automaticamente para dúvidas financeiras / preços / negociação. */
  suggestMeetingOnFinancial: boolean;
  /** Palavras/frases financeiras, de preço, condições ou estratégia de negociação. */
  financialKeywords: string[];
  /** Texto orientador da sugestão de reunião comercial. */
  financialMeetingSuggestion: string;
  /** Palavras-chave extras destacadas em azul nas mensagens do chat web. */
  highlightKeywords: string[];
  /** Política de consulta obrigatória e anti-alucinação na Base de Conhecimento. */
  knowledgeBase: AgentKnowledgeBasePolicy;
  /** Preferências de formatação visual no chat web e Inbox. */
  formatting: AgentFormattingPolicy;
  /** Política anti-insistência: como agir quando o lead/visitante ignora uma pergunta ou oferta de agenda. */
  ignoredQuestionPolicy: AgentIgnoredQuestionPolicy;
}

export const DEFAULT_KNOWLEDGE_BASE_POLICY: AgentKnowledgeBasePolicy = {
  requireReferenceLookup: true,
  strictGrounding: true,
  fallbackWhenMissing:
    "Não tenho essa confirmação na nossa base oficial no momento, mas posso alinhar esse detalhe com o time comercial em uma reunião.",
};

export const DEFAULT_FORMATTING_POLICY: AgentFormattingPolicy = {
  stripRawMarkdownSymbols: true,
  boldClientName: true,
  autoBulletMultipleOptions: true,
  highlightKeywordsColor: "#2563EB",
};

export const DEFAULT_IGNORED_QUESTION_POLICY: AgentIgnoredQuestionPolicy = {
  enabled: true,
  mode: "pause_until_trigger",
  maxConsecutiveOffers: 1,
  pauseSchedulingOnTopicShift: true,
  avoidRepeatingIgnoredQuestions: true,
  reactivationValueKeywords: [
    "valor",
    "valores",
    "preço",
    "preços",
    "quanto custa",
    "aluguel",
    "cdu",
    "custo de ocupação",
    "orçamento",
    "investimento",
    "condições comerciais",
    "condição comercial",
    "proposta",
    "negociação",
    "tabela",
  ],
  reactivationScheduleKeywords: [
    "agenda",
    "agendar",
    "agendamento",
    "reunião",
    "reuniao",
    "marcar reunião",
    "marcar visita",
    "marcar horário",
    "marcação",
    "horários disponíveis",
    "horário disponível",
    "opções de horário",
    "horário da reunião",
    "visita presencial",
    "videochamada",
    "call",
    "remarcar",
    "reagendar",
  ],
  reactivationHumanKeywords: [
    "conversar com alguém",
    "falar com alguém",
    "falar com alguem",
    "conversar com alguem",
    "alguém da equipe",
    "equipe comercial",
    "time comercial",
    "falar com o comercial",
    "falar com comercial",
    "consultor",
    "executivo",
    "vendedor",
    "especialista",
    "atendente",
    "humano",
    "ligação",
  ],
  customReactivationKeywords: [],
  customInstruction: "",
};

export const IGNORED_QUESTION_MODE_LABELS: Record<IgnoredQuestionBehaviorMode, string> = {
  pause_until_trigger: "Pausar imediatamente até acionar gatilho (Recomendado)",
  retry_once_then_pause: "Lembrar 1 vez com leveza e depois pausar",
  soft_contextual_nudge: "Nunca repetir; seguir apenas no novo assunto do visitante",
};

export const DEFAULT_CONVERSATION_POLICY: AgentConversationPolicy = {
  enabled: true,
  requireNameOnFirstTurn: true,
  alwaysAddressByName: true,
  requireCompanySegmentAndEmail: true,
  gatedTopicKeywords: [
    "loja",
    "lojas",
    "unidade",
    "unidades",
    "suc",
    "ponto comercial",
    "espaço",
    "espaço comercial",
    "metragem",
    "pavimento",
    "piso",
    "planta",
    "disponível",
    "disponibilidade",
    "âncora",
    "satélite",
    "megaloja",
    "quiosque",
    "quiosques",
    "locação",
    "alugar",
    "abrir loja",
    "mix",
  ],
  defaultMaxChars: 600,
  detailedMaxChars: 1200,
  conciseMaxChars: 400,
  detailedKeywords: [
    "me dê mais detalhes",
    "me fale mais",
    "fale mais sobre",
    "detalhada",
    "detalhado",
    "mais informações",
    "aprofundar",
    "explique melhor",
  ],
  conciseKeywords: [
    "seja sucinto",
    "sucinto",
    "resumo",
    "resumido",
    "curto",
    "bem breve",
    "objetivo",
    "direto ao ponto",
  ],
  alwaysEndWithQuestion: true,
  closingKeywords: [
    "ok",
    "era somente isso",
    "era só isso",
    "obrigado",
    "obrigada",
    "valeu",
    "tudo certo",
    "tchau",
    "até mais",
    "encerrar",
    "por enquanto é só",
    "somente isso",
    "só isso",
    "nada mais",
    "finalizar",
  ],
  requestRatingOnClose: true,
  greetingPrompt:
    "Olá! Seja muito bem-vindo ao nosso atendimento. Será um prazer ajudar você hoje. Para começarmos de forma personalizada, como posso chamar você?",
  qualificationPrompt:
    "Antes de eu detalhar as opções de lojas e espaços disponíveis, para preparar um atendimento sob medida para o seu perfil, você poderia me informar o nome da sua empresa ou segmento de atuação e o seu melhor e-mail?",
  closingRatingPrompt:
    "Fico à disposição sempre que precisar! Antes de encerrarmos, você poderia avaliar o nosso atendimento de 1 a 5 estrelas? Obrigado e excelente dia!",
  ratingThanks:
    "Muito obrigado pela sua avaliação! Sempre que precisar de apoio, será um prazer atender você.",
  suggestMeetingOnFinancial: true,
  financialKeywords: [
    "preço",
    "valor",
    "valores",
    "quanto custa",
    "aluguel",
    "cdu",
    "custo de ocupação",
    "condições",
    "financeiro",
    "pagamento",
    "desconto",
    "carência",
    "negociação",
    "proposta",
    "estratégia comercial",
    "condição comercial",
    "investimento",
    "condomínio",
    "orçamento",
  ],
  financialMeetingSuggestion:
    "Como valores de CDU, Custo de Ocupação e condições comerciais variam conforme a metragem, o pavimento e a estratégia da unidade, nossa equipe comercial apresenta esses detalhes sob medida em reunião. Você prefere videochamada ou visita presencial?",
  highlightKeywords: [
    "Expansão",
    "ABL",
    "SUC",
    "CDU",
    "Custo de Ocupação",
    "FPP",
    "IGP-DI",
    "IGP-M",
    "IPC/FGV",
    "Caderno Técnico",
    "em osso",
    "reunião",
    "videochamada",
    "estande",
    "1 a 5 estrelas",
  ],
  knowledgeBase: { ...DEFAULT_KNOWLEDGE_BASE_POLICY },
  formatting: { ...DEFAULT_FORMATTING_POLICY },
  ignoredQuestionPolicy: {
    ...DEFAULT_IGNORED_QUESTION_POLICY,
    reactivationValueKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.reactivationValueKeywords],
    reactivationScheduleKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.reactivationScheduleKeywords],
    reactivationHumanKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.reactivationHumanKeywords],
    customReactivationKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.customReactivationKeywords],
  },
};

function sanitizeKeywordList(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return [...fallback];
  const cleaned = raw
    .map((item) => String(item ?? "").trim())
    .filter(Boolean);
  return cleaned.length > 0 ? Array.from(new Set(cleaned)) : [...fallback];
}

function sanitizeOptionalKeywordList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((item) => String(item ?? "").trim())
        .filter(Boolean),
    ),
  );
}

function clampNumber(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function cloneDefaultPolicy(): AgentConversationPolicy {
  return {
    ...DEFAULT_CONVERSATION_POLICY,
    gatedTopicKeywords: [...DEFAULT_CONVERSATION_POLICY.gatedTopicKeywords],
    detailedKeywords: [...DEFAULT_CONVERSATION_POLICY.detailedKeywords],
    conciseKeywords: [...DEFAULT_CONVERSATION_POLICY.conciseKeywords],
    closingKeywords: [...DEFAULT_CONVERSATION_POLICY.closingKeywords],
    financialKeywords: [...DEFAULT_CONVERSATION_POLICY.financialKeywords],
    highlightKeywords: [...DEFAULT_CONVERSATION_POLICY.highlightKeywords],
    knowledgeBase: { ...DEFAULT_KNOWLEDGE_BASE_POLICY },
    formatting: { ...DEFAULT_FORMATTING_POLICY },
    ignoredQuestionPolicy: {
      ...DEFAULT_IGNORED_QUESTION_POLICY,
      reactivationValueKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.reactivationValueKeywords],
      reactivationScheduleKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.reactivationScheduleKeywords],
      reactivationHumanKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.reactivationHumanKeywords],
      customReactivationKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.customReactivationKeywords],
    },
  };
}

function normalizeIgnoredQuestionMode(raw: unknown): IgnoredQuestionBehaviorMode {
  if (
    raw === "pause_until_trigger" ||
    raw === "retry_once_then_pause" ||
    raw === "soft_contextual_nudge"
  ) {
    return raw;
  }
  return DEFAULT_IGNORED_QUESTION_POLICY.mode;
}

/**
 * Converte tanto o formato interno plano (`AgentConversationPolicy`) quanto o JSON estruturado
 * (`{ knowledgeBase, conversationPolicy: { charLimits, keywords, highlightBlueKeywords, formatting, messages } }`)
 * em um objeto `AgentConversationPolicy` completo com defaults garantidos.
 */
export function normalizeConversationPolicyInput(
  input: unknown,
  rootKnowledgeBase?: unknown,
): AgentConversationPolicy {
  const defaults = cloneDefaultPolicy();
  if (!input || typeof input !== "object") {
    if (!rootKnowledgeBase || typeof rootKnowledgeBase !== "object") return defaults;
  }

  const obj = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  // Se o chamador passou o envelope raiz `{ knowledgeBase, conversationPolicy }`
  const nestedPolicy =
    obj.conversationPolicy && typeof obj.conversationPolicy === "object"
      ? (obj.conversationPolicy as Record<string, unknown>)
      : obj;
  const rawKb =
    (obj.knowledgeBase && typeof obj.knowledgeBase === "object"
      ? (obj.knowledgeBase as Record<string, unknown>)
      : nestedPolicy.knowledgeBase && typeof nestedPolicy.knowledgeBase === "object"
        ? (nestedPolicy.knowledgeBase as Record<string, unknown>)
        : rootKnowledgeBase && typeof rootKnowledgeBase === "object"
          ? (rootKnowledgeBase as Record<string, unknown>)
          : null);

  const charLimits =
    nestedPolicy.charLimits && typeof nestedPolicy.charLimits === "object"
      ? (nestedPolicy.charLimits as Record<string, unknown>)
      : {};
  const keywords =
    nestedPolicy.keywords && typeof nestedPolicy.keywords === "object"
      ? (nestedPolicy.keywords as Record<string, unknown>)
      : {};
  const messages =
    nestedPolicy.messages && typeof nestedPolicy.messages === "object"
      ? (nestedPolicy.messages as Record<string, unknown>)
      : {};
  const formatting =
    nestedPolicy.formatting && typeof nestedPolicy.formatting === "object"
      ? (nestedPolicy.formatting as Record<string, unknown>)
      : {};
  const rawIgnored =
    nestedPolicy.ignoredQuestionPolicy && typeof nestedPolicy.ignoredQuestionPolicy === "object"
      ? (nestedPolicy.ignoredQuestionPolicy as Record<string, unknown>)
      : nestedPolicy.ignored_question_policy && typeof nestedPolicy.ignored_question_policy === "object"
        ? (nestedPolicy.ignored_question_policy as Record<string, unknown>)
        : {};

  const pickBool = (val: unknown, fallback: boolean) => (typeof val === "boolean" ? val : fallback);
  const pickStr = (val: unknown, fallback: string) =>
    typeof val === "string" && val.trim() ? val.trim() : fallback;

  const rawHighlights =
    nestedPolicy.highlightKeywords !== undefined
      ? nestedPolicy.highlightKeywords
      : nestedPolicy.highlightBlueKeywords;

  const hexColor = pickStr(formatting.highlightKeywordsColor, DEFAULT_FORMATTING_POLICY.highlightKeywordsColor);
  const safeHexColor = /^#[0-9a-fA-F]{6}$/.test(hexColor)
    ? hexColor
    : DEFAULT_FORMATTING_POLICY.highlightKeywordsColor;

  return {
    enabled: pickBool(nestedPolicy.enabled, defaults.enabled),
    requireNameOnFirstTurn: pickBool(
      nestedPolicy.requireNameOnFirstTurn ?? nestedPolicy.askNameFirst,
      defaults.requireNameOnFirstTurn,
    ),
    alwaysAddressByName: pickBool(
      nestedPolicy.alwaysAddressByName ?? nestedPolicy.alwaysUseClientName,
      defaults.alwaysAddressByName,
    ),
    requireCompanySegmentAndEmail: pickBool(
      nestedPolicy.requireCompanySegmentAndEmail ?? nestedPolicy.requireQualificationBeforeStoreInfo,
      defaults.requireCompanySegmentAndEmail,
    ),
    gatedTopicKeywords: sanitizeKeywordList(
      nestedPolicy.gatedTopicKeywords ?? keywords.storeInfoGate,
      defaults.gatedTopicKeywords,
    ),
    defaultMaxChars: clampNumber(
      nestedPolicy.defaultMaxChars ?? charLimits.defaultMax,
      defaults.defaultMaxChars,
      200,
      1500,
    ),
    detailedMaxChars: clampNumber(
      nestedPolicy.detailedMaxChars ?? charLimits.detailedMax,
      defaults.detailedMaxChars,
      400,
      2400,
    ),
    conciseMaxChars: clampNumber(
      nestedPolicy.conciseMaxChars ?? charLimits.conciseMax,
      defaults.conciseMaxChars,
      150,
      800,
    ),
    detailedKeywords: sanitizeKeywordList(
      nestedPolicy.detailedKeywords ?? keywords.detailed,
      defaults.detailedKeywords,
    ),
    conciseKeywords: sanitizeKeywordList(
      nestedPolicy.conciseKeywords ?? keywords.concise,
      defaults.conciseKeywords,
    ),
    alwaysEndWithQuestion: pickBool(nestedPolicy.alwaysEndWithQuestion, defaults.alwaysEndWithQuestion),
    closingKeywords: sanitizeKeywordList(
      nestedPolicy.closingKeywords ?? keywords.closing,
      defaults.closingKeywords,
    ),
    requestRatingOnClose: pickBool(nestedPolicy.requestRatingOnClose, defaults.requestRatingOnClose),
    greetingPrompt: pickStr(nestedPolicy.greetingPrompt ?? messages.greetingPrompt, defaults.greetingPrompt),
    qualificationPrompt: pickStr(
      nestedPolicy.qualificationPrompt ?? messages.qualificationPrompt,
      defaults.qualificationPrompt,
    ),
    closingRatingPrompt: pickStr(
      nestedPolicy.closingRatingPrompt ?? messages.closingRatingPrompt,
      defaults.closingRatingPrompt,
    ),
    ratingThanks: pickStr(nestedPolicy.ratingThanks ?? messages.ratingThanks, defaults.ratingThanks),
    suggestMeetingOnFinancial: pickBool(
      nestedPolicy.suggestMeetingOnFinancial,
      defaults.suggestMeetingOnFinancial,
    ),
    financialKeywords: sanitizeKeywordList(
      nestedPolicy.financialKeywords ?? keywords.pricingAndNegotiation,
      defaults.financialKeywords,
    ),
    financialMeetingSuggestion: pickStr(
      nestedPolicy.financialMeetingSuggestion ?? messages.meetingSuggestion,
      defaults.financialMeetingSuggestion,
    ),
    highlightKeywords:
      rawHighlights !== undefined
        ? sanitizeOptionalKeywordList(rawHighlights)
        : [...defaults.highlightKeywords],
    knowledgeBase: {
      requireReferenceLookup: pickBool(
        rawKb?.requireReferenceLookup,
        DEFAULT_KNOWLEDGE_BASE_POLICY.requireReferenceLookup,
      ),
      strictGrounding: pickBool(rawKb?.strictGrounding, DEFAULT_KNOWLEDGE_BASE_POLICY.strictGrounding),
      fallbackWhenMissing: pickStr(
        rawKb?.fallbackWhenMissing,
        DEFAULT_KNOWLEDGE_BASE_POLICY.fallbackWhenMissing,
      ),
    },
    formatting: {
      stripRawMarkdownSymbols: pickBool(
        formatting.stripRawMarkdownSymbols,
        DEFAULT_FORMATTING_POLICY.stripRawMarkdownSymbols,
      ),
      boldClientName: pickBool(formatting.boldClientName, DEFAULT_FORMATTING_POLICY.boldClientName),
      autoBulletMultipleOptions: pickBool(
        formatting.autoBulletMultipleOptions,
        DEFAULT_FORMATTING_POLICY.autoBulletMultipleOptions,
      ),
      highlightKeywordsColor: safeHexColor,
    },
    ignoredQuestionPolicy: {
      enabled: pickBool(rawIgnored.enabled, DEFAULT_IGNORED_QUESTION_POLICY.enabled),
      mode: normalizeIgnoredQuestionMode(rawIgnored.mode),
      maxConsecutiveOffers: clampNumber(
        rawIgnored.maxConsecutiveOffers,
        DEFAULT_IGNORED_QUESTION_POLICY.maxConsecutiveOffers,
        1,
        3,
      ),
      pauseSchedulingOnTopicShift: pickBool(
        rawIgnored.pauseSchedulingOnTopicShift,
        DEFAULT_IGNORED_QUESTION_POLICY.pauseSchedulingOnTopicShift,
      ),
      avoidRepeatingIgnoredQuestions: pickBool(
        rawIgnored.avoidRepeatingIgnoredQuestions,
        DEFAULT_IGNORED_QUESTION_POLICY.avoidRepeatingIgnoredQuestions,
      ),
      reactivationValueKeywords: sanitizeKeywordList(
        rawIgnored.reactivationValueKeywords,
        DEFAULT_IGNORED_QUESTION_POLICY.reactivationValueKeywords,
      ),
      reactivationScheduleKeywords: sanitizeKeywordList(
        rawIgnored.reactivationScheduleKeywords,
        DEFAULT_IGNORED_QUESTION_POLICY.reactivationScheduleKeywords,
      ),
      reactivationHumanKeywords: sanitizeKeywordList(
        rawIgnored.reactivationHumanKeywords,
        DEFAULT_IGNORED_QUESTION_POLICY.reactivationHumanKeywords,
      ),
      customReactivationKeywords: sanitizeOptionalKeywordList(
        rawIgnored.customReactivationKeywords,
      ),
      customInstruction:
        typeof rawIgnored.customInstruction === "string"
          ? rawIgnored.customInstruction.trim()
          : DEFAULT_IGNORED_QUESTION_POLICY.customInstruction,
    },
  };
}

/**
 * Serializa a política de conversação no formato JSON estruturado padrão (para exportar/editar no AgentEditor).
 */
export function exportConversationPolicyJson(policy: AgentConversationPolicy): Record<string, unknown> {
  return {
    knowledgeBase: {
      requireReferenceLookup: policy.knowledgeBase.requireReferenceLookup,
      strictGrounding: policy.knowledgeBase.strictGrounding,
      fallbackWhenMissing: policy.knowledgeBase.fallbackWhenMissing,
    },
    conversationPolicy: {
      enabled: policy.enabled,
      askNameFirst: policy.requireNameOnFirstTurn,
      alwaysUseClientName: policy.alwaysAddressByName,
      requireQualificationBeforeStoreInfo: policy.requireCompanySegmentAndEmail,
      requiredQualificationFields: ["company_or_segment", "email"],
      alwaysEndWithQuestion: policy.alwaysEndWithQuestion,
      persistAllMessagesToInbox: true,
      persistInitialGreetingToInbox: true,
      charLimits: {
        defaultMax: policy.defaultMaxChars,
        detailedMax: policy.detailedMaxChars,
        conciseMax: policy.conciseMaxChars,
      },
      keywords: {
        detailed: policy.detailedKeywords,
        concise: policy.conciseKeywords,
        closing: policy.closingKeywords,
        pricingAndNegotiation: policy.financialKeywords,
        storeInfoGate: policy.gatedTopicKeywords,
      },
      highlightBlueKeywords: policy.highlightKeywords,
      formatting: {
        stripRawMarkdownSymbols: policy.formatting.stripRawMarkdownSymbols,
        boldClientName: policy.formatting.boldClientName,
        autoBulletMultipleOptions: policy.formatting.autoBulletMultipleOptions,
        highlightKeywordsColor: policy.formatting.highlightKeywordsColor,
      },
      messages: {
        greetingPrompt: policy.greetingPrompt,
        qualificationPrompt: policy.qualificationPrompt,
        meetingSuggestion: policy.financialMeetingSuggestion,
        closingRatingPrompt: policy.closingRatingPrompt,
        ratingThanks: policy.ratingThanks,
      },
      ignoredQuestionPolicy: {
        enabled: policy.ignoredQuestionPolicy.enabled,
        mode: policy.ignoredQuestionPolicy.mode,
        maxConsecutiveOffers: policy.ignoredQuestionPolicy.maxConsecutiveOffers,
        pauseSchedulingOnTopicShift: policy.ignoredQuestionPolicy.pauseSchedulingOnTopicShift,
        avoidRepeatingIgnoredQuestions: policy.ignoredQuestionPolicy.avoidRepeatingIgnoredQuestions,
        reactivationValueKeywords: policy.ignoredQuestionPolicy.reactivationValueKeywords,
        reactivationScheduleKeywords: policy.ignoredQuestionPolicy.reactivationScheduleKeywords,
        reactivationHumanKeywords: policy.ignoredQuestionPolicy.reactivationHumanKeywords,
        customReactivationKeywords: policy.ignoredQuestionPolicy.customReactivationKeywords,
        customInstruction: policy.ignoredQuestionPolicy.customInstruction,
      },
    },
  };
}

/**
 * Resolve a política de conversação a partir do `guardrails` do agente,
 * garantindo que todos os agentes herdem os padrões recomendados mesmo sem configuração prévia.
 */
export function resolveAgentConversationPolicy(
  guardrails?: Record<string, unknown> | null,
): AgentConversationPolicy {
  const raw =
    guardrails?.conversation_policy ??
    guardrails?.conversationPolicy ??
    null;
  return normalizeConversationPolicyInput(raw, guardrails?.knowledgeBase ?? guardrails?.knowledge_base);
}

/**
 * Constrói o bloco explícito `KB_EMPTY` para o prompt de sistema quando a consulta à Base
 * de Conhecimento retorna vazia ou o agente não possui bases vinculadas.
 */
export function buildKbEmptyPromptSection(policy: AgentConversationPolicy): string {
  const fallbackMsg = policy.knowledgeBase.fallbackWhenMissing;
  return [
    "=== STATUS DA BASE DE CONHECIMENTO: [KB_EMPTY] ===",
    "FLAG DE SISTEMA: KB_EMPTY = TRUE (nenhum documento ou trecho correspondente foi retornado na Base de Conhecimento vinculada a este agente).",
    policy.knowledgeBase.strictGrounding
      ? `REGRA CRÍTICA ANTI-ALUCINAÇÃO (STRICT GROUNDING): NUNCA invente datas de inauguração, preços, valores de CDU/aluguel, índices contratuais (IGP-DI/IGP-M/IPCA), metragens, lojas, telefones ou regras que não constem explicitamente no contexto acima. Se a resposta depender de dados da base oficial, responda com transparência usando como referência: "${fallbackMsg}"`
      : `Atenção: não houve retorno da Base de Conhecimento para esta consulta. Evite afirmar detalhes específicos não confirmados no contexto acima.`,
    "==================================================",
  ].join("\n");
}

function normalizeMatchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsKeyword(normText: string, keywords: string[]): boolean {
  for (const rawKw of keywords) {
    const kw = normalizeMatchText(rawKw);
    if (!kw) continue;
    // Palavras muito curtas (<= 3 letras como "ok", "mix") exigem limite de palavra
    if (kw.length <= 3) {
      const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(kw)}(?:$|[^a-z0-9])`, "i");
      if (re.test(normText)) return true;
    } else if (normText.includes(kw)) {
      return true;
    }
  }
  return false;
}

const GENERIC_CONTACT_NAMES = new Set([
  "visitante",
  "visitante do site",
  "visitante site",
  "lead",
  "cliente",
  "usuario",
  "usuário",
  "contato",
  "anonimo",
  "anônimo",
  "sem nome",
]);

export function isGenericLeadName(name?: string | null): boolean {
  const clean = (name ?? "").trim();
  if (clean.length < 2) return true;
  const norm = normalizeMatchText(clean);
  if (GENERIC_CONTACT_NAMES.has(norm)) return true;
  if (/^site_[a-z0-9]+$/i.test(clean)) return true;
  if (/^\+?\d[\d\s()-]{6,}$/.test(clean)) return true;
  return false;
}

export interface LeadIdentityState {
  name: string | null;
  companyOrSegment: string | null;
  email: string | null;
}

export type ReplyLengthMode = "default" | "detailed" | "concise";

export type ReactivationTriggerCategory = "values" | "schedule" | "human" | "custom" | null;

export interface ConversationMessageTurn {
  role: "user" | "assistant" | string;
  content: string;
}

export interface TurnPolicyEvaluation {
  lengthMode: ReplyLengthMode;
  maxChars: number;
  isClosing: boolean;
  isFinancial: boolean;
  touchesGatedTopic: boolean;
  needsName: boolean;
  needsCompanyOrEmail: boolean;
  missingFields: Array<"nome" | "empresa ou segmento" | "e-mail">;
  /** O assistente já ofereceu agenda/horários anteriormente nesta conversa. */
  assistantPreviouslyOfferedScheduling: boolean;
  /** Quantas ofertas consecutivas de agenda ocorreram sem resposta sobre agenda. */
  consecutiveSchedulingOffersCount: number;
  /** O visitante ignorou a oferta anterior e iniciou outras perguntas/assuntos. */
  userShiftedTopicIgnoringOffer: boolean;
  /** O visitante acionou um gatilho de retomada (valores, agenda, falar com alguém ou personalizado). */
  reactivationTriggered: boolean;
  /** Categoria do gatilho acionado nesta mensagem, se houver. */
  matchedReactivationCategory: ReactivationTriggerCategory;
  /** Quando true, o runtime bloqueia oferta de agenda/horários neste turno. */
  suppressSchedulingOffer: boolean;
  /** Quando true, o visitante ignorou a pergunta anterior do bot e fez uma nova pergunta em outro tema. */
  ignoredPreviousQuestion: boolean;
}

// Palavras curtas de encerramento que só encerram se não vierem seguidas de nova pergunta/pedido
const SOFT_CLOSING_ONLY = new Set([
  "ok",
  "okay",
  "obrigado",
  "obrigada",
  "muito obrigado",
  "muito obrigada",
  "valeu",
  "tudo certo",
  "perfeito",
  "beleza",
  "entendi",
  "certo",
]);

const CONTINUATION_SIGNAL_RE =
  /\?|quero|gostaria|pode|poderia|qual|quais|como|onde|quando|quanto|valor|pre[cç]o|loja|hor[aá]rio|agendar|reuni[aã]o|detalhe|fale mais|email|e-mail|empresa/i;

export function detectClosingIntent(userMessage: string, policy: AgentConversationPolicy): boolean {
  const clean = userMessage.trim();
  if (!clean) return false;
  const norm = normalizeMatchText(clean);
  if (!containsKeyword(norm, policy.closingKeywords)) return false;

  // Se há sinal claro de continuação/pergunta, não encerra apenas por "ok" ou "obrigado"
  const hasExplicitClosing = policy.closingKeywords.some((rawKw) => {
    const kw = normalizeMatchText(rawKw);
    if (!kw || SOFT_CLOSING_ONLY.has(kw)) return false;
    return norm.includes(kw);
  });
  if (hasExplicitClosing && !clean.includes("?")) return true;

  if (CONTINUATION_SIGNAL_RE.test(clean)) return false;
  // Mensagens curtas de encerramento suave (ex.: "Ok, obrigado!", "Tudo certo, valeu")
  return norm.length <= 45;
}

const ASSISTANT_SCHEDULING_CONFIRMATION_RE =
  /\b(?:reuniao (?:foi )?(?:agendada|confirmada|cancelada)|convite enviado para|sua reuniao esta registrada)\b/i;

const ASSISTANT_SCHEDULING_OFFER_RE =
  /\b(?:reuniao comercial|agendar (?:uma |a |nossa )?reuniao|marcar (?:uma |a |nossa )?(?:reuniao|conversa|visita|call|videochamada)|opcoes de horario|horarios disponiveis|qual(?: dessas)? opcoes de horario|qual horario|melhor horario|funciona melhor para voce|fica melhor para voce|videochamada ou visita presencial|visita presencial ou videochamada)\b/i;

const DIRECT_SLOT_ANSWER_RE =
  /(?:\b(?:as|às)\s*\d{1,2}(?:h|:\d{2})\b|\b\d{1,2}h(?:\d{2})?\b|\b(?:opcao|opção)\s*[1-4]\b|\b(?:segunda|terca|terça|quarta|quinta|sexta|sabado|sábado|amanha|amanhã)\b.{0,24}\b(?:\d{1,2}|manha|manhã|tarde)\b)/i;

const SHORT_AFFIRMATIVE_RE =
  /^(?:sim|claro|pode ser|fechado|combinado|com certeza|vamos|perfeito|ok|tudo bem|esta correto|está correto|correto|quero|quero sim|pode agendar|pode marcar|videochamada|presencial|visita presencial)[!.,\s]*$/i;

const NEW_QUESTION_SIGNAL_RE =
  /\?|^(?:qual|quais|quanto|quantos|quantas|quando|onde|como|existe|existem|tem|ha|há|possui|ja|já|qual e|qual é|me diga|me informe|gostaria de saber|queria saber|pode informar|voces tem|vocês têm)\b/i;

function isAssistantSchedulingOffer(content: string): boolean {
  const norm = normalizeMatchText(content);
  if (!norm) return false;
  if (ASSISTANT_SCHEDULING_CONFIRMATION_RE.test(norm)) return false;
  return ASSISTANT_SCHEDULING_OFFER_RE.test(norm);
}

function isUserDirectlyAnsweringScheduling(
  userMessage: string,
  lastAssistantMessage: string | null,
): boolean {
  const clean = userMessage.trim();
  if (!clean) return false;
  const norm = normalizeMatchText(clean);

  // Escolha explícita de dia/horário ou opção numerada (ex.: "terça às 14h", "opção 2")
  if (DIRECT_SLOT_ANSWER_RE.test(clean) && !/\bfuncionamento\b|\babre\b|\bfecha\b|\bestacionamento\b/i.test(norm)) {
    return true;
  }

  if (!lastAssistantMessage) return false;
  const normLastAssistant = normalizeMatchText(lastAssistantMessage);
  const lastWasSchedulingOrInviteEmail =
    isAssistantSchedulingOffer(lastAssistantMessage) ||
    /\b(?:convite|enviar o convite|email esta correto|e-mail esta correto)\b/i.test(normLastAssistant);

  if (!lastWasSchedulingOrInviteEmail) return false;

  // Confirmação curta direta em resposta imediata à oferta de agenda / confirmação de e-mail
  if (SHORT_AFFIRMATIVE_RE.test(norm)) return true;

  // Fornecimento de e-mail logo após o bot pedir/confirmar e-mail do convite
  if (
    /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(clean) &&
    /\b(?:convite|e-?mail)\b/i.test(normLastAssistant)
  ) {
    return true;
  }

  return false;
}

function matchReactivationTrigger(
  normUserMsg: string,
  cfg: AgentIgnoredQuestionPolicy,
): { category: Exclude<ReactivationTriggerCategory, null>; keyword: string } | null {
  const groups: Array<{
    category: Exclude<ReactivationTriggerCategory, null>;
    list: string[];
  }> = [
    { category: "schedule", list: cfg.reactivationScheduleKeywords },
    { category: "values", list: cfg.reactivationValueKeywords },
    { category: "human", list: cfg.reactivationHumanKeywords },
    { category: "custom", list: cfg.customReactivationKeywords },
  ];

  for (const group of groups) {
    for (const rawKw of group.list) {
      if (containsKeyword(normUserMsg, [rawKw])) {
        return { category: group.category, keyword: rawKw };
      }
    }
  }
  return null;
}

export function formatReactivationTriggersSummary(cfg: AgentIgnoredQuestionPolicy): string {
  const parts: string[] = [];
  if (cfg.reactivationValueKeywords.length > 0) {
    parts.push(`valores/preços (${cfg.reactivationValueKeywords.slice(0, 5).join(", ")})`);
  }
  if (cfg.reactivationScheduleKeywords.length > 0) {
    parts.push(`agenda/reunião (${cfg.reactivationScheduleKeywords.slice(0, 5).join(", ")})`);
  }
  if (cfg.reactivationHumanKeywords.length > 0) {
    parts.push(`falar com alguém (${cfg.reactivationHumanKeywords.slice(0, 4).join(", ")})`);
  }
  if (cfg.customReactivationKeywords.length > 0) {
    parts.push(`gatilhos personalizados (${cfg.customReactivationKeywords.slice(0, 5).join(", ")})`);
  }
  return parts.length > 0
    ? parts.join("; ")
    : "valores/preços, agendamento/reunião ou solicitação para conversar com alguém";
}

/**
 * Gera texto claro em português resumindo a política anti-insistência configurada,
 * usado tanto na prévia do Admin (AgentEditor) quanto para inserção rápida nas instruções do agente.
 */
export function buildIgnoredQuestionInstructionBlock(cfg: AgentIgnoredQuestionPolicy): string {
  if (!cfg.enabled) {
    return "Política anti-insistência desativada: o agente segue normalmente as instruções principais.";
  }

  const triggersSummary = formatReactivationTriggersSummary(cfg);
  const modeLine =
    cfg.mode === "pause_until_trigger"
      ? "Se o visitante/lead ignorar uma oferta de agenda ou pergunta anterior e iniciar outras perguntas, PARE imediatamente de mencionar agenda/reunião ou repetir a pergunta ignorada. Responda apenas às novas dúvidas com cordialidade."
      : cfg.mode === "retry_once_then_pause"
        ? "Se o visitante/lead ignorar uma oferta de agenda, você pode fazer no máximo 1 lembrete breve e gentil; se ele continuar mudando de assunto, PARE de mencionar agenda/reunião e responda apenas às dúvidas dele."
        : "Se o visitante/lead ignorar uma pergunta ou oferta anterior e mudar de assunto, NUNCA repita a pergunta ignorada nem insista na agenda; conduza a conversa apenas sobre o novo assunto trazido por ele.";

  const lines = [
    "REGRA DE COMPORTAMENTO QUANDO O CLIENTE IGNORA UMA PERGUNTA (ANTI-INSISTÊNCIA):",
    `- ${modeLine}`,
  ];

  if (cfg.pauseSchedulingOnTopicShift) {
    lines.push(
      `- Só volte a falar de agenda, reunião ou horários disponíveis se o cliente acionar um destes gatilhos: ${triggersSummary}.`,
    );
  }
  if (cfg.avoidRepeatingIgnoredQuestions) {
    lines.push(
      `- Nunca encerre todas as mensagens repetindo a mesma pergunta que o cliente já deixou sem resposta.`,
    );
  }
  if (cfg.customInstruction.trim()) {
    lines.push(`- Orientação adicional do administrador: ${cfg.customInstruction.trim()}`);
  }

  return lines.join("\n");
}

function detectIgnoredQuestionState(opts: {
  policy: AgentConversationPolicy;
  userMessage: string;
  recentMessages?: ConversationMessageTurn[];
  isClosing: boolean;
}): {
  assistantPreviouslyOfferedScheduling: boolean;
  consecutiveSchedulingOffersCount: number;
  userShiftedTopicIgnoringOffer: boolean;
  reactivationTriggered: boolean;
  matchedReactivationCategory: ReactivationTriggerCategory;
  suppressSchedulingOffer: boolean;
  ignoredPreviousQuestion: boolean;
} {
  const cfg = opts.policy.ignoredQuestionPolicy;
  const empty = {
    assistantPreviouslyOfferedScheduling: false,
    consecutiveSchedulingOffersCount: 0,
    userShiftedTopicIgnoringOffer: false,
    reactivationTriggered: false,
    matchedReactivationCategory: null as ReactivationTriggerCategory,
    suppressSchedulingOffer: false,
    ignoredPreviousQuestion: false,
  };

  if (!cfg.enabled || opts.isClosing) return empty;
  const rawHistory = Array.isArray(opts.recentMessages) ? opts.recentMessages : [];
  if (rawHistory.length === 0) return empty;

  const normCurrent = normalizeMatchText(opts.userMessage);
  // Remove a mensagem atual caso o chamador já a tenha incluído ao final de recentMessages
  const priorMessages = [...rawHistory];
  const tail = priorMessages[priorMessages.length - 1];
  if (tail && tail.role === "user" && normalizeMatchText(tail.content) === normCurrent) {
    priorMessages.pop();
  }
  if (priorMessages.length === 0) return empty;

  // Considera janela recente de até 14 mensagens anteriores
  const windowMsgs = priorMessages.slice(-14);
  const lastAssistantMsg =
    [...windowMsgs].reverse().find((m) => m.role === "assistant")?.content ?? null;

  // Verifica se o visitante está acionando um gatilho explícito ou respondendo diretamente à agenda
  const matchedTrigger = matchReactivationTrigger(normCurrent, cfg);
  const directSchedulingAnswer = isUserDirectlyAnsweringScheduling(
    opts.userMessage,
    lastAssistantMsg,
  );
  const reactivationTriggered = Boolean(matchedTrigger || directSchedulingAnswer);
  const matchedReactivationCategory: ReactivationTriggerCategory = matchedTrigger
    ? matchedTrigger.category
    : directSchedulingAnswer
      ? "schedule"
      : null;

  // Inspeciona o histórico anterior para saber se o bot já ofereceu agenda e não foi confirmado
  let lastSchedulingOfferIdx = -1;
  for (let i = windowMsgs.length - 1; i >= 0; i--) {
    const m = windowMsgs[i];
    if (m.role === "assistant") {
      if (ASSISTANT_SCHEDULING_CONFIRMATION_RE.test(normalizeMatchText(m.content))) {
        // Reunião já foi confirmada/cancelada depois — reinicia contagem
        break;
      }
      if (isAssistantSchedulingOffer(m.content)) {
        lastSchedulingOfferIdx = i;
        break;
      }
    }
  }

  let consecutiveSchedulingOffersCount = 0;
  if (lastSchedulingOfferIdx !== -1) {
    // Conta ofertas de agenda desde a última vez em que o usuário demonstrou interesse explícito em agenda
    for (let i = lastSchedulingOfferIdx; i >= 0; i--) {
      const m = windowMsgs[i];
      if (m.role === "assistant") {
        if (ASSISTANT_SCHEDULING_CONFIRMATION_RE.test(normalizeMatchText(m.content))) break;
        if (isAssistantSchedulingOffer(m.content)) {
          consecutiveSchedulingOffersCount++;
        }
      } else if (m.role === "user") {
        const mNorm = normalizeMatchText(m.content);
        const userAskedSchedule = containsKeyword(mNorm, cfg.reactivationScheduleKeywords);
        if (userAskedSchedule) break;
      }
    }
    if (consecutiveSchedulingOffersCount === 0) consecutiveSchedulingOffersCount = 1;
  }

  const assistantPreviouslyOfferedScheduling = lastSchedulingOfferIdx !== -1;

  // Conta quantos turnos de usuário sem gatilho ocorreram após a última oferta de agenda (incluindo o turno atual)
  let nonTriggerUserTurnsSinceOffer = 0;
  if (assistantPreviouslyOfferedScheduling && !reactivationTriggered) {
    nonTriggerUserTurnsSinceOffer = 1; // turno atual
    for (let i = lastSchedulingOfferIdx + 1; i < windowMsgs.length; i++) {
      const m = windowMsgs[i];
      if (m.role === "user") {
        const mNorm = normalizeMatchText(m.content);
        if (!matchReactivationTrigger(mNorm, cfg)) {
          nonTriggerUserTurnsSinceOffer++;
        }
      }
    }
  }

  const looksLikeNewQuestionOrTopicShift =
    NEW_QUESTION_SIGNAL_RE.test(opts.userMessage.trim()) ||
    (!SHORT_AFFIRMATIVE_RE.test(normCurrent) && normCurrent.length >= 4);

  const userShiftedTopicIgnoringOffer =
    assistantPreviouslyOfferedScheduling &&
    !reactivationTriggered &&
    looksLikeNewQuestionOrTopicShift;

  let suppressSchedulingOffer = false;
  if (cfg.pauseSchedulingOnTopicShift && userShiftedTopicIgnoringOffer) {
    if (cfg.mode === "retry_once_then_pause") {
      // Permite 1 lembrete leve adicional e pausa a partir da 2ª tentativa ou 2ª mudança de assunto
      const retryThreshold = Math.max(2, cfg.maxConsecutiveOffers + 1);
      suppressSchedulingOffer =
        consecutiveSchedulingOffersCount >= retryThreshold || nonTriggerUserTurnsSinceOffer >= 2;
    } else {
      // pause_until_trigger e soft_contextual_nudge pausam assim que atinge maxConsecutiveOffers (padrão: 1)
      suppressSchedulingOffer =
        consecutiveSchedulingOffersCount >= Math.max(1, cfg.maxConsecutiveOffers);
    }
  }

  // Detecta também pergunta genérica ignorada no turno imediatamente anterior do assistente
  const lastAssistantAskedQuestion = Boolean(lastAssistantMsg && lastAssistantMsg.includes("?"));
  const ignoredPreviousQuestion =
    cfg.avoidRepeatingIgnoredQuestions &&
    lastAssistantAskedQuestion &&
    !reactivationTriggered &&
    NEW_QUESTION_SIGNAL_RE.test(opts.userMessage.trim()) &&
    !SHORT_AFFIRMATIVE_RE.test(normCurrent);

  return {
    assistantPreviouslyOfferedScheduling,
    consecutiveSchedulingOffersCount,
    userShiftedTopicIgnoringOffer,
    reactivationTriggered,
    matchedReactivationCategory,
    suppressSchedulingOffer,
    ignoredPreviousQuestion,
  };
}

export function evaluateTurnPolicy(opts: {
  policy: AgentConversationPolicy;
  userMessage: string;
  lead: LeadIdentityState;
  historyText?: string;
  recentMessages?: ConversationMessageTurn[];
}): TurnPolicyEvaluation {
  const { policy, userMessage, lead } = opts;
  const norm = normalizeMatchText(userMessage);

  let lengthMode: ReplyLengthMode = "default";
  let maxChars = policy.defaultMaxChars;
  if (containsKeyword(norm, policy.conciseKeywords)) {
    lengthMode = "concise";
    maxChars = policy.conciseMaxChars;
  } else if (containsKeyword(norm, policy.detailedKeywords)) {
    lengthMode = "detailed";
    maxChars = policy.detailedMaxChars;
  }

  const isClosing = detectClosingIntent(userMessage, policy);
  const isFinancial =
    policy.suggestMeetingOnFinancial && containsKeyword(norm, policy.financialKeywords);

  const combinedForTopic = opts.historyText ? `${norm} ${normalizeMatchText(opts.historyText)}` : norm;
  const touchesGatedTopic =
    policy.requireCompanySegmentAndEmail &&
    (containsKeyword(norm, policy.gatedTopicKeywords) ||
      (containsKeyword(combinedForTopic, policy.gatedTopicKeywords) && !isClosing));

  const hasName = !isGenericLeadName(lead.name);
  const hasCompany = Boolean(lead.companyOrSegment && lead.companyOrSegment.trim().length >= 2);
  const hasEmail = Boolean(lead.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email.trim()));

  const needsName = policy.requireNameOnFirstTurn && !hasName && !isClosing;
  const needsCompanyOrEmail =
    policy.requireCompanySegmentAndEmail && touchesGatedTopic && (!hasCompany || !hasEmail) && !isClosing;

  const missingFields: Array<"nome" | "empresa ou segmento" | "e-mail"> = [];
  if (needsName) missingFields.push("nome");
  if (needsCompanyOrEmail && !hasCompany) missingFields.push("empresa ou segmento");
  if (needsCompanyOrEmail && !hasEmail) missingFields.push("e-mail");

  const ignoredState = detectIgnoredQuestionState({
    policy,
    userMessage,
    recentMessages: opts.recentMessages,
    isClosing,
  });

  return {
    lengthMode,
    maxChars,
    isClosing,
    isFinancial,
    touchesGatedTopic,
    needsName,
    needsCompanyOrEmail,
    missingFields,
    ...ignoredState,
  };
}

/**
 * Gera o bloco de instruções determinísticas injetado no prompt do agente.
 */
export function buildConversationPolicyPromptSection(opts: {
  policy: AgentConversationPolicy;
  evaluation: TurnPolicyEvaluation;
  lead: LeadIdentityState;
  channel: "webchat" | "whatsapp" | "instagram";
  isFirstTurn: boolean;
}): string {
  const { policy, evaluation, lead, channel, isFirstTurn } = opts;
  const hasName = !isGenericLeadName(lead.name);
  const firstName = hasName ? lead.name!.trim().split(/\s+/)[0] : null;
  const lines: string[] = ["=== POLÍTICA OBRIGATÓRIA DE ATENDIMENTO E FORMATAÇÃO ==="];

  // 1. Identificação do cliente e qualificação antes de detalhes sobre lojas
  if (evaluation.needsName) {
    lines.push(
      `1. IDENTIFICAÇÃO OBRIGATÓRIA DO NOME: O cliente ainda NÃO informou o nome. ${
        isFirstTurn
          ? `Esta é a primeira interação: cumprimente com cordialidade (referência: "${policy.greetingPrompt}") e `
          : "Antes de prosseguir, "
      }pergunte o nome dele com gentileza e atenção.${
        evaluation.touchesGatedTopic
          ? " Como ele perguntou sobre lojas/unidades, NÃO forneça ainda detalhes sobre lojas — primeiro acolha o interesse e peça o nome dele (e informe que, para enviar os detalhes das lojas, também precisará da empresa ou segmento e e-mail)."
          : ""
      }`,
    );
  } else if (hasName && policy.alwaysAddressByName) {
    lines.push(
      `1. USO DO NOME DO CLIENTE: O cliente se chama **${firstName}** (nome completo: ${lead.name}). Use **${firstName}** naturalmente na resposta com respeito e atenção (NUNCA pergunte o nome novamente).`,
    );
  }

  if (!evaluation.needsName && evaluation.needsCompanyOrEmail) {
    const missingStr = evaluation.missingFields
      .filter((f) => f !== "nome")
      .join(" e ");
    lines.push(
      `2. QUALIFICAÇÃO ANTES DE DETALHAR LOJAS/UNIDADES: O cliente perguntou sobre lojas/espaços, mas ainda falta informar: **${missingStr}**. NÃO forneça detalhes ou lista de lojas ainda — chame ${firstName ? `**${firstName}**` : "o cliente"} pelo nome, demonstre atenção ao interesse e solicite gentilmente ${missingStr} para continuar com as informações personalizadas. Referência: "${policy.qualificationPrompt}"`,
    );
  } else if (hasName && (lead.companyOrSegment || lead.email)) {
    lines.push(
      `2. DADOS JÁ COLETADOS DO LEAD: ${[
        lead.name ? `Nome: ${lead.name}` : null,
        lead.companyOrSegment ? `Empresa/Segmento: ${lead.companyOrSegment}` : null,
        lead.email ? `E-mail: ${lead.email}` : null,
      ]
        .filter(Boolean)
        .join(" | ")}. Não peça novamente dados que já foram informados.`,
    );
  }

  // 3. Tamanho e objetividade
  const modeLabel =
    evaluation.lengthMode === "detailed"
      ? `DETALHADO (o cliente pediu mais detalhes — máximo rigoroso de ${evaluation.maxChars} caracteres)`
      : evaluation.lengthMode === "concise"
        ? `SUCINTO (o cliente pediu brevidade — máximo rigoroso de ${evaluation.maxChars} caracteres)`
        : `OBJETIVO PADRÃO (máximo rigoroso de ${evaluation.maxChars} caracteres — seja claro, respeitoso e atencioso, com texto curto e sem detalhamento excessivo)`;
  lines.push(`3. LIMITE DE TAMANHO: Modo ${modeLabel}. Nunca ultrapasse ${evaluation.maxChars} caracteres na resposta visível.`);

  // 3b. Qualificação obrigatória antes de oferecer reunião
  lines.push(
    `3b. QUALIFICAÇÃO ANTES DE OFERECER REUNIÃO (REGRA CRÍTICA): NUNCA ofereça reunião nem liste horários logo nas primeiras mensagens ou quando o lead apenas mencionar o segmento/negócio (ex.: "quero abrir uma cafeteria"). Primeiro cumprimente, apresente brevemente as características das lojas em texto curto (sem texto longo ou detalhado demais) e pergunte de forma natural (1 a 2 perguntas curtas por vez) para entender o real interesse e maturidade do lead: (1) dimensões/metragem desejada e preferência de posicionamento ou piso; (2) se já tem a empresa criada; (3) se já possui outras lojas ou se é a primeira; (4) se possui expectativa de valor/investimento da loja; (5) se já tem plano de negócio/planejamento estruturado e se é algo concreto ou ainda está apenas sondando. SOMENTE após confirmar interesse real e projeto concreto ofereça agendar uma reunião comercial. Se o lead estiver apenas sondando ou por curiosidade, tire as dúvidas com gentileza sem desperdiçar agenda.`,
  );

  // 3c. Proteção anti-insistência (quando o lead/visitante ignora pergunta ou oferta anterior)
  if (policy.ignoredQuestionPolicy.enabled) {
    const triggersSummary = formatReactivationTriggersSummary(policy.ignoredQuestionPolicy);
    if (evaluation.suppressSchedulingOffer) {
      lines.push(
        `3c. ⚠️ BLOQUEIO ATIVO ANTI-INSISTÊNCIA NA AGENDA (PRIORIDADE MÁXIMA NESTE TURNO): O cliente já recebeu uma oferta de agenda/reunião anteriormente, ignorou essa oferta e fez outra pergunta sobre um assunto diferente. PROIBIDO mencionar reunião, agenda, horários disponíveis, marcação ou perguntar "qual horário fica melhor" nesta resposta. Responda com simpatia e clareza SOMENTE à pergunta atual do cliente. Só volte a mencionar agenda/reunião em turnos futuros se o cliente acionar explicitamente um destes gatilhos: ${triggersSummary}.${
          policy.ignoredQuestionPolicy.customInstruction
            ? ` Orientação do administrador: ${policy.ignoredQuestionPolicy.customInstruction}`
            : ""
        }`,
      );
    } else if (evaluation.ignoredPreviousQuestion) {
      lines.push(
        `3c. ANTI-INSISTÊNCIA EM PERGUNTA IGNORADA: O cliente não respondeu à sua pergunta anterior e trouxe uma nova dúvida. Responda diretamente à nova dúvida com atenção e naturalidade, SEM cobrar nem repetir a pergunta ignorada. Não force agendamento/reunião neste turno a menos que o cliente acione gatilhos como: ${triggersSummary}.${
          policy.ignoredQuestionPolicy.customInstruction
            ? ` Orientação do administrador: ${policy.ignoredQuestionPolicy.customInstruction}`
            : ""
        }`,
      );
    } else {
      lines.push(
        `3c. COMPORTAMENTO ANTI-INSISTÊNCIA (PERGUNTAS IGNORADAS & AGENDA): ${buildIgnoredQuestionInstructionBlock(policy.ignoredQuestionPolicy).replace(/\n/g, " ")}`,
      );
    }
  }

  // 4. Financeiro / Negociação -> Qualificação antes de reunião
  if (evaluation.isFinancial) {
    lines.push(
      `4. ASSUNTO FINANCEIRO / CONDIÇÕES / NEGOCIAÇÃO: O cliente pediu informações sobre preços, valores, condições comerciais ou estratégia de negociação. Responda com respeito sem inventar valores fechados. Só ofereça agendar reunião se o lead já estiver qualificado com interesse concreto (empresa/experiência, planejamento, metragem/expectativa); caso ainda não tenha qualificado esses pontos, explique brevemente que os valores dependem da loja e faça 1 ou 2 perguntas de qualificação antes de sugerir reunião. Referência: "${policy.financialMeetingSuggestion}"`,
    );
  }

  // 5. Encerramento ou pergunta final obrigatória
  if (evaluation.isClosing) {
    lines.push(
      `5. ENCERRAMENTO CORDIAL${policy.requestRatingOnClose ? " + AVALIAÇÃO" : ""}: O cliente indicou que está encerrando a conversa. Encerre com respeito e simpatia${firstName ? `, agradecendo **${firstName}**` : ""}, SEM empurrar novas perguntas comerciais.${
        policy.requestRatingOnClose ? ` Solicite uma breve avaliação do atendimento: "${policy.closingRatingPrompt}"` : ""
      }`,
    );
  } else if (evaluation.suppressSchedulingOffer) {
    lines.push(
      policy.alwaysEndWithQuestion
        ? `5. CONTINUIDADE NATURAL SEM INSISTIR NA AGENDA: Se encerrar com uma pergunta curta, ela DEVE ser exclusivamente ligada à dúvida atual do cliente (ex.: se gostaria de saber algum outro detalhe sobre esse assunto ou sobre o empreendimento). NUNCA repita a pergunta sobre agenda, reunião ou horários que o cliente já ignorou.`
        : `5. RESPOSTA DIRETA SEM INSISTÊNCIA: Responda apenas à dúvida atual do cliente de forma cordial e objetiva, sem repetir perguntas anteriores nem insistir em agenda/reunião.`,
    );
  } else if (policy.alwaysEndWithQuestion) {
    lines.push(
      `5. CONTINUIDADE OBRIGATÓRIA: SEMPRE termine a mensagem com 1 pergunta curta, respeitosa e natural relacionada ao assunto atual para o cliente continuar a conversa (sem repetir perguntas já ignoradas pelo cliente).`,
    );
  }

  // 6. Formatação limpa (sem asteriscos feios nem marcadores proprietários inventados no chat web)
  if (channel === "webchat") {
    lines.push(
      `6. FORMATAÇÃO DO CHAT WEB: Escreva em parágrafos curtos e agradáveis. Use **palavra-chave** apenas nos termos mais importantes (o chat renderiza esses destaques em azul sem mostrar asteriscos) e no nome do cliente (renderizado em negrito). Quando listar 2 ou mais opções, use tópicos iniciados por "• " (um por linha). NUNCA use títulos markdown (###), asteriscos soltos nem marcadores inventados como [[azul]], [[negrito]] ou tags HTML.`,
    );
  } else if (channel === "whatsapp") {
    lines.push(
      `6. FORMATAÇÃO WHATSAPP: Use parágrafos curtos, tópicos com "• " quando houver várias opções e apenas asterisco simples (*termo*) para destaques (nunca asterisco duplo ** nem marcadores inventados).`,
    );
  }

  // 7. Tag oculta para captura automática no CRM/Inbox
  lines.push(
    `7. REGISTRO SILENCIOSO DE DADOS NO CRM: Sempre que o cliente informar ou confirmar o nome, empresa/segmento ou e-mail nesta mensagem, inclua ao final da resposta a tag oculta exatamente no formato [[LEAD_INFO:Nome|Empresa ou Segmento|email@dominio.com]] (deixe vazio apenas os campos ainda não informados, ex.: [[LEAD_INFO:Carlos||]]). Essa tag é removida automaticamente antes de chegar ao cliente e serve para identificar o lead no Inbox.`,
  );

  lines.push("=======================================================");
  return lines.join("\n");
}

/**
 * Extrai e remove a tag oculta [[LEAD_INFO:nome|empresa|email]] da resposta do LLM.
 */
export function extractLeadInfoTag(text: string): {
  cleanText: string;
  extracted: Partial<LeadIdentityState>;
} {
  const extracted: Partial<LeadIdentityState> = {};
  const cleanText = (text || "")
    .replace(/\[\[LEAD_INFO:([^\]]*)\]\]/gi, (_m, inner: string) => {
      const parts = inner.split("|").map((p) => p.trim());
      if (parts[0] && !isGenericLeadName(parts[0])) {
        extracted.name = parts[0].slice(0, 80);
      }
      if (parts[1] && parts[1].length >= 2 && !/^(n\/a|none|null|-|nao informado|não informado)$/i.test(parts[1])) {
        extracted.companyOrSegment = parts[1].slice(0, 120);
      }
      if (parts[2] && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parts[2])) {
        extracted.email = parts[2].toLowerCase().slice(0, 120);
      }
      return "";
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { cleanText, extracted };
}

const NOT_A_NAME_RE =
  /^(oi|ola|olá|opa|bom dia|boa tarde|boa noite|ok|sim|nao|não|obrigado|obrigada|valeu|tchau|quero|gostaria|preciso|lojas?|quiosques?|valores?|pre[cç]os?|hor[aá]rio|endere[cç]o|tudo bem|td bem)$/i;

/**
 * Extração determinística (zero custo de tokens) de e-mail, nome e empresa/segmento
 * diretamente da mensagem do visitante, complementando a tag [[LEAD_INFO:...]].
 */
export function extractLeadDetailsFromUserMessage(opts: {
  userMessage: string;
  lastAssistantMessage?: string | null;
  currentLead: LeadIdentityState;
}): Partial<LeadIdentityState> {
  const { userMessage, lastAssistantMessage, currentLead } = opts;
  const text = userMessage.trim();
  const out: Partial<LeadIdentityState> = {};
  if (!text) return out;

  // 1. E-mail (sempre seguro extrair por regex)
  const emailMatch = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (emailMatch && !currentLead.email) {
    out.email = emailMatch[0].toLowerCase();
  }

  // 2. Nome explícito ("meu nome é ...", "me chamo ...", "sou o/a ...", "aqui é ...")
  if (isGenericLeadName(currentLead.name)) {
    const explicitName = text.match(
      /(?:meu nome [eé]|me chamo|sou (?:o |a )?|aqui [eé] (?:o |a )?|pode me chamar de)\s+([A-ZÀ-Ýa-zà-ÿ]{2,}(?:\s+[A-ZÀ-Ýa-zà-ÿ]{2,}){0,2})/i,
    );
    if (explicitName?.[1]) {
      const candidate = explicitName[1]
        .replace(/\b(e|da|do|de|tenho|trabalho|sou|meu|minha|email|e-mail|empresa|loja)\b.*$/i, "")
        .trim();
      if (candidate.length >= 2 && !NOT_A_NAME_RE.test(candidate)) {
        out.name = candidate
          .split(/\s+/)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
          .join(" ");
      }
    } else if (
      lastAssistantMessage &&
      /como posso te chamar|qual (?:[eé] )?(?:o )?seu nome|como voc[eê] se chama|informar seu nome|me diga seu nome/i.test(
        lastAssistantMessage,
      )
    ) {
      // Se o bot acabou de perguntar o nome e o usuário respondeu curto (1-3 palavras alfabéticas)
      const cleanedReply = text
        .replace(/^(oi|ol[aá]|bom dia|boa tarde|boa noite)[,!.\s-]*/i, "")
        .replace(/[!.?,]+$/g, "")
        .trim();
      const words = cleanedReply.split(/\s+/).filter(Boolean);
      if (
        words.length >= 1 &&
        words.length <= 3 &&
        words.every((w) => /^[A-ZÀ-Ýa-zà-ÿ'-]{2,}$/.test(w)) &&
        !NOT_A_NAME_RE.test(cleanedReply)
      ) {
        out.name = words
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
          .join(" ");
      }
    }
  }

  // 3. Empresa ou segmento explícito
  if (!currentLead.companyOrSegment) {
    const compMatch = text.match(
      /(?:empresa|marca|loja|neg[oó]cio|segmento|ramo|atuação|atuacao)\s*(?:[eé]|:|-|de|da|do)?\s*([A-ZÀ-Ýa-zà-ÿ0-9&.\- ]{2,60})/i,
    );
    if (compMatch?.[1]) {
      const cleaned = compMatch[1]
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "")
        .replace(/\b(e\s+)?(meu\s+)?(e-?mail|contato|telefone|whatsapp).*$/i, "")
        .replace(/[,;.\s-]+$/g, "")
        .trim();
      if (cleaned.length >= 2 && !/^(dispon[ií]ve|abert|aqui|essa|esse|uma|um)$/i.test(cleaned)) {
        out.companyOrSegment = cleaned;
      }
    }
  }

  return out;
}

/**
 * Extrai a última pergunta final de uma resposta (seja último parágrafo ou última frase terminada em `?`).
 */
function splitTrailingQuestion(clean: string, maxChars: number): { body: string; question: string } | null {
  const maxQuestionLen = Math.floor(maxChars * 0.4);

  // Caso 1: último parágrafo inteiro termina com "?"
  const paragraphs = clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length > 1) {
    const lastParagraph = paragraphs[paragraphs.length - 1];
    if (lastParagraph.endsWith("?") && lastParagraph.length <= maxQuestionLen) {
      return {
        body: paragraphs.slice(0, -1).join("\n\n"),
        question: lastParagraph,
      };
    }
  }

  // Caso 2: última frase (mesmo colada no mesmo parágrafo) termina com "?"
  if (clean.endsWith("?")) {
    const lastBreak = Math.max(
      clean.lastIndexOf(". ", clean.length - 2),
      clean.lastIndexOf("! ", clean.length - 2),
      clean.lastIndexOf("\n", clean.length - 2),
    );
    if (lastBreak > 0) {
      const candidateQuestion = clean.slice(lastBreak + 1).trim();
      const candidateBody = clean.slice(0, lastBreak + 1).trim();
      if (
        candidateQuestion.endsWith("?") &&
        candidateQuestion.length >= 8 &&
        candidateQuestion.length <= maxQuestionLen &&
        candidateBody.length >= 40
      ) {
        return { body: candidateBody, question: candidateQuestion };
      }
    }
  }

  return null;
}

/**
 * Garante o teto de caracteres de forma determinística no servidor, sem quebrar palavras,
 * sem deixar marcações `**` abertas e preservando a pergunta final sempre que houver.
 */
export function enforceCharacterBudget(text: string, maxChars: number): string {
  const clean = (text || "").trim();
  if (clean.length <= maxChars) return clean;

  const trailing = splitTrailingQuestion(clean, maxChars);
  if (trailing) {
    const separator = "\n\n";
    const bodyBudget = maxChars - trailing.question.length - separator.length;
    if (bodyBudget >= 100) {
      const trimmedBody = trimAtNaturalBoundary(trailing.body, bodyBudget);
      const combined = balanceBoldMarkers(`${trimmedBody}${separator}${trailing.question}`);
      if (combined.length <= maxChars) return combined;
    }
  }

  const trimmed = balanceBoldMarkers(trimAtNaturalBoundary(clean, maxChars));
  return trimmed.length <= maxChars ? trimmed : trimmed.slice(0, maxChars).trim();
}

function trimAtNaturalBoundary(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars - 1);
  // Tenta cortar na última quebra de frase (. ! ? ou quebra de linha) após 55% do limite
  const minCut = Math.floor(maxChars * 0.55);
  const lastSentence = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
    slice.lastIndexOf("\n"),
  );
  if (lastSentence >= minCut) {
    return slice.slice(0, lastSentence + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace >= minCut ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,;:\s-]+$/, "")}…`;
}

function balanceBoldMarkers(text: string): string {
  const count = (text.match(/\*\*/g) ?? []).length;
  if (count % 2 === 1) {
    const idx = text.lastIndexOf("**");
    return `${text.slice(0, idx)}${text.slice(idx + 2)}`;
  }
  return text;
}
