import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { sanitizeStorageUrlsDeep } from "@/lib/supabase/storage-url";
import { assertCmsSitesAccess, requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const { id } = await params;
  const { data, error: dbErr } = await admin().from("cms_items").select("*").eq("id", id).single();
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 404 });

  if (!auth.isUnrestricted && data?.collection !== "categorias") {
    const sites = Array.isArray(data?.sites) ? (data.sites as string[]) : [];
    const denied = await assertCmsSitesAccess(auth, sites);
    if (denied) return denied;
  }

  return NextResponse.json({
    ...data,
    data: sanitizeStorageUrlsDeep(data?.data),
  });
}
