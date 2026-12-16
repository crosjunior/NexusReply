import { NextResponse, type NextRequest } from "next/server";
import { loadPublicCmsBundle } from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const preview = req.nextUrl.searchParams.get("preview") === "1";
  const bundle = await loadPublicCmsBundle(slug, { preview });

  if (!bundle) {
    return NextResponse.json({ error: "Landing page não encontrada." }, { status: 404 });
  }

  return NextResponse.json(bundle, {
    headers: {
      "Cache-Control": preview
        ? "no-store, max-age=0"
        : "public, s-maxage=30, stale-while-revalidate=120",
    },
  });
}
