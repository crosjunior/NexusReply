import { AREA_META, SERVICE_AREAS, type ServiceArea } from "@/lib/crm/areas";
import {
  AGENT_CHANNEL_LABELS,
  AGENT_CHANNELS,
  type AgentChannel,
  type AgentPapel,
} from "./types";

export const TONE_OF_VOICE_OPTIONS = [
  { value: "consultative", label: "Consultivo e Profissional" },
  { value: "friendly", label: "Amigável, Empático e Descontraído" },
  { value: "direct", label: "Objetivo, Rápido e Direto" },
  { value: "formal", label: "Corporativo e Formal" },
  { value: "persuasive", label: "Vendedor e Persuasivo" },
] as const;

export type ToneOfVoiceValue = (typeof TONE_OF_VOICE_OPTIONS)[number]["value"];

export const TONE_OF_VOICE_LABELS: Record<ToneOfVoiceValue, string> = {
  consultative: "Consultivo e Profissional",
  friendly: "Amigável, Empático e Descontraído",
  direct: "Objetivo, Rápido e Direto",
  formal: "Corporativo e Formal",
  persuasive: "Vendedor e Persuasivo",
};

export const AGENT_PAPEL_LABELS: Record<AgentPapel, string> = {
  especialista_intencao: "Especialista / Atendimento por Área",
  atendimento_unidade: "Atendimento por Unidade / Empreendimento",
  orquestrador: "Orquestrador (Triagem e Roteamento)",
};

export type AgentConsistencyFieldKey =
  | "name"
  | "role"
  | "target_audience"
  | "tone_of_voice"
  | "papel"
  | "areas"
  | "channels"
  | "handoff_keywords"
  | "kb_strict_grounding"
  | "kb_fallback_when_missing"
  | "require_name_on_first_turn"
  | "always_address_by_name"
  | "require_company_segment_and_email"
  | "default_max_chars"
  | "detailed_max_chars"
  | "concise_max_chars"
  | "always_end_with_question"
  | "request_rating_on_close"
  | "suggest_meeting_on_financial"
  | "pause_scheduling_on_topic_shift";

export const CONSISTENCY_FIELD_LABELS: Record<AgentConsistencyFieldKey, string> = {
  name: "Nome do Agente",
  role: "Papel / Especialidade",
  target_audience: "Público-Alvo",
  tone_of_voice: "Tom de Voz",
  papel: "Tipo do Agente",
  areas: "Áreas de Atuação",
  channels: "Canais Ativos",
  handoff_keywords: "Palavras-chave de Handoff",
  kb_strict_grounding: "Modo anti-alucinação rigoroso (KB_EMPTY)",
  kb_fallback_when_missing: "Mensagem padrão quando não constar na base",
  require_name_on_first_turn: "Perguntar o nome na 1ª interação",
  always_address_by_name: "Usar o nome do cliente nas respostas",
  require_company_segment_and_email: "Exigir empresa/segmento e e-mail",
  default_max_chars: "Limite padrão (caracteres)",
  detailed_max_chars: "Modo detalhado (caracteres)",
  concise_max_chars: "Modo sucinto (caracteres)",
  always_end_with_question: "Sempre encerrar com uma pergunta",
  request_rating_on_close: "Solicitar avaliação ao encerrar",
  suggest_meeting_on_financial: "Sugerir reunião em temas financeiros",
  pause_scheduling_on_topic_shift: "Pausar oferta de agenda quando o cliente mudar de assunto",
};

const VALID_FIELD_KEYS = new Set<string>(Object.keys(CONSISTENCY_FIELD_LABELS));

const MERGEABLE_FIELDS = new Set<AgentConsistencyFieldKey>([
  "name",
  "role",
  "target_audience",
  "tone_of_voice",
  "areas",
  "channels",
  "handoff_keywords",
  "kb_fallback_when_missing",
]);

export interface AgentConsistencyInput {
  isDefaultOrchestrator?: boolean;
  name: string;
  role: string;
  targetAudience: string;
  toneOfVoice: string;
  papel: AgentPapel;
  areas: ServiceArea[];
  channels: string[];
  handoffKeywords: string[];
  instructions: string;
  policy: {
    kbStrictGrounding: boolean;
    kbFallbackWhenMissing: string;
    requireNameOnFirstTurn: boolean;
    alwaysAddressByName: boolean;
    requireCompanySegmentAndEmail: boolean;
    defaultMaxChars: number;
    detailedMaxChars: number;
    conciseMaxChars: number;
    alwaysEndWithQuestion: boolean;
    requestRatingOnClose: boolean;
    suggestMeetingOnFinancial: boolean;
    pauseSchedulingOnTopicShift?: boolean;
  };
}

export type DivergenceFieldValue = string | string[] | boolean | number | null;

export interface AgentDivergence {
  id: string;
  fieldKey: AgentConsistencyFieldKey;
  fieldLabel: string;
  fieldValueDisplay: string;
  promptExcerpt: string;
  promptValueDisplay: string;
  reason: string;
  canUsePrompt: boolean;
  canMerge: boolean;
  suggestedFieldValueFromPrompt: DivergenceFieldValue;
  suggestedMergedFieldValue: DivergenceFieldValue;
}

export type DivergenceResolutionChoice = "keep_field" | "use_prompt" | "merge";

export function formatFieldValueForDisplay(
  fieldKey: AgentConsistencyFieldKey,
  input: AgentConsistencyInput,
): string {
  switch (fieldKey) {
    case "name":
      return input.name || "(vazio)";
    case "role":
      return input.role || "(vazio)";
    case "target_audience":
      return input.targetAudience || "(vazio)";
    case "tone_of_voice":
      return TONE_OF_VOICE_LABELS[input.toneOfVoice as ToneOfVoiceValue] ?? input.toneOfVoice;
    case "papel":
      return AGENT_PAPEL_LABELS[input.papel] ?? input.papel;
    case "areas":
      return input.areas.map((a) => AREA_META[a]?.label ?? a).join(", ");
    case "channels":
      return input.channels
        .map((c) => AGENT_CHANNEL_LABELS[c as AgentChannel] ?? (c === "site" ? "Chatbot do Site" : c))
        .join(", ");
    case "handoff_keywords":
      return input.handoffKeywords.length > 0 ? input.handoffKeywords.join(", ") : "(nenhuma)";
    case "kb_strict_grounding":
      return input.policy.kbStrictGrounding ? "Ativado" : "Desativado";
    case "kb_fallback_when_missing":
      return input.policy.kbFallbackWhenMissing || "(vazio)";
    case "require_name_on_first_turn":
      return input.policy.requireNameOnFirstTurn ? "Ativado (Sim)" : "Desativado (Não)";
    case "always_address_by_name":
      return input.policy.alwaysAddressByName ? "Ativado (Sim)" : "Desativado (Não)";
    case "require_company_segment_and_email":
      return input.policy.requireCompanySegmentAndEmail ? "Ativado (Sim)" : "Desativado (Não)";
    case "default_max_chars":
      return `${input.policy.defaultMaxChars} caracteres`;
    case "detailed_max_chars":
      return `${input.policy.detailedMaxChars} caracteres`;
    case "concise_max_chars":
      return `${input.policy.conciseMaxChars} caracteres`;
    case "always_end_with_question":
      return input.policy.alwaysEndWithQuestion ? "Ativado (Sim)" : "Desativado (Não)";
    case "request_rating_on_close":
      return input.policy.requestRatingOnClose ? "Ativado (Sim)" : "Desativado (Não)";
    case "suggest_meeting_on_financial":
      return input.policy.suggestMeetingOnFinancial ? "Ativado (Sim)" : "Desativado (Não)";
    case "pause_scheduling_on_topic_shift":
      return input.policy.pauseSchedulingOnTopicShift !== false ? "Ativado (Sim)" : "Desativado (Não)";
  }
}

export function coerceFieldValue(
  fieldKey: AgentConsistencyFieldKey,
  raw: unknown,
): DivergenceFieldValue {
  if (raw === null || raw === undefined) return null;

  switch (fieldKey) {
    case "name":
    case "role":
    case "target_audience":
    case "kb_fallback_when_missing": {
      const s = String(raw).trim();
      return s.length > 0 ? s : null;
    }

    case "tone_of_voice": {
      const s = String(raw).trim().toLowerCase();
      const valid = TONE_OF_VOICE_OPTIONS.map((o) => o.value) as readonly string[];
      if (valid.includes(s)) return s;
      if (/amig|emp[aá]t|descontra|acolhed|caloros|simpat/.test(s)) return "friendly";
      if (/objetiv|r[aá]pid|diret|curt|sucint/.test(s)) return "direct";
      if (/formal|corporativ|s[eé]ri|institucional/.test(s)) return "formal";
      if (/vended|persuas|comercial|agressiv|provocativ|convinc/.test(s)) return "persuasive";
      if (/consult|profissional|estrat[eé]g|especialist/.test(s)) return "consultative";
      return null;
    }

    case "papel": {
      const s = String(raw).trim().toLowerCase();
      if (s === "orquestrador" || /orquestr|triag|roteam/.test(s)) return "orquestrador";
      if (s === "atendimento_unidade" || /unidade|empreendimento|shopping|loja/.test(s)) {
        return "atendimento_unidade";
      }
      if (s === "especialista_intencao" || /especialist|inten[cç][aã]o|[aá]rea/.test(s)) {
        return "especialista_intencao";
      }
      return null;
    }

    case "areas": {
      const arr = Array.isArray(raw) ? raw : String(raw).split(/[,;|]/);
      const valid = new Set<string>(SERVICE_AREAS);
      const mapped: ServiceArea[] = [];
      for (const item of arr) {
        const s = String(item ?? "").trim().toLowerCase();
        if (!s) continue;
        let area: ServiceArea | null = null;
        if (valid.has(s)) area = s as ServiceArea;
        else if (/comerc|vend|expans|loca[cç]|lead/.test(s)) area = "commercial";
        else if (/b2b|relacion|p[oó]s[- ]?venda|suport|parceir|lojist/.test(s)) area = "relationship";
        else if (/visit|p[uú]blic|consumidor|geral|d[uú]vid/.test(s)) area = "public";
        if (area && !mapped.includes(area)) mapped.push(area);
      }
      return mapped.length > 0 ? mapped : null;
    }

    case "channels": {
      const arr = Array.isArray(raw) ? raw : String(raw).split(/[,;|]/);
      const mapped: AgentChannel[] = [];
      for (const item of arr) {
        const s = String(item ?? "").trim().toLowerCase();
        if (!s) continue;
        let ch: AgentChannel | null = null;
        if (s === "whatsapp" || /whats|zap/.test(s)) ch = "whatsapp";
        else if (s === "instagram" || /insta|direct/.test(s)) ch = "instagram";
        else if (s === "webchat" || s === "site" || /chat|webchat|site/.test(s)) ch = "webchat";
        if (ch && AGENT_CHANNELS.includes(ch) && !mapped.includes(ch)) mapped.push(ch);
      }
      return mapped.length > 0 ? mapped : null;
    }

    case "handoff_keywords": {
      const arr = Array.isArray(raw) ? raw : String(raw).split(",");
      const clean = Array.from(
        new Set(arr.map((x) => String(x ?? "").trim()).filter(Boolean)),
      );
      return clean.length > 0 ? clean : null;
    }

    case "kb_strict_grounding":
    case "require_name_on_first_turn":
    case "always_address_by_name":
    case "require_company_segment_and_email":
    case "always_end_with_question":
    case "request_rating_on_close":
    case "suggest_meeting_on_financial":
    case "pause_scheduling_on_topic_shift": {
      if (typeof raw === "boolean") return raw;
      const s = String(raw).trim().toLowerCase();
      if (s === "true" || s === "sim" || s === "ativado" || s === "1") return true;
      if (s === "false" || s === "não" || s === "nao" || s === "desativado" || s === "0") return false;
      return null;
    }

    case "default_max_chars":
    case "detailed_max_chars":
    case "concise_max_chars": {
      const n = Number(String(raw).replace(/[^\d]/g, ""));
      if (!Number.isFinite(n) || n <= 0) return null;
      if (fieldKey === "default_max_chars") return Math.min(1500, Math.max(200, Math.round(n)));
      if (fieldKey === "detailed_max_chars") return Math.min(2400, Math.max(400, Math.round(n)));
      return Math.min(800, Math.max(150, Math.round(n)));
    }
  }
}

export function extractJsonFromLlmText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : trimmed).trim();

  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    const firstBracket = candidate.indexOf("[");
    const lastBracket = candidate.lastIndexOf("]");
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      return JSON.parse(candidate.slice(firstBracket, lastBracket + 1));
    }
    throw new Error("Resposta da IA não contém JSON válido.");
  }
}

export function buildConsistencyAnalysisPrompts(input: AgentConsistencyInput): {
  systemPrompt: string;
  userPrompt: string;
} {
  const systemPrompt = [
    "Você é um auditor rigoroso de consistência de configuração de Agentes de IA.",
    "Sua tarefa é comparar os CAMPOS ESTRUTURADOS do formulário de um agente com o texto livre de INSTRUÇÕES (PROMPT) do agente e detectar SOMENTE contradições ou divergências reais.",
    "",
    "REGRAS IMPORTANTES:",
    "1. NÃO invente divergências se o prompt simplesmente não mencionar um campo. Só reporte quando o prompt disser explicitamente algo diferente ou contraditório ao campo.",
    "2. Reporte divergências reais em qualquer um dos campos listados (Nome, Papel/Especialidade, Público-Alvo, Tom de Voz, Tipo do Agente, Áreas de Atuação, Canais Ativos, Palavras-chave de Handoff, e Políticas de Conversação como limites de caracteres, pedir nome, encerrar com pergunta, avaliação, reunião, grounding).",
    "3. Para cada divergência, informe no máximo 1 item por fieldKey.",
    "4. Para `tone_of_voice`, os valores válidos de enum são: consultative, friendly, direct, formal, persuasive.",
    "5. Para `papel`, os valores válidos são: especialista_intencao, atendimento_unidade, orquestrador.",
    "6. Para `areas`, os valores válidos são: commercial (Comercial), relationship (Relacionamento B2B), public (Visitantes).",
    "7. Para `channels`, os valores válidos são: whatsapp, instagram, webchat.",
    "8. Responda APENAS com um JSON válido no formato:",
    `{"divergences":[{"fieldKey":"...","promptExcerpt":"trecho curto exato do prompt","promptValueDisplay":"resumo curto do que o prompt define","reason":"explicação curta da contradição em português","suggestedFieldValueFromPrompt":null,"suggestedMergedFieldValue":null}]}`,
    "Se não houver nenhuma divergência, responda exatamente: {\"divergences\":[]}",
  ].join("\n");

  const structuredFields = {
    name: input.name,
    role: input.role,
    target_audience: input.targetAudience,
    tone_of_voice: {
      value: input.toneOfVoice,
      label: TONE_OF_VOICE_LABELS[input.toneOfVoice as ToneOfVoiceValue] ?? input.toneOfVoice,
    },
    papel: {
      value: input.papel,
      label: AGENT_PAPEL_LABELS[input.papel],
      lockedAsDefaultOrchestrator: Boolean(input.isDefaultOrchestrator),
    },
    areas: input.areas.map((a) => ({ value: a, label: AREA_META[a]?.label ?? a })),
    channels: input.channels.map((c) => ({
      value: c,
      label: AGENT_CHANNEL_LABELS[c as AgentChannel] ?? c,
    })),
    handoff_keywords: input.handoffKeywords,
    kb_strict_grounding: input.policy.kbStrictGrounding,
    kb_fallback_when_missing: input.policy.kbFallbackWhenMissing,
    require_name_on_first_turn: input.policy.requireNameOnFirstTurn,
    always_address_by_name: input.policy.alwaysAddressByName,
    require_company_segment_and_email: input.policy.requireCompanySegmentAndEmail,
    default_max_chars: input.policy.defaultMaxChars,
    detailed_max_chars: input.policy.detailedMaxChars,
    concise_max_chars: input.policy.conciseMaxChars,
    always_end_with_question: input.policy.alwaysEndWithQuestion,
    request_rating_on_close: input.policy.requestRatingOnClose,
    suggest_meeting_on_financial: input.policy.suggestMeetingOnFinancial,
    pause_scheduling_on_topic_shift: input.policy.pauseSchedulingOnTopicShift !== false,
  };

  const userPrompt = [
    "### CAMPOS ESTRUTURADOS ATUAIS DO AGENTE:",
    JSON.stringify(structuredFields, null, 2),
    "",
    "### TEXTO DAS INSTRUÇÕES (PROMPT):",
    input.instructions.trim() || "(vazio)",
  ].join("\n");

  return { systemPrompt, userPrompt };
}

export function parseDivergencesFromLlm(
  rawText: string,
  input: AgentConsistencyInput,
): AgentDivergence[] {
  const parsed = extractJsonFromLlmText(rawText) as
    | { divergences?: unknown[] }
    | unknown[];
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.divergences)
      ? parsed.divergences
      : [];

  const seen = new Set<string>();
  const out: AgentDivergence[] = [];

  for (const rawItem of list) {
    if (!rawItem || typeof rawItem !== "object") continue;
    const item = rawItem as Record<string, unknown>;
    const fieldKey = String(item.fieldKey ?? "").trim();
    if (!VALID_FIELD_KEYS.has(fieldKey) || seen.has(fieldKey)) continue;

    const typedKey = fieldKey as AgentConsistencyFieldKey;
    const promptExcerpt = String(item.promptExcerpt ?? "").trim();
    const promptValueDisplay = String(item.promptValueDisplay ?? "").trim();
    const reason = String(item.reason ?? "").trim();
    if (!reason || (!promptExcerpt && !promptValueDisplay)) continue;

    const isLockedOrchestratorPapel =
      typedKey === "papel" && Boolean(input.isDefaultOrchestrator);

    const coercedFromPrompt = isLockedOrchestratorPapel
      ? null
      : coerceFieldValue(typedKey, item.suggestedFieldValueFromPrompt ?? promptValueDisplay);

    const coercedMerged =
      !isLockedOrchestratorPapel && MERGEABLE_FIELDS.has(typedKey)
        ? coerceFieldValue(typedKey, item.suggestedMergedFieldValue)
        : null;

    seen.add(typedKey);
    out.push({
      id: typedKey,
      fieldKey: typedKey,
      fieldLabel: CONSISTENCY_FIELD_LABELS[typedKey],
      fieldValueDisplay: formatFieldValueForDisplay(typedKey, input),
      promptExcerpt: promptExcerpt || promptValueDisplay,
      promptValueDisplay: promptValueDisplay || promptExcerpt,
      reason,
      canUsePrompt: !isLockedOrchestratorPapel && coercedFromPrompt !== null,
      canMerge: !isLockedOrchestratorPapel && MERGEABLE_FIELDS.has(typedKey),
      suggestedFieldValueFromPrompt: coercedFromPrompt,
      suggestedMergedFieldValue: coercedMerged,
    });
  }

  return out;
}

export function buildResolutionPrompts(params: {
  resolution: "keep_field" | "merge";
  divergence: AgentDivergence;
  currentState: AgentConsistencyInput;
}): { systemPrompt: string; userPrompt: string } {
  const { resolution, divergence, currentState } = params;

  if (resolution === "keep_field") {
    const systemPrompt = [
      "Você é um editor cirúrgico de prompts de Agentes de IA.",
      "Sua tarefa é atualizar SOMENTE os trechos das INSTRUÇÕES (PROMPT) que contradizem o valor configurado no campo do formulário.",
      "REGRAS:",
      "1. Preserve integralmente toda a estrutura, formatação, títulos e demais regras do prompt original que não estão em conflito.",
      "2. Altere apenas as menções conflitantes para que reflitam exatamente o valor do campo.",
      "3. Responda APENAS com um JSON válido no formato: {\"updatedInstructions\":\"...\"}",
    ].join("\n");

    const userPrompt = [
      `CAMPO CONFLITANTE: ${divergence.fieldLabel} (${divergence.fieldKey})`,
      `VALOR DEFINIDO NO CAMPO (QUE DEVE PREVALECER): ${divergence.fieldValueDisplay}`,
      `TRECHO CONFLITANTE ENCONTRADO NO PROMPT: ${divergence.promptExcerpt}`,
      `MOTIVO DA DIVERGÊNCIA: ${divergence.reason}`,
      "",
      "### INSTRUÇÕES ATUAIS (PROMPT COMPLETO):",
      currentState.instructions,
    ].join("\n");

    return { systemPrompt, userPrompt };
  }

  // resolution === "merge"
  const enumHint =
    divergence.fieldKey === "tone_of_voice"
      ? "Para tone_of_voice, `updatedFieldValue` deve ser um destes enums exatos: consultative, friendly, direct, formal, persuasive (escolha o mais aderente à combinação)."
      : divergence.fieldKey === "areas"
        ? "Para areas, `updatedFieldValue` deve ser um array usando apenas: commercial, relationship, public."
        : divergence.fieldKey === "channels"
          ? "Para channels, `updatedFieldValue` deve ser um array usando apenas: whatsapp, instagram, webchat."
          : divergence.fieldKey === "handoff_keywords"
            ? "Para handoff_keywords, `updatedFieldValue` deve ser um array de strings sem duplicatas."
            : "Para campos de texto, `updatedFieldValue` deve ser uma string concisa, clara e bem escrita combinando os dois valores sem contradição.";

  const systemPrompt = [
    "Você é um editor cirúrgico de configurações e prompts de Agentes de IA.",
    "O administrador escolheu JUNTAR (mesclar) o valor do campo do formulário com o que está escrito nas instruções (prompt), eliminando qualquer contradição.",
    "REGRAS:",
    "1. Produza um valor combinado coerente para o campo (`updatedFieldValue`).",
    "2. Atualize SOMENTE os trechos correspondentes nas INSTRUÇÕES (PROMPT) para refletirem exatamente essa combinação, preservando todo o restante do prompt intacto.",
    `3. ${enumHint}`,
    "4. Responda APENAS com um JSON válido no formato: {\"updatedFieldValue\": ..., \"updatedInstructions\": \"...\"}",
  ].join("\n");

  const userPrompt = [
    `CAMPO CONFLITANTE: ${divergence.fieldLabel} (${divergence.fieldKey})`,
    `VALOR ATUAL DO CAMPO: ${divergence.fieldValueDisplay}`,
    `VALOR/TRECHO NAS INSTRUÇÕES: ${divergence.promptValueDisplay} ("${divergence.promptExcerpt}")`,
    `MOTIVO DA DIVERGÊNCIA: ${divergence.reason}`,
    "",
    "### INSTRUÇÕES ATUAIS (PROMPT COMPLETO):",
    currentState.instructions,
  ].join("\n");

  return { systemPrompt, userPrompt };
}
