import { cache } from "react";
import { createHash } from "crypto";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import type { User } from "@supabase/supabase-js";
import { env } from "../env";
import { userTokenCache, workspaceMemberCache, type CachedWorkspaceMember } from "../cache/server-ttl";
import { listAccessibleCompaniesForUser } from "../company/multi-company";
import { normalizeCompanySlug } from "../company/slug";
import { resolveTenantBySlug } from "../company/tenant";
import {
  ACTIVE_COMPANY_COOKIE,
  WORKSPACE_SELECTED_IDS_COOKIE,
  WORKSPACE_VIEW_MODE_COOKIE,
  resolveWorkspaceViewScope,
  type AccessibleCompany,
  type CompanyAccessLevel,
} from "../company/rules";
import { isPlatformSuperAdmin } from "../platform/super-admin";
import { wrapSupabaseWithAuditTracking } from "../errors/request-context";

/** Cliente com a sessão do usuário (respeita RLS). Usar em Server Components/Actions/Route Handlers. */
export async function createClient() {
  const cookieStore = await cookies();
  return wrapSupabaseWithAuditTracking(
    createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (list) => {
          try {
            list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // chamado de Server Component: o proxy renova a sessão
          }
        },
      },
    }),
  );
}

export interface WorkspaceAccess {
  id: string;
  name: string;
  isSuperAdmin: boolean;
  isUnlimited: boolean;
  isBlocked: boolean;
  isTrialExpired: boolean;
  daysLeft: number;
  flowsLimit: number;
  igAccountsLimit: number;
  whatsappEnabled: boolean;
  subscriptionStatus: "trial" | "active" | "unlimited" | "expired" | "blocked";
  trialEndsAt: string;
}

/** Usuário logado + workspace atual (deduplicado por request com React.cache + cache TTL). */
export const getSessionContext = cache(async () => {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const supabase = wrapSupabaseWithAuditTracking(
    createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (list) => {
          try {
            list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // chamado de Server Component: o proxy renova a sessão
          }
        },
      },
    }),
  );
  const {
    data: { session },
  } = await supabase.auth.getSession();

  let user: User | null = null;
  if (session?.access_token) {
    const tokenKey = createHash("sha256").update(session.access_token).digest("hex");
    const cachedUser = userTokenCache.get(tokenKey) as User | undefined;
    if (cachedUser) {
      user = cachedUser;
    } else {
      const { data } = await supabase.auth.getUser();
      user = data.user;
      if (user) {
        const expMs = (session.expires_at ?? 0) * 1000;
        const ttl = expMs > 0 ? Math.min(300_000, Math.max(5_000, expMs - Date.now() - 10_000)) : 300_000;
        userTokenCache.set(tokenKey, user, ttl);
      }
    }
  } else {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  }

  if (!user) return null;

  const isSuperAdmin = isPlatformSuperAdmin(user.email);
  const requestedSlug = normalizeCompanySlug(headerStore.get("x-tenant-slug"));
  const requestedWorkspaceId = cookieStore.get(ACTIVE_COMPANY_COOKIE)?.value?.trim() || "";
  let rawViewMode = cookieStore.get(WORKSPACE_VIEW_MODE_COOKIE)?.value?.trim() || null;
  const rawSelectedIds = cookieStore.get(WORKSPACE_SELECTED_IDS_COOKIE)?.value?.trim() || null;

  let accessibleCompanies: AccessibleCompany[] = [];
  try {
    accessibleCompanies = await listAccessibleCompaniesForUser(user.id, user.email, isSuperAdmin);
  } catch {
    accessibleCompanies = [];
  }

  let metadataWorkspaceId = "";
  if (!requestedSlug && !requestedWorkspaceId && !rawViewMode) {
    const metaEntry = (user.user_metadata?.default_entry_mode as string | undefined)?.trim();
    if (metaEntry === "workspace") {
      rawViewMode = "workspace";
    } else if (metaEntry && accessibleCompanies.some((c) => c.workspaceId === metaEntry)) {
      metadataWorkspaceId = metaEntry;
    }
  }

  let slugWorkspaceId = "";
  if (requestedSlug) {
    const directSlugMatch = accessibleCompanies.find(
      (c) => normalizeCompanySlug(c.slug || c.tradeName || c.name) === requestedSlug,
    );
    if (directSlugMatch) {
      slugWorkspaceId = directSlugMatch.workspaceId;
    } else {
      const tenant = await resolveTenantBySlug(requestedSlug);
      if (tenant?.workspaceId && accessibleCompanies.some((c) => c.workspaceId === tenant.workspaceId)) {
        slugWorkspaceId = tenant.workspaceId;
      }
    }
  }

  const prelimScope = resolveWorkspaceViewScope({
    accessibleCompanies,
    activeWorkspaceId:
      requestedWorkspaceId || metadataWorkspaceId || accessibleCompanies[0]?.workspaceId || "",
    rawViewMode: slugWorkspaceId ? "company" : rawViewMode,
    rawSelectedIds: slugWorkspaceId ? null : rawSelectedIds,
    isSuperAdmin,
  });

  const effectiveRequestedId =
    slugWorkspaceId ||
    (prelimScope.viewMode === "workspace"
      ? prelimScope.selectedWorkspaceIds[0] || requestedWorkspaceId || metadataWorkspaceId
      : requestedWorkspaceId || metadataWorkspaceId);
  const memberCacheKey = `${user.id}:${effectiveRequestedId || "default"}`;

  let member: CachedWorkspaceMember | null = workspaceMemberCache.get(memberCacheKey) ?? null;

  if (!member) {
    let resolvedWorkspaceId =
      effectiveRequestedId && accessibleCompanies.some((c) => c.workspaceId === effectiveRequestedId)
        ? effectiveRequestedId
        : accessibleCompanies[0]?.workspaceId || "";

    if (resolvedWorkspaceId) {
      const { data: directMember } = await supabase
        .from("workspace_members")
        .select("workspace_id, role, access_profile, status, email, workspaces(*)")
        .eq("user_id", user.id)
        .eq("workspace_id", resolvedWorkspaceId)
        .maybeSingle();

      if (directMember) {
        member = directMember as unknown as CachedWorkspaceMember;
      } else {
        const companyEntry = accessibleCompanies.find((c) => c.workspaceId === resolvedWorkspaceId);
        if (companyEntry) {
          const { admin } = await import("./admin");
          const { data: wsRow } = await admin()
            .from("workspaces")
            .select("*")
            .eq("id", resolvedWorkspaceId)
            .maybeSingle();
          if (wsRow) {
            member = {
              workspace_id: resolvedWorkspaceId,
              role: companyEntry.accessLevel === "admin" || companyEntry.accessLevel === "group_admin" ? "owner" : "viewer",
              access_profile: companyEntry.accessProfile,
              status: "active",
              email: user.email ?? null,
              workspaces: wsRow as Record<string, unknown>,
            };
          }
        }
      }
    }

    if (!member) {
      const { data: fetched } = await supabase
        .from("workspace_members")
        .select("workspace_id, role, access_profile, status, email, workspaces(*)")
        .eq("user_id", user.id)
        .order("created_at")
        .limit(1)
        .maybeSingle();

      if (fetched) {
        member = fetched as unknown as CachedWorkspaceMember;
      } else {
        // Se o usuario existe no auth mas nao tem workspace no ReplyFlow, provisiona automaticamente com 20 dias de teste
        const { admin } = await import("./admin");
        const name = (user.user_metadata?.workspace_name as string) || user.email?.split("@")[0] || "Workspace";
        const trialDays = isSuperAdmin ? 36500 : 20;
        const trialEnds = new Date(Date.now() + trialDays * 86400000).toISOString();

        const insertPayload: Record<string, unknown> = {
          name,
          owner_id: user.id,
          trial_ends_at: trialEnds,
          is_blocked: false,
          is_unlimited: isSuperAdmin,
          flows_limit: isSuperAdmin ? 999999 : 1,
          ig_accounts_limit: isSuperAdmin ? 999999 : 1,
          whatsapp_enabled: isSuperAdmin,
          subscription_status: isSuperAdmin ? "unlimited" : "trial",
        };

        const { data: newWs, error: insertErr } = await admin()
          .from("workspaces")
          .insert(insertPayload)
          .select("*")
          .single();

        if (newWs) {
          await admin()
            .from("workspace_members")
            .insert({ workspace_id: newWs.id, user_id: user.id, role: "owner", email: user.email?.toLowerCase() ?? null });
          member = {
            workspace_id: newWs.id,
            role: "owner",
            access_profile: "administrador",
            workspaces: newWs,
          };
        } else if (insertErr) {
          // Fallback gracioso caso colunas de trial ainda nao existam
          const { data: fallbackWs } = await admin()
            .from("workspaces")
            .insert({ name, owner_id: user.id })
            .select("*")
            .single();
          if (fallbackWs) {
            await admin()
              .from("workspace_members")
              .insert({ workspace_id: fallbackWs.id, user_id: user.id, role: "owner" });
            member = {
              workspace_id: fallbackWs.id,
              role: "owner",
              access_profile: "administrador",
              workspaces: fallbackWs,
            };
          }
        }
      }
    }

    if (member) {
      workspaceMemberCache.set(memberCacheKey, member, 180_000);
    }
  }

  if (!member) return null;
  const ws = member.workspaces ?? {};
  const wsName = (ws.name as string) || "Workspace";
  const createdAt = (ws.created_at as string) || new Date().toISOString();

  // Calcula vigencia de 20 dias a partir de trial_ends_at ou created_at
  const defaultTrialEnd = new Date(new Date(createdAt).getTime() + 20 * 86400000).toISOString();
  const trialEndsAt = (ws.trial_ends_at as string) || defaultTrialEnd;
  const daysLeft = Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / 86400000));
  const isUnlimited = isSuperAdmin || Boolean(ws.is_unlimited);
  const isBlocked = !isSuperAdmin && Boolean(ws.is_blocked);
  const isTrialExpired = !isUnlimited && daysLeft <= 0;
  const flowsLimit = isUnlimited ? 999999 : (Number(ws.flows_limit) || 1);
  const igAccountsLimit = isUnlimited ? 999999 : (Number(ws.ig_accounts_limit) || 1);
  const whatsappEnabled = isUnlimited || Boolean(ws.whatsapp_enabled);
  const subscriptionStatus = isBlocked
    ? "blocked"
    : isUnlimited
    ? "unlimited"
    : isTrialExpired
    ? "expired"
    : "trial";

  const access: WorkspaceAccess = {
    id: member.workspace_id,
    name: wsName,
    isSuperAdmin,
    isUnlimited,
    isBlocked,
    isTrialExpired,
    daysLeft,
    flowsLimit,
    igAccountsLimit,
    whatsappEnabled,
    subscriptionStatus,
    trialEndsAt,
  };

  const activeEntry = accessibleCompanies.find((c) => c.workspaceId === member!.workspace_id);
  const companyAccessLevel: CompanyAccessLevel = activeEntry?.accessLevel ?? "admin";
  const isReadOnlyGroupViewer = companyAccessLevel === "group_readonly";
  const finalScope = resolveWorkspaceViewScope({
    accessibleCompanies,
    activeWorkspaceId: member.workspace_id,
    rawViewMode: slugWorkspaceId ? "company" : rawViewMode,
    rawSelectedIds: slugWorkspaceId ? null : rawSelectedIds,
    isSuperAdmin,
  });

  const activeSlug =
    finalScope.viewMode === "workspace"
      ? null
      : activeEntry?.slug ||
        (ws.slug as string | null) ||
        normalizeCompanySlug((ws.trade_name as string | null) || wsName) ||
        null;

  const workspaceGroupName =
    accessibleCompanies.find((c) => c.groupNames?.length > 0)?.groupNames[0] ||
    (user.user_metadata?.workspace_group_name as string | undefined) ||
    "Workspace";
  const workspaceGroupLogoUrl =
    accessibleCompanies.find((c) => c.groupLogoUrl)?.groupLogoUrl ?? null;

  return {
    supabase,
    user,
    workspaceId: member.workspace_id,
    workspaceName: wsName,
    workspaceLegalName: (ws.legal_name as string | null) ?? null,
    activeSlug,
    role: member.role,
    accessProfile: (member.access_profile as string | null) ?? null,
    memberEmail: (member.email as string | null) ?? null,
    brand: ((ws.brand as Record<string, unknown>) ?? {}) as Record<string, unknown>,
    settings: ((ws.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>,
    workspace: access,
    accessibleCompanies,
    companyAccessLevel,
    isReadOnlyGroupViewer,
    viewMode: finalScope.viewMode,
    selectedWorkspaceIds: finalScope.selectedWorkspaceIds,
    isWorkspaceAdmin: finalScope.isWorkspaceAdmin,
    workspaceGroupName,
    workspaceGroupLogoUrl,
    companyNameById: finalScope.companyNameById,
  };
});

export async function requireSession() {
  const ctx = await getSessionContext();
  if (!ctx) {
    const { redirect } = await import("next/navigation");
    redirect("/login");
  }
  return ctx!;
}
