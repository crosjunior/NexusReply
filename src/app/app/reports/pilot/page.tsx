import { getCrmContext } from "@/lib/crm/context";
import { loadMembers } from "@/lib/crm/members";
import {
  clampPilotRange,
  loadPilotConfig,
  loadPilotKpis,
  normalizeChannelFilter,
} from "@/lib/crm/pilot-kpis";
import { PilotDashboardClient } from "@/components/reports/PilotDashboardClient";
import { loadMetaAdsDashboardData, type MetaAdsDashboardData } from "@/lib/marketing/meta-ads";

export const dynamic = "force-dynamic";

function resolvePeriodStart(periodKey: string, pilotStartDate: string, nowMs: number): string {
  if (periodKey === "pilot") {
    const parsed = Date.parse(`${pilotStartDate}T00:00:00.000Z`);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  const days =
    periodKey === "7d" ? 7 : periodKey === "45d" ? 45 : periodKey === "90d" ? 90 : 30;
  return new Date(nowMs - days * 86_400_000).toISOString();
}

export default async function PilotReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; channel?: string; owner?: string }>;
}) {
  const [ctx, params] = await Promise.all([getCrmContext(), searchParams]);
  const scopeIds = ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
  const [config, members] = await Promise.all([
    loadPilotConfig(ctx.workspaceId),
    loadMembers(scopeIds),
  ]);

  const periodKey =
    params.period === "pilot" ||
    params.period === "7d" ||
    params.period === "30d" ||
    params.period === "45d" ||
    params.period === "90d"
      ? params.period
      : "30d";
  const channel = normalizeChannelFilter(params.channel);
  const ownerId =
    params.owner && members.some((m) => m.user_id === params.owner) ? params.owner : "";

  const nowMs = Date.now();
  const rawStart = resolvePeriodStart(periodKey, config.pilot_start_date, nowMs);
  const { startIso, endIso } = clampPilotRange(rawStart, new Date(nowMs).toISOString());

  const { kpis, source } = await loadPilotKpis({
    workspaceId: ctx.workspaceId,
    workspaceIds: scopeIds,
    startIso,
    endIso,
    channel,
    ownerId: ownerId || null,
  });

  let metaAds: MetaAdsDashboardData | undefined;
  try {
    metaAds = await loadMetaAdsDashboardData({
      workspaceId: ctx.workspaceId,
      startIso,
      endIso,
      actuals: {
        leads: kpis.leads.new_leads,
        qualified: kpis.leads.qualified_leads,
        meetings: kpis.meetings.scheduled,
        won: kpis.funnel.won_count,
      },
    });
  } catch (err) {
    console.warn("[reports/pilot] falha isolada ao carregar Meta Ads:", err);
  }

  return (
    <PilotDashboardClient
      kpis={kpis}
      config={config}
      periodKey={periodKey}
      channel={channel}
      ownerId={ownerId}
      members={members.map((m) => ({ user_id: m.user_id, name: m.name }))}
      canConfigure={ctx.can("reports", "U")}
      dataSource={source}
      metaAds={metaAds}
    />
  );
}
