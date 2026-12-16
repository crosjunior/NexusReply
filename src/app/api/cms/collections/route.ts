import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { error } = await requireCmsApiAuth();
  if (error) return error;

  const { data, error: dbErr } = await admin()
    .from("cms_collections")
    .select("*")
    .order("sort", { ascending: true });
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}

export async function POST(req: NextRequest) {
  const { error } = await requireCmsApiAuth({ owner: true });
  if (error) return error;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const key = String(body.key ?? "").trim().toLowerCase();
  if (!key || !/^[a-z0-9_-]+$/.test(key)) {
    return NextResponse.json({ error: "Chave de coleção inválida." }, { status: 400 });
  }

  const { data, error: dbErr } = await admin()
    .from("cms_collections")
    .upsert({ ...body, key }, { onConflict: "key" })
    .select("*")
    .single();
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json(data);
}
