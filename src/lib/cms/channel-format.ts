export type ChannelOrigin = "whatsapp" | "instagram" | "webchat";

export interface WebchatQuickAction {
  label: string;
  payload: string;
}

/**
 * Converte links markdown `[texto](url)` em formato limpo para canais de mensageria
 * que não renderizam markdown clicável (WhatsApp e Instagram Direct).
 */
function stripMarkdownLinksToPlain(text: string): string {
  return text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, (_match, label: string, url: string) => {
    const cleanLabel = label.trim();
    const cleanUrl = url.trim();
    if (!cleanLabel || cleanLabel.toLowerCase() === cleanUrl.toLowerCase()) {
      return cleanUrl;
    }
    return `${cleanLabel}: ${cleanUrl}`;
  });
}

/**
 * Normaliza blocos de texto para manter parágrafos curtos (2-3 linhas)
 * e listas numeradas simples (`1. `, `2. `).
 */
function normalizeWhitespaceAndLists(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Formata a resposta final de acordo com as capacidades do canal de destino:
 * - `whatsapp`: converte `[texto](url)` -> `texto: url`, `**negrito**` -> `*negrito*`,
 *   mantém parágrafos curtos e listas numeradas simples.
 * - `instagram`: converte `[texto](url)` -> `texto: url`, remove marcações `**`/`__`/`#`
 *   para texto limpo, mantém parágrafos curtos e listas numeradas simples.
 * - `webchat`: preserva links markdown clicáveis e URLs limpas.
 */
export function formatMessageForChannel(channel: ChannelOrigin, text: string): string {
  const raw = (text ?? "").trim();
  if (!raw) return "";

  if (channel === "webchat") {
    return normalizeWhitespaceAndLists(raw);
  }

  let formatted = stripMarkdownLinksToPlain(raw);

  // Converte cabeçalhos markdown (# Título)
  if (channel === "whatsapp") {
    formatted = formatted.replace(/^#{1,6}\s+(.+)$/gm, "*$1*");
    // **negrito** ou __negrito__ -> *negrito* (padrão WhatsApp)
    formatted = formatted.replace(/\*\*([^*\n]+)\*\*/g, "*$1*");
    formatted = formatted.replace(/__([^_\n]+)__/g, "*$1*");
  } else {
    // Instagram Direct não renderiza markdown: remove cabeçalhos e negrito/itálico
    formatted = formatted.replace(/^#{1,6}\s+(.+)$/gm, "$1");
    formatted = formatted.replace(/\*\*([^*\n]+)\*\*/g, "$1");
    formatted = formatted.replace(/__([^_\n]+)__/g, "$1");
    formatted = formatted.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1$2");
  }

  // Remove crases de código inline preservando conteúdo
  formatted = formatted.replace(/`([^`\n]+)`/g, "$1");

  return normalizeWhitespaceAndLists(formatted);
}

/**
 * Higieniza e retorna ações rápidas (quick actions) para o Webchat.
 */
export function buildWebchatQuickActions(
  options: Array<{ label: string; payload: string }>,
): Array<{ label: string; payload: string }> {
  if (!Array.isArray(options) || options.length === 0) return [];
  const seen = new Set<string>();
  const out: Array<{ label: string; payload: string }> = [];

  for (const opt of options) {
    const label = String(opt?.label ?? "").trim();
    const payload = String(opt?.payload ?? "").trim();
    if (!label || !payload) continue;
    const key = `${label.toLowerCase()}::${payload.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, payload });
  }

  return out;
}
