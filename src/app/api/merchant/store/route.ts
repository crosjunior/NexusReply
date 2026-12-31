import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { sanitizeStorageUrlsDeep } from "@/lib/supabase/storage-url";
import { invalidateLinkedEmpreendimentos } from "@/lib/cms-v2/server";
import { getActiveMerchantSession } from "@/lib/portal/merchant-auth";
import {
  parseStoreLpActive,
  sanitizeExternalUrl,
  sanitizeSocialUrl,
  sanitizeStoreOffers,
  sanitizeStoreOtherUnits,
  slugifyStoreName,
} from "@/lib/portal/store-lp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getActiveMerchantSession();
  if (!session) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  const db = admin();
  const { data: item, error } = await db
    .from("cms_items")
    .select("*")
    .eq("id", session.storeItemId)
    .eq("collection", "lojas")
    .maybeSingle();

  if (error || !item) {
    return NextResponse.json({ error: "Loja vinculada não encontrada." }, { status: 404 });
  }

  const itemSites = Array.isArray(item.sites) ? (item.sites as string[]) : [];
  let resolvedSiteSlug = session.siteSlug || itemSites[0] || "";
  if (!resolvedSiteSlug) {
    const { data: fallbackSite } = await db
      .from("cms_sites")
      .select("slug")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    resolvedSiteSlug = String(fallbackSite?.slug || "");
  }

  const { data: siteRow } = resolvedSiteSlug
    ? await db
        .from("cms_sites")
        .select("slug, name, url")
        .eq("slug", resolvedSiteSlug)
        .maybeSingle()
    : { data: null };

  return NextResponse.json({
    merchant: {
      id: session.merchantId,
      email: session.email,
      name: session.name,
      storeItemId: session.storeItemId,
      siteSlug: resolvedSiteSlug,
    },
    site: {
      slug: siteRow?.slug || resolvedSiteSlug,
      name: siteRow?.name || resolvedSiteSlug,
      url: siteRow?.url || `/lp/${resolvedSiteSlug}`,
    },
    store: {
      ...item,
      data: sanitizeStorageUrlsDeep(item.data || {}),
    },
  });
}

export async function PUT(req: NextRequest) {
  const session = await getActiveMerchantSession();
  if (!session) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }

  let body: { title?: string; data?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const db = admin();
  const { data: existing, error: exErr } = await db
    .from("cms_items")
    .select("*")
    .eq("id", session.storeItemId)
    .eq("collection", "lojas")
    .maybeSingle();

  if (exErr || !existing) {
    return NextResponse.json({ error: "Loja não encontrada." }, { status: 404 });
  }

  const nextTitle =
    typeof body.title === "string" && body.title.trim()
      ? body.title.trim().slice(0, 140)
      : String(existing.title);

  const prevData =
    existing.data && typeof existing.data === "object"
      ? (existing.data as Record<string, unknown>)
      : {};
  const inData = body.data && typeof body.data === "object" ? body.data : {};

  // Campos permitidos para edição pelo próprio lojista (nunca altera sites, status ou featured)
  const mergedData: Record<string, unknown> = {
    ...prevData,
    lp_ativa: inData.lp_ativa !== undefined ? parseStoreLpActive(inData) : parseStoreLpActive(prevData),
    tipo: typeof inData.tipo === "string" ? inData.tipo.trim().slice(0, 60) : prevData.tipo || "Loja",
    piso: typeof inData.piso === "string" ? inData.piso.trim().slice(0, 60) : prevData.piso || "",
    numero: typeof inData.numero === "string" ? inData.numero.trim().slice(0, 60) : prevData.numero || "",
    segmento: typeof inData.segmento === "string" ? inData.segmento.trim().slice(0, 120) : prevData.segmento || "",
    horario: typeof inData.horario === "string" ? inData.horario.trim().slice(0, 160) : prevData.horario || "",
    descricao: typeof inData.descricao === "string" ? inData.descricao.trim().slice(0, 4000) : prevData.descricao || "",
    logo: typeof inData.logo === "string" ? inData.logo.trim() : prevData.logo || "",
    banner: typeof inData.banner === "string" ? inData.banner.trim() : prevData.banner || "",
    imagem: typeof inData.imagem === "string" ? inData.imagem.trim() : prevData.imagem || "",
    whatsapp: typeof inData.whatsapp === "string" ? inData.whatsapp.trim().slice(0, 40) : prevData.whatsapp || "",
    telefone: typeof inData.telefone === "string" ? inData.telefone.trim().slice(0, 40) : prevData.telefone || "",
    email: typeof inData.email === "string" ? inData.email.trim().slice(0, 140) : prevData.email || "",
    site: inData.site !== undefined ? sanitizeExternalUrl(inData.site) : prevData.site || "",
    instagram:
      inData.instagram !== undefined ? sanitizeSocialUrl(inData.instagram, "instagram") : prevData.instagram || "",
    facebook:
      inData.facebook !== undefined ? sanitizeSocialUrl(inData.facebook, "facebook") : prevData.facebook || "",
    tiktok: inData.tiktok !== undefined ? sanitizeSocialUrl(inData.tiktok, "tiktok") : prevData.tiktok || "",
    youtube: inData.youtube !== undefined ? sanitizeSocialUrl(inData.youtube, "youtube") : prevData.youtube || "",
    outras_unidades:
      inData.outras_unidades !== undefined
        ? sanitizeStoreOtherUnits(inData.outras_unidades)
        : prevData.outras_unidades || [],
    ofertas:
      inData.ofertas !== undefined ? sanitizeStoreOffers(inData.ofertas) : prevData.ofertas || [],
  };

  // Slug único dentro dos empreendimentos da loja
  const itemSites = Array.isArray(existing.sites) ? (existing.sites as string[]) : [];
  const rawSlug =
    typeof inData.slug === "string" && inData.slug.trim()
      ? inData.slug
      : typeof prevData.slug === "string" && prevData.slug.trim()
        ? prevData.slug
        : nextTitle;
  const baseSlug = slugifyStoreName(rawSlug);

  const { data: siblings } = await db
    .from("cms_items")
    .select("id, sites, data")
    .eq("collection", "lojas")
    .range(0, 4999);
  const used = new Set<string>();
  for (const s of siblings ?? []) {
    if (String(s.id) === session.storeItemId) continue;
    const sSites = Array.isArray(s.sites) ? (s.sites as string[]) : [];
    const overlaps = itemSites.length === 0 || sSites.some((sl) => itemSites.includes(sl));
    if (!overlaps) continue;
    const sSlug =
      s.data && typeof s.data === "object" && typeof (s.data as Record<string, unknown>).slug === "string"
        ? String((s.data as Record<string, unknown>).slug).trim().toLowerCase()
        : "";
    if (sSlug) used.add(sSlug);
  }
  let finalSlug = baseSlug;
  let suffix = 2;
  while (used.has(finalSlug)) {
    finalSlug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }
  mergedData.slug = finalSlug;

  const { data: updated, error: upErr } = await db
    .from("cms_items")
    .update({
      title: nextTitle,
      data: sanitizeStorageUrlsDeep(mergedData),
      updated_by: `lojista:${session.email}`,
    })
    .eq("id", session.storeItemId)
    .select("*")
    .single();

  if (upErr) {
    return NextResponse.json({ error: upErr.message }, { status: 500 });
  }

  await invalidateLinkedEmpreendimentos(itemSites);

  return NextResponse.json({
    ok: true,
    store: {
      ...updated,
      data: sanitizeStorageUrlsDeep(updated.data || {}),
    },
  });
}
