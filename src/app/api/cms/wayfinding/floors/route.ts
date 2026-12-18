import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveEnterpriseForCmsSite } from "@/lib/wayfinding/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42703" ||
    err.code === "PGRST204" ||
    /column .* does not exist|could not find the .* column/i.test(err.message ?? "")
  );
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

  const name = String(body.name ?? "").trim();
  const svgUrl = String(body.svg_url ?? "").trim();
  if (!name || !svgUrl) {
    return NextResponse.json({ error: "Nome do piso e URL da planta são obrigatórios." }, { status: 400 });
  }

  const basePayload: Record<string, unknown> = {
    enterprise_id: resolved.data.enterpriseId,
    name,
    level_order: Number(body.level_order ?? 1) || 1,
    svg_url: svgUrl,
    width_px: Math.max(100, Number(body.width_px ?? 1000) || 1000),
    height_px: Math.max(100, Number(body.height_px ?? 650) || 650),
    meters_per_px: Math.max(0.001, Number(body.meters_per_px ?? 0.1) || 0.1),
    is_active: body.is_active !== false,
  };

  const extendedPayload: Record<string, unknown> = { ...basePayload };
  if (body.source_file_url !== undefined) extendedPayload.source_file_url = body.source_file_url || null;
  if (body.source_file_type !== undefined) extendedPayload.source_file_type = body.source_file_type || null;
  if (body.source_page_number !== undefined) {
    extendedPayload.source_page_number = body.source_page_number ? Number(body.source_page_number) : null;
  }
  if (body.plan_data !== undefined) extendedPayload.plan_data = body.plan_data ?? null;

  let { data, error: dbErr } = await admin()
    .from("crmv2_map_floors")
    .insert(extendedPayload)
    .select("*")
    .single();

  if (dbErr && isMissingColumnError(dbErr)) {
    ({ data, error: dbErr } = await admin()
      .from("crmv2_map_floors")
      .insert(basePayload)
      .select("*")
      .single());
  }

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

  const basePatch: Record<string, unknown> = {};
  if (body.name !== undefined) basePatch.name = String(body.name).trim();
  if (body.level_order !== undefined) basePatch.level_order = Number(body.level_order);
  if (body.svg_url !== undefined) basePatch.svg_url = String(body.svg_url).trim();
  if (body.width_px !== undefined) basePatch.width_px = Math.max(100, Number(body.width_px));
  if (body.height_px !== undefined) basePatch.height_px = Math.max(100, Number(body.height_px));
  if (body.meters_per_px !== undefined) basePatch.meters_per_px = Math.max(0.001, Number(body.meters_per_px));
  if (body.is_active !== undefined) basePatch.is_active = Boolean(body.is_active);

  const extendedPatch: Record<string, unknown> = { ...basePatch };
  if (body.source_file_url !== undefined) extendedPatch.source_file_url = body.source_file_url || null;
  if (body.source_file_type !== undefined) extendedPatch.source_file_type = body.source_file_type || null;
  if (body.source_page_number !== undefined) {
    extendedPatch.source_page_number = body.source_page_number ? Number(body.source_page_number) : null;
  }
  if (body.plan_data !== undefined) extendedPatch.plan_data = body.plan_data ?? null;

  let { data, error: dbErr } = await admin()
    .from("crmv2_map_floors")
    .update(extendedPatch)
    .eq("id", id)
    .eq("enterprise_id", resolved.data.enterpriseId)
    .select("*")
    .single();

  if (dbErr && isMissingColumnError(dbErr)) {
    ({ data, error: dbErr } = await admin()
      .from("crmv2_map_floors")
      .update(basePatch)
      .eq("id", id)
      .eq("enterprise_id", resolved.data.enterpriseId)
      .select("*")
      .single());
  }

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
