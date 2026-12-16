import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { invalidateLinkedEmpreendimentos, requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  const { id } = await params;
  const db = admin();
  const { data: existing } = await db.from("cms_sections").select("site").eq("id", id).maybeSingle();
  const { error: dbErr } = await db.from("cms_sections").delete().eq("id", id);
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  if (existing?.site) await invalidateLinkedEmpreendimentos([String(existing.site)]);
  return NextResponse.json({ ok: true });
}
