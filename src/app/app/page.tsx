import { Suspense } from "react";
import { requireSession } from "@/lib/supabase/server";
import { getCrmContext } from "@/lib/crm/context";
import { toTenantHref } from "@/lib/company/slug";
import { resolveDashboardRole } from "@/lib/dashboard/roles";
import { loadProfileDashboardData } from "@/lib/dashboard/service";
import { ProfileDashboardOrchestrator } from "@/components/dashboard/ProfileDashboardOrchestrator";
import { Toasts } from "@/components/cms-v2/ui";

export const dynamic = "force-dynamic";

interface DashboardPageProps {
  searchParams?: Promise<{ perfil?: string; mes?: string }>;
}

/**
 * Rota Única por Perfil (Single-Page Action Dashboard).
 * Carrega 100% dos indicadores autorizados em 1 única chamada RPC ao Postgres
 * e mantém atualização em tempo real via Supabase Realtime no cliente.
 */
export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const [session, ctx, resolvedParams] = await Promise.all([
    requireSession(),
    getCrmContext(),
    searchParams ?? Promise.resolve({} as { perfil?: string; mes?: string }),
  ]);

  const scopeIds =
    ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
  const isWorkspaceMode = ctx.viewMode === "workspace";

  const { role, canSwitchRolePreview, isPreview } = resolveDashboardRole({
    rawAccessProfile: session.accessProfile,
    profile: ctx.profile,
    legacyRole: session.role,
    isSuperAdmin: ctx.isSuperAdmin,
    isReadOnlyGroupViewer: ctx.isReadOnlyGroupViewer,
    previewRole: resolvedParams?.perfil ?? null,
    settings: ctx.settings,
  });

  const initialData = await loadProfileDashboardData({
    workspaceIds: scopeIds,
    role,
    userId: ctx.userId,
    monthRef: resolvedParams?.mes ?? null,
  });

  const metaName =
    typeof session.user.user_metadata?.full_name === "string"
      ? session.user.user_metadata.full_name.trim()
      : "";
  const userName =
    metaName ||
    (ctx.userEmail ? ctx.userEmail.split("@")[0] : "") ||
    "Equipe Comercial";

  const inboxHref = toTenantHref("/app/inbox", session.activeSlug);

  return (
    <>
      <Suspense fallback={null}>
        <ProfileDashboardOrchestrator
          initialData={initialData}
          activeRole={role}
          previewRole={isPreview ? role : null}
          canSwitchRolePreview={canSwitchRolePreview}
          isReadOnly={ctx.isReadOnlyGroupViewer}
          workspaceId={ctx.workspaceId}
          workspaceIds={scopeIds}
          workspaceName={ctx.workspaceName}
          isWorkspaceMode={isWorkspaceMode}
          workspaceGroupName={ctx.workspaceGroupName}
          userName={userName}
          inboxHref={inboxHref}
        />
      </Suspense>
      <Toasts />
    </>
  );
}
