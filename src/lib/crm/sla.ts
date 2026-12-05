/**
 * Chamados & SLA (PRD §13): matriz de prioridade impacto × urgência,
 * políticas padrão P1–P4, cálculo de prazos em horário útil, pausas e
 * níveis de alerta (50%, 75%, 90% e violação).
 */

export type Impact = "individual" | "group" | "company" | "service_down";
export type Urgency = "low" | "medium" | "high" | "critical";
export type Priority = "P1" | "P2" | "P3" | "P4";

export type TicketStatus =
  | "new"
  | "triage"
  | "in_progress"
  | "pending_customer"
  | "pending_third_party"
  | "escalated"
  | "resolved"
  | "closed"
  | "cancelled"
  | "reopened";

export const IMPACT_LABELS: Record<Impact, string> = {
  individual: "Individual / baixo",
  group: "Grupo",
  company: "Empresa",
  service_down: "Serviço indisponível",
};

export const URGENCY_LABELS: Record<Urgency, string> = {
  low: "Baixa",
  medium: "Média",
  high: "Alta",
  critical: "Crítica",
};

export const STATUS_LABELS: Record<TicketStatus, string> = {
  new: "Novo",
  triage: "Triagem",
  in_progress: "Em atendimento",
  pending_customer: "Pendente cliente",
  pending_third_party: "Pendente terceiro",
  escalated: "Escalado",
  resolved: "Resolvido",
  closed: "Fechado",
  cancelled: "Cancelado",
  reopened: "Reaberto",
};

export const TYPE_LABELS: Record<string, string> = {
  incident: "Incidente",
  request: "Solicitação",
  problem: "Problema",
  change: "Mudança",
  question: "Dúvida",
};

/** Matriz padrão (editável por empresa em settings.priority_matrix). */
export const DEFAULT_PRIORITY_MATRIX: Record<Impact, Record<Urgency, Priority>> = {
  individual: { low: "P4", medium: "P4", high: "P3", critical: "P2" },
  group: { low: "P4", medium: "P3", high: "P2", critical: "P1" },
  company: { low: "P3", medium: "P2", high: "P1", critical: "P1" },
  service_down: { low: "P2", medium: "P1", high: "P1", critical: "P1" },
};

export function computePriority(
  impact: Impact,
  urgency: Urgency,
  matrix: Record<Impact, Record<Urgency, Priority>> = DEFAULT_PRIORITY_MATRIX,
): Priority {
  return matrix[impact]?.[urgency] ?? DEFAULT_PRIORITY_MATRIX[impact]?.[urgency] ?? "P3";
}

export interface SlaPolicyInput {
  priority: Priority;
  name: string;
  first_response_minutes: number;
  update_minutes: number;
  resolution_minutes: number;
  business_hours_only: boolean;
}

/** Política exemplo do PRD §13.2 (1 dia útil = 9 h). */
export const DEFAULT_SLA_POLICIES: SlaPolicyInput[] = [
  { priority: "P1", name: "Crítico (P1)", first_response_minutes: 15, update_minutes: 30, resolution_minutes: 240, business_hours_only: false },
  { priority: "P2", name: "Alto (P2)", first_response_minutes: 60, update_minutes: 120, resolution_minutes: 480, business_hours_only: true },
  { priority: "P3", name: "Médio (P3)", first_response_minutes: 240, update_minutes: 540, resolution_minutes: 1620, business_hours_only: true },
  { priority: "P4", name: "Baixo (P4)", first_response_minutes: 540, update_minutes: 1080, resolution_minutes: 2700, business_hours_only: true },
];

export interface BusinessHours {
  days: number[]; // 0 = domingo … 6 = sábado
  start: string; // "09:00"
  end: string; // "18:00"
  holidays?: string[]; // "YYYY-MM-DD"
  tzOffsetMinutes?: number; // padrão -180 (Brasília)
}

export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  days: [1, 2, 3, 4, 5],
  start: "09:00",
  end: "18:00",
  holidays: [],
  tzOffsetMinutes: -180,
};

function hm(s: string) {
  const [h, m] = s.split(":").map((x) => Number(x) || 0);
  return h * 60 + m;
}

/**
 * Soma minutos considerando somente o horário útil configurado.
 * Trabalha em "hora local" deslocando pelo offset do fuso (Brasília não tem horário de verão).
 */
export function addBusinessMinutes(start: Date, minutes: number, bh: BusinessHours = DEFAULT_BUSINESS_HOURS): Date {
  const offset = (bh.tzOffsetMinutes ?? -180) * 60_000;
  const open = hm(bh.start);
  const close = hm(bh.end);
  if (close <= open || bh.days.length === 0) return new Date(start.getTime() + minutes * 60_000);

  // cursor em "hora local" representado como UTC deslocado
  let cursor = new Date(start.getTime() + offset);
  let remaining = Math.max(0, Math.round(minutes));
  const holidays = new Set(bh.holidays ?? []);
  let guard = 0;

  while (guard++ < 10_000) {
    const day = cursor.getUTCDay();
    const dateKey = cursor.toISOString().slice(0, 10);
    const minuteOfDay = cursor.getUTCHours() * 60 + cursor.getUTCMinutes();
    const isWorkDay = bh.days.includes(day) && !holidays.has(dateKey);

    if (!isWorkDay || minuteOfDay >= close) {
      // avança para a abertura do próximo dia
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate() + 1, 0, open));
      continue;
    }
    if (minuteOfDay < open) {
      cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate(), 0, open));
      continue;
    }
    if (remaining === 0) break;
    const available = close - minuteOfDay;
    if (remaining <= available) {
      cursor = new Date(cursor.getTime() + remaining * 60_000);
      remaining = 0;
      break;
    }
    remaining -= available;
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate() + 1, 0, open));
  }
  return new Date(cursor.getTime() - offset);
}

export function computeDueDates(
  createdAt: Date,
  policy: Pick<SlaPolicyInput, "first_response_minutes" | "resolution_minutes" | "business_hours_only">,
  bh: BusinessHours = DEFAULT_BUSINESS_HOURS,
) {
  const add = (mins: number) =>
    policy.business_hours_only ? addBusinessMinutes(createdAt, mins, bh) : new Date(createdAt.getTime() + mins * 60_000);
  return {
    firstResponseDueAt: add(policy.first_response_minutes),
    resolutionDueAt: add(policy.resolution_minutes),
  };
}

/** Status que pausam o relógio de resolução (PRD §7.3 item 4). */
export const PAUSING_STATUSES: TicketStatus[] = ["pending_customer", "pending_third_party"];
export const FINAL_STATUSES: TicketStatus[] = ["resolved", "closed", "cancelled"];
export const OPEN_STATUSES: TicketStatus[] = ["new", "triage", "in_progress", "pending_customer", "pending_third_party", "escalated", "reopened"];

export type SlaState = "ok" | "warning_50" | "warning_75" | "warning_90" | "breached" | "paused" | "met";

/**
 * Avalia o estado do SLA de resolução. `pausedMinutes` é estendido ao prazo,
 * e um chamado pausado agora não avança o relógio.
 */
export function evaluateSla(input: {
  createdAt: Date;
  dueAt: Date | null;
  now?: Date;
  status: TicketStatus;
  pausedMinutes?: number;
  pausedAt?: Date | null;
  resolvedAt?: Date | null;
}): { state: SlaState; percent: number; remainingMinutes: number; level: 0 | 50 | 75 | 90 | 100 } {
  const now = input.now ?? new Date();
  if (!input.dueAt) return { state: "ok", percent: 0, remainingMinutes: Infinity, level: 0 };

  const extra = (input.pausedMinutes ?? 0) * 60_000;
  const due = input.dueAt.getTime() + extra;
  const reference = FINAL_STATUSES.includes(input.status) && input.resolvedAt
    ? input.resolvedAt.getTime()
    : input.pausedAt
      ? input.pausedAt.getTime()
      : now.getTime();

  const total = Math.max(1, due - input.createdAt.getTime());
  const elapsed = reference - input.createdAt.getTime();
  const percent = Math.max(0, Math.round((elapsed / total) * 100));
  const remainingMinutes = Math.round((due - reference) / 60_000);

  if (FINAL_STATUSES.includes(input.status)) {
    return { state: reference <= due ? "met" : "breached", percent, remainingMinutes, level: reference <= due ? 0 : 100 };
  }
  if (input.pausedAt || PAUSING_STATUSES.includes(input.status)) {
    return { state: "paused", percent, remainingMinutes, level: 0 };
  }
  if (percent >= 100) return { state: "breached", percent, remainingMinutes, level: 100 };
  if (percent >= 90) return { state: "warning_90", percent, remainingMinutes, level: 90 };
  if (percent >= 75) return { state: "warning_75", percent, remainingMinutes, level: 75 };
  if (percent >= 50) return { state: "warning_50", percent, remainingMinutes, level: 50 };
  return { state: "ok", percent, remainingMinutes, level: 0 };
}

export function formatRemaining(minutes: number): string {
  if (!Number.isFinite(minutes)) return "—";
  const neg = minutes < 0;
  const m = Math.abs(minutes);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  const txt = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${mm}min` : `${mm}min`;
  return neg ? `atrasado ${txt}` : txt;
}

/** Transições permitidas; resolução exige solução (PRD §7.3 item 7). */
export function validateTransition(
  from: TicketStatus,
  to: TicketStatus,
  data: { solution?: string | null; reason?: string | null },
): string | null {
  if (from === to) return null;
  if (from === "closed" && to !== "reopened") return "Chamado fechado só pode ser reaberto.";
  if (from === "cancelled" && to !== "reopened") return "Chamado cancelado só pode ser reaberto.";
  if (to === "resolved" && !String(data.solution ?? "").trim()) {
    return "Para resolver o chamado informe a solução aplicada.";
  }
  if (to === "cancelled" && !String(data.reason ?? "").trim()) {
    return "Informe o motivo do cancelamento.";
  }
  return null;
}

/** Agente não reduz prioridade P1 sem motivo (PRD §13.4). */
export function validatePriorityChange(from: Priority, to: Priority, reason?: string | null): string | null {
  if (from === "P1" && to !== "P1" && !String(reason ?? "").trim()) {
    return "Reduzir a prioridade de um chamado P1 exige motivo.";
  }
  return null;
}
