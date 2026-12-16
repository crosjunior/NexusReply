import Link from "next/link";
import { Lock, Map } from "lucide-react";
import { PageHeader } from "@/components/ui/page";
import { getCrmContext } from "@/lib/crm/context";
import { isWorkspaceModuleEnabled } from "@/lib/workspace/features";
import { admin } from "@/lib/supabase/admin";
import { normalizeCompanySlug } from "@/lib/company/slug";
import { MapsAdminClient } from "@/components/maps/MapsAdminClient";
import type {
  MapFloorRow,
  MapRenderItem,
  MapUnitHistoryRow,
  MapUnitRow,
  MapUnitStatus,
  PolygonPoint,
} from "@/lib/maps/types";

export const dynamic = "force-dynamic";

export default async function MapsAdminPage() {
  const ctx = await getCrmContext();
  const moduleEnabled = await isWorkspaceModuleEnabled(ctx.workspaceId, "maps_and_plants");
  if (!moduleEnabled) {
    return (
      <div className="mx-auto max-w-3xl p-4 sm:p-8">
        <div className="card p-8 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-zinc-900">Módulo Mapa e Plantas desativado</h1>
          <p className="text-sm text-zinc-500">
            Este módulo não está habilitado para a sua empresa no momento. Nenhuma planta ou sincronização está em processamento.
          </p>
          {ctx.isSuperAdmin && (
            <div className="pt-2">
              <Link href="/app/admin/modules" className="btn-primary text-xs">
                Gerenciar módulos no Console Global
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }
  const db = admin();

  const [wsRes, floorsRes, unitsRes, historyRes] = await Promise.all([
    db.from("workspaces").select("slug, name, trade_name, settings").eq("id", ctx.workspaceId).maybeSingle(),
    db
      .from("map_floors")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .order("floor_order", { ascending: true })
      .order("name", { ascending: true }),
    db
      .from("map_units")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .order("code", { ascending: true })
      .limit(2000),
    db
      .from("map_unit_history")
      .select("*")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);

  const migrationReady = !floorsRes.error && !unitsRes.error;
  const wsData = wsRes.data as
    | { slug?: string | null; name?: string | null; trade_name?: string | null; settings?: Record<string, unknown> | null }
    | null;
  const publicSlug =
    wsData?.slug?.trim() ||
    normalizeCompanySlug(wsData?.trade_name || wsData?.name || ctx.workspaceName) ||
    "exemplo";

  const hasWebhookSecret = Boolean(
    wsData?.settings &&
      typeof wsData.settings.map_units_webhook_secret === "string" &&
      wsData.settings.map_units_webhook_secret.trim().length > 0,
  );

  const floors: MapFloorRow[] = ((floorsRes.data ?? []) as Array<Record<string, unknown>>).map((f) => ({
    id: String(f.id),
    workspace_id: String(f.workspace_id),
    slug: String(f.slug),
    name: String(f.name),
    floor_order: Number(f.floor_order ?? 0),
    svg_outline: typeof f.svg_outline === "string" ? f.svg_outline : null,
    hero_video_url: typeof f.hero_video_url === "string" ? f.hero_video_url : null,
    renders: Array.isArray(f.renders) ? (f.renders as MapRenderItem[]) : [],
    is_published: Boolean(f.is_published),
    created_at: String(f.created_at ?? ""),
    updated_at: String(f.updated_at ?? ""),
  }));

  const units: MapUnitRow[] = ((unitsRes.data ?? []) as Array<Record<string, unknown>>).map((u) => ({
    id: String(u.id),
    workspace_id: String(u.workspace_id),
    floor_id: String(u.floor_id),
    code: String(u.code),
    area_m2: u.area_m2 !== null && u.area_m2 !== undefined ? Number(u.area_m2) : null,
    suggested_segment: typeof u.suggested_segment === "string" ? u.suggested_segment : null,
    status: (u.status === "reserved" || u.status === "leased" ? u.status : "available") as MapUnitStatus,
    is_anchor: Boolean(u.is_anchor),
    polygon: Array.isArray(u.polygon) ? (u.polygon as PolygonPoint[]) : null,
    photos: Array.isArray(u.photos) ? (u.photos as string[]) : [],
    notes: typeof u.notes === "string" ? u.notes : null,
    updated_at: String(u.updated_at ?? ""),
  }));

  const history: MapUnitHistoryRow[] = ((historyRes.data ?? []) as Array<Record<string, unknown>>).map((h) => ({
    id: String(h.id),
    workspace_id: String(h.workspace_id),
    unit_id: String(h.unit_id),
    previous_status: typeof h.previous_status === "string" ? h.previous_status : null,
    new_status: typeof h.new_status === "string" ? h.new_status : null,
    previous_area: h.previous_area !== null && h.previous_area !== undefined ? Number(h.previous_area) : null,
    new_area: h.new_area !== null && h.new_area !== undefined ? Number(h.new_area) : null,
    changed_by: typeof h.changed_by === "string" ? h.changed_by : null,
    source: String(h.source ?? "manual"),
    notes: typeof h.notes === "string" ? h.notes : null,
    created_at: String(h.created_at ?? ""),
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Map}
        title="Mapa Interativo & Plantas"
        description="Gerencie pisos e unidades manualmente, atualize disponibilidade por planilha (XLSX/CSV), PDF ou URL com pré-visualização de diff e acompanhe o histórico."
        breadcrumb={[{ label: "IA e Automação" }, { label: "Mapa e Plantas" }]}
      />
      <MapsAdminClient
        workspaceId={ctx.workspaceId}
        publicSlug={publicSlug}
        canEdit={ctx.can("cms", "U")}
        canDelete={ctx.can("cms", "D")}
        migrationReady={migrationReady}
        hasWebhookSecret={hasWebhookSecret}
        initialFloors={floors}
        initialUnits={units}
        initialHistory={history}
      />
    </div>
  );
}
