import { admin } from "@/lib/supabase/admin";
import { buildCmsSlugCandidates } from "@/lib/cms-v2/server";

export type LpAnalyticsEventType =
  | "pageview"
  | "heartbeat"
  | "click_link"
  | "click_section"
  | "search";

export type LpAnalyticsGranularity = "hour" | "day" | "week" | "month" | "year";
export type LpAnalyticsPeriod = "24h" | "7d" | "30d" | "90d" | "365d";

export const VALID_LP_EVENT_TYPES = new Set<LpAnalyticsEventType>([
  "pageview",
  "heartbeat",
  "click_link",
  "click_section",
  "search",
]);

export const VALID_LP_GRANULARITIES = new Set<LpAnalyticsGranularity>([
  "hour",
  "day",
  "week",
  "month",
  "year",
]);

export const VALID_LP_PERIODS = new Set<LpAnalyticsPeriod>([
  "24h",
  "7d",
  "30d",
  "90d",
  "365d",
]);

export interface LpAnalyticsEventRow {
  id?: string;
  workspace_id?: string | null;
  empreendimento_id?: string | null;
  site_slug: string;
  session_id?: string | null;
  event_type: LpAnalyticsEventType;
  page_path?: string | null;
  section_key?: string | null;
  link_label?: string | null;
  link_url?: string | null;
  dwell_seconds?: number | null;
  search_query?: string | null;
  results_count?: number | null;
  created_at: string;
}

export interface LpAccessBucket {
  bucket: string;
  label: string;
  visits: number;
  uniqueSessions: number;
}

export interface LpClicksByPageItem {
  pagePath: string;
  clicks: number;
  avgDwellSeconds: number;
}

export interface LpClicksByLinkItem {
  linkLabel: string;
  linkUrl: string;
  clicks: number;
}

export interface LpClicksBySectionItem {
  sectionKey: string;
  clicks: number;
}

export interface LpTimeByPageItem {
  pagePath: string;
  avgDwellSeconds: number;
  totalDwellSeconds: number;
  visits: number;
}

export interface LpSearchKeywordItem {
  query: string;
  searchCount: number;
  avgResultsFound: number;
  totalResultsFound: number;
  lastSearchedAt: string;
}

export interface LpAnalyticsReport {
  siteSlug: string;
  siteName: string | null;
  granularity: LpAnalyticsGranularity;
  period: LpAnalyticsPeriod;
  range: {
    startIso: string;
    endIso: string;
  };
  summary: {
    totalVisits: number;
    uniqueSessions: number;
    totalClicks: number;
    totalSearches: number;
    avgDwellSeconds: number;
    totalActiveSeconds: number;
    activeSessionsNow: number;
    onlineStatus: "online" | "offline";
    uptimePercent: number;
    lastActivityAt: string | null;
  };
  accessSeries: LpAccessBucket[];
  clicksByPage: LpClicksByPageItem[];
  clicksByLink: LpClicksByLinkItem[];
  clicksBySection: LpClicksBySectionItem[];
  timeByPage: LpTimeByPageItem[];
  searches: LpSearchKeywordItem[];
}

const MONTH_SHORT_PT = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

export function resolveDefaultPeriodForGranularity(
  granularity: LpAnalyticsGranularity,
): LpAnalyticsPeriod {
  switch (granularity) {
    case "hour":
      return "24h";
    case "day":
      return "30d";
    case "week":
      return "90d";
    case "month":
    case "year":
      return "365d";
  }
}

export function resolvePeriodRange(
  period: LpAnalyticsPeriod,
  now: Date = new Date(),
): { startIso: string; endIso: string } {
  const endMs = now.getTime();
  const durationMsMap: Record<LpAnalyticsPeriod, number> = {
    "24h": 24 * 3600_000,
    "7d": 7 * 86400_000,
    "30d": 30 * 86400_000,
    "90d": 90 * 86400_000,
    "365d": 365 * 86400_000,
  };
  const startMs = endMs - durationMsMap[period];
  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

function getDatePartsInTimeZone(
  isoDate: string,
  timeZone: string,
): { year: number; month: number; day: number; hour: number } | null {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return null;

  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  });
  const parts = fmt.formatToParts(date);
  const pick = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const rawHour = pick("hour");
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: rawHour === 24 ? 0 : rawHour,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Computes the chronological bucket key and human-readable label for a timestamp
 * at the requested granularity.
 */
export function formatAnalyticsBucket(
  isoDate: string,
  granularity: LpAnalyticsGranularity,
  timeZone = "America/Sao_Paulo",
): { bucket: string; label: string } | null {
  const parts = getDatePartsInTimeZone(isoDate, timeZone);
  if (!parts) return null;

  const { year, month, day, hour } = parts;
  const mm = pad2(month);
  const dd = pad2(day);
  const hh = pad2(hour);

  switch (granularity) {
    case "hour":
      return {
        bucket: `${year}-${mm}-${dd} ${hh}:00`,
        label: `${dd}/${mm} ${hh}h`,
      };
    case "day":
      return {
        bucket: `${year}-${mm}-${dd}`,
        label: `${dd}/${mm}`,
      };
    case "week": {
      // Compute Monday of the ISO week using UTC date arithmetic on local calendar date
      const utcDate = new Date(Date.UTC(year, month - 1, day));
      const dow = utcDate.getUTCDay(); // 0=Sun..6=Sat
      const diffToMonday = dow === 0 ? -6 : 1 - dow;
      utcDate.setUTCDate(utcDate.getUTCDate() + diffToMonday);
      const wy = utcDate.getUTCFullYear();
      const wm = pad2(utcDate.getUTCMonth() + 1);
      const wd = pad2(utcDate.getUTCDate());
      return {
        bucket: `${wy}-${wm}-${wd}`,
        label: `Sem ${wd}/${wm}`,
      };
    }
    case "month":
      return {
        bucket: `${year}-${mm}`,
        label: `${MONTH_SHORT_PT[month - 1] ?? mm}/${String(year).slice(-2)}`,
      };
    case "year":
      return {
        bucket: `${year}`,
        label: `${year}`,
      };
  }
}

export function normalizePagePath(raw?: string | null): string {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "/";
  const withoutQuery = trimmed.split("?")[0]?.split("#")[0]?.trim() || "/";
  return withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
}

/**
 * Pure aggregation engine for Landing Page analytics events.
 * Designed to be 100% deterministic and unit-testable without database access.
 */
export function aggregateLpAnalyticsEvents(params: {
  siteSlug: string;
  siteName?: string | null;
  published?: boolean;
  granularity: LpAnalyticsGranularity;
  period: LpAnalyticsPeriod;
  range: { startIso: string; endIso: string };
  events: LpAnalyticsEventRow[];
  now?: Date;
  timeZone?: string;
}): LpAnalyticsReport {
  const {
    siteSlug,
    siteName = null,
    published = true,
    granularity,
    period,
    range,
    events,
    now = new Date(),
    timeZone = "America/Sao_Paulo",
  } = params;

  const nowMs = now.getTime();
  const activeWindowMs = 5 * 60_000;

  let totalVisits = 0;
  let totalClicks = 0;
  let totalSearches = 0;
  let totalActiveSeconds = 0;
  let lastActivityMs = 0;
  let lastActivityAt: string | null = null;

  const allSessions = new Set<string>();
  const activeSessionsNowSet = new Set<string>();
  const dwellBySession = new Map<string, number>();

  const bucketMap = new Map<
    string,
    { bucket: string; label: string; visits: number; sessions: Set<string> }
  >();

  const pageMap = new Map<
    string,
    {
      visits: number;
      clicks: number;
      totalDwellSeconds: number;
      dwellBySession: Map<string, number>;
    }
  >();

  const linkMap = new Map<string, { linkLabel: string; linkUrl: string; clicks: number }>();
  const sectionMap = new Map<string, number>();
  const searchMap = new Map<
    string,
    {
      query: string;
      searchCount: number;
      totalResultsFound: number;
      lastSearchedAt: string;
      lastSearchedMs: number;
    }
  >();

  const ensurePage = (pagePath: string) => {
    let entry = pageMap.get(pagePath);
    if (!entry) {
      entry = {
        visits: 0,
        clicks: 0,
        totalDwellSeconds: 0,
        dwellBySession: new Map<string, number>(),
      };
      pageMap.set(pagePath, entry);
    }
    return entry;
  };

  events.forEach((ev, idx) => {
    const createdMs = Date.parse(ev.created_at);
    if (!Number.isNaN(createdMs) && createdMs > lastActivityMs) {
      lastActivityMs = createdMs;
      lastActivityAt = ev.created_at;
    }

    const rawSession = (ev.session_id ?? "").trim();
    const sessionKey = rawSession || `__anon_${idx}`;
    if (rawSession) {
      allSessions.add(rawSession);
      if (!Number.isNaN(createdMs) && nowMs - createdMs <= activeWindowMs && nowMs >= createdMs) {
        activeSessionsNowSet.add(rawSession);
      }
    }

    const pagePath = normalizePagePath(ev.page_path);
    const dwell = Math.max(0, Math.round(Number(ev.dwell_seconds ?? 0) || 0));

    if (dwell > 0) {
      totalActiveSeconds += dwell;
      dwellBySession.set(sessionKey, (dwellBySession.get(sessionKey) ?? 0) + dwell);
      const pageEntry = ensurePage(pagePath);
      pageEntry.totalDwellSeconds += dwell;
      pageEntry.dwellBySession.set(
        sessionKey,
        (pageEntry.dwellBySession.get(sessionKey) ?? 0) + dwell,
      );
    }

    if (ev.event_type === "pageview") {
      totalVisits += 1;
      if (!rawSession) {
        allSessions.add(sessionKey);
      }
      const pageEntry = ensurePage(pagePath);
      pageEntry.visits += 1;

      const b = formatAnalyticsBucket(ev.created_at, granularity, timeZone);
      if (b) {
        let bEntry = bucketMap.get(b.bucket);
        if (!bEntry) {
          bEntry = { bucket: b.bucket, label: b.label, visits: 0, sessions: new Set<string>() };
          bucketMap.set(b.bucket, bEntry);
        }
        bEntry.visits += 1;
        bEntry.sessions.add(sessionKey);
      }
    } else if (ev.event_type === "heartbeat") {
      ensurePage(pagePath);
    } else if (ev.event_type === "click_link") {
      totalClicks += 1;
      const pageEntry = ensurePage(pagePath);
      pageEntry.clicks += 1;

      const linkUrl = String(ev.link_url ?? "").trim();
      const linkLabel = String(ev.link_label ?? "").trim() || linkUrl || "Link sem rótulo";
      const linkKey = `${linkUrl.toLowerCase()}||${linkLabel.toLowerCase()}`;
      const existing = linkMap.get(linkKey);
      if (existing) {
        existing.clicks += 1;
      } else {
        linkMap.set(linkKey, { linkLabel, linkUrl, clicks: 1 });
      }
    } else if (ev.event_type === "click_section") {
      totalClicks += 1;
      const pageEntry = ensurePage(pagePath);
      pageEntry.clicks += 1;

      const secKey = String(ev.section_key ?? "").trim() || "geral";
      sectionMap.set(secKey, (sectionMap.get(secKey) ?? 0) + 1);
    } else if (ev.event_type === "search") {
      const cleanQuery = String(ev.search_query ?? "").trim();
      if (cleanQuery) {
        totalSearches += 1;
        const normKey = cleanQuery.toLowerCase();
        const found = Math.max(0, Math.round(Number(ev.results_count ?? 0) || 0));
        const existing = searchMap.get(normKey);
        if (existing) {
          existing.searchCount += 1;
          existing.totalResultsFound += found;
          if (!Number.isNaN(createdMs) && createdMs >= existing.lastSearchedMs) {
            existing.lastSearchedMs = createdMs;
            existing.lastSearchedAt = ev.created_at;
            existing.query = cleanQuery;
          }
        } else {
          searchMap.set(normKey, {
            query: cleanQuery,
            searchCount: 1,
            totalResultsFound: found,
            lastSearchedAt: ev.created_at,
            lastSearchedMs: Number.isNaN(createdMs) ? 0 : createdMs,
          });
        }
      }
    }
  });

  const avgDwellSeconds =
    dwellBySession.size > 0
      ? Math.round(
          Array.from(dwellBySession.values()).reduce((sum, v) => sum + v, 0) / dwellBySession.size,
        )
      : 0;

  const accessSeries: LpAccessBucket[] = Array.from(bucketMap.values())
    .sort((a, b) => (a.bucket < b.bucket ? -1 : a.bucket > b.bucket ? 1 : 0))
    .map((b) => ({
      bucket: b.bucket,
      label: b.label,
      visits: b.visits,
      uniqueSessions: b.sessions.size,
    }));

  const calcPageAvgDwell = (entry: { dwellBySession: Map<string, number> }) => {
    if (entry.dwellBySession.size === 0) return 0;
    const sum = Array.from(entry.dwellBySession.values()).reduce((acc, v) => acc + v, 0);
    return Math.round(sum / entry.dwellBySession.size);
  };

  const clicksByPage: LpClicksByPageItem[] = Array.from(pageMap.entries())
    .filter(([, entry]) => entry.clicks > 0)
    .map(([pagePath, entry]) => ({
      pagePath,
      clicks: entry.clicks,
      avgDwellSeconds: calcPageAvgDwell(entry),
    }))
    .sort((a, b) => b.clicks - a.clicks || a.pagePath.localeCompare(b.pagePath));

  const timeByPage: LpTimeByPageItem[] = Array.from(pageMap.entries())
    .filter(([, entry]) => entry.visits > 0 || entry.totalDwellSeconds > 0)
    .map(([pagePath, entry]) => ({
      pagePath,
      avgDwellSeconds: calcPageAvgDwell(entry),
      totalDwellSeconds: entry.totalDwellSeconds,
      visits: entry.visits,
    }))
    .sort((a, b) => b.avgDwellSeconds - a.avgDwellSeconds || b.visits - a.visits);

  const clicksByLink: LpClicksByLinkItem[] = Array.from(linkMap.values()).sort(
    (a, b) => b.clicks - a.clicks || a.linkLabel.localeCompare(b.linkLabel),
  );

  const clicksBySection: LpClicksBySectionItem[] = Array.from(sectionMap.entries())
    .map(([sectionKey, clicks]) => ({ sectionKey, clicks }))
    .sort((a, b) => b.clicks - a.clicks || a.sectionKey.localeCompare(b.sectionKey));

  const searches: LpSearchKeywordItem[] = Array.from(searchMap.values())
    .map((s) => ({
      query: s.query,
      searchCount: s.searchCount,
      avgResultsFound: Math.round((s.totalResultsFound / s.searchCount) * 10) / 10,
      totalResultsFound: s.totalResultsFound,
      lastSearchedAt: s.lastSearchedAt,
    }))
    .sort(
      (a, b) =>
        b.searchCount - a.searchCount ||
        (b.lastSearchedAt > a.lastSearchedAt ? 1 : b.lastSearchedAt < a.lastSearchedAt ? -1 : 0),
    );

  return {
    siteSlug,
    siteName,
    granularity,
    period,
    range,
    summary: {
      totalVisits,
      uniqueSessions: allSessions.size,
      totalClicks,
      totalSearches,
      avgDwellSeconds,
      totalActiveSeconds,
      activeSessionsNow: activeSessionsNowSet.size,
      onlineStatus: published ? "online" : "offline",
      uptimePercent: published ? 100 : 0,
      lastActivityAt,
    },
    accessSeries,
    clicksByPage,
    clicksByLink,
    clicksBySection,
    timeByPage,
    searches,
  };
}

/**
 * Queries `public.lp_analytics_events` for a specific Landing Page site slug
 * and returns the aggregated analytics report.
 */
export async function computeLpAnalytics(params: {
  siteSlug: string;
  granularity: LpAnalyticsGranularity;
  period: LpAnalyticsPeriod;
}): Promise<LpAnalyticsReport> {
  const db = admin();
  const candidates = buildCmsSlugCandidates(params.siteSlug);
  const normalizedSlug = params.siteSlug.trim().toLowerCase();
  const range = resolvePeriodRange(params.period);

  const { data: siteRow } = candidates.length
    ? await db
        .from("cms_sites")
        .select("slug, name, published")
        .in("slug", candidates)
        .limit(1)
        .maybeSingle()
    : { data: null };

  const canonicalSlug = siteRow?.slug ? String(siteRow.slug) : normalizedSlug;
  const slugsToQuery = Array.from(new Set([canonicalSlug, ...candidates].filter(Boolean)));

  const { data: rows, error } = slugsToQuery.length
    ? await db
        .from("lp_analytics_events")
        .select(
          "id, workspace_id, empreendimento_id, site_slug, session_id, event_type, page_path, section_key, link_label, link_url, dwell_seconds, search_query, results_count, created_at",
        )
        .in("site_slug", slugsToQuery)
        .gte("created_at", range.startIso)
        .lte("created_at", range.endIso)
        .order("created_at", { ascending: true })
        .limit(20000)
    : { data: [], error: null };

  if (error) {
    console.warn("[lp-analytics] query error:", error.message);
  }

  return aggregateLpAnalyticsEvents({
    siteSlug: canonicalSlug,
    siteName: siteRow?.name ? String(siteRow.name) : null,
    published: siteRow ? Boolean(siteRow.published) : true,
    granularity: params.granularity,
    period: params.period,
    range,
    events: ((rows ?? []) as LpAnalyticsEventRow[]),
  });
}
