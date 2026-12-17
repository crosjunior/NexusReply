/**
 * Parser puro de formatação rica para mensagens de chat (Webchat e Inbox).
 * - Remove asteriscos crus (`**`, `*`) e títulos markdown (`###`).
 * - Converte listas (`* `, `- `, `• `, `1. `) em blocos de tópicos estruturados.
 * - Destaca palavras-chave (`**termo**`, `*termo*` ou lista configurada) em azul.
 * - Destaca o nome do cliente/lead sempre em negrito.
 */

import { isGenericLeadName } from "@/lib/agents/conversation-policy";

export type InlineToken =
  | { type: "text"; value: string }
  | { type: "keyword"; value: string }
  | { type: "lead_name"; value: string }
  | { type: "link"; value: string; href: string };

export type ChatBlock =
  | { type: "paragraph"; tokens: InlineToken[] }
  | { type: "bullet_list"; items: InlineToken[][] }
  | { type: "ordered_list"; items: InlineToken[][] }
  | { type: "calendar_cta"; label: string; email?: string };

function normalizeCompare(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildLeadNameCandidates(contactName?: string | null): string[] {
  if (!contactName || isGenericLeadName(contactName)) return [];
  const full = contactName.trim();
  const first = full.split(/\s+/)[0] ?? "";
  const candidates: string[] = [];
  if (full.length >= 2) candidates.push(full);
  if (first.length >= 2 && normalizeCompare(first) !== normalizeCompare(full)) {
    candidates.push(first);
  }
  return candidates;
}

function isLeadNameMatch(text: string, candidates: string[]): boolean {
  if (candidates.length === 0) return false;
  const norm = normalizeCompare(text).replace(/[.,!?:;]+$/, "");
  return candidates.some((c) => normalizeCompare(c) === norm);
}

/**
 * Aplica detecção automática de nome do cliente (negrito) e palavras-chave extras (azul)
 * em um fragmento de texto puro.
 */
function tokenizePlainSegment(
  segment: string,
  leadCandidates: string[],
  highlightKeywords: string[],
): InlineToken[] {
  // Remove asteriscos soltos remanescentes
  const clean = segment.replace(/\*+/g, "");
  if (!clean) return [];

  const patterns: Array<{ regex: string; kind: "lead_name" | "keyword" }> = [];
  for (const name of leadCandidates) {
    patterns.push({ regex: escapeRegExp(name), kind: "lead_name" });
  }
  for (const kw of highlightKeywords) {
    const trimmed = kw.trim();
    if (trimmed.length >= 3) {
      patterns.push({ regex: escapeRegExp(trimmed), kind: "keyword" });
    }
  }

  if (patterns.length === 0) {
    return [{ type: "text", value: clean }];
  }

  // Ordena do maior para o menor para preferir nome completo antes do primeiro nome
  patterns.sort((a, b) => b.regex.length - a.regex.length);
  const combined = new RegExp(
    `(?<![\\p{L}\\p{N}])(${patterns.map((p) => p.regex).join("|")})(?![\\p{L}\\p{N}])`,
    "giu",
  );

  const tokens: InlineToken[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = combined.exec(clean)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ type: "text", value: clean.slice(lastIdx, match.index) });
    }
    const matchedText = match[0];
    const kind = isLeadNameMatch(matchedText, leadCandidates) ? "lead_name" : "keyword";
    tokens.push({ type: kind, value: matchedText });
    lastIdx = match.index + matchedText.length;
  }

  if (lastIdx < clean.length) {
    tokens.push({ type: "text", value: clean.slice(lastIdx) });
  }

  return tokens;
}

export function parseInlineTokens(
  line: string,
  opts?: { contactName?: string | null; highlightKeywords?: string[] },
): InlineToken[] {
  const leadCandidates = buildLeadNameCandidates(opts?.contactName);
  const highlightKeywords = opts?.highlightKeywords ?? [];

  // Match URLs, **destaque** ou *destaque* (sem espaços logo após/antes do *)
  const tokenRe =
    /(https?:\/\/[^\s<>()]+)|\*\*([^*\n]+?)\*\*|(?<!\*)\*([^*\s][^*\n]*?[^*\s]|[^*\s])\*|__([^_\n]+?)__/g;

  const tokens: InlineToken[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIdx) {
      tokens.push(
        ...tokenizePlainSegment(line.slice(lastIdx, match.index), leadCandidates, highlightKeywords),
      );
    }

    if (match[1]) {
      const rawUrl = match[1].replace(/[.,;:!?)]+$/, "");
      const trailing = match[1].slice(rawUrl.length);
      tokens.push({ type: "link", value: rawUrl, href: rawUrl });
      if (trailing) tokens.push({ type: "text", value: trailing });
    } else {
      const inner = (match[2] ?? match[3] ?? match[4] ?? "").replace(/\*+/g, "").trim();
      if (inner) {
        tokens.push({
          type: isLeadNameMatch(inner, leadCandidates) ? "lead_name" : "keyword",
          value: inner,
        });
      }
    }

    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < line.length) {
    tokens.push(...tokenizePlainSegment(line.slice(lastIdx), leadCandidates, highlightKeywords));
  }

  return tokens;
}

const BULLET_LINE_RE = /^\s*(?:[•▪◦–—-]|\*(?!\*))\s+(.+)$/;
const ORDERED_LINE_RE = /^\s*\d+[.)]\s+(.+)$/;
const HEADING_RE = /^\s*#{1,6}\s+(.+)$/;
const CALENDAR_CTA_RE = /^\[\[CALENDAR_CTA:([^|\]]+)(?:\|([^\]]*))?\]\]$/i;
const LEGACY_ICS_LINE_RE =
  /^(?:📎\s*)?(?:Adicionar\s+[àa]\s+agenda(?:\s*\(\.ics\))?\s*:\s*)?https?:\/\/[^\s]+\/api\/public\/appointments\/[^\s]+\/ics[^\s]*$/i;

/**
 * Converte texto bruto de mensagem em blocos estruturados prontos para renderização limpa.
 */
export function parseChatMessageBlocks(
  rawText: string,
  opts?: { contactName?: string | null; highlightKeywords?: string[] },
): ChatBlock[] {
  const normalized = (rawText || "")
    .replace(/\r\n/g, "\n")
    // Quebra bullets inline que alguns LLMs colocam na mesma linha (ex.: "... tais como: * **Item:**")
    .replace(/([.:;])\s+\*\s+(\*\*[^*\n]+?\*\*)/g, "$1\n* $2")
    .trim();

  if (!normalized) return [];

  const lines = normalized.split("\n");
  const blocks: ChatBlock[] = [];
  let currentBullets: InlineToken[][] = [];
  let currentOrdered: InlineToken[][] = [];
  let currentParagraphLines: string[] = [];

  const flushParagraph = () => {
    if (currentParagraphLines.length === 0) return;
    const joined = currentParagraphLines.join("\n").trim();
    if (joined) {
      blocks.push({ type: "paragraph", tokens: parseInlineTokens(joined, opts) });
    }
    currentParagraphLines = [];
  };

  const flushBullets = () => {
    if (currentBullets.length === 0) return;
    blocks.push({ type: "bullet_list", items: currentBullets });
    currentBullets = [];
  };

  const flushOrdered = () => {
    if (currentOrdered.length === 0) return;
    blocks.push({ type: "ordered_list", items: currentOrdered });
    currentOrdered = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      flushBullets();
      flushOrdered();
      continue;
    }

    const calendarCtaMatch = trimmed.match(CALENDAR_CTA_RE);
    if (calendarCtaMatch) {
      flushParagraph();
      flushBullets();
      flushOrdered();
      blocks.push({
        type: "calendar_cta",
        label: calendarCtaMatch[1].trim() || "Confirmar convite na agenda",
        email: calendarCtaMatch[2]?.trim() || undefined,
      });
      continue;
    }

    if (LEGACY_ICS_LINE_RE.test(trimmed)) {
      flushParagraph();
      flushBullets();
      flushOrdered();
      blocks.push({
        type: "calendar_cta",
        label: "Confirmar convite na agenda",
      });
      continue;
    }

    const headingMatch = trimmed.match(HEADING_RE);
    if (headingMatch) {
      flushParagraph();
      flushBullets();
      flushOrdered();
      blocks.push({
        type: "paragraph",
        tokens: parseInlineTokens(`**${headingMatch[1].replace(/\*+/g, "").trim()}**`, opts),
      });
      continue;
    }

    const bulletMatch = rawLine.match(BULLET_LINE_RE);
    if (bulletMatch) {
      flushParagraph();
      flushOrdered();
      currentBullets.push(parseInlineTokens(bulletMatch[1].trim(), opts));
      continue;
    }

    const orderedMatch = rawLine.match(ORDERED_LINE_RE);
    if (orderedMatch) {
      flushParagraph();
      flushBullets();
      currentOrdered.push(parseInlineTokens(orderedMatch[1].trim(), opts));
      continue;
    }

    flushBullets();
    flushOrdered();
    currentParagraphLines.push(trimmed);
  }

  flushParagraph();
  flushBullets();
  flushOrdered();

  return blocks;
}
