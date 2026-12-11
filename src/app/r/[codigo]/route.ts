import { after, NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { appendUtmParams } from "@/lib/cms/links";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ codigo: string }> },
) {
  const { codigo } = await params;
  const cleanCode = (codigo || "").trim();
  if (!cleanCode) {
    return new NextResponse("Link não encontrado", { status: 404 });
  }

  const db = admin();
  const { data: link, error } = await db
    .from("links_rastreaveis")
    .select("id, empreendimento_id, url_destino_original, utm_source, utm_medium, utm_campaign, total_cliques")
    .eq("codigo_curto", cleanCode)
    .maybeSingle();

  if (error || !link) {
    return new NextResponse("Link não encontrado", { status: 404 });
  }

  const destination = appendUtmParams(link.url_destino_original as string, {
    utm_source: link.utm_source as string | null,
    utm_medium: link.utm_medium as string | null,
    utm_campaign: link.utm_campaign as string | null,
  });

  const canal = request.nextUrl.searchParams.get("c") || (link.utm_medium as string | null) || "whatsapp";
  const sessaoId = request.nextUrl.searchParams.get("s") || null;
  const userAgent = request.headers.get("user-agent")?.slice(0, 160) || null;
  const linkId = link.id as string;

  after(async () => {
    try {
      const { error: rpcErr } = await admin().rpc("registrar_clique_link", {
        p_link_id: linkId,
        p_canal: canal,
        p_user_agent: userAgent,
        p_sessao_id: sessaoId,
      });
      if (rpcErr) {
        await admin()
          .from("links_rastreaveis")
          .update({ total_cliques: Number(link.total_cliques ?? 0) + 1 })
          .eq("id", linkId);
      }
    } catch (err) {
      console.warn("[redirect/r] falha ao registrar clique:", err);
    }
  });

  return NextResponse.redirect(destination, {
    status: 302,
    headers: { "Cache-Control": "private, no-store" },
  });
}
