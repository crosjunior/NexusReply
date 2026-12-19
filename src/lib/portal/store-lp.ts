import type { ImageUploadSpec } from "@/components/cms-v2/ImageCropCompressModal";

export const MAX_STORE_OFFERS = 8;
export const MAX_OFFER_DESC_LEN = 400;

export const OFFER_IMAGE_SPEC: ImageUploadSpec = {
  aspectRatio: 1,
  maxWidth: 1080,
  maxHeight: 1080,
  maxBytes: 5 * 1024 * 1024,
  label: "Oferta / Cupom · 1:1 (1080×1080 px)",
};

export const STORE_BANNER_SPEC: ImageUploadSpec = {
  aspectRatio: 16 / 5,
  maxWidth: 1920,
  maxHeight: 600,
  maxBytes: 5 * 1024 * 1024,
  label: "Banner da loja · 16:5 (1920×600 px)",
};

export const STORE_LOGO_SPEC: ImageUploadSpec = {
  aspectRatio: 1,
  maxWidth: 800,
  maxHeight: 800,
  maxBytes: 3 * 1024 * 1024,
  label: "Logo da loja · 1:1 (800×800 px)",
};

export interface StoreOfferCard {
  id: string;
  titulo: string;
  badge: string;
  descricao: string;
  imagem: string;
  link: string;
  cta_texto: string;
}

export interface StoreOtherUnit {
  nome: string;
  endereco: string;
  telefone: string;
  link: string;
}

export interface StoreSocialLinks {
  instagram: string;
  facebook: string;
  tiktok: string;
  youtube: string;
}

export function slugifyStoreName(raw: string): string {
  const clean = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return clean || "loja";
}

export function parseStoreLpActive(data: Record<string, unknown> | null | undefined): boolean {
  if (!data || typeof data !== "object") return false;
  const raw = data.lp_ativa;
  if (raw === true) return true;
  if (typeof raw === "string") {
    return raw.trim().toLowerCase() === "true" || raw.trim() === "1";
  }
  return false;
}

export function sanitizeExternalUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const v = raw.trim();
  if (!v) return "";
  if (/^(javascript|data|vbscript):/i.test(v)) return "";
  if (/^(https?:\/\/|\/|mailto:|tel:)/i.test(v)) return v;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(v)) return `https://${v}`;
  return "";
}

export function sanitizeSocialUrl(raw: unknown, platform: keyof StoreSocialLinks): string {
  if (typeof raw !== "string") return "";
  const v = raw.trim();
  if (!v) return "";
  if (/^(javascript|data|vbscript):/i.test(v)) return "";
  if (/^https?:\/\//i.test(v)) return v;
  const handle = v.replace(/^@+/, "").replace(/^\/+/, "");
  if (!handle) return "";
  if (platform === "instagram") return `https://instagram.com/${handle}`;
  if (platform === "facebook") return `https://facebook.com/${handle}`;
  if (platform === "tiktok") return `https://tiktok.com/@${handle}`;
  if (platform === "youtube") return `https://youtube.com/@${handle}`;
  return "";
}

export function buildWhatsAppHref(raw: string, storeName?: string): string | null {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  const full = digits.startsWith("55") ? digits : `55${digits}`;
  const text = storeName
    ? `Olá! Vim pela página da loja ${storeName} e gostaria de mais informações.`
    : "Olá! Gostaria de mais informações.";
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

export function sanitizeStoreOffers(
  raw: unknown,
  resolveImg?: (url: string) => string | null,
): StoreOfferCard[] {
  if (!Array.isArray(raw)) return [];
  const out: StoreOfferCard[] = [];
  for (let i = 0; i < raw.length && out.length < MAX_STORE_OFFERS; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const titulo = String(rec.titulo ?? rec.title ?? "").trim().slice(0, 120);
    const badge = String(rec.badge ?? rec.selo ?? "").trim().slice(0, 40);
    const descricao = String(rec.descricao ?? rec.description ?? "").trim().slice(0, MAX_OFFER_DESC_LEN);
    const rawImg = String(rec.imagem ?? rec.image ?? "").trim();
    const imagem = rawImg ? (resolveImg ? resolveImg(rawImg) || rawImg : rawImg) : "";
    const link = sanitizeExternalUrl(rec.link ?? rec.url ?? "");
    const cta_texto = String(rec.cta_texto ?? rec.cta ?? "").trim().slice(0, 50);

    if (!titulo && !descricao && !imagem) continue;
    out.push({
      id: String(rec.id || `offer-${i + 1}`),
      titulo: titulo || `Oferta ${out.length + 1}`,
      badge,
      descricao,
      imagem,
      link,
      cta_texto,
    });
  }
  return out;
}

export function sanitizeStoreOtherUnits(raw: unknown): StoreOtherUnit[] {
  if (!Array.isArray(raw)) return [];
  const out: StoreOtherUnit[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const nome = String(rec.nome ?? rec.name ?? "").trim().slice(0, 120);
    const endereco = String(rec.endereco ?? rec.address ?? "").trim().slice(0, 240);
    const telefone = String(rec.telefone ?? rec.phone ?? "").trim().slice(0, 40);
    const link = sanitizeExternalUrl(rec.link ?? rec.url ?? "");
    if (!nome && !endereco) continue;
    out.push({ nome: nome || "Unidade", endereco, telefone, link });
  }
  return out;
}

export function deduplicateStoreSlugs(
  items: Array<{ id: string; title: string; rawSlug?: string | null }>,
): Map<string, string> {
  const used = new Set<string>();
  const map = new Map<string, string>();
  for (const item of items) {
    const base = slugifyStoreName(item.rawSlug?.trim() || item.title);
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    used.add(candidate);
    map.set(item.id, candidate);
  }
  return map;
}
