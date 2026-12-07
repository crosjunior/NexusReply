export interface ModelPricing {
  /** Preço estimado por 1 milhão de tokens de entrada (USD). */
  inputPer1M: number;
  /** Preço estimado por 1 milhão de tokens de saída (USD). */
  outputPer1M: number;
}

export const USD_TO_BRL_ESTIMATE = 5.8;

/**
 * Tabela de referência de custos estimados (USD por 1M tokens) por provedor/modelo.
 * Valores aproximados baseados nas tabelas públicas dos provedores.
 */
export function getModelPricing(provider: string, model: string): ModelPricing {
  const m = model.toLowerCase();
  const p = provider.toLowerCase();

  if (m.includes("flash-lite")) return { inputPer1M: 0.1, outputPer1M: 0.4 };
  if (m.includes("flash")) return { inputPer1M: 0.3, outputPer1M: 2.5 };
  if (m.includes("gemini") && m.includes("pro")) return { inputPer1M: 1.25, outputPer1M: 10.0 };

  if (m.includes("gpt-4.1-nano")) return { inputPer1M: 0.1, outputPer1M: 0.4 };
  if (m.includes("gpt-4o-mini")) return { inputPer1M: 0.15, outputPer1M: 0.6 };
  if (m.includes("gpt-4.1-mini")) return { inputPer1M: 0.4, outputPer1M: 1.6 };
  if (m.includes("gpt-4.1")) return { inputPer1M: 2.0, outputPer1M: 8.0 };
  if (m.includes("gpt-4o")) return { inputPer1M: 2.5, outputPer1M: 10.0 };

  if (m.includes("haiku")) return { inputPer1M: 0.8, outputPer1M: 4.0 };
  if (m.includes("sonnet")) return { inputPer1M: 3.0, outputPer1M: 15.0 };
  if (m.includes("opus")) return { inputPer1M: 15.0, outputPer1M: 75.0 };

  if (m.includes("sonar-pro")) return { inputPer1M: 3.0, outputPer1M: 15.0 };
  if (m.includes("sonar-reasoning")) return { inputPer1M: 1.0, outputPer1M: 5.0 };
  if (m.includes("sonar")) return { inputPer1M: 1.0, outputPer1M: 1.0 };

  if (m.includes("grok-3-mini")) return { inputPer1M: 0.3, outputPer1M: 0.5 };
  if (m.includes("grok-3") || m.includes("grok-2")) return { inputPer1M: 3.0, outputPer1M: 15.0 };

  if (m.includes("llama-3.3-70b")) return { inputPer1M: 0.12, outputPer1M: 0.3 };

  if (p === "gemini") return { inputPer1M: 0.1, outputPer1M: 0.4 };
  if (p === "openai") return { inputPer1M: 0.15, outputPer1M: 0.6 };
  if (p === "claude") return { inputPer1M: 0.8, outputPer1M: 4.0 };
  if (p === "perplexity") return { inputPer1M: 1.0, outputPer1M: 1.0 };
  if (p === "grok") return { inputPer1M: 0.3, outputPer1M: 0.5 };
  return { inputPer1M: 0.2, outputPer1M: 0.8 };
}

export function estimateCostUsd(provider: string, model: string, inputTokens: number, outputTokens: number): number {
  const pricing = getModelPricing(provider, model);
  const inCost = (Math.max(0, inputTokens) / 1_000_000) * pricing.inputPer1M;
  const outCost = (Math.max(0, outputTokens) / 1_000_000) * pricing.outputPer1M;
  return Number((inCost + outCost).toFixed(6));
}

export function formatTokens(n: number): string {
  const v = Math.max(0, Math.round(n));
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}M`;
  return v.toLocaleString("pt-BR");
}

export function formatUsd(usd: number): string {
  const v = Math.max(0, Number(usd) || 0);
  if (v > 0 && v < 0.01) {
    return `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
  }
  return `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatBrl(usd: number): string {
  const brl = Math.max(0, Number(usd) || 0) * USD_TO_BRL_ESTIMATE;
  if (brl > 0 && brl < 0.01) {
    return `R$ ${brl.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
  }
  return brl.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function currentMonthKey(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? String(date.getUTCFullYear());
  const month = parts.find((p) => p.type === "month")?.value ?? String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function brDateKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${day}`;
}

export function formatMonthLabel(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/);
  if (!m) return ym;
  const dt = new Date(`${m[1]}-${m[2]}-15T12:00:00Z`);
  return dt.toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
}
