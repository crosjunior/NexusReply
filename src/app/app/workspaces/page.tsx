import { FolderKanban } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import {
  loadGroupsAndRequestsForUser,
  loadWorkspaceCompaniesStats,
} from "@/lib/company/multi-company";
import { PageHeader } from "@/components/ui/page";
import { WorkspaceHubClient } from "@/components/company/WorkspaceHubClient";

export const dynamic = "force-dynamic";

export default async function WorkspacesHubPage() {
  const ctx = await getCrmContext();
  const isCompanyAdmin = !ctx.isReadOnlyGroupViewer && (ctx.profile === "administrador" || ctx.isSuperAdmin);

  const groupsData = await loadGroupsAndRequestsForUser(ctx.userId, ctx.workspaceId, isCompanyAdmin);
  const allCompanyIds = groupsData.groups.flatMap((g) => g.companies.map((c) => c.workspaceId));
  const statsByWorkspaceId = await loadWorkspaceCompaniesStats(allCompanyIds);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={FolderKanban}
        title="Workspace & Grupo"
        description="Visão consolidada do Workspace (Grupo Empresarial ou Integrador), dados institucionais, indicadores somados e empresas ativas ou desativadas."
        breadcrumb={[{ label: "Empresa e Governança" }, { label: "Workspace & Grupo" }]}
      />
      <WorkspaceHubClient
        activeWorkspaceId={ctx.workspaceId}
        isCompanyAdmin={isCompanyAdmin}
        groups={groupsData.groups}
        pendingForCompany={groupsData.pendingForCompany}
        pendingForGroups={groupsData.pendingForGroups}
        statsByWorkspaceId={statsByWorkspaceId}
      />
    </div>
  );
}
