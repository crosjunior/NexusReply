import { NextRequest, NextResponse } from "next/server";
import { assertCmsSiteAccess, requireCmsApiAuth } from "@/lib/cms-v2/server";
import {
  computeLpAnalytics,
  resolveDefaultPeriodForGranularity,
  VALID_LP_GRANULARITIES,
  VALID_LP_PERIODS,
  type LpAnalyticsGranularity,
  type LpAnalyticsPeriod,
} from "@/lib/cms/lp-analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const url = new URL(req.url);
  const siteSlug = (url.searchParams.get("site") ?? "").trim().toLowerCase();

  if (!siteSlug) {
    return NextResponse.json(
      { error: "Selecione um empreendimento/site para visualizar o Analytics da Landing Page." },
      { status: 400 },
    );
  }

  const accessError = await assertCmsSiteAccess(auth, siteSlug);
  if (accessError) return accessError;

  const rawGranularity = (url.searchParams.get("granularity") ?? "day")
    .trim()
    .toLowerCase() as LpAnalyticsGranularity;
  const granularity: LpAnalyticsGranularity = VALID_LP_GRANULARITIES.has(rawGranularity)
    ? rawGranularity
    : "day";

  const rawPeriod = (url.searchParams.get("period") ?? "").trim().toLowerCase() as LpAnalyticsPeriod;
  const period: LpAnalyticsPeriod = VALID_LP_PERIODS.has(rawPeriod)
    ? rawPeriod
    : resolveDefaultPeriodForGranularity(granularity);

  const report = await computeLpAnalytics({
    siteSlug,
    granularity,
    period,
  });

  return NextResponse.json(report, { status: 200 });
}
