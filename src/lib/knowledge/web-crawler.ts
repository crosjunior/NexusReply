import { createHash } from "node:crypto";

export interface CrawledPage {
  url: string;
  rootUrl: string;
  title: string;
  text: string;
  contentHash: string;
}

const SKIP_EXTENSIONS = /\.(jpg|jpeg|png|gif|webp|svg|ico|pdf|zip|rar|mp4|mp3|wav|woff2?|ttf|eot|css|js|xml|json)(\?|$)/i;
const PRIORITY_PATH_RE = /(loja|store|cinema|filme|cartaz|programac|evento|promoc|horario|funcionamento|gastron|aliment|servico|contato|mapa|piso|estacionamento)/i;

export function isSafePublicHttpUrl(raw: string): URL | null {
  try {
    const normalized = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
    const u = new URL(normalized);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h.endsWith(".local") ||
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      h === "::1"
    ) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

export function sha256Text(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/**
 * Extrai texto estruturado de HTML, incluindo título, meta description e dados JSON-LD (horários, filmes, eventos, lojas).
 */
export function extractRichTextFromHtml(html: string, pageUrl: string): { title: string; text: string; links: string[] } {
  const titleMatch =
    html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ??
    pageUrl;
  const title = decodeEntities(titleMatch).replace(/\s+/g, " ").trim().slice(0, 180) || pageUrl;

  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
    "";

  // 1. JSON-LD (Schema.org: Store, Movie, Event, OpeningHoursSpecification, LocalBusiness)
  const jsonLdBlocks: string[] = [];
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const rawJson = m[1]?.trim();
    if (rawJson && rawJson.length < 30_000) {
      try {
        const parsed = JSON.parse(rawJson);
        jsonLdBlocks.push(JSON.stringify(parsed));
      } catch {
        /* ignore invalid json-ld */
      }
    }
  }

  // 2. Links internos do mesmo domínio
  const links: string[] = [];
  let baseOrigin = "";
  try {
    baseOrigin = new URL(pageUrl).origin;
  } catch {
    baseOrigin = "";
  }
  if (baseOrigin) {
    for (const m of html.matchAll(/<a\b[^>]+href=["']([^"'#]+)["']/gi)) {
      const href = m[1]?.trim();
      if (!href || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("javascript:")) continue;
      try {
        const resolved = new URL(href, pageUrl);
        if (resolved.origin === baseOrigin && !SKIP_EXTENSIONS.test(resolved.pathname)) {
          resolved.hash = "";
          links.push(resolved.toString());
        }
      } catch {
        /* ignore invalid href */
      }
    }
  }

  // 3. Limpeza preservando quebras estruturais para manter lojas, categorias, horários e preços legíveis
  let body = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|br)>/gi, "\n")
    .replace(/<(br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<[^>]+>/g, " ");

  body = decodeEntities(body)
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const parts = [
    `Fonte: ${pageUrl}`,
    `Título: ${title}`,
    descMatch ? `Resumo: ${decodeEntities(descMatch).trim()}` : "",
    body,
    jsonLdBlocks.length > 0 ? `\nDados Estruturados (Schema.org):\n${jsonLdBlocks.join("\n")}` : "",
  ].filter(Boolean);

  return {
    title,
    text: parts.join("\n").slice(0, 120_000),
    links: Array.from(new Set(links)),
  };
}

async function fetchPageHtml(url: string, timeoutMs = 6000): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "NexusReply-Crawler/2.0 (+https://nexusia.work)",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const ctype = res.headers.get("content-type") ?? "";
    if (!ctype.includes("text/") && !ctype.includes("xml") && !ctype.includes("html")) return null;
    return await res.text();
  } catch {
    return null;
  }
}

async function discoverSitemapUrls(origin: string, limit = 25): Promise<string[]> {
  try {
    const res = await fetch(`${origin}/sitemap.xml`, {
      headers: { "User-Agent": "NexusReply-Crawler/2.0" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const urls: string[] = [];
    for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/gi)) {
      const loc = m[1]?.trim();
      if (loc && loc.startsWith(origin) && !SKIP_EXTENSIONS.test(loc)) {
        urls.push(loc);
      }
    }
    return sortPriorityUrls(Array.from(new Set(urls))).slice(0, limit);
  } catch {
    return [];
  }
}

export function sortPriorityUrls(urls: string[]): string[] {
  return [...urls].sort((a, b) => {
    const aPri = PRIORITY_PATH_RE.test(a) ? 0 : 1;
    const bPri = PRIORITY_PATH_RE.test(b) ? 0 : 1;
    if (aPri !== bPri) return aPri - bPri;
    return a.length - b.length;
  });
}

/**
 * Varre o site inicial + subpáginas internas (lojas, cinema, eventos, promoções, horários)
 * com paralelismo controlado para máxima velocidade e baixo custo.
 */
export async function crawlWebsiteRecursive(
  seedUrl: string,
  opts?: { maxPages?: number; concurrency?: number },
): Promise<CrawledPage[]> {
  const parsedSeed = isSafePublicHttpUrl(seedUrl);
  if (!parsedSeed) return [];

  const maxPages = Math.min(opts?.maxPages ?? 20, 30);
  const concurrency = Math.min(opts?.concurrency ?? 6, 8);
  const normalizedSeed = parsedSeed.toString();

  const visited = new Set<string>();
  const queue: string[] = [normalizedSeed];
  const results: CrawledPage[] = [];

  // Descoberta rápida via sitemap em paralelo com a página inicial
  const [seedHtml, sitemapUrls] = await Promise.all([
    fetchPageHtml(normalizedSeed, 7000),
    discoverSitemapUrls(parsedSeed.origin, maxPages),
  ]);

  visited.add(normalizedSeed);
  if (seedHtml) {
    const extracted = extractRichTextFromHtml(seedHtml, normalizedSeed);
    results.push({
      url: normalizedSeed,
      rootUrl: normalizedSeed,
      title: extracted.title,
      text: extracted.text,
      contentHash: sha256Text(extracted.text),
    });
    for (const lnk of sortPriorityUrls([...extracted.links, ...sitemapUrls])) {
      if (!visited.has(lnk) && !queue.includes(lnk)) queue.push(lnk);
    }
  } else {
    for (const lnk of sitemapUrls) {
      if (!visited.has(lnk) && !queue.includes(lnk)) queue.push(lnk);
    }
  }

  // Remove o seed da fila pois já foi processado
  queue.shift();

  while (queue.length > 0 && results.length < maxPages) {
    const remaining = maxPages - results.length;
    const batch = queue.splice(0, Math.min(concurrency, remaining));
    for (const u of batch) visited.add(u);

    const htmls = await Promise.all(batch.map((u) => fetchPageHtml(u, 5500)));
    for (let i = 0; i < batch.length; i++) {
      const pageUrl = batch[i];
      const html = htmls[i];
      if (!html) continue;
      const extracted = extractRichTextFromHtml(html, pageUrl);
      if (extracted.text.length < 80) continue;

      results.push({
        url: pageUrl,
        rootUrl: normalizedSeed,
        title: extracted.title,
        text: extracted.text,
        contentHash: sha256Text(extracted.text),
      });

      if (results.length + queue.length < maxPages * 2) {
        for (const lnk of sortPriorityUrls(extracted.links)) {
          if (!visited.has(lnk) && !queue.includes(lnk)) queue.push(lnk);
        }
      }
    }
  }

  return results;
}
