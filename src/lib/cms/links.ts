import "server-only";
import { randomBytes } from "crypto";
import { admin } from "../supabase/admin";
import { env } from "../env";
import type { LinkOrigemTipo } from "./types";
import { formatTrackedLinkDisplay } from "./link-display";

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export function generateShortCode(length = 7): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += BASE62[bytes[i] % BASE62.length];
  }
  return out;
}

/** Anexa parâmetros UTM sem sobrescrever ou duplicar UTMs já existentes na URL original. */
export function appendUtmParams(
  originalUrl: string,
  utm: { utm_source?: string | null; utm_medium?: string | null; utm_campaign?: string | null },
): string {
  try {
    const parsed = new URL(originalUrl);
    if (utm.utm_source && !parsed.searchParams.has("utm_source")) {
      parsed.searchParams.set("utm_source", utm.utm_source);
    }
    if (utm.utm_medium && !parsed.searchParams.has("utm_medium")) {
      parsed.searchParams.set("utm_medium", utm.utm_medium);
    }
    if (utm.utm_campaign && !parsed.searchParams.has("utm_campaign")) {
      parsed.searchParams.set("utm_campaign", utm.utm_campaign);
    }
    return parsed.toString();
  } catch {
    return originalUrl;
  }
}

export interface TrackedLinkResult {
  shortUrl: string;
  codigoCurto: string;
  linkId: string | null;
}

/**
 * Reutiliza ou cria um registro em `links_rastreaveis`, incrementa `total_envios`
 * e devolve a URL curta `/r/:codigo_curto` para uso pelo agente.
 */
export async function gerarLinkRastreado(opts: {
  workspaceId: string;
  empreendimentoId?: string | null;
  url: string;
  origemTipo: LinkOrigemTipo;
  origemId?: string | null;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string | null;
  baseUrl?: string;
}): Promise<TrackedLinkResult> {
  const rawUrl = opts.url.trim();
  const base = (opts.baseUrl ?? env.appUrl).replace(/\/+$/, "");

  if (!/^https?:\/\//i.test(rawUrl) || rawUrl.startsWith(`${base}/r/`)) {
    return { shortUrl: rawUrl, codigoCurto: "", linkId: null };
  }

  const utmSource = (opts.utmSource || "agente_ia").trim();
  const utmMedium = (opts.utmMedium || "whatsapp").trim();
  const utmCampaign = opts.utmCampaign?.trim() || null;
  const origemId = opts.origemId?.trim() || null;
  const empId = opts.empreendimentoId || null;

  try {
    const db = admin();

    let lookup = db
      .from("links_rastreaveis")
      .select("id, codigo_curto, total_envios")
      .eq("workspace_id", opts.workspaceId)
      .eq("url_destino_original", rawUrl)
      .eq("origem_tipo", opts.origemTipo)
      .eq("utm_medium", utmMedium);

    lookup = empId ? lookup.eq("empreendimento_id", empId) : lookup.is("empreendimento_id", null);
    lookup = origemId ? lookup.eq("origem_id", origemId) : lookup.is("origem_id", null);

    const { data: existing, error: findErr } = await lookup.maybeSingle();
    if (findErr) {
      return {
        shortUrl: appendUtmParams(rawUrl, { utm_source: utmSource, utm_medium: utmMedium, utm_campaign: utmCampaign }),
        codigoCurto: "",
        linkId: null,
      };
    }

    let linkId: string | null = existing?.id ?? null;
    let codigoCurto: string = existing?.codigo_curto ?? "";

    if (!linkId) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const candidate = generateShortCode(7);
        const { data: created, error: insertErr } = await db
          .from("links_rastreaveis")
          .insert({
            codigo_curto: candidate,
            workspace_id: opts.workspaceId,
            empreendimento_id: empId,
            url_destino_original: rawUrl,
            origem_tipo: opts.origemTipo,
            origem_id: origemId,
            utm_source: utmSource,
            utm_medium: utmMedium,
            utm_campaign: utmCampaign,
          })
          .select("id, codigo_curto")
          .single();

        if (!insertErr && created) {
          linkId = created.id as string;
          codigoCurto = created.codigo_curto as string;
          break;
        }
        // Em caso de corrida no índice único, reconsulta antes de tentar outro código
        const { data: raced } = await lookup.maybeSingle();
        if (raced) {
          linkId = raced.id as string;
          codigoCurto = raced.codigo_curto as string;
          break;
        }
      }
    }

    if (!linkId || !codigoCurto) {
      return {
        shortUrl: appendUtmParams(rawUrl, { utm_source: utmSource, utm_medium: utmMedium, utm_campaign: utmCampaign }),
        codigoCurto: "",
        linkId: null,
      };
    }

    const { error: rpcErr } = await db.rpc("registrar_envio_link", { p_link_id: linkId });
    if (rpcErr) {
      const nextEnvios = Number(existing?.total_envios ?? 0) + 1;
      await db.from("links_rastreaveis").update({ total_envios: nextEnvios }).eq("id", linkId);
    }

    return {
      shortUrl: `${base}/r/${codigoCurto}`,
      codigoCurto,
      linkId,
    };
  } catch {
    return {
      shortUrl: appendUtmParams(rawUrl, { utm_source: utmSource, utm_medium: utmMedium, utm_campaign: utmCampaign }),
      codigoCurto: "",
      linkId: null,
    };
  }
}

/**
 * Converte quaisquer URLs externas presentes na resposta final do agente em links rastreáveis,
 * preservando URLs dentro de [[SEND_IMAGE:...]] e URLs já rastreadas.
 */
export async function replaceUrlsWithTrackedLinks(
  text: string,
  opts: {
    workspaceId: string;
    empreendimentoId?: string | null;
    utmMedium: string;
    utmCampaign?: string | null;
    linkHints?: Map<string, { origemTipo: LinkOrigemTipo; origemId?: string | null }>;
  },
): Promise<{ text: string; generatedCount: number }> {
  const base = env.appUrl.replace(/\/+$/, "");
  const protectedBlocks: string[] = [];
  const masked = text.replace(/\[\[(?:SEND_IMAGE|SCHEDULE|OPEN_TICKET|ROUTE):[^\]]+\]\]/g, (full) => {
    const idx = protectedBlocks.push(full) - 1;
    return `__NX_TAG_${idx}__`;
  });

  const urlRegex = /https?:\/\/[^\s)\]>"]+/gi;
  const matches = Array.from(new Set(masked.match(urlRegex) ?? []));
  let output = masked;
  let generatedCount = 0;

  for (const rawMatch of matches) {
    const cleanUrl = rawMatch.replace(/[.,;!?]+$/, "");
    const trailing = rawMatch.slice(cleanUrl.length);
    if (
      !cleanUrl ||
      cleanUrl.startsWith(`${base}/r/`) ||
      cleanUrl.startsWith(`${base}/portal/`) ||
      cleanUrl.startsWith(`${base}/api/public/appointments/`)
    ) {
      continue;
    }
    const hint = opts.linkHints?.get(cleanUrl);
    const tracked = await gerarLinkRastreado({
      workspaceId: opts.workspaceId,
      empreendimentoId: opts.empreendimentoId,
      url: cleanUrl,
      origemTipo: hint?.origemTipo ?? "faq",
      origemId: hint?.origemId ?? null,
      utmMedium: opts.utmMedium,
      utmCampaign: opts.utmCampaign ?? null,
      baseUrl: base,
    });
    if (tracked.linkId) {
      generatedCount++;
    }
    if (tracked.shortUrl && tracked.shortUrl !== cleanUrl) {
      output = output.split(rawMatch).join(`${tracked.shortUrl}${trailing}`);
    }
  }

  output = output.replace(/__NX_TAG_(\d+)__/g, (_, i) => protectedBlocks[Number(i)] ?? "");
  return { text: output, generatedCount };
}

export interface TrackedLinkCategoryStat {
  origemTipo: LinkOrigemTipo;
  envios: number;
  cliques: number;
  ctrPercent: number;
}

export interface TrackedLinkTopItem {
  id: string;
  codigo_curto: string;
  url_destino_original: string;
  origem_tipo: LinkOrigemTipo;
  origem_id?: string | null;
  friendly_label?: string | null;
  origem_label?: string;
  display_url?: string;
  total_envios: number;
  total_cliques: number;
}

export interface TrackedLinkStats30d {
  totalEnvios: number;
  totalCliques: number;
  ctrPercent: number;
  byCategory: TrackedLinkCategoryStat[];
  topLinks: TrackedLinkTopItem[];
}

export interface TrackedLinkStatsParams {
  workspaceId: string;
  empreendimentoId?: string | "todos";
  allowedEmpreendimentoIds?: string[] | null;
  startDate: string;
  endDate: string;
  topLimit?: number;
}

/**
 * Estatísticas generalizadas de links rastreáveis por período e empreendimento
 * (ou "todos" do grupo, respeitando `allowedEmpreendimentoIds`).
 */
export async function getTrackedLinksStats(
  params: TrackedLinkStatsParams,
): Promise<TrackedLinkStats30d> {
  const empty: TrackedLinkStats30d = {
    totalEnvios: 0,
    totalCliques: 0,
    ctrPercent: 0,
    byCategory: [],
    topLinks: [],
  };

  const { workspaceId, empreendimentoId = "todos", allowedEmpreendimentoIds, startDate, endDate, topLimit = 3 } = params;

  if (Array.isArray(allowedEmpreendimentoIds) && allowedEmpreendimentoIds.length === 0) {
    return empty;
  }

  try {
    const db = admin();
    const startDay = startDate.slice(0, 10);
    const endDay = endDate.slice(0, 10);
    const startIso = `${startDay}T00:00:00.000Z`;
    const endIso = `${endDay}T23:59:59.999Z`;

    let dailyQuery = db
      .from("links_metricas_diarias")
      .select("link_rastreavel_id, origem_tipo, envios, cliques")
      .eq("workspace_id", workspaceId)
      .gte("dia", startDay)
      .lte("dia", endDay);

    let eventsQuery = db
      .from("eventos_cliques_links")
      .select("link_rastreavel_id")
      .eq("workspace_id", workspaceId)
      .gte("clicado_em", startIso)
      .lte("clicado_em", endIso);

    let linksQuery = db
      .from("links_rastreaveis")
      .select("id, codigo_curto, url_destino_original, origem_tipo, origem_id, total_envios, total_cliques")
      .eq("workspace_id", workspaceId)
      .order("total_cliques", { ascending: false })
      .limit(50);

    if (empreendimentoId && empreendimentoId !== "todos") {
      dailyQuery = dailyQuery.eq("empreendimento_id", empreendimentoId);
      eventsQuery = eventsQuery.eq("empreendimento_id", empreendimentoId);
      linksQuery = linksQuery.eq("empreendimento_id", empreendimentoId);
    } else if (Array.isArray(allowedEmpreendimentoIds) && allowedEmpreendimentoIds.length > 0) {
      dailyQuery = dailyQuery.in("empreendimento_id", allowedEmpreendimentoIds);
      eventsQuery = eventsQuery.in("empreendimento_id", allowedEmpreendimentoIds);
      linksQuery = linksQuery.in("empreendimento_id", allowedEmpreendimentoIds);
    }

    const [dailyRes, eventsRes, linksRes] = await Promise.all([dailyQuery, eventsQuery, linksQuery]);
    if (dailyRes.error && eventsRes.error && linksRes.error) return empty;

    const catMap = new Map<LinkOrigemTipo, { envios: number; cliques: number }>();
    const periodClicksByLink = new Map<string, number>();
    const periodEnviosByLink = new Map<string, number>();

    let totalEnvios = 0;
    let totalCliques = 0;

    for (const row of dailyRes.data ?? []) {
      const cat = (row.origem_tipo || "faq") as LinkOrigemTipo;
      const linkId = String(row.link_rastreavel_id ?? "");
      const envios = Number(row.envios ?? 0);
      const cliques = Number(row.cliques ?? 0);
      totalEnvios += envios;
      totalCliques += cliques;
      if (linkId) {
        periodEnviosByLink.set(linkId, (periodEnviosByLink.get(linkId) ?? 0) + envios);
        periodClicksByLink.set(linkId, (periodClicksByLink.get(linkId) ?? 0) + cliques);
      }
      const cur = catMap.get(cat) ?? { envios: 0, cliques: 0 };
      cur.envios += envios;
      cur.cliques += cliques;
      catMap.set(cat, cur);
    }

    // Se `links_metricas_diarias` não tiver cliques registrados, usa `eventos_cliques_links` do período
    if (totalCliques === 0 && (eventsRes.data?.length ?? 0) > 0) {
      for (const ev of eventsRes.data ?? []) {
        const linkId = String(ev.link_rastreavel_id ?? "");
        totalCliques++;
        if (linkId) {
          periodClicksByLink.set(linkId, (periodClicksByLink.get(linkId) ?? 0) + 1);
        }
      }
    }

    const linksData = (linksRes.data ?? []) as TrackedLinkTopItem[];

    // Fallback de envios caso links_metricas_diarias ainda não tenha sido populada
    if (totalEnvios === 0 && linksData.length > 0) {
      totalEnvios = linksData.reduce((acc, l) => acc + Number(l.total_envios ?? 0), 0);
    }

    const byCategory = Array.from(catMap.entries())
      .map(([origemTipo, vals]) => ({
        origemTipo,
        envios: vals.envios,
        cliques: vals.cliques,
        ctrPercent: vals.envios > 0 ? Math.round((vals.cliques / vals.envios) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.cliques - a.cliques || b.envios - a.envios);

    const ctrPercent = totalEnvios > 0 ? Math.round((totalCliques / totalEnvios) * 1000) / 10 : 0;

    const rawTopLinks = linksData
      .map((l) => ({
        ...l,
        total_envios: periodEnviosByLink.get(l.id) ?? Number(l.total_envios ?? 0),
        total_cliques: periodClicksByLink.get(l.id) ?? Number(l.total_cliques ?? 0),
      }))
      .sort((a, b) => b.total_cliques - a.total_cliques || b.total_envios - a.total_envios)
      .slice(0, topLimit);

    // Resolve títulos amigáveis quando `origem_id` referencia entidade do CMS (diretório, evento, campanha, etc.)
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const idsByOrigem = new Map<LinkOrigemTipo, string[]>();
    for (const item of rawTopLinks) {
      if (item.origem_id && uuidRegex.test(item.origem_id)) {
        const list = idsByOrigem.get(item.origem_tipo) ?? [];
        list.push(item.origem_id);
        idsByOrigem.set(item.origem_tipo, list);
      }
    }

    const resolvedTitles = new Map<string, string>();
    const lookupTasks: Array<Promise<void>> = [];
    const loadTitles = (origem: LinkOrigemTipo, table: string, col: string) => {
      const ids = idsByOrigem.get(origem);
      if (!ids || ids.length === 0) return;
      lookupTasks.push(
        Promise.resolve(db.from(table).select(`id, ${col}`).in("id", ids))
          .then(({ data }) => {
            for (const row of (data ?? []) as unknown as Array<Record<string, unknown>>) {
              const id = row.id ? String(row.id) : "";
              const val = row[col] ? String(row[col]).trim() : "";
              if (id && val) resolvedTitles.set(`${origem}:${id}`, val);
            }
          })
          .catch(() => {
            /* ignore lookup fallback */
          }),
      );
    };

    loadTitles("diretorio", "diretorio_itens", "nome");
    loadTitles("evento", "agenda_eventos", "titulo");
    loadTitles("campanha", "campanhas_ofertas", "titulo");
    loadTitles("programacao", "programacao_dinamica", "titulo");
    loadTitles("banner", "lp_banners", "titulo");
    if (lookupTasks.length > 0) {
      await Promise.all(lookupTasks);
    }

    const topLinks: TrackedLinkTopItem[] = rawTopLinks.map((l) => {
      const entityTitle = l.origem_id ? resolvedTitles.get(`${l.origem_tipo}:${l.origem_id}`) ?? null : null;
      const formatted = formatTrackedLinkDisplay({
        codigo_curto: l.codigo_curto,
        url_destino_original: l.url_destino_original,
        origem_tipo: l.origem_tipo,
        origem_id: l.origem_id,
        friendly_label: entityTitle,
        total_envios: l.total_envios,
        total_cliques: l.total_cliques,
      });
      return {
        ...l,
        friendly_label: formatted.title,
        origem_label: formatted.categoryLabel,
        display_url: formatted.displayUrl,
      };
    });

    return {
      totalEnvios,
      totalCliques,
      ctrPercent,
      byCategory,
      topLinks,
    };
  } catch {
    return empty;
  }
}

export async function getTrackedLinksStats30d(
  workspaceId: string,
  empreendimentoId: string,
): Promise<TrackedLinkStats30d> {
  const endDate = new Date().toISOString().slice(0, 10);
  const startDate = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  return getTrackedLinksStats({
    workspaceId,
    empreendimentoId,
    startDate,
    endDate,
    topLimit: 10,
  });
}
