/**
 * Tipos, constantes e helpers puros da Central de Gestão de Erros e Suporte Técnico.
 * Sem dependência de "server-only" para reuso no cliente, servidor e testes unitários.
 */

export const ERROR_TICKET_STATUSES = [
  "em_aberto",
  "pendente",
  "em_andamento",
  "concluido",
  "cancelado",
] as const;

export type ErrorTicketStatus = (typeof ERROR_TICKET_STATUSES)[number];

export const ERROR_TICKET_STATUS_META: Record<
  ErrorTicketStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  em_aberto: {
    label: "Em Aberto",
    badgeClass: "bg-red-50 text-red-700 border-red-200",
    dotClass: "bg-red-500",
  },
  pendente: {
    label: "Pendente",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
  },
  em_andamento: {
    label: "Em Andamento",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
    dotClass: "bg-blue-500",
  },
  concluido: {
    label: "Concluído",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-500",
  },
  cancelado: {
    label: "Cancelado",
    badgeClass: "bg-zinc-100 text-zinc-600 border-zinc-200",
    dotClass: "bg-zinc-400",
  },
};

export const ERROR_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type ErrorSeverity = (typeof ERROR_SEVERITIES)[number];

export const ERROR_SEVERITY_META: Record<ErrorSeverity, { label: string; badgeClass: string }> = {
  low: { label: "Baixa", badgeClass: "bg-zinc-100 text-zinc-700 border-zinc-200" },
  medium: { label: "Média", badgeClass: "bg-amber-50 text-amber-700 border-amber-200" },
  high: { label: "Alta", badgeClass: "bg-orange-50 text-orange-700 border-orange-200" },
  critical: { label: "Crítica", badgeClass: "bg-red-100 text-red-800 border-red-300" },
};

export const ERROR_CHANNELS = [
  { id: "webchat", label: "Chatbot do Site" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "instagram", label: "Instagram" },
  { id: "landing_page", label: "Landing Page" },
  { id: "crm", label: "CRM / Painel" },
  { id: "email", label: "E-mail / Notificações" },
  { id: "api", label: "API / Webhooks" },
  { id: "sistema", label: "Sistema / IA" },
] as const;

export type ErrorChannelId = (typeof ERROR_CHANNELS)[number]["id"];

export interface ErrorCatalogEntry {
  id: string;
  codigo: string;
  titulo: string;
  descricao: string;
  canal_padrao: string;
  severidade: ErrorSeverity;
  acao_recomendada: string | null;
  ativo: boolean;
  created_at: string;
  updated_at: string;
}

export interface ErrorTicketNote {
  at: string;
  author: string;
  text: string;
  action?: "note" | "status_change" | "support_escalated" | "screenshot_updated";
}

export interface ErrorTicketRow {
  id: string;
  protocolo: string;
  workspace_id: string;
  workspace_name: string;
  codigo: string;
  descricao: string;
  origem: string | null;
  canal: string;
  severidade: ErrorSeverity;
  status: ErrorTicketStatus;
  relatorio: string | null;
  imagem_url: string | null;
  fingerprint: string | null;
  ocorrencias_count: number;
  ocorrencia_at: string;
  ultima_ocorrencia_at: string;
  reportado_por_user_id: string | null;
  reportado_por_email: string | null;
  suporte_acionado_em: string | null;
  suporte_acionamentos_count: number;
  historico_notas: ErrorTicketNote[];
  meta: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export const TECH_SUPPORT_DEFAULT_EMAIL = "suporte@nexusia.work";

export function getTechSupportEmail(envValue: string | undefined = process.env.TECH_SUPPORT_EMAIL): string {
  const clean = (envValue ?? "").trim();
  return clean && clean.includes("@") ? clean : TECH_SUPPORT_DEFAULT_EMAIL;
}

export const FRIENDLY_INSTABILITY_MESSAGE =
  "Identificamos uma possível instabilidade temporária ao processar esta ação. Por favor, feche esta página, abra novamente e tente em outro momento. Nosso suporte técnico já recebeu todas as informações e está atuando na correção.";

export function buildFriendlyErrorMessage(protocol?: string | null): string {
  const clean = (protocol ?? "").trim();
  if (clean) {
    return `${FRIENDLY_INSTABILITY_MESSAGE} (Protocolo: ${clean})`;
  }
  return FRIENDLY_INSTABILITY_MESSAGE;
}

export interface ErrorForensicContext {
  feature?: string | null;
  screen?: string | null;
  actionTrigger?: string | null;
  screenData?: Record<string, unknown> | null;
  collections?: string[] | null;
  logs?: string | string[] | null;
}

const SENSITIVE_KEY_RE =
  /pass|senha|secret|token|apikey|api_key|authorization|cookie|credit|card|cvv|cpf|cnpj|private_key/i;

export function sanitizeForensicData(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (depth >= 3) return "[truncated]";
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeForensicData(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 40);
    for (const [k, v] of entries) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? "[REDACTED]" : sanitizeForensicData(v, depth + 1);
    }
    return out;
  }
  return String(value).slice(0, 200);
}

export function normalizeErrorCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (!cleaned) return "[SYS:E0R0R0]";
  if (cleaned.startsWith("[") && cleaned.endsWith("]")) return cleaned.slice(0, 40);
  return `[${cleaned.replace(/^\[+|\]+$/g, "").slice(0, 38)}]`;
}

export function normalizeOriginUrl(raw?: string | null): string | null {
  const clean = (raw ?? "").trim();
  if (!clean) return null;
  try {
    const u = new URL(clean);
    return `${u.origin}${u.pathname}`.slice(0, 400);
  } catch {
    return clean.slice(0, 400);
  }
}

/**
 * Gera fingerprint determinística para deduplicar rajadas do mesmo erro
 * sem criar centenas de chamados ou e-mails duplicados.
 */
export function buildErrorFingerprint(opts: {
  workspaceId: string;
  codigo: string;
  canal: string;
  origem?: string | null;
}): string {
  const normOrigin = normalizeOriginUrl(opts.origem) ?? "-";
  return [
    opts.workspaceId.trim().toLowerCase(),
    normalizeErrorCode(opts.codigo),
    opts.canal.trim().toLowerCase(),
    normOrigin.toLowerCase(),
  ].join("|");
}

export function generateErrorProtocol(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `ERR-${y}${m}${d}-${suffix}`;
}

export function getChannelLabel(channel?: string | null): string {
  const found = ERROR_CHANNELS.find((c) => c.id === channel);
  return found ? found.label : channel || "Sistema";
}

export function isOpenErrorStatus(status: ErrorTicketStatus): boolean {
  return status === "em_aberto" || status === "pendente" || status === "em_andamento";
}
