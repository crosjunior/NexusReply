import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const db = admin();
  const [adminsRes, usersRes] = await Promise.all([
    db.from("cms_admins").select("*").order("email", { ascending: true }),
    auth.isOwner ? db.rpc("cms_list_users") : Promise.resolve({ data: [], error: null }),
  ]);

  if (adminsRes.error) return NextResponse.json({ error: adminsRes.error.message }, { status: 500 });
  if (usersRes.error) return NextResponse.json({ error: usersRes.error.message }, { status: 500 });

  return NextResponse.json({
    admins: adminsRes.data ?? [],
    users: auth.isOwner ? (usersRes.data ?? []) : [],
    isOwner: auth.isOwner,
    me: auth.email,
  });
}

export async function POST(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ owner: true });
  if (error) return error;

  let body: { email?: string; role?: "owner" | "editor" | null; name?: string | null };
  try {
    body = (await req.json()) as { email?: string; role?: "owner" | "editor" | null; name?: string | null };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const email = (body.email ?? "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return NextResponse.json({ error: "E-mail inválido." }, { status: 400 });
  }

  const { error: rpcErr } = await admin().rpc("cms_set_role", {
    p_email: email,
    p_role: body.role ?? null,
    p_name: body.name ?? null,
    p_actor_email: auth.email || null,
  });

  if (rpcErr) {
    return NextResponse.json({ error: rpcErr.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
