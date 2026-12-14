export type MapUnitStatus = "available" | "reserved" | "leased";

export const MAP_UNIT_STATUS_LABELS: Record<MapUnitStatus, string> = {
  available: "Disponível",
  reserved: "Reservada",
  leased: "Locada",
};

export interface PolygonPoint {
  x: number;
  y: number;
}

export interface MapRenderItem {
  title: string;
  url: string;
  caption?: string;
}

export interface MapFloorRow {
  id: string;
  workspace_id: string;
  slug: string;
  name: string;
  floor_order: number;
  svg_outline: string | null;
  hero_video_url: string | null;
  renders: MapRenderItem[];
  is_published: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublicMapFloor {
  id: string;
  slug: string;
  name: string;
  floor_order: number;
  svg_outline: string | null;
  hero_video_url: string | null;
  renders: MapRenderItem[];
}

export interface MapUnitRow {
  id: string;
  workspace_id: string;
  floor_id: string;
  code: string;
  area_m2: number | null;
  suggested_segment: string | null;
  status: MapUnitStatus;
  is_anchor: boolean;
  polygon: PolygonPoint[] | null;
  photos: string[];
  notes: string | null;
  updated_at: string;
}

/** Apenas campos de vitrine expostos na rota pública `/mapa/[slug]` (sem `notes`). */
export interface PublicMapUnit {
  id: string;
  floor_id: string;
  code: string;
  area_m2: number | null;
  suggested_segment: string | null;
  status: MapUnitStatus;
  is_anchor: boolean;
  polygon: PolygonPoint[] | null;
  photos: string[];
  updated_at: string;
}

export interface MapUnitHistoryRow {
  id: string;
  workspace_id: string;
  unit_id: string;
  previous_status: string | null;
  new_status: string | null;
  previous_area: number | null;
  new_area: number | null;
  changed_by: string | null;
  source: string;
  notes: string | null;
  created_at: string;
}

export interface UnitImportRow {
  rowNumber: number;
  code: string;
  status?: MapUnitStatus;
  area_m2?: number | null;
  notes?: string | null;
  suggested_segment?: string | null;
}

export interface UnitImportValidationError {
  rowNumber: number;
  code?: string;
  message: string;
}

export interface UnitImportDiffItem {
  unitId: string;
  code: string;
  previousStatus: MapUnitStatus;
  newStatus: MapUnitStatus;
  previousArea: number | null;
  newArea: number | null;
  previousNotes: string | null;
  newNotes: string | null;
  changedFields: Array<"status" | "area_m2" | "notes">;
}

export interface UnitImportPreview {
  workspaceId: string;
  valid: boolean;
  canApply: boolean;
  totalParsed: number;
  changes: UnitImportDiffItem[];
  unchangedCount: number;
  errors: UnitImportValidationError[];
}

export interface PublicMapPayload {
  slug: string;
  workspaceName: string;
  primaryColor: string;
  logoUrl: string | null;
  publicKey: string | null;
  whatsappNumber: string | null;
  isSample: boolean;
  heroVideoUrl: string | null;
  renders: MapRenderItem[];
  floors: PublicMapFloor[];
  units: PublicMapUnit[];
}
