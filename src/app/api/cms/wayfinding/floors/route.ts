import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveEnterpriseForCmsSite } from "@/lib/wayfinding/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  const name = String(body.name ?? "").trim();
  const svgUrl = String(body.svg_url ?? "").trim();
  if (!name || !svgUrl) {
    return NextResponse.json({ error: "Nome do piso e URL do SVG são obrigatórios." }, { status: 400 });
  }

  const { data, error: dbErr } = await admin()
    .from("crmv2_map_floors")
    .insert({
      enterprise_id: resolved.data.enterpriseId,
      name,
      level_order: Number(body.level_order ?? 1) || 1,
      svg_url: svgUrl,
      width_px: Math.max(100, Number(body.width_px ?? 1000) || 1000),
      height_px: Math.max(100, Number(body.height_px ?? 650) || 650),
      meters_per_px: Math.max(0.001, Number(body.meters_per_px ?? 0.1) || 0.1),
      is_active: body.is_active !== false,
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
  if (!id) return NextResponse.json({ error: "ID do piso obrigatório." }, { status: 400 });

  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) patch.name = String(body.name).trim();
  if (body.level_order !== undefined) patch.level_order = Number(body.level_order);
  if (body.svg_url !== undefined) patch.svg_url = String(body.svg_url).trim();
  if (body.width_px !== undefined) patch.width_px = Math.max(100, Number(body.width_px));
  if (body.height_px !== undefined) patch.height_px = Math.max(100, Number(body.height_px));
  if (body.meters_per_px !== undefined) patch.meters_per_px = Math.max(0.001, Number(body.meters_per_px));
  if (body.is_active !== undefined) patch.is_active = Boolean(body.is_active);

  const { data, error: dbErr } = await admin()
    .from("crmv2_map_floors")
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
  if (!id) return NextResponse.json({ error: "ID do piso obrigatório." }, { status: 400 });

  const { error: dbErr } = await admin()
    .from("crmv2_map_floors")
    .delete()
    .eq("id", id)
    .eq("enterprise_id", resolved.data.enterpriseId);

  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
