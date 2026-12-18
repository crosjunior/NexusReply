import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { resolveWidgetPublicOrigin } from "@/lib/webchat/public-leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const origin = resolveWidgetPublicOrigin(req.headers, req.nextUrl.origin, env.appUrl);

  const script = `(function(){
  "use strict";
  try {
    if (window.__NEXUS_UNIFIED_CHAT_MOUNTED) return;
    window.__NEXUS_UNIFIED_CHAT_MOUNTED = true;

    var scriptEl = document.currentScript || document.querySelector('script[src*="/widget/nexus-chat.js"]');
    var slug = (scriptEl && scriptEl.getAttribute("data-empreendimento-slug")) || document.documentElement.getAttribute("data-cms-site") || "";
    var canal = (scriptEl && scriptEl.getAttribute("data-canal")) || "webchat";
    var workspaceKey = (scriptEl && scriptEl.getAttribute("data-workspace")) || window.__NEXUS_PUBLIC_KEY || "";
    if (!slug && !workspaceKey) return;

    var base = ${JSON.stringify(origin)};
    try {
      if (scriptEl && scriptEl.src) {
        var resolved = new URL(scriptEl.src, window.location.href);
        if (/^https?:$/i.test(resolved.protocol) && !/^0\\.0\\.0\\.0$/i.test(resolved.hostname)) {
          base = resolved.origin;
        }
      }
    } catch (e) {}
    base = base.replace(/\\/+$/, "");

    function humanizeSlug(s) {
      return String(s || "")
        .replace(/[-_]+/g, " ")
        .replace(/\\b\\w/g, function(ch) { return ch.toUpperCase(); })
        .trim();
    }
    function buildInitials(name) {
      var parts = String(name || "").trim().split(/\\s+/).filter(Boolean);
      if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
      if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
      return "NX";
    }

    var rawTitle = (scriptEl && scriptEl.getAttribute("data-title")) || humanizeSlug(slug) || "Atendimento";
    var isCorporate = /corporat|empresarial|office|torre|comercial/i.test(slug + " " + rawTitle);
    var avatarUrl = (scriptEl && scriptEl.getAttribute("data-avatar")) || "";
    var whatsappUrl = (scriptEl && (scriptEl.getAttribute("data-whatsapp-url") || scriptEl.getAttribute("data-whatsapp"))) || "";
    var meta = {
      title: (scriptEl && scriptEl.getAttribute("data-assistant-title")) || (isCorporate ? "Concierge " + rawTitle : "Assistente " + rawTitle),
      subtitle: (scriptEl && scriptEl.getAttribute("data-subtitle")) || "Online agora · atendimento oficial",
      initials: buildInitials(rawTitle),
      avatarUrl: avatarUrl,
      whatsappUrl: whatsappUrl,
      bubble: (scriptEl && scriptEl.getAttribute("data-bubble")) || (isCorporate ? "Dúvidas sobre salas e lajes? Fale comigo" : "Precisa de ajuda? Pergunte aqui"),
      welcome: (scriptEl && scriptEl.getAttribute("data-welcome")) || ("Olá! Sou o assistente oficial de " + rawTitle + ". Como posso ajudar você hoje?")
    };

    var INITIAL_CHIPS = isCorporate
      ? [
          { label: "Salas e lajes disponíveis", payload: "Quais metragens de salas e lajes estão disponíveis?" },
          { label: "Agendar visita comercial", payload: "Quero agendar uma visita comercial" },
          { label: "Abrir chamado / manutenção", payload: "Preciso abrir um chamado de manutenção" }
        ]
      : [
          { label: "Horário de funcionamento", payload: "Qual o horário de funcionamento hoje?" },
          { label: "Encontrar uma loja", payload: "Quero encontrar uma loja" },
          { label: "Locação / comercial", payload: "Quero informações sobre locação de loja ou quiosque" },
          { label: "Abrir chamado (lojista)", payload: "Sou lojista e preciso abrir um chamado" }
        ];

    var SITE_ID = slug || workspaceKey;
    var LEGACY_SID_KEY = "nx_chat_sid_" + SITE_ID;
    var STATE_KEY = "nexus_webchat_v1_" + SITE_ID;

    var EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}/;
    var RATING_PROMPT_RE = /avaliar.*estrelas|1 a 5 estrelas|nota de 1 a 5|avalie.*atendimento.*1.*5|de 1 a 5/i;
    var ASK_NAME_RE = /qual\\s+(?:é\\s+|o\\s+)?seu\\s+nome|como\\s+posso\\s+te\\s+chamar|informe\\s+seu\\s+nome|seu\\s+nome\\s+completo|me\\s+diga\\s+seu\\s+nome/i;
    var GENERIC_NAMES = { visitante: 1, "visitante do site": 1, lead: 1, cliente: 1, usuario: 1, anonimo: 1, contato: 1, teste: 1 };

    function isValidEmail(v) {
      return Boolean(v && EMAIL_RE.test(String(v).trim()));
    }
    function isValidLeadName(v) {
      if (!v) return false;
      var clean = String(v).trim();
      if (clean.length < 2 || clean.length > 80) return false;
      if (EMAIL_RE.test(clean) || /\\d{3,}/.test(clean)) return false;
      var norm = clean.normalize ? clean.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase() : clean.toLowerCase();
      return !GENERIC_NAMES[norm];
    }
    function isValidLead(lead) {
      return Boolean(lead && isValidLeadName(lead.name) && isValidEmail(lead.email));
    }
    function isRatingPrompt(text, flag) {
      return Boolean(flag) || RATING_PROMPT_RE.test(String(text || ""));
    }
    function isWelcomeBackText(text) {
      return /^Ol[aá]\\s+novamente,/i.test(String(text || "").trim());
    }
    function cleanExtractedName(raw) {
      var trimmed = String(raw || "")
        .replace(/^(?:ol[aá]|oi|bom dia|boa tarde|boa noite)[,!.\\s-]*/i, "")
        .replace(/^(?:meu nome [eé]|me chamo|sou o|sou a|sou|nome:?)\\s+/i, "")
        .replace(/[,.;:!?-]+$/g, "")
        .trim();
      if (!trimmed) return null;
      var words = trimmed.split(/\\s+/).filter(Boolean);
      if (!words.length || words.length > 5) return null;
      if (/^(sim|n[aã]o|ok|obrigado|obrigada|quero|preciso|gostaria|qual|onde|quando)\\b/i.test(trimmed)) return null;
      var cand = words.join(" ");
      return isValidLeadName(cand) ? cand : null;
    }
    function extractLeadFromHistory(list, existing) {
      var name = existing && isValidLeadName(existing.name) ? existing.name.trim() : null;
      var email = existing && isValidEmail(existing.email) ? existing.email.trim().toLowerCase() : null;
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (!m || m.direction !== "in") continue;
        var text = String(m.text || "").trim();
        if (!text) continue;
        var em = text.match(EMAIL_RE);
        if (em) {
          email = em[0].toLowerCase();
          if (!name) {
            var before = text.slice(0, em.index).replace(/\\b(?:e-?mail|contato)\\s*:?\\s*$/i, "").trim();
            var ext = cleanExtractedName(before);
            if (ext) name = ext;
          }
        }
        if (!name) {
          var nm = text.match(/(?:meu nome [eé]|me chamo|sou o|sou a|nome\\s*:)\\s*([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ\\s'-]{1,50})/i);
          if (nm && nm[1]) {
            var part = nm[1].split(/[,.;!?\\n]|(?:\\s+(?:e\\s+meu|meu\\s+e-?mail|e-?mail|telefone|whatsapp)\\b)/i)[0] || "";
            var ext2 = cleanExtractedName(part);
            if (ext2) name = ext2;
          }
        }
        if (!name && i > 0) {
          var prev = list[i - 1];
          if (prev && prev.direction === "out" && ASK_NAME_RE.test(prev.text || "") && !em) {
            var ext3 = cleanExtractedName(text);
            if (ext3) name = ext3;
          }
        }
      }
      if (name && email && isValidLeadName(name) && isValidEmail(email)) {
        return { name: name, email: email };
      }
      return null;
    }

    function loadSavedState() {
      try {
        var raw = window.localStorage.getItem(STATE_KEY);
        if (!raw) return null;
        var p = JSON.parse(raw);
        if (!p || typeof p !== "object") return null;
        return {
          sessionId: typeof p.sessionId === "string" && p.sessionId.length >= 6 ? p.sessionId : "",
          messages: Array.isArray(p.messages) ? p.messages : [],
          identifiedLead: isValidLead(p.identifiedLead)
            ? { name: p.identifiedLead.name.trim(), email: p.identifiedLead.email.trim().toLowerCase() }
            : null,
          updatedAt: p.updatedAt || new Date().toISOString()
        };
      } catch (e) {
        return null;
      }
    }

    var savedState = loadSavedState();

    function getSessionId() {
      if (savedState && savedState.sessionId) return savedState.sessionId;
      try {
        var existing = window.localStorage.getItem(LEGACY_SID_KEY);
        if (existing && existing.length >= 6) return existing;
        var fresh = Math.random().toString(36).slice(2) + Date.now().toString(36);
        window.localStorage.setItem(LEGACY_SID_KEY, fresh);
        return fresh;
      } catch (e) {
        return Math.random().toString(36).slice(2) + Date.now().toString(36);
      }
    }
    var sessionId = getSessionId();
    var historyMsgs = savedState && Array.isArray(savedState.messages) ? savedState.messages.slice(-60) : [];
    var identifiedLead = (savedState && savedState.identifiedLead) || extractLeadFromHistory(historyMsgs, null);

    function persistState() {
      try {
        var detected = extractLeadFromHistory(historyMsgs, identifiedLead);
        if (detected) identifiedLead = detected;
        var cleanMsgs = historyMsgs.slice(-60).map(function(m) {
          return {
            id: m.id,
            direction: m.direction,
            text: m.text,
            isRatingPrompt: m.isRatingPrompt ? true : undefined,
            selectedRating: typeof m.selectedRating === "number" ? m.selectedRating : undefined,
            isWelcomeBack: m.isWelcomeBack ? true : undefined
          };
        });
        window.localStorage.setItem(
          STATE_KEY,
          JSON.stringify({
            sessionId: sessionId,
            messages: cleanMsgs,
            identifiedLead: identifiedLead,
            updatedAt: new Date().toISOString()
          })
        );
        window.localStorage.setItem(LEGACY_SID_KEY, sessionId);
      } catch (e) {}
    }

    function esc(s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, function(c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
      });
    }
    function safeHref(url) {
      var u = String(url || "").trim();
      return /^(https?:|mailto:|tel:|#|\\/)/i.test(u) ? u : "#";
    }
    function formatReply(text) {
      var html = esc(text);
      html = html.replace(/\\[([^\\]]+)\\]\\(([^)\\s]+)\\)/g, function(_, label, url) {
        var clean = safeHref(url.replace(/&amp;/g, "&"));
        var ext = /^https?:/i.test(clean) ? ' target="_blank" rel="noopener noreferrer"' : "";
        return '<a href="' + esc(clean) + '"' + ext + ">" + label + "</a>";
      });
      html = html.replace(/(^|[\\s(])(https?:\\/\\/[^\\s<)]+)/g, function(_, pre, url) {
        var clean = url.replace(/[.,;!?]+$/, "");
        var trail = url.slice(clean.length);
        return pre + '<a href="' + clean + '" target="_blank" rel="noopener noreferrer">' + clean + "</a>" + trail;
      });
      html = html.replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>");
      return html;
    }

    var WHATSAPP_SVG =
      '<svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><path d="M16.004 3.2c-7.058 0-12.8 5.742-12.8 12.8 0 2.256.59 4.458 1.71 6.394L3.2 28.8l6.586-1.726a12.75 12.75 0 0 0 6.218 1.61h.006c7.056 0 12.796-5.744 12.796-12.804 0-3.42-1.332-6.634-3.75-9.052A12.716 12.716 0 0 0 16.004 3.2Zm0 23.324h-.005a10.6 10.6 0 0 1-5.402-1.48l-.388-.23-3.908 1.024 1.044-3.81-.252-.402a10.576 10.576 0 0 1-1.625-5.616c0-5.858 4.766-10.624 10.63-10.624 2.838 0 5.506 1.106 7.512 3.114a10.557 10.557 0 0 1 3.112 7.514c0 5.858-4.768 10.62-10.624 10.62Zm5.826-7.958c-.318-.16-1.886-.93-2.178-1.036-.292-.106-.504-.16-.716.16-.212.318-.822 1.036-1.008 1.248-.186.212-.372.238-.69.08-.318-.16-1.346-.496-2.562-1.582-.948-.846-1.588-1.89-1.774-2.208-.186-.318-.02-.49.14-.648.144-.144.318-.372.478-.558.16-.186.212-.318.318-.53.106-.212.054-.398-.026-.558-.08-.16-.716-1.726-.982-2.364-.258-.622-.522-.538-.716-.548-.186-.01-.398-.012-.61-.012s-.558.08-.85.398c-.292.318-1.114 1.088-1.114 2.654s1.14 3.078 1.3 3.29c.16.212 2.244 3.428 5.436 4.806.76.328 1.352.524 1.814.67.762.242 1.456.208 2.004.126.612-.092 1.886-.77 2.152-1.514.266-.744.266-1.382.186-1.514-.08-.132-.292-.212-.61-.372Z"/></svg>';

    var STAR_SVG =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';

    function injectStyles() {
      if (document.getElementById("nx-unified-chat-css")) return;
      var style = document.createElement("style");
      style.id = "nx-unified-chat-css";
      style.textContent =
        "#cb-launch{position:fixed;right:20px;bottom:20px;z-index:2147483000;width:62px;height:62px;border:0;border-radius:50%;cursor:pointer;background:var(--cb-a,linear-gradient(120deg,#04213b,#0a4169));color:var(--cb-on,#fff);box-shadow:0 14px 40px -10px var(--cb-glow,rgba(10,65,105,.55));display:grid;place-items:center;transition:transform .35s cubic-bezier(.2,.8,.2,1)}" +
        "#cb-launch:hover{transform:scale(1.08) rotate(-4deg)}" +
        "#cb-launch svg{width:30px;height:30px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}" +
        "#cb-launch::before{content:'';position:absolute;inset:0;border-radius:50%;box-shadow:0 0 0 0 var(--cb-glow,rgba(10,65,105,.55));animation:nxcbping 2.4s infinite}" +
        "#cb-launch .dot{position:absolute;top:4px;right:4px;width:14px;height:14px;border-radius:50%;background:#22c55e;border:2px solid #fff}" +
        "#cb-launch .bubble{position:absolute;right:74px;bottom:12px;white-space:nowrap;padding:9px 14px;border-radius:14px 14px 4px 14px;background:#fff;color:#14171f;font:600 13px/1.2 system-ui,sans-serif;box-shadow:0 10px 30px -10px rgba(0,0,0,.35);animation:nxcbin .5s 1.2s both}" +
        "#cb-launch.open .bubble,#cb-launch.seen .bubble{display:none}" +
        "@keyframes nxcbping{70%{box-shadow:0 0 0 16px transparent}100%{box-shadow:0 0 0 0 transparent}}" +
        "@keyframes nxcbin{from{opacity:0;transform:translateY(8px)}}" +
        "#cb-panel{position:fixed;right:20px;bottom:94px;z-index:2147483001;width:min(395px,calc(100vw - 24px));height:min(620px,calc(100svh - 120px));display:flex;flex-direction:column;border-radius:22px;overflow:hidden;background:#fff;color:#14171f;font:14.5px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;box-shadow:0 30px 80px -20px rgba(0,0,0,.55);transform-origin:100% 100%;transform:scale(.85) translateY(20px);opacity:0;pointer-events:none;transition:transform .35s cubic-bezier(.2,.8,.2,1),opacity .25s}" +
        "#cb-panel.open{transform:none;opacity:1;pointer-events:auto}" +
        "#cb-panel *{box-sizing:border-box}" +
        ".nx-cb-head{display:flex;align-items:center;gap:10px;padding:14px 14px;background:var(--cb-a,linear-gradient(120deg,#04213b,#0a4169));color:var(--cb-on,#fff)}" +
        ".nx-cb-av{flex:none;width:40px;height:40px;padding:0;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:rgba(255,255,255,.18);border:2px solid rgba(255,255,255,.4);color:inherit;font:700 15px system-ui;cursor:pointer;transition:transform .18s,border-color .18s}" +
        ".nx-cb-av:hover{transform:scale(1.06);border-color:rgba(255,255,255,.85)}" +
        ".nx-cb-av img{width:100%;height:100%;object-fit:cover;display:block}" +
        ".nx-cb-title-wrap{min-width:0;flex:1}" +
        ".nx-cb-head b{display:block;font-weight:700;font-size:15px;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
        ".nx-cb-head small{display:flex;align-items:center;gap:6px;font-size:12px;opacity:.92;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
        ".nx-cb-head small::before{content:'';flex:none;width:8px;height:8px;border-radius:50%;background:#22c55e}" +
        ".nx-cb-wa{flex:none;width:36px;height:36px;border:0;border-radius:50%;background:#25D366;color:#fff;display:grid;place-items:center;cursor:pointer;text-decoration:none;transition:transform .18s,background .18s}" +
        ".nx-cb-wa:hover{transform:scale(1.07);background:#1ebe5d}" +
        ".nx-cb-wa svg{width:20px;height:20px}" +
        ".nx-cb-x{flex:none;width:36px;height:36px;border:0;border-radius:10px;background:rgba(255,255,255,.16);color:inherit;font-size:22px;cursor:pointer;line-height:1}" +
        ".nx-cb-x:hover{background:rgba(255,255,255,.28)}" +
        ".nx-cb-lightbox{position:absolute;inset:0;z-index:25;display:none;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.62);backdrop-filter:blur(2px)}" +
        ".nx-cb-lightbox.show{display:flex}" +
        ".nx-cb-lb-card{position:relative;width:100%;max-width:270px;padding:22px 18px 18px;border-radius:18px;background:#fff;color:#14171f;text-align:center;box-shadow:0 24px 60px -12px rgba(0,0,0,.45);display:flex;flex-direction:column;align-items:center}" +
        ".nx-cb-lb-close{position:absolute;top:10px;right:10px;width:32px;height:32px;border:0;border-radius:50%;background:transparent;color:#64748b;font-size:20px;cursor:pointer;display:grid;place-items:center}" +
        ".nx-cb-lb-close:hover{background:#f1f5f9;color:#0f172a}" +
        ".nx-cb-lb-photo{width:192px;height:192px;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:var(--cb-a,linear-gradient(120deg,#04213b,#0a4169));color:#fff;font:700 48px system-ui;box-shadow:0 10px 25px -8px rgba(0,0,0,.25);border:4px solid #f1f5f9}" +
        ".nx-cb-lb-photo img{width:100%;height:100%;object-fit:cover;display:block}" +
        ".nx-cb-lb-name{margin-top:14px;font-size:16px;font-weight:700;color:#0f172a}" +
        ".nx-cb-lb-sub{margin-top:2px;font-size:12px;color:#64748b}" +
        ".nx-cb-log{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;background:#f4f6fa;scroll-behavior:smooth}" +
        ".nx-cb-m{max-width:86%;padding:10px 14px;border-radius:16px;animation:nxcbin .3s both;white-space:pre-line;overflow-wrap:anywhere}" +
        ".nx-cb-b{align-self:flex-start;background:#fff;border:1px solid #e4e8f0;border-bottom-left-radius:4px;color:#14171f}" +
        ".nx-cb-u{align-self:flex-end;background:var(--cb-a,linear-gradient(120deg,#04213b,#0a4169));color:var(--cb-on,#fff);border-bottom-right-radius:4px}" +
        ".nx-cb-m a{color:var(--cb-link,#0a4169);font-weight:600;text-decoration:underline}" +
        ".nx-cb-u a{color:var(--cb-on,#fff)}" +
        ".nx-cb-m img.nx-cb-thumb{display:block;max-width:210px;max-height:160px;border-radius:10px;margin-top:6px;object-fit:cover}" +
        ".nx-cb-stars{display:flex;align-items:center;gap:4px;margin-top:8px;padding:6px 10px;border-radius:12px;background:#fffbeb;border:1px solid #fde68a}" +
        ".nx-cb-star{border:0;background:transparent;padding:2px;cursor:pointer;display:grid;place-items:center;transition:transform .15s}" +
        ".nx-cb-star:not(:disabled):hover{transform:scale(1.18)}" +
        ".nx-cb-star:disabled{cursor:default}" +
        ".nx-cb-star svg{width:20px;height:20px;fill:none;stroke:#a1a1aa;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;transition:fill .15s,stroke .15s}" +
        ".nx-cb-star.active svg{fill:#f59e0b;stroke:#d97706}" +
        ".nx-cb-star-lbl{margin-left:6px;font-size:11.5px;font-weight:600;color:#92400e}" +
        ".nx-cb-typing{display:flex;gap:4px;padding:13px 16px}" +
        ".nx-cb-typing i{width:7px;height:7px;border-radius:50%;background:#9aa3b5;animation:nxcbdot 1s infinite}" +
        ".nx-cb-typing i:nth-child(2){animation-delay:.15s}.nx-cb-typing i:nth-child(3){animation-delay:.3s}" +
        "@keyframes nxcbdot{50%{transform:translateY(-5px);opacity:.5}}" +
        ".nx-cb-chips{display:flex;flex-wrap:wrap;gap:7px;align-self:stretch;animation:nxcbin .35s both}" +
        ".nx-cb-chips button{min-height:34px;padding:6px 12px;border-radius:999px;border:1px solid var(--cb-line,#d8e2ec);background:#fff;color:#1d2433;font:500 12.5px/1.25 system-ui,sans-serif;text-align:left;cursor:pointer;transition:background .2s,border-color .2s,transform .15s}" +
        ".nx-cb-chips button:hover{border-color:var(--cb-link,#0a4169);background:var(--cb-soft,rgba(10,65,105,.1));transform:translateY(-1px)}" +
        ".nx-cb-att-preview{display:none;align-items:center;gap:8px;padding:8px 12px;background:#f8fafc;border-top:1px solid #e4e8f0;font-size:12px;color:#334155}" +
        ".nx-cb-att-preview.show{display:flex}" +
        ".nx-cb-att-preview img{width:34px;height:34px;border-radius:8px;object-fit:cover;border:1px solid #cbd5e1}" +
        ".nx-cb-att-preview button{margin-left:auto;border:0;background:transparent;color:#64748b;font-size:16px;cursor:pointer;padding:2px 6px}" +
        ".nx-cb-form{display:flex;align-items:center;gap:7px;padding:10px 12px;border-top:1px solid #e4e8f0;background:#fff}" +
        ".nx-cb-form input[type=text]{flex:1;min-height:42px;padding:0 14px;border-radius:999px;border:1px solid #d6dbe6;font:15px system-ui,sans-serif;color:#14171f;background:#fff}" +
        ".nx-cb-form input[type=text]:focus{outline:none;border-color:var(--cb-link,#0a4169);box-shadow:0 0 0 3px var(--cb-soft,rgba(10,65,105,.1))}" +
        ".nx-cb-iconbtn{flex:none;width:40px;height:40px;border:1px solid #d6dbe6;border-radius:50%;background:#f8fafc;color:#334155;cursor:pointer;display:grid;place-items:center;transition:border-color .2s,background .2s}" +
        ".nx-cb-iconbtn.nx-cb-hidden{display:none}" +
        ".nx-cb-iconbtn:hover{border-color:var(--cb-link,#0a4169);background:var(--cb-soft,rgba(10,65,105,.1))}" +
        ".nx-cb-send{flex:none;width:42px;height:42px;border:0;border-radius:50%;background:var(--cb-a,linear-gradient(120deg,#04213b,#0a4169));color:var(--cb-on,#fff);cursor:pointer;display:grid;place-items:center}" +
        ".nx-cb-send:disabled{opacity:.55;cursor:not-allowed}" +
        ".nx-cb-send svg,.nx-cb-iconbtn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}" +
        ".nx-cb-foot{padding:0 12px 9px;font-size:11px;text-align:center;color:#8a93a6;background:#fff}" +
        "@media(max-width:520px){#cb-panel{right:12px;bottom:88px;height:calc(100svh - 110px)}#cb-launch .bubble{display:none}}";
      document.head.appendChild(style);
    }

    function mount() {
      if (!document.body || document.getElementById("cb-launch")) return;
      injectStyles();

      var launch = document.createElement("button");
      launch.id = "cb-launch";
      launch.type = "button";
      launch.setAttribute("aria-label", "Abrir assistente virtual");
      launch.setAttribute("aria-expanded", "false");
      launch.setAttribute("aria-controls", "cb-panel");
      launch.innerHTML =
        '<span class="bubble">' + esc(meta.bubble) + "</span>" +
        '<svg viewBox="0 0 32 32"><path d="M6 8a3 3 0 013-3h14a3 3 0 013 3v10a3 3 0 01-3 3h-8l-6 5v-5H9a3 3 0 01-3-3z"/><path d="M11 12h10M11 16h6"/></svg>' +
        '<span class="dot" aria-hidden="true"></span>';

      var avatarInner = meta.avatarUrl
        ? '<img src="' + esc(safeHref(meta.avatarUrl)) + '" alt="' + esc(meta.title) + '">'
        : esc(meta.initials);

      var waButtonHtml = meta.whatsappUrl
        ? '<a class="nx-cb-wa" href="' + esc(safeHref(meta.whatsappUrl)) + '" target="_blank" rel="noopener noreferrer" title="Continuar no WhatsApp" aria-label="Continuar no WhatsApp">' + WHATSAPP_SVG + "</a>"
        : "";

      var panel = document.createElement("section");
      panel.id = "cb-panel";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-modal", "false");
      panel.setAttribute("aria-label", meta.title);
      panel.innerHTML =
        '<div class="nx-cb-head">' +
          '<button type="button" class="nx-cb-av" aria-label="Ver foto do agente" title="Ver foto do agente">' + avatarInner + "</button>" +
          '<div class="nx-cb-title-wrap"><b>' + esc(meta.title) + "</b><small>" + esc(meta.subtitle) + "</small></div>" +
          waButtonHtml +
          '<button class="nx-cb-x" type="button" aria-label="Fechar assistente">×</button>' +
        "</div>" +
        '<div class="nx-cb-lightbox" role="dialog" aria-modal="true" aria-label="Foto de ' + esc(meta.title) + '">' +
          '<div class="nx-cb-lb-card">' +
            '<button type="button" class="nx-cb-lb-close" aria-label="Fechar visualização da foto">×</button>' +
            '<div class="nx-cb-lb-photo">' + avatarInner + "</div>" +
            '<div class="nx-cb-lb-name">' + esc(meta.title) + "</div>" +
            '<div class="nx-cb-lb-sub">' + esc(meta.subtitle) + "</div>" +
          "</div>" +
        "</div>" +
        '<div class="nx-cb-log" aria-live="polite"></div>' +
        '<div class="nx-cb-att-preview"><img alt="Prévia da foto"><span></span><button type="button" aria-label="Remover foto">×</button></div>' +
        '<form class="nx-cb-form" autocomplete="off">' +
          '<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" style="display:none">' +
          '<button type="button" class="nx-cb-iconbtn nx-cb-hidden" title="Anexar foto (ou cole com Ctrl+V)" aria-label="Anexar foto"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10.5" r="1.5"/><path d="M21 15l-5-5L5 19"/></svg></button>' +
          '<input type="text" placeholder="Digite sua dúvida…" maxlength="500" aria-label="Digite sua mensagem">' +
          '<button type="submit" class="nx-cb-send" aria-label="Enviar"><svg viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-2-7z"/></svg></button>' +
        "</form>" +
        '<div class="nx-cb-foot">Atendimento oficial com IA · NexusReply</div>';

      document.body.appendChild(launch);
      document.body.appendChild(panel);
      document.body.classList.add("has-nexus-chat");

      var log = panel.querySelector(".nx-cb-log");
      var form = panel.querySelector(".nx-cb-form");
      var input = form.querySelector('input[type="text"]');
      var fileInput = form.querySelector('input[type="file"]');
      var photoBtn = form.querySelector(".nx-cb-iconbtn");
      var sendBtn = form.querySelector(".nx-cb-send");
      var closeBtn = panel.querySelector(".nx-cb-x");
      var avatarBtn = panel.querySelector(".nx-cb-av");
      var lightbox = panel.querySelector(".nx-cb-lightbox");
      var lightboxClose = panel.querySelector(".nx-cb-lb-close");
      var previewBar = panel.querySelector(".nx-cb-att-preview");
      var previewImg = previewBar.querySelector("img");
      var previewName = previewBar.querySelector("span");
      var previewClear = previewBar.querySelector("button");

      var started = false;
      var sending = false;
      var pendingPhoto = null;

      function syncPhotoCapability() {
        var unlocked = isValidLead(identifiedLead);
        photoBtn.classList.toggle("nx-cb-hidden", !unlocked);
        input.placeholder = unlocked ? "Digite sua mensagem ou cole uma imagem…" : "Digite sua dúvida…";
      }
      syncPhotoCapability();

      avatarBtn.addEventListener("click", function() {
        lightbox.classList.add("show");
      });
      lightboxClose.addEventListener("click", function() {
        lightbox.classList.remove("show");
      });
      lightbox.addEventListener("click", function(e) {
        if (e.target === lightbox) lightbox.classList.remove("show");
      });

      function scrollLog() {
        log.scrollTop = log.scrollHeight;
      }

      function attachStarRating(msgEl, msgRecord, alreadyLocked) {
        var bar = document.createElement("div");
        bar.className = "nx-cb-stars";
        bar.setAttribute("role", "group");
        bar.setAttribute("aria-label", "Avaliação de 1 a 5 estrelas");

        var locked = Boolean(alreadyLocked) || (typeof msgRecord.selectedRating === "number" && msgRecord.selectedRating >= 1);
        var currentRating = typeof msgRecord.selectedRating === "number" ? msgRecord.selectedRating : 0;
        var buttons = [];
        var lbl = document.createElement("span");
        lbl.className = "nx-cb-star-lbl";

        function paint(activeUpTo) {
          for (var j = 0; j < buttons.length; j++) {
            buttons[j].classList.toggle("active", j + 1 <= activeUpTo);
          }
          if (locked && currentRating > 0) {
            lbl.textContent = "Nota " + currentRating + "/5 enviada";
          } else if (activeUpTo > 0) {
            lbl.textContent = activeUpTo + " de 5";
          } else {
            lbl.textContent = "Toque para avaliar";
          }
        }

        for (var n = 1; n <= 5; n++) {
          (function(starVal) {
            var b = document.createElement("button");
            b.type = "button";
            b.className = "nx-cb-star";
            b.title = starVal === 1 ? "1 estrela" : starVal + " estrelas";
            b.setAttribute("aria-label", "Avaliar com " + b.title);
            b.innerHTML = STAR_SVG;
            if (locked) b.disabled = true;
            b.addEventListener("mouseenter", function() {
              if (!locked && !sending) paint(starVal);
            });
            b.addEventListener("click", function() {
              if (locked || sending) return;
              locked = true;
              currentRating = starVal;
              msgRecord.selectedRating = starVal;
              for (var k = 0; k < buttons.length; k++) buttons[k].disabled = true;
              paint(starVal);
              persistState();
              sendMessage(starVal + " ⭐");
            });
            buttons.push(b);
            bar.appendChild(b);
          })(n);
        }

        bar.addEventListener("mouseleave", function() {
          if (!locked) paint(0);
        });
        bar.appendChild(lbl);
        paint(currentRating);
        msgEl.appendChild(bar);
      }

      function addMessage(text, who, imgSrc, opts) {
        opts = opts || {};
        var d = document.createElement("div");
        d.className = "nx-cb-m " + (who === "u" ? "nx-cb-u" : "nx-cb-b");
        if (who === "u") {
          if (text) d.textContent = text;
        } else {
          d.innerHTML = formatReply(text);
        }
        if (imgSrc) {
          var im = document.createElement("img");
          im.className = "nx-cb-thumb";
          im.src = imgSrc;
          im.alt = "Foto anexada";
          d.appendChild(im);
        }
        var record = opts.record || {
          id: (who === "u" ? "u-" : "b-") + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
          direction: who === "u" ? "in" : "out",
          text: text || "",
          isRatingPrompt: who === "b" && isRatingPrompt(text, opts.isRatingPrompt) ? true : undefined,
          selectedRating: typeof opts.selectedRating === "number" ? opts.selectedRating : undefined,
          isWelcomeBack: opts.isWelcomeBack ? true : undefined
        };
        if (!opts.skipPersist) {
          historyMsgs.push(record);
          persistState();
          syncPhotoCapability();
        }
        if (who === "b" && (record.isRatingPrompt || typeof record.selectedRating === "number")) {
          attachStarRating(d, record, opts.ratingLocked);
        }
        log.appendChild(d);
        scrollLog();
        return d;
      }

      function renderChips(actions) {
        log.querySelectorAll(".nx-cb-chips").forEach(function(n) { n.remove(); });
        if (!Array.isArray(actions) || !actions.length) return;
        var wrap = document.createElement("div");
        wrap.className = "nx-cb-chips";
        actions.forEach(function(item) {
          var label = typeof item === "string" ? item : item && item.label;
          var payload = typeof item === "string" ? item : (item && (item.payload || item.label));
          if (!label || !payload) return;
          var btn = document.createElement("button");
          btn.type = "button";
          btn.textContent = label;
          btn.addEventListener("click", function() {
            wrap.remove();
            sendMessage(payload);
          });
          wrap.appendChild(btn);
        });
        if (wrap.children.length) {
          log.appendChild(wrap);
          scrollLog();
        }
      }

      function clearPendingPhoto() {
        pendingPhoto = null;
        fileInput.value = "";
        previewBar.classList.remove("show");
      }

      function loadImageFile(f) {
        if (!f || !isValidLead(identifiedLead)) return;
        if (!f.type || f.type.indexOf("image/") !== 0) {
          addMessage("Apenas arquivos de imagem são suportados.", "b", null, { skipPersist: true });
          return;
        }
        if (f.size > 5 * 1024 * 1024) {
          addMessage("A foto selecionada ultrapassa 5 MB. Envie uma imagem menor.", "b", null, { skipPersist: true });
          clearPendingPhoto();
          return;
        }
        var reader = new FileReader();
        reader.onload = function() {
          pendingPhoto = {
            dataUrl: String(reader.result || ""),
            name: f.name || "imagem-colada.png",
            mime: f.type || "image/png"
          };
          previewImg.src = pendingPhoto.dataUrl;
          previewName.textContent = pendingPhoto.name;
          previewBar.classList.add("show");
        };
        reader.readAsDataURL(f);
      }

      photoBtn.addEventListener("click", function() {
        if (!sending && isValidLead(identifiedLead)) fileInput.click();
      });

      previewClear.addEventListener("click", clearPendingPhoto);

      fileInput.addEventListener("change", function() {
        var f = fileInput.files && fileInput.files[0];
        if (!f) return;
        loadImageFile(f);
      });

      panel.addEventListener("paste", function(e) {
        if (sending || !isValidLead(identifiedLead)) return;
        var items = e.clipboardData && e.clipboardData.items;
        if (!items || !items.length) return;
        for (var i = 0; i < items.length; i++) {
          if (items[i] && items[i].type && items[i].type.indexOf("image/") === 0) {
            var file = items[i].getAsFile();
            if (file) {
              e.preventDefault();
              loadImageFile(file);
              return;
            }
          }
        }
      });

      function sendMessage(text) {
        var clean = String(text || "").trim();
        var photo = pendingPhoto;
        if (sending || (!clean && !photo)) return;

        sending = true;
        sendBtn.disabled = true;
        input.value = "";
        clearPendingPhoto();

        addMessage(clean || "Foto anexada", "u", photo ? photo.dataUrl : null);

        var typing = document.createElement("div");
        typing.className = "nx-cb-m nx-cb-b nx-cb-typing";
        typing.innerHTML = "<i></i><i></i><i></i>";
        log.appendChild(typing);
        scrollLog();

        var body = {
          empreendimento_slug: slug,
          canal: canal,
          message: clean || "Enviei uma foto.",
          sessionId: sessionId
        };
        if (workspaceKey) body.publicKey = workspaceKey;
        if (photo) {
          body.attachmentDataUrl = photo.dataUrl;
          body.attachmentName = photo.name;
          body.attachmentMime = photo.mime;
        }

        fetch(base + "/api/public/chat/message", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        })
          .then(function(r) {
            return r.json().catch(function() { return {}; }).then(function(j) {
              return { ok: r.ok, json: j };
            });
          })
          .then(function(res) {
            typing.remove();
            if (!res.ok) {
              addMessage((res.json && res.json.error) || "Não foi possível responder agora. Tente novamente em instantes.", "b");
              return;
            }
            if (res.json.sessionId) {
              sessionId = res.json.sessionId;
            }
            if (isValidLead(res.json.identifiedLead)) {
              identifiedLead = {
                name: res.json.identifiedLead.name.trim(),
                email: res.json.identifiedLead.email.trim().toLowerCase()
              };
              syncPhotoCapability();
            }
            if (res.json.reply) {
              addMessage(res.json.reply, "b", null, { isRatingPrompt: Boolean(res.json.isRatingPrompt) });
            } else {
              persistState();
            }
            if (Array.isArray(res.json.quickActions) && res.json.quickActions.length) {
              renderChips(res.json.quickActions);
            }
          })
          .catch(function() {
            typing.remove();
            addMessage("Falha de conexão com o atendimento. Tente novamente em instantes.", "b");
          })
          .finally(function() {
            sending = false;
            sendBtn.disabled = false;
            input.focus({ preventScroll: true });
          });
      }

      form.addEventListener("submit", function(e) {
        e.preventDefault();
        sendMessage(input.value);
      });

      function toggle(open) {
        panel.classList.toggle("open", open);
        launch.classList.toggle("open", open);
        launch.classList.add("seen");
        launch.setAttribute("aria-expanded", String(open));
        if (open) {
          if (!started) {
            started = true;
            if (historyMsgs.length > 0) {
              for (var i = 0; i < historyMsgs.length; i++) {
                var hm = historyMsgs[i];
                var hasNextUser = false;
                if (hm.direction === "out" && hm.isRatingPrompt && typeof hm.selectedRating !== "number") {
                  for (var j = i + 1; j < historyMsgs.length; j++) {
                    if (historyMsgs[j].direction === "in") {
                      hasNextUser = true;
                      var rm = String(historyMsgs[j].text || "").trim().match(/^([1-5])(?:\\s*(?:⭐|estrelas?))?$/i);
                      if (rm) hm.selectedRating = Number(rm[1]);
                      break;
                    }
                  }
                }
                addMessage(hm.text, hm.direction === "in" ? "u" : "b", null, {
                  skipPersist: true,
                  record: hm,
                  ratingLocked: hasNextUser
                });
              }
              if (identifiedLead && identifiedLead.name) {
                var lastMsg = historyMsgs[historyMsgs.length - 1];
                if (!lastMsg || (!lastMsg.isWelcomeBack && !isWelcomeBackText(lastMsg.text))) {
                  var firstName = identifiedLead.name.trim().split(/\\s+/)[0] || identifiedLead.name.trim();
                  addMessage(
                    "Olá novamente, **" + firstName + "**! Que bom ter você de volta 🤝 Como posso te ajudar hoje?",
                    "b",
                    null,
                    { isWelcomeBack: true }
                  );
                }
              }
            } else {
              addMessage(meta.welcome, "b", null, { skipPersist: true });
              renderChips(INITIAL_CHIPS);
            }
            syncPhotoCapability();
          }
          setTimeout(function() { input.focus({ preventScroll: true }); }, 250);
        }
      }

      launch.addEventListener("click", function() {
        toggle(!panel.classList.contains("open"));
      });
      closeBtn.addEventListener("click", function() {
        lightbox.classList.remove("show");
        toggle(false);
        launch.focus();
      });
      document.addEventListener("keydown", function(e) {
        if (e.key === "Escape") {
          if (lightbox.classList.contains("show")) {
            lightbox.classList.remove("show");
            return;
          }
          if (panel.classList.contains("open")) {
            toggle(false);
            launch.focus();
          }
        }
      });
    }

    if (document.body) mount();
    else document.addEventListener("DOMContentLoaded", mount, { once: true });
  } catch (e) {}
})();`;

  return new NextResponse(script, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=60, must-revalidate",
    },
  });
}
