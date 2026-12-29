export type AvailabilityStatus = "available" | "negotiating" | "sold" | "reserved" | "unavailable";
export type OfferType = "sale" | "rent" | "subscription" | "service" | "other";
export type ProductType = "enterprise" | "unit" | "product" | "service";

export const PRODUCT_TYPE_LABELS: Record<ProductType, string> = {
  enterprise: "Empreendimento",
  unit: "Loja / Unidade",
  product: "Produto",
  service: "Serviço",
};

export interface AblReconciliationRow {
  unit_code: string;
  official_area_m2: number;
  floor_label?: string;
  segment?: string;
}

export interface AblReconciliationDiff {
  unit_code: string;
  product_id: string | null;
  product_name: string | null;
  current_area_m2: number | null;
  official_area_m2: number;
  diff_m2: number | null;
  diff_pct: number | null;
  status: "match" | "divergent" | "new_unit";
}

/**
 * Compara a planilha oficial de ABL (m²) com as unidades (`product_type = 'unit'`)
 * cadastradas em um empreendimento, destacando divergências > 0,01 m².
 */
export function computeAblReconciliation(
  existingUnits: Array<{ id: string; name: string; unit_code?: string | null; sku?: string | null; area_m2?: number | null }>,
  officialRows: AblReconciliationRow[],
): AblReconciliationDiff[] {
  const normalizeCode = (s?: string | null) =>
    (s ?? "").trim().toUpperCase().replace(/\s+/g, "");

  const byCode = new Map<string, { id: string; name: string; area_m2: number | null }>();
  for (const u of existingUnits) {
    const key = normalizeCode(u.unit_code || u.sku);
    if (key) byCode.set(key, { id: u.id, name: u.name, area_m2: u.area_m2 ?? null });
  }

  return officialRows.map((row) => {
    const key = normalizeCode(row.unit_code);
    const match = byCode.get(key);
    const official = Number(row.official_area_m2) || 0;
    if (!match) {
      return {
        unit_code: row.unit_code.trim(),
        product_id: null,
        product_name: null,
        current_area_m2: null,
        official_area_m2: official,
        diff_m2: null,
        diff_pct: null,
        status: "new_unit",
      };
    }
    const current = match.area_m2;
    if (current === null || current === undefined) {
      return {
        unit_code: row.unit_code.trim(),
        product_id: match.id,
        product_name: match.name,
        current_area_m2: null,
        official_area_m2: official,
        diff_m2: official,
        diff_pct: null,
        status: "divergent",
      };
    }
    const diff = Number((official - current).toFixed(2));
    const pct = current > 0 ? Number(((diff / current) * 100).toFixed(2)) : null;
    return {
      unit_code: row.unit_code.trim(),
      product_id: match.id,
      product_name: match.name,
      current_area_m2: current,
      official_area_m2: official,
      diff_m2: diff,
      diff_pct: pct,
      status: Math.abs(diff) > 0.01 ? "divergent" : "match",
    };
  });
}

export interface SegmentFloorMix {
  segments: Array<{ segment: string; totalCount: number; totalAreaM2: number; byFloor: Record<string, { count: number; areaM2: number }> }>;
  floors: string[];
  grandTotalCount: number;
  grandTotalAreaM2: number;
}

/**
 * Calcula o Mix por Segmento × Piso (quantidade de lojas e ABL m²)
 * sem qualquer indicador de disponibilidade comercial.
 */
export function computeSegmentFloorMix(
  units: Array<{ segment?: string | null; floor_label?: string | null; area_m2?: number | null }>,
): SegmentFloorMix {
  const floorSet = new Set<string>();
  const segMap = new Map<string, { segment: string; totalCount: number; totalAreaM2: number; byFloor: Record<string, { count: number; areaM2: number }> }>();
  let grandTotalCount = 0;
  let grandTotalAreaM2 = 0;

  for (const u of units) {
    const seg = (u.segment ?? "").trim() || "Não classificado";
    const floor = (u.floor_label ?? "").trim() || "Geral";
    const area = Number(u.area_m2) || 0;
    floorSet.add(floor);
    grandTotalCount += 1;
    grandTotalAreaM2 += area;

    let entry = segMap.get(seg);
    if (!entry) {
      entry = { segment: seg, totalCount: 0, totalAreaM2: 0, byFloor: {} };
      segMap.set(seg, entry);
    }
    entry.totalCount += 1;
    entry.totalAreaM2 = Number((entry.totalAreaM2 + area).toFixed(2));
    const cell = entry.byFloor[floor] ?? { count: 0, areaM2: 0 };
    cell.count += 1;
    cell.areaM2 = Number((cell.areaM2 + area).toFixed(2));
    entry.byFloor[floor] = cell;
  }

  const segments = Array.from(segMap.values()).sort((a, b) => b.totalCount - a.totalCount || a.segment.localeCompare(b.segment, "pt-BR"));
  const floors = Array.from(floorSet).sort((a, b) => a.localeCompare(b, "pt-BR"));
  return {
    segments,
    floors,
    grandTotalCount,
    grandTotalAreaM2: Number(grandTotalAreaM2.toFixed(2)),
  };
}

export const AVAILABILITY_LABELS: Record<AvailabilityStatus, string> = {
  available: "Disponível",
  negotiating: "Em negociação",
  sold: "Vendida",
  reserved: "Reservada",
  unavailable: "Indisponível",
};

export const AVAILABILITY_STYLES: Record<AvailabilityStatus, string> = {
  available: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  negotiating: "bg-amber-50 text-amber-800 border border-amber-200",
  sold: "bg-sky-50 text-sky-800 border border-sky-200",
  reserved: "bg-violet-50 text-violet-700 border border-violet-200",
  unavailable: "bg-zinc-100 text-zinc-600 border border-zinc-200",
};

export const OFFER_TYPE_LABELS: Record<OfferType, string> = {
  sale: "Venda",
  rent: "Locação",
  subscription: "Assinatura",
  service: "Serviço",
  other: "Outro",
};

export interface ParsedProductMeta {
  availability_status: AvailabilityStatus;
  offer_type: OfferType;
  subcategory: string | null;
  location: string | null;
  tags: string[];
  attributes: Record<string, string>;
  summary: string;
}

const KNOWN_AVAIL = new Set<AvailabilityStatus>(["available", "negotiating", "sold", "reserved", "unavailable"]);
const KNOWN_OFFER = new Set<OfferType>(["sale", "rent", "subscription", "service", "other"]);

export function mapStatusLabel(raw?: string | null): AvailabilityStatus {
  const s = (raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (KNOWN_AVAIL.has(s as AvailabilityStatus)) return s as AvailabilityStatus;
  if (s.includes("negocia") || s.includes("reserv")) return "negotiating";
  if (s.includes("vendid") || s.includes("locad") || s.includes("ocupad")) return "sold";
  if (s.includes("indispon")) return "unavailable";
  return "available";
}

export function mapOfferLabel(raw?: string | null): OfferType {
  const s = (raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (KNOWN_OFFER.has(s as OfferType)) return s as OfferType;
  if (s.includes("loca") || s.includes("alug")) return "rent";
  if (s.includes("assin") || s.includes("recorr")) return "subscription";
  if (s.includes("serv")) return "service";
  if (s.includes("outro")) return "other";
  return "sale";
}

export function normalizeSearchText(...parts: Array<string | number | null | undefined>): string {
  return parts
    .filter((p) => p !== null && p !== undefined && String(p).trim() !== "")
    .map((p) => String(p))
    .join(" ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Extrai metadados estruturados das colunas nativas (quando migration 0011 estiver aplicada)
 * OU da descrição estruturada em texto (compatibilidade total antes da migration 0011).
 */
export function parseProductDetails(row: {
  availability_status?: string | null;
  offer_type?: string | null;
  subcategory?: string | null;
  location?: string | null;
  tags?: string[] | null;
  attributes?: Record<string, unknown> | null;
  description?: string | null;
  recurrence?: string | null;
  kind?: string | null;
}): ParsedProductMeta {
  const attrs: Record<string, string> = {};
  if (row.attributes && typeof row.attributes === "object") {
    for (const [k, v] of Object.entries(row.attributes)) {
      if (v !== null && v !== undefined && String(v).trim() !== "") {
        attrs[k] = String(v);
      }
    }
  }

  let availability: AvailabilityStatus = row.availability_status ? mapStatusLabel(row.availability_status) : "available";
  let offer: OfferType = row.offer_type
    ? mapOfferLabel(row.offer_type)
    : row.kind === "service"
    ? "service"
    : row.recurrence === "monthly" || row.recurrence === "yearly"
    ? "subscription"
    : "sale";
  let subcategory = row.subcategory ?? null;
  let location = row.location ?? null;
  const tags = Array.isArray(row.tags) ? [...row.tags] : [];

  const summaryLines: string[] = [];
  const lines = (row.description ?? "").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s*(?:[-•]\s*)?([^:]{2,40}):\s*(.+)$/);
    if (m) {
      const key = m[1].trim();
      const val = m[2].trim();
      const normKey = key
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();

      if (normKey === "status comercial" || normKey === "status") {
        if (!row.availability_status) availability = mapStatusLabel(val);
        continue;
      }
      if (normKey === "modalidade" || normKey === "tipo de oferta") {
        if (!row.offer_type) offer = mapOfferLabel(val);
        continue;
      }
      if (normKey === "subcategoria" || normKey === "classe") {
        if (!subcategory) subcategory = val;
        if (!(key in attrs)) attrs[key] = val;
        continue;
      }
      if (normKey === "localizacao" || normKey === "posicao") {
        if (!location) location = val;
        if (!(key in attrs)) attrs[key] = val;
        continue;
      }
      if (normKey === "tags") {
        if (tags.length === 0) {
          for (const t of val.split(",")) {
            const clean = t.trim();
            if (clean && !tags.includes(clean)) tags.push(clean);
          }
        }
        continue;
      }
      if (!(key in attrs)) attrs[key] = val;
    } else if (line.trim()) {
      summaryLines.push(line.trim());
    }
  }

  return {
    availability_status: availability,
    offer_type: offer,
    subcategory,
    location,
    tags,
    attributes: attrs,
    summary: summaryLines.join("\n"),
  };
}

/**
 * Gera descrição estruturada legível tanto para exibição quanto para indexação/RAG do Agente de IA,
 * garantindo funcionamento idêntico antes e depois da migration 0011.
 */
export function formatProductDescription(
  summary: string,
  meta: {
    availability_status?: AvailabilityStatus;
    offer_type?: OfferType;
    subcategory?: string | null;
    location?: string | null;
    tags?: string[];
    attributes?: Record<string, string>;
  },
): string {
  const parts: string[] = [];
  if (meta.availability_status) parts.push(`Status: ${AVAILABILITY_LABELS[meta.availability_status]}`);
  if (meta.offer_type) parts.push(`Modalidade: ${OFFER_TYPE_LABELS[meta.offer_type]}`);
  if (meta.subcategory?.trim()) parts.push(`Subcategoria: ${meta.subcategory.trim()}`);
  if (meta.location?.trim()) parts.push(`Localização: ${meta.location.trim()}`);
  if (meta.attributes) {
    for (const [k, v] of Object.entries(meta.attributes)) {
      const key = k.trim();
      const val = String(v ?? "").trim();
      if (!key || !val) continue;
      if (["Status", "Status comercial", "Modalidade", "Subcategoria", "Localização"].includes(key)) continue;
      parts.push(`${key}: ${val}`);
    }
  }
  if (meta.tags?.length) parts.push(`Tags: ${meta.tags.join(", ")}`);
  const cleanSummary = summary.trim();
  if (cleanSummary) parts.push(cleanSummary);
  return parts.join("\n");
}
