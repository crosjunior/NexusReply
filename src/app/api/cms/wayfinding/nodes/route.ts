import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveEnterpriseForCmsSite } from "@/lib/wayfinding/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_TYPES = new Set([
  "corridor",
  "store",
  "totem",
  "qr_point",
  "elevator",
  "escalator",
  "stairs",
  "entrance",
]);

function normalizeQrSlug(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const clean = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 110);
  return clean || null;
}

export async function POST(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const resolved = await resolveEnterpriseForCmsSite(String(body.site ?? ""), auth);
  if (resolved.error) return resolved.error;

  const floorId = String(body.floor_id ?? "").trim();
  const nodeType = String(body.node_type ?? "corridor").trim();
  const label = String(body.label ?? "").trim() || "Ponto";

  if (!floorId || !VALID_TYPES.has(nodeType)) {
    return NextResponse.json({ error: "Piso e tipo de nó válidos são obrigatórios." }, { status: 400 });
  }

  let qrSlug = normalizeQrSlug(body.qr_slug);
  if (!qrSlug && (nodeType === "totem" || nodeType === "qr_point")) {
    const base = normalizeQrSlug(`${resolved.data.brand.slug}-${label}`) ?? "ponto";
    qrSlug = `${base}-${Date.now().toString(36).slice(-4)}`;
  }

  const { data, error: dbErr } = await admin()
    .from("crmv2_map_nodes")
    .insert({
      enterprise_id: resolved.data.enterpriseId,
      floor_id: floorId,
      node_type: nodeType,
      label,
      pos_x: Number(body.pos_x ?? 0),
      pos_y: Number(body.pos_y ?? 0),
      qr_slug: qrSlug,
    })
    .select("*")
    .single();

  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const resolved = await resolveEnterpriseForCmsSite(String(body.site ?? ""), auth);
  if (resolved.error) return resolved.error;

  const id = String(body.id ?? "").trim();
  if (!id) return NextResponse.json({ error: "ID do nó obrigatório." }, { status: 400 });

  const patch: Record<string, unknown> = {};
  if (body.label !== undefined) patch.label = String(body.label).trim();
  if (body.node_type !== undefined && VALID_TYPES.has(String(body.node_type))) {
    patch.node_type = String(body.node_type);
  }
  if (body.pos_x !== undefined) patch.pos_x = Number(body.pos_x);
  if (body.pos_y !== undefined) patch.pos_y = Number(body.pos_y);
  if (body.qr_slug !== undefined) patch.qr_slug = normalizeQrSlug(body.qr_slug);
  if (body.floor_id !== undefined) patch.floor_id = String(body.floor_id);

  const { data, error: dbErr } = await admin()
    .from("crmv2_map_nodes")
    .update(patch)
    .eq("id", id)
    .eq("enterprise_id", resolved.data.enterpriseId)
    .select("*")
    .single();

  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function DELETE(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  const site = req.nextUrl.searchParams.get("site") ?? "";
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const resolved = await resolveEnterpriseForCmsSite(site, auth);
  if (resolved.error) return resolved.error;
  if (!id) return NextResponse.json({ error: "ID do nó obrigatório." }, { status: 400 });

  const { error: dbErr } = await admin()
    .from("crmv2_map_nodes")
    .delete()
    .eq("id", id)
    .eq("enterprise_id", resolved.data.enterpriseId);

  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
