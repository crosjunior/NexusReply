import { findShortestPath, normalizeSearchText } from "./engine";
import type {
  FloorPlan3DData,
  FloorPlan3DPoint,
  FloorPlan3DRectItem,
  PublicWayfindingPayload,
  TotemAdScheduleSlot,
  TotemAdvertiserSlide,
  WayfindingFloor,
  WayfindingNode,
  WayfindingStore,
  WayfindingTotem,
} from "./types";

export const CATEGORY_COLORS: Record<string, string> = {
  Moda: "#6366f1",
  Esportes: "#10b981",
  "Eletrônicos": "#3b82f6",
  Casa: "#f59e0b",
  Beleza: "#ec4899",
  "Alimentação": "#ef4444",
  Lazer: "#8b5cf6",
  "Calçados": "#6366f1",
  "Serviços": "#0ea5e9",
  "Saúde": "#14b8a6",
  "Ótica": "#06b6d4",
  Infantil: "#f43f5e",
  "Acessórios": "#ec4899",
  Vago: "#cbd5e1",
};

export function resolveCategoryColor(category: string, kind?: string): string {
  if (kind === "vago") return "#cbd5e1";
  if (kind === "serv") return "#94a3b8";
  if (kind === "cinema") return "#7f1d1d";
  if (kind === "quiosque") return "#f59e0b";
  if (CATEGORY_COLORS[category]) return CATEGORY_COLORS[category];

  const norm = normalizeSearchText(category);
  if (/moda|vestu|roupa|calcad|tenis|feminin|masculin|infantil/.test(norm)) return "#6366f1";
  if (/esport|fitness|academ/.test(norm)) return "#10b981";
  if (/eletron|celul|inform|tech|game/.test(norm)) return "#3b82f6";
  if (/casa|decor|moveis|cama|utilid/.test(norm)) return "#f59e0b";
  if (/belez|perfum|cosmet|estet|salao|otica|joia|acessor/.test(norm)) return "#ec4899";
  if (/aliment|gastron|restaur|cafe|lanch|doc|chocol|sorvet|fast/.test(norm)) return "#ef4444";
  if (/lazer|cinem|park|brinq|entreten/.test(norm)) return "#8b5cf6";
  if (/saud|farmac|drog|clin|medic|odonto|escrit|corp/.test(norm)) return "#0ea5e9";
  return "#0ea5e9";
}

export function slugifyStore(name: string, fallbackId: string): string {
  const s = normalizeSearchText(name)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || fallbackId;
}

export interface NormalizedFloor3D {
  id: string;
  name: string;
  levelOrder: number;
  imageUrl: string;
  box: [number, number, number, number];
  scale: number;
  metersPerUnit: number;
  walls: Array<[number, number, number, number]>;
  cols: Array<[number, number, number]>;
  cinema: FloorPlan3DRectItem[];
  kiosks: FloorPlan3DRectItem[];
  graph: { nodes: Record<string, [number, number]>; edges: Array<[string, string]> };
  points: FloorPlan3DPoint[];
  has3DPlan: boolean;
  defaultFocus: [number, number];
  sourceFloor: WayfindingFloor;
}

export interface NormalizedStore3D {
  id: string;
  slug: string;
  name: string;
  unitCode: string;
  category: string;
  floorId: string;
  floorName: string;
  levelOrder: number;
  kind: "loja" | "quiosque" | "cinema" | "vago" | "serv";
  rect: [number, number, number, number] | null;
  door: [number, number] | null;
  height: number;
  nodeId: string | null;
  has3D: boolean;
  areaSqm: number | null;
  phone: string | null;
  whatsapp: string | null;
  website: string | null;
  openingHours: string | null;
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  keywords: string[];
  searchHaystack: string;
  isFeatured: boolean;
  sourceStore: WayfindingStore;
}

export interface NormalizedOrigin3D {
  id: string;
  label: string;
  floorId: string;
  floorName: string;
  levelOrder: number;
  pt: [number, number];
  nodeId: string | null;
  qrSlug: string | null;
  kind: "point" | "totem" | "store" | "entrance";
  totemId?: string | null;
}

export interface Normalized3DModel {
  floors: NormalizedFloor3D[];
  stores: NormalizedStore3D[];
  origins: NormalizedOrigin3D[];
  defaultFloorId: string;
}

export interface Route3DResult {
  found: boolean;
  origin: NormalizedOrigin3D;
  destination: NormalizedStore3D;
  floorId: string;
  floorName: string;
  waypointsByFloor: Record<string, Array<[number, number]>>;
  activeWaypoints: Array<[number, number]>;
  distanceMeters: number;
  walkMinutes: number;
  steps: string[];
  isAccessible: boolean;
  nonAccessibleFallbackExists: boolean;
}

/**
 * Converte `PublicWayfindingPayload` em um modelo 3D multi-andar unificado.
 * Suporta tanto plantas arquitetônicas com `plan_data` (como Praiamar 2º Piso)
 * quanto plantas SVG/PDF cadastradas no CMS com nós/arestas ou layout automático de lojas do banco.
 */
export function buildNormalized3DModel(payload: PublicWayfindingPayload): Normalized3DModel {
  const rawFloors = [...payload.floors].sort((a, b) => a.level_order - b.level_order);

  // Se o empreendimento ainda não tiver nenhum piso cadastrado no banco, cria um piso virtual
  // para renderizar as lojas do empreendimento em 3D imediatamente.
  const effectiveFloors: WayfindingFloor[] =
    rawFloors.length > 0
      ? rawFloors
      : [
          {
            id: "virtual-piso-1",
            enterprise_id: payload.brand.enterpriseId,
            name: "Piso Principal",
            level_order: 1,
            svg_url: "",
            width_px: 1200,
            height_px: 700,
            meters_per_px: 0.08,
            is_active: true,
            plan_data: null,
          },
        ];

  const floorById = new Map<string, WayfindingFloor>();
  effectiveFloors.forEach((f) => floorById.set(f.id, f));

  const nodeById = new Map<string, WayfindingNode>();
  payload.nodes.forEach((n) => nodeById.set(n.id, n));

  const nodesByFloor = new Map<string, WayfindingNode[]>();
  for (const n of payload.nodes) {
    const arr = nodesByFloor.get(n.floor_id) ?? [];
    arr.push(n);
    nodesByFloor.set(n.floor_id, arr);
  }

  const storesByFloor = new Map<string, WayfindingStore[]>();
  for (const st of payload.stores) {
    if (!st.is_active) continue;
    const flId = st.floor_id && floorById.has(st.floor_id) ? st.floor_id : effectiveFloors[0].id;
    const arr = storesByFloor.get(flId) ?? [];
    arr.push(st);
    storesByFloor.set(flId, arr);
  }

  const normalizedFloors: NormalizedFloor3D[] = [];
  const syntheticRectByStoreId = new Map<
    string,
    { rect: [number, number, number, number]; door: [number, number]; floorId: string }
  >();

  for (const fl of effectiveFloors) {
    const pd: FloorPlan3DData | null = fl.plan_data ?? null;
    const flNodes = nodesByFloor.get(fl.id) ?? [];
    const flStores = storesByFloor.get(fl.id) ?? [];

    if (pd && pd.box && pd.box.length === 4) {
      const scale = pd.scale && pd.scale > 0 ? pd.scale : 1 / 6.35;
      const [bx0, by0, bx1, by1] = pd.box;
      const cx = (bx0 + bx1) / 2;
      const cy = (by0 + by1) / 2;
      // Foco padrão: centro dos nós do grafo se existir, senão centro do box
      const gPts = Object.values(pd.graph?.nodes ?? {});
      const focusPt: [number, number] =
        gPts.length > 0
          ? [
              gPts.reduce((acc, p) => acc + p[0], 0) / gPts.length,
              gPts.reduce((acc, p) => acc + p[1], 0) / gPts.length,
            ]
          : [cx, cy];

      // Combina pontos do plan_data + totens/entradas do banco neste piso
      const mergedPoints: FloorPlan3DPoint[] = [...(pd.points ?? [])];
      const existingPtNames = new Set(mergedPoints.map((p) => normalizeSearchText(p.name)));
      for (const n of flNodes) {
        if (
          (n.node_type === "totem" || n.node_type === "qr_point" || n.node_type === "entrance") &&
          !existingPtNames.has(normalizeSearchText(n.label))
        ) {
          mergedPoints.push({
            id: n.qr_slug || n.id,
            name: n.label,
            pt: [n.pos_x, n.pos_y],
          });
        }
      }

      normalizedFloors.push({
        id: fl.id,
        name: fl.name,
        levelOrder: fl.level_order,
        imageUrl: fl.svg_url || "",
        box: pd.box,
        scale,
        metersPerUnit: scale,
        walls: pd.walls ?? [],
        cols: pd.cols ?? [],
        cinema: pd.cinema ?? [],
        kiosks: pd.kiosks ?? [],
        graph: pd.graph ?? { nodes: {}, edges: [] },
        points: mergedPoints,
        has3DPlan: true,
        defaultFocus: focusPt,
        sourceFloor: fl,
      });
      continue;
    }

    // Piso dinâmico vindo do banco (SVG / PDF / Imagem ou piso virtual com lojas do CMS)
    const w = Math.max(400, fl.width_px || 1000);
    const h = Math.max(300, fl.height_px || 650);
    const box: [number, number, number, number] = [0, 0, w, h];
    // Normaliza o mundo 3D para ~320 unidades de largura (mesma ergonomia de câmera do Praiamar)
    const scale = 320 / w;
    const metersPerUnit = fl.meters_per_px > 0 ? fl.meters_per_px : 0.08;

    const gNodes: Record<string, [number, number]> = {};
    const gEdges: Array<[string, string]> = [];
    const points: FloorPlan3DPoint[] = [];

    if (flNodes.length > 0) {
      for (const n of flNodes) {
        gNodes[n.id] = [n.pos_x, n.pos_y];
        if (
          n.node_type === "totem" ||
          n.node_type === "qr_point" ||
          n.node_type === "entrance" ||
          n.node_type === "elevator" ||
          n.node_type === "escalator"
        ) {
          points.push({
            id: n.qr_slug || n.id,
            name: n.label,
            pt: [n.pos_x, n.pos_y],
          });
        }
      }
      for (const e of payload.edges) {
        if (gNodes[e.from_node_id] && gNodes[e.to_node_id]) {
          gEdges.push([e.from_node_id, e.to_node_id]);
        }
      }
    }

    // Para lojas vinculadas a nós neste piso, cria blocos 3D centrados no nó
    const halfW = Math.max(26, w * 0.036);
    const halfH = Math.max(22, h * 0.045);
    const unplacedStores: WayfindingStore[] = [];

    for (const st of flStores) {
      if (st.map_rect) {
        syntheticRectByStoreId.set(st.id, {
          rect: st.map_rect,
          door: st.map_door ?? [(st.map_rect[0] + st.map_rect[2]) / 2, (st.map_rect[1] + st.map_rect[3]) / 2],
          floorId: fl.id,
        });
      } else if (st.node_id && nodeById.has(st.node_id) && nodeById.get(st.node_id)!.floor_id === fl.id) {
        const nd = nodeById.get(st.node_id)!;
        syntheticRectByStoreId.set(st.id, {
          rect: [nd.pos_x - halfW, nd.pos_y - halfH, nd.pos_x + halfW, nd.pos_y + halfH],
          door: [nd.pos_x, nd.pos_y],
          floorId: fl.id,
        });
      } else {
        unplacedStores.push(st);
      }
    }

    // Se o piso tem planta baixa (ou é o único piso do empreendimento) e tem lojas sem coordenadas ainda,
    // organiza as lojas em uma galeria 3D limpa (fileira norte e sul) com corredor central navegável,
    // somente quando não há outro piso com `plan_data` detalhado já cobrindo o mapa.
    const hasAnyPlanDataFloor = effectiveFloors.some((f) => Boolean(f.plan_data));
    const shouldAutoLayout =
      unplacedStores.length > 0 &&
      (Boolean(fl.svg_url) || !hasAnyPlanDataFloor) &&
      flNodes.length === 0;

    const autoWalls: Array<[number, number, number, number]> = [];
    if (shouldAutoLayout) {
      const marginX = w * 0.08;
      const usableW = w - marginX * 2;
      const topCount = Math.ceil(unplacedStores.length / 2);
      const botCount = unplacedStores.length - topCount;
      const maxCols = Math.max(1, Math.min(12, Math.max(topCount, botCount)));
      const rowsTop = Math.ceil(topCount / maxCols);
      const rowsBot = Math.ceil(botCount / maxCols);

      const corridorY = h * 0.5;
      const cellW = usableW / maxCols;
      const storeW = Math.max(24, cellW * 0.84);
      const topBandH = h * 0.34;
      const botBandH = h * 0.34;
      const storeHTop = Math.max(24, (topBandH / Math.max(1, rowsTop)) * 0.78);
      const storeHBot = Math.max(24, (botBandH / Math.max(1, rowsBot)) * 0.78);

      // Corredor central horizontal
      const spineCount = Math.max(4, maxCols + 1);
      for (let i = 0; i < spineCount; i++) {
        const x = marginX + (usableW * i) / (spineCount - 1);
        gNodes[`sp_${i}`] = [x, corridorY];
        if (i > 0) gEdges.push([`sp_${i - 1}`, `sp_${i}`]);
      }

      if (points.length === 0) {
        points.push(
          { id: `${fl.id}-entrada-principal`, name: "Entrada Principal", pt: [marginX, corridorY] },
          { id: `${fl.id}-praca-central`, name: "Praça Central", pt: [w / 2, corridorY] },
          { id: `${fl.id}-entrada-leste`, name: "Acesso Leste", pt: [w - marginX, corridorY] },
        );
      }

      // Paredes externas do prédio
      autoWalls.push(
        [marginX * 0.6, h * 0.08, w - marginX * 0.6, h * 0.08],
        [w - marginX * 0.6, h * 0.08, w - marginX * 0.6, h * 0.92],
        [w - marginX * 0.6, h * 0.92, marginX * 0.6, h * 0.92],
        [marginX * 0.6, h * 0.92, marginX * 0.6, h * 0.08],
      );

      unplacedStores.forEach((st, idx) => {
        const isTop = idx < topCount;
        const localIdx = isTop ? idx : idx - topCount;
        const col = localIdx % maxCols;
        const row = Math.floor(localIdx / maxCols);
        const cx = marginX + col * cellW + cellW / 2;

        if (isTop) {
          const cy = h * 0.12 + row * (topBandH / Math.max(1, rowsTop)) + storeHTop / 2;
          const rect: [number, number, number, number] = [
            cx - storeW / 2,
            cy - storeHTop / 2,
            cx + storeW / 2,
            cy + storeHTop / 2,
          ];
          const door: [number, number] = [cx, Math.min(corridorY - 12, rect[3] + 8)];
          syntheticRectByStoreId.set(st.id, { rect, door, floorId: fl.id });
        } else {
          const cy = h * 0.56 + row * (botBandH / Math.max(1, rowsBot)) + storeHBot / 2;
          const rect: [number, number, number, number] = [
            cx - storeW / 2,
            cy - storeHBot / 2,
            cx + storeW / 2,
            cy + storeHBot / 2,
          ];
          const door: [number, number] = [cx, Math.max(corridorY + 12, rect[1] - 8)];
          syntheticRectByStoreId.set(st.id, { rect, door, floorId: fl.id });
        }
      });
    }

    const has3D =
      Boolean(fl.svg_url) ||
      flNodes.length > 0 ||
      shouldAutoLayout ||
      flStores.some((s) => syntheticRectByStoreId.has(s.id));

    normalizedFloors.push({
      id: fl.id,
      name: fl.name,
      levelOrder: fl.level_order,
      imageUrl: fl.svg_url || "",
      box,
      scale,
      metersPerUnit,
      walls: autoWalls,
      cols: [],
      cinema: [],
      kiosks: [],
      graph: { nodes: gNodes, edges: gEdges },
      points,
      has3DPlan: has3D,
      defaultFocus: [w / 2, h / 2],
      sourceFloor: fl,
    });
  }

  const normFloorById = new Map(normalizedFloors.map((f) => [f.id, f]));

  // Normaliza todas as lojas
  const usedSlugs = new Set<string>();
  const normalizedStores: NormalizedStore3D[] = [];

  for (const st of payload.stores) {
    if (!st.is_active) continue;
    const floorId = st.floor_id && normFloorById.has(st.floor_id) ? st.floor_id : normalizedFloors[0].id;
    const fl = normFloorById.get(floorId)!;

    let slug = slugifyStore(st.name, st.id);
    if (usedSlugs.has(slug)) {
      slug = `${slug}-${st.id.slice(0, 6)}`;
    }
    usedSlugs.add(slug);

    const synth = syntheticRectByStoreId.get(st.id);
    const rect = st.map_rect ?? synth?.rect ?? null;
    const door = st.map_door ?? synth?.door ?? null;
    const kind = st.store_kind ?? "loja";
    const height =
      st.map_height != null && st.map_height > 0
        ? st.map_height
        : kind === "quiosque"
          ? 2.4
          : kind === "cinema"
            ? 7.5
            : 3.4;

    const has3D = Boolean((rect || kind === "cinema") && door && fl.has3DPlan);
    const keywords = Array.from(new Set(st.search_tags ?? []));
    const searchHaystack = normalizeSearchText(
      [
        st.name,
        st.category,
        st.unit_number ?? "",
        fl.name,
        st.description ?? "",
        ...keywords,
      ].join(" "),
    );

    normalizedStores.push({
      id: st.id,
      slug,
      name: st.name,
      unitCode: st.unit_number ?? "",
      category: st.category || "Geral",
      floorId: fl.id,
      floorName: fl.name,
      levelOrder: fl.levelOrder,
      kind,
      rect,
      door,
      height,
      nodeId: st.node_id,
      has3D,
      areaSqm: st.area_sqm ?? null,
      phone: st.phone ?? null,
      whatsapp: st.whatsapp ?? null,
      website: st.website ?? null,
      openingHours: st.opening_hours ?? null,
      description: st.description ?? null,
      logoUrl: st.logo_url ?? null,
      bannerUrl: st.storefront_image_url ?? null,
      keywords,
      searchHaystack,
      isFeatured: st.is_featured,
      sourceStore: st,
    });
  }

  // Também garante que lojas definidas em `plan_data.stores` (modelo 3D) que ainda não existam em `payload.stores`
  // sejam renderizadas e pesquisáveis automaticamente
  const existingKeys = new Set(
    normalizedStores.map((s) => `${s.floorId}:${normalizeSearchText(s.name)}:${s.unitCode}`),
  );
  for (const fl of normalizedFloors) {
    const planStores = fl.sourceFloor.plan_data?.stores ?? [];
    for (let idx = 0; idx < planStores.length; idx++) {
      const pl = planStores[idx];
      const name = String(pl.name ?? "").trim();
      if (!name) continue;
      const unitCode = String(pl.code ?? "").trim();
      const dedupKey = `${fl.id}:${normalizeSearchText(name)}:${unitCode}`;
      if (existingKeys.has(dedupKey)) continue;
      existingKeys.add(dedupKey);

      const id = `plan-${fl.id}-${pl.slug || idx}`;
      let slug = pl.slug ? slugifyStore(pl.slug, id) : slugifyStore(name, id);
      if (usedSlugs.has(slug)) slug = `${slug}-${idx}`;
      usedSlugs.add(slug);

      const kind = pl.kind ?? "loja";
      const rect = pl.rect ?? null;
      const door = pl.door ?? null;
      const height = pl.h ?? (kind === "quiosque" ? 2.4 : kind === "cinema" ? 7.5 : 3.4);
      const category = pl.cat || "Geral";
      const keywords = Array.isArray(pl.kws) ? pl.kws : [];
      const searchHaystack = normalizeSearchText([name, category, unitCode, fl.name, ...keywords].join(" "));

      normalizedStores.push({
        id,
        slug,
        name,
        unitCode,
        category,
        floorId: fl.id,
        floorName: fl.name,
        levelOrder: fl.levelOrder,
        kind,
        rect,
        door,
        height,
        nodeId: null,
        has3D: Boolean((rect || kind === "cinema") && door && fl.has3DPlan),
        areaSqm: pl.area ?? null,
        phone: pl.tel ?? null,
        whatsapp: pl.wa ?? null,
        website: pl.page || (pl.dom ? `https://${pl.dom}` : null),
        openingHours: null,
        description: null,
        logoUrl: null,
        bannerUrl: pl.banner ?? null,
        keywords,
        searchHaystack,
        isFeatured: false,
        sourceStore: {
          id,
          enterprise_id: fl.sourceFloor.enterprise_id || payload.brand.enterpriseId,
          floor_id: fl.id,
          node_id: null,
          name,
          category,
          search_tags: keywords,
          unit_number: unitCode || null,
          logo_url: null,
          storefront_image_url: pl.banner ?? null,
          description: null,
          opening_hours: null,
          whatsapp: pl.wa ?? null,
          phone: pl.tel ?? null,
          website: pl.page || (pl.dom ? `https://${pl.dom}` : null),
          area_sqm: pl.area ?? null,
          map_rect: rect,
          map_door: door,
          map_height: height,
          store_kind: kind,
          is_featured: false,
          is_active: true,
        },
      });
    }
  }

  // Normaliza pontos de origem (totens + pontos de referência + entradas)
  const origins: NormalizedOrigin3D[] = [];
  const seenOriginId = new Set<string>();

  for (const totem of payload.totems) {
    const nd = totem.node_id ? nodeById.get(totem.node_id) : null;
    const fl =
      (nd ? normFloorById.get(nd.floor_id) : null) ??
      normalizedFloors.find((f) => f.has3DPlan) ??
      normalizedFloors[0];
    const fallbackPt = fl.points[0]?.pt ?? fl.defaultFocus;
    const pt: [number, number] = nd ? [nd.pos_x, nd.pos_y] : fallbackPt;
    const originKey = nd?.qr_slug || totem.code || totem.id;
    if (seenOriginId.has(originKey)) continue;
    seenOriginId.add(originKey);
    origins.push({
      id: originKey,
      label: totem.name,
      floorId: fl.id,
      floorName: fl.name,
      levelOrder: fl.levelOrder,
      pt,
      nodeId: nd?.id ?? null,
      qrSlug: nd?.qr_slug ?? totem.code,
      kind: "totem",
      totemId: totem.id,
    });
  }

  for (const fl of normalizedFloors) {
    for (const pt of fl.points) {
      if (seenOriginId.has(pt.id)) continue;
      seenOriginId.add(pt.id);
      origins.push({
        id: pt.id,
        label: pt.name,
        floorId: fl.id,
        floorName: fl.name,
        levelOrder: fl.levelOrder,
        pt: pt.pt,
        nodeId: nodeById.has(pt.id) ? pt.id : null,
        qrSlug: pt.id,
        kind: "point",
      });
    }
  }

  // Piso inicial padrão: prioriza o piso com `plan_data` 3D (ex: 2º Piso no Praiamar), senão o primeiro piso 3D
  const defaultFloor =
    normalizedFloors.find((f) => Boolean(f.sourceFloor.plan_data)) ??
    normalizedFloors.find((f) => f.has3DPlan) ??
    normalizedFloors[0];

  return {
    floors: normalizedFloors,
    stores: normalizedStores,
    origins,
    defaultFloorId: defaultFloor.id,
  };
}

/** Algoritmo fiel ao `Wh(start, end)` do Mapa3D-Praiamar: projeta origem/destino na aresta de corredor mais próxima e roda Dijkstra. */
export function shortestCorridorPath(
  graph: { nodes: Record<string, [number, number]>; edges: Array<[string, string]> },
  start: [number, number],
  end: [number, number],
): Array<[number, number]> {
  const edgeKeys = graph.edges;
  if (!edgeKeys.length || Object.keys(graph.nodes).length < 2) {
    return [start, end];
  }

  const nodes: Record<string, [number, number]> = { ...graph.nodes };
  const edges: Array<[string, string]> = edgeKeys.map((e) => [e[0], e[1]]);
  const dist2d = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  const attach = (key: string, pt: [number, number]) => {
    let best: { d: number; q: [number, number]; idx: number; edge: [string, string] } | null = null;
    edges.forEach((edge, idx) => {
      const p = nodes[edge[0]];
      const d = nodes[edge[1]];
      if (!p || !d) return;
      const vx = d[0] - p[0];
      const vy = d[1] - p[1];
      const denom = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((pt[0] - p[0]) * vx + (pt[1] - p[1]) * vy) / denom));
      const q: [number, number] = [p[0] + vx * t, p[1] + vy * t];
      const dist = dist2d(q, pt);
      if (!best || dist < best.d) {
        best = { d: dist, q, idx, edge };
      }
    });
    if (!best) return;
    const b = best as { d: number; q: [number, number]; idx: number; edge: [string, string] };
    nodes[`${key}q`] = b.q;
    nodes[key] = pt;
    edges.splice(b.idx, 1, [b.edge[0], `${key}q`], [`${key}q`, b.edge[1]]);
    edges.push([`${key}q`, key]);
  };

  attach("A", start);
  attach("B", end);

  const adj: Record<string, Array<[string, number]>> = {};
  for (const [u, v] of edges) {
    if (!nodes[u] || !nodes[v]) continue;
    const w = dist2d(nodes[u], nodes[v]);
    (adj[u] = adj[u] || []).push([v, w]);
    (adj[v] = adj[v] || []).push([u, w]);
  }

  const dMap: Record<string, number> = { A: 0 };
  const prev: Record<string, string> = {};
  const visited = new Set<string>();

  for (;;) {
    let u: string | null = null;
    for (const k in dMap) {
      if (!visited.has(k) && (u === null || dMap[k] < dMap[u])) {
        u = k;
      }
    }
    if (u === null || u === "B") break;
    visited.add(u);
    for (const [v, w] of adj[u] ?? []) {
      const alt = dMap[u] + w;
      if (dMap[v] === undefined || alt < dMap[v]) {
        dMap[v] = alt;
        prev[v] = u;
      }
    }
  }

  const path: Array<[number, number]> = [];
  for (let cur: string | undefined = "B"; cur; cur = prev[cur]) {
    if (nodes[cur]) path.unshift(nodes[cur]);
    if (cur === "A") break;
  }
  return path.length >= 2 ? path : [start, end];
}

/** Gera instruções passo a passo em Português com pontos de referência próximos (fiel ao `A_()`). */
export function buildTurnByTurnInstructions(
  pts: Array<[number, number]>,
  destName: string,
  destId: string,
  nearbyStores: NormalizedStore3D[],
  metersPerUnit: number,
): string[] {
  const steps: string[] = [];
  const nearestLandmark = (pt: [number, number]): NormalizedStore3D | null => {
    let best: NormalizedStore3D | null = null;
    let bestD = 95;
    for (const st of nearbyStores) {
      if (!st.door || st.id === destId || st.kind === "serv" || st.kind === "vago") continue;
      const d = Math.hypot(st.door[0] - pt[0], st.door[1] - pt[1]);
      if (d < bestD) {
        bestD = d;
        best = st;
      }
    }
    return best;
  };

  interface Seg {
    a: number;
    L: number;
    p: [number, number];
  }
  const raw: Seg[] = [];
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    const dy = pts[i][1] - pts[i - 1][1];
    const len = Math.hypot(dx, dy);
    if (len < 1.5) continue;
    raw.push({ a: Math.atan2(dy, dx), L: len, p: pts[i] });
  }

  const merged: Seg[] = [];
  for (const seg of raw) {
    const last = merged[merged.length - 1];
    if (last) {
      let diff = seg.a - last.a;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      if (Math.abs(diff) < 0.4) {
        last.L += seg.L;
        last.p = seg.p;
        continue;
      }
    }
    merged.push({ ...seg });
  }

  merged.forEach((seg, idx) => {
    let action: string;
    if (idx === 0) {
      action = "Siga em frente";
    } else {
      let diff = seg.a - merged[idx - 1].a;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      action =
        Math.abs(diff) > 2.2
          ? "Faça o retorno"
          : diff > 0
            ? "Vire à direita"
            : "Vire à esquerda";
    }
    const meters = Math.max(5, Math.round((seg.L * metersPerUnit) / 5) * 5);
    const landmark = idx < merged.length - 1 ? nearestLandmark(seg.p) : null;
    steps.push(`${action} por ${meters} m${landmark ? ` · próximo à ${landmark.name}` : ""}`);
  });

  steps.push(`Você chegou: ${destName}`);
  return steps;
}

/** Calcula a rota 3D entre qualquer origem e loja destino (grafo multi-andar do banco OU corredor 3D). */
export function compute3DRoute(
  payload: PublicWayfindingPayload,
  model: Normalized3DModel,
  origin: NormalizedOrigin3D,
  destination: NormalizedStore3D,
  options?: { requireAccessible?: boolean },
): Route3DResult {
  const destFloor = model.floors.find((f) => f.id === destination.floorId);
  if (!destFloor || !destination.has3D || !destination.door) {
    return {
      found: false,
      origin,
      destination,
      floorId: destination.floorId,
      floorName: destination.floorName,
      waypointsByFloor: {},
      activeWaypoints: [],
      distanceMeters: 0,
      walkMinutes: 0,
      steps: [],
      isAccessible: Boolean(options?.requireAccessible),
      nonAccessibleFallbackExists: false,
    };
  }

  // 1) Se ambos possuem nós no grafo relacional do banco (com suporte a multi-andar e acessibilidade)
  if (origin.nodeId && destination.nodeId && payload.edges.length > 0) {
    const dbRoute = findShortestPath(
      {
        floors: payload.floors,
        nodes: payload.nodes,
        edges: payload.edges,
        stores: payload.stores,
      },
      origin.nodeId,
      destination.nodeId,
      {
        requireAccessible: options?.requireAccessible,
        destinationName: destination.name,
      },
    );

    if (dbRoute.found) {
      const waypointsByFloor: Record<string, Array<[number, number]>> = {};
      for (const nd of dbRoute.nodes) {
        if (!waypointsByFloor[nd.floor_id]) waypointsByFloor[nd.floor_id] = [];
        waypointsByFloor[nd.floor_id].push([nd.pos_x, nd.pos_y]);
      }
      const activePts = waypointsByFloor[destFloor.id] ?? waypointsByFloor[origin.floorId] ?? [];
      return {
        found: true,
        origin,
        destination,
        floorId: destFloor.id,
        floorName: destFloor.name,
        waypointsByFloor,
        activeWaypoints: activePts,
        distanceMeters: dbRoute.totalDistanceMeters,
        walkMinutes: Math.max(1, Math.round(dbRoute.estimatedWalkSeconds / 60)),
        steps: dbRoute.steps.map((s) => s.instruction),
        isAccessible: dbRoute.isAccessible,
        nonAccessibleFallbackExists: false,
      };
    }

    if (options?.requireAccessible && dbRoute.nonAccessibleFallbackExists) {
      return {
        found: false,
        origin,
        destination,
        floorId: destFloor.id,
        floorName: destFloor.name,
        waypointsByFloor: {},
        activeWaypoints: [],
        distanceMeters: 0,
        walkMinutes: 0,
        steps: [],
        isAccessible: true,
        nonAccessibleFallbackExists: true,
      };
    }
  }

  // 2) Roteamento pelo grafo de corredores 3D do piso de destino (fiel ao Mapa3D-Praiamar)
  const crossFloor = origin.floorId !== destFloor.id;
  let startPt = origin.pt;
  if (crossFloor) {
    const arrivalPt =
      destFloor.points.find((p) => /escada|elevador/i.test(p.id) || /escada|elevador/i.test(p.name))
        ?.pt ??
      destFloor.points[0]?.pt ??
      destFloor.defaultFocus;
    startPt = arrivalPt;
  }

  const pts = shortestCorridorPath(destFloor.graph, startPt, destination.door);
  if (destination.rect) {
    const center: [number, number] = [
      (destination.rect[0] + destination.rect[2]) / 2,
      (destination.rect[1] + destination.rect[3]) / 2,
    ];
    if (Math.hypot(center[0] - destination.door[0], center[1] - destination.door[1]) > 2) {
      pts.push(center);
    }
  }

  let rawLen = 0;
  for (let i = 1; i < pts.length; i++) {
    rawLen += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  const distanceMeters = Math.round(rawLen * destFloor.metersPerUnit * 10) / 10;
  const floorStores = model.stores.filter((s) => s.floorId === destFloor.id);
  const steps = buildTurnByTurnInstructions(
    pts,
    destination.name,
    destination.id,
    floorStores,
    destFloor.metersPerUnit,
  );
  if (crossFloor) {
    const transport = options?.requireAccessible ? "o elevador" : "as escadas rolantes ou o elevador";
    steps.unshift(`Pegue ${transport} do ${origin.floorName} até o ${destFloor.name}`);
  }
  const walkMinutes = Math.max(1, Math.round(distanceMeters / 70 + (crossFloor ? 1 : 0)));

  return {
    found: true,
    origin,
    destination,
    floorId: destFloor.id,
    floorName: destFloor.name,
    waypointsByFloor: { [destFloor.id]: pts },
    activeWaypoints: pts,
    distanceMeters,
    walkMinutes,
    steps,
    isAccessible: true,
    nonAccessibleFallbackExists: false,
  };
}

/** Resolve quais anúncios devem ser exibidos agora no Totem considerando `ad_schedule` + `ad_advertisers` + CMS ads. */
export function resolveActiveTotemSlides(
  totem: WayfindingTotem | null,
  cmsAds: TotemAdvertiserSlide[],
  nowDate = new Date(),
): TotemAdvertiserSlide[] {
  if (!totem || !totem.ads_enabled) return [];

  const slides: TotemAdvertiserSlide[] = [];
  const day = nowDate.getDay(); // 0..6
  const hhmm = `${String(nowDate.getHours()).padStart(2, "0")}:${String(nowDate.getMinutes()).padStart(2, "0")}`;
  const ymd = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, "0")}-${String(nowDate.getDate()).padStart(2, "0")}`;

  const isSlotActiveNow = (slot: TotemAdScheduleSlot): boolean => {
    if (!slot.active) return false;
    if (Array.isArray(slot.days_of_week) && slot.days_of_week.length > 0 && !slot.days_of_week.includes(day)) {
      return false;
    }
    if (slot.start_date && ymd < slot.start_date) return false;
    if (slot.end_date && ymd > slot.end_date) return false;
    if (slot.start_time && hhmm < slot.start_time) return false;
    if (slot.end_time && hhmm > slot.end_time) return false;
    return true;
  };

  // 1. Programação agendada (`ad_schedule`) ativa no horário/dia atual
  for (const slot of totem.ad_schedule ?? []) {
    if (isSlotActiveNow(slot) && slot.media_url) {
      slides.push({
        id: slot.id,
        advertiser_name: slot.advertiser_name || "Programação",
        title: slot.title,
        media_url: slot.media_url,
        duration_seconds: slot.duration_seconds || totem.ad_rotation_seconds || 10,
      });
    }
  }

  // 2. Anunciantes manuais do totem
  for (const ad of totem.ad_advertisers ?? []) {
    if (ad.media_url) slides.push(ad);
  }

  // 3. Anúncios selecionados do CMS
  if (totem.ad_item_ids?.length) {
    const idSet = new Set(totem.ad_item_ids);
    for (const cAd of cmsAds) {
      if (cAd.cms_item_id && idSet.has(cAd.cms_item_id) && cAd.media_url) {
        slides.push(cAd);
      }
    }
  } else if (slides.length === 0) {
    for (const cAd of cmsAds) {
      if (cAd.media_url) slides.push(cAd);
    }
  }

  return slides;
}
