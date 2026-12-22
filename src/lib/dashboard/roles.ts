import type { AccessProfile } from "@/lib/crm/rbac";

export type DashboardRole =
  | "director"
  | "commercial_manager"
  | "commercial_executive"
  | "commercial_analyst";

export const DASHBOARD_ROLES: DashboardRole[] = [
  "director",
  "commercial_manager",
  "commercial_executive",
  "commercial_analyst",
];

export interface DashboardRoleMeta {
  key: DashboardRole;
  label: string;
  shortLabel: string;
  description: string;
  scopeSummary: string;
  canExportPdf: boolean;
  canUseChatInteractive: boolean;
  canViewChatReadOnly: boolean;
}

export const DASHBOARD_ROLE_META: Record<DashboardRole, DashboardRoleMeta> = {
  director: {
    key: "director",
    label: "Diretoria",
    shortLabel: "Diretoria",
    description: "Macrogestão, ritmo de metas, aprovações de alçada e agenda consolidada.",
    scopeSummary: "Global do empreendimento",
    canExportPdf: true,
    canUseChatInteractive: false,
    canViewChatReadOnly: true,
  },
  commercial_manager: {
    key: "commercial_manager",
    label: "Gerente Comercial",
    shortLabel: "Gerente",
    description: "Distribuição de leads, carteira de marcas, metas da equipe, SLA e supervisão de Inbox.",
    scopeSummary: "Toda a equipe comercial",
    canExportPdf: true,
    canUseChatInteractive: true,
    canViewChatReadOnly: true,
  },
  commercial_executive: {
    key: "commercial_executive",
    label: "Executivo Comercial",
    shortLabel: "Executivo",
    description: "Modo Foco Total: seus alertas da Milla IA, FUPs do dia, carteira e agenda própria.",
    scopeSummary: "Exclusivamente sua carteira",
    canExportPdf: false,
    canUseChatInteractive: true,
    canViewChatReadOnly: true,
  },
  commercial_analyst: {
    key: "commercial_analyst",
    label: "Analista Comercial",
    shortLabel: "Analista",
    description: "Triagem, limpeza de base, esteira de aquecimento, confirmação de reuniões e Radar IA.",
    scopeSummary: "Fila operacional do empreendimento",
    canExportPdf: false,
    canUseChatInteractive: true,
    canViewChatReadOnly: true,
  },
};

export type DashboardWidget =
  | "kpi_goal_global"
  | "kpi_goal_individual"
  | "kpi_pipeline"
  | "kpi_meetings"
  | "kpi_omnichannel"
  | "chart_goal_6m"
  | "chart_pipeline_health"
  | "chart_exec_goal_bars"
  | "pending_approvals"
  | "distribution_queue"
  | "brand_assignments"
  | "handoff_alerts"
  | "chat_drawer"
  | "fup_queue"
  | "lead_intelligence"
  | "meetings_schedule"
  | "triage_queue"
  | "operational_checklist"
  | "demand_radar"
  | "export_pdf";

export type WidgetPermission = "none" | "read" | "execute";

/** Matriz de Acesso e Visibilidade — Seção 2 da especificação. */
export const ACCESS_MATRIX: Record<DashboardWidget, Record<DashboardRole, WidgetPermission>> = {
  kpi_goal_global: { director: "execute", commercial_manager: "execute", commercial_executive: "none", commercial_analyst: "none" },
  kpi_goal_individual: { director: "none", commercial_manager: "none", commercial_executive: "execute", commercial_analyst: "none" },
  kpi_pipeline: { director: "execute", commercial_manager: "execute", commercial_executive: "execute", commercial_analyst: "none" },
  kpi_meetings: { director: "execute", commercial_manager: "execute", commercial_executive: "execute", commercial_analyst: "execute" },
  kpi_omnichannel: { director: "execute", commercial_manager: "execute", commercial_executive: "execute", commercial_analyst: "execute" },
  chart_goal_6m: { director: "execute", commercial_manager: "none", commercial_executive: "none", commercial_analyst: "none" },
  chart_pipeline_health: { director: "execute", commercial_manager: "none", commercial_executive: "execute", commercial_analyst: "none" },
  chart_exec_goal_bars: { director: "read", commercial_manager: "execute", commercial_executive: "none", commercial_analyst: "none" },
  pending_approvals: { director: "execute", commercial_manager: "read", commercial_executive: "none", commercial_analyst: "none" },
  distribution_queue: { director: "read", commercial_manager: "execute", commercial_executive: "none", commercial_analyst: "execute" },
  brand_assignments: { director: "read", commercial_manager: "execute", commercial_executive: "none", commercial_analyst: "none" },
  handoff_alerts: { director: "read", commercial_manager: "execute", commercial_executive: "execute", commercial_analyst: "execute" },
  chat_drawer: { director: "read", commercial_manager: "execute", commercial_executive: "execute", commercial_analyst: "execute" },
  fup_queue: { director: "read", commercial_manager: "read", commercial_executive: "execute", commercial_analyst: "none" },
  lead_intelligence: { director: "none", commercial_manager: "read", commercial_executive: "execute", commercial_analyst: "execute" },
  meetings_schedule: { director: "execute", commercial_manager: "execute", commercial_executive: "execute", commercial_analyst: "execute" },
  triage_queue: { director: "none", commercial_manager: "read", commercial_executive: "none", commercial_analyst: "execute" },
  operational_checklist: { director: "none", commercial_manager: "read", commercial_executive: "none", commercial_analyst: "execute" },
  demand_radar: { director: "none", commercial_manager: "read", commercial_executive: "none", commercial_analyst: "execute" },
  export_pdf: { director: "execute", commercial_manager: "execute", commercial_executive: "none", commercial_analyst: "none" },
};

export function getWidgetPermission(role: DashboardRole, widget: DashboardWidget): WidgetPermission {
  return ACCESS_MATRIX[widget][role];
}

export function isDashboardRole(value: string | null | undefined): value is DashboardRole {
  return Boolean(value && DASHBOARD_ROLES.includes(value as DashboardRole));
}

/** Perfis autorizados por padrão a visualizar a barra "Visão por Perfil" no dashboard. */
export const DEFAULT_ROLE_SWITCHER_PROFILES: AccessProfile[] = [
  "administrador",
  "diretor",
  "gestor",
];

/** Lê os perfis autorizados a ver a barra "Visão por Perfil" a partir de `workspaces.settings`. */
export function resolveAllowedRoleSwitcherProfiles(
  settings?: Record<string, unknown> | null,
): AccessProfile[] {
  const raw = settings?.dashboard_role_switcher_profiles;
  if (!Array.isArray(raw)) return [...DEFAULT_ROLE_SWITCHER_PROFILES];
  const valid = new Set<AccessProfile>([
    "administrador",
    "diretor",
    "gestor",
    "supervisor",
    "coordenador",
    "analista",
    "atendente",
    "visualizador",
  ]);
  return raw
    .map((item) => String(item).toLowerCase().trim() as AccessProfile)
    .filter((item) => valid.has(item));
}

/**
 * Resolve o perfil do Painel de Ação a partir do RBAC existente sem breaking changes.
 * A barra "Visão por Perfil" só aparece para Super Admin (Administrador Global) e para
 * os Perfis de Acesso autorizados pelo Administrador da Empresa em Pessoas & RBAC
 * (padrão: Administrador, Diretor e Gerente Comercial/Gestor).
 * Todos os demais perfis visualizam exclusivamente o próprio painel.
 */
export function resolveDashboardRole(opts: {
  rawAccessProfile?: string | null;
  profile: AccessProfile;
  legacyRole?: string | null;
  isSuperAdmin?: boolean;
  isReadOnlyGroupViewer?: boolean;
  previewRole?: string | null;
  allowedSwitcherProfiles?: AccessProfile[] | null;
  settings?: Record<string, unknown> | null;
}): { role: DashboardRole; canSwitchRolePreview: boolean; isPreview: boolean } {
  const raw = String(opts.rawAccessProfile ?? "").toLowerCase().trim();
  const allowedList =
    opts.allowedSwitcherProfiles ?? resolveAllowedRoleSwitcherProfiles(opts.settings);
  const canSwitchRolePreview =
    !opts.isReadOnlyGroupViewer &&
    (Boolean(opts.isSuperAdmin) || allowedList.includes(opts.profile));

  let baseRole: DashboardRole;
  if (opts.isReadOnlyGroupViewer) {
    baseRole = "director";
  } else if (raw === "director" || raw === "diretor" || opts.profile === "diretor") {
    baseRole = "director";
  } else if (
    raw === "commercial_manager" ||
    raw === "gestor" ||
    raw === "coordenador" ||
    raw === "supervisor" ||
    opts.profile === "gestor" ||
    opts.profile === "coordenador" ||
    opts.profile === "supervisor"
  ) {
    baseRole = "commercial_manager";
  } else if (
    raw === "commercial_executive" ||
    raw === "atendente" ||
    opts.profile === "atendente" ||
    opts.legacyRole === "agent"
  ) {
    baseRole = "commercial_executive";
  } else if (raw === "commercial_analyst" || raw === "analista" || opts.profile === "analista") {
    baseRole = "commercial_analyst";
  } else if (opts.profile === "administrador" || opts.isSuperAdmin) {
    baseRole = "director";
  } else {
    baseRole = "director";
  }

  if (canSwitchRolePreview && isDashboardRole(opts.previewRole) && opts.previewRole !== baseRole) {
    return { role: opts.previewRole, canSwitchRolePreview, isPreview: true };
  }

  return { role: baseRole, canSwitchRolePreview, isPreview: false };
}

/** Normalização idêntica à função SQL public.normalize_brand_name(text). */
export function normalizeBrandName(raw: string): string {
  return raw
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Normaliza telefone para padrão E.164 (prioriza DDI +55 para números brasileiros). */
export function normalizePhoneE164(raw: string): string {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  if (trimmed.startsWith("+")) return `+${digits}`;
  if (digits.startsWith("55") && digits.length >= 12) return `+${digits}`;
  if (digits.length === 10 || digits.length === 11) return `+55${digits}`;
  return `+${digits}`;
}
