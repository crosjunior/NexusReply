export interface AppointmentCancelReasonOption {
  key: string;
  label: string;
}

export const APPOINTMENT_CANCEL_REASONS: readonly AppointmentCancelReasonOption[] = [
  { key: "client_request", label: "Solicitação do cliente" },
  { key: "schedule_conflict", label: "Conflito de agenda / indisponibilidade" },
  { key: "client_no_show", label: "Cliente não compareceu (no-show)" },
  { key: "rescheduled", label: "Remarcado para outra data" },
  { key: "lost_interest", label: "Cliente desistiu / perdeu interesse" },
  { key: "internal_priority", label: "Prioridade interna da equipe" },
  { key: "duplicate", label: "Agendamento duplicado / erro de registro" },
  { key: "technical_issue", label: "Problema técnico / força maior" },
  { key: "other", label: "Outro motivo" },
] as const;

export const APPOINTMENT_CANCEL_REASON_KEYS = APPOINTMENT_CANCEL_REASONS.map((r) => r.key) as [
  string,
  ...string[],
];

export function getCancelReasonLabel(key: string | null | undefined): string {
  if (!key) return "Não informado";
  const found = APPOINTMENT_CANCEL_REASONS.find((r) => r.key === key);
  return found ? found.label : key;
}
