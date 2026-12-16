import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { error } = await requireCmsApiAuth({ owner: true });
  if (error) return error;

  const { key } = await params;
  const { error: dbErr } = await admin().from("cms_collections").delete().eq("key", key);
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
