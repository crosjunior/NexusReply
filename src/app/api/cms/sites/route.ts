import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { canAccessEmpreendimento } from "@/lib/cms/permissions";
import { invalidateLinkedEmpreendimentos, requireCmsApiAuth } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const { data, error: dbErr } = await admin()
    .from("cms_sites")
    .select("*")
    .order("name", { ascending: true });
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });

  const rows = data ?? [];
  if (!auth.isUnrestricted) {
    return NextResponse.json(
      rows.filter(
        (site) =>
          site.empreendimento_id && canAccessEmpreendimento(auth, String(site.empreendimento_id)),
      ),
    );
  }
  return NextResponse.json(rows);
}

export async function POST(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const slug = String(body.slug ?? "").trim().toLowerCase();
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    return NextResponse.json({ error: "Slug de página inválido." }, { status: 400 });
  }

  const db = admin();
  const { data: existing } = await db
    .from("cms_sites")
    .select("slug, empreendimento_id")
    .eq("slug", slug)
    .maybeSingle();
  if (!existing && !auth.isOwner) {
    return NextResponse.json({ error: "Apenas Administradores podem criar novas landing pages." }, { status: 403 });
  }
  if (!auth.isUnrestricted) {
    const existingEmpId = existing?.empreendimento_id ? String(existing.empreendimento_id) : null;
    if (!existingEmpId || !canAccessEmpreendimento(auth, existingEmpId)) {
      return NextResponse.json(
        { error: "Você não tem permissão para editar este empreendimento." },
        { status: 403 },
      );
    }
    if (
      body.empreendimento_id !== undefined &&
      String(body.empreendimento_id) !== existingEmpId &&
      !canAccessEmpreendimento(auth, String(body.empreendimento_id))
    ) {
      return NextResponse.json(
        { error: "Você não tem permissão para vincular este empreendimento." },
        { status: 403 },
      );
    }
  }

  const payload: Record<string, unknown> = {
    slug,
    ...(body.name !== undefined ? { name: body.name } : {}),
    ...(body.layout !== undefined ? { layout: body.layout } : {}),
    ...(body.url !== undefined ? { url: body.url } : {}),
    ...(body.published !== undefined ? { published: Boolean(body.published) } : {}),
    ...(body.settings !== undefined ? { settings: body.settings } : {}),
    ...(body.modules !== undefined ? { modules: body.modules } : {}),
    ...(body.empreendimento_id !== undefined ? { empreendimento_id: body.empreendimento_id } : {}),
    ...(body.workspace_id !== undefined
      ? { workspace_id: body.workspace_id }
      : !existing
      ? { workspace_id: auth.workspaceId }
      : {}),
  };

  const { data, error: dbErr } = await db
    .from("cms_sites")
    .upsert(payload, { onConflict: "slug" })
    .select("*")
    .single();

  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });

  await invalidateLinkedEmpreendimentos([slug]);
  return NextResponse.json(data);
}
