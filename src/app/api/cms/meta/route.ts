import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const db = admin();
  const [colsRes, sitesRes] = await Promise.all([
    db.from("cms_collections").select("*").order("sort", { ascending: true }),
    db.from("cms_sites").select("*").order("name", { ascending: true }),
  ]);

  if (colsRes.error) {
    return NextResponse.json({ error: colsRes.error.message }, { status: 500 });
  }
  if (sitesRes.error) {
    return NextResponse.json({ error: sitesRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    collections: colsRes.data ?? [],
    sites: sitesRes.data ?? [],
    role: auth.role,
    isOwner: auth.isOwner,
    canWrite: auth.canWrite,
    email: auth.email,
  });
}
