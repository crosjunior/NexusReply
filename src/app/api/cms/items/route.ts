import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { sanitizeStorageUrlsDeep } from "@/lib/supabase/storage-url";
import {
  assertCmsSitesAccess,
  getAllowedCmsSiteSlugs,
  invalidateLinkedEmpreendimentos,
  requireCmsApiAuth,
  resolveCmsSiteSlug,
} from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function filterItemsByAllowedSlugs<T extends { sites?: unknown; collection?: unknown }>(
  items: T[],
  allowedSlugs: string[] | null,
): T[] {
  if (allowedSlugs === null) return items;
  const allowedSet = new Set(allowedSlugs.map((s) => resolveCmsSiteSlug(s)));
  return items.filter((item) => {
    if (item.collection === "categorias") return true;
    const itemSites = Array.isArray(item.sites) ? (item.sites as string[]) : [];
    return itemSites.some((s) => allowedSet.has(resolveCmsSiteSlug(String(s))));
  });
}

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const db = admin();
  const allowedSlugs = await getAllowedCmsSiteSlugs(auth);
  const counts = req.nextUrl.searchParams.get("counts");
  if (counts === "1" || counts === "true") {
    const { data, error: dbErr } = await db
      .from("cms_items")
      .select("id,collection,status,sites")
      .range(0, 9999);
    if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
    return NextResponse.json(filterItemsByAllowedSlugs(data ?? [], allowedSlugs));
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
  const sanitized = filterItemsByAllowedSlugs(data ?? [], allowedSlugs).map((row) => ({
    ...row,
    data: sanitizeStorageUrlsDeep(row.data),
  }));
  return NextResponse.json(sanitized);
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
    ...(body.data !== undefined ? { data: sanitizeStorageUrlsDeep(body.data) } : {}),
    updated_by: auth.email || "admin",
  };
  if (!payload.id) {
    delete payload.id;
  }

  const db = admin();
  if (!auth.isUnrestricted) {
    if (payload.id) {
      const { data: existing } = await db
        .from("cms_items")
        .select("sites")
        .eq("id", String(payload.id))
        .maybeSingle();
      if (existing) {
        const existingSites = Array.isArray(existing.sites) ? (existing.sites as string[]) : [];
        const deniedExisting = await assertCmsSitesAccess(auth, existingSites);
        if (deniedExisting) return deniedExisting;
      }
    }
    const targetSites = Array.isArray(payload.sites) ? (payload.sites as string[]) : [];
    const deniedTarget = await assertCmsSitesAccess(auth, targetSites);
    if (deniedTarget) return deniedTarget;
  }

  const { data, error: dbErr } = await db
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
  const beforeSites = (before ?? []).flatMap((r) => (Array.isArray(r.sites) ? (r.sites as string[]) : []));
  if (!auth.isUnrestricted) {
    const deniedBefore = await assertCmsSitesAccess(auth, beforeSites);
    if (deniedBefore) return deniedBefore;
    if (Array.isArray(patch.sites)) {
      const deniedPatch = await assertCmsSitesAccess(auth, patch.sites as string[]);
      if (deniedPatch) return deniedPatch;
    }
  }

  const { error: dbErr } = await db
    .from("cms_items")
    .update({ ...patch, updated_by: auth.email || "admin" })
    .in("id", ids);
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });

  const affectedSites = [...beforeSites];
  if (Array.isArray(patch.sites)) affectedSites.push(...(patch.sites as string[]));
  await invalidateLinkedEmpreendimentos(affectedSites);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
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
  const affectedSites = (before ?? []).flatMap((r) => (Array.isArray(r.sites) ? (r.sites as string[]) : []));
  if (!auth.isUnrestricted) {
    const denied = await assertCmsSitesAccess(auth, affectedSites);
    if (denied) return denied;
  }

  const { error: dbErr } = await db.from("cms_items").delete().in("id", ids);
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });

  await invalidateLinkedEmpreendimentos(affectedSites);
  return NextResponse.json({ ok: true });
}
