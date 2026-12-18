import { imgSrc, slugify, type Item } from "@/lib/cms-v2/types";

const LOGO_COLLECTIONS = new Set(["marcas", "lojas", "parceiros", "empresas"]);

/**
 * Normaliza caminhos relativos de mídia/logo para o diretório público do empreendimento.
 */
export function normalizeSiteAssetUrl(raw: string | null | undefined, siteSlug?: string | null): string {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  if (/^(https?:|data:|blob:)/i.test(value)) return value;
  if (value.startsWith("/cms-sites/")) return value;
  if (siteSlug) {
    const clean = value.replace(/^\.?\//, "");
    if (/^(assets|img)\//i.test(clean)) {
      return `/cms-sites/${siteSlug}/${clean}`;
    }
  }
  return imgSrc(value);
}

/**
 * Gera variações de slug (com hífen, compacto e formas curtas) para localizar
 * arquivos de logo oficiais em `/cms-sites/<siteSlug>/...` sem acoplamento a tenant.
 */
function buildLogoSlugVariants(title: string): string[] {
  const raw = String(title ?? "").trim();
  if (!raw) return [];

  const withE = raw.replace(/&/g, "e");
  const hyphen = slugify(raw);
  const hyphenWithE = slugify(withE);
  const compact = hyphen.replace(/-/g, "");
  const compactWithE = hyphenWithE.replace(/-/g, "");

  // Remove sufixos comuns em nomes de lojas/operações para casar com logos curtos
  const trimmed = raw
    .replace(/\b(sorvetes|salon|express|quiosque|store|shop|shopping|oficial|brasil|restaurante|cafe|cafeteria)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const trimmedHyphen = slugify(trimmed);
  const trimmedCompact = trimmedHyphen.replace(/-/g, "");

  // Remove prefixo "chopp " / "lojas " / "casa " se houver
  const withoutPrefix = raw
    .replace(/^(chopp|loja|otica|oticas)\s+/i, "")
    .trim();
  const noPrefixCompact = slugify(withoutPrefix).replace(/-/g, "");

  const set = new Set<string>();
  for (const candidate of [
    compactWithE,
    compact,
    hyphenWithE,
    hyphen,
    trimmedCompact,
    trimmedHyphen,
    noPrefixCompact,
  ]) {
    if (candidate && candidate.length >= 2) {
      set.add(candidate);
    }
  }
  return [...set];
}

export function isLogoCollection(collectionKey: string): boolean {
  return LOGO_COLLECTIONS.has(String(collectionKey || "").toLowerCase());
}

/**
 * Retorna uma lista ordenada de URLs candidatas para o logo/miniatura oficial de um item.
 * 1. Campos explícitos do item (`image_url`, `data.logo`, `data.logo_url`, `data.imagem`, `data.image`, `data.poster`, `data.banner`)
 * 2. Caminhos convencionais de ativos oficiais por empreendimento (`/cms-sites/<siteSlug>/assets/logos/...`, `/img/lojas/...`, `/img/logo-...`)
 */
export function getItemLogoCandidates(
  item: Item & { image_url?: string | null },
  preferredSiteSlug?: string | null,
): string[] {
  const siteSlugs: string[] = [];
  if (preferredSiteSlug && preferredSiteSlug !== "_none") {
    siteSlugs.push(preferredSiteSlug);
  }
  for (const s of item.sites ?? []) {
    if (s && !siteSlugs.includes(s)) {
      siteSlugs.push(s);
    }
  }
  const primarySite = siteSlugs[0] || "";

  const candidates: string[] = [];
  const push = (url: string) => {
    if (url && !candidates.includes(url)) {
      candidates.push(url);
    }
  };

  const d = item.data || {};
  const explicitFields = [
    item.image_url,
    d.logo,
    d.logo_url,
    d.imagem,
    d.image,
    d.poster,
    d.banner,
  ];
  for (const field of explicitFields) {
    if (typeof field === "string" && field.trim()) {
      push(normalizeSiteAssetUrl(field, primarySite));
    }
  }

  if (isLogoCollection(item.collection) && item.title && siteSlugs.length > 0) {
    const variants = buildLogoSlugVariants(item.title);
    for (const slug of siteSlugs) {
      for (const v of variants) {
        push(`/cms-sites/${slug}/assets/logos/${v}.png`);
        push(`/cms-sites/${slug}/assets/logos/${v}.webp`);
        push(`/cms-sites/${slug}/img/lojas/${v}.webp`);
        push(`/cms-sites/${slug}/img/lojas/${v}.png`);
        push(`/cms-sites/${slug}/img/logo-${v}.png`);
        push(`/cms-sites/${slug}/img/logo-${v}.webp`);
      }
    }
  }

  return candidates;
}
