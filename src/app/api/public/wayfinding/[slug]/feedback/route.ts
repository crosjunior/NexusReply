import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { findCmsSiteBySlug } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const rating = Math.round(Number(body.rating ?? 0));
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "Avaliação deve ser entre 1 e 5 estrelas." }, { status: 400 });
  }

  const db = admin();
  let enterpriseId =
    typeof body.enterprise_id === "string" && body.enterprise_id.trim()
      ? body.enterprise_id.trim()
      : "";

  if (!enterpriseId) {
    const site = await findCmsSiteBySlug(slug, { preview: false });
    if (site?.empreendimento_id) {
      enterpriseId = site.empreendimento_id;
    } else {
      const { data: emp } = await db
        .from("empreendimentos")
        .select("id")
        .eq("slug", site?.slug ?? slug.trim().toLowerCase())
        .maybeSingle();
      enterpriseId = emp?.id ?? "";
    }
  }

  if (!enterpriseId) {
    return NextResponse.json({ error: "Empreendimento não encontrado." }, { status: 404 });
  }

  const totemIdRaw = typeof body.totem_id === "string" ? body.totem_id.trim() : "";
  const totemId = UUID_RE.test(totemIdRaw) ? totemIdRaw : null;
  const tags = Array.isArray(body.tags)
    ? body.tags.map((t) => String(t).trim().slice(0, 60)).filter(Boolean).slice(0, 10)
    : [];
  const comment =
    typeof body.comment === "string" && body.comment.trim()
      ? body.comment.trim().slice(0, 600)
      : null;
  const searchTerm =
    typeof body.search_term === "string" && body.search_term.trim()
      ? body.search_term.trim().slice(0, 190)
      : null;
  const deviceType = String(body.device_type ?? "totem") === "mobile" ? "mobile" : "totem";

  const { error: insErr } = await db.from("crmv2_totem_feedback").insert({
    enterprise_id: enterpriseId,
    totem_id: totemId,
    rating,
    tags,
    comment,
    search_term: searchTerm,
    route_generated: Boolean(body.route_generated),
    device_type: deviceType,
  });

  if (insErr) {
    // Se a tabela ainda não foi migrada, não quebra a experiência do visitante
    return NextResponse.json({ ok: true, pendingMigration: true });
  }

  return NextResponse.json({ ok: true });
}
