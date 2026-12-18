export type MapNodeType =
  | "corridor"
  | "store"
  | "totem"
  | "qr_point"
  | "elevator"
  | "escalator"
  | "stairs"
  | "entrance";

export type EdgeTransitionType = "walk" | "elevator" | "escalator" | "stairs";

export type TotemStatus = "online" | "offline" | "maintenance";
export type TotemOrientation = "vertical" | "horizontal";
export type TotemIdleAnimation = "fade" | "slide" | "ken_burns" | "pulse" | "none";
export type TotemAdDisplayFormat =
  | "fullscreen_carousel"
  | "split_banner"
  | "sidebar_ticker"
  | "corner_card";

export const NODE_TYPE_META: Record<
  MapNodeType,
  { label: string; shortLabel: string; color: string; bg: string; icon: string }
> = {
  corridor: { label: "Corredor", shortLabel: "Corredor", color: "#64748b", bg: "#f1f5f9", icon: "•" },
  store: { label: "Loja", shortLabel: "Loja", color: "#0f172a", bg: "#e2e8f0", icon: "🛍️" },
  totem: { label: "Totem", shortLabel: "Totem", color: "#10b981", bg: "#d1fae5", icon: "🖥️" },
  qr_point: { label: "Ponto QR Code", shortLabel: "QR Point", color: "#0ea5e9", bg: "#e0f2fe", icon: "📱" },
  elevator: { label: "Elevador", shortLabel: "Elevador", color: "#8b5cf6", bg: "#ede9fe", icon: "🛗" },
  escalator: { label: "Escada Rolante", shortLabel: "Esc. Rolante", color: "#f59e0b", bg: "#fef3c7", icon: "↗️" },
  stairs: { label: "Escada", shortLabel: "Escada", color: "#ea580c", bg: "#ffedd5", icon: "🪜" },
  entrance: { label: "Entrada / Acesso", shortLabel: "Entrada", color: "#06b6d4", bg: "#cffafe", icon: "🚪" },
};

export interface FloorPlan3DGraph {
  nodes: Record<string, [number, number]>;
  edges: Array<[string, string]>;
}

export interface FloorPlan3DPoint {
  id: string;
  name: string;
  pt: [number, number];
}

export interface FloorPlan3DRectItem {
  name: string;
  code?: string;
  rect: [number, number, number, number];
}

export interface FloorPlan3DStoreGeom {
  slug?: string;
  name: string;
  code?: string;
  f?: number;
  cat?: string;
  kind?: "loja" | "quiosque" | "cinema" | "vago" | "serv";
  rect?: [number, number, number, number];
  door?: [number, number];
  h?: number;
  area?: number;
  tel?: string;
  wa?: string;
  dom?: string;
  banner?: string;
  page?: string;
  kws?: string[];
}

export interface FloorPlan3DData {
  box: [number, number, number, number];
  scale?: number;
  walls: Array<[number, number, number, number]>;
  cols: Array<[number, number, number]>;
  cinema?: FloorPlan3DRectItem[];
  kiosks?: FloorPlan3DRectItem[];
  graph?: FloorPlan3DGraph;
  points?: FloorPlan3DPoint[];
  stores?: FloorPlan3DStoreGeom[];
}

export interface WayfindingFloor {
  id: string;
  enterprise_id: string;
  name: string;
  level_order: number;
  svg_url: string;
  width_px: number;
  height_px: number;
  meters_per_px: number;
  is_active: boolean;
  plan_data?: FloorPlan3DData | null;
  source_file_url?: string | null;
  source_file_type?: "svg" | "pdf" | "image";
  source_page_number?: number | null;
  created_at?: string;
}

export interface WayfindingNode {
  id: string;
  enterprise_id: string;
  floor_id: string;
  node_type: MapNodeType;
  label: string;
  pos_x: number;
  pos_y: number;
  qr_slug: string | null;
  created_at?: string;
}

export interface WayfindingEdge {
  id: string;
  enterprise_id: string;
  from_node_id: string;
  to_node_id: string;
  distance_weight: number;
  is_accessible: boolean;
  is_bidirectional: boolean;
  transition_type: EdgeTransitionType;
  created_at?: string;
}

export interface WayfindingStore {
  id: string;
  enterprise_id: string;
  floor_id: string | null;
  node_id: string | null;
  name: string;
  category: string;
  search_tags: string[];
  unit_number: string | null;
  logo_url: string | null;
  storefront_image_url: string | null;
  description: string | null;
  opening_hours: string | null;
  whatsapp: string | null;
  phone?: string | null;
  website?: string | null;
  area_sqm?: number | null;
  map_rect?: [number, number, number, number] | null;
  map_door?: [number, number] | null;
  map_height?: number | null;
  store_kind?: "loja" | "quiosque" | "cinema" | "vago" | "serv";
  is_featured: boolean;
  is_active: boolean;
  created_at?: string;
}

export interface TotemAdScheduleSlot {
  id: string;
  title: string;
  advertiser_name?: string;
  media_url?: string;
  cta_label?: string | null;
  store_id?: string | null;
  days_of_week: number[]; // 0 = Dom .. 6 = Sáb
  start_time: string; // "HH:MM"
  end_time: string; // "HH:MM"
  start_date?: string | null; // "YYYY-MM-DD"
  end_date?: string | null; // "YYYY-MM-DD"
  duration_seconds?: number;
  active: boolean;
}

export interface TotemAdvertiserSlide {
  id?: string;
  advertiser_name: string;
  title: string;
  subtitle?: string;
  media_url: string;
  cta_label?: string;
  store_id?: string | null;
  duration_seconds?: number;
  is_highlight?: boolean;
  cms_item_id?: string | null;
}

export interface TotemHighlightItem {
  title: string;
  subtitle?: string;
  badge?: string;
  image_url?: string;
  store_id?: string | null;
}

export interface WayfindingTotem {
  id: string;
  enterprise_id: string;
  node_id: string | null;
  code: string;
  name: string;
  location_description: string | null;
  description: string | null;
  image_url?: string | null;
  active_date?: string | null;
  status: TotemStatus;
  orientation: TotemOrientation;
  idle_timeout_seconds: number;
  idle_animation: TotemIdleAnimation;
  idle_headline: string | null;
  idle_media_url: string | null;
  ads_enabled: boolean;
  ad_item_ids: string[];
  ad_advertisers: TotemAdvertiserSlide[];
  ad_schedule: TotemAdScheduleSlot[];
  ad_display_format: TotemAdDisplayFormat;
  ad_rotation_seconds: number;
  highlights: TotemHighlightItem[];
  last_heartbeat_at: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface EnterpriseBrandTheme {
  slug: string;
  enterpriseId: string;
  name: string;
  primaryColor: string;
  accentColor: string;
  logoUrl: string | null;
  whatsapp: string | null;
  openingHours: string | null;
  address: string | null;
  map3dUrl?: string | null;
}

export interface PublicWayfindingPayload {
  brand: EnterpriseBrandTheme;
  floors: WayfindingFloor[];
  nodes: WayfindingNode[];
  edges: WayfindingEdge[];
  stores: WayfindingStore[];
  totems: WayfindingTotem[];
  resolvedAds: TotemAdvertiserSlide[];
}

export interface RouteStep {
  index: number;
  floorId: string;
  floorName: string;
  nodeId: string;
  kind: "start" | "walk" | "turn_left" | "turn_right" | "transition" | "arrive";
  instruction: string;
  distanceMeters: number;
  transitionType?: EdgeTransitionType;
}

export interface RouteFloorSegment {
  floorId: string;
  floorName: string;
  levelOrder: number;
  nodeIds: string[];
  distanceMeters: number;
}

export interface RouteResult {
  found: boolean;
  nodeIds: string[];
  nodes: WayfindingNode[];
  edges: WayfindingEdge[];
  totalDistanceMeters: number;
  estimatedWalkSeconds: number;
  estimatedWalkLabel: string;
  steps: RouteStep[];
  floorSegments: RouteFloorSegment[];
  isAccessible: boolean;
  /** True quando requireAccessible=true falhou, mas existe rota sem filtro de acessibilidade. */
  nonAccessibleFallbackExists: boolean;
}

export interface GraphValidationIssue {
  id: string;
  severity: "error" | "warning";
  code:
    | "STORE_NO_NODE"
    | "STORE_UNREACHABLE"
    | "ORIGIN_ISOLATED"
    | "ORPHAN_NODE"
    | "NO_FLOOR_TRANSITION"
    | "NO_ACCESSIBLE_TRANSITION"
    | "MISSING_QR_SLUG"
    | "DUPLICATE_QR_SLUG";
  message: string;
  nodeId?: string;
  storeId?: string;
  floorId?: string;
}

export interface GraphValidationReport {
  valid: boolean;
  issues: GraphValidationIssue[];
  summary: {
    errors: number;
    warnings: number;
    totalNodes: number;
    totalEdges: number;
    totalStores: number;
    reachableStores: number;
    originCount: number;
  };
}
