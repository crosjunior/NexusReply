import { NextRequest, NextResponse } from "next/server";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { getSessionContext } from "@/lib/supabase/server";
import { filterActiveCompanies } from "@/lib/company/rules";
import { isGlobalModuleEnabled } from "@/lib/workspace/global-modules";
import { isAnyWorkspaceModuleEnabled, isWorkspaceModuleEnabled } from "@/lib/workspace/features";
import {
  computeRecurrenceDashboard,
  resolveCmsAllowedEmpreendimentos,
  type CompanyScopeDescriptor,
  type DashboardPeriod,
} from "@/lib/cms/recurrence-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_PERIODS = new Set<DashboardPeriod>(["7d", "30d", "mes_anterior", "personalizado"]);

export async function GET(req: NextRequest) {
  const [{ auth, error }, session] = await Promise.all([requireCmsApiAuth(), getSessionContext()]);
  if (error) return error;

  const url = new URL(req.url);
  const empreendimentoId = url.searchParams.get("empreendimentoId")?.trim() || "todos";
  const rawPeriod = (url.searchParams.get("period")?.trim() || "30d") as DashboardPeriod;
  const period: DashboardPeriod = VALID_PERIODS.has(rawPeriod) ? rawPeriod : "30d";
  const startDate = url.searchParams.get("startDate")?.trim() || null;
  const endDate = url.searchParams.get("endDate")?.trim() || null;

  const viewMode = session?.viewMode === "workspace" ? "workspace" : "company";
  const activeCompaniesRaw = filterActiveCompanies(session?.accessibleCompanies ?? []);
  const selectedIds = session?.selectedWorkspaceIds?.length
    ? session.selectedWorkspaceIds
    : [auth.workspaceId];

  const [allowedContext, activeCompaniesWithFlags, relationshipEnabled] = await Promise.all([
    resolveCmsAllowedEmpreendimentos(auth),
    Promise.all(
      activeCompaniesRaw.map(async (c): Promise<CompanyScopeDescriptor> => ({
        workspaceId: c.workspaceId,
        slug: c.slug ?? null,
        name: c.name,
        tradeName: c.tradeName,
        isActive: c.isActive !== false,
        relationshipEnabled: await isWorkspaceModuleEnabled(c.workspaceId, "relationship"),
      })),
    ),
    viewMode === "workspace"
      ? isAnyWorkspaceModuleEnabled(selectedIds, "relationship")
      : Promise.resolve(isGlobalModuleEnabled(session?.settings, "relationship")),
  ]);

  const activeCompany: CompanyScopeDescriptor = {
    workspaceId: auth.workspaceId,
    slug: session?.activeSlug ?? null,
    name: session?.workspaceName ?? null,
    tradeName: session?.workspaceName ?? null,
    isActive: true,
    relationshipEnabled: isGlobalModuleEnabled(session?.settings, "relationship"),
  };

  const data = await computeRecurrenceDashboard({
    workspaceId: auth.workspaceId,
    empreendimentoId,
    allowedContext,
    period,
    startDate,
    endDate,
    viewMode,
    activeCompany,
    activeCompanies: activeCompaniesWithFlags,
    relationshipEnabled,
  });

  return NextResponse.json({
    ...data,
    canWrite: auth.canWrite,
  });
}
