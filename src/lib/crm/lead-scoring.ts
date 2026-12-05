/**
 * Lead Intelligence (PRD §11.11): scoring adaptativo e explicável.
 * Propensão e prioridade são separadas; pesos são versionados e somam 100%.
 * Regras são parâmetros por empresa — nada de negócio fica fixo no produto.
 */

export type Dimension = "propensity" | "value" | "urgency" | "fit";
export type RuleOp = "eq" | "neq" | "contains" | "exists" | "not_exists" | "gt" | "lt" | "in";

export interface ScoringRule {
  id: string;
  label: string;
  field: string;
  op: RuleOp;
  value?: string | number | null;
  points: number;
  dimension: Dimension;
}

export interface ScoringWeights {
  propensity: number;
  value: number;
  urgency: number;
  fit: number;
}

export interface LeadFeatures {
  [key: string]: string | number | boolean | string[] | null | undefined;
}

export const DEFAULT_WEIGHTS: ScoringWeights = { propensity: 50, value: 25, urgency: 15, fit: 10 };

/** Campos sensíveis bloqueados para priorização comercial (LGPD/PRD §11.11.4). */
export const SENSITIVE_FIELDS = [
  "raca",
  "etnia",
  "religiao",
  "saude",
  "opiniao_politica",
  "vida_sexual",
  "orientacao_sexual",
  "biometria",
  "genetica",
  "sindicato",
  "birth_date",
  "idade",
];

export const AVAILABLE_FEATURES: { key: string; label: string; type: "text" | "number" | "boolean" | "list" }[] = [
  { key: "channel", label: "Canal de origem (whatsapp/instagram/manual)", type: "text" },
  { key: "lead_source", label: "Origem do lead / campanha", type: "text" },
  { key: "interest", label: "Interesse declarado", type: "text" },
  { key: "tags", label: "Tags", type: "list" },
  { key: "has_email", label: "Possui e-mail", type: "boolean" },
  { key: "has_phone", label: "Possui telefone", type: "boolean" },
  { key: "has_company", label: "Vinculado a empresa", type: "boolean" },
  { key: "job_title", label: "Cargo/função", type: "text" },
  { key: "lifecycle_stage", label: "Estágio do ciclo de vida", type: "text" },
  { key: "consent_marketing", label: "Consentimento de marketing", type: "boolean" },
  { key: "open_deals", label: "Negócios abertos", type: "number" },
  { key: "max_deal_value", label: "Maior valor de negócio (R$)", type: "number" },
  { key: "messages_in", label: "Mensagens recebidas do lead", type: "number" },
  { key: "days_since_interaction", label: "Dias desde a última interação", type: "number" },
  { key: "open_tickets", label: "Chamados abertos", type: "number" },
  { key: "company_segment", label: "Segmento da empresa", type: "text" },
  { key: "company_size", label: "Porte da empresa", type: "text" },
];

export const DEFAULT_RULES: ScoringRule[] = [
  { id: "r1", label: "Conversou recentemente (≤ 3 dias)", field: "days_since_interaction", op: "lt", value: 4, points: 25, dimension: "urgency" },
  { id: "r2", label: "Sem interação há mais de 30 dias", field: "days_since_interaction", op: "gt", value: 30, points: -15, dimension: "urgency" },
  { id: "r3", label: "Engajamento alto (> 5 mensagens)", field: "messages_in", op: "gt", value: 5, points: 20, dimension: "propensity" },
  { id: "r4", label: "Possui negócio aberto", field: "open_deals", op: "gt", value: 0, points: 25, dimension: "propensity" },
  { id: "r5", label: "Negócio acima de R$ 10 mil", field: "max_deal_value", op: "gt", value: 10000, points: 40, dimension: "value" },
  { id: "r6", label: "Cadastro com e-mail", field: "has_email", op: "eq", value: "true", points: 10, dimension: "fit" },
  { id: "r7", label: "Cadastro com telefone", field: "has_phone", op: "eq", value: "true", points: 10, dimension: "fit" },
  { id: "r8", label: "Vinculado a uma empresa (B2B)", field: "has_company", op: "eq", value: "true", points: 15, dimension: "fit" },
  { id: "r9", label: "Veio pelo WhatsApp", field: "channel", op: "eq", value: "whatsapp", points: 10, dimension: "propensity" },
  { id: "r10", label: "Interesse declarado preenchido", field: "interest", op: "exists", value: null, points: 10, dimension: "propensity" },
  { id: "r11", label: "Chamado aberto (risco)", field: "open_tickets", op: "gt", value: 0, points: -10, dimension: "propensity" },
];

export function validateWeights(w: ScoringWeights): string | null {
  const sum = (w.propensity || 0) + (w.value || 0) + (w.urgency || 0) + (w.fit || 0);
  if (Math.round(sum) !== 100) return `Os pesos devem somar 100% (atual: ${sum}%).`;
  if ([w.propensity, w.value, w.urgency, w.fit].some((x) => x < 0)) return "Pesos não podem ser negativos.";
  return null;
}

export function findProhibitedRules(rules: ScoringRule[], prohibited: string[] = []): ScoringRule[] {
  const blocked = new Set([...SENSITIVE_FIELDS, ...prohibited].map((x) => x.toLowerCase()));
  return rules.filter((r) => blocked.has(r.field.toLowerCase()));
}

export function ruleMatches(rule: ScoringRule, features: LeadFeatures): boolean {
  const raw = features[rule.field];
  const target = rule.value;
  switch (rule.op) {
    case "exists":
      return raw !== null && raw !== undefined && !(typeof raw === "string" && raw.trim() === "") && !(Array.isArray(raw) && raw.length === 0);
    case "not_exists":
      return raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "") || (Array.isArray(raw) && raw.length === 0);
    case "gt":
      return Number(raw) > Number(target);
    case "lt":
      return raw !== null && raw !== undefined && Number(raw) < Number(target);
    case "eq":
      if (Array.isArray(raw)) return raw.map((x) => String(x).toLowerCase()).includes(String(target).toLowerCase());
      return String(raw ?? "").toLowerCase() === String(target ?? "").toLowerCase();
    case "neq":
      return String(raw ?? "").toLowerCase() !== String(target ?? "").toLowerCase();
    case "contains":
      if (Array.isArray(raw)) return raw.some((x) => String(x).toLowerCase().includes(String(target ?? "").toLowerCase()));
      return String(raw ?? "").toLowerCase().includes(String(target ?? "").toLowerCase());
    case "in": {
      const list = String(target ?? "")
        .split(",")
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean);
      if (Array.isArray(raw)) return raw.some((x) => list.includes(String(x).toLowerCase()));
      return list.includes(String(raw ?? "").toLowerCase());
    }
    default:
      return false;
  }
}

export interface ScoreResult {
  propensity: number; // 0..1
  priority: number; // 0..100
  dimensions: Record<Dimension, number>; // 0..100
  confidence: "alta" | "média" | "baixa" | "insuficiente";
  reasons: { label: string; points: number; dimension: Dimension }[];
  missing: string[];
  recommendedAction: string;
}

function clamp(n: number, min = 0, max = 100) {
  return Math.max(min, Math.min(max, n));
}

export function scoreLead(
  features: LeadFeatures,
  rules: ScoringRule[] = DEFAULT_RULES,
  weights: ScoringWeights = DEFAULT_WEIGHTS,
  prohibited: string[] = [],
): ScoreResult {
  const blocked = new Set(findProhibitedRules(rules, prohibited).map((r) => r.id));
  const active = rules.filter((r) => !blocked.has(r.id));

  const dims: Dimension[] = ["propensity", "value", "urgency", "fit"];
  const sums: Record<Dimension, number> = { propensity: 0, value: 0, urgency: 0, fit: 0 };
  const maxPos: Record<Dimension, number> = { propensity: 0, value: 0, urgency: 0, fit: 0 };
  const reasons: ScoreResult["reasons"] = [];
  let penalty = 0;

  for (const r of active) {
    if (r.points > 0) maxPos[r.dimension] += r.points;
    if (ruleMatches(r, features)) {
      sums[r.dimension] += r.points;
      if (r.points < 0) penalty += Math.abs(r.points);
      reasons.push({ label: r.label, points: r.points, dimension: r.dimension });
    }
  }

  const dimensions = Object.fromEntries(
    dims.map((d) => [d, maxPos[d] > 0 ? Math.round(clamp((sums[d] / maxPos[d]) * 100)) : 0]),
  ) as Record<Dimension, number>;

  const totalW = weights.propensity + weights.value + weights.urgency + weights.fit || 100;
  const raw =
    (dimensions.propensity * weights.propensity +
      dimensions.value * weights.value +
      dimensions.urgency * weights.urgency +
      dimensions.fit * weights.fit) /
    totalW;
  const priority = Math.round(clamp(raw - penalty * 0.2));

  // Propensão "calibrada" simples: sigmoide sobre a dimensão de propensão
  const z = (dimensions.propensity - 50) / 15;
  const propensity = Math.round((1 / (1 + Math.exp(-z))) * 10000) / 10000;

  const keyFields = ["has_email", "has_phone", "channel", "lead_source", "interest", "days_since_interaction", "messages_in"];
  const missing = keyFields.filter((k) => {
    const v = features[k];
    return v === null || v === undefined || v === "" || v === false;
  });
  const completeness = 1 - missing.length / keyFields.length;
  const confidence: ScoreResult["confidence"] =
    completeness >= 0.75 ? "alta" : completeness >= 0.5 ? "média" : completeness >= 0.25 ? "baixa" : "insuficiente";

  const recommendedAction =
    priority >= 75
      ? "Contato prioritário em até 1 hora útil"
      : priority >= 50
        ? "Contatar hoje e propor próximo passo"
        : priority >= 25
          ? "Nutrir com cadência e conteúdo relevante"
          : "Manter em nutrição automática (não descartar)";

  reasons.sort((a, b) => Math.abs(b.points) - Math.abs(a.points));
  return { propensity, priority, dimensions, confidence, reasons, missing, recommendedAction };
}

/** Ordena e marca o grupo prioritário (top X%). */
export function rankLeads<T extends { priority: number }>(items: T[], topPercent = 10): (T & { rank: number; topBucket: boolean })[] {
  const sorted = [...items].sort((a, b) => b.priority - a.priority);
  const topCount = Math.max(1, Math.ceil((sorted.length * Math.max(1, Math.min(100, topPercent))) / 100));
  return sorted.map((it, i) => ({ ...it, rank: i + 1, topBucket: sorted.length > 0 && i < topCount }));
}
