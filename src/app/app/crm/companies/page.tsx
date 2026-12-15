import { Building2 } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import {
  buildSharedDomainOrFilter,
  loadCompanyGroupIdsForWorkspace,
  loadOwnershipOptionsForUser,
} from "@/lib/company/multi-company";
import { canEditOwnedRecord, formatOwnershipBadge, type DomainVisibilityScope } from "@/lib/company/rules";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page";
import { CompaniesManager, type CompanyRow } from "@/components/crm/CompaniesManager";

export const dynamic = "force-dynamic";

export default async function CompaniesPage() {
  const ctx = await getCrmContext();
  const scopeIds = ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
  const db = admin();

  const [ownershipOptions, groupIds] = await Promise.all([
    loadOwnershipOptionsForUser(ctx),
    loadCompanyGroupIdsForWorkspace(ctx.workspaceId),
  ]);
  const writableIds = ownershipOptions.writableCompanies.map((c) => c.workspaceId);
  const canEditActive = ctx.can("companies", "U");
  const canDeleteActive = ctx.can("companies", "D");

  const extendedCols =
    "id, workspace_id, visibility_scope, shared_workspace_ids, owner_group_id, name, trade_name, cnpj, segment, size, website, phone, email, parent_id, tags, notes, created_at";
  const baseCols =
    "id, workspace_id, name, trade_name, cnpj, segment, size, website, phone, email, parent_id, tags, notes, created_at";

  const sharedOrFilter = (() => {
    if (scopeIds.length === 1) return buildSharedDomainOrFilter(scopeIds[0], groupIds);
    const allGroupIds = Array.from(
      new Set([...groupIds, ...ctx.accessibleCompanies.flatMap((c) => c.groupIds ?? [])].filter(Boolean)),
    );
    const parts = [
      `workspace_id.in.(${scopeIds.join(",")})`,
      ...scopeIds.map((id) => `shared_workspace_ids.cs.{${id}}`),
    ];
    if (allGroupIds.length > 0) {
      parts.push(`and(visibility_scope.eq.workspace_group,owner_group_id.in.(${allGroupIds.join(",")}))`);
    }
    return parts.join(",");
  })();

  let companiesData: Array<Record<string, unknown>> = [];
  const extRes = await db
    .from("companies")
    .select(extendedCols)
    .or(sharedOrFilter)
    .is("deleted_at", null)
    .order("name");

  if (!extRes.error) {
    companiesData = (extRes.data ?? []) as Array<Record<string, unknown>>;
  } else {
    const fbRes = await db
      .from("companies")
      .select(baseCols)
      .in("workspace_id", scopeIds)
      .is("deleted_at", null)
      .order("name");
    companiesData = (fbRes.data ?? []) as Array<Record<string, unknown>>;
  }

  const [contactsRes, dealsRes] = await Promise.all([
    db.from("contacts").select("company_id").in("workspace_id", scopeIds).not("company_id", "is", null),
    db.from("deals").select("company_id, value, status").in("workspace_id", scopeIds).not("company_id", "is", null),
  ]);

  const contactCount = new Map<string, number>();
  for (const c of contactsRes.data ?? []) contactCount.set(c.company_id as string, (contactCount.get(c.company_id as string) ?? 0) + 1);
  const pipeline = new Map<string, number>();
  for (const d of dealsRes.data ?? []) {
    if (d.status === "open") pipeline.set(d.company_id as string, (pipeline.get(d.company_id as string) ?? 0) + Number(d.value || 0));
  }

  const rows: CompanyRow[] = companiesData.map((c) => {
    const wsId = (c.workspace_id as string) || ctx.workspaceId;
    const scope = ((c.visibility_scope as string) || "company") as DomainVisibilityScope;
    const sharedIds = (c.shared_workspace_ids as string[] | null) ?? [];
    const ownerGroupId = (c.owner_group_id as string | null) ?? null;

    return {
      ...(c as unknown as CompanyRow),
      workspace_id: wsId,
      visibility_scope: scope,
      shared_workspace_ids: sharedIds,
      owner_group_id: ownerGroupId,
      owner_badge: formatOwnershipBadge({
        recordWorkspaceId: wsId,
        activeWorkspaceId: ctx.workspaceId,
        visibilityScope: scope,
        sharedWorkspaceIds: sharedIds,
        ownerCompanyName: ownershipOptions.companyNamesById[wsId],
        ownerGroupName: ownerGroupId ? ownershipOptions.groupNamesById[ownerGroupId] : null,
      }),
      can_edit_record: canEditOwnedRecord({
        recordWorkspaceId: wsId,
        writableCompanyIds: writableIds,
        canEditActive,
      }),
      contacts_count: contactCount.get(c.id as string) ?? 0,
      open_pipeline: pipeline.get(c.id as string) ?? 0,
    };
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Building2}
        title="Clientes"
        description="Cadastro de clientes B2B com CNPJ validado, domínio por empresa ou Workspace, contatos e pipeline vinculados."
        breadcrumb={[{ label: "CRM" }, { label: "Clientes" }]}
      />
      <CompaniesManager
        initial={rows}
        canCreate={ctx.can("companies", "C")}
        canEdit={canEditActive}
        canDelete={canDeleteActive}
        canExport={ctx.can("exports", "E")}
        ownershipOptions={ownershipOptions}
      />
    </div>
  );
}
