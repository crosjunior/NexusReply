import "server-only";
import { admin } from "../supabase/admin";
import { accessibleCompaniesCache } from "../cache/server-ttl";
import {
  resolveEffectiveAccessLevel,
  type AccessibleCompany,
  type GroupAccessMode,
  type GroupLinkDirection,
  type GroupLinkStatus,
  type PendingGroupRequest,
  type UserProfileRecord,
  type WorkspaceGroupOverview,
} from "./rules";

function pickGroupMode(modes: GroupAccessMode[]): GroupAccessMode | null {
  if (modes.length === 0) return null;
  return modes.includes("full_admin") ? "full_admin" : "read_only";
}

/**
 * Retorna todas as empresas que o usuário pode acessar diretamente (`workspace_members`)
 * ou como Administrador de um Grupo (`workspace_groups` / `workspace_group_companies`),
 * com cache em memória (60s) para custo mínimo por navegação.
 */
export async function listAccessibleCompaniesForUser(
  userId: string,
  userEmail?: string | null,
  isSuperAdmin = false,
): Promise<AccessibleCompany[]> {
  const cached = accessibleCompaniesCache.get(userId) as AccessibleCompany[] | undefined;
  if (cached) return cached;

  const db = admin();

  const { data: directRows } = await db
    .from("workspace_members")
    .select("workspace_id, role, access_profile, status, workspaces(id, name, trade_name, cnpj)")
    .eq("user_id", userId)
    .order("created_at");

  const byWs = new Map<
    string,
    {
      workspaceId: string;
      name: string;
      tradeName: string | null;
      cnpj: string | null;
      directRole?: string | null;
      directAccessProfile?: string | null;
      directStatus?: string | null;
      groupModes: GroupAccessMode[];
      groupNames: Set<string>;
    }
  >();

  for (const row of directRows ?? []) {
    const ws = (Array.isArray(row.workspaces) ? row.workspaces[0] : row.workspaces) as {
      id?: string;
      name?: string;
      trade_name?: string | null;
      cnpj?: string | null;
    } | null;
    if (!ws?.id) continue;
    byWs.set(ws.id, {
      workspaceId: ws.id,
      name: ws.name || "Empresa",
      tradeName: ws.trade_name ?? null,
      cnpj: ws.cnpj ?? null,
      directRole: row.role as string | null,
      directAccessProfile: (row.access_profile as string | null) ?? null,
      directStatus: (row.status as string | null) ?? "active",
      groupModes: [],
      groupNames: new Set<string>(),
    });
  }

  // Consulta grupos administrados pelo usuário (fallback silencioso se a migration 0019 ainda não existir)
  try {
    const { data: adminGroups, error: gErr } = await db
      .from("workspace_group_admins")
      .select("group_id, workspace_groups(id, name)")
      .eq("user_id", userId);

    if (!gErr && adminGroups && adminGroups.length > 0) {
      const groupNameById = new Map<string, string>();
      const groupIds: string[] = [];
      for (const row of adminGroups) {
        const g = (Array.isArray(row.workspace_groups) ? row.workspace_groups[0] : row.workspace_groups) as {
          id?: string;
          name?: string;
        } | null;
        if (row.group_id) {
          groupIds.push(row.group_id as string);
          groupNameById.set(row.group_id as string, g?.name || "Grupo");
        }
      }

      if (groupIds.length > 0) {
        const { data: links } = await db
          .from("workspace_group_companies")
          .select("group_id, workspace_id, access_mode, workspaces(id, name, trade_name, cnpj)")
          .in("group_id", groupIds)
          .eq("status", "accepted");

        for (const link of links ?? []) {
          const ws = (Array.isArray(link.workspaces) ? link.workspaces[0] : link.workspaces) as {
            id?: string;
            name?: string;
            trade_name?: string | null;
            cnpj?: string | null;
          } | null;
          if (!ws?.id) continue;
          const entry = byWs.get(ws.id) ?? {
            workspaceId: ws.id,
            name: ws.name || "Empresa",
            tradeName: ws.trade_name ?? null,
            cnpj: ws.cnpj ?? null,
            groupModes: [],
            groupNames: new Set<string>(),
          };
          const mode = (link.access_mode === "full_admin" ? "full_admin" : "read_only") as GroupAccessMode;
          entry.groupModes.push(mode);
          const gName = groupNameById.get(link.group_id as string);
          if (gName) entry.groupNames.add(gName);
          byWs.set(ws.id, entry);
        }
      }
    }
  } catch {
    // Migration 0019 ainda não aplicada: segue apenas com workspace_members
  }

  // SuperAdmin também enxerga empresas recém-criadas caso haja troca explícita, mantendo lista enxuta (até 40)
  if (isSuperAdmin && userEmail?.toLowerCase() === "carlos@conexaoagil.com.br") {
    const { data: allWs } = await db
      .from("workspaces")
      .select("id, name, trade_name, cnpj")
      .order("created_at", { ascending: true })
      .limit(40);
    for (const ws of allWs ?? []) {
      if (!byWs.has(ws.id)) {
        byWs.set(ws.id, {
          workspaceId: ws.id,
          name: ws.name || "Empresa",
          tradeName: ws.trade_name ?? null,
          cnpj: ws.cnpj ?? null,
          directRole: "owner",
          directAccessProfile: "administrador",
          directStatus: "active",
          groupModes: [],
          groupNames: new Set<string>(),
        });
      }
    }
  }

  const result: AccessibleCompany[] = [];
  for (const item of byWs.values()) {
    const accessLevel = resolveEffectiveAccessLevel({
      isSuperAdmin,
      directRole: item.directRole,
      directAccessProfile: item.directAccessProfile,
      directStatus: item.directStatus,
      groupLinkMode: pickGroupMode(item.groupModes),
    });
    if (!accessLevel) continue;
    result.push({
      workspaceId: item.workspaceId,
      name: item.name,
      tradeName: item.tradeName,
      cnpj: item.cnpj,
      accessLevel,
      accessProfile:
        accessLevel === "group_readonly"
          ? "diretor"
          : item.directAccessProfile || (accessLevel === "admin" || accessLevel === "group_admin" ? "administrador" : "atendente"),
      groupNames: Array.from(item.groupNames),
    });
  }

  result.sort((a, b) => (a.tradeName || a.name).localeCompare(b.tradeName || b.name, "pt-BR"));
  accessibleCompaniesCache.set(userId, result, 60_000);
  return result;
}

export async function loadUserProfile(userId: string, fallbackEmail: string): Promise<UserProfileRecord> {
  try {
    const { data } = await admin()
      .from("user_profiles")
      .select("user_id, full_name, email, company_name, job_title, department, avatar_url, bio, phone")
      .eq("user_id", userId)
      .maybeSingle();

    if (data) return data as UserProfileRecord;
  } catch {
    // Tabela user_profiles ainda não criada
  }

  return {
    user_id: userId,
    full_name: fallbackEmail.split("@")[0] || "Usuário",
    email: fallbackEmail,
    company_name: null,
    job_title: null,
    department: null,
    avatar_url: null,
    bio: null,
    phone: null,
  };
}

export async function loadGroupsAndRequestsForUser(
  userId: string,
  activeWorkspaceId: string,
  isCompanyAdmin: boolean,
): Promise<{
  groups: WorkspaceGroupOverview[];
  companyGroups: Array<{
    linkId: string;
    groupId: string;
    groupName: string;
    status: GroupLinkStatus;
    accessMode: GroupAccessMode;
  }>;
  pendingForCompany: PendingGroupRequest[];
  pendingForGroups: PendingGroupRequest[];
}> {
  const empty = { groups: [], companyGroups: [], pendingForCompany: [], pendingForGroups: [] };
  const db = admin();

  try {
    // 1. Grupos que este usuário administra
    const { data: myGroupRows, error: gErr } = await db
      .from("workspace_group_admins")
      .select("group_id, role, workspace_groups(id, name, description)")
      .eq("user_id", userId);

    if (gErr) return empty;

    const myGroupIds = (myGroupRows ?? []).map((r) => r.group_id as string).filter(Boolean);
    const groups: WorkspaceGroupOverview[] = [];
    const pendingForGroups: PendingGroupRequest[] = [];

    if (myGroupIds.length > 0) {
      const { data: linkRows } = await db
        .from("workspace_group_companies")
        .select("id, group_id, workspace_id, status, access_mode, direction, requested_by_email, target_admin_email, expires_at, created_at, workspaces(id, name, trade_name, cnpj)")
        .in("group_id", myGroupIds)
        .order("created_at", { ascending: false });

      for (const gr of myGroupRows ?? []) {
        const g = (Array.isArray(gr.workspace_groups) ? gr.workspace_groups[0] : gr.workspace_groups) as {
          id?: string;
          name?: string;
          description?: string | null;
        } | null;
        if (!g?.id) continue;

        const matchingLinks = (linkRows ?? []).filter((l) => l.group_id === g.id);
        const companies: WorkspaceGroupOverview["companies"] = [];
        for (const l of matchingLinks) {
          const ws = (Array.isArray(l.workspaces) ? l.workspaces[0] : l.workspaces) as {
            id?: string;
            name?: string;
            trade_name?: string | null;
            cnpj?: string | null;
          } | null;
          if (!ws?.id) continue;
          const status = (l.status as GroupLinkStatus) || "pending";
          const direction = (l.direction as GroupLinkDirection) || "group_invite";
          const accessMode = (l.access_mode === "full_admin" ? "full_admin" : "read_only") as GroupAccessMode;

          companies.push({
            linkId: l.id as string,
            workspaceId: ws.id,
            name: ws.name || "Empresa",
            tradeName: ws.trade_name ?? null,
            cnpj: ws.cnpj ?? null,
            status,
            accessMode,
            direction,
            targetAdminEmail: (l.target_admin_email as string | null) ?? null,
            createdAt: l.created_at as string,
          });

          if (status === "pending" && direction === "company_request") {
            pendingForGroups.push({
              linkId: l.id as string,
              groupId: g.id,
              groupName: g.name || "Grupo",
              workspaceId: ws.id,
              companyName: ws.trade_name || ws.name || "Empresa",
              companyCnpj: ws.cnpj ?? null,
              direction,
              requestedByEmail: (l.requested_by_email as string | null) ?? null,
              expiresAt: (l.expires_at as string | null) ?? null,
              createdAt: l.created_at as string,
            });
          }
        }

        groups.push({
          id: g.id,
          name: g.name || "Grupo",
          description: g.description ?? null,
          role: gr.role === "owner" ? "owner" : "admin",
          companies,
        });
      }
    }

    // 2. Vínculos e convites pendentes para a empresa ativa
    const { data: activeLinks } = await db
      .from("workspace_group_companies")
      .select("id, group_id, workspace_id, status, access_mode, direction, requested_by_email, expires_at, created_at, workspace_groups(id, name), workspaces(id, name, trade_name, cnpj)")
      .eq("workspace_id", activeWorkspaceId)
      .in("status", ["pending", "accepted"])
      .order("created_at", { ascending: false });

    const companyGroups: Array<{
      linkId: string;
      groupId: string;
      groupName: string;
      status: GroupLinkStatus;
      accessMode: GroupAccessMode;
    }> = [];
    const pendingForCompany: PendingGroupRequest[] = [];

    for (const row of activeLinks ?? []) {
      const grp = (Array.isArray(row.workspace_groups) ? row.workspace_groups[0] : row.workspace_groups) as {
        id?: string;
        name?: string;
      } | null;
      const ws = (Array.isArray(row.workspaces) ? row.workspaces[0] : row.workspaces) as {
        id?: string;
        name?: string;
        trade_name?: string | null;
        cnpj?: string | null;
      } | null;
      if (!grp?.id) continue;

      const status = row.status as GroupLinkStatus;
      const direction = (row.direction as GroupLinkDirection) || "group_invite";
      const accessMode = (row.access_mode === "full_admin" ? "full_admin" : "read_only") as GroupAccessMode;

      companyGroups.push({
        linkId: row.id as string,
        groupId: grp.id,
        groupName: grp.name || "Grupo",
        status,
        accessMode,
      });

      if (isCompanyAdmin && status === "pending" && direction === "group_invite") {
        pendingForCompany.push({
          linkId: row.id as string,
          groupId: grp.id,
          groupName: grp.name || "Grupo",
          workspaceId: activeWorkspaceId,
          companyName: ws?.trade_name || ws?.name || "Empresa",
          companyCnpj: ws?.cnpj ?? null,
          direction,
          requestedByEmail: (row.requested_by_email as string | null) ?? null,
          expiresAt: (row.expires_at as string | null) ?? null,
          createdAt: row.created_at as string,
        });
      }
    }

    return { groups, companyGroups, pendingForCompany, pendingForGroups };
  } catch {
    return empty;
  }
}
