import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { invalidateLinkedEmpreendimentos, requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { error } = await requireCmsApiAuth();
  if (error) return error;

  const site = req.nextUrl.searchParams.get("site")?.trim();
  if (!site) return NextResponse.json({ error: "Parâmetro 'site' obrigatório." }, { status: 400 });

  const { data, error: dbErr } = await admin()
    .from("cms_sections")
    .select("*")
    .eq("site", site)
    .order("sort", { ascending: true });
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}

export async function POST(req: NextRequest) {
  const { error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const db = admin();

  if (Array.isArray(body)) {
    const { data, error: dbErr } = await db.from("cms_sections").insert(body).select("*");
    if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
    const sites = (body as Array<{ site?: string }>).map((r) => String(r.site ?? "")).filter(Boolean);
    await invalidateLinkedEmpreendimentos(sites);
    return NextResponse.json(data ?? []);
  }

  const row = { ...(body as Record<string, unknown>) };
  if (!row.id) {
    delete row.id;
  }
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
  const { error } = await requireCmsApiAuth({ write: true });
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
  const results = await Promise.all(
    rows.map((r) => db.from("cms_sections").update({ sort: Number(r.sort) }).eq("id", r.id)),
  );
  const firstErr = results.find((r) => r.error)?.error;
  if (firstErr) return NextResponse.json({ error: firstErr.message }, { status: 500 });

  if (body.site) await invalidateLinkedEmpreendimentos([body.site]);
  return NextResponse.json({ ok: true });
}
