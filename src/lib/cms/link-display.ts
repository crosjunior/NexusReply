import type { LinkOrigemTipo } from "./types";

export const TRACKED_LINK_ORIGEM_LABELS: Record<LinkOrigemTipo, string> = {
  evento: "Evento",
  campanha: "Campanha / Oferta",
  programacao: "Programação",
  banner: "Banner",
  diretorio: "Loja / Diretório",
  fallback: "Link oficial",
  faq: "FAQ / Dúvida",
};

export interface TrackedLinkDisplayInput {
  codigo_curto: string;
  url_destino_original: string;
  origem_tipo: LinkOrigemTipo | string;
  origem_id?: string | null;
  friendly_label?: string | null;
  total_envios?: number;
  total_cliques?: number;
}

export interface TrackedLinkDisplay {
  title: string;
  categoryLabel: string;
  displayUrl: string;
  shortPath: string;
  tooltip: string;
}

function titleCaseSegment(segment: string): string {
  const cleaned = decodeURIComponent(segment)
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned
    .split(" ")
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ""))
    .join(" ");
}

export function inferLabelFromOrigemId(origemId?: string | null): string | null {
  const raw = (origemId ?? "").trim().toLowerCase();
  if (!raw) return null;
  if (raw.startsWith("cinema_")) return "Programação / Cinema";
  if (raw.startsWith("locacao_")) return "Comercial / Locação";
  if (raw.startsWith("estacionamento_")) return "Estacionamento";
  if (raw.startsWith("horarios_")) return "Horários de Funcionamento";
  if (raw.startsWith("mapa_")) return "Mapa / Como Chegar";
  return null;
}

export function deriveFriendlyLinkTitle(input: {
  url: string;
  origemTipo?: string | null;
  origemId?: string | null;
  explicitLabel?: string | null;
}): { title: string; displayUrl: string } {
  const explicit = input.explicitLabel?.trim();
  const origemHint = inferLabelFromOrigemId(input.origemId);
  const rawUrl = (input.url ?? "").trim();

  let host = "";
  let pathParts: string[] = [];

  try {
    const parsed = new URL(rawUrl);
    host = parsed.hostname.replace(/^www\./i, "");
    pathParts = parsed.pathname
      .split("/")
      .map((p) => p.trim())
      .filter(Boolean);
  } catch {
    host = rawUrl.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[?#]/)[0] || rawUrl;
  }

  const displayUrl =
    pathParts.length > 0 ? `${host}/${pathParts.slice(0, 2).join("/")}` : host || rawUrl;

  if (explicit) {
    return { title: explicit, displayUrl };
  }
  if (origemHint) {
    return { title: origemHint, displayUrl };
  }

  const lowerHost = host.toLowerCase();
  if (lowerHost.includes("instagram.com")) {
    const handle = pathParts[0] && !["p", "reel", "stories", "explore"].includes(pathParts[0].toLowerCase())
      ? `@${pathParts[0]}`
      : "";
    return { title: handle ? `Instagram (${handle})` : "Instagram Oficial", displayUrl };
  }
  if (lowerHost.includes("wa.me") || lowerHost.includes("whatsapp.com")) {
    return { title: "WhatsApp Oficial", displayUrl };
  }
  if (lowerHost.includes("maps.google.") || lowerHost.includes("goo.gl") || lowerHost.includes("maps.app.goo.gl")) {
    return { title: "Mapa / Como Chegar", displayUrl };
  }
  if (lowerHost.includes("youtube.com") || lowerHost.includes("youtu.be")) {
    return { title: "Vídeo no YouTube", displayUrl };
  }

  if (pathParts.length > 0) {
    const lastSeg = pathParts[pathParts.length - 1];
    const readable = titleCaseSegment(lastSeg);
    if (readable && readable.length >= 2 && !/^\d+$/.test(readable)) {
      return { title: readable, displayUrl };
    }
  }

  if (input.origemTipo === "fallback") {
    return { title: host ? `Site oficial (${host})` : "Site oficial", displayUrl };
  }

  return { title: host || "Link rastreado", displayUrl };
}

export function formatTrackedLinkDisplay(link: TrackedLinkDisplayInput): TrackedLinkDisplay {
  const categoryLabel =
    TRACKED_LINK_ORIGEM_LABELS[link.origem_tipo as LinkOrigemTipo] ?? "Link rastreado";
  const { title, displayUrl } = deriveFriendlyLinkTitle({
    url: link.url_destino_original,
    origemTipo: link.origem_tipo,
    origemId: link.origem_id,
    explicitLabel: link.friendly_label,
  });
  const shortPath = link.codigo_curto ? `/r/${link.codigo_curto}` : "";
  const enviosInfo =
    typeof link.total_envios === "number" ? ` · ${link.total_envios} envio(s)` : "";
  const clicksInfo =
    typeof link.total_cliques === "number" ? ` · ${link.total_cliques} clique(s)` : "";
  const tooltip = `${title} (${categoryLabel}) — Destino: ${link.url_destino_original}${shortPath ? ` · Link curto: ${shortPath}` : ""}${enviosInfo}${clicksInfo}`;

  return {
    title,
    categoryLabel,
    displayUrl,
    shortPath,
    tooltip,
  };
}
