import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveEnterpriseForCmsSite } from "@/lib/wayfinding/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const siteSlug = req.nextUrl.searchParams.get("site") ?? "";
  const daysParam = req.nextUrl.searchParams.get("days") ?? "30";
  const resolved = await resolveEnterpriseForCmsSite(siteSlug, auth);
  if (resolved.error) return resolved.error;

  const db = admin();
  const enterpriseId = resolved.data.enterpriseId;

  let logsQuery = db
    .from("crmv2_map_search_logs")
    .select("*")
    .eq("enterprise_id", enterpriseId)
    .order("created_at", { ascending: false })
    .limit(5000);

  if (daysParam !== "all") {
    const days = Math.max(1, Math.min(365, Number(daysParam) || 30));
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    logsQuery = logsQuery.gte("created_at", since);
  }

  const [logsRes, storesRes, nodesRes] = await Promise.all([
    logsQuery,
    db.from("crmv2_stores").select("id, name, category").eq("enterprise_id", enterpriseId),
    db.from("crmv2_map_nodes").select("id, label, node_type, qr_slug").eq("enterprise_id", enterpriseId),
  ]);

  if (logsRes.error) {
    return NextResponse.json({
      totalSearches: 0,
      totalRoutes: 0,
      demandaReprimida: [],
      topStores: [],
      topCategories: [],
      originsHeatmap: [],
      deviceBreakdown: { totem: 0, mobile: 0 },
      accessibility: { accessibleRoutes: 0, totalRoutes: 0, percentage: 0 },
    });
  }

  const logs = (logsRes.data ?? []) as Array<Record<string, unknown>>;
  const storeMap = new Map(
    ((storesRes.data ?? []) as Array<{ id: string; name: string; category: string }>).map((s) => [s.id, s]),
  );
  const nodeMap = new Map(
    ((nodesRes.data ?? []) as Array<{ id: string; label: string; node_type: string; qr_slug: string | null }>).map(
      (n) => [n.id, n],
    ),
  );

  // 1. Demanda Reprimida (Top 10 termos com results_count = 0)
  const zeroTermCounts = new Map<string, number>();
  // 2. Termômetro de Interesse (lojas e categorias)
  const storeCounts = new Map<string, { storeId: string; name: string; category: string; count: number; routes: number }>();
  const categoryCounts = new Map<string, number>();
  // 3. Mapa de Calor de Origens
  const originCounts = new Map<string, { nodeId: string; label: string; nodeType: string; totem: number; mobile: number; total: number }>();

  let totalSearches = 0;
  let totalRoutes = 0;
  let accessibleRoutes = 0;
  let totemEvents = 0;
  let mobileEvents = 0;

  for (const log of logs) {
    const term = String(log.search_term ?? "").trim().toLowerCase();
    const resultsCount = Number(log.results_count ?? 0);
    const routeGenerated = Boolean(log.route_generated);
    const isAccessible = Boolean(log.is_accessible_route);
    const device = String(log.device_type ?? "mobile") === "totem" ? "totem" : "mobile";
    const storeId = log.matched_store_id ? String(log.matched_store_id) : null;
    const originId = log.origin_node_id ? String(log.origin_node_id) : null;

    if (term) {
      totalSearches += 1;
      if (resultsCount === 0) {
        zeroTermCounts.set(term, (zeroTermCounts.get(term) ?? 0) + 1);
      }
    }

    if (routeGenerated) {
      totalRoutes += 1;
      if (isAccessible) accessibleRoutes += 1;
    }

    if (device === "totem") totemEvents += 1;
    else mobileEvents += 1;

    if (storeId) {
      const st = storeMap.get(storeId);
      const existing = storeCounts.get(storeId) ?? {
        storeId,
        name: st?.name ?? "Loja removida",
        category: st?.category ?? "Geral",
        count: 0,
        routes: 0,
      };
      existing.count += 1;
      if (routeGenerated) existing.routes += 1;
      storeCounts.set(storeId, existing);

      const cat = st?.category ?? "Geral";
      categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1);
    }

    if (originId) {
      const nd = nodeMap.get(originId);
      const existing = originCounts.get(originId) ?? {
        nodeId: originId,
        label: nd?.label ?? "Ponto de origem",
        nodeType: nd?.node_type ?? "qr_point",
        totem: 0,
        mobile: 0,
        total: 0,
      };
      if (device === "totem") existing.totem += 1;
      else existing.mobile += 1;
      existing.total += 1;
      originCounts.set(originId, existing);
    }
  }

  const demandaReprimida = Array.from(zeroTermCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([term, count]) => ({ term, count }));

  const topStores = Array.from(storeCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const topCategories = Array.from(categoryCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([category, count]) => ({ category, count }));

  const originsHeatmap = Array.from(originCounts.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, 12);

  const percentage = totalRoutes > 0 ? Math.round((accessibleRoutes / totalRoutes) * 1000) / 10 : 0;

  return NextResponse.json({
    totalEvents: logs.length,
    totalSearches,
    totalRoutes,
    demandaReprimida,
    topStores,
    topCategories,
    originsHeatmap,
    deviceBreakdown: { totem: totemEvents, mobile: mobileEvents },
    accessibility: {
      accessibleRoutes,
      totalRoutes,
      percentage,
    },
  });
}
