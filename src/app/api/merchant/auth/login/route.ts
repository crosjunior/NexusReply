import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import {
  MERCHANT_SESSION_COOKIE,
  MERCHANT_SESSION_TTL_SECONDS,
  createMerchantSessionToken,
  verifyMerchantPassword,
} from "@/lib/portal/merchant-crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { email?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");

  if (!email || !password) {
    return NextResponse.json({ error: "Informe e-mail e senha." }, { status: 400 });
  }

  const db = admin();
  const { data: merchant, error } = await db
    .from("cms_store_merchants")
    .select("id, store_item_id, site_slug, email, name, password_hash, active")
    .ilike("email", email)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Serviço de acesso de lojistas indisponível no momento." }, { status: 503 });
  }

  if (!merchant || !verifyMerchantPassword(password, String(merchant.password_hash || ""))) {
    return NextResponse.json({ error: "E-mail ou senha inválidos." }, { status: 401 });
  }

  if (!merchant.active) {
    return NextResponse.json(
      { error: "Seu acesso de lojista está desativado. Procure a administração do shopping." },
      { status: 403 },
    );
  }

  const token = createMerchantSessionToken({
    merchantId: String(merchant.id),
    storeItemId: String(merchant.store_item_id),
    siteSlug: String(merchant.site_slug || ""),
    email: String(merchant.email),
    name: merchant.name ? String(merchant.name) : null,
  });

  await db
    .from("cms_store_merchants")
    .update({ last_login_at: new Date().toISOString() })
    .eq("id", merchant.id);

  const res = NextResponse.json({
    ok: true,
    merchant: {
      id: merchant.id,
      storeItemId: merchant.store_item_id,
      siteSlug: merchant.site_slug,
      email: merchant.email,
      name: merchant.name,
    },
  });

  res.cookies.set(MERCHANT_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MERCHANT_SESSION_TTL_SECONDS,
  });

  return res;
}
