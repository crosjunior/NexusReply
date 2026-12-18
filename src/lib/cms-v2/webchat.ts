export interface WebchatLandingConfigLike {
  is_enabled?: boolean | null;
  show_on_landing_pages?: boolean | null;
  landing_page_slugs?: string[] | null;
}

/**
 * Determina se o balão do Chatbot do Site deve ser injetado automaticamente
 * na Landing Page informada (`/lp/<slug>`).
 */
export function isWebchatEnabledForLandingPage(
  cfg: WebchatLandingConfigLike | null | undefined,
  siteSlug: string,
): boolean {
  if (!cfg?.is_enabled) return false;
  if (!cfg.show_on_landing_pages) return false;
  const clean = siteSlug.trim().toLowerCase();
  if (!clean) return false;
  const slugs = Array.isArray(cfg.landing_page_slugs)
    ? cfg.landing_page_slugs.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
    : [];
  if (slugs.length === 0) return false;
  return slugs.includes(clean);
}

/**
 * Injeta o script do widget de chat antes de `</body>` no HTML da Landing Page
 * sem duplicar caso já exista um `<script src="/widget.js">`.
 */
export function injectWebchatWidgetScript(html: string, publicKey: string): string {
  const safeKey = publicKey.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeKey) return html;
  if (/src=["'][^"']*\/widget\.js["']/i.test(html)) return html;
  const tag = `\n<script src="/widget.js" data-workspace="${safeKey}" async></script>\n`;
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${tag}</body>`);
  }
  return `${html}${tag}`;
}

function escapeAttr(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
}

/**
 * Injeta o script `/widget/nexus-chat.js` (que carrega o iframe oficial `WebchatIframeClient`)
 * antes de `</body>`, passando `data-workspace`, `data-empreendimento-slug`, `data-canal="webchat"`
 * e `data-color` sem duplicar se já existir `/widget/nexus-chat.js` ou `/widget.js`.
 */
export function injectUnifiedWebchatScript(
  html: string,
  opts: {
    publicKey?: string | null;
    empreendimentoSlug?: string | null;
    primaryColor?: string | null;
  },
): string {
  const safeKey = opts.publicKey ? opts.publicKey.replace(/[^a-zA-Z0-9_-]/g, "") : "";
  const safeSlug = opts.empreendimentoSlug ? escapeAttr(opts.empreendimentoSlug.trim()) : "";
  if (!safeKey && !safeSlug) return html;
  if (
    /src=["'][^"']*\/widget\/nexus-chat\.js["']/i.test(html) ||
    /src=["'][^"']*\/widget\.js["']/i.test(html)
  ) {
    return html;
  }
  const rawColor = (opts.primaryColor || "").trim();
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : "#2563eb";
  const wsAttr = safeKey ? ` data-workspace="${safeKey}"` : "";
  const slugAttr = safeSlug ? ` data-empreendimento-slug="${safeSlug}"` : "";
  const tag = `\n<script src="/widget/nexus-chat.js"${wsAttr}${slugAttr} data-canal="webchat" data-color="${safeColor}" async></script>\n`;
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${tag}</body>`);
  }
  return `${html}${tag}`;
}
