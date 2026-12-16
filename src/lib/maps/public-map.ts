import "server-only";
import { admin } from "@/lib/supabase/admin";
import { resolveTenantBySlug } from "@/lib/company/tenant";
import { isWorkspaceModuleEnabled } from "@/lib/workspace/features";
import { SAMPLE_FLOORS, SAMPLE_RENDERS, SAMPLE_UNITS } from "./sample-map";
import type {
  MapRenderItem,
  MapUnitStatus,
  PolygonPoint,
  PublicMapFloor,
  PublicMapPayload,
  PublicMapUnit,
} from "./types";

function parsePolygon(raw: unknown): PolygonPoint[] | null {
  if (!Array.isArray(raw)) return null;
  const pts: PolygonPoint[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as { x?: unknown }).x === "number" &&
      typeof (item as { y?: unknown }).y === "number"
    ) {
      pts.push({ x: (item as { x: number }).x, y: (item as { y: number }).y });
    }
  }
  return pts.length >= 3 ? pts : null;
}

function parseRenders(raw: unknown): MapRenderItem[] {
  if (!Array.isArray(raw)) return [];
  const items: MapRenderItem[] = [];
  for (const r of raw) {
    if (typeof r === "string" && r.trim()) {
      items.push({ title: "Render", url: r.trim() });
    } else if (r && typeof r === "object") {
      const obj = r as { title?: unknown; url?: unknown; caption?: unknown };
      items.push({
        title: typeof obj.title === "string" && obj.title.trim() ? obj.title.trim() : "Render",
        url: typeof obj.url === "string" ? obj.url.trim() : "",
        ...(typeof obj.caption === "string" && obj.caption.trim() ? { caption: obj.caption.trim() } : {}),
      });
    }
  }
  return items;
}

function parsePhotos(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((p): p is string => typeof p === "string" && p.trim().length > 0);
}

/**
 * Carrega dados públicos de vitrine para `/mapa/[slug]`.
 * Expõe estritamente os campos de vitrine (nunca `notes`, nunca dados internos).
 * Se o workspace ainda não possuir unidades cadastradas/publicadas, retorna a planta
 * de exemplo com 20 unidades em 3 pisos claramente marcada `[EXEMPLO / PREENCHER]`.
 */
export async function getPublicMapPayload(slug: string): Promise<PublicMapPayload | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return null;

  const tenant = await resolveTenantBySlug(cleanSlug);
  const workspaceId = tenant?.workspaceId ?? null;
  const workspaceName = tenant?.companyName ?? "Vitrine Interativa [EXEMPLO / PREENCHER]";
  const primaryColor = tenant?.primaryColor || "#4f46e5";
  const logoUrl = tenant?.logoUrl ?? null;

  // Permite visualizar a rota de exemplo `/mapa/exemplo` mesmo sem tenant cadastrado
  if (!workspaceId && cleanSlug !== "exemplo" && cleanSlug !== "demo") {
    return null;
  }

  let publicKey: string | null = null;
  let whatsappNumber: string | null = null;
  let floors: PublicMapFloor[] = [];
  let units: PublicMapUnit[] = [];

  if (workspaceId) {
    const enabled = await isWorkspaceModuleEnabled(workspaceId, "maps_and_plants");
    if (!enabled) return null;
    const db = admin();
    const [keyRes, webchatRes, floorsRes] = await Promise.all([
      db
        .from("workspace_public_keys")
        .select("public_key")
        .eq("workspace_id", workspaceId)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle(),
      db
        .from("webchat_configs")
        .select("whatsapp_number")
        .eq("workspace_id", workspaceId)
        .maybeSingle(),
      db
        .from("map_floors")
        .select("id, slug, name, floor_order, svg_outline, hero_video_url, renders")
        .eq("workspace_id", workspaceId)
        .eq("is_published", true)
        .order("floor_order", { ascending: true })
        .order("name", { ascending: true }),
    ]);

    publicKey = keyRes.data?.public_key ? String(keyRes.data.public_key) : null;
    whatsappNumber = webchatRes.data?.whatsapp_number ? String(webchatRes.data.whatsapp_number) : null;

    if (!floorsRes.error && Array.isArray(floorsRes.data) && floorsRes.data.length > 0) {
      floors = floorsRes.data.map((f) => ({
        id: String(f.id),
        slug: String(f.slug),
        name: String(f.name),
        floor_order: Number(f.floor_order ?? 0),
        svg_outline: typeof f.svg_outline === "string" ? f.svg_outline : null,
        hero_video_url: typeof f.hero_video_url === "string" ? f.hero_video_url : null,
        renders: parseRenders(f.renders),
      }));

      const floorIds = floors.map((f) => f.id);
      // Seleciona ESTRITAMENTE os campos de vitrine (omite `notes`)
      const unitsRes = await db
        .from("map_units")
        .select("id, floor_id, code, area_m2, suggested_segment, status, is_anchor, polygon, photos, updated_at")
        .eq("workspace_id", workspaceId)
        .in("floor_id", floorIds)
        .order("code", { ascending: true })
        .limit(1000);

      if (!unitsRes.error && Array.isArray(unitsRes.data)) {
        units = unitsRes.data.map((u) => ({
          id: String(u.id),
          floor_id: String(u.floor_id),
          code: String(u.code),
          area_m2: u.area_m2 !== null && u.area_m2 !== undefined ? Number(u.area_m2) : null,
          suggested_segment: typeof u.suggested_segment === "string" ? u.suggested_segment : null,
          status: (u.status === "reserved" || u.status === "leased" ? u.status : "available") as MapUnitStatus,
          is_anchor: Boolean(u.is_anchor),
          polygon: parsePolygon(u.polygon),
          photos: parsePhotos(u.photos),
          updated_at: String(u.updated_at ?? ""),
        }));
      }
    }
  }

  const isSample = units.length === 0;
  const activeFloors = isSample ? SAMPLE_FLOORS : floors;
  const activeUnits = isSample ? SAMPLE_UNITS : units;

  const heroVideoUrl = activeFloors.find((f) => f.hero_video_url)?.hero_video_url ?? null;
  const allRenders = activeFloors.flatMap((f) => f.renders);
  const renders = allRenders.length > 0 ? allRenders : SAMPLE_RENDERS;

  return {
    slug: cleanSlug,
    workspaceName,
    primaryColor,
    logoUrl,
    publicKey,
    whatsappNumber,
    isSample,
    heroVideoUrl,
    renders,
    floors: activeFloors,
    units: activeUnits,
  };
}
