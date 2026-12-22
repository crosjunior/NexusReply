/**
 * Lógica pura de direcionamento por marca (chave `brand_routing`).
 * - Normalização estrita: minúsculas, sem acentos, sem pontuação e espaços simples.
 * - Extração e remoção segura de [[BRAND:nome]] (inclusive malformadas).
 * - Decisão determinística no servidor: exata (automático), fila do gerente ou nome parecido.
 */

export type BrandRoutingMode = "automatico" | "gerente_comercial";

export type DistributionReason =
  | "sem_marca"
  | "marca_desconhecida"
  | "nome_parecido"
  | "gerente_comercial"
  | "executivo_inativo";

export interface BrandCandidate {
  id: string;
  external_id: string;
  name: string;
  normalized_name: string;
  routing_mode: BrandRoutingMode;
  executive_user_id: string | null;
  executive_active?: boolean;
}

export interface BrandAliasEntry {
  normalized_alias: string;
  brand_id: string;
}

/**
 * Normaliza um nome de marca para comparação exata:
 * minúsculas, sem acentos, sem pontuação e espaços simples.
 */
export function normalizeBrandKey(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extrai a tag oculta [[BRAND:nome]] da resposta da IA e remove todas as ocorrências,
 * inclusive variações malformadas como `[[BRAND: nome`, `[[brand]]`, `[[BRAND:]]`.
 */
export function extractBrandTag(reply: string): {
  brandName: string | null;
  text: string;
} {
  if (!reply) return { brandName: null, text: "" };

  let captured: string | null = null;

  // 1. Tag bem formada: [[BRAND:nome]]
  const wellFormedRe = /\[\[\s*BRAND\s*:?\s*([^\]\n]*?)\s*\]\]/gi;
  const cleaned = reply.replace(wellFormedRe, (_match, rawVal: string) => {
    const val = (rawVal ?? "").trim();
    if (captured === null && val.length > 0 && val.toLowerCase() !== "null") {
      captured = val;
    }
    return " ";
  });

  // 2. Tag malformada sem fechamento `]]` (ex.: "[[BRAND:O Boticario")
  const malformedRe = /\[\[\s*BRAND(?:\s*:\s*[^\n\]]*)?\]?/gi;
  const finalText = cleaned
    .replace(malformedRe, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { brandName: captured, text: finalText };
}

/** Distância de Levenshtein otimizada para comparação de similaridade de nomes curtos. */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

/** Retorna similaridade entre 0 e 1 para sugerir marca parecida (nunca auto-atribuir). */
export function brandSimilarity(aNorm: string, bNorm: string): number {
  if (!aNorm || !bNorm) return 0;
  if (aNorm === bNorm) return 1;
  const maxLen = Math.max(aNorm.length, bNorm.length);
  const dist = levenshtein(aNorm, bNorm);
  const levScore = 1 - dist / maxLen;

  // Bônus se um contém o outro como substring significativa (>= 4 chars)
  if (aNorm.length >= 4 && bNorm.length >= 4 && (bNorm.includes(aNorm) || aNorm.includes(bNorm))) {
    return Math.max(levScore, 0.78);
  }
  return levScore;
}

export type BrandRoutingDecision =
  | {
      action: "assign_executive";
      brand: BrandCandidate;
      executiveUserId: string;
      normalizedInput: string;
    }
  | {
      action: "enqueue_manager";
      reason: DistributionReason;
      reportedBrand: string | null;
      normalizedInput: string;
      suggestedBrand: BrandCandidate | null;
    };

const UNKNOWN_BRAND_TOKENS = new Set([
  "",
  "nao sei",
  "sem marca",
  "nenhuma",
  "desconhecida",
  "ainda nao tenho",
  "ainda nao defini",
  "nao informada",
  "null",
]);

/**
 * Resolve deterministicamente o destino do atendimento com base na marca informada.
 * Regra de ouro: somente correspondência EXATA em `brand_aliases` + `routing_mode = 'automatico'`
 * + executivo ativo gera atribuição automática. Qualquer outro caso vai para `distribution_queue`.
 */
export function resolveBrandRoutingDecision(input: {
  reportedBrand: string | null | undefined;
  aliases: BrandAliasEntry[];
  brands: BrandCandidate[];
}): BrandRoutingDecision {
  const raw = (input.reportedBrand ?? "").trim();
  const norm = normalizeBrandKey(raw);

  if (!norm || UNKNOWN_BRAND_TOKENS.has(norm)) {
    return {
      action: "enqueue_manager",
      reason: "sem_marca",
      reportedBrand: raw || null,
      normalizedInput: norm,
      suggestedBrand: null,
    };
  }

  const brandById = new Map<string, BrandCandidate>(input.brands.map((b) => [b.id, b]));
  const aliasMatch = input.aliases.find((a) => a.normalized_alias === norm);

  if (aliasMatch) {
    const brand = brandById.get(aliasMatch.brand_id);
    if (brand) {
      if (brand.routing_mode !== "automatico") {
        return {
          action: "enqueue_manager",
          reason: "gerente_comercial",
          reportedBrand: raw,
          normalizedInput: norm,
          suggestedBrand: brand,
        };
      }
      if (!brand.executive_user_id || brand.executive_active === false) {
        return {
          action: "enqueue_manager",
          reason: "executivo_inativo",
          reportedBrand: raw,
          normalizedInput: norm,
          suggestedBrand: brand,
        };
      }
      return {
        action: "assign_executive",
        brand,
        executiveUserId: brand.executive_user_id,
        normalizedInput: norm,
      };
    }
  }

  // Sem match exato: procura nome apenas parecido para sugerir ao gerente (nunca atribui sozinho)
  let bestBrand: BrandCandidate | null = null;
  let bestScore = 0;

  for (const a of input.aliases) {
    const score = brandSimilarity(norm, a.normalized_alias);
    if (score > bestScore) {
      const candidate = brandById.get(a.brand_id);
      if (candidate) {
        bestScore = score;
        bestBrand = candidate;
      }
    }
  }

  if (bestBrand && bestScore >= 0.72) {
    return {
      action: "enqueue_manager",
      reason: "nome_parecido",
      reportedBrand: raw,
      normalizedInput: norm,
      suggestedBrand: bestBrand,
    };
  }

  return {
    action: "enqueue_manager",
    reason: "marca_desconhecida",
    reportedBrand: raw,
    normalizedInput: norm,
    suggestedBrand: null,
  };
}

/** Verifica se o erro do Supabase/PostgREST indica migration 0068 ainda não aplicada. */
export function isMissingBrandSchemaError(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "42703" || err.code === "PGRST204" || err.code === "PGRST205") {
    return true;
  }
  return /(brands|brand_aliases|commercial_units|occupancies|occupancy_units|distribution_queue|is_imported)/i.test(
    err.message ?? "",
  );
}

/** Calcula se um prazo `time_out` está vencido (sem gravar como status fixo). */
export function isTimeoutOverdue(
  timeoutDate: string | null | undefined,
  timeoutCompleted: boolean | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!timeoutDate || timeoutCompleted === true) return false;
  const due = Date.parse(`${timeoutDate.slice(0, 10)}T23:59:59.999Z`);
  if (Number.isNaN(due)) return false;
  return now.getTime() > due;
}
