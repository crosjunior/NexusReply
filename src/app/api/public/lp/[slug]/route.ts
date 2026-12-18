import { NextResponse, type NextRequest } from "next/server";
import { getPublicLpPayload } from "@/lib/cms/public-lp";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const payload = await getPublicLpPayload(slug);
  if (!payload) {
    return NextResponse.json(
      { error: "Empreendimento não encontrado ou inativo." },
      { status: 404, headers: CORS_HEADERS },
    );
  }

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "X-Robots-Tag": payload.empreendimento.seo_indexavel ? "index, follow" : "noindex, nofollow",
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
    },
  });
}
