import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { resolveEnterpriseForCmsSite } from "@/lib/wayfinding/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_TRANSITIONS = new Set(["walk", "elevator", "escalator", "stairs"]);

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

  const fromId = String(body.from_node_id ?? "").trim();
  const toId = String(body.to_node_id ?? "").trim();
  if (!fromId || !toId || fromId === toId) {
    return NextResponse.json({ error: "Selecione dois nós distintos para conectar." }, { status: 400 });
  }

  const transition = VALID_TRANSITIONS.has(String(body.transition_type))
    ? String(body.transition_type)
    : "walk";

  const { data, error: dbErr } = await admin()
    .from("crmv2_map_edges")
    .insert({
      enterprise_id: resolved.data.enterpriseId,
      from_node_id: fromId,
      to_node_id: toId,
      distance_weight: Math.max(0.5, Number(body.distance_weight ?? 5) || 5),
      is_accessible: body.is_accessible !== false,
      is_bidirectional: body.is_bidirectional !== false,
      transition_type: transition,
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
  if (!id) return NextResponse.json({ error: "ID da aresta obrigatório." }, { status: 400 });

  const patch: Record<string, unknown> = {};
  if (body.distance_weight !== undefined) patch.distance_weight = Math.max(0.5, Number(body.distance_weight));
  if (body.is_accessible !== undefined) patch.is_accessible = Boolean(body.is_accessible);
  if (body.is_bidirectional !== undefined) patch.is_bidirectional = Boolean(body.is_bidirectional);
  if (body.transition_type !== undefined && VALID_TRANSITIONS.has(String(body.transition_type))) {
    patch.transition_type = String(body.transition_type);
  }

  const { data, error: dbErr } = await admin()
    .from("crmv2_map_edges")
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
  if (!id) return NextResponse.json({ error: "ID da aresta obrigatório." }, { status: 400 });

  const { error: dbErr } = await admin()
    .from("crmv2_map_edges")
    .delete()
    .eq("id", id)
    .eq("enterprise_id", resolved.data.enterpriseId);

  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
