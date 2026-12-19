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
import {
  parseStoreLpActive,
  sanitizeStoreOffers,
  sanitizeStoreOtherUnits,
  slugifyStoreName,
} from "@/lib/portal/store-lp";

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
  let existingRow: { sites?: unknown; collection?: unknown; data?: unknown; title?: unknown } | null = null;
  if (payload.id) {
    const { data: existing } = await db
      .from("cms_items")
      .select("sites, collection, data, title")
      .eq("id", String(payload.id))
      .maybeSingle();
    existingRow = existing;
  }

  if (!auth.isUnrestricted) {
    if (existingRow) {
      const existingSites = Array.isArray(existingRow.sites) ? (existingRow.sites as string[]) : [];
      const deniedExisting = await assertCmsSitesAccess(auth, existingSites);
      if (deniedExisting) return deniedExisting;
    }
    const targetSites = Array.isArray(payload.sites) ? (payload.sites as string[]) : [];
    const deniedTarget = await assertCmsSitesAccess(auth, targetSites);
    if (deniedTarget) return deniedTarget;
  }

  // Para coleção `lojas`: garante slug único por empreendimento, lp_ativa=false por padrão na criação,
  // e sanitização de ofertas (máx. 8 cards, descrição até 400 caracteres) e outras unidades.
  const effectiveCollection = String(payload.collection ?? existingRow?.collection ?? "");
  if (effectiveCollection === "lojas") {
    const prevData =
      existingRow?.data && typeof existingRow.data === "object"
        ? (existingRow.data as Record<string, unknown>)
        : {};
    const incomingData =
      payload.data && typeof payload.data === "object"
        ? (payload.data as Record<string, unknown>)
        : payload.id
          ? prevData
          : {};
    const mergedData: Record<string, unknown> = { ...prevData, ...incomingData };
    const effectiveTitle = String(payload.title ?? existingRow?.title ?? "loja").trim() || "loja";
    const effectiveSites = Array.isArray(payload.sites)
      ? (payload.sites as string[])
      : Array.isArray(existingRow?.sites)
        ? (existingRow.sites as string[])
        : [];

    if (mergedData.lp_ativa === undefined) {
      mergedData.lp_ativa = false;
    } else {
      mergedData.lp_ativa = parseStoreLpActive(mergedData);
    }

    const baseSlug = slugifyStoreName(
      typeof mergedData.slug === "string" && mergedData.slug.trim() ? mergedData.slug : effectiveTitle,
    );

    // Garante unicidade do slug entre lojas do(s) mesmo(s) empreendimento(s)
    const { data: siblings } = await db
      .from("cms_items")
      .select("id, sites, data")
      .eq("collection", "lojas")
      .range(0, 4999);
    const usedSlugs = new Set<string>();
    for (const s of siblings ?? []) {
      if (payload.id && String(s.id) === String(payload.id)) continue;
      const sSites = Array.isArray(s.sites) ? (s.sites as string[]) : [];
      const overlaps =
        effectiveSites.length === 0 ||
        sSites.length === 0 ||
        sSites.some((slug) => effectiveSites.includes(slug));
      if (!overlaps) continue;
      const sSlug =
        s.data && typeof s.data === "object" && typeof (s.data as Record<string, unknown>).slug === "string"
          ? String((s.data as Record<string, unknown>).slug).trim().toLowerCase()
          : "";
      if (sSlug) usedSlugs.add(sSlug);
    }
    let finalSlug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(finalSlug)) {
      finalSlug = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    mergedData.slug = finalSlug;

    if (Array.isArray(mergedData.ofertas)) {
      mergedData.ofertas = sanitizeStoreOffers(mergedData.ofertas);
    }
    if (Array.isArray(mergedData.outras_unidades)) {
      mergedData.outras_unidades = sanitizeStoreOtherUnits(mergedData.outras_unidades);
    }

    payload.data = sanitizeStorageUrlsDeep(mergedData);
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
