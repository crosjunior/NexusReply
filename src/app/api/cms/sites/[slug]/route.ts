import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { invalidateLinkedEmpreendimentos, requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { error } = await requireCmsApiAuth({ owner: true });
  if (error) return error;

  const { slug } = await params;
  await invalidateLinkedEmpreendimentos([slug]);

  const { error: dbErr } = await admin().from("cms_sites").delete().eq("slug", slug);
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
