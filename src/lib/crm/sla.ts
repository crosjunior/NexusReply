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

export const PRIORITY_LABELS: Record<Priority, string> = {
  P1: "Crítico",
  P2: "Alto",
  P3: "Médio",
  P4: "Baixo",
};

export function formatPriorityLabel(p: Priority | string): string {
  const label = PRIORITY_LABELS[p as Priority];
  return label ? `${p} - ${label}` : String(p);
}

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

export interface TicketStatusMeta {
  status: TicketStatus;
  label: string;
  description: string;
  nextStep: string;
  badgeClass: string;
  dotClass: string;
  pausesSla?: boolean;
}

export const STATUS_META: Record<TicketStatus, TicketStatusMeta> = {
  new: {
    status: "new",
    label: "Novo",
    description: "Chamado recém-aberto, aguardando primeira leitura e classificação.",
    nextStep: "Iniciar triagem para definir fila, categoria, prioridade e responsável.",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-white/10 dark:text-slate-200 dark:border-white/15",
    dotClass: "bg-slate-500",
  },
  triage: {
    status: "triage",
    label: "Triagem",
    description: "Em análise inicial para validar impacto, urgência, categoria e equipe responsável.",
    nextStep: "Atribuir um profissional responsável e avançar para Em atendimento.",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30",
    dotClass: "bg-sky-500",
  },
  in_progress: {
    status: "in_progress",
    label: "Em atendimento",
    description: "Profissional atuando ativamente no diagnóstico e execução da solução.",
    nextStep: "Enviar atualização ao solicitante, registrar solução ou pausar se depender de retorno.",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30",
    dotClass: "bg-blue-500",
  },
  pending_customer: {
    status: "pending_customer",
    label: "Pendente cliente",
    description: "Aguardando retorno, evidência ou validação do solicitante (relógio de SLA pausado).",
    nextStep: "Assim que o cliente responder, retomar para Em atendimento.",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30",
    dotClass: "bg-amber-500",
    pausesSla: true,
  },
  pending_third_party: {
    status: "pending_third_party",
    label: "Pendente terceiro",
    description: "Aguardando ação de fornecedor, parceiro ou setor externo (relógio de SLA pausado).",
    nextStep: "Acompanhar o prazo do terceiro e retomar Em atendimento ao receber retorno.",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30",
    dotClass: "bg-orange-500",
    pausesSla: true,
  },
  escalated: {
    status: "escalated",
    label: "Escalado",
    description: "Encaminhado para nível superior ou especialista devido à complexidade ou criticidade.",
    nextStep: "Especialista assume o diagnóstico técnico e conduz até a resolução.",
    badgeClass: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30",
    dotClass: "bg-purple-500",
  },
  resolved: {
    status: "resolved",
    label: "Resolvido",
    description: "Solução aplicada e documentada com código de solução; aguardando confirmação final.",
    nextStep: "Confirmar satisfação com o solicitante e encerrar como Fechado (ou Reaberto se persistir).",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30",
    dotClass: "bg-emerald-500",
  },
  closed: {
    status: "closed",
    label: "Fechado",
    description: "Chamado encerrado definitivamente com histórico e métricas de SLA consolidados.",
    nextStep: "Nenhuma ação pendente; utilize Reaberto apenas se o problema voltar a ocorrer.",
    badgeClass: "bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-white/10 dark:text-zinc-300 dark:border-white/15",
    dotClass: "bg-zinc-500",
  },
  reopened: {
    status: "reopened",
    label: "Reaberto",
    description: "Chamado anteriormente resolvido ou fechado que precisou retornar para a fila ativa.",
    nextStep: "Revisar a causa raiz anterior e mover imediatamente para Em atendimento.",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30",
    dotClass: "bg-rose-500",
  },
  cancelled: {
    status: "cancelled",
    label: "Cancelado",
    description: "Chamado encerrado sem execução (duplicidade, abertura indevida ou desistência).",
    nextStep: "Nenhuma ação necessária; o motivo permanece registrado na auditoria.",
    badgeClass: "bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30",
    dotClass: "bg-red-500",
  },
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

export interface HolidayEntry {
  date: string; // "YYYY-MM-DD"
  name?: string;
  type?: string; // "national" | "custom" | ...
}

export interface SlaPolicyInput {
  priority: Priority;
  name: string;
  description?: string | null;
  criteria?: string[];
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
  holiday_details?: HolidayEntry[];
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
