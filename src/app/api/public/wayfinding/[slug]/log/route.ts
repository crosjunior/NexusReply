import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { findCmsSiteBySlug } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_EVENTS = new Set(["access", "search", "route", "idle_start", "idle_end", "heartbeat"]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42703" ||
    err.code === "PGRST204" ||
    /column .* does not exist|could not find the .* column/i.test(err.message ?? "")
  );
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const db = admin();
  let enterpriseId =
    typeof body.enterprise_id === "string" && body.enterprise_id.trim()
      ? body.enterprise_id.trim()
      : "";

  if (!enterpriseId) {
    const site = await findCmsSiteBySlug(slug, { preview: false });
    if (site?.empreendimento_id) {
      enterpriseId = site.empreendimento_id;
    } else {
      const { data: emp } = await db
        .from("empreendimentos")
        .select("id")
        .eq("slug", site?.slug ?? slug.trim().toLowerCase())
        .maybeSingle();
      enterpriseId = emp?.id ?? "";
    }
  }

  if (!enterpriseId) {
    return NextResponse.json({ ok: false }, { status: 404 });
  }

  const deviceType = String(body.device_type ?? "mobile") === "totem" ? "totem" : "mobile";
  const searchTerm = String(body.search_term ?? "").trim().slice(0, 190);
  const resultsCount = Math.max(0, Number(body.results_count ?? 0) || 0);
  const totemIdRaw = typeof body.totem_id === "string" ? body.totem_id.trim() : "";
  const totemId = UUID_RE.test(totemIdRaw) ? totemIdRaw : null;
  const originNodeIdRaw = typeof body.origin_node_id === "string" ? body.origin_node_id.trim() : "";
  const originNodeId = UUID_RE.test(originNodeIdRaw) ? originNodeIdRaw : null;
  const matchedStoreIdRaw = typeof body.matched_store_id === "string" ? body.matched_store_id.trim() : "";
  const matchedStoreId = UUID_RE.test(matchedStoreIdRaw) ? matchedStoreIdRaw : null;
  const sessionId =
    typeof body.session_id === "string" && body.session_id.trim()
      ? body.session_id.trim().slice(0, 80)
      : null;
  const eventTypeRaw = String(body.event_type ?? "").trim();
  const eventType = VALID_EVENTS.has(eventTypeRaw)
    ? eventTypeRaw
    : body.route_generated
      ? "route"
      : "search";
  const idleDurationSeconds = Math.max(0, Math.round(Number(body.idle_duration_seconds ?? 0) || 0));

  // Atualiza last_heartbeat_at do totem quando identificado por totem_id
  if (totemId) {
    void db
      .from("crmv2_totems")
      .update({ last_heartbeat_at: new Date().toISOString() })
      .eq("id", totemId)
      .eq("enterprise_id", enterpriseId);
  }

  // Heartbeat não precisa poluir logs se vier sem busca/inatividade
  if (eventType === "heartbeat") {
    return NextResponse.json({ ok: true });
  }

  const baseRow = {
    enterprise_id: enterpriseId,
    origin_node_id: originNodeId,
    search_term: searchTerm,
    matched_store_id: matchedStoreId,
    results_count: resultsCount,
    route_generated: Boolean(body.route_generated),
    is_accessible_route: Boolean(body.is_accessible_route),
    device_type: deviceType,
  };

  const extendedRow = {
    ...baseRow,
    totem_id: totemId,
    session_id: sessionId,
    event_type: eventType,
    idle_duration_seconds: idleDurationSeconds,
  };

  let { error: insErr } = await db.from("crmv2_map_search_logs").insert(extendedRow);
  if (insErr && isMissingColumnError(insErr)) {
    ({ error: insErr } = await db.from("crmv2_map_search_logs").insert(baseRow));
  }

  if (insErr) {
    // Telemetria nunca deve quebrar a UX do visitante
    return NextResponse.json({ ok: false }, { status: 200 });
  }

  return NextResponse.json({ ok: true });
}
