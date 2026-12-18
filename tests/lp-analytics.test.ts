import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  admin: vi.fn(),
}));

import {
  aggregateLpAnalyticsEvents,
  formatAnalyticsBucket,
  type LpAnalyticsEventRow,
} from "../src/lib/cms/lp-analytics";

const BASE_RANGE = {
  startIso: "2025-01-01T00:00:00.000Z",
  endIso: "2026-12-31T23:59:59.000Z",
};

describe("LP Analytics Engine — Bucketing by Granularity", () => {
  const samplePageviews: LpAnalyticsEventRow[] = [
    // 2026-04-06 10:15 SP (13:15 UTC) — Monday
    {
      site_slug: "demo-site",
      session_id: "sess-1",
      event_type: "pageview",
      page_path: "/",
      created_at: "2026-04-06T13:15:00.000Z",
    },
    // Same hour, same session
    {
      site_slug: "demo-site",
      session_id: "sess-1",
      event_type: "pageview",
      page_path: "/lojas",
      created_at: "2026-04-06T13:45:00.000Z",
    },
    // Same hour, different session
    {
      site_slug: "demo-site",
      session_id: "sess-2",
      event_type: "pageview",
      page_path: "/",
      created_at: "2026-04-06T13:50:00.000Z",
    },
    // Next hour (11:10 SP = 14:10 UTC)
    {
      site_slug: "demo-site",
      session_id: "sess-3",
      event_type: "pageview",
      page_path: "/",
      created_at: "2026-04-06T14:10:00.000Z",
    },
    // Same week (Wednesday 2026-04-08 12:00 SP = 15:00 UTC)
    {
      site_slug: "demo-site",
      session_id: "sess-4",
      event_type: "pageview",
      page_path: "/eventos",
      created_at: "2026-04-08T15:00:00.000Z",
    },
    // Next week (Tuesday 2026-04-14 09:00 SP = 12:00 UTC)
    {
      site_slug: "demo-site",
      session_id: "sess-5",
      event_type: "pageview",
      page_path: "/",
      created_at: "2026-04-14T12:00:00.000Z",
    },
    // Next month (2026-05-03 10:00 SP = 13:00 UTC)
    {
      site_slug: "demo-site",
      session_id: "sess-6",
      event_type: "pageview",
      page_path: "/",
      created_at: "2026-05-03T13:00:00.000Z",
    },
    // Previous year (2025-11-20 15:00 SP = 18:00 UTC)
    {
      site_slug: "demo-site",
      session_id: "sess-0",
      event_type: "pageview",
      page_path: "/",
      created_at: "2025-11-20T18:00:00.000Z",
    },
  ];

  it("buckets visits and uniqueSessions by hour", () => {
    const report = aggregateLpAnalyticsEvents({
      siteSlug: "demo-site",
      granularity: "hour",
      period: "24h",
      range: BASE_RANGE,
      events: samplePageviews.slice(0, 4),
      timeZone: "America/Sao_Paulo",
    });

    expect(report.accessSeries).toEqual([
      { bucket: "2026-04-06 10:00", label: "06/04 10h", visits: 3, uniqueSessions: 2 },
      { bucket: "2026-04-06 11:00", label: "06/04 11h", visits: 1, uniqueSessions: 1 },
    ]);
  });

  it("buckets visits and uniqueSessions by day", () => {
    const report = aggregateLpAnalyticsEvents({
      siteSlug: "demo-site",
      granularity: "day",
      period: "30d",
      range: BASE_RANGE,
      events: samplePageviews.slice(0, 5),
      timeZone: "America/Sao_Paulo",
    });

    expect(report.accessSeries).toEqual([
      { bucket: "2026-04-06", label: "06/04", visits: 4, uniqueSessions: 3 },
      { bucket: "2026-04-08", label: "08/04", visits: 1, uniqueSessions: 1 },
    ]);
  });

  it("buckets visits by ISO week (Monday start)", () => {
    const report = aggregateLpAnalyticsEvents({
      siteSlug: "demo-site",
      granularity: "week",
      period: "90d",
      range: BASE_RANGE,
      events: samplePageviews.slice(0, 6),
      timeZone: "America/Sao_Paulo",
    });

    // 2026-04-06 (Mon) and 2026-04-08 (Wed) share week 2026-04-06; 2026-04-14 (Tue) is week 2026-04-13
    expect(report.accessSeries).toEqual([
      { bucket: "2026-04-06", label: "Sem 06/04", visits: 5, uniqueSessions: 4 },
      { bucket: "2026-04-13", label: "Sem 13/04", visits: 1, uniqueSessions: 1 },
    ]);
  });

  it("buckets visits by month", () => {
    const report = aggregateLpAnalyticsEvents({
      siteSlug: "demo-site",
      granularity: "month",
      period: "365d",
      range: BASE_RANGE,
      events: samplePageviews,
      timeZone: "America/Sao_Paulo",
    });

    expect(report.accessSeries).toEqual([
      { bucket: "2025-11", label: "Nov/25", visits: 1, uniqueSessions: 1 },
      { bucket: "2026-04", label: "Abr/26", visits: 6, uniqueSessions: 5 },
      { bucket: "2026-05", label: "Mai/26", visits: 1, uniqueSessions: 1 },
    ]);
  });

  it("buckets visits by year", () => {
    const report = aggregateLpAnalyticsEvents({
      siteSlug: "demo-site",
      granularity: "year",
      period: "365d",
      range: BASE_RANGE,
      events: samplePageviews,
      timeZone: "America/Sao_Paulo",
    });

    expect(report.accessSeries).toEqual([
      { bucket: "2025", label: "2025", visits: 1, uniqueSessions: 1 },
      { bucket: "2026", label: "2026", visits: 7, uniqueSessions: 6 },
    ]);
  });

  it("handles invalid timestamps safely in formatAnalyticsBucket", () => {
    expect(formatAnalyticsBucket("not-a-date", "day")).toBeNull();
  });
});

describe("LP Analytics Engine — Dwell Time, Clicks & Search Aggregation", () => {
  it("computes average dwell time globally and per page accurately", () => {
    const now = new Date("2026-04-10T15:05:00.000Z");
    const events: LpAnalyticsEventRow[] = [
      // Session A spends 40s on "/" (two 20s heartbeats) and 30s on "/lojas"
      {
        site_slug: "demo-site",
        session_id: "sA",
        event_type: "pageview",
        page_path: "/",
        created_at: "2026-04-10T15:00:00.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "sA",
        event_type: "heartbeat",
        page_path: "/",
        dwell_seconds: 20,
        created_at: "2026-04-10T15:00:20.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "sA",
        event_type: "heartbeat",
        page_path: "/",
        dwell_seconds: 20,
        created_at: "2026-04-10T15:00:40.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "sA",
        event_type: "pageview",
        page_path: "/lojas?cat=moda",
        created_at: "2026-04-10T15:01:00.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "sA",
        event_type: "heartbeat",
        page_path: "/lojas?cat=moda",
        dwell_seconds: 30,
        created_at: "2026-04-10T15:01:30.000Z",
      },
      // Session B spends 20s on "/"
      {
        site_slug: "demo-site",
        session_id: "sB",
        event_type: "pageview",
        page_path: "/",
        created_at: "2026-04-10T15:04:00.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "sB",
        event_type: "heartbeat",
        page_path: "/",
        dwell_seconds: 20,
        created_at: "2026-04-10T15:04:20.000Z",
      },
    ];

    const report = aggregateLpAnalyticsEvents({
      siteSlug: "demo-site",
      granularity: "day",
      period: "7d",
      range: BASE_RANGE,
      events,
      now,
    });

    // Total active = 40 + 30 + 20 = 90s; 2 sessions (sA = 70s, sB = 20s) -> avg = 45s
    expect(report.summary.totalActiveSeconds).toBe(90);
    expect(report.summary.avgDwellSeconds).toBe(45);
    expect(report.summary.totalVisits).toBe(3);
    expect(report.summary.uniqueSessions).toBe(2);
    expect(report.summary.activeSessionsNow).toBe(2);
    expect(report.summary.onlineStatus).toBe("online");
    expect(report.summary.uptimePercent).toBe(100);

    // Per page: "/" has sA=40s, sB=20s -> avg 30s; "/lojas" has sA=30s -> avg 30s
    const home = report.timeByPage.find((p) => p.pagePath === "/");
    const lojas = report.timeByPage.find((p) => p.pagePath === "/lojas");
    expect(home).toEqual({
      pagePath: "/",
      avgDwellSeconds: 30,
      totalDwellSeconds: 60,
      visits: 2,
    });
    expect(lojas).toEqual({
      pagePath: "/lojas",
      avgDwellSeconds: 30,
      totalDwellSeconds: 30,
      visits: 1,
    });
  });

  it("aggregates clicks by page, link, and section", () => {
    const events: LpAnalyticsEventRow[] = [
      {
        site_slug: "demo-site",
        session_id: "s1",
        event_type: "heartbeat",
        page_path: "/",
        dwell_seconds: 50,
        created_at: "2026-04-10T12:00:00.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "s1",
        event_type: "click_link",
        page_path: "/",
        link_label: "Ver Cinema",
        link_url: "https://example.com/cinema",
        created_at: "2026-04-10T12:00:10.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "s2",
        event_type: "click_link",
        page_path: "/",
        link_label: "Ver Cinema",
        link_url: "https://example.com/cinema",
        created_at: "2026-04-10T12:01:10.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "s2",
        event_type: "click_link",
        page_path: "/lojas",
        link_label: "WhatsApp",
        link_url: "https://wa.me/5513999999999",
        created_at: "2026-04-10T12:02:00.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "s1",
        event_type: "click_section",
        page_path: "/",
        section_key: "hero_banner",
        created_at: "2026-04-10T12:00:05.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "s2",
        event_type: "click_section",
        page_path: "/",
        section_key: "hero_banner",
        created_at: "2026-04-10T12:01:05.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "s2",
        event_type: "click_section",
        page_path: "/lojas",
        section_key: "diretorio_lojas",
        created_at: "2026-04-10T12:02:05.000Z",
      },
    ];

    const report = aggregateLpAnalyticsEvents({
      siteSlug: "demo-site",
      granularity: "day",
      period: "7d",
      range: BASE_RANGE,
      events,
    });

    expect(report.summary.totalClicks).toBe(6);

    expect(report.clicksByPage).toEqual([
      { pagePath: "/", clicks: 4, avgDwellSeconds: 50 },
      { pagePath: "/lojas", clicks: 2, avgDwellSeconds: 0 },
    ]);

    expect(report.clicksByLink).toEqual([
      { linkLabel: "Ver Cinema", linkUrl: "https://example.com/cinema", clicks: 2 },
      { linkLabel: "WhatsApp", linkUrl: "https://wa.me/5513999999999", clicks: 1 },
    ]);

    expect(report.clicksBySection).toEqual([
      { sectionKey: "hero_banner", clicks: 2 },
      { sectionKey: "diretorio_lojas", clicks: 1 },
    ]);
  });

  it("aggregates search keywords case-insensitively with total and average results found", () => {
    const events: LpAnalyticsEventRow[] = [
      {
        site_slug: "demo-site",
        session_id: "s1",
        event_type: "search",
        page_path: "/",
        search_query: "Cinema",
        results_count: 4,
        created_at: "2026-04-10T10:00:00.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "s2",
        event_type: "search",
        page_path: "/",
        search_query: "  cinema  ",
        results_count: 6,
        created_at: "2026-04-10T11:00:00.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "s3",
        event_type: "search",
        page_path: "/lojas",
        search_query: "Farmácia",
        results_count: 0,
        created_at: "2026-04-10T12:00:00.000Z",
      },
      {
        site_slug: "demo-site",
        session_id: "s4",
        event_type: "search",
        page_path: "/lojas",
        search_query: "   ", // ignored empty query
        results_count: 10,
        created_at: "2026-04-10T12:05:00.000Z",
      },
    ];

    const report = aggregateLpAnalyticsEvents({
      siteSlug: "demo-site",
      granularity: "day",
      period: "7d",
      range: BASE_RANGE,
      events,
    });

    expect(report.summary.totalSearches).toBe(3);
    expect(report.searches).toEqual([
      {
        query: "cinema",
        searchCount: 2,
        avgResultsFound: 5,
        totalResultsFound: 10,
        lastSearchedAt: "2026-04-10T11:00:00.000Z",
      },
      {
        query: "Farmácia",
        searchCount: 1,
        avgResultsFound: 0,
        totalResultsFound: 0,
        lastSearchedAt: "2026-04-10T12:00:00.000Z",
      },
    ]);
  });
});
