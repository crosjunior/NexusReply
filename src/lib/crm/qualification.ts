/**
 * Qualificação v2 (P7): critérios configuráveis por workspace, extração resiliente
 * de marcações ocultas [[QUALIFY:{...}]] e cálculo de nota ADICIONAL (não altera scoreLead()).
 * Módulo 100% puro e multiempresa.
 */

export interface QualificationCriterion {
  key: string;
  label: string;
  question: string;
  weight: number;
  expectedValues?: string[];
  isExample?: boolean;
}

export interface QualificationConfig {
  criteria: QualificationCriterion[];
  min_handoff_score: number;
  critical_queue_id: string | null;
  is_example?: boolean;
}

/** Critérios genéricos de exemplo (marcados como exemplo até a empresa personalizar). */
export const DEFAULT_EXAMPLE_QUALIFICATION_CONFIG: QualificationConfig = {
  is_example: true,
  min_handoff_score: 70,
  critical_queue_id: null,
  criteria: [
    {
      key: "segmento",
      label: "Segmento / ramo de atuação (exemplo)",
      question: "Qual é o segmento ou ramo de atuação do seu negócio?",
      weight: 25,
      isExample: true,
    },
    {
      key: "necessidade",
      label: "Necessidade ou porte desejado (exemplo)",
      question: "Qual tipo de solução, produto ou espaço você procura?",
      weight: 25,
      isExample: true,
    },
    {
      key: "prazo",
      label: "Prazo previsto (exemplo)",
      question: "Para quando você pretende iniciar ou fechar?",
      weight: 25,
      isExample: true,
    },
    {
      key: "orcamento",
      label: "Faixa de investimento (exemplo)",
      question: "Você já tem uma faixa de orçamento prevista?",
      weight: 25,
      isExample: true,
    },
  ],
};

export interface ExtractedQualifyResult {
  cleanText: string;
  answers: Record<string, string>;
  hadTag: boolean;
  malformedCount: number;
}

function tryParseQualifyBody(rawBody: string): Record<string, string> | null {
  const trimmed = rawBody.trim();
  if (!trimmed) return null;

  const candidates = [trimmed];
  // Tenta normalizar aspas simples ou chaves sem aspas quando a IA erra o JSON
  const normalizedQuotes = trimmed
    .replace(/'([^']*)'/g, '"$1"')
    .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":');
  if (normalizedQuotes !== trimmed) candidates.push(normalizedQuotes);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const out: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          const ck = k.trim().toLowerCase();
          if (!ck || v === null || v === undefined) continue;
          const cv = typeof v === "string" ? v.trim() : String(v).trim();
          if (cv) out[ck] = cv.slice(0, 300);
        }
        return Object.keys(out).length > 0 ? out : null;
      }
    } catch {
      // tenta próximo formato
    }
  }

  // Fallback tolerante para pares "campo":"valor" ou campo=valor mesmo em JSON truncado
  const recovered: Record<string, string> = {};
  const pairRe = /["']?([a-zA-Z0-9_]+)["']?\s*[:=]\s*["']([^"'\]},]+)["']/g;
  for (const m of trimmed.matchAll(pairRe)) {
    const k = m[1].trim().toLowerCase();
    const v = m[2].trim();
    if (k && v) recovered[k] = v.slice(0, 300);
  }
  return Object.keys(recovered).length > 0 ? recovered : null;
}

/**
 * Extrai e REMOVE todas as marcações [[QUALIFY:...]] do texto antes do envio ao cliente.
 * Sempre remove a tag — mesmo com JSON malformado, quebras de linha ou tag não fechada.
 */
export function extractQualifyTags(text: string): ExtractedQualifyResult {
  if (!text) return { cleanText: "", answers: {}, hadTag: false, malformedCount: 0 };

  const answers: Record<string, string> = {};
  let hadTag = false;
  let malformedCount = 0;

  // 1. Tags completas [[QUALIFY:...]] (incluindo multilinha)
  let clean = text.replace(/\[\[\s*QUALIFY\s*:?([\s\S]*?)\]\]/gi, (_full, body: string) => {
    hadTag = true;
    const parsed = tryParseQualifyBody(body);
    if (parsed) {
      Object.assign(answers, parsed);
    } else {
      malformedCount += 1;
    }
    return "";
  });

  // 2. Tags malformadas / truncadas sem fechamento "]]" até o fim da linha ou texto
  if (/\[\[\s*QUALIFY\b/i.test(clean)) {
    clean = clean.replace(/\[\[\s*QUALIFY\b[^\n]*/gi, (frag) => {
      hadTag = true;
      const colonIdx = frag.indexOf(":");
      const parsed = colonIdx >= 0 ? tryParseQualifyBody(frag.slice(colonIdx + 1)) : null;
      if (parsed) {
        Object.assign(answers, parsed);
      } else {
        malformedCount += 1;
      }
      return "";
    });
  }

  clean = clean
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { cleanText: clean, answers, hadTag, malformedCount };
}

export interface QualificationScoreResult {
  score: number; // 0..100
  earnedWeight: number;
  totalWeight: number;
  matchedKeys: string[];
  missingKeys: string[];
}

function normalizeToken(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

/**
 * Calcula a nota ADICIONAL de qualificação (0..100) a partir das respostas coletadas
 * e dos critérios configurados para o workspace. Não altera scoreLead().
 */
export function computeQualificationScore(
  answers: Record<string, string>,
  criteria: QualificationCriterion[],
): QualificationScoreResult {
  const validCriteria = criteria.filter((c) => c.key.trim().length > 0 && Number(c.weight) > 0);
  if (validCriteria.length === 0) {
    return { score: 0, earnedWeight: 0, totalWeight: 0, matchedKeys: [], missingKeys: [] };
  }

  const normalizedAnswers: Record<string, string> = {};
  for (const [k, v] of Object.entries(answers ?? {})) {
    const nk = k.trim().toLowerCase();
    const nv = String(v ?? "").trim();
    if (nk && nv) normalizedAnswers[nk] = nv;
  }

  let totalWeight = 0;
  let earnedWeight = 0;
  const matchedKeys: string[] = [];
  const missingKeys: string[] = [];

  for (const c of validCriteria) {
    const key = c.key.trim().toLowerCase();
    const w = Math.max(0, Number(c.weight) || 0);
    totalWeight += w;

    const ans = normalizedAnswers[key];
    if (!ans) {
      missingKeys.push(key);
      continue;
    }

    const expected = (c.expectedValues ?? []).map(normalizeToken).filter(Boolean);
    if (expected.length === 0) {
      earnedWeight += w;
      matchedKeys.push(key);
    } else {
      const normAns = normalizeToken(ans);
      const matches = expected.some((e) => normAns.includes(e) || e.includes(normAns));
      if (matches) {
        earnedWeight += w;
        matchedKeys.push(key);
      } else {
        // Resposta preenchida fora dos valores esperados: 50% do peso para registrar avanço sem atingir meta sozinho
        earnedWeight += w * 0.5;
        matchedKeys.push(key);
      }
    }
  }

  const score = totalWeight > 0 ? Math.min(100, Math.max(0, Math.round((earnedWeight / totalWeight) * 100))) : 0;
  return { score, earnedWeight, totalWeight, matchedKeys, missingKeys };
}

const CRITICAL_KEYWORDS = [
  "reclamacao",
  "reclamação",
  "juridico",
  "jurídico",
  "advogado",
  "processo judicial",
  "procon",
  "denuncia",
  "denúncia",
  "assedio",
  "assédio",
  "fraude",
  "emergencia",
  "emergência",
];

/** Detecta casos críticos (reclamação grave, jurídico, emergência) para roteamento dedicado. */
export function isCriticalHandoffMessage(text: string): boolean {
  if (!text?.trim()) return false;
  const norm = normalizeToken(text);
  return CRITICAL_KEYWORDS.some((kw) => norm.includes(normalizeToken(kw)));
}

/** Monta o bloco de instruções injetado no prompt do agente SOMENTE quando qualification_v2 está ligada. */
export function buildQualificationPromptSection(
  config: QualificationConfig,
  existingAnswers: Record<string, string> = {},
): string {
  if (!config.criteria.length) return "";

  const lines = config.criteria.map((c) => {
    const current = existingAnswers[c.key.toLowerCase()];
    const status = current ? ` (já respondido: "${current}")` : " (pendente)";
    return `- Campo "${c.key}" (${c.label}, peso ${c.weight}): ${c.question}${status}`;
  });

  return [
    "",
    "[QUALIFICAÇÃO ESTRUTURADA]",
    "Conduza a conversa de forma natural coletando as informações pendentes abaixo (uma pergunta por vez, sem parecer formulário):",
    ...lines,
    `Sempre que o cliente informar um dos campos acima, inclua ao final da resposta a tag oculta exata [[QUALIFY:{"campo":"valor"}]] (pode incluir mais de um campo no mesmo JSON).`,
    "Nunca explique nem mencione a tag ao cliente; o sistema a remove automaticamente antes de enviar.",
  ].join("\n");
}

/** Verifica se um erro do Supabase indica ausência das tabelas/colunas da migration 0030. */
export function isMissingP7SchemaError(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "42P01" || err.code === "PGRST204" || err.code === "PGRST205") {
    return true;
  }
  const msg = err.message ?? "";
  return (
    /(qualification_configs|qualification_responses|round_robin_state|qualification_score|qualification_summary|no_reply_alert_count|no_reply_last_alert_at|is_absent)/i.test(
      msg,
    ) && /(does not exist|schema cache|Could not find)/i.test(msg)
  );
}
