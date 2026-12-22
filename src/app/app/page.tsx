import { Suspense } from "react";
import { requireSession } from "@/lib/supabase/server";
import { getCrmContext } from "@/lib/crm/context";
import { toTenantHref } from "@/lib/company/slug";
import { resolveDashboardRole } from "@/lib/dashboard/roles";
import { normalizeDashboardPeriod } from "@/lib/dashboard/period";
import { loadProfileDashboardData } from "@/lib/dashboard/service";
import { ProfileDashboardOrchestrator } from "@/components/dashboard/ProfileDashboardOrchestrator";
import {
  BrandDistributionQueueCard,
  type BrandQueueItemView,
} from "@/components/dashboard/BrandDistributionQueueCard";
import { Toasts } from "@/components/cms-v2/ui";
import { admin } from "@/lib/supabase/admin";
import { isFeatureEnabled } from "@/lib/workspace/feature-keys";
import { loadMembers } from "@/lib/crm/members";

export const dynamic = "force-dynamic";

interface DashboardPageProps {
  searchParams?: Promise<{ perfil?: string; mes?: string; periodo?: string }>;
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
    searchParams ?? Promise.resolve({} as { perfil?: string; mes?: string; periodo?: string }),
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

  const activePeriod = normalizeDashboardPeriod(resolvedParams?.periodo ?? null);

  const initialData = await loadProfileDashboardData({
    workspaceIds: scopeIds,
    role,
    userId: ctx.userId,
    period: activePeriod,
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

  // Bloco "Aguardando distribuição" visível apenas para gestor/administrador com brand_routing ligado
  let queueItems: BrandQueueItemView[] = [];
  let queueExecutives: { user_id: string; name: string }[] = [];
  const canViewBrandQueue =
    ctx.isSuperAdmin ||
    ctx.profile === "administrador" ||
    ctx.profile === "gestor" ||
    ctx.profile === "coordenador" ||
    ctx.profile === "supervisor" ||
    ctx.profile === "diretor";

  if (canViewBrandQueue && isFeatureEnabled(ctx.settings, "brand_routing")) {
    try {
      const db = admin();
      const [qRes, members] = await Promise.all([
        db
          .from("distribution_queue")
          .select(
            "id, reported_brand, reason, created_at, contacts(name, phone_number, username), conversations(channel), brands(name)",
          )
          .eq("workspace_id", ctx.workspaceId)
          .eq("status", "aguardando_distribuicao")
          .order("created_at", { ascending: true })
          .limit(50),
        loadMembers(ctx.workspaceId),
      ]);
      if (!qRes.error && qRes.data) {
        queueItems = qRes.data.map((row) => {
          const ct = row.contacts as unknown as {
            name?: string | null;
            phone_number?: string | null;
            username?: string | null;
          } | null;
          const conv = row.conversations as unknown as { channel?: string | null } | null;
          const br = row.brands as unknown as { name?: string | null } | null;
          return {
            id: String(row.id),
            reported_brand: (row.reported_brand as string | null) ?? null,
            suggested_brand_name: br?.name ?? null,
            reason: String(row.reason),
            contact_label: ct?.name || ct?.phone_number || (ct?.username ? `@${ct.username}` : "Lead"),
            last_message: null,
            channel: conv?.channel || "whatsapp",
            created_at: String(row.created_at),
          };
        });
      }
      queueExecutives = members.map((m) => ({ user_id: m.user_id, name: m.name }));
    } catch {
      // isolado: se migration 0068 não estiver aplicada, dashboard segue idêntico
    }
  }

  return (
    <>
      {canViewBrandQueue && queueItems.length > 0 && (
        <div className="px-4 pt-4 md:px-6">
          <BrandDistributionQueueCard items={queueItems} executives={queueExecutives} />
        </div>
      )}
      <Suspense fallback={null}>
        <ProfileDashboardOrchestrator
          initialData={initialData}
          activeRole={role}
          activePeriod={activePeriod}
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
