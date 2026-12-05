/**
 * Automações (PRD §15): gatilho → condições → ações, com dry-run,
 * versionamento, prevenção de loop e registro de execuções.
 */

export type TriggerType =
  | "contact_created"
  | "deal_created"
  | "deal_stage_changed"
  | "deal_won"
  | "deal_lost"
  | "ticket_created"
  | "ticket_status_changed"
  | "ticket_sla_warning"
  | "ticket_sla_breached"
  | "conversation_handoff"
  | "lead_scored";

export const TRIGGERS: { key: TriggerType; label: string; entity: string }[] = [
  { key: "contact_created", label: "Contato criado", entity: "contact" },
  { key: "deal_created", label: "Negócio criado", entity: "deal" },
  { key: "deal_stage_changed", label: "Negócio mudou de etapa", entity: "deal" },
  { key: "deal_won", label: "Negócio ganho", entity: "deal" },
  { key: "deal_lost", label: "Negócio perdido", entity: "deal" },
  { key: "ticket_created", label: "Chamado criado", entity: "ticket" },
  { key: "ticket_status_changed", label: "Chamado mudou de status", entity: "ticket" },
  { key: "ticket_sla_warning", label: "SLA do chamado em alerta (≥ 75%)", entity: "ticket" },
  { key: "ticket_sla_breached", label: "SLA do chamado violado", entity: "ticket" },
  { key: "conversation_handoff", label: "Conversa transferida para humano", entity: "conversation" },
  { key: "lead_scored", label: "Lead pontuado (Lead Intelligence)", entity: "contact" },
];

export type ConditionOp = "eq" | "neq" | "contains" | "gt" | "lt" | "exists" | "in";

export interface Condition {
  field: string;
  op: ConditionOp;
  value?: string | number | null;
}

export type ActionType =
  | "assign_user"
  | "set_priority"
  | "set_ticket_status"
  | "add_tag"
  | "create_activity"
  | "create_ticket"
  | "create_deal"
  | "notify"
  | "webhook";

export const ACTION_TYPES: { key: ActionType; label: string; params: { key: string; label: string; placeholder?: string }[] }[] = [
  { key: "notify", label: "Notificar equipe (central de notificações)", params: [{ key: "title", label: "Título", placeholder: "Chamado crítico: {{subject}}" }, { key: "body", label: "Mensagem" }] },
  { key: "create_activity", label: "Criar tarefa", params: [{ key: "title", label: "Título da tarefa", placeholder: "Ligar para {{name}}" }, { key: "due_hours", label: "Prazo (horas)", placeholder: "24" }] },
  { key: "add_tag", label: "Adicionar tag ao contato", params: [{ key: "tag", label: "Tag", placeholder: "cliente-vip" }] },
  { key: "assign_user", label: "Atribuir responsável (e-mail do usuário)", params: [{ key: "email", label: "E-mail do responsável" }] },
  { key: "set_priority", label: "Definir prioridade do chamado", params: [{ key: "priority", label: "Prioridade (P1–P4)", placeholder: "P2" }] },
  { key: "set_ticket_status", label: "Alterar status do chamado", params: [{ key: "status", label: "Status", placeholder: "escalated" }] },
  { key: "create_ticket", label: "Abrir chamado", params: [{ key: "subject", label: "Assunto", placeholder: "Onboarding de {{title}}" }, { key: "priority", label: "Prioridade", placeholder: "P3" }] },
  { key: "create_deal", label: "Criar negócio (funil padrão)", params: [{ key: "title", label: "Título", placeholder: "Oportunidade - {{name}}" }, { key: "value", label: "Valor", placeholder: "0" }] },
  { key: "webhook", label: "Chamar webhook (POST JSON)", params: [{ key: "url", label: "URL https://" }] },
];

export interface AutomationAction {
  type: ActionType;
  params: Record<string, string>;
}

export interface AutomationDef {
  id: string;
  name: string;
  trigger_type: TriggerType;
  conditions: Condition[];
  actions: AutomationAction[];
  status: "active" | "paused" | "draft";
}

export function getPath(obj: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc && typeof acc === "object") return (acc as Record<string, unknown>)[key];
    return undefined;
  }, obj);
}

export function conditionMatches(c: Condition, payload: Record<string, unknown>): boolean {
  const raw = getPath(payload, c.field);
  const target = c.value;
  switch (c.op) {
    case "exists":
      return raw !== null && raw !== undefined && String(raw).trim() !== "";
    case "eq":
      return String(raw ?? "").toLowerCase() === String(target ?? "").toLowerCase();
    case "neq":
      return String(raw ?? "").toLowerCase() !== String(target ?? "").toLowerCase();
    case "contains":
      if (Array.isArray(raw)) return raw.some((x) => String(x).toLowerCase().includes(String(target ?? "").toLowerCase()));
      return String(raw ?? "").toLowerCase().includes(String(target ?? "").toLowerCase());
    case "gt":
      return Number(raw) > Number(target);
    case "lt":
      return Number(raw) < Number(target);
    case "in":
      return String(target ?? "")
        .split(",")
        .map((x) => x.trim().toLowerCase())
        .includes(String(raw ?? "").toLowerCase());
    default:
      return false;
  }
}

export function allConditionsMatch(conditions: Condition[], payload: Record<string, unknown>): boolean {
  return (conditions ?? []).every((c) => conditionMatches(c, payload));
}

/** Substitui {{campo}} pelos valores do payload. */
export function interpolate(template: string, payload: Record<string, unknown>): string {
  return String(template ?? "").replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => {
    const v = getPath(payload, key);
    return v === null || v === undefined ? "" : String(v);
  });
}

export const MAX_AUTOMATION_DEPTH = 3;

export interface PlannedStep {
  type: ActionType;
  params: Record<string, string>;
  description: string;
}

/** Planeja as ações (usado no dry-run e na execução real). */
export function planActions(def: Pick<AutomationDef, "actions">, payload: Record<string, unknown>): PlannedStep[] {
  return (def.actions ?? []).map((a) => {
    const params = Object.fromEntries(Object.entries(a.params ?? {}).map(([k, v]) => [k, interpolate(v, payload)]));
    const label = ACTION_TYPES.find((x) => x.key === a.type)?.label ?? a.type;
    const detail = Object.entries(params)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}: ${v}`)
      .join(" · ");
    return { type: a.type, params, description: detail ? `${label} (${detail})` : label };
  });
}

/** Valida que a URL de webhook é https pública (mitigação SSRF – PRD §19.5). */
export function isSafeWebhookUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
    if (host === "[::1]" || host.startsWith("[fc") || host.startsWith("[fd")) return false;
    return true;
  } catch {
    return false;
  }
}
