import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  let body: { item?: string; site?: string; kind?: string; event?: string };
  try {
    body = (await req.json()) as { item?: string; site?: string; kind?: string; event?: string };
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const item = String(body.item ?? "").trim();
  const site = String(body.site ?? "").trim().toLowerCase().slice(0, 64);
  const rawKind = body.kind ?? body.event;
  const kind = rawKind === "click" ? "click" : rawKind === "view" || rawKind === "impression" ? "view" : null;

  if (!UUID_RE.test(item) || !site || !kind) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  try {
    await admin().rpc("cms_track_ad", { p_item: item, p_site: site, p_kind: kind });
  } catch {
    // métrica não crítica
  }
  return NextResponse.json({ ok: true });
}
