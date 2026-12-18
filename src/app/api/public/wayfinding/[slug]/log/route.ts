import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { findCmsSiteBySlug } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  let enterpriseId = typeof body.enterprise_id === "string" && body.enterprise_id.trim()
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

  const { error: insErr } = await db.from("crmv2_map_search_logs").insert({
    enterprise_id: enterpriseId,
    origin_node_id: typeof body.origin_node_id === "string" && body.origin_node_id ? body.origin_node_id : null,
    search_term: searchTerm,
    matched_store_id: typeof body.matched_store_id === "string" && body.matched_store_id ? body.matched_store_id : null,
    results_count: resultsCount,
    route_generated: Boolean(body.route_generated),
    is_accessible_route: Boolean(body.is_accessible_route),
    device_type: deviceType,
  });

  if (insErr) {
    // Telemetria nunca deve quebrar a UX do visitante
    return NextResponse.json({ ok: false }, { status: 200 });
  }

  return NextResponse.json({ ok: true });
}
