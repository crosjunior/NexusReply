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
import { NAV_GROUPS } from "@/components/layout/nav-config";
import { can, normalizeProfile, PROFILES } from "@/lib/crm/rbac";
import { hasVerifiedTotpFactor, shouldRequireMfaEnrollment } from "@/lib/crm/mfa";
import { isFeatureEnabled } from "@/lib/workspace/feature-keys";
import { MfaRequiredGate } from "@/components/company/MfaRequiredGate";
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
  const allowed = NAV_GROUPS.flatMap((g) => g.items)
    .filter((i) => !i.superAdminOnly && (!i.resource || can(profile, i.resource, "R") || can(profile, i.resource, "C")))
    .map((i) => i.href);

  const brandObj = (brand as { primary_color?: string; secondary_color?: string; logo_url?: string; slogan?: string; portal_greeting?: string } | null) ?? {};
  const brandColor = brandObj.primary_color || null;
  const brandLogoUrl = brandObj.logo_url || null;
  const brandVars = buildBrandCssVars(brandObj.primary_color, brandObj.secondary_color) as CSSProperties;

  const notifKey = `${workspaceId}:${user.id}`;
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
            .eq("workspace_id", workspaceId)
            .or(`user_id.is.null,user_id.eq.${user.id}`)
            .is("read_at", null)
            .then(({ count }) => {
              const n = count ?? 0;
              unreadNotifCache.set(notifKey, n, 20_000);
              return n;
            }),
      mfaFeatureEnabled
        ? supabase.auth.mfa
            .listFactors()
            .then(({ data: factors }) => shouldRequireMfaEnrollment(settings, profile, hasVerifiedTotpFactor(factors)))
            .catch(() => false)
        : Promise.resolve(false),
      getPlatformBrandConfig(),
      loadUserProfile(user.id, user.email ?? ""),
      cachedTeams !== undefined
        ? Promise.resolve(cachedTeams)
        : admin()
            .from("teams")
            .select("name")
            .eq("workspace_id", workspaceId)
            .order("name")
            .limit(100)
            .then(({ data }) => {
              const names = ((data ?? []) as Array<{ name?: string }>)
                .map((t) => t.name || "")
                .filter(Boolean);
              workspaceTeamsCache.set(workspaceId, names, 60_000);
              return names;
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
              workspaceRoleMembersCache.set(workspaceId, rows, 60_000);
              return rows;
            }),
    ]);

  const activeCompanyLegalName = workspaceLegalName ?? null;
  const activeCompanySlogan = brandObj.slogan || null;

  return (
    <div className="flex h-full flex-col md:flex-row" style={brandVars}>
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
      />

      <main className="min-h-0 flex-1 overflow-y-auto pb-16 md:pb-0 flex flex-col">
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
        />

        {/* Banner de Período de Teste Gratuito */}
        {!workspace.isUnlimited && (
          <div
            className={`px-4 py-2 text-xs font-medium flex items-center justify-between border-b ${
              workspace.isTrialExpired
                ? "bg-amber-50 border-amber-200 text-amber-900"
                : "bg-blue-50 border-blue-200 text-blue-900"
            }`}
          >
            <div className="flex items-center gap-2">
              {workspace.isTrialExpired ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    <strong>Período de teste gratuito expirado.</strong> Seus fluxos existentes continuam salvos. Para desbloquear novos fluxos e WhatsApp, fale com o administrador.
                  </span>
                </>
              ) : (
                <>
                  <Clock className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>
                    Período de Teste Gratuito: <strong>{workspace.daysLeft} dias restantes</strong> (limite: 1 fluxo • 1 conta Instagram).
                  </span>
                </>
              )}
            </div>
            {supportEmail && (
              <a
                href={`mailto:${supportEmail}?subject=${encodeURIComponent(`Upgrade ${platformBrand.appName} - Plano VIP`)}`}
                className="ml-3 shrink-0 rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-800 shadow-xs hover:bg-zinc-100 border border-zinc-200"
              >
                Liberar Ilimitado
              </a>
            )}
          </div>
        )}

        <div className="flex-1">{needsMfaEnrollment ? <MfaRequiredGate>{children}</MfaRequiredGate> : children}</div>
      </main>

      <MobileNav allowed={allowed} isSuperAdmin={workspace.isSuperAdmin} activeSlug={activeSlug} />
    </div>
  );
}
