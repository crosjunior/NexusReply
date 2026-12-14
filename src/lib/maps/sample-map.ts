import type { PublicMapFloor, PublicMapUnit, MapRenderItem, PolygonPoint } from "./types";

function rect(x: number, y: number, w: number, h: number): PolygonPoint[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

const SAMPLE_OUTLINE_P1 = "M 40 40 L 960 40 L 960 560 L 40 560 Z";
const SAMPLE_OUTLINE_P2 = "M 60 50 L 940 50 L 940 550 L 60 550 Z";
const SAMPLE_OUTLINE_P3 = "M 80 60 L 920 60 L 920 540 L 80 540 Z";

export const SAMPLE_RENDERS: MapRenderItem[] = [
  {
    title: "[PREENCHER] Fachada Principal",
    url: "",
    caption: "Substitua pela imagem oficial de fachada no painel /app/maps.",
  },
  {
    title: "[PREENCHER] Átrio Central",
    url: "",
    caption: "Substitua pelo render do átrio central e circulação interna.",
  },
  {
    title: "[PREENCHER] Praça de Alimentação",
    url: "",
    caption: "Substitua pelo render da área gourmet e convivência.",
  },
];

export const SAMPLE_FLOORS: PublicMapFloor[] = [
  {
    id: "sample-floor-1",
    slug: "piso-1-terreo",
    name: "Piso 1 — Térreo [EXEMPLO]",
    floor_order: 1,
    svg_outline: SAMPLE_OUTLINE_P1,
    hero_video_url: null,
    renders: SAMPLE_RENDERS,
  },
  {
    id: "sample-floor-2",
    slug: "piso-2-lojas",
    name: "Piso 2 — Lojas [EXEMPLO]",
    floor_order: 2,
    svg_outline: SAMPLE_OUTLINE_P2,
    hero_video_url: null,
    renders: [],
  },
  {
    id: "sample-floor-3",
    slug: "piso-3-alimentacao",
    name: "Piso 3 — Alimentação & Serviços [EXEMPLO]",
    floor_order: 3,
    svg_outline: SAMPLE_OUTLINE_P3,
    hero_video_url: null,
    renders: [],
  },
];

const NOW = "2026-01-01T00:00:00.000Z";

/**
 * Planta de exemplo com 20 unidades em 3 pisos, claramente marcada como [EXEMPLO / PREENCHER].
 * Exibida apenas quando o workspace ainda não possui unidades publicadas.
 */
export const SAMPLE_UNITS: PublicMapUnit[] = [
  // Piso 1 — 7 unidades (inclui 2 âncoras)
  { id: "sample-u-101", floor_id: "sample-floor-1", code: "EX-101", area_m2: 420, suggested_segment: "Âncora / Departamento", status: "available", is_anchor: true, polygon: rect(60, 60, 210, 170), photos: [], updated_at: NOW },
  { id: "sample-u-102", floor_id: "sample-floor-1", code: "EX-102", area_m2: 68, suggested_segment: "Moda Feminina", status: "available", is_anchor: false, polygon: rect(290, 60, 140, 120), photos: [], updated_at: NOW },
  { id: "sample-u-103", floor_id: "sample-floor-1", code: "EX-103", area_m2: 54, suggested_segment: "Ótica / Acessórios", status: "reserved", is_anchor: false, polygon: rect(450, 60, 130, 120), photos: [], updated_at: NOW },
  { id: "sample-u-104", floor_id: "sample-floor-1", code: "EX-104", area_m2: 85, suggested_segment: "Farmácia / Saúde", status: "leased", is_anchor: false, polygon: rect(600, 60, 140, 120), photos: [], updated_at: NOW },
  { id: "sample-u-105", floor_id: "sample-floor-1", code: "EX-105", area_m2: 380, suggested_segment: "Supermercado / Âncora", status: "leased", is_anchor: true, polygon: rect(760, 60, 180, 190), photos: [], updated_at: NOW },
  { id: "sample-u-106", floor_id: "sample-floor-1", code: "EX-106", area_m2: 92, suggested_segment: "Café / Confeitaria", status: "available", is_anchor: false, polygon: rect(290, 360, 190, 160), photos: [], updated_at: NOW },
  { id: "sample-u-107", floor_id: "sample-floor-1", code: "EX-107", area_m2: 110, suggested_segment: "Calçados & Esportes", status: "available", is_anchor: false, polygon: rect(510, 360, 220, 160), photos: [], updated_at: NOW },

  // Piso 2 — 7 unidades (inclui 1 âncora)
  { id: "sample-u-201", floor_id: "sample-floor-2", code: "EX-201", area_m2: 340, suggested_segment: "Mega Loja / Casa & Decoração", status: "available", is_anchor: true, polygon: rect(80, 70, 220, 180), photos: [], updated_at: NOW },
  { id: "sample-u-202", floor_id: "sample-floor-2", code: "EX-202", area_m2: 60, suggested_segment: "Moda Masculina", status: "available", is_anchor: false, polygon: rect(320, 70, 140, 125), photos: [], updated_at: NOW },
  { id: "sample-u-203", floor_id: "sample-floor-2", code: "EX-203", area_m2: 48, suggested_segment: "Perfumaria & Cosméticos", status: "reserved", is_anchor: false, polygon: rect(480, 70, 135, 125), photos: [], updated_at: NOW },
  { id: "sample-u-204", floor_id: "sample-floor-2", code: "EX-204", area_m2: 74, suggested_segment: "Eletrônicos & Telefonia", status: "available", is_anchor: false, polygon: rect(635, 70, 140, 125), photos: [], updated_at: NOW },
  { id: "sample-u-205", floor_id: "sample-floor-2", code: "EX-205", area_m2: 120, suggested_segment: "Moda Infantil", status: "leased", is_anchor: false, polygon: rect(795, 70, 125, 175), photos: [], updated_at: NOW },
  { id: "sample-u-206", floor_id: "sample-floor-2", code: "EX-206", area_m2: 95, suggested_segment: "Livraria / Papelaria", status: "available", is_anchor: false, polygon: rect(240, 350, 220, 165), photos: [], updated_at: NOW },
  { id: "sample-u-207", floor_id: "sample-floor-2", code: "EX-207", area_m2: 88, suggested_segment: "Joalheria & Relógios", status: "reserved", is_anchor: false, polygon: rect(500, 350, 230, 165), photos: [], updated_at: NOW },

  // Piso 3 — 6 unidades (inclui 1 âncora)
  { id: "sample-u-301", floor_id: "sample-floor-3", code: "EX-301", area_m2: 280, suggested_segment: "Restaurante Gourmet", status: "available", is_anchor: true, polygon: rect(100, 80, 230, 170), photos: [], updated_at: NOW },
  { id: "sample-u-302", floor_id: "sample-floor-3", code: "EX-302", area_m2: 45, suggested_segment: "Fast Food / Praça", status: "available", is_anchor: false, polygon: rect(360, 80, 150, 120), photos: [], updated_at: NOW },
  { id: "sample-u-303", floor_id: "sample-floor-3", code: "EX-303", area_m2: 52, suggested_segment: "Culinária Oriental", status: "leased", is_anchor: false, polygon: rect(530, 80, 150, 120), photos: [], updated_at: NOW },
  { id: "sample-u-304", floor_id: "sample-floor-3", code: "EX-304", area_m2: 40, suggested_segment: "Sorveteria / Sobremesas", status: "available", is_anchor: false, polygon: rect(700, 80, 190, 120), photos: [], updated_at: NOW },
  { id: "sample-u-305", floor_id: "sample-floor-3", code: "EX-305", area_m2: 150, suggested_segment: "Academia / Bem-Estar", status: "reserved", is_anchor: false, polygon: rect(200, 340, 260, 165), photos: [], updated_at: NOW },
  { id: "sample-u-306", floor_id: "sample-floor-3", code: "EX-306", area_m2: 130, suggested_segment: "Serviços / Coworking", status: "available", is_anchor: false, polygon: rect(500, 340, 260, 165), photos: [], updated_at: NOW },
];
