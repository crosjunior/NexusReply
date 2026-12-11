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
  cnpj: string | null;
  accessLevel: CompanyAccessLevel;
  accessProfile: string;
  groupNames: string[];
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
