import { NextResponse, type NextRequest } from "next/server";
import { loadPublicWayfindingPayload } from "@/lib/wayfinding/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const payload = await loadPublicWayfindingPayload(slug);
  if (!payload) {
    return NextResponse.json({ error: "Empreendimento não encontrado." }, { status: 404 });
  }

  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "public, s-maxage=20, stale-while-revalidate=60",
    },
  });
}
