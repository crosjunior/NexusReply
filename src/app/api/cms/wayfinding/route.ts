import { NextResponse, type NextRequest } from "next/server";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import {
  loadEnterpriseWayfindingAdminBundle,
  resolveEnterpriseForCmsSite,
  seedDemoWayfindingGraph,
  seedPraiamar3DFloor,
} from "@/lib/wayfinding/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const siteSlug = req.nextUrl.searchParams.get("site") ?? "";
  const resolved = await resolveEnterpriseForCmsSite(siteSlug, auth);
  if (resolved.error) return resolved.error;

  const bundle = await loadEnterpriseWayfindingAdminBundle(
    resolved.data.enterpriseId,
    resolved.data.brand.slug,
  );

  return NextResponse.json({
    enterpriseId: resolved.data.enterpriseId,
    brand: resolved.data.brand,
    canWrite: auth.canWrite,
    ...bundle,
  });
}

export async function POST(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: { site?: string; action?: string };
  try {
    body = (await req.json()) as { site?: string; action?: string };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const resolved = await resolveEnterpriseForCmsSite(body.site ?? "", auth);
  if (resolved.error) return resolved.error;

  if (body.action === "seed_demo" || body.action === "seed_praiamar_3d") {
    try {
      if (body.action === "seed_praiamar_3d") {
        await seedPraiamar3DFloor(resolved.data.enterpriseId, resolved.data.brand.slug);
      } else {
        await seedDemoWayfindingGraph(resolved.data.enterpriseId, resolved.data.brand.slug);
      }
      const bundle = await loadEnterpriseWayfindingAdminBundle(
        resolved.data.enterpriseId,
        resolved.data.brand.slug,
      );
      return NextResponse.json({
        ok: true,
        enterpriseId: resolved.data.enterpriseId,
        brand: resolved.data.brand,
        ...bundle,
      });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "Erro ao criar mapa demonstrativo." },
        { status: 500 },
      );
    }
  }

  return NextResponse.json({ error: "Ação não suportada." }, { status: 400 });
}
