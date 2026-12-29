/**
 * Política simplificada de navegação, bloqueio direto por URL e flags de ação por perfil.
 * Módulo puro: zero queries ao banco e zero nomes de tenant.
 */

export type ProfileActionFlags = {
  canApproveDeals: boolean;
  canAssignLeads: boolean;
  canEditGoals: boolean;
  canExportReports: boolean;
  canDeleteRecords: boolean;
  canManageSettings: boolean;
  canManageAgents: boolean;
  canManageCms: boolean;
  canViewTeamPerformance: boolean;
  canManageCalendar: boolean;
};

export type CanonicalProfileKey =
  | "administrador"
  | "diretor"
  | "commercial_manager"
  | "commercial_executive"
  | "commercial_analyst"
  | "atendente"
  | "default";

export type ProfileAccessRule = {
  /** Lista mínima de hrefs permitidos no menu simplificado, ou "*" para acesso total. */
  allowedHrefs: string[] | "*";
  actions: ProfileActionFlags;
};

export const PROFILE_ACCESS_RULES: Record<CanonicalProfileKey, ProfileAccessRule> = {
  administrador: {
    allowedHrefs: "*",
    actions: {
      canApproveDeals: true,
      canAssignLeads: true,
      canEditGoals: true,
      canExportReports: true,
      canDeleteRecords: true,
      canManageSettings: true,
      canManageAgents: true,
      canManageCms: true,
      canViewTeamPerformance: true,
      canManageCalendar: true,
    },
  },
  diretor: {
    allowedHrefs: [
      "/app",
      "/app/deals",
      "/app/lead-intelligence",
      "/app/crm/companies",
      "/app/calendar",
      "/app/reports",
      "/app/cms",
    ],
    actions: {
      canApproveDeals: true,
      canAssignLeads: false,
      canEditGoals: true,
      canExportReports: true,
      canDeleteRecords: false,
      canManageSettings: false,
      canManageAgents: false,
      canManageCms: true,
      canViewTeamPerformance: true,
      canManageCalendar: true,
    },
  },
  commercial_manager: {
    allowedHrefs: [
      "/app",
      "/app/inbox?area=commercial",
      "/app/contacts",
      "/app/deals",
      "/app/lead-intelligence",
      "/app/crm/companies",
      "/app/crm/products",
      "/app/calendar",
      "/app/crm/activities",
      "/app/reports",
      "/app/imports",
    ],
    actions: {
      canApproveDeals: true,
      canAssignLeads: true,
      canEditGoals: true,
      canExportReports: true,
      canDeleteRecords: false,
      canManageSettings: false,
      canManageAgents: false,
      canManageCms: false,
      canViewTeamPerformance: true,
      canManageCalendar: true,
    },
  },
  commercial_executive: {
    allowedHrefs: [
      "/app",
      "/app/inbox?area=commercial",
      "/app/contacts",
      "/app/deals",
      "/app/calendar",
      "/app/crm/activities",
    ],
    actions: {
      canApproveDeals: false,
      canAssignLeads: false,
      canEditGoals: false,
      canExportReports: false,
      canDeleteRecords: false,
      canManageSettings: false,
      canManageAgents: false,
      canManageCms: false,
      canViewTeamPerformance: false,
      canManageCalendar: true,
    },
  },
  commercial_analyst: {
    allowedHrefs: [
      "/app",
      "/app/inbox?area=commercial",
      "/app/contacts",
      "/app/lead-intelligence",
      "/app/deals",
      "/app/calendar",
      "/app/crm/activities",
      "/app/forms",
    ],
    actions: {
      canApproveDeals: false,
      canAssignLeads: true,
      canEditGoals: false,
      canExportReports: true,
      canDeleteRecords: false,
      canManageSettings: false,
      canManageAgents: false,
      canManageCms: false,
      canViewTeamPerformance: false,
      canManageCalendar: true,
    },
  },
  atendente: {
    allowedHrefs: [
      "/app",
      "/app/inbox?area=commercial",
      "/app/inbox?area=relationship",
      "/app/inbox?area=public",
      "/app/tickets",
      "/app/contacts",
      "/app/calendar",
      "/app/templates",
    ],
    actions: {
      canApproveDeals: false,
      canAssignLeads: false,
      canEditGoals: false,
      canExportReports: false,
      canDeleteRecords: false,
      canManageSettings: false,
      canManageAgents: false,
      canManageCms: false,
      canViewTeamPerformance: false,
      canManageCalendar: true,
    },
  },
  default: {
    allowedHrefs: ["/app", "/app/contacts", "/app/deals", "/app/reports"],
    actions: {
      canApproveDeals: false,
      canAssignLeads: false,
      canEditGoals: false,
      canExportReports: false,
      canDeleteRecords: false,
      canManageSettings: false,
      canManageAgents: false,
      canManageCms: false,
      canViewTeamPerformance: false,
      canManageCalendar: false,
    },
  },
};

function resolveProfileKey(profile?: string | null, isSuperAdmin?: boolean): CanonicalProfileKey {
  if (isSuperAdmin) return "administrador";
  const key = String(profile ?? "").toLowerCase().trim();
  if (key === "administrador" || key === "admin" || key === "owner") return "administrador";
  if (key === "diretor" || key === "director") return "diretor";
  if (
    key === "commercial_manager" ||
    key === "gestor" ||
    key === "supervisor" ||
    key === "coordenador"
  ) {
    return "commercial_manager";
  }
  if (key === "commercial_executive") return "commercial_executive";
  if (key === "commercial_analyst" || key === "analista") return "commercial_analyst";
  if (key === "atendente" || key === "agent") return "atendente";
  return "default";
}

/** Retorna a regra de acesso e ações para o perfil informado. */
export function getProfileAccessPolicy(
  profile?: string | null,
  isSuperAdmin?: boolean,
): ProfileAccessRule & { key: CanonicalProfileKey } {
  const key = resolveProfileKey(profile, isSuperAdmin);
  return { key, ...PROFILE_ACCESS_RULES[key] };
}

/**
 * Apenas Administrador, Diretor e Gerente Comercial podem transferir leads/contatos entre executivos.
 */
export function canTransferContacts(ctx: {
  profile: string;
  isSuperAdmin?: boolean;
  isReadOnlyGroupViewer?: boolean;
}): boolean {
  if (ctx.isReadOnlyGroupViewer) return false;
  return (
    Boolean(ctx.isSuperAdmin) ||
    ctx.profile === "administrador" ||
    ctx.profile === "diretor" ||
    ctx.profile === "gestor"
  );
}

/** Retorna apenas as flags finas de ação permitidas para o perfil. */
export function getProfileActionFlags(
  profile?: string | null,
  isSuperAdmin?: boolean,
): ProfileActionFlags {
  return getProfileAccessPolicy(profile, isSuperAdmin).actions;
}

function normalizeRoutePath(input: string): string {
  const base = input.split("?")[0]?.split("#")[0]?.trim() || "/";
  if (base.length > 1 && base.endsWith("/")) {
    return base.slice(0, -1);
  }
  return base;
}

/**
 * Valida se um `pathname` (sem prefixo de tenant) pode ser acessado diretamente
 * com base na lista de hrefs permitidos para o perfil.
 * - `/app` exato é sempre permitido.
 * - SuperAdmin (ou lista contendo `"*"`) tem acesso irrestrito.
 * - Para demais rotas, faz prefix match estrito no path base (ex.: `/app/deals` libera `/app/deals/123`).
 */
export function isRouteAllowedForProfile(
  pathname: string,
  allowedHrefs: string[] | "*",
  isSuperAdmin?: boolean,
): boolean {
  if (isSuperAdmin || allowedHrefs === "*") return true;
  if (allowedHrefs.includes("*")) return true;

  const cleanPath = normalizeRoutePath(pathname);
  if (
    cleanPath === "/app" ||
    cleanPath === "/" ||
    cleanPath === "/app/profile" ||
    cleanPath.startsWith("/app/profile/") ||
    cleanPath === "/app/ajuda" ||
    cleanPath.startsWith("/app/ajuda/")
  ) {
    return true;
  }

  const allowedBasePaths = new Set(
    allowedHrefs
      .map((href) => normalizeRoutePath(href))
      .filter((base) => base !== "/app" && base !== "/"),
  );

  for (const base of allowedBasePaths) {
    if (cleanPath === base || cleanPath.startsWith(`${base}/`)) {
      return true;
    }
  }

  return false;
}
