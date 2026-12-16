import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { error } = await requireCmsApiAuth();
  if (error) return error;

  const rawLimit = Number(req.nextUrl.searchParams.get("limit") ?? 150);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(500, rawLimit)) : 150;

  const { data, error: dbErr } = await admin()
    .from("cms_audit")
    .select("*")
    .order("at", { ascending: false })
    .limit(limit);
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json(data ?? []);
}
