/**
 * Funis configuráveis (PRD §8): templates padrão de produtos, serviços e
 * sucesso do cliente + guardrails de transição.
 */

export interface StageTemplate {
  name: string;
  probability: number;
  color: string;
  max_days: number | null;
  entry_criteria?: string;
  exit_criteria?: string;
  required_fields?: string[];
  is_won?: boolean;
  is_lost?: boolean;
}

export interface PipelineTemplate {
  key: "products" | "services" | "success";
  name: string;
  objective: string;
  customer_type: string;
  stages: StageTemplate[];
}

export const PIPELINE_TEMPLATES: PipelineTemplate[] = [
  {
    key: "products",
    name: "Vendas de Produtos",
    objective: "Converter leads em clientes de produtos",
    customer_type: "B2B/B2C",
    stages: [
      { name: "Novo lead", probability: 5, color: "#94a3b8", max_days: 1, entry_criteria: "Identidade e origem mínimas", exit_criteria: "Responsável e primeiro contato agendado" },
      { name: "Contato iniciado", probability: 10, color: "#60a5fa", max_days: 2, entry_criteria: "Tentativa registrada", exit_criteria: "Contato efetivo ou cadência concluída" },
      { name: "Qualificação", probability: 25, color: "#818cf8", max_days: 5, entry_criteria: "Interesse confirmado", exit_criteria: "Perfil, necessidade, orçamento, autoridade e prazo preenchidos", required_fields: ["contact_id"] },
      { name: "Descoberta/demonstração", probability: 40, color: "#a78bfa", max_days: 7, entry_criteria: "Reunião aceita", exit_criteria: "Requisitos, stakeholders e próximos passos validados" },
      { name: "Proposta", probability: 60, color: "#f59e0b", max_days: 5, entry_criteria: "Escopo e preço definidos", exit_criteria: "Proposta enviada e recebimento confirmado", required_fields: ["value"] },
      { name: "Negociação", probability: 80, color: "#f97316", max_days: 10, entry_criteria: "Objeções ou termos em discussão", exit_criteria: "Decisão formal, aprovação ou contrato", required_fields: ["value", "expected_close_date"] },
      { name: "Fechado ganho", probability: 100, color: "#10b981", max_days: null, entry_criteria: "Aceite/contrato/pedido", exit_criteria: "Onboarding criado", is_won: true },
      { name: "Fechado perdido", probability: 0, color: "#ef4444", max_days: null, entry_criteria: "Decisão negativa", exit_criteria: "Motivo obrigatório", is_lost: true },
    ],
  },
  {
    key: "services",
    name: "Vendas de Serviços",
    objective: "Escopo, proposta e execução de serviços",
    customer_type: "B2B",
    stages: [
      { name: "Triagem", probability: 5, color: "#94a3b8", max_days: 2 },
      { name: "Diagnóstico", probability: 15, color: "#60a5fa", max_days: 5 },
      { name: "Escopo", probability: 25, color: "#818cf8", max_days: 5 },
      { name: "Estimativa", probability: 35, color: "#a78bfa", max_days: 5 },
      { name: "Proposta técnica/comercial", probability: 55, color: "#f59e0b", max_days: 7, required_fields: ["value"] },
      { name: "Aprovação", probability: 75, color: "#f97316", max_days: 10 },
      { name: "Planejamento", probability: 90, color: "#14b8a6", max_days: 7 },
      { name: "Em execução", probability: 95, color: "#0ea5e9", max_days: 30 },
      { name: "Aceite", probability: 100, color: "#10b981", max_days: null, is_won: true },
      { name: "Perdido", probability: 0, color: "#ef4444", max_days: null, is_lost: true },
    ],
  },
  {
    key: "success",
    name: "Sucesso do Cliente",
    objective: "Ativação, adoção, renovação e expansão",
    customer_type: "B2B/B2C",
    stages: [
      { name: "Onboarding", probability: 10, color: "#60a5fa", max_days: 15 },
      { name: "Ativação", probability: 25, color: "#818cf8", max_days: 15 },
      { name: "Adoção", probability: 40, color: "#a78bfa", max_days: 30 },
      { name: "Valor percebido", probability: 55, color: "#14b8a6", max_days: 30 },
      { name: "Saúde/risco", probability: 60, color: "#f59e0b", max_days: 30 },
      { name: "Renovação", probability: 75, color: "#f97316", max_days: 30 },
      { name: "Expansão", probability: 90, color: "#0ea5e9", max_days: 30 },
      { name: "Advocacia", probability: 100, color: "#10b981", max_days: null, is_won: true },
      { name: "Churn", probability: 0, color: "#ef4444", max_days: null, is_lost: true },
    ],
  },
];

export interface StageLike {
  id: string;
  name: string;
  position: number;
  probability: number;
  max_days: number | null;
  required_fields: string[] | null;
  is_won: boolean;
  is_lost: boolean;
}

export interface DealLike {
  value?: number | null;
  contact_id?: string | null;
  company_id?: string | null;
  expected_close_date?: string | null;
  owner_user_id?: string | null;
  [k: string]: unknown;
}

export const FIELD_LABELS: Record<string, string> = {
  value: "Valor",
  contact_id: "Contato",
  company_id: "Empresa",
  expected_close_date: "Data estimada de fechamento",
  owner_user_id: "Responsável",
};

/**
 * Valida a transição de etapa (PRD §8.5): campos obrigatórios por etapa,
 * motivo obrigatório para perda e para retrocesso.
 */
export function validateStageTransition(
  deal: DealLike,
  from: StageLike | null,
  to: StageLike,
  opts: { reason?: string | null; lostReason?: string | null } = {},
): { ok: true } | { ok: false; error: string; missing?: string[] } {
  if (to.is_lost && !String(opts.lostReason ?? "").trim()) {
    return { ok: false, error: "Informe o motivo da perda para mover para esta etapa." };
  }
  if (from && to.position < from.position && !from.is_lost && !from.is_won && !String(opts.reason ?? "").trim()) {
    return { ok: false, error: "Retroceder etapa exige um motivo." };
  }
  const missing = (to.required_fields ?? []).filter((f) => {
    const v = deal[f];
    if (f === "value") return !(Number(v) > 0);
    return v === null || v === undefined || String(v).trim() === "";
  });
  if (missing.length && !to.is_lost) {
    return {
      ok: false,
      error: `Preencha os campos obrigatórios da etapa "${to.name}": ${missing.map((m) => FIELD_LABELS[m] ?? m).join(", ")}.`,
      missing,
    };
  }
  return { ok: true };
}

export function daysInStage(stageEnteredAt: string | Date, now = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(stageEnteredAt).getTime()) / 86_400_000));
}

export function isStale(stageEnteredAt: string | Date, maxDays: number | null | undefined, now = new Date()): boolean {
  if (!maxDays || maxDays <= 0) return false;
  return daysInStage(stageEnteredAt, now) > maxDays;
}

export function weightedValue(value: number, probability: number): number {
  return Math.round(((Number(value) || 0) * (Number(probability) || 0)) / 100 * 100) / 100;
}

/** Forecast mensal ponderado de negócios abertos. */
export function forecastByMonth(
  deals: { value: number; probability: number; expected_close_date: string | null; status: string }[],
): { month: string; total: number; weighted: number; count: number }[] {
  const map = new Map<string, { total: number; weighted: number; count: number }>();
  for (const d of deals) {
    if (d.status !== "open") continue;
    const month = d.expected_close_date ? d.expected_close_date.slice(0, 7) : "sem-data";
    const cur = map.get(month) ?? { total: 0, weighted: 0, count: 0 };
    cur.total += Number(d.value) || 0;
    cur.weighted += weightedValue(d.value, d.probability);
    cur.count += 1;
    map.set(month, cur);
  }
  return [...map.entries()]
    .map(([month, v]) => ({ month, ...v }))
    .sort((a, b) => (a.month === "sem-data" ? 1 : b.month === "sem-data" ? -1 : a.month.localeCompare(b.month)));
}
