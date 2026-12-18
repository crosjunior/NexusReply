import type {
  EdgeTransitionType,
  GraphValidationIssue,
  GraphValidationReport,
  RouteFloorSegment,
  RouteResult,
  RouteStep,
  WayfindingEdge,
  WayfindingFloor,
  WayfindingNode,
  WayfindingStore,
} from "./types";

const WALK_SPEED_MPS = 1.25; // ~4.5 km/h velocidade média em shopping
const VERTICAL_TRANSITION_SECONDS: Record<EdgeTransitionType, number> = {
  walk: 0,
  escalator: 18,
  stairs: 22,
  elevator: 30,
};

export interface WayfindingGraphInput {
  floors: WayfindingFloor[];
  nodes: WayfindingNode[];
  edges: WayfindingEdge[];
  stores?: WayfindingStore[];
}

export interface FindRouteOptions {
  requireAccessible?: boolean;
  destinationName?: string;
}

/** Normaliza texto removendo acentos para busca inteligente PT-BR. */
export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Calcula distância euclidiana em metros entre dois nós no mesmo piso. */
export function calculateEuclideanMeters(
  a: Pick<WayfindingNode, "pos_x" | "pos_y">,
  b: Pick<WayfindingNode, "pos_x" | "pos_y">,
  metersPerPx: number,
): number {
  const dx = Number(b.pos_x) - Number(a.pos_x);
  const dy = Number(b.pos_y) - Number(a.pos_y);
  const px = Math.hypot(dx, dy);
  const scale = Number.isFinite(metersPerPx) && metersPerPx > 0 ? metersPerPx : 0.1;
  return Math.max(0.5, Math.round(px * scale * 10) / 10);
}

/** Formata tempo de caminhada amigável em PT-BR. */
export function formatWalkTime(seconds: number): string {
  if (seconds <= 30) return "menos de 1 min";
  const mins = Math.max(1, Math.round(seconds / 60));
  return mins === 1 ? "~1 min a pé" : `~${mins} min a pé`;
}

interface AdjacencyItem {
  to: string;
  edge: WayfindingEdge;
  weight: number;
}

function resolveEdgeWeightMeters(
  edge: WayfindingEdge,
  fromNode: WayfindingNode,
  toNode: WayfindingNode,
  floorById: Map<string, WayfindingFloor>,
): number {
  const raw = Number(edge.distance_weight);
  if (Number.isFinite(raw) && raw > 0) return raw;
  if (fromNode.floor_id === toNode.floor_id) {
    const floor = floorById.get(fromNode.floor_id);
    return calculateEuclideanMeters(fromNode, toNode, floor?.meters_per_px ?? 0.1);
  }
  return edge.transition_type === "elevator" ? 15 : 8;
}

function buildAdjacency(
  nodes: WayfindingNode[],
  edges: WayfindingEdge[],
  floorById: Map<string, WayfindingFloor>,
  requireAccessible: boolean,
): Map<string, AdjacencyItem[]> {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, AdjacencyItem[]>();
  for (const n of nodes) adj.set(n.id, []);

  for (const edge of edges) {
    if (requireAccessible && !edge.is_accessible) continue;
    const fromNode = nodeById.get(edge.from_node_id);
    const toNode = nodeById.get(edge.to_node_id);
    if (!fromNode || !toNode) continue;

    const weight = resolveEdgeWeightMeters(edge, fromNode, toNode, floorById);
    adj.get(edge.from_node_id)?.push({ to: edge.to_node_id, edge, weight });
    if (edge.is_bidirectional) {
      adj.get(edge.to_node_id)?.push({ to: edge.from_node_id, edge, weight });
    }
  }
  return adj;
}

function runDijkstra(
  adj: Map<string, AdjacencyItem[]>,
  nodeById: Map<string, WayfindingNode>,
  startId: string,
  endId: string,
): { nodeIds: string[]; edges: WayfindingEdge[]; totalWeight: number } | null {
  if (!nodeById.has(startId) || !nodeById.has(endId)) return null;
  if (startId === endId) {
    return { nodeIds: [startId], edges: [], totalWeight: 0 };
  }

  const dist = new Map<string, number>();
  const prevNode = new Map<string, string>();
  const prevEdge = new Map<string, WayfindingEdge>();
  const visited = new Set<string>();

  for (const id of nodeById.keys()) {
    dist.set(id, Number.POSITIVE_INFINITY);
  }
  dist.set(startId, 0);

  // Fila de prioridade simples (grafo de shopping típico tem 50-1000 nós → <1ms no browser)
  const queue: Array<{ id: string; d: number }> = [{ id: startId, d: 0 }];

  while (queue.length > 0) {
    let minIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].d < queue[minIdx].d) minIdx = i;
    }
    const current = queue.splice(minIdx, 1)[0];
    if (visited.has(current.id)) continue;
    visited.add(current.id);

    if (current.id === endId) break;
    if (current.d === Number.POSITIVE_INFINITY) break;

    const neighbors = adj.get(current.id) ?? [];
    for (const item of neighbors) {
      if (visited.has(item.to)) continue;
      const alt = current.d + item.weight;
      if (alt < (dist.get(item.to) ?? Number.POSITIVE_INFINITY)) {
        dist.set(item.to, alt);
        prevNode.set(item.to, current.id);
        prevEdge.set(item.to, item.edge);
        queue.push({ id: item.to, d: alt });
      }
    }
  }

  const finalDist = dist.get(endId) ?? Number.POSITIVE_INFINITY;
  if (!Number.isFinite(finalDist)) return null;

  const nodeIds: string[] = [];
  const edges: WayfindingEdge[] = [];
  let cursor: string | undefined = endId;
  while (cursor) {
    nodeIds.unshift(cursor);
    const e = prevEdge.get(cursor);
    if (e) edges.unshift(e);
    cursor = prevNode.get(cursor);
  }

  if (nodeIds[0] !== startId) return null;
  return { nodeIds, edges, totalWeight: finalDist };
}

function classifyTurn(
  prev: WayfindingNode,
  curr: WayfindingNode,
  next: WayfindingNode,
): "straight" | "left" | "right" {
  const v1x = curr.pos_x - prev.pos_x;
  const v1y = curr.pos_y - prev.pos_y;
  const v2x = next.pos_x - curr.pos_x;
  const v2y = next.pos_y - curr.pos_y;

  const len1 = Math.hypot(v1x, v1y);
  const len2 = Math.hypot(v2x, v2y);
  if (len1 < 1e-3 || len2 < 1e-3) return "straight";

  // Em coordenadas SVG (Y cresce para baixo), cross > 0 significa curva à direita, cross < 0 à esquerda.
  const cross = (v1x * v2y - v1y * v2x) / (len1 * len2);
  const dot = (v1x * v2x + v1y * v2y) / (len1 * len2);
  const angleDeg = (Math.atan2(cross, dot) * 180) / Math.PI;

  if (angleDeg > 28) return "right";
  if (angleDeg < -28) return "left";
  return "straight";
}

function transitionLabelPt(type: EdgeTransitionType, goingUp: boolean, targetFloorName: string, nodeLabel: string): string {
  const verb = goingUp ? "Suba" : "Desça";
  if (type === "elevator") {
    return `${verb} pelo ${nodeLabel || "Elevador"} até ${targetFloorName}`;
  }
  if (type === "escalator") {
    return `${verb} pela ${nodeLabel || "Escada Rolante"} até ${targetFloorName}`;
  }
  if (type === "stairs") {
    return `${verb} pela ${nodeLabel || "Escada"} até ${targetFloorName}`;
  }
  return `Siga até ${targetFloorName}`;
}

function buildStepsAndSegments(
  pathNodes: WayfindingNode[],
  pathEdges: WayfindingEdge[],
  floorById: Map<string, WayfindingFloor>,
  destinationName?: string,
): { steps: RouteStep[]; floorSegments: RouteFloorSegment[]; totalMeters: number; totalSeconds: number } {
  const steps: RouteStep[] = [];
  const floorSegments: RouteFloorSegment[] = [];

  if (pathNodes.length === 0) {
    return { steps, floorSegments, totalMeters: 0, totalSeconds: 0 };
  }

  const first = pathNodes[0];
  const firstFloor = floorById.get(first.floor_id);
  const firstFloorName = firstFloor?.name ?? "Piso atual";

  steps.push({
    index: 0,
    floorId: first.floor_id,
    floorName: firstFloorName,
    nodeId: first.id,
    kind: "start",
    instruction: `Saia de ${first.label} (${firstFloorName})`,
    distanceMeters: 0,
  });

  // Segmentação por piso
  let currentSeg: RouteFloorSegment = {
    floorId: first.floor_id,
    floorName: firstFloorName,
    levelOrder: firstFloor?.level_order ?? 1,
    nodeIds: [first.id],
    distanceMeters: 0,
  };
  floorSegments.push(currentSeg);

  let totalMeters = 0;
  let totalSeconds = 0;

  let pendingWalkMeters = 0;
  let pendingWalkKind: "walk" | "turn_left" | "turn_right" = "walk";
  let pendingWalkLabel = "";
  let pendingWalkNodeId = first.id;
  let pendingFloorId = first.floor_id;

  const flushWalk = () => {
    if (pendingWalkMeters <= 0) return;
    const rounded = Math.max(1, Math.round(pendingWalkMeters));
    const fl = floorById.get(pendingFloorId);
    const flName = fl?.name ?? "Piso";
    const prefix =
      pendingWalkKind === "turn_left"
        ? "Vire à esquerda e siga"
        : pendingWalkKind === "turn_right"
          ? "Vire à direita e siga"
          : "Siga em frente";
    const via = pendingWalkLabel ? ` até ${pendingWalkLabel}` : "";
    steps.push({
      index: steps.length,
      floorId: pendingFloorId,
      floorName: flName,
      nodeId: pendingWalkNodeId,
      kind: pendingWalkKind,
      instruction: `${prefix} por ~${rounded}m${via}`,
      distanceMeters: rounded,
    });
    pendingWalkMeters = 0;
    pendingWalkKind = "walk";
    pendingWalkLabel = "";
  };

  for (let i = 0; i < pathEdges.length; i++) {
    const fromNode = pathNodes[i];
    const toNode = pathNodes[i + 1];
    const edge = pathEdges[i];
    const isFloorChange = fromNode.floor_id !== toNode.floor_id;
    const weightMeters = resolveEdgeWeightMeters(edge, fromNode, toNode, floorById);

    totalMeters += weightMeters;

    if (isFloorChange) {
      flushWalk();
      const fromFloor = floorById.get(fromNode.floor_id);
      const toFloor = floorById.get(toNode.floor_id);
      const goingUp = (toFloor?.level_order ?? 0) >= (fromFloor?.level_order ?? 0);
      const targetName = toFloor?.name ?? "próximo piso";

      const transitionType: EdgeTransitionType =
        edge.transition_type !== "walk"
          ? edge.transition_type
          : fromNode.node_type === "elevator" || toNode.node_type === "elevator"
            ? "elevator"
            : fromNode.node_type === "escalator" || toNode.node_type === "escalator"
              ? "escalator"
              : "stairs";

      totalSeconds += VERTICAL_TRANSITION_SECONDS[transitionType] ?? 20;

      steps.push({
        index: steps.length,
        floorId: toNode.floor_id,
        floorName: targetName,
        nodeId: toNode.id,
        kind: "transition",
        instruction: transitionLabelPt(transitionType, goingUp, targetName, fromNode.label),
        distanceMeters: Math.round(weightMeters),
        transitionType,
      });

      currentSeg = {
        floorId: toNode.floor_id,
        floorName: targetName,
        levelOrder: toFloor?.level_order ?? 1,
        nodeIds: [toNode.id],
        distanceMeters: 0,
      };
      floorSegments.push(currentSeg);
      pendingFloorId = toNode.floor_id;
      pendingWalkNodeId = toNode.id;
    } else {
      totalSeconds += weightMeters / WALK_SPEED_MPS;
      currentSeg.nodeIds.push(toNode.id);
      currentSeg.distanceMeters = Math.round((currentSeg.distanceMeters + weightMeters) * 10) / 10;

      // Verifica se houve curva relevante no nó anterior (mesmo piso)
      let turn: "straight" | "left" | "right" = "straight";
      if (i > 0 && pathNodes[i - 1].floor_id === fromNode.floor_id) {
        turn = classifyTurn(pathNodes[i - 1], fromNode, toNode);
      }

      if (turn !== "straight") {
        flushWalk();
        pendingWalkKind = turn === "left" ? "turn_left" : "turn_right";
      }

      pendingFloorId = toNode.floor_id;
      pendingWalkNodeId = toNode.id;
      pendingWalkMeters += weightMeters;
      if (toNode.label && toNode.node_type !== "store") {
        pendingWalkLabel = toNode.label;
      }
    }
  }

  flushWalk();

  const last = pathNodes[pathNodes.length - 1];
  const lastFloor = floorById.get(last.floor_id);
  const lastFloorName = lastFloor?.name ?? "Piso";
  steps.push({
    index: steps.length,
    floorId: last.floor_id,
    floorName: lastFloorName,
    nodeId: last.id,
    kind: "arrive",
    instruction: `Chegou ao destino: ${destinationName || last.label} (${lastFloorName})`,
    distanceMeters: 0,
  });

  return {
    steps,
    floorSegments,
    totalMeters: Math.round(totalMeters * 10) / 10,
    totalSeconds: Math.round(totalSeconds),
  };
}

/**
 * Executa cálculo de menor rota (Dijkstra) 100% no client-side, suportando
 * múltiplos andares e filtro de acessibilidade (elevadores/rampas).
 */
export function findShortestPath(
  graph: WayfindingGraphInput,
  startNodeId: string,
  endNodeId: string,
  options: FindRouteOptions = {},
): RouteResult {
  const requireAccessible = Boolean(options.requireAccessible);
  const floorById = new Map(graph.floors.map((f) => [f.id, f]));
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));

  const adj = buildAdjacency(graph.nodes, graph.edges, floorById, requireAccessible);
  const res = runDijkstra(adj, nodeById, startNodeId, endNodeId);

  if (!res) {
    let nonAccessibleFallbackExists = false;
    if (requireAccessible) {
      const fallbackAdj = buildAdjacency(graph.nodes, graph.edges, floorById, false);
      nonAccessibleFallbackExists = runDijkstra(fallbackAdj, nodeById, startNodeId, endNodeId) !== null;
    }

    return {
      found: false,
      nodeIds: [],
      nodes: [],
      edges: [],
      totalDistanceMeters: 0,
      estimatedWalkSeconds: 0,
      estimatedWalkLabel: "Rota indisponível",
      steps: [],
      floorSegments: [],
      isAccessible: requireAccessible,
      nonAccessibleFallbackExists,
    };
  }

  const pathNodes = res.nodeIds.map((id) => nodeById.get(id)!).filter(Boolean);
  const { steps, floorSegments, totalMeters, totalSeconds } = buildStepsAndSegments(
    pathNodes,
    res.edges,
    floorById,
    options.destinationName,
  );

  const isAllAccessible = res.edges.every((e) => e.is_accessible);

  return {
    found: true,
    nodeIds: res.nodeIds,
    nodes: pathNodes,
    edges: res.edges,
    totalDistanceMeters: totalMeters,
    estimatedWalkSeconds: totalSeconds,
    estimatedWalkLabel: formatWalkTime(totalSeconds),
    steps,
    floorSegments,
    isAccessible: isAllAccessible,
    nonAccessibleFallbackExists: false,
  };
}

/**
 * Audita o grafo do empreendimento para detectar lojas desconectadas,
 * totens isolados, nós órfãos, slugs QR duplicados e ausência de transição acessível.
 */
export function validateGraph(
  nodes: WayfindingNode[],
  edges: WayfindingEdge[],
  stores: WayfindingStore[],
  floors: WayfindingFloor[] = [],
): GraphValidationReport {
  const issues: GraphValidationIssue[] = [];
  const floorById = new Map(floors.map((f) => [f.id, f]));
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  // Adjacência não-direcionada para conectividade estrutural + direcionada para alcançabilidade real
  const directedAdj = buildAdjacency(nodes, edges, floorById, false);
  const degree = new Map<string, number>();
  for (const n of nodes) degree.set(n.id, 0);
  for (const e of edges) {
    degree.set(e.from_node_id, (degree.get(e.from_node_id) ?? 0) + 1);
    degree.set(e.to_node_id, (degree.get(e.to_node_id) ?? 0) + 1);
  }

  // 1. Nós órfãos (sem nenhuma aresta)
  for (const n of nodes) {
    if ((degree.get(n.id) ?? 0) === 0) {
      const isOrigin = n.node_type === "totem" || n.node_type === "qr_point" || n.node_type === "entrance";
      issues.push({
        id: `orphan-${n.id}`,
        severity: isOrigin || n.node_type === "store" ? "error" : "warning",
        code: isOrigin ? "ORIGIN_ISOLATED" : "ORPHAN_NODE",
        message: isOrigin
          ? `Ponto de origem "${n.label}" está isolado (sem nenhuma conexão de corredor).`
          : `Nó "${n.label}" (${n.node_type}) não possui conexões com o mapa.`,
        nodeId: n.id,
        floorId: n.floor_id,
      });
    }
  }

  // 2. Validação de qr_slug em totens e qr_points
  const qrSlugMap = new Map<string, WayfindingNode[]>();
  for (const n of nodes) {
    if (n.qr_slug && n.qr_slug.trim()) {
      const key = n.qr_slug.trim().toLowerCase();
      const list = qrSlugMap.get(key) ?? [];
      list.push(n);
      qrSlugMap.set(key, list);
    } else if (n.node_type === "totem" || n.node_type === "qr_point") {
      issues.push({
        id: `missing-qr-${n.id}`,
        severity: "warning",
        code: "MISSING_QR_SLUG",
        message: `O ${n.node_type === "totem" ? "Totem" : "Ponto QR"} "${n.label}" não possui slug QR definido.`,
        nodeId: n.id,
        floorId: n.floor_id,
      });
    }
  }
  for (const [slug, list] of qrSlugMap.entries()) {
    if (list.length > 1) {
      for (const n of list) {
        issues.push({
          id: `dup-qr-${n.id}`,
          severity: "error",
          code: "DUPLICATE_QR_SLUG",
          message: `Slug QR "${slug}" está duplicado no nó "${n.label}".`,
          nodeId: n.id,
          floorId: n.floor_id,
        });
      }
    }
  }

  // 3. Alcançabilidade a partir de todos os pontos de origem (totem, qr_point, entrance)
  const originNodes = nodes.filter(
    (n) => n.node_type === "totem" || n.node_type === "qr_point" || n.node_type === "entrance",
  );

  const reachableFromAnyOrigin = new Set<string>();
  const bfsFrom = (startId: string): Set<string> => {
    const seen = new Set<string>([startId]);
    const q = [startId];
    while (q.length > 0) {
      const curr = q.shift()!;
      for (const item of directedAdj.get(curr) ?? []) {
        if (!seen.has(item.to)) {
          seen.add(item.to);
          q.push(item.to);
        }
      }
    }
    return seen;
  };

  for (const origin of originNodes) {
    const reached = bfsFrom(origin.id);
    for (const id of reached) reachableFromAnyOrigin.add(id);

    // Origem conectada a 1+ nós mas que não alcança nenhuma loja (se houver lojas com nó)
    if ((degree.get(origin.id) ?? 0) > 0 && stores.some((s) => s.is_active && s.node_id)) {
      const reachesAnyStore = stores.some((s) => s.is_active && s.node_id && reached.has(s.node_id));
      if (!reachesAnyStore) {
        issues.push({
          id: `origin-no-store-${origin.id}`,
          severity: "error",
          code: "ORIGIN_ISOLATED",
          message: `Origem "${origin.label}" não consegue alcançar nenhuma loja ativa do mapa.`,
          nodeId: origin.id,
          floorId: origin.floor_id,
        });
      }
    }
  }

  // 4. Validação das lojas ativas
  const activeStores = stores.filter((s) => s.is_active);
  let reachableStores = 0;

  for (const store of activeStores) {
    if (!store.node_id || !nodeById.has(store.node_id)) {
      issues.push({
        id: `store-no-node-${store.id}`,
        severity: "error",
        code: "STORE_NO_NODE",
        message: `Loja "${store.name}" não está vinculada a nenhum ponto no mapa.`,
        storeId: store.id,
        floorId: store.floor_id ?? undefined,
      });
      continue;
    }

    const storeNode = nodeById.get(store.node_id)!;
    const isConnected =
      originNodes.length > 0
        ? reachableFromAnyOrigin.has(store.node_id)
        : (degree.get(store.node_id) ?? 0) > 0;

    if (!isConnected) {
      issues.push({
        id: `store-unreachable-${store.id}`,
        severity: "error",
        code: "STORE_UNREACHABLE",
        message: `Loja "${store.name}" está isolada: não há caminho válido até ela a partir dos totens/entradas.`,
        storeId: store.id,
        nodeId: store.node_id,
        floorId: storeNode.floor_id,
      });
    } else {
      reachableStores += 1;
    }
  }

  // 5. Validação multi-andar (transições verticais e acessibilidade)
  const floorsWithNodes = new Set(nodes.map((n) => n.floor_id));
  if (floorsWithNodes.size > 1) {
    const crossFloorEdges = edges.filter((e) => {
      const a = nodeById.get(e.from_node_id);
      const b = nodeById.get(e.to_node_id);
      return a && b && a.floor_id !== b.floor_id;
    });

    if (crossFloorEdges.length === 0) {
      issues.push({
        id: "no-floor-transition",
        severity: "warning",
        code: "NO_FLOOR_TRANSITION",
        message:
          "Existem múltiplos pisos com nós, mas nenhuma conexão vertical (elevador/escada) entre eles.",
      });
    } else if (!crossFloorEdges.some((e) => e.is_accessible)) {
      issues.push({
        id: "no-accessible-transition",
        severity: "warning",
        code: "NO_ACCESSIBLE_TRANSITION",
        message:
          "Nenhuma conexão entre pisos está marcada como acessível (elevador/rampa). Rotas acessíveis entre andares ficarão indisponíveis.",
      });
    }
  }

  const errors = issues.filter((i) => i.severity === "error").length;
  const warnings = issues.filter((i) => i.severity === "warning").length;

  return {
    valid: errors === 0,
    issues,
    summary: {
      errors,
      warnings,
      totalNodes: nodes.length,
      totalEdges: edges.length,
      totalStores: activeStores.length,
      reachableStores,
      originCount: originNodes.length,
    },
  };
}

/** Filtra lojas por termo de busca (nome, categoria, tags de produto/serviço, unidade) + filtros avançados. */
export function filterWayfindingStores(
  stores: WayfindingStore[],
  query: string,
  opts?: {
    category?: string;
    floorId?: string;
    onlyFeatured?: boolean;
    onlyRoutable?: boolean;
  },
): WayfindingStore[] {
  const normQ = normalizeSearchText(query);
  const tokens = normQ ? normQ.split(/\s+/).filter(Boolean) : [];

  return stores.filter((store) => {
    if (!store.is_active) return false;
    if (opts?.category && opts.category !== "all" && store.category !== opts.category) return false;
    if (opts?.floorId && opts.floorId !== "all" && store.floor_id !== opts.floorId) return false;
    if (opts?.onlyFeatured && !store.is_featured) return false;
    if (opts?.onlyRoutable && !store.node_id) return false;

    if (tokens.length === 0) return true;

    const haystack = normalizeSearchText(
      [
        store.name,
        store.category,
        store.unit_number ?? "",
        store.description ?? "",
        ...(store.search_tags ?? []),
      ].join(" "),
    );

    return tokens.every((tok) => haystack.includes(tok));
  });
}
