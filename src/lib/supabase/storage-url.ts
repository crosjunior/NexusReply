/**
 * Utilitário centralizado para construir e normalizar URLs públicas do Supabase Storage.
 *
 * Em ambientes Docker, o cliente server-side `admin()` conecta usando `SUPABASE_INTERNAL_URL`
 * (ex.: `http://nr-supabase-kong:8000`), portanto `db.storage.from(...).getPublicUrl(...)`
 * retorna uma URL inacessível para o navegador. Este módulo garante que toda URL pública
 * seja gerada e/ou reescrita usando `NEXT_PUBLIC_SUPABASE_URL`.
 */

const PUBLIC_STORAGE_SEGMENT = "/storage/v1/object/public/";

function getConfiguredPublicSupabaseBase(): string {
  const raw = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  return raw.replace(/\/+$/, "");
}

function getConfiguredInternalSupabaseBase(): string {
  const raw = (process.env.SUPABASE_INTERNAL_URL ?? "").trim();
  return raw.replace(/\/+$/, "");
}

/**
 * Monta a URL pública de um objeto no Supabase Storage usando sempre `NEXT_PUBLIC_SUPABASE_URL`.
 */
export function buildPublicStorageUrl(
  bucket: string,
  objectPath: string,
  publicBaseOverride?: string,
): string {
  const base = (publicBaseOverride ?? getConfiguredPublicSupabaseBase()).replace(/\/+$/, "");
  const cleanBucket = encodeURIComponent(bucket.replace(/^\/+|\/+$/g, ""));
  const cleanPath = objectPath
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  if (!base) {
    return `${PUBLIC_STORAGE_SEGMENT}${cleanBucket}/${cleanPath}`;
  }
  return `${base}${PUBLIC_STORAGE_SEGMENT}${cleanBucket}/${cleanPath}`;
}

/**
 * Detecta se um hostname parece interno (Docker/rede privada/localhost) e reescreve
 * URLs do Supabase Storage para o domínio público configurado em `NEXT_PUBLIC_SUPABASE_URL`.
 */
function isInternalStorageOrigin(urlObj: URL, internalBase: string): boolean {
  if (internalBase) {
    try {
      const internal = new URL(internalBase);
      if (urlObj.origin.toLowerCase() === internal.origin.toLowerCase()) {
        return true;
      }
    } catch {
      // ignora URL malformada
    }
  }

  const host = urlObj.hostname.toLowerCase();
  // Hosts internos típicos de Docker Compose / Supabase self-hosted
  if (
    host === "nr-supabase-kong" ||
    host === "supabase-kong" ||
    host === "kong" ||
    host.endsWith(".internal") ||
    host.endsWith(".local") ||
    (!host.includes(".") && host !== "localhost")
  ) {
    return true;
  }
  return false;
}

/**
 * Reescreve uma URL de storage interna (ex.: `http://nr-supabase-kong:8000/storage/v1/object/public/...`)
 * para a URL pública (`NEXT_PUBLIC_SUPABASE_URL`), preservando intactas URLs externas ou relativas válidas.
 */
export function rewriteInternalStorageUrl(
  rawUrl: string,
  publicBaseOverride?: string,
  internalBaseOverride?: string,
): string {
  const trimmed = rawUrl.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return rawUrl;

  const idx = trimmed.indexOf(PUBLIC_STORAGE_SEGMENT);
  if (idx === -1) return rawUrl;

  const publicBase = (publicBaseOverride ?? getConfiguredPublicSupabaseBase()).replace(/\/+$/, "");
  if (!publicBase) return rawUrl;

  try {
    const parsed = new URL(trimmed);
    const publicParsed = new URL(publicBase);
    if (parsed.origin.toLowerCase() === publicParsed.origin.toLowerCase()) {
      return trimmed;
    }

    const internalBase = (internalBaseOverride ?? getConfiguredInternalSupabaseBase()).replace(/\/+$/, "");
    if (isInternalStorageOrigin(parsed, internalBase)) {
      const suffix = trimmed.slice(idx);
      return `${publicBase}${suffix}`;
    }
  } catch {
    return rawUrl;
  }

  return rawUrl;
}

/**
 * Percorre recursivamente objetos/arrays JSON (ex.: `cms_items.data`, `slides`, `items`, `images`)
 * e reescreve qualquer URL interna de storage para a URL pública.
 */
export function sanitizeStorageUrlsDeep<T>(
  value: T,
  publicBaseOverride?: string,
  internalBaseOverride?: string,
): T {
  if (typeof value === "string") {
    return rewriteInternalStorageUrl(value, publicBaseOverride, internalBaseOverride) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeStorageUrlsDeep(item, publicBaseOverride, internalBaseOverride)) as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeStorageUrlsDeep(v, publicBaseOverride, internalBaseOverride);
    }
    return out as T;
  }
  return value;
}
