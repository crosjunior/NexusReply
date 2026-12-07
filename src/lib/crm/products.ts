export type AvailabilityStatus = "available" | "negotiating" | "sold" | "reserved" | "unavailable";
export type OfferType = "sale" | "rent" | "subscription" | "service" | "other";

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
