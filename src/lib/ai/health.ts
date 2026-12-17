/**
 * Rastreamento leve em memória da saúde dos provedores de IA.
 * Permite que o widget do chatbot detecte rapidamente falhas de faturamento (HTTP 402),
 * credenciais inválidas (401/403) ou indisponibilidade (5xx/429) e apresente
 * o formulário de contato e canais alternativos em vez de deixar o cliente sem resposta.
 */

export type AiHealthFailureReason =
  | "billing_depleted"
  | "auth_error"
  | "rate_limited"
  | "provider_error"
  | "no_provider";

export interface AiHealthSnapshot {
  degraded: boolean;
  reason: AiHealthFailureReason | "ok";
  provider: string | null;
  lastErrorMessage: string | null;
  lastFailureAt: number | null;
  lastSuccessAt: number | null;
  degradedUntil: number | null;
}

const BILLING_COOLDOWN_MS = 60_000; // 1 min (permite recuperação rápida assim que os créditos forem recarregados)
const TRANSIENT_COOLDOWN_MS = 45_000; // 45 s (rate limit / 5xx / timeout)

const resetListeners = new Set<() => void>();

export function onAiHealthReset(listener: () => void) {
  resetListeners.add(listener);
}

interface HealthState {
  reason: AiHealthFailureReason | "ok";
  provider: string | null;
  lastErrorMessage: string | null;
  lastFailureAt: number | null;
  lastSuccessAt: number | null;
  degradedUntil: number | null;
}

const state: HealthState = {
  reason: "ok",
  provider: null,
  lastErrorMessage: null,
  lastFailureAt: null,
  lastSuccessAt: null,
  degradedUntil: null,
};

export function classifyAiError(err: unknown): AiHealthFailureReason {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  const lower = msg.toLowerCase();

  if (
    /\b402\b/.test(lower) ||
    lower.includes("prepayment credits") ||
    lower.includes("credits are depleted") ||
    lower.includes("insufficient_quota") ||
    lower.includes("billing") ||
    lower.includes("payment required")
  ) {
    return "billing_depleted";
  }

  if (
    /\b401\b/.test(lower) ||
    /\b403\b/.test(lower) ||
    lower.includes("api_key_invalid") ||
    lower.includes("invalid api key") ||
    lower.includes("unauthorized") ||
    lower.includes("permission_denied")
  ) {
    return "auth_error";
  }

  if (/\b429\b/.test(lower) || lower.includes("rate limit") || lower.includes("resource_exhausted") || lower.includes("quota")) {
    return "rate_limited";
  }

  return "provider_error";
}

export function recordAiHealthSuccess(provider?: string | null, nowMs = Date.now()) {
  state.reason = "ok";
  state.provider = provider ?? state.provider;
  state.lastErrorMessage = null;
  state.lastSuccessAt = nowMs;
  state.degradedUntil = null;
}

export function recordAiHealthFailure(err: unknown, provider?: string | null, nowMs = Date.now()) {
  const reason = classifyAiError(err);
  const cooldownMs =
    reason === "billing_depleted" || reason === "auth_error" ? BILLING_COOLDOWN_MS : TRANSIENT_COOLDOWN_MS;
  const rawMsg = err instanceof Error ? err.message : String(err ?? "Falha no provedor de IA");

  state.reason = reason;
  state.provider = provider ?? null;
  state.lastErrorMessage = rawMsg.slice(0, 260);
  state.lastFailureAt = nowMs;
  state.degradedUntil = nowMs + cooldownMs;
}

export function getAiHealthSnapshot(nowMs = Date.now()): AiHealthSnapshot {
  const degraded = state.degradedUntil !== null && nowMs < state.degradedUntil;
  return {
    degraded,
    reason: degraded ? state.reason : "ok",
    provider: state.provider,
    lastErrorMessage: degraded ? state.lastErrorMessage : null,
    lastFailureAt: state.lastFailureAt,
    lastSuccessAt: state.lastSuccessAt,
    degradedUntil: degraded ? state.degradedUntil : null,
  };
}

export function isAiCurrentlyDegraded(nowMs = Date.now()): boolean {
  return state.degradedUntil !== null && nowMs < state.degradedUntil;
}

export function hasRecentAiSuccess(windowMs = 3 * 60_000, nowMs = Date.now()): boolean {
  return state.lastSuccessAt !== null && nowMs - state.lastSuccessAt < windowMs && !isAiCurrentlyDegraded(nowMs);
}

export function resetAiHealthState() {
  state.reason = "ok";
  state.provider = null;
  state.lastErrorMessage = null;
  state.lastFailureAt = null;
  state.lastSuccessAt = null;
  state.degradedUntil = null;
  for (const listener of resetListeners) {
    try {
      listener();
    } catch {
      // ignora
    }
  }
}
