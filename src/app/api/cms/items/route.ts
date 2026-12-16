import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { invalidateLinkedEmpreendimentos, requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { error } = await requireCmsApiAuth();
  if (error) return error;

  const db = admin();
  const counts = req.nextUrl.searchParams.get("counts");
  if (counts === "1" || counts === "true") {
    const { data, error: dbErr } = await db
      .from("cms_items")
      .select("id,collection,status,sites")
      .range(0, 9999);
    if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
    return NextResponse.json(data ?? []);
  }

  const collection = req.nextUrl.searchParams.get("collection")?.trim();
  if (!collection) {
    return NextResponse.json({ error: "Parâmetro 'collection' obrigatório." }, { status: 400 });
  }

  const { data, error: dbErr } = await db
    .from("cms_items")
    .select("*")
    .eq("collection", collection)
    .order("sort", { ascending: true })
    .order("title", { ascending: true })
    .range(0, 4999);
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json(data ?? []);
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

  const payload: Record<string, unknown> = {
    ...body,
    updated_by: auth.email || "admin",
  };
  if (!payload.id) {
    delete payload.id;
  }

  const { data, error: dbErr } = await admin()
    .from("cms_items")
    .upsert(payload)
    .select("*")
    .single();
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });

  const sites = Array.isArray(data?.sites) ? (data.sites as string[]) : [];
  await invalidateLinkedEmpreendimentos(sites);
  return NextResponse.json(data);
}

export async function PATCH(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: { ids?: string[]; patch?: Record<string, unknown> };
  try {
    body = (await req.json()) as { ids?: string[]; patch?: Record<string, unknown> };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const ids = body.ids ?? [];
  const patch = body.patch ?? {};
  if (!Array.isArray(ids) || !ids.length) {
    return NextResponse.json({ ok: true });
  }

  const db = admin();
  const { data: before } = await db.from("cms_items").select("sites").in("id", ids);
  const { error: dbErr } = await db
    .from("cms_items")
    .update({ ...patch, updated_by: auth.email || "admin" })
    .in("id", ids);
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });

  const affectedSites = (before ?? []).flatMap((r) => (Array.isArray(r.sites) ? (r.sites as string[]) : []));
  if (Array.isArray(patch.sites)) affectedSites.push(...(patch.sites as string[]));
  await invalidateLinkedEmpreendimentos(affectedSites);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const { error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: { ids?: string[] };
  try {
    body = (await req.json()) as { ids?: string[] };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const ids = body.ids ?? [];
  if (!Array.isArray(ids) || !ids.length) {
    return NextResponse.json({ ok: true });
  }

  const db = admin();
  const { data: before } = await db.from("cms_items").select("sites").in("id", ids);
  const { error: dbErr } = await db.from("cms_items").delete().in("id", ids);
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });

  const affectedSites = (before ?? []).flatMap((r) => (Array.isArray(r.sites) ? (r.sites as string[]) : []));
  await invalidateLinkedEmpreendimentos(affectedSites);
  return NextResponse.json({ ok: true });
}
