import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import {
  buildCmsSlugCandidates,
  findCmsSiteBySlug,
  resolveCmsSiteSlug,
} from "@/lib/cms-v2/server";
import {
  normalizePagePath,
  VALID_LP_EVENT_TYPES,
  type LpAnalyticsEventType,
} from "@/lib/cms/lp-analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

interface AnalyticsPayload {
  siteSlug?: unknown;
  site?: unknown;
  sessionId?: unknown;
  eventType?: unknown;
  pagePath?: unknown;
  sectionKey?: unknown;
  linkLabel?: unknown;
  linkUrl?: unknown;
  dwellSeconds?: unknown;
  searchQuery?: unknown;
  resultsCount?: unknown;
}

function clampString(val: unknown, maxLen: number): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  let body: AnalyticsPayload;
  try {
    // Supports both application/json and text/plain (navigator.sendBeacon)
    const raw = await req.text();
    if (!raw || raw.length > 32_768) {
      return NextResponse.json(
        { ok: false, error: "Payload vazio ou acima do limite." },
        { status: 400, headers: CORS_HEADERS },
      );
    }
    body = JSON.parse(raw) as AnalyticsPayload;
  } catch {
    return NextResponse.json(
      { ok: false, error: "JSON inválido." },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const rawSlug = clampString(body.siteSlug ?? body.site, 100);
  const rawEventType = clampString(body.eventType, 32) as LpAnalyticsEventType | null;

  if (!rawSlug || !rawEventType || !VALID_LP_EVENT_TYPES.has(rawEventType)) {
    return NextResponse.json(
      { ok: false, error: "siteSlug e eventType válidos são obrigatórios." },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const normalizedSlug = resolveCmsSiteSlug(rawSlug);
  const site = await findCmsSiteBySlug(normalizedSlug, { preview: true });

  let workspaceId: string | null = site?.workspace_id ? String(site.workspace_id) : null;
  let empreendimentoId: string | null = site?.empreendimento_id
    ? String(site.empreendimento_id)
    : null;
  const canonicalSlug = site?.slug ? String(site.slug) : normalizedSlug;

  const db = admin();

  if (!empreendimentoId || !workspaceId) {
    const candidates = buildCmsSlugCandidates(normalizedSlug);
    if (candidates.length > 0) {
      const { data: emp } = await db
        .from("empreendimentos")
        .select("id, workspace_id")
        .in("slug", candidates)
        .limit(1)
        .maybeSingle();
      if (emp) {
        if (!empreendimentoId && emp.id) empreendimentoId = String(emp.id);
        if (!workspaceId && emp.workspace_id) workspaceId = String(emp.workspace_id);
      }
    }
  }

  const rawDwell = Number(body.dwellSeconds ?? 0);
  const dwellSeconds =
    Number.isFinite(rawDwell) && rawDwell > 0 ? Math.min(3600, Math.round(rawDwell)) : 0;

  let resultsCount: number | null = null;
  if (body.resultsCount !== undefined && body.resultsCount !== null && body.resultsCount !== "") {
    const parsed = Number(body.resultsCount);
    if (Number.isFinite(parsed) && parsed >= 0) {
      resultsCount = Math.min(100_000, Math.round(parsed));
    }
  }

  const pagePath = normalizePagePath(clampString(body.pagePath, 300) ?? "/");
  const sessionId = clampString(body.sessionId, 120);
  const sectionKey = clampString(body.sectionKey, 120);
  const linkLabel = clampString(body.linkLabel, 200);
  const linkUrl = clampString(body.linkUrl, 1000);
  const searchQuery = clampString(body.searchQuery, 200);

  if (rawEventType === "search" && !searchQuery) {
    return NextResponse.json(
      { ok: false, error: "searchQuery é obrigatório para eventos de busca." },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  try {
    const { error } = await db.from("lp_analytics_events").insert({
      workspace_id: workspaceId,
      empreendimento_id: empreendimentoId,
      site_slug: canonicalSlug,
      session_id: sessionId,
      event_type: rawEventType,
      page_path: pagePath,
      section_key: sectionKey,
      link_label: linkLabel,
      link_url: linkUrl,
      dwell_seconds: dwellSeconds,
      search_query: searchQuery,
      results_count: resultsCount,
    });
    if (error) {
      console.warn("[public/lp/analytics] insert error:", error.message);
    }
  } catch (err) {
    console.warn("[public/lp/analytics] unexpected error:", err);
  }

  return NextResponse.json({ ok: true }, { status: 200, headers: CORS_HEADERS });
}
