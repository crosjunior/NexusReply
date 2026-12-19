import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import {
  assertCmsSitesAccess,
  getAllowedCmsSiteSlugs,
  requireCmsApiAuth,
  resolveCmsSiteSlug,
} from "@/lib/cms-v2/server";
import { hashMerchantPassword } from "@/lib/portal/merchant-crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /cms_store_merchants/i.test(err.message || "");
}

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const siteFilter = req.nextUrl.searchParams.get("site")?.trim() || "";
  const storeItemId = req.nextUrl.searchParams.get("storeItemId")?.trim() || "";

  const db = admin();
  let query = db
    .from("cms_store_merchants")
    .select("id, store_item_id, site_slug, email, name, active, last_login_at, created_at, updated_at")
    .order("created_at", { ascending: false });

  if (siteFilter) query = query.eq("site_slug", resolveCmsSiteSlug(siteFilter));
  if (storeItemId) query = query.eq("store_item_id", storeItemId);

  const { data, error: dbErr } = await query;
  if (dbErr) {
    if (isMissingTableError(dbErr)) {
      return NextResponse.json({
        merchants: [],
        migrationPending: true,
        warning:
          "Tabela cms_store_merchants ainda não aplicada no banco. Execute a migration 0063_store_landing_pages_and_merchant_portal.sql.",
      });
    }
    return NextResponse.json({ error: dbErr.message }, { status: 500 });
  }

  const allowedSlugs = await getAllowedCmsSiteSlugs(auth);
  const filtered =
    allowedSlugs === null
      ? (data ?? [])
      : (data ?? []).filter((m) =>
          allowedSlugs.map(resolveCmsSiteSlug).includes(resolveCmsSiteSlug(String(m.site_slug || ""))),
        );

  return NextResponse.json({ merchants: filtered, migrationPending: false });
}

export async function POST(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: {
    id?: string;
    store_item_id?: string;
    site_slug?: string;
    email?: string;
    name?: string;
    password?: string;
    active?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const storeItemId = String(body.store_item_id || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : null;
  const password = typeof body.password === "string" ? body.password : "";
  const active = body.active !== undefined ? Boolean(body.active) : true;

  if (!storeItemId) {
    return NextResponse.json({ error: "Loja obrigatória (store_item_id)." }, { status: 400 });
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Informe um e-mail válido para o lojista." }, { status: 400 });
  }

  const db = admin();
  const { data: storeItem, error: itemErr } = await db
    .from("cms_items")
    .select("id, collection, sites, title")
    .eq("id", storeItemId)
    .maybeSingle();

  if (itemErr || !storeItem || storeItem.collection !== "lojas") {
    return NextResponse.json({ error: "Loja não encontrada no CMS." }, { status: 404 });
  }

  const storeSites = Array.isArray(storeItem.sites) ? (storeItem.sites as string[]) : [];
  if (!auth.isUnrestricted) {
    const denied = await assertCmsSitesAccess(auth, storeSites);
    if (denied) return denied;
  }

  const siteSlug = resolveCmsSiteSlug(
    String(body.site_slug || storeSites[0] || "").trim(),
  );

  const existingId = typeof body.id === "string" && body.id.trim() ? body.id.trim() : null;

  if (existingId) {
    const patch: Record<string, unknown> = {
      email,
      name,
      active,
      site_slug: siteSlug,
    };
    if (password.trim()) {
      if (password.length < 6) {
        return NextResponse.json({ error: "A senha deve ter no mínimo 6 caracteres." }, { status: 400 });
      }
      patch.password_hash = hashMerchantPassword(password);
    }

    const { data: updated, error: upErr } = await db
      .from("cms_store_merchants")
      .update(patch)
      .eq("id", existingId)
      .eq("store_item_id", storeItemId)
      .select("id, store_item_id, site_slug, email, name, active, last_login_at, created_at, updated_at")
      .single();

    if (upErr) {
      if (upErr.code === "23505") {
        return NextResponse.json({ error: "Este e-mail já está em uso por outro lojista." }, { status: 409 });
      }
      return NextResponse.json({ error: upErr.message }, { status: 500 });
    }
    return NextResponse.json(updated);
  }

  if (password.length < 6) {
    return NextResponse.json(
      { error: "Defina uma senha com no mínimo 6 caracteres para criar o acesso do lojista." },
      { status: 400 },
    );
  }

  const { data: inserted, error: insErr } = await db
    .from("cms_store_merchants")
    .insert({
      store_item_id: storeItemId,
      site_slug: siteSlug,
      email,
      name: name || storeItem.title,
      password_hash: hashMerchantPassword(password),
      active,
      created_by: auth.email || "admin",
    })
    .select("id, store_item_id, site_slug, email, name, active, last_login_at, created_at, updated_at")
    .single();

  if (insErr) {
    if (isMissingTableError(insErr)) {
      return NextResponse.json(
        { error: "Execute a migration 0063_store_landing_pages_and_merchant_portal.sql no Supabase antes de criar acessos de lojistas." },
        { status: 503 },
      );
    }
    if (insErr.code === "23505") {
      return NextResponse.json({ error: "Este e-mail já está cadastrado para um lojista." }, { status: 409 });
    }
    return NextResponse.json({ error: insErr.message }, { status: 500 });
  }

  return NextResponse.json(inserted, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: { id?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const id = String(body.id || "").trim();
  if (!id) return NextResponse.json({ error: "ID obrigatório." }, { status: 400 });

  const db = admin();
  const { data: row } = await db
    .from("cms_store_merchants")
    .select("id, site_slug")
    .eq("id", id)
    .maybeSingle();

  if (!row) return NextResponse.json({ ok: true });

  if (!auth.isUnrestricted && row.site_slug) {
    const denied = await assertCmsSitesAccess(auth, [String(row.site_slug)]);
    if (denied) return denied;
  }

  const { error: delErr } = await db.from("cms_store_merchants").delete().eq("id", id);
  if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
