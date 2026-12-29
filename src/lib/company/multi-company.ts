import "server-only";
import { admin } from "../supabase/admin";
import { accessibleCompaniesCache, userProfileCache } from "../cache/server-ttl";
import {
  canMutateCompany,
  filterActiveCompanies,
  resolveEffectiveAccessLevel,
  type AccessibleCompany,
  type DomainOwnershipCompanyOption,
  type DomainOwnershipGroupOption,
  type DomainOwnershipOptions,
  type GroupAccessMode,
  type GroupLinkDirection,
  type GroupLinkStatus,
  type PendingGroupRequest,
  type UserProfileRecord,
  type WorkspaceCompanyStats,
  type WorkspaceGroupOverview,
  type WorkspaceGroupType,
} from "./rules";
import { normalizeCompanySlug } from "./slug";
import { isPlatformSuperAdmin } from "../platform/super-admin";

type WorkspaceRowSummary = {
  id?: string;
  name?: string;
  trade_name?: string | null;
  slug?: string | null;
  legal_name?: string | null;
  cnpj?: string | null;
  segment?: string | null;
  website?: string | null;
  is_active?: boolean | null;
};

type GroupRowSummary = {
  id?: string;
  name?: string;
  description?: string | null;
  group_type?: string | null;
  legal_name?: string | null;
  cnpj?: string | null;
  segment?: string | null;
  website?: string | null;
  phone?: string | null;
  contact_email?: string | null;
  address?: string | null;
  logo_url?: string | null;
};

function firstRel<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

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
  const shouldFetchSuperAdminWs = isSuperAdmin && isPlatformSuperAdmin(userEmail);

  // Paraleliza as 3 consultas iniciais independentes (membros diretos, grupos administrados e lista superadmin)
  const [directInitialRes, adminGroupsRes, allWsInitialRes] = await Promise.all([
    db
      .from("workspace_members")
      .select("workspace_id, role, access_profile, status, workspaces(id, name, trade_name, slug, cnpj, is_active)")
      .eq("user_id", userId)
      .order("created_at"),
    Promise.resolve(
      db
        .from("workspace_group_admins")
        .select("group_id, workspace_groups(id, name, logo_url)")
        .eq("user_id", userId),
    ).catch(async () =>
      db
        .from("workspace_group_admins")
        .select("group_id, workspace_groups(id, name)")
        .eq("user_id", userId),
    ),
    shouldFetchSuperAdminWs
      ? db
          .from("workspaces")
          .select("id, name, trade_name, slug, cnpj, is_active")
          .order("created_at", { ascending: true })
          .limit(40)
      : Promise.resolve({ data: null, error: null }),
  ]);

  let directRows: Array<Record<string, unknown>> | null = null;
  if (!directInitialRes.error) {
    directRows = (directInitialRes.data ?? []) as Array<Record<string, unknown>>;
  } else {
    const fb = await db
      .from("workspace_members")
      .select("workspace_id, role, access_profile, status, workspaces(id, name, trade_name, cnpj)")
      .eq("user_id", userId)
      .order("created_at");
    directRows = (fb.data ?? []) as Array<Record<string, unknown>>;
  }

  const byWs = new Map<
    string,
    {
      workspaceId: string;
      name: string;
      tradeName: string | null;
      slug: string | null;
      cnpj: string | null;
      isActive: boolean;
      directRole?: string | null;
      directAccessProfile?: string | null;
      directStatus?: string | null;
      groupModes: GroupAccessMode[];
      groupNames: Set<string>;
      groupIds: Set<string>;
      groupLogoUrl: string | null;
    }
  >();

  for (const row of directRows ?? []) {
    const ws = firstRel(row.workspaces as WorkspaceRowSummary | WorkspaceRowSummary[] | null);
    if (!ws?.id) continue;
    byWs.set(ws.id, {
      workspaceId: ws.id,
      name: ws.name || "Empresa",
      tradeName: ws.trade_name ?? null,
      slug: ws.slug || normalizeCompanySlug(ws.trade_name || ws.name) || null,
      cnpj: ws.cnpj ?? null,
      isActive: ws.is_active !== false,
      directRole: row.role as string | null,
      directAccessProfile: (row.access_profile as string | null) ?? null,
      directStatus: (row.status as string | null) ?? "active",
      groupModes: [],
      groupNames: new Set<string>(),
      groupIds: new Set<string>(),
      groupLogoUrl: null,
    });
  }

  // Consulta grupos administrados pelo usuário (fallback silencioso se a migration 0019 ainda não existir)
  try {
    let adminGroups = adminGroupsRes.data;
    let gErr = adminGroupsRes.error;
    if (gErr) {
      const fbGrp = await db
        .from("workspace_group_admins")
        .select("group_id, workspace_groups(id, name)")
        .eq("user_id", userId);
      adminGroups = fbGrp.data as typeof adminGroups;
      gErr = fbGrp.error;
    }

    if (!gErr && adminGroups && adminGroups.length > 0) {
      const groupNameById = new Map<string, string>();
      const groupLogoById = new Map<string, string | null>();
      const groupIds: string[] = [];
      for (const row of adminGroups) {
        const g = firstRel(
          row.workspace_groups as
            | { id?: string; name?: string; logo_url?: string | null }
            | { id?: string; name?: string; logo_url?: string | null }[]
            | null,
        );
        if (row.group_id) {
          const gid = row.group_id as string;
          groupIds.push(gid);
          groupNameById.set(gid, g?.name || "Grupo");
          groupLogoById.set(gid, g?.logo_url ?? null);
        }
      }

      if (groupIds.length > 0) {
        const linksRes = await db
          .from("workspace_group_companies")
          .select("group_id, workspace_id, access_mode, workspaces(id, name, trade_name, slug, cnpj, is_active)")
          .in("group_id", groupIds)
          .eq("status", "accepted");
        const links = !linksRes.error
          ? linksRes.data
          : (
              await db
                .from("workspace_group_companies")
                .select("group_id, workspace_id, access_mode, workspaces(id, name, trade_name, cnpj)")
                .in("group_id", groupIds)
                .eq("status", "accepted")
            ).data;

        for (const link of links ?? []) {
          const ws = firstRel(link.workspaces as WorkspaceRowSummary | WorkspaceRowSummary[] | null);
          if (!ws?.id) continue;
          const entry = byWs.get(ws.id) ?? {
            workspaceId: ws.id,
            name: ws.name || "Empresa",
            tradeName: ws.trade_name ?? null,
            slug: ws.slug || normalizeCompanySlug(ws.trade_name || ws.name) || null,
            cnpj: ws.cnpj ?? null,
            isActive: ws.is_active !== false,
            groupModes: [],
            groupNames: new Set<string>(),
            groupIds: new Set<string>(),
            groupLogoUrl: null,
          };
          const mode = (link.access_mode === "full_admin" ? "full_admin" : "read_only") as GroupAccessMode;
          entry.groupModes.push(mode);
          const gid = link.group_id as string;
          const gName = groupNameById.get(gid);
          if (gName) entry.groupNames.add(gName);
          if (gid) {
            entry.groupIds.add(gid);
            if (!entry.groupLogoUrl) entry.groupLogoUrl = groupLogoById.get(gid) ?? null;
          }
          byWs.set(ws.id, entry);
        }
      }
    }
  } catch {
    // Migration 0019 ainda não aplicada: segue apenas com workspace_members
  }

  // SuperAdmin também enxerga empresas ativas recém-criadas caso haja troca explícita (até 40)
  if (shouldFetchSuperAdminWs) {
    const allWs = !allWsInitialRes.error
      ? allWsInitialRes.data
      : (
          await db
            .from("workspaces")
            .select("id, name, trade_name, cnpj")
            .order("created_at", { ascending: true })
            .limit(40)
        ).data;
    for (const ws of (allWs ?? []) as WorkspaceRowSummary[]) {
      if (!ws.id) continue;
      if (!byWs.has(ws.id)) {
        byWs.set(ws.id, {
          workspaceId: ws.id,
          name: ws.name || "Empresa",
          tradeName: ws.trade_name ?? null,
          slug: ws.slug || normalizeCompanySlug(ws.trade_name || ws.name) || null,
          cnpj: ws.cnpj ?? null,
          isActive: ws.is_active !== false,
          directRole: "owner",
          directAccessProfile: "administrador",
          directStatus: "active",
          groupModes: [],
          groupNames: new Set<string>(),
          groupIds: new Set<string>(),
          groupLogoUrl: null,
        });
      }
    }
  }

  const rawResult: AccessibleCompany[] = [];
  for (const item of byWs.values()) {
    const accessLevel = resolveEffectiveAccessLevel({
      isSuperAdmin,
      directRole: item.directRole,
      directAccessProfile: item.directAccessProfile,
      directStatus: item.directStatus,
      groupLinkMode: pickGroupMode(item.groupModes),
    });
    if (!accessLevel) continue;
    rawResult.push({
      workspaceId: item.workspaceId,
      name: item.name,
      tradeName: item.tradeName,
      slug: item.slug,
      cnpj: item.cnpj,
      isActive: item.isActive,
      accessLevel,
      accessProfile:
        accessLevel === "group_readonly"
          ? "diretor"
          : item.directAccessProfile || (accessLevel === "admin" || accessLevel === "group_admin" ? "administrador" : "atendente"),
      groupNames: Array.from(item.groupNames),
      groupIds: Array.from(item.groupIds),
      groupLogoUrl: item.groupLogoUrl,
    });
  }

  const result = filterActiveCompanies(rawResult);
  result.sort((a, b) => (a.tradeName || a.name).localeCompare(b.tradeName || b.name, "pt-BR"));
  accessibleCompaniesCache.set(userId, result, 60_000);
  return result;
}

export async function loadUserProfile(
  userId: string,
  fallbackEmail: string,
  fallbackDefaultEntryMode?: string | null,
): Promise<UserProfileRecord> {
  const cached = userProfileCache.get(userId) as UserProfileRecord | undefined;
  if (cached) {
    return {
      ...cached,
      default_entry_mode: cached.default_entry_mode ?? fallbackDefaultEntryMode ?? null,
    };
  }

  const db = admin();
  try {
    let data: Record<string, unknown> | null = null;
    const ext0072 = await db
      .from("user_profiles")
      .select(
        "user_id, full_name, email, company_name, job_title, department, avatar_url, bio, phone, manager_user_id, default_entry_mode, cpf, address_cep, address_street, address_number, address_complement, address_neighborhood, address_city, address_state, terms_accepted_at, terms_version, public_profile_consent, public_profile_consent_at, profile_completed_at, onboarding_tour_completed_at",
      )
      .eq("user_id", userId)
      .maybeSingle();

    if (!ext0072.error) {
      data = ext0072.data as Record<string, unknown> | null;
    } else {
      const extFull = await db
        .from("user_profiles")
        .select(
          "user_id, full_name, email, company_name, job_title, department, avatar_url, bio, phone, manager_user_id, default_entry_mode, cpf, address_cep, address_street, address_number, address_complement, address_neighborhood, address_city, address_state",
        )
        .eq("user_id", userId)
        .maybeSingle();

      if (!extFull.error) {
        data = extFull.data as Record<string, unknown> | null;
      } else {
        const ext = await db
          .from("user_profiles")
          .select("user_id, full_name, email, company_name, job_title, department, avatar_url, bio, phone, manager_user_id, default_entry_mode")
          .eq("user_id", userId)
          .maybeSingle();

        if (!ext.error) {
          data = ext.data as Record<string, unknown> | null;
        } else {
          const base = await db
            .from("user_profiles")
            .select("user_id, full_name, email, company_name, job_title, department, avatar_url, bio, phone")
            .eq("user_id", userId)
            .maybeSingle();
          data = base.data as Record<string, unknown> | null;
        }
      }
    }

    if (data) {
      const profile: UserProfileRecord = {
        ...(data as unknown as UserProfileRecord),
        default_entry_mode:
          ((data as { default_entry_mode?: string | null }).default_entry_mode ??
            fallbackDefaultEntryMode ??
            null),
      };
      userProfileCache.set(userId, profile, 60_000);
      return profile;
    }
  } catch {
    // Tabela user_profiles ainda não criada
  }

  const fallback: UserProfileRecord = {
    user_id: userId,
    full_name: fallbackEmail.split("@")[0] || "Usuário",
    email: fallbackEmail,
    company_name: null,
    job_title: null,
    department: null,
    avatar_url: null,
    bio: null,
    phone: null,
    default_entry_mode: fallbackDefaultEntryMode ?? null,
  };
  userProfileCache.set(userId, fallback, 30_000);
  return fallback;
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
    // Paraleliza consulta de grupos administrados + vínculos da empresa ativa
    const [fullRes, activeLinksRes] = await Promise.all([
      db
        .from("workspace_group_admins")
        .select("group_id, role, workspace_groups(id, name, description, group_type, legal_name, cnpj, segment, website, phone, contact_email, address, logo_url)")
        .eq("user_id", userId),
      db
        .from("workspace_group_companies")
        .select("id, group_id, workspace_id, status, access_mode, direction, requested_by_email, expires_at, created_at, workspace_groups(id, name), workspaces(id, name, trade_name, cnpj)")
        .eq("workspace_id", activeWorkspaceId)
        .in("status", ["pending", "accepted"])
        .order("created_at", { ascending: false }),
    ]);

    let myGroupRows: Array<Record<string, unknown>> | null = null;
    if (!fullRes.error) {
      myGroupRows = (fullRes.data ?? []) as Array<Record<string, unknown>>;
    } else {
      const fbRes = await db
        .from("workspace_group_admins")
        .select("group_id, role, workspace_groups(id, name, description)")
        .eq("user_id", userId);
      if (fbRes.error) return empty;
      myGroupRows = (fbRes.data ?? []) as Array<Record<string, unknown>>;
    }

    const myGroupIds = (myGroupRows ?? []).map((r) => r.group_id as string).filter(Boolean);
    const groups: WorkspaceGroupOverview[] = [];
    const pendingForGroups: PendingGroupRequest[] = [];

    if (myGroupIds.length > 0) {
      const linkRes = await db
        .from("workspace_group_companies")
        .select("id, group_id, workspace_id, status, access_mode, direction, requested_by_email, target_admin_email, expires_at, created_at, workspaces(id, name, trade_name, legal_name, cnpj, segment, website, is_active)")
        .in("group_id", myGroupIds)
        .order("created_at", { ascending: false });
      const linkRows = !linkRes.error
        ? linkRes.data
        : (
            await db
              .from("workspace_group_companies")
              .select("id, group_id, workspace_id, status, access_mode, direction, requested_by_email, target_admin_email, expires_at, created_at, workspaces(id, name, trade_name, cnpj)")
              .in("group_id", myGroupIds)
              .order("created_at", { ascending: false })
          ).data;

      for (const gr of myGroupRows ?? []) {
        const g = firstRel(gr.workspace_groups as GroupRowSummary | GroupRowSummary[] | null);
        if (!g?.id) continue;

        const matchingLinks = (linkRows ?? []).filter((l) => l.group_id === g.id);
        const companies: WorkspaceGroupOverview["companies"] = [];
        for (const l of matchingLinks) {
          const ws = firstRel(l.workspaces as WorkspaceRowSummary | WorkspaceRowSummary[] | null);
          if (!ws?.id) continue;
          const status = (l.status as GroupLinkStatus) || "pending";
          const direction = (l.direction as GroupLinkDirection) || "group_invite";
          const accessMode = (l.access_mode === "full_admin" ? "full_admin" : "read_only") as GroupAccessMode;

          companies.push({
            linkId: l.id as string,
            workspaceId: ws.id,
            name: ws.name || "Empresa",
            tradeName: ws.trade_name ?? null,
            legalName: ws.legal_name ?? null,
            cnpj: ws.cnpj ?? null,
            segment: ws.segment ?? null,
            website: ws.website ?? null,
            isActive: ws.is_active !== false,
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
          groupType: (g.group_type === "integrador" ? "integrador" : "empresa_grupo") as WorkspaceGroupType,
          legalName: g.legal_name ?? null,
          cnpj: g.cnpj ?? null,
          segment: g.segment ?? null,
          website: g.website ?? null,
          phone: g.phone ?? null,
          contactEmail: g.contact_email ?? null,
          address: g.address ?? null,
          logoUrl: g.logo_url ?? null,
          role: gr.role === "owner" ? "owner" : "admin",
          companies,
        });
      }
    }

    // 2. Vínculos e convites pendentes para a empresa ativa (já buscados em paralelo acima)
    const activeLinks = activeLinksRes.data;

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

/**
 * Carrega contadores leves (head: true) por empresa do Workspace para visão consolidada
 * sem transferir linhas desnecessárias.
 */
export async function loadWorkspaceCompaniesStats(
  workspaceIds: string[],
): Promise<Record<string, WorkspaceCompanyStats>> {
  const uniqueIds = Array.from(new Set(workspaceIds.filter(Boolean))).slice(0, 25);
  if (uniqueIds.length === 0) return {};

  const db = admin();
  // Tenta 1 única RPC agregada no Postgres em vez de 4×N queries HTTP
  try {
    const rpcRes = await db.rpc("get_dashboard_summary", {
      p_workspace_ids: uniqueIds,
      p_since: new Date(Date.now() - 7 * 86400_000).toISOString(),
      p_include_company_stats: true,
    });
    if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object") {
      const stats = (rpcRes.data as { company_stats?: Record<string, WorkspaceCompanyStats> }).company_stats;
      if (stats && typeof stats === "object") return stats;
    }
  } catch {
    // fallback abaixo
  }

  const entries = await Promise.all(
    uniqueIds.map(async (workspaceId): Promise<[string, WorkspaceCompanyStats]> => {
      const [cRes, tRes, aRes, kRes] = await Promise.all([
        db.from("contacts").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
        db
          .from("tickets")
          .select("id", { count: "exact", head: true })
          .eq("workspace_id", workspaceId)
          .is("deleted_at", null)
          .not("status", "in", "(resolved,closed,cancelled)"),
        db.from("ai_agents").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
        db.from("knowledge_bases").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
      ]);
      return [
        workspaceId,
        {
          workspaceId,
          contacts: cRes.count ?? 0,
          openTickets: tRes.count ?? 0,
          agents: aRes.count ?? 0,
          knowledgeBases: kRes.count ?? 0,
        },
      ];
    }),
  );

  return Object.fromEntries(entries);
}

/**
 * Carrega empresas onde o usuário tem permissão de gravação + Workspaces administrados,
 * alimentando o seletor `<CompanyOwnershipField />` e a validação das Server Actions.
 */
export async function loadOwnershipOptionsForUser(ctx: {
  userId: string;
  workspaceId: string;
  workspaceName: string;
  accessibleCompanies: AccessibleCompany[];
  isReadOnlyGroupViewer: boolean;
}): Promise<DomainOwnershipOptions> {
  const companyNamesById: Record<string, string> = {};
  const groupNamesById: Record<string, string> = {};

  for (const c of ctx.accessibleCompanies) {
    companyNamesById[c.workspaceId] = c.tradeName || c.name;
  }
  if (!companyNamesById[ctx.workspaceId]) {
    companyNamesById[ctx.workspaceId] = ctx.workspaceName;
  }

  const writableCompanies: DomainOwnershipCompanyOption[] = ctx.accessibleCompanies
    .filter((c) => canMutateCompany(c.accessLevel))
    .map((c) => ({
      workspaceId: c.workspaceId,
      name: c.tradeName || c.name,
      accessLevel: c.accessLevel,
    }));

  if (writableCompanies.length === 0 && !ctx.isReadOnlyGroupViewer) {
    writableCompanies.push({
      workspaceId: ctx.workspaceId,
      name: ctx.workspaceName,
      accessLevel: "admin",
    });
  }

  const managedGroups: DomainOwnershipGroupOption[] = [];
  const db = admin();
  try {
    const [{ data: adminRows }, { data: activeGrpLinks }] = await Promise.all([
      db
        .from("workspace_group_admins")
        .select("group_id, workspace_groups(id, name)")
        .eq("user_id", ctx.userId),
      db
        .from("workspace_group_companies")
        .select("group_id, workspace_groups(id, name)")
        .eq("workspace_id", ctx.workspaceId)
        .eq("status", "accepted"),
    ]);

    const groupIds = (adminRows ?? []).map((r) => r.group_id as string).filter(Boolean);
    if (groupIds.length > 0) {
      const { data: linkRows } = await db
        .from("workspace_group_companies")
        .select("group_id, workspace_id, workspaces(id, name, trade_name, is_active)")
        .in("group_id", groupIds)
        .eq("status", "accepted");

      for (const row of adminRows ?? []) {
        const g = firstRel(row.workspace_groups as { id?: string; name?: string } | { id?: string; name?: string }[] | null);
        if (!g?.id) continue;
        const gName = g.name || "Workspace";
        groupNamesById[g.id] = gName;

        const companyIds: string[] = [];
        for (const l of linkRows ?? []) {
          if (l.group_id !== g.id) continue;
          const ws = firstRel(l.workspaces as WorkspaceRowSummary | WorkspaceRowSummary[] | null);
          if (ws?.id) {
            companyNamesById[ws.id] = ws.trade_name || ws.name || "Empresa";
            if (ws.is_active !== false) companyIds.push(ws.id);
          }
        }
        managedGroups.push({ id: g.id, name: gName, companyIds });
      }
    }

    // Garante nome de grupos aos quais a empresa ativa pertence mesmo quando usuário não é Admin do Grupo
    for (const row of activeGrpLinks ?? []) {
      const g = firstRel(row.workspace_groups as { id?: string; name?: string } | { id?: string; name?: string }[] | null);
      if (g?.id && !groupNamesById[g.id]) {
        groupNamesById[g.id] = g.name || "Workspace";
      }
    }
  } catch {
    // Fallback silencioso se migration 0019/0020 ainda não aplicada
  }

  return {
    activeWorkspaceId: ctx.workspaceId,
    activeCompanyName: companyNamesById[ctx.workspaceId] || ctx.workspaceName,
    writableCompanies,
    managedGroups,
    companyNamesById,
    groupNamesById,
  };
}

/** Retorna IDs dos Workspaces (Grupos) aos quais a empresa ativa pertence com vínculo aceito. */
export async function loadCompanyGroupIdsForWorkspace(workspaceId: string): Promise<string[]> {
  try {
    const { data } = await admin()
      .from("workspace_group_companies")
      .select("group_id")
      .eq("workspace_id", workspaceId)
      .eq("status", "accepted");
    return Array.from(new Set((data ?? []).map((r) => r.group_id as string).filter(Boolean)));
  } catch {
    return [];
  }
}

/** Constrói filtro PostgREST `.or(...)` combinando empresa dona, múltiplas empresas e Workspace. */
export function buildSharedDomainOrFilter(workspaceId: string, groupIds: string[]): string {
  const parts = [`workspace_id.eq.${workspaceId}`, `shared_workspace_ids.cs.{${workspaceId}}`];
  if (groupIds.length > 0) {
    parts.push(`and(visibility_scope.eq.workspace_group,owner_group_id.in.(${groupIds.join(",")}))`);
  }
  return parts.join(",");
}
