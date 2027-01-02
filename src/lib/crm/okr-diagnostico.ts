import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const OKR_DEFAULT_ORIGEM = "lp-fechamento-okrs";

export type OkrNivelMaturidade = "Figurativo" | "Operacional" | "Estratégico";
export type OkrPrioridade = "media" | "alta" | "urgente";
export type OkrTag = "okr-figurativo" | "okr-operacional" | "okr-estrategico";

export interface OkrClassificacao {
  score_maturidade: number;
  nivel_maturidade: OkrNivelMaturidade;
  oferta_sugerida: string;
  prioridade: OkrPrioridade;
  tag: OkrTag;
}

const optionalTrimmedString = (max: number) =>
  z.preprocess((val) => {
    if (val === undefined || val === null) return null;
    if (typeof val !== "string") return val;
    const trimmed = val.trim();
    return trimmed === "" ? null : trimmed;
  }, z.string().max(max).nullable());

const maturityScoreSchema = z.preprocess(
  (val) => {
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed === "") return undefined;
      if (!/^-?\d+$/.test(trimmed)) return Number.NaN;
      return Number(trimmed);
    }
    return val;
  },
  z
    .number({ message: "Campo 'maturityScore' deve ser um número inteiro entre 5 e 15." })
    .int("Campo 'maturityScore' deve ser um número inteiro entre 5 e 15.")
    .min(5, "Campo 'maturityScore' deve ser no mínimo 5.")
    .max(15, "Campo 'maturityScore' deve ser no máximo 15."),
);

const origemSchema = z.preprocess(
  (val) => {
    if (val === undefined || val === null) return OKR_DEFAULT_ORIGEM;
    if (typeof val !== "string") return val;
    const trimmed = val.trim();
    return trimmed === "" ? OKR_DEFAULT_ORIGEM : trimmed;
  },
  z.string().max(120, "Campo 'origem' excede o limite de 120 caracteres."),
);

export const OkrDiagnosticoPayloadSchema = z.object({
  nome: z
    .string({ message: "Campo 'nome' é obrigatório." })
    .trim()
    .min(1, "Campo 'nome' é obrigatório.")
    .max(160, "Campo 'nome' excede o limite de 160 caracteres."),
  email: z
    .string({ message: "Campo 'email' é obrigatório." })
    .trim()
    .email("Campo 'email' inválido.")
    .max(200, "Campo 'email' excede o limite de 200 caracteres.")
    .transform((v) => v.toLowerCase()),
  empresa: optionalTrimmedString(160),
  tamanho: optionalTrimmedString(120),
  maturityScore: maturityScoreSchema,
  origem: origemSchema,
  workspace_id: z
    .string()
    .trim()
    .uuid("Campo 'workspace_id' deve ser um UUID válido.")
    .optional(),
});

export type OkrDiagnosticoPayload = z.infer<typeof OkrDiagnosticoPayloadSchema>;

/** Normaliza e-mail para deduplicação consistente. */
export function normalizeLeadEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Escapa curingas SQL LIKE/ILIKE para busca exata case-insensitive em e-mails (ex.: com `_`). */
export function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

/** Classifica o lead de acordo com o score de maturidade em OKRs (5 a 15). */
export function classificarMaturidadeOkr(score: number): OkrClassificacao {
  if (!Number.isInteger(score) || score < 5 || score > 15) {
    throw new RangeError(`maturityScore inválido: esperado inteiro entre 5 e 15, recebido ${score}.`);
  }

  if (score <= 8) {
    return {
      score_maturidade: score,
      nivel_maturidade: "Figurativo",
      oferta_sugerida: "Consultoria / Estruturação de OKRs",
      prioridade: "media",
      tag: "okr-figurativo",
    };
  }

  if (score <= 12) {
    return {
      score_maturidade: score,
      nivel_maturidade: "Operacional",
      oferta_sugerida: "Mentoria / Workshop de Execução",
      prioridade: "alta",
      tag: "okr-operacional",
    };
  }

  return {
    score_maturidade: score,
    nivel_maturidade: "Estratégico",
    oferta_sugerida: "Demo Nexus Strategy",
    prioridade: "urgente",
    tag: "okr-estrategico",
  };
}

/**
 * Mescla tags preservando todas as existentes e adicionando apenas novas tags
 * que ainda não estejam presentes (comparação case-insensitive).
 */
export function mergeLeadTags(
  existingTags: string[] | null | undefined,
  newTags: string[],
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const tag of [...(existingTags ?? []), ...newTags]) {
    if (typeof tag !== "string") continue;
    const trimmed = tag.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }

  return result;
}

/** Valida o segredo do webhook em tempo constante. */
export function verifyWebhookSecretHeader(
  provided: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  const candidateStr = (provided ?? "").trim();
  const expectedStr = (expected ?? "").trim();
  if (!candidateStr || !expectedStr) return false;

  const candidateBuf = Buffer.from(candidateStr, "utf8");
  const expectedBuf = Buffer.from(expectedStr, "utf8");
  if (candidateBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(candidateBuf, expectedBuf);
}
