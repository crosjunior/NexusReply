import { describe, expect, it } from "vitest";
import {
  calculateEuclideanMeters,
  filterWayfindingStores,
  findShortestPath,
  validateGraph,
} from "./engine";
import type {
  WayfindingEdge,
  WayfindingFloor,
  WayfindingNode,
  WayfindingStore,
} from "./types";

const ENT = "00000000-0000-0000-0000-000000000001";

const floors: WayfindingFloor[] = [
  {
    id: "f1",
    enterprise_id: ENT,
    name: "Piso 1 (Térreo)",
    level_order: 1,
    svg_url: "/wayfinding-samples/piso-1-terreo.svg",
    width_px: 520,
    height_px: 380,
    meters_per_px: 0.1,
    is_active: true,
  },
  {
    id: "f2",
    enterprise_id: ENT,
    name: "Piso 2 (Alimentação)",
    level_order: 2,
    svg_url: "/wayfinding-samples/piso-2-alimentacao.svg",
    width_px: 520,
    height_px: 380,
    meters_per_px: 0.1,
    is_active: true,
  },
];

const nodes: WayfindingNode[] = [
  { id: "T1", enterprise_id: ENT, floor_id: "f1", node_type: "totem", label: "Totem Entrada Norte", pos_x: 60, pos_y: 220, qr_slug: "totem-norte" },
  { id: "C1", enterprise_id: ENT, floor_id: "f1", node_type: "corridor", label: "Corredor Principal", pos_x: 180, pos_y: 220, qr_slug: null },
  { id: "C2", enterprise_id: ENT, floor_id: "f1", node_type: "corridor", label: "Praça Central", pos_x: 320, pos_y: 220, qr_slug: "praca-central" },
  { id: "S1", enterprise_id: ENT, floor_id: "f1", node_type: "store", label: "Nike Store", pos_x: 180, pos_y: 90, qr_slug: null },
  { id: "ESC1", enterprise_id: ENT, floor_id: "f1", node_type: "escalator", label: "Escada Rolante (P1)", pos_x: 440, pos_y: 220, qr_slug: null },
  { id: "ELV1", enterprise_id: ENT, floor_id: "f1", node_type: "elevator", label: "Elevador Panorâmico (P1)", pos_x: 180, pos_y: 320, qr_slug: null },
  { id: "ESC2", enterprise_id: ENT, floor_id: "f2", node_type: "escalator", label: "Escada Rolante (P2)", pos_x: 440, pos_y: 220, qr_slug: null },
  { id: "ELV2", enterprise_id: ENT, floor_id: "f2", node_type: "elevator", label: "Elevador Panorâmico (P2)", pos_x: 180, pos_y: 320, qr_slug: null },
  { id: "C4", enterprise_id: ENT, floor_id: "f2", node_type: "corridor", label: "Corredor Oeste (P2)", pos_x: 180, pos_y: 220, qr_slug: null },
  { id: "C3", enterprise_id: ENT, floor_id: "f2", node_type: "corridor", label: "Corredor Alimentação", pos_x: 320, pos_y: 220, qr_slug: null },
  { id: "S3", enterprise_id: ENT, floor_id: "f2", node_type: "store", label: "Outback Steakhouse", pos_x: 320, pos_y: 90, qr_slug: null },
  { id: "S4", enterprise_id: ENT, floor_id: "f2", node_type: "store", label: "Cinema VIP", pos_x: 440, pos_y: 90, qr_slug: null },
];

const edges: WayfindingEdge[] = [
  { id: "e1", enterprise_id: ENT, from_node_id: "T1", to_node_id: "C1", distance_weight: 12, is_accessible: true, is_bidirectional: true, transition_type: "walk" },
  { id: "e2", enterprise_id: ENT, from_node_id: "C1", to_node_id: "S1", distance_weight: 13, is_accessible: true, is_bidirectional: true, transition_type: "walk" },
  { id: "e3", enterprise_id: ENT, from_node_id: "C1", to_node_id: "C2", distance_weight: 14, is_accessible: true, is_bidirectional: true, transition_type: "walk" },
  { id: "e4", enterprise_id: ENT, from_node_id: "C2", to_node_id: "ESC1", distance_weight: 12, is_accessible: true, is_bidirectional: true, transition_type: "walk" },
  { id: "e5", enterprise_id: ENT, from_node_id: "C1", to_node_id: "ELV1", distance_weight: 10, is_accessible: true, is_bidirectional: true, transition_type: "walk" },
  { id: "e6", enterprise_id: ENT, from_node_id: "ESC1", to_node_id: "ESC2", distance_weight: 5, is_accessible: false, is_bidirectional: true, transition_type: "escalator" },
  { id: "e7", enterprise_id: ENT, from_node_id: "ELV1", to_node_id: "ELV2", distance_weight: 15, is_accessible: true, is_bidirectional: true, transition_type: "elevator" },
  { id: "e8", enterprise_id: ENT, from_node_id: "ESC2", to_node_id: "C3", distance_weight: 12, is_accessible: true, is_bidirectional: true, transition_type: "walk" },
  { id: "e9", enterprise_id: ENT, from_node_id: "ESC2", to_node_id: "S4", distance_weight: 13, is_accessible: true, is_bidirectional: true, transition_type: "walk" },
  { id: "e10", enterprise_id: ENT, from_node_id: "C3", to_node_id: "S3", distance_weight: 13, is_accessible: true, is_bidirectional: true, transition_type: "walk" },
  { id: "e11", enterprise_id: ENT, from_node_id: "C3", to_node_id: "C4", distance_weight: 14, is_accessible: true, is_bidirectional: true, transition_type: "walk" },
  { id: "e12", enterprise_id: ENT, from_node_id: "C4", to_node_id: "ELV2", distance_weight: 10, is_accessible: true, is_bidirectional: true, transition_type: "walk" },
];

const stores: WayfindingStore[] = [
  {
    id: "st1",
    enterprise_id: ENT,
    floor_id: "f1",
    node_id: "S1",
    name: "Nike Store",
    category: "Esportes",
    search_tags: ["tênis", "corrida", "roupa"],
    unit_number: "104",
    logo_url: null,
    storefront_image_url: null,
    description: null,
    opening_hours: "10h às 22h",
    whatsapp: null,
    is_featured: true,
    is_active: true,
  },
  {
    id: "st3",
    enterprise_id: ENT,
    floor_id: "f2",
    node_id: "S3",
    name: "Outback Steakhouse",
    category: "Restaurante",
    search_tags: ["jantar", "carne", "almoço"],
    unit_number: "210",
    logo_url: null,
    storefront_image_url: null,
    description: null,
    opening_hours: "11h30 às 23h",
    whatsapp: null,
    is_featured: false,
    is_active: true,
  },
  {
    id: "st4",
    enterprise_id: ENT,
    floor_id: "f2",
    node_id: "S4",
    name: "Cinema VIP",
    category: "Lazer",
    search_tags: ["filmes", "pipoca", "entretenimento"],
    unit_number: "230",
    logo_url: null,
    storefront_image_url: null,
    description: null,
    opening_hours: "13h às 23h30",
    whatsapp: null,
    is_featured: false,
    is_active: true,
  },
];

describe("wayfinding engine", () => {
  it("calcula distância euclidiana em metros pela escala", () => {
    expect(calculateEuclideanMeters({ pos_x: 0, pos_y: 0 }, { pos_x: 100, pos_y: 0 }, 0.1)).toBe(10);
  });

  it("traça a menor rota padrão multi-andar pela escada rolante até Cinema VIP", () => {
    const route = findShortestPath({ floors, nodes, edges }, "T1", "S4", {
      requireAccessible: false,
      destinationName: "Cinema VIP",
    });

    expect(route.found).toBe(true);
    expect(route.nodeIds).toEqual(["T1", "C1", "C2", "ESC1", "ESC2", "S4"]);
    expect(route.floorSegments).toHaveLength(2);
    expect(route.totalDistanceMeters).toBe(56);
    expect(route.steps.some((s) => s.kind === "transition" && s.instruction.includes("Suba"))).toBe(true);
  });

  it("prioriza rota acessível via elevador quando requireAccessible = true", () => {
    const route = findShortestPath({ floors, nodes, edges }, "T1", "S4", {
      requireAccessible: true,
      destinationName: "Cinema VIP",
    });

    expect(route.found).toBe(true);
    expect(route.isAccessible).toBe(true);
    expect(route.nodeIds).toContain("ELV1");
    expect(route.nodeIds).toContain("ELV2");
    expect(route.nodeIds).not.toContain("ESC1");
    expect(route.steps.some((s) => s.kind === "transition" && s.transitionType === "elevator")).toBe(true);
  });

  it("detecta lojas e totens isolados com validateGraph", () => {
    const isolatedNode: WayfindingNode = {
      id: "S_ISO",
      enterprise_id: ENT,
      floor_id: "f1",
      node_type: "store",
      label: "Loja Sem Corredor",
      pos_x: 50,
      pos_y: 50,
      qr_slug: null,
    };
    const isolatedStore: WayfindingStore = {
      ...stores[0],
      id: "st_iso",
      node_id: "S_ISO",
      name: "Loja Isolada",
    };

    const report = validateGraph([...nodes, isolatedNode], edges, [...stores, isolatedStore], floors);
    expect(report.valid).toBe(false);
    expect(report.issues.some((i) => i.code === "STORE_UNREACHABLE" && i.storeId === "st_iso")).toBe(true);
  });

  it("aprova grafo válido sem erros", () => {
    const report = validateGraph(nodes, edges, stores, floors);
    expect(report.valid).toBe(true);
    expect(report.summary.errors).toBe(0);
    expect(report.summary.reachableStores).toBe(stores.length);
  });

  it("filtra lojas sem sensibilidade a acentos por nome, categoria e tags", () => {
    const byTag = filterWayfindingStores(stores, "tenis");
    expect(byTag.map((s) => s.id)).toEqual(["st1"]);

    const byCategory = filterWayfindingStores(stores, "restaurante");
    expect(byCategory.map((s) => s.id)).toEqual(["st3"]);
  });
});
