import { normalizeCnpj } from "@/lib/crm/import";
import { normalizeProfile } from "@/lib/crm/rbac";

export type CompanyAccessLevel = "admin" | "member" | "group_admin" | "group_readonly";

export type GroupLinkStatus = "pending" | "accepted" | "rejected" | "revoked";
export type GroupAccessMode = "read_only" | "full_admin";
export type GroupLinkDirection = "group_invite" | "company_request";
export type WorkspaceGroupType = "empresa_grupo" | "integrador";

export interface AccessibleCompany {
  workspaceId: string;
  name: string;
  tradeName: string | null;
  legalName?: string | null;
  slogan?: string | null;
  slug?: string | null;
  cnpj: string | null;
  accessLevel: CompanyAccessLevel;
  accessProfile: string;
  groupNames: string[];
  groupIds?: string[];
  groupLogoUrl?: string | null;
  isActive?: boolean;
}

export function filterActiveCompanies<T extends { isActive?: boolean }>(list: T[]): T[] {
  return list.filter((c) => c.isActive !== false);
}

export interface UserProfileRecord {
  user_id: string;
  full_name: string;
  email: string;
  company_name: string | null;
  job_title: string | null;
  department: string | null;
  avatar_url: string | null;
  bio: string | null;
  phone: string | null;
  manager_user_id?: string | null;
  default_entry_mode?: string | null;
  cpf?: string | null;
  address_cep?: string | null;
  address_street?: string | null;
  address_number?: string | null;
  address_complement?: string | null;
  address_neighborhood?: string | null;
  address_city?: string | null;
  address_state?: string | null;
  terms_accepted_at?: string | null;
  terms_version?: string | null;
  public_profile_consent?: boolean;
  public_profile_consent_at?: string | null;
  profile_completed_at?: string | null;
  onboarding_tour_completed_at?: string | null;
}

export const CURRENT_TERMS_VERSION = "2026-12-v1";

/** Calcula a porcentagem de completude do perfil profissional e itens pendentes. */
export function computeProfileCompleteness(profile: Partial<UserProfileRecord>): {
  percent: number;
  isComplete: boolean;
  items: Array<{ key: string; label: string; done: boolean }>;
} {
  const items = [
    { key: "full_name", label: "Nome completo", done: Boolean(profile.full_name?.trim()) },
    { key: "job_title", label: "Cargo / função", done: Boolean(profile.job_title?.trim()) },
    { key: "department", label: "Departamento", done: Boolean(profile.department?.trim()) },
    { key: "phone", label: "Telefone / WhatsApp corporativo", done: Boolean(profile.phone?.trim()) },
    { key: "avatar_url", label: "Foto profissional", done: Boolean(profile.avatar_url?.trim()) },
    { key: "bio", label: "Mini-bio profissional", done: Boolean(profile.bio?.replace(/<[^>]+>/g, "").trim()) },
  ];
  const doneCount = items.filter((i) => i.done).length;
  const percent = Math.round((doneCount / items.length) * 100);
  const isComplete = Boolean(
    profile.full_name?.trim() && profile.job_title?.trim() && profile.phone?.trim(),
  );
  return { percent, isComplete, items };
}

export interface WorkspaceGroupOverview {
  id: string;
  name: string;
  description: string | null;
  groupType: WorkspaceGroupType;
  legalName: string | null;
  cnpj: string | null;
  segment: string | null;
  website: string | null;
  phone: string | null;
  contactEmail: string | null;
  address: string | null;
  logoUrl: string | null;
  role: "owner" | "admin";
  companies: Array<{
    linkId: string;
    workspaceId: string;
    name: string;
    tradeName: string | null;
    legalName?: string | null;
    cnpj: string | null;
    segment?: string | null;
    website?: string | null;
    isActive: boolean;
    status: GroupLinkStatus;
    accessMode: GroupAccessMode;
    direction: GroupLinkDirection;
    targetAdminEmail: string | null;
    createdAt: string;
  }>;
}

export interface WorkspaceCompanyStats {
  workspaceId: string;
  contacts: number;
  openTickets: number;
  agents: number;
  knowledgeBases: number;
}

export interface PendingGroupRequest {
  linkId: string;
  groupId: string;
  groupName: string;
  workspaceId: string;
  companyName: string;
  companyCnpj: string | null;
  direction: GroupLinkDirection;
  requestedByEmail: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export const ACTIVE_COMPANY_COOKIE = "nx_active_workspace";
export const WORKSPACE_VIEW_MODE_COOKIE = "nx_view_mode";
export const WORKSPACE_SELECTED_IDS_COOKIE = "nx_selected_workspaces";

export type WorkspaceViewMode = "company" | "workspace";

/**
 * Resolve se o usuário administra um Workspace multiempresa e quais IDs de empresas
 * estão selecionados na visão atual ("company" vs. "workspace" consolidado).
 * Descarta qualquer ID externo não pertencente a `accessibleCompanies` (isolamento multi-tenant).
 */
export function resolveWorkspaceViewScope(opts: {
  accessibleCompanies: AccessibleCompany[];
  activeWorkspaceId: string;
  rawViewMode?: string | null;
  rawSelectedIds?: string | null;
  isSuperAdmin?: boolean;
  hasManagedGroup?: boolean;
}): {
  isWorkspaceAdmin: boolean;
  viewMode: WorkspaceViewMode;
  selectedWorkspaceIds: string[];
  companyNameById: Record<string, string>;
} {
  const companyNameById: Record<string, string> = {};
  for (const c of opts.accessibleCompanies) {
    companyNameById[c.workspaceId] = c.tradeName || c.name;
  }

  const isWorkspaceAdmin = Boolean(
    opts.isSuperAdmin ||
      opts.hasManagedGroup ||
      opts.accessibleCompanies.some(
        (c) =>
          c.accessLevel === "group_admin" ||
          c.accessLevel === "group_readonly" ||
          (c.groupNames && c.groupNames.length > 0),
      ) ||
      opts.accessibleCompanies.filter((c) => c.accessLevel === "admin").length > 1,
  );

  const viewMode: WorkspaceViewMode =
    isWorkspaceAdmin && opts.rawViewMode === "workspace" ? "workspace" : "company";

  const allIds = opts.accessibleCompanies.map((c) => c.workspaceId).filter(Boolean);
  const safeActiveId = opts.activeWorkspaceId || allIds[0] || "";
  const effectiveAllIds = allIds.length > 0 ? allIds : safeActiveId ? [safeActiveId] : [];

  if (viewMode === "company") {
    return {
      isWorkspaceAdmin,
      viewMode,
      selectedWorkspaceIds: safeActiveId ? [safeActiveId] : effectiveAllIds.slice(0, 1),
      companyNameById,
    };
  }

  const allowedSet = new Set(effectiveAllIds);
  const parsedIds = Array.from(
    new Set(
      (opts.rawSelectedIds ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id && allowedSet.has(id)),
    ),
  );

  return {
    isWorkspaceAdmin,
    viewMode,
    selectedWorkspaceIds: parsedIds.length > 0 ? parsedIds : effectiveAllIds,
    companyNameById,
  };
}

/** Reaproveita normalizeCnpj garantindo retorno string de 14 dígitos ou null. */
export function normalizeCnpjDigits(raw?: string | null): string | null {
  return normalizeCnpj(raw);
}

/**
 * Indica se o nível de acesso permite criar/editar/excluir informações da empresa.
 * Admin do Grupo (Workspace) vinculado apenas em modo leitura (`group_readonly`)
 * pode visualizar dados consolidados, mas NÃO pode alterar dados da empresa.
 */
export function canMutateCompany(level: CompanyAccessLevel): boolean {
  return level !== "group_readonly";
}

/** Determina o maior nível de acesso quando o usuário participa diretamente E via grupo. */
export function resolveEffectiveAccessLevel(opts: {
  isSuperAdmin?: boolean;
  directRole?: string | null;
  directAccessProfile?: string | null;
  directStatus?: string | null;
  groupLinkMode?: GroupAccessMode | null;
}): CompanyAccessLevel | null {
  if (opts.isSuperAdmin) return "admin";

  const activeDirect = opts.directStatus !== "suspended" && opts.directStatus !== "removed" && (opts.directRole || opts.directAccessProfile);
  if (activeDirect) {
    const normalized = normalizeProfile(opts.directAccessProfile ?? undefined, opts.directRole ?? undefined);
    if (normalized === "administrador") return "admin";
    if (opts.groupLinkMode === "full_admin") return "group_admin";
    return "member";
  }

  if (opts.groupLinkMode === "full_admin") return "group_admin";
  if (opts.groupLinkMode === "read_only") return "group_readonly";
  return null;
}

/** Verifica quem tem permissão para aceitar/recusar uma solicitação pendente. */
export function canApproveGroupLink(opts: {
  direction: GroupLinkDirection;
  isGroupAdmin: boolean;
  isCompanyAdmin: boolean;
  isSuperAdmin?: boolean;
}): boolean {
  if (opts.isSuperAdmin) return true;
  if (opts.direction === "group_invite") return opts.isCompanyAdmin;
  return opts.isGroupAdmin;
}

/** Rótulo legível em PT-BR para o selo de permissão do seletor de empresa. */
export function accessLevelLabel(level: CompanyAccessLevel): string {
  switch (level) {
    case "admin":
      return "Admin da empresa";
    case "group_admin":
      return "Admin do grupo";
    case "group_readonly":
      return "Somente leitura";
    default:
      return "Membro";
  }
}

// ---------------------------------------------------------------------
// Domínio por Empresa / Múltiplas Empresas / Todo o Workspace
// ---------------------------------------------------------------------
export type DomainVisibilityScope = "company" | "selected_companies" | "workspace_group";

export interface DomainOwnershipCompanyOption {
  workspaceId: string;
  name: string;
  accessLevel: CompanyAccessLevel;
}

export interface DomainOwnershipGroupOption {
  id: string;
  name: string;
  companyIds: string[];
}

export interface DomainOwnershipOptions {
  activeWorkspaceId: string;
  activeCompanyName: string;
  writableCompanies: DomainOwnershipCompanyOption[];
  managedGroups: DomainOwnershipGroupOption[];
  companyNamesById: Record<string, string>;
  groupNamesById: Record<string, string>;
}

/**
 * Resolve e valida o domínio (`workspace_id`, escopo e compartilhamento) de um registro
 * conforme as empresas graváveis e Workspaces administrados pelo usuário.
 */
export function resolveRecordOwnership(opts: {
  requestedWorkspaceId?: string | null;
  requestedScope?: DomainVisibilityScope | string | null;
  requestedSharedIds?: string[] | null;
  requestedGroupId?: string | null;
  activeWorkspaceId: string;
  writableCompanyIds: string[];
  managedGroups: DomainOwnershipGroupOption[];
  allowSharing?: boolean;
}): {
  workspaceId: string;
  visibilityScope: DomainVisibilityScope;
  sharedWorkspaceIds: string[];
  ownerGroupId: string | null;
} {
  const writableSet = new Set(opts.writableCompanyIds);
  const candidateWs = opts.requestedWorkspaceId?.trim() || opts.activeWorkspaceId;
  if (!writableSet.has(candidateWs)) {
    throw new Error("Você não possui permissão de gravação para a empresa selecionada.");
  }

  if (!opts.allowSharing) {
    return {
      workspaceId: candidateWs,
      visibilityScope: "company",
      sharedWorkspaceIds: [],
      ownerGroupId: null,
    };
  }

  const rawScope = opts.requestedScope;
  if (rawScope === "workspace_group") {
    const reqGroupId = opts.requestedGroupId?.trim() || opts.managedGroups[0]?.id || "";
    const matched = opts.managedGroups.find((g) => g.id === reqGroupId);
    if (!matched) {
      throw new Error("Apenas administradores do Workspace podem compartilhar para todo o grupo.");
    }
    return {
      workspaceId: candidateWs,
      visibilityScope: "workspace_group",
      sharedWorkspaceIds: [],
      ownerGroupId: matched.id,
    };
  }

  if (rawScope === "selected_companies") {
    const cleanShared = Array.from(
      new Set((opts.requestedSharedIds ?? []).map((id) => id.trim()).filter((id) => id && id !== candidateWs)),
    );
    if (cleanShared.length === 0) {
      return {
        workspaceId: candidateWs,
        visibilityScope: "company",
        sharedWorkspaceIds: [],
        ownerGroupId: null,
      };
    }
    return {
      workspaceId: candidateWs,
      visibilityScope: "selected_companies",
      sharedWorkspaceIds: cleanShared,
      ownerGroupId: null,
    };
  }

  return {
    workspaceId: candidateWs,
    visibilityScope: "company",
    sharedWorkspaceIds: [],
    ownerGroupId: null,
  };
}

/** Verifica se o usuário atual pode editar/arquivar/excluir um registro conforme a empresa dona. */
export function canEditOwnedRecord(opts: {
  recordWorkspaceId?: string | null;
  writableCompanyIds: string[];
  canEditActive: boolean;
}): boolean {
  if (!opts.canEditActive) return false;
  if (!opts.recordWorkspaceId) return true;
  return opts.writableCompanyIds.includes(opts.recordWorkspaceId);
}

/** Gera um selo curto de domínio/compartilhamento para exibição nos cards e tabelas. */
export function formatOwnershipBadge(opts: {
  recordWorkspaceId: string;
  activeWorkspaceId: string;
  visibilityScope?: DomainVisibilityScope | string | null;
  sharedWorkspaceIds?: string[] | null;
  ownerCompanyName?: string | null;
  ownerGroupName?: string | null;
}): string {
  if (opts.visibilityScope === "workspace_group") {
    return opts.ownerGroupName ? `Workspace: ${opts.ownerGroupName}` : "Todo o Workspace";
  }
  const sharedCount = (opts.sharedWorkspaceIds ?? []).filter((id) => id && id !== opts.recordWorkspaceId).length;
  const ownerName = opts.ownerCompanyName || "Empresa";
  if (opts.visibilityScope === "selected_companies" && sharedCount > 0) {
    return `${ownerName} + ${sharedCount}`;
  }
  return ownerName;
}
