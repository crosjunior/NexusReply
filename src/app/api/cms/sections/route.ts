import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import {
  assertCmsSiteAccess,
  assertCmsSitesAccess,
  invalidateLinkedEmpreendimentos,
  requireCmsApiAuth,
} from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const site = req.nextUrl.searchParams.get("site")?.trim();
  if (!site) return NextResponse.json({ error: "Parâmetro 'site' obrigatório." }, { status: 400 });

  const denied = await assertCmsSiteAccess(auth, site);
  if (denied) return denied;

  const { data, error: dbErr } = await admin()
    .from("cms_sections")
    .select("*")
    .eq("site", site)
    .order("sort", { ascending: true });
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}

export async function POST(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const db = admin();

  if (Array.isArray(body)) {
    const sites = (body as Array<{ site?: string }>).map((r) => String(r.site ?? "")).filter(Boolean);
    const denied = await assertCmsSitesAccess(auth, sites);
    if (denied) return denied;

    const { data, error: dbErr } = await db.from("cms_sections").insert(body).select("*");
    if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
    await invalidateLinkedEmpreendimentos(sites);
    return NextResponse.json(data ?? []);
  }

  const row = { ...(body as Record<string, unknown>) };
  if (!row.id) {
    delete row.id;
  }
  const targetSites: string[] = [];
  if (row.site) targetSites.push(String(row.site));
  if (row.id && !auth.isUnrestricted) {
    const { data: existing } = await db
      .from("cms_sections")
      .select("site")
      .eq("id", String(row.id))
      .maybeSingle();
    if (existing?.site) targetSites.push(String(existing.site));
  }
  const denied = await assertCmsSitesAccess(auth, targetSites);
  if (denied) return denied;

  const { data, error: dbErr } = await db
    .from("cms_sections")
    .upsert(row)
    .select("*")
    .single();
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  if (row.site) await invalidateLinkedEmpreendimentos([String(row.site)]);
  return NextResponse.json(data);
}

export async function PATCH(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: { rows?: Array<{ id: string; sort: number }>; site?: string };
  try {
    body = (await req.json()) as { rows?: Array<{ id: string; sort: number }>; site?: string };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const rows = body.rows ?? [];
  if (!Array.isArray(rows) || !rows.length) {
    return NextResponse.json({ ok: true });
  }

  const db = admin();
  if (!auth.isUnrestricted) {
    const ids = rows.map((r) => r.id).filter(Boolean);
    const { data: existing } = await db.from("cms_sections").select("site").in("id", ids);
    const sites = [
      ...(existing ?? []).map((r) => String(r.site ?? "")),
      ...(body.site ? [body.site] : []),
    ].filter(Boolean);
    const denied = await assertCmsSitesAccess(auth, sites);
    if (denied) return denied;
  }

  const results = await Promise.all(
    rows.map((r) => db.from("cms_sections").update({ sort: Number(r.sort) }).eq("id", r.id)),
  );
  const firstErr = results.find((r) => r.error)?.error;
  if (firstErr) return NextResponse.json({ error: firstErr.message }, { status: 500 });

  if (body.site) await invalidateLinkedEmpreendimentos([body.site]);
  return NextResponse.json({ ok: true });
}
