/**
 * Política configurável de conversação, qualificação de leads, controle de tamanho
 * de mensagens, encerramento com avaliação e sugestão de reunião para agentes de IA.
 *
 * Módulo puro (sem "server-only") para reuso no cliente (AgentEditor), runtime e testes.
 */

export interface AgentConversationPolicy {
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
  /** Texto orientador para o pedido de avaliação no encerramento. */
  closingRatingPrompt: string;
  /** Sugerir reunião automaticamente para dúvidas financeiras / preços / negociação. */
  suggestMeetingOnFinancial: boolean;
  /** Palavras/frases financeiras, de preço, condições ou estratégia de negociação. */
  financialKeywords: string[];
  /** Texto orientador da sugestão de reunião comercial. */
  financialMeetingSuggestion: string;
  /** Palavras-chave extras destacadas em azul nas mensagens do chat web. */
  highlightKeywords: string[];
}

export const DEFAULT_CONVERSATION_POLICY: AgentConversationPolicy = {
  requireNameOnFirstTurn: true,
  alwaysAddressByName: true,
  requireCompanySegmentAndEmail: true,
  gatedTopicKeywords: [
    "loja",
    "lojas",
    "quiosque",
    "quiosques",
    "espaço comercial",
    "espaco comercial",
    "disponíveis",
    "disponiveis",
    "locação",
    "locacao",
    "alugar",
    "abrir loja",
    "ponto comercial",
    "unidade",
    "unidades",
    "metragem",
    "mix",
  ],
  defaultMaxChars: 600,
  detailedMaxChars: 1200,
  conciseMaxChars: 400,
  detailedKeywords: [
    "me dê mais detalhes",
    "me de mais detalhes",
    "mais detalhes",
    "detalhada",
    "detalhado",
    "me fale mais",
    "fale mais sobre",
    "explique melhor",
    "aprofunde",
    "mais informações",
    "mais informacoes",
  ],
  conciseKeywords: [
    "seja sucinto",
    "sucinto",
    "sucinta",
    "resumo",
    "resumido",
    "resumida",
    "mais curto",
    "curto",
    "breve",
    "direto ao ponto",
  ],
  alwaysEndWithQuestion: true,
  closingKeywords: [
    "ok",
    "era somente isso",
    "era só isso",
    "era so isso",
    "somente isso",
    "só isso",
    "so isso",
    "nada mais",
    "obrigado",
    "obrigada",
    "muito obrigado",
    "muito obrigada",
    "valeu",
    "tudo certo",
    "já me ajudou",
    "ja me ajudou",
    "encerrar",
    "finalizar",
    "tchau",
    "até mais",
    "ate mais",
  ],
  requestRatingOnClose: true,
  closingRatingPrompt:
    "Gostaria de lhe pedir sua contribuição para nossa avaliação de atendimento. De 1 a 5 estrelas, como você avalia a nossa conversa de hoje? Sua opinião faz toda a diferença para continuarmos melhorando!",
  suggestMeetingOnFinancial: true,
  financialKeywords: [
    "preço",
    "preco",
    "preços",
    "precos",
    "valor",
    "valores",
    "quanto custa",
    "aluguel",
    "condições",
    "condicoes",
    "condição",
    "condicao",
    "financeiro",
    "financeira",
    "investimento",
    "tabela",
    "luvas",
    "condomínio",
    "condominio",
    "desconto",
    "negociação",
    "negociacao",
    "estratégia",
    "estrategia",
    "proposta",
    "orçamento",
    "orcamento",
    "contrato comercial",
  ],
  financialMeetingSuggestion:
    "Os valores e condições comerciais variam conforme a metragem, o piso e o posicionamento da loja. Para entendermos o melhor formato para você e verificarmos se faz sentido avançar para uma reunião comercial, me conta um pouco mais sobre o seu projeto?",
  highlightKeywords: [],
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

/**
 * Resolve a política de conversação a partir do `guardrails` do agente,
 * garantindo que todos os agentes herdem os padrões recomendados mesmo sem configuração prévia.
 */
export function resolveAgentConversationPolicy(
  guardrails?: Record<string, unknown> | null,
): AgentConversationPolicy {
  const raw = (guardrails?.conversation_policy ??
    guardrails?.conversationPolicy ??
    null) as Partial<AgentConversationPolicy> | null;

  if (!raw || typeof raw !== "object") {
    return {
      ...DEFAULT_CONVERSATION_POLICY,
      gatedTopicKeywords: [...DEFAULT_CONVERSATION_POLICY.gatedTopicKeywords],
      detailedKeywords: [...DEFAULT_CONVERSATION_POLICY.detailedKeywords],
      conciseKeywords: [...DEFAULT_CONVERSATION_POLICY.conciseKeywords],
      closingKeywords: [...DEFAULT_CONVERSATION_POLICY.closingKeywords],
      financialKeywords: [...DEFAULT_CONVERSATION_POLICY.financialKeywords],
      highlightKeywords: [...DEFAULT_CONVERSATION_POLICY.highlightKeywords],
    };
  }

  return {
    requireNameOnFirstTurn:
      typeof raw.requireNameOnFirstTurn === "boolean"
        ? raw.requireNameOnFirstTurn
        : DEFAULT_CONVERSATION_POLICY.requireNameOnFirstTurn,
    alwaysAddressByName:
      typeof raw.alwaysAddressByName === "boolean"
        ? raw.alwaysAddressByName
        : DEFAULT_CONVERSATION_POLICY.alwaysAddressByName,
    requireCompanySegmentAndEmail:
      typeof raw.requireCompanySegmentAndEmail === "boolean"
        ? raw.requireCompanySegmentAndEmail
        : DEFAULT_CONVERSATION_POLICY.requireCompanySegmentAndEmail,
    gatedTopicKeywords: sanitizeKeywordList(
      raw.gatedTopicKeywords,
      DEFAULT_CONVERSATION_POLICY.gatedTopicKeywords,
    ),
    defaultMaxChars: clampNumber(raw.defaultMaxChars, DEFAULT_CONVERSATION_POLICY.defaultMaxChars, 200, 1500),
    detailedMaxChars: clampNumber(raw.detailedMaxChars, DEFAULT_CONVERSATION_POLICY.detailedMaxChars, 400, 2400),
    conciseMaxChars: clampNumber(raw.conciseMaxChars, DEFAULT_CONVERSATION_POLICY.conciseMaxChars, 150, 800),
    detailedKeywords: sanitizeKeywordList(raw.detailedKeywords, DEFAULT_CONVERSATION_POLICY.detailedKeywords),
    conciseKeywords: sanitizeKeywordList(raw.conciseKeywords, DEFAULT_CONVERSATION_POLICY.conciseKeywords),
    alwaysEndWithQuestion:
      typeof raw.alwaysEndWithQuestion === "boolean"
        ? raw.alwaysEndWithQuestion
        : DEFAULT_CONVERSATION_POLICY.alwaysEndWithQuestion,
    closingKeywords: sanitizeKeywordList(raw.closingKeywords, DEFAULT_CONVERSATION_POLICY.closingKeywords),
    requestRatingOnClose:
      typeof raw.requestRatingOnClose === "boolean"
        ? raw.requestRatingOnClose
        : DEFAULT_CONVERSATION_POLICY.requestRatingOnClose,
    closingRatingPrompt:
      typeof raw.closingRatingPrompt === "string" && raw.closingRatingPrompt.trim()
        ? raw.closingRatingPrompt.trim()
        : DEFAULT_CONVERSATION_POLICY.closingRatingPrompt,
    suggestMeetingOnFinancial:
      typeof raw.suggestMeetingOnFinancial === "boolean"
        ? raw.suggestMeetingOnFinancial
        : DEFAULT_CONVERSATION_POLICY.suggestMeetingOnFinancial,
    financialKeywords: sanitizeKeywordList(raw.financialKeywords, DEFAULT_CONVERSATION_POLICY.financialKeywords),
    financialMeetingSuggestion:
      typeof raw.financialMeetingSuggestion === "string" && raw.financialMeetingSuggestion.trim()
        ? raw.financialMeetingSuggestion.trim()
        : DEFAULT_CONVERSATION_POLICY.financialMeetingSuggestion,
    highlightKeywords: sanitizeOptionalKeywordList(raw.highlightKeywords),
  };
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

export interface TurnPolicyEvaluation {
  lengthMode: ReplyLengthMode;
  maxChars: number;
  isClosing: boolean;
  isFinancial: boolean;
  touchesGatedTopic: boolean;
  needsName: boolean;
  needsCompanyOrEmail: boolean;
  missingFields: Array<"nome" | "empresa ou segmento" | "e-mail">;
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

export function evaluateTurnPolicy(opts: {
  policy: AgentConversationPolicy;
  userMessage: string;
  lead: LeadIdentityState;
  historyText?: string;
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

  return {
    lengthMode,
    maxChars,
    isClosing,
    isFinancial,
    touchesGatedTopic,
    needsName,
    needsCompanyOrEmail,
    missingFields,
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
        isFirstTurn ? "Esta é a primeira interação: cumprimente com cordialidade e " : "Antes de prosseguir, "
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
      `2. QUALIFICAÇÃO ANTES DE DETALHAR LOJAS/UNIDADES: O cliente perguntou sobre lojas/espaços, mas ainda falta informar: **${missingStr}**. NÃO forneça detalhes ou lista de lojas ainda — chame ${firstName ? `**${firstName}**` : "o cliente"} pelo nome, demonstre atenção ao interesse e solicite gentilmente ${missingStr} para continuar com as informações personalizadas.`,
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
  } else if (policy.alwaysEndWithQuestion) {
    lines.push(
      `5. CONTINUIDADE OBRIGATÓRIA: SEMPRE termine a mensagem com 1 pergunta curta, respeitosa e natural para o cliente continuar a conversa.`,
    );
  }

  // 6. Formatação limpa (sem asteriscos feios no chat web)
  if (channel === "webchat") {
    lines.push(
      `6. FORMATAÇÃO DO CHAT WEB: Escreva em parágrafos curtos e agradáveis. Use **palavra-chave** apenas nos termos mais importantes (o chat renderiza esses destaques em azul sem mostrar asteriscos) e no nome do cliente (renderizado em negrito). Quando listar 2 ou mais opções, use tópicos iniciados por "• " (um por linha). NUNCA use títulos markdown (###) nem asteriscos soltos.`,
    );
  } else if (channel === "whatsapp") {
    lines.push(
      `6. FORMATAÇÃO WHATSAPP: Use parágrafos curtos, tópicos com "• " quando houver várias opções e apenas asterisco simples (*termo*) para destaques (nunca asterisco duplo **).`,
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
 * Garante o teto de caracteres sem quebrar palavras ou deixar marcações `**` abertas.
 */
export function enforceCharacterBudget(text: string, maxChars: number): string {
  const clean = (text || "").trim();
  if (clean.length <= maxChars) return clean;

  // Tenta preservar a pergunta final se ela couber junto com o início resumido
  const paragraphs = clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const lastParagraph = paragraphs.length > 1 ? paragraphs[paragraphs.length - 1] : "";
  const hasClosingQuestion = lastParagraph.endsWith("?") && lastParagraph.length <= Math.floor(maxChars * 0.35);

  if (hasClosingQuestion) {
    const bodyBudget = maxChars - lastParagraph.length - 2;
    if (bodyBudget >= 120) {
      const bodyJoined = paragraphs.slice(0, -1).join("\n\n");
      const trimmedBody = trimAtNaturalBoundary(bodyJoined, bodyBudget);
      return balanceBoldMarkers(`${trimmedBody}\n\n${lastParagraph}`);
    }
  }

  return balanceBoldMarkers(trimAtNaturalBoundary(clean, maxChars));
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
