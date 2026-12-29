import { after } from "next/server";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import {
  unreadNotifCache,
  workspaceRoleMembersCache,
  workspaceTeamsCache,
} from "@/lib/cache/server-ttl";
import { signOut } from "./actions";
import { Clock, AlertTriangle, Lock } from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { MobileNav } from "@/components/layout/MobileNav";
import { TopBar } from "@/components/layout/TopBar";
import { AppShellClient } from "@/components/layout/AppShellClient";
import { WorkspaceUnitBanner } from "@/components/layout/WorkspaceUnitBanner";
import { NAV_GROUPS } from "@/components/layout/nav-config";
import { ProfileRouteGuard } from "@/components/layout/ProfileRouteGuard";
import { can, normalizeProfile, PROFILES } from "@/lib/crm/rbac";
import { getProfileAccessPolicy } from "@/lib/crm/profile-access";
import { hasVerifiedTotpFactor, shouldRequireMfaEnrollment } from "@/lib/crm/mfa";
import { isFeatureEnabled } from "@/lib/workspace/feature-keys";
import { GLOBAL_MODULE_BY_HREF, isGlobalModuleEnabled, type GlobalModuleKey } from "@/lib/workspace/global-modules";
import { isAnyWorkspaceModuleEnabled } from "@/lib/workspace/features";
import { MfaRequiredGate } from "@/components/company/MfaRequiredGate";
import { FirstLoginOnboardingGate } from "@/components/company/FirstLoginOnboardingGate";
import { OnboardingTour } from "@/components/onboarding/OnboardingTour";
import { buildBrandCssVars } from "@/lib/brand/theme";
import { getPlatformBrandConfig } from "@/lib/platform/brand";
import { getPlatformSupportEmail } from "@/lib/platform/super-admin";
import { loadUserProfile } from "@/lib/company/multi-company";
import type { CompanyRoleMemberOption } from "@/components/layout/UserMenuModals";
import type { CSSProperties } from "react";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const {
    supabase,
    workspaceName,
    workspaceLegalName,
    activeSlug,
    user,
    workspace,
    workspaceId,
    role,
    accessProfile,
    memberEmail,
    brand,
    settings,
    accessibleCompanies,
    isReadOnlyGroupViewer,
    viewMode,
    selectedWorkspaceIds,
    isWorkspaceAdmin,
    workspaceGroupName,
    workspaceGroupLogoUrl,
  } = await requireSession();

  const supportEmail = getPlatformSupportEmail();

  // Se o usuário estiver bloqueado pelo administrador
  if (workspace.isBlocked) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 p-6 text-center">
        <div className="card max-w-md p-8 shadow-lg">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-600">
            <Lock className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-xl font-bold text-zinc-900">Acesso Suspenso</h2>
          <p className="mt-2 text-sm text-zinc-600">
            Sua conta está suspensa temporariamente pelo administrador do sistema.
          </p>
          <div className="mt-6 rounded-lg bg-zinc-100 p-3 text-xs text-zinc-500 font-mono">
            ID: {workspace.id}
          </div>
          <p className="mt-4 text-xs text-zinc-500">
            Para reativar seu acesso, entre em contato com{" "}
            <span className="font-semibold text-zinc-800">{supportEmail || "o administrador da plataforma"}</span>
          </p>
          <form action={signOut} className="mt-6">
            <button className="btn-secondary w-full">Sair da Conta</button>
          </form>
        </div>
      </div>
    );
  }

  // Sincroniza e-mail do membro em background quando estiver vazio (sem bloquear navegação)
  if (!memberEmail && user.email) {
    const email = user.email.toLowerCase();
    after(async () => {
      await admin()
        .from("workspace_members")
        .update({ email })
        .eq("workspace_id", workspaceId)
        .eq("user_id", user.id);
    });
  }

  const profile = isReadOnlyGroupViewer
    ? "diretor"
    : workspace.isSuperAdmin
      ? "administrador"
      : normalizeProfile(accessProfile ?? undefined, role ?? undefined);
  const profileLabel = isReadOnlyGroupViewer
    ? "Leitura (Grupo)"
    : (PROFILES.find((p) => p.key === profile)?.name ?? "Administrador");

  // Menu e cards aparecem apenas se o perfil possuir leitura no recurso (PRD §2.7.18)
  // e, para módulos sob controle do Administrador Global (Mapa/Plantas, Landing Institucional, Relacionamento),
  // somente se explicitamente ativados para a empresa em /app/admin/modules.
  const relationshipEnabled =
    viewMode === "workspace"
      ? await isAnyWorkspaceModuleEnabled(
          selectedWorkspaceIds.length > 0 ? selectedWorkspaceIds : [workspaceId],
          "relationship",
        )
      : isGlobalModuleEnabled(settings, "relationship");

  const isModuleAllowed = (mod: GlobalModuleKey) =>
    mod === "relationship" ? relationshipEnabled : isGlobalModuleEnabled(settings, mod);

  const rawPolicyProfile = isReadOnlyGroupViewer
    ? "diretor"
    : workspace.isSuperAdmin
      ? "administrador"
      : (accessProfile ?? role ?? profile);
  const profilePolicy = getProfileAccessPolicy(rawPolicyProfile, workspace.isSuperAdmin);
  const profileAllowedSet =
    profilePolicy.allowedHrefs === "*" ? null : new Set(profilePolicy.allowedHrefs);

  const allowed = NAV_GROUPS.flatMap((g) => g.items)
    .filter((i) => {
      if (i.superAdminOnly) return false;
      if (i.adminOnly) {
        return workspace.isSuperAdmin || (!isReadOnlyGroupViewer && profile === "administrador");
      }
      if (profileAllowedSet && !profileAllowedSet.has(i.href)) return false;
      const globalMod = GLOBAL_MODULE_BY_HREF[i.href];
      if (globalMod && !isModuleAllowed(globalMod)) return false;
      if (i.href === "/app/agents") {
        return (
          can(profile, "agents", "R") ||
          can(profile, "agents", "C") ||
          can(profile, "channels", "R") ||
          can(profile, "channels", "C")
        );
      }
      return !i.resource || can(profile, i.resource, "R") || can(profile, i.resource, "C");
    })
    .map((i) => i.href);

  const brandObj = (brand as { primary_color?: string; secondary_color?: string; logo_url?: string; slogan?: string; portal_greeting?: string } | null) ?? {};
  const brandColor = brandObj.primary_color || null;
  const brandLogoUrl = brandObj.logo_url || null;
  const brandVars = buildBrandCssVars(brandObj.primary_color, brandObj.secondary_color) as CSSProperties;

  const notifKey = `${viewMode}:${selectedWorkspaceIds.join(",")}:${user.id}`;
  const cachedUnread = unreadNotifCache.get(notifKey);
  const cachedTeams = workspaceTeamsCache.get(workspaceId);
  const cachedMembers = workspaceRoleMembersCache.get(workspaceId) as CompanyRoleMemberOption[] | undefined;
  const mfaFeatureEnabled = isFeatureEnabled(settings, "mfa_required_roles");

  const [unreadCount, needsMfaEnrollment, platformBrand, userProfile, companyDepartments, companyMembers] =
    await Promise.all([
      cachedUnread !== undefined
        ? Promise.resolve(cachedUnread)
        : admin()
            .from("notifications")
            .select("id", { count: "exact", head: true })
            .in("workspace_id", selectedWorkspaceIds)
            .or(`user_id.is.null,user_id.eq.${user.id}`)
            .is("read_at", null)
            .then(({ count }) => {
              const n = count ?? 0;
              unreadNotifCache.set(notifKey, n, 20_000);
              return n;
            }),
      mfaFeatureEnabled
        ? Array.isArray(user.factors)
          ? Promise.resolve(
              shouldRequireMfaEnrollment(
                settings,
                profile,
                hasVerifiedTotpFactor({ all: user.factors as Array<{ id?: string; factor_type?: string | null; status?: string | null }> }),
              ),
            )
          : supabase.auth.mfa
              .listFactors()
              .then(({ data: factors }) => shouldRequireMfaEnrollment(settings, profile, hasVerifiedTotpFactor(factors)))
              .catch(() => false)
        : Promise.resolve(false),
      getPlatformBrandConfig(),
      loadUserProfile(
        user.id,
        user.email ?? "",
        (user.user_metadata?.default_entry_mode as string | undefined) ?? null,
      ),
      cachedTeams !== undefined
        ? Promise.resolve(cachedTeams)
        : admin()
            .from("teams")
            .select("name")
            .eq("workspace_id", workspaceId)
            .order("name")
            .limit(100)
            .then(({ data }) => {
              const teamNames = ((data ?? []) as Array<{ name?: string }>)
                .map((t) => t.name || "")
                .filter(Boolean);
              const rawDepts = Array.isArray((settings as Record<string, unknown> | null)?.departments)
                ? ((settings as Record<string, unknown>).departments as unknown[])
                    .map((d) => String(d).trim())
                    .filter(Boolean)
                : [];
              const merged = Array.from(new Set([...rawDepts, ...teamNames])).sort((a, b) =>
                a.localeCompare(b, "pt-BR"),
              );
              workspaceTeamsCache.set(workspaceId, merged, 180_000);
              return merged;
            }),
      cachedMembers !== undefined
        ? Promise.resolve(cachedMembers)
        : admin()
            .from("workspace_members")
            .select("user_id, display_name, email, job_title, access_profile, status")
            .eq("workspace_id", workspaceId)
            .limit(200)
            .then(({ data }) => {
              const rows = (data ?? []) as CompanyRoleMemberOption[];
              workspaceRoleMembersCache.set(workspaceId, rows, 180_000);
              return rows;
            }),
    ]);

  const activeCompanyLegalName = workspaceLegalName ?? null;
  const activeCompanySlogan = brandObj.slogan || null;

  const trialBanner = !workspace.isUnlimited ? (
    <div
      className={`flex items-center justify-between border-b px-4 py-2 text-xs font-medium ${
        workspace.isTrialExpired
          ? "border-warning-200 bg-warning-50 text-warning-900 dark:border-warning-500/30 dark:bg-warning-500/15 dark:text-warning-200"
          : "border-brand-200 bg-brand-50 text-navy-900 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-white/90"
      }`}
    >
      <div className="flex items-center gap-2">
        {workspace.isTrialExpired ? (
          <>
            <AlertTriangle className="h-4 w-4 shrink-0 text-warning-600 dark:text-warning-400" />
            <span>
              <strong>Período de teste gratuito expirado.</strong> Seus fluxos existentes continuam salvos. Para desbloquear novos fluxos e WhatsApp, fale com o administrador.
            </span>
          </>
        ) : (
          <>
            <Clock className="h-4 w-4 shrink-0 text-brand-500 dark:text-cyan-electric" />
            <span>
              Período de Teste Gratuito: <strong>{workspace.daysLeft} dias restantes</strong> (limite: 1 fluxo • 1 conta Instagram).
            </span>
          </>
        )}
      </div>
      {supportEmail && (
        <a
          href={`mailto:${supportEmail}?subject=${encodeURIComponent(`Upgrade ${platformBrand.appName} - Plano VIP`)}`}
          className="ms-3 shrink-0 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-navy-900 shadow-theme-xs hover:bg-gray-100 dark:border-gray-700 dark:bg-charcoal-800 dark:text-white dark:hover:bg-charcoal-700"
        >
          Liberar Ilimitado
        </a>
      )}
    </div>
  ) : null;

  const topBanner = (
    <>
      {trialBanner}
      <WorkspaceUnitBanner
        viewMode={viewMode}
        activeWorkspaceId={workspaceId}
        activeCompanyName={workspaceName}
        accessibleCompanies={accessibleCompanies}
        activeSlug={activeSlug}
      />
    </>
  );

  return (
    <AppShellClient
      brandVars={brandVars}
      sidebar={
        <Sidebar
          allowed={allowed}
          workspaceName={workspaceName}
          platformAppName={platformBrand.appName}
          platformLogoUrl={platformBrand.logoUrl}
          activeSlug={activeSlug}
          isSuperAdmin={workspace.isSuperAdmin}
          profileLabel={profileLabel}
          brandColor={brandColor}
          logoUrl={brandLogoUrl}
          viewMode={viewMode}
          selectedCount={selectedWorkspaceIds.length}
        />
      }
      topBar={
        <TopBar
          userEmail={user.email ?? ""}
          unreadCount={unreadCount}
          signOutAction={signOut}
          activeWorkspaceId={workspaceId}
          activeCompanyName={workspaceName}
          activeCompanyLegalName={activeCompanyLegalName}
          activeCompanySlogan={activeCompanySlogan}
          activeCompanyLogoUrl={brandLogoUrl}
          activeSlug={activeSlug}
          accessibleCompanies={accessibleCompanies}
          isReadOnlyGroupViewer={isReadOnlyGroupViewer}
          userProfile={userProfile}
          companyDepartments={companyDepartments}
          companyMembers={companyMembers}
          currentUserId={user.id}
          viewMode={viewMode}
          selectedWorkspaceIds={selectedWorkspaceIds}
          isWorkspaceAdmin={isWorkspaceAdmin}
          workspaceGroupName={workspaceGroupName}
          workspaceGroupLogoUrl={workspaceGroupLogoUrl}
          allowedRoutes={allowed}
          isSuperAdmin={workspace.isSuperAdmin}
        />
      }
      banner={topBanner}
      mobileNav={<MobileNav allowed={allowed} isSuperAdmin={workspace.isSuperAdmin} activeSlug={activeSlug} />}
    >
      <ProfileRouteGuard
        allowed={allowed}
        profileLabel={profileLabel}
        activeSlug={activeSlug}
        isSuperAdmin={workspace.isSuperAdmin}
      >
        {needsMfaEnrollment ? (
          <MfaRequiredGate>{children}</MfaRequiredGate>
        ) : (
          <FirstLoginOnboardingGate
            termsAcceptedAt={
              userProfile.terms_accepted_at ??
              ((user.user_metadata?.terms_accepted_at as string | undefined) ?? null)
            }
            profileCompletedAt={
              userProfile.profile_completed_at ??
              ((user.user_metadata?.profile_completed_at as string | undefined) ?? null)
            }
            userEmail={user.email ?? ""}
            userName={userProfile.full_name || user.email?.split("@")[0] || "Usuário"}
            activeSlug={activeSlug}
          >
            {children}
            <OnboardingTour
              tourCompletedAt={
                userProfile.onboarding_tour_completed_at ??
                ((user.user_metadata?.onboarding_tour_completed_at as string | undefined) ?? null)
              }
              profileCompletedAt={
                userProfile.profile_completed_at ??
                ((user.user_metadata?.profile_completed_at as string | undefined) ?? null)
              }
              activeSlug={activeSlug}
              allowedRoutes={allowed}
              isSuperAdmin={workspace.isSuperAdmin}
            />
          </FirstLoginOnboardingGate>
        )}
      </ProfileRouteGuard>
    </AppShellClient>
  );
}
