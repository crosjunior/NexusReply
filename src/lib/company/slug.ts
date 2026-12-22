export const MAX_COMPANY_SLUG_LENGTH = 25;
export const ACTIVE_SLUG_COOKIE = "nx_active_slug";

export const RESERVED_SLUGS = new Set([
  "app",
  "dashboard",
  "agendar",
  "f",
  "login",
  "api",
  "auth",
  "admin",
  "convite",
  "kickoff",
  "lp",
  "portal",
  "r",
  "favicon",
  "robots",
  "sitemap",
  "assets",
  "static",
  "public",
  "health",
  "webhooks",
  "_next",
]);

/**
 * Normaliza o nome da empresa para slug de URL personalizada:
 * remove acentos, coloca tudo em minúsculo, remove caracteres especiais/espaços
 * e limita a 25 caracteres.
 */
export function normalizeCompanySlug(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, MAX_COMPANY_SLUG_LENGTH);
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug.toLowerCase());
}

export function isValidCompanySlug(slug?: string | null): boolean {
  if (!slug) return false;
  if (slug.length < 2 || slug.length > MAX_COMPANY_SLUG_LENGTH) return false;
  if (!/^[a-z0-9]+$/.test(slug)) return false;
  return !isReservedSlug(slug);
}

/**
 * Converte links internos `/app` ou `/app/...` para `/<slug>` ou `/<slug>/...`
 * quando houver um slug ativo da empresa.
 */
export function toTenantHref(href: string, slug?: string | null): string {
  const cleanSlug = normalizeCompanySlug(slug);
  if (!cleanSlug || isReservedSlug(cleanSlug)) return href;
  if (!href.startsWith("/app")) return href;
  if (href === "/app") return `/${cleanSlug}`;
  if (href.startsWith("/app/")) return `/${cleanSlug}${href.slice(4)}`;
  if (href.startsWith("/app?")) return `/${cleanSlug}${href.slice(4)}`;
  return href;
}

/**
 * Converte um pathname `/<slug>/...` de volta para `/app/...` para comparação
 * com `NAV_GROUPS` e `getPageHelp`.
 */
export function stripTenantPrefix(pathname: string, slug?: string | null): string {
  const cleanSlug = normalizeCompanySlug(slug);
  if (!cleanSlug) return pathname;
  const prefix = `/${cleanSlug}`;
  if (pathname === prefix) return "/app";
  if (pathname.startsWith(`${prefix}/`)) return `/app${pathname.slice(prefix.length)}`;
  return pathname;
}

/**
 * Extrai o primeiro segmento do pathname caso não seja uma rota reservada do sistema.
 */
export function extractTenantSlugFromPath(pathname: string): string | null {
  const seg = pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
  if (!seg || isReservedSlug(seg)) return null;
  if (!/^[a-z0-9]{2,25}$/.test(seg)) return null;
  return seg;
}
