import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveEnterpriseForCmsSite } from "@/lib/wayfinding/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SearchLogRow {
  id: string;
  totem_id?: string | null;
  origin_node_id?: string | null;
  session_id?: string | null;
  event_type?: string | null;
  search_term?: string | null;
  matched_store_id?: string | null;
  results_count?: number | null;
  route_generated?: boolean | null;
  is_accessible_route?: boolean | null;
  idle_duration_seconds?: number | null;
  device_type?: string | null;
  created_at: string;
}

interface FeedbackRow {
  id: string;
  totem_id?: string | null;
  rating: number;
  tags?: string[] | null;
  comment?: string | null;
  search_term?: string | null;
  route_generated?: boolean | null;
  device_type?: string | null;
  created_at: string;
}

interface TotemRow {
  id: string;
  code: string;
  name: string;
  node_id?: string | null;
  location_description?: string | null;
  image_url?: string | null;
  status: string;
  active_date?: string | null;
  ad_schedule?: unknown[] | null;
  last_heartbeat_at?: string | null;
}

interface StoreRow {
  id: string;
  name: string;
  category?: string | null;
}

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const siteSlug = req.nextUrl.searchParams.get("site") ?? "";
  const daysParam = req.nextUrl.searchParams.get("days") ?? "30";
  const filterTotemId = (req.nextUrl.searchParams.get("totem_id") ?? "").trim();

  const resolved = await resolveEnterpriseForCmsSite(siteSlug, auth);
  if (resolved.error) return resolved.error;

  const enterpriseId = resolved.data.enterpriseId;
  const db = admin();

  const sinceIso =
    daysParam === "all"
      ? null
      : new Date(Date.now() - Math.max(1, Number(daysParam) || 30) * 86_400_000).toISOString();

  let logsQuery = db
    .from("crmv2_map_search_logs")
    .select("*")
    .eq("enterprise_id", enterpriseId)
    .order("created_at", { ascending: false })
    .limit(5000);
  if (sinceIso) logsQuery = logsQuery.gte("created_at", sinceIso);

  let feedbackQuery = db
    .from("crmv2_totem_feedback")
    .select("*")
    .eq("enterprise_id", enterpriseId)
    .order("created_at", { ascending: false })
    .limit(2000);
  if (sinceIso) feedbackQuery = feedbackQuery.gte("created_at", sinceIso);

  const [totemsRes, storesRes, logsRes, feedbackRes] = await Promise.all([
    db.from("crmv2_totems").select("*").eq("enterprise_id", enterpriseId).order("name"),
    db.from("crmv2_stores").select("id, name, category").eq("enterprise_id", enterpriseId),
    logsQuery,
    feedbackQuery,
  ]);

  const totems = (totemsRes.data ?? []) as TotemRow[];
  const stores = (storesRes.data ?? []) as StoreRow[];
  const allLogs = (logsRes.error ? [] : (logsRes.data ?? [])) as SearchLogRow[];
  const allFeedback = (feedbackRes.error ? [] : (feedbackRes.data ?? [])) as FeedbackRow[];
  const feedbackTableReady = !feedbackRes.error;

  const storeById = new Map(stores.map((s) => [s.id, s]));
  const totemByNodeId = new Map<string, string>();
  const totemById = new Map<string, TotemRow>();
  for (const t of totems) {
    totemById.set(t.id, t);
    if (t.node_id) totemByNodeId.set(t.node_id, t.id);
  }

  const resolveLogTotemId = (log: SearchLogRow): string | null => {
    if (log.totem_id && totemById.has(log.totem_id)) return log.totem_id;
    if (log.origin_node_id && totemByNodeId.has(log.origin_node_id)) {
      return totemByNodeId.get(log.origin_node_id) ?? null;
    }
    return null;
  };

  const logs = filterTotemId
    ? allLogs.filter((l) => resolveLogTotemId(l) === filterTotemId)
    : allLogs;
  const feedback = filterTotemId
    ? allFeedback.filter((f) => f.totem_id === filterTotemId)
    : allFeedback;

  // Agregadores gerais
  let totalAccesses = 0;
  const uniqueSessionsSet = new Set<string>();
  let totalIdleSeconds = 0;
  let idleEventsCount = 0;
  let totalSearches = 0;
  let searchesWithResults = 0;
  let searchesWithoutResults = 0;
  let totalRoutes = 0;
  let accessibleRoutes = 0;

  const searchMap = new Map<
    string,
    { term: string; total: number; withResults: number; withoutResults: number }
  >();
  const storeHits = new Map<string, { storeId: string; name: string; category: string; count: number; routes: number }>();
  const categoryHits = new Map<string, number>();
  const hourlyActivity = Array.from({ length: 24 }, (_, hour) => ({ hour, accesses: 0, searches: 0, routes: 0 }));
  const dailyMap = new Map<string, { date: string; accesses: number; searches: number; routes: number }>();

  // Métricas por totem
  const perTotem = new Map<
    string,
    {
      accesses: number;
      sessions: Set<string>;
      totalIdleSeconds: number;
      idleEvents: number;
      searchesWithResults: number;
      searchesWithoutResults: number;
      routes: number;
      ratingSum: number;
      ratingsCount: number;
    }
  >();

  for (const t of totems) {
    perTotem.set(t.id, {
      accesses: 0,
      sessions: new Set(),
      totalIdleSeconds: 0,
      idleEvents: 0,
      searchesWithResults: 0,
      searchesWithoutResults: 0,
      routes: 0,
      ratingSum: 0,
      ratingsCount: 0,
    });
  }

  for (const log of logs) {
    const dt = new Date(log.created_at);
    const hour = Number.isNaN(dt.getTime()) ? 12 : dt.getHours();
    const dayKey = Number.isNaN(dt.getTime()) ? "unknown" : dt.toISOString().slice(0, 10);
    if (!dailyMap.has(dayKey)) {
      dailyMap.set(dayKey, { date: dayKey, accesses: 0, searches: 0, routes: 0 });
    }
    const dayBucket = dailyMap.get(dayKey)!;
    const tid = resolveLogTotemId(log);
    const tStats = tid ? perTotem.get(tid) : null;

    if (log.session_id) {
      uniqueSessionsSet.add(log.session_id);
      tStats?.sessions.add(log.session_id);
    }

    const ev = log.event_type || (log.route_generated ? "route" : "search");
    const idleSec = Math.max(0, Number(log.idle_duration_seconds ?? 0) || 0);

    if (ev === "access") {
      totalAccesses += 1;
      hourlyActivity[hour].accesses += 1;
      dayBucket.accesses += 1;
      if (tStats) tStats.accesses += 1;
    }

    if (ev === "idle_end" || idleSec > 0) {
      totalIdleSeconds += idleSec;
      if (idleSec > 0) idleEventsCount += 1;
      if (tStats) {
        tStats.totalIdleSeconds += idleSec;
        if (idleSec > 0) tStats.idleEvents += 1;
      }
    }

    if (ev === "route" || log.route_generated) {
      totalRoutes += 1;
      if (log.is_accessible_route) accessibleRoutes += 1;
      hourlyActivity[hour].routes += 1;
      dayBucket.routes += 1;
      if (tStats) tStats.routes += 1;
    }

    const rawTerm = (log.search_term ?? "").trim();
    if (rawTerm && ev !== "access" && ev !== "idle_start" && ev !== "idle_end") {
      totalSearches += 1;
      hourlyActivity[hour].searches += 1;
      dayBucket.searches += 1;

      const hasInfo = (Number(log.results_count ?? 0) || 0) > 0 || Boolean(log.matched_store_id);
      if (hasInfo) {
        searchesWithResults += 1;
        if (tStats) tStats.searchesWithResults += 1;
      } else {
        searchesWithoutResults += 1;
        if (tStats) tStats.searchesWithoutResults += 1;
      }

      const normKey = rawTerm.toLowerCase();
      const prev = searchMap.get(normKey) ?? {
        term: rawTerm,
        total: 0,
        withResults: 0,
        withoutResults: 0,
      };
      prev.total += 1;
      if (hasInfo) prev.withResults += 1;
      else prev.withoutResults += 1;
      searchMap.set(normKey, prev);
    }

    if (log.matched_store_id) {
      const st = storeById.get(log.matched_store_id);
      if (st) {
        const prev = storeHits.get(st.id) ?? {
          storeId: st.id,
          name: st.name,
          category: st.category || "Geral",
          count: 0,
          routes: 0,
        };
        prev.count += 1;
        if (log.route_generated) prev.routes += 1;
        storeHits.set(st.id, prev);

        const cat = st.category || "Geral";
        categoryHits.set(cat, (categoryHits.get(cat) ?? 0) + 1);
      }
    }
  }

  // Fallback para acessos quando só existem logs legados sem event_type='access'
  if (totalAccesses === 0 && logs.length > 0) {
    totalAccesses = uniqueSessionsSet.size > 0 ? uniqueSessionsSet.size : logs.length;
  }

  // Avaliações de atendimento
  const ratingDist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const tagCounts = new Map<string, number>();
  let ratingSum = 0;
  let positiveRatings = 0;

  for (const fb of feedback) {
    const r = Math.min(5, Math.max(1, Math.round(Number(fb.rating) || 0)));
    ratingDist[r] = (ratingDist[r] ?? 0) + 1;
    ratingSum += r;
    if (r >= 4) positiveRatings += 1;
    for (const tag of fb.tags ?? []) {
      const k = String(tag).trim();
      if (k) tagCounts.set(k, (tagCounts.get(k) ?? 0) + 1);
    }
    if (fb.totem_id && perTotem.has(fb.totem_id)) {
      const st = perTotem.get(fb.totem_id)!;
      st.ratingSum += r;
      st.ratingsCount += 1;
    }
  }

  const totalRatings = feedback.length;
  const avgRating = totalRatings > 0 ? Number((ratingSum / totalRatings).toFixed(2)) : 0;
  const satisfactionRate = totalRatings > 0 ? Math.round((positiveRatings / totalRatings) * 100) : 0;
  const searchHitRate =
    totalSearches > 0 ? Math.round((searchesWithResults / totalSearches) * 100) : 100;
  const avgIdleSeconds = idleEventsCount > 0 ? Math.round(totalIdleSeconds / idleEventsCount) : 0;

  const allSearchItems = Array.from(searchMap.values());
  const topSearches = [...allSearchItems].sort((a, b) => b.total - a.total).slice(0, 15);
  const foundSearches = allSearchItems
    .filter((s) => s.withResults > 0)
    .sort((a, b) => b.withResults - a.withResults)
    .slice(0, 15);
  const notFoundSearches = allSearchItems
    .filter((s) => s.withoutResults > 0)
    .sort((a, b) => b.withoutResults - a.withoutResults)
    .slice(0, 15);

  const topStores = Array.from(storeHits.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  const topCategories = Array.from(categoryHits.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const totemMetrics = totems.map((t) => {
    const st = perTotem.get(t.id)!;
    const accesses = st.accesses > 0 ? st.accesses : st.sessions.size || st.searchesWithResults + st.searchesWithoutResults + st.routes;
    return {
      id: t.id,
      code: t.code,
      name: t.name,
      imageUrl: t.image_url ?? null,
      status: t.status,
      activeDate: t.active_date ?? null,
      locationDescription: t.location_description ?? null,
      adScheduleCount: Array.isArray(t.ad_schedule) ? t.ad_schedule.length : 0,
      accesses,
      totalIdleSeconds: st.totalIdleSeconds,
      avgIdleSeconds: st.idleEvents > 0 ? Math.round(st.totalIdleSeconds / st.idleEvents) : 0,
      searchesWithResults: st.searchesWithResults,
      searchesWithoutResults: st.searchesWithoutResults,
      routes: st.routes,
      avgRating: st.ratingsCount > 0 ? Number((st.ratingSum / st.ratingsCount).toFixed(2)) : 0,
      ratingsCount: st.ratingsCount,
      lastHeartbeatAt: t.last_heartbeat_at ?? null,
    };
  });

  // Inteligência para análise de demanda (insights acionáveis automáticos)
  const insights: Array<{
    type: "opportunity" | "warning" | "peak" | "quality";
    title: string;
    detail: string;
  }> = [];

  if (notFoundSearches.length > 0) {
    const topMiss = notFoundSearches.slice(0, 3).map((s) => `"${s.term}" (${s.withoutResults}x)`).join(", ");
    insights.push({
      type: "opportunity",
      title: "Demanda reprimida detectada nas buscas",
      detail: `Visitantes buscaram termos sem resultado no mix atual: ${topMiss}. Avalie adicionar tags sinônimas nas lojas existentes ou usar esses dados na comercialização de novas operações.`,
    });
  }

  const peakHour = [...hourlyActivity].sort(
    (a, b) => b.accesses + b.searches + b.routes - (a.accesses + a.searches + a.routes),
  )[0];
  if (peakHour && peakHour.accesses + peakHour.searches + peakHour.routes > 0) {
    insights.push({
      type: "peak",
      title: `Horário de pico: ${String(peakHour.hour).padStart(2, "0")}h às ${String((peakHour.hour + 1) % 24).padStart(2, "0")}h`,
      detail: `Maior concentração de interações nos totens (${peakHour.accesses + peakHour.searches + peakHour.routes} eventos). Priorize a programação de anúncios premium neste horário.`,
    });
  }

  const offlineTotems = totems.filter((t) => t.status !== "online");
  if (offlineTotems.length > 0) {
    insights.push({
      type: "warning",
      title: `${offlineTotems.length} totem(ns) fora de operação`,
      detail: `Verifique: ${offlineTotems.map((t) => `${t.name} (${t.status})`).join(", ")}.`,
    });
  }

  if (totalRatings > 0) {
    insights.push({
      type: "quality",
      title:
        avgRating >= 4
          ? `Atendimento bem avaliado (${avgRating}★ / 5)`
          : `Atenção à satisfação nos totens (${avgRating}★ / 5)`,
      detail: `${satisfactionRate}% dos visitantes avaliaram com 4 ou 5 estrelas (${totalRatings} avaliações registradas).`,
    });
  }

  if (insights.length === 0) {
    insights.push({
      type: "opportunity",
      title: "Coleta de inteligência ativa",
      detail:
        "Assim que visitantes interagirem com os totens pelo link com ID (?totem_id=...), o painel gerará insights automáticos de demanda reprimida, horários de pico e satisfação.",
    });
  }

  return NextResponse.json({
    feedbackTableReady,
    kpis: {
      totalAccesses,
      uniqueSessions: uniqueSessionsSet.size,
      totalIdleSeconds,
      avgIdleSeconds,
      totalSearches,
      searchesWithResults,
      searchesWithoutResults,
      searchHitRate,
      totalRoutes,
      accessibleRoutes,
      avgRating,
      totalRatings,
      satisfactionRate,
    },
    totemMetrics,
    topSearches,
    foundSearches,
    notFoundSearches,
    ratingDistribution: [5, 4, 3, 2, 1].map((stars) => ({
      stars,
      count: ratingDist[stars] ?? 0,
      percentage: totalRatings > 0 ? Math.round(((ratingDist[stars] ?? 0) / totalRatings) * 100) : 0,
    })),
    topFeedbackTags: Array.from(tagCounts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
    recentFeedback: feedback.slice(0, 12).map((f) => ({
      id: f.id,
      totemId: f.totem_id ?? null,
      totemName: f.totem_id ? totemById.get(f.totem_id)?.name ?? "Totem" : "Mapa Web",
      rating: f.rating,
      tags: f.tags ?? [],
      comment: f.comment ?? null,
      searchTerm: f.search_term ?? null,
      createdAt: f.created_at,
    })),
    demandIntelligence: {
      hourlyActivity,
      dailyTrend: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      topStores,
      topCategories,
      insights,
    },
  });
}
