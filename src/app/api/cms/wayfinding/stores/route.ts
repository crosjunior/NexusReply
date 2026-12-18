import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveEnterpriseForCmsSite } from "@/lib/wayfinding/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).trim()).filter(Boolean);
  }
  if (typeof raw === "string") {
    return raw
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter(Boolean);
  }
  return [];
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
  if (!name) return NextResponse.json({ error: "Nome da loja obrigatório." }, { status: 400 });

  const { data, error: dbErr } = await admin()
    .from("crmv2_stores")
    .insert({
      enterprise_id: resolved.data.enterpriseId,
      floor_id: body.floor_id ? String(body.floor_id) : null,
      node_id: body.node_id ? String(body.node_id) : null,
      name,
      category: String(body.category ?? "Geral").trim() || "Geral",
      search_tags: parseTags(body.search_tags),
      unit_number: body.unit_number ? String(body.unit_number).trim() : null,
      logo_url: body.logo_url ? String(body.logo_url).trim() : null,
      storefront_image_url: body.storefront_image_url ? String(body.storefront_image_url).trim() : null,
      description: body.description ? String(body.description).trim() : null,
      opening_hours: body.opening_hours ? String(body.opening_hours).trim() : null,
      whatsapp: body.whatsapp ? String(body.whatsapp).trim() : null,
      is_featured: Boolean(body.is_featured),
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
  if (!id) return NextResponse.json({ error: "ID da loja obrigatório." }, { status: 400 });

  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) patch.name = String(body.name).trim();
  if (body.category !== undefined) patch.category = String(body.category).trim() || "Geral";
  if (body.floor_id !== undefined) patch.floor_id = body.floor_id ? String(body.floor_id) : null;
  if (body.node_id !== undefined) patch.node_id = body.node_id ? String(body.node_id) : null;
  if (body.search_tags !== undefined) patch.search_tags = parseTags(body.search_tags);
  if (body.unit_number !== undefined) patch.unit_number = body.unit_number ? String(body.unit_number).trim() : null;
  if (body.logo_url !== undefined) patch.logo_url = body.logo_url ? String(body.logo_url).trim() : null;
  if (body.storefront_image_url !== undefined) {
    patch.storefront_image_url = body.storefront_image_url ? String(body.storefront_image_url).trim() : null;
  }
  if (body.description !== undefined) patch.description = body.description ? String(body.description).trim() : null;
  if (body.opening_hours !== undefined) patch.opening_hours = body.opening_hours ? String(body.opening_hours).trim() : null;
  if (body.whatsapp !== undefined) patch.whatsapp = body.whatsapp ? String(body.whatsapp).trim() : null;
  if (body.is_featured !== undefined) patch.is_featured = Boolean(body.is_featured);
  if (body.is_active !== undefined) patch.is_active = Boolean(body.is_active);

  const { data, error: dbErr } = await admin()
    .from("crmv2_stores")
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
  if (!id) return NextResponse.json({ error: "ID da loja obrigatório." }, { status: 400 });

  const { error: dbErr } = await admin()
    .from("crmv2_stores")
    .delete()
    .eq("id", id)
    .eq("enterprise_id", resolved.data.enterpriseId);

  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
