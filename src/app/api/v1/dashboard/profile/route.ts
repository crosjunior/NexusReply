import { NextRequest, NextResponse } from "next/server";
import { getSessionContext } from "@/lib/supabase/server";
import { getCrmContext } from "@/lib/crm/context";
import { resolveDashboardRole } from "@/lib/dashboard/roles";
import { loadProfileDashboardData } from "@/lib/dashboard/service";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/dashboard/profile
 * Endpoint ultraleve consumido pelo hook de Realtime para atualizar o painel sem reload de página.
 * Respeita estritamente a Matriz de Acesso e o isolamento do Executivo Comercial no servidor.
 */
export async function GET(req: NextRequest) {
  try {
    const session = await getSessionContext();
    if (!session) {
      return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
    }
    const ctx = await getCrmContext();
    const url = new URL(req.url);
    const previewRole = url.searchParams.get("previewRole");
    const monthRef = url.searchParams.get("monthRef");

    const { role } = resolveDashboardRole({
      rawAccessProfile: session.accessProfile,
      profile: ctx.profile,
      legacyRole: session.role,
      isSuperAdmin: ctx.isSuperAdmin,
      isReadOnlyGroupViewer: ctx.isReadOnlyGroupViewer,
      previewRole,
      settings: ctx.settings,
    });

    const scopeIds =
      ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];

    const data = await loadProfileDashboardData({
      workspaceIds: scopeIds,
      role,
      userId: ctx.userId,
      monthRef,
    });

    return NextResponse.json({ ok: true, data }, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (err) {
    console.error("[GET /api/v1/dashboard/profile]", err);
    return NextResponse.json(
      { ok: false, error: "Falha ao carregar dados do painel." },
      { status: 500 },
    );
  }
}
