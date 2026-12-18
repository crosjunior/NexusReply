import { NextRequest, NextResponse } from "next/server";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import {
  computeRecurrenceDashboard,
  resolveCmsAllowedEmpreendimentos,
  type DashboardPeriod,
} from "@/lib/cms/recurrence-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_PERIODS = new Set<DashboardPeriod>(["7d", "30d", "mes_anterior", "personalizado"]);

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const url = new URL(req.url);
  const empreendimentoId = url.searchParams.get("empreendimentoId")?.trim() || "todos";
  const rawPeriod = (url.searchParams.get("period")?.trim() || "30d") as DashboardPeriod;
  const period: DashboardPeriod = VALID_PERIODS.has(rawPeriod) ? rawPeriod : "30d";
  const startDate = url.searchParams.get("startDate")?.trim() || null;
  const endDate = url.searchParams.get("endDate")?.trim() || null;

  const allowedContext = await resolveCmsAllowedEmpreendimentos(auth);

  const data = await computeRecurrenceDashboard({
    workspaceId: auth.workspaceId,
    empreendimentoId,
    allowedContext,
    period,
    startDate,
    endDate,
  });

  return NextResponse.json({
    ...data,
    canWrite: auth.canWrite,
  });
}
