/*!
 * CMS Grupo Mendes — cliente das landing pages (integrado ao NexusReply)
 * Lê de /api/public/cms/<slug> o que está publicado para esta página e aplica:
 * textos e visibilidade das seções, ordem, seções novas, coleções (lojas,
 * eventos, anúncios, filmes, FAQ…), aviso no topo, contagem de anúncios,
 * captura de leads no CRM (/api/public/leads) e Webchat (/widget.js).
 */
(function () {
  "use strict";
  var me = document.currentScript;
  var qs = new URLSearchParams(location.search);
  var SITE =
    (me && me.dataset.site) ||
    document.documentElement.dataset.cmsSite ||
    qs.get("s") ||
    "";
  if (!SITE) return;

  var preview = qs.get("preview") === "1";
  var wantWebchat =
    (me && me.dataset.nexusWebchat === "1") ||
    document.documentElement.dataset.nexusWebchat === "1";

  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var normWs = function (s) {
    return String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  };
  var safeUrl = function (u) {
    u = String(u || "");
    return /^(https?:|mailto:|tel:|#|\/|\.\/|\.\.\/|img\/|assets\/)/i.test(u) ? u : "#";
  };
  var normAsset = function (u, slug) {
    u = String(u || "").trim();
    if (!u || u.indexOf("/cms-sites/") === 0) return u;
    if (slug) {
      var escSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      var m = u.match(new RegExp("^/[^/]+/(" + escSlug + "/(?:img|assets)/.+)$", "i"));
      if (m) return "/cms-sites/" + m[1];
      if (/^(\.\/)?(img|assets)\//i.test(u)) return "/cms-sites/" + slug + "/" + u.replace(/^\.\//, "");
    }
    return u;
  };
  var md = function (s) {
    return esc(s)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, t, u) {
        return '<a href="' + safeUrl(u.replace(/&amp;/g, "&")) + '">' + t + "</a>";
      })
      .split(/\n{2,}/)
      .map(function (p) {
        return "<p>" + p.replace(/\n/g, "<br>") + "</p>";
      })
      .join("");
  };

  // Helper global para envio de leads ao CRM do NexusReply
  window.NEXUS_SEND_LEAD = function (payload) {
    var nexus = window.__NEXUS_CMS || {};
    var pubKey = payload.publicKey || nexus.publicKey || window.__NEXUS_PUBLIC_KEY || "";
    var empSlug = String(payload.empreendimento_slug || SITE || "").trim().slice(0, 120);
    if (!pubKey && !empSlug) {
      return Promise.resolve({ ok: false, skipped: true });
    }
    var body = {
      name: String(payload.name || "").trim(),
      phone: String(payload.phone || "").trim(),
      email: String(payload.email || "").trim(),
      company: String(payload.company || payload.empresa || "").trim().slice(0, 160),
      interest: String(payload.interest || "Contato via Landing Page").trim().slice(0, 200),
      unit: String(payload.unit || SITE).trim().slice(0, 120),
      empreendimento_slug: empSlug,
      source: String(payload.source || "lp_" + SITE).trim().slice(0, 60),
      lgpdConsent: true,
    };
    if (pubKey) body.publicKey = pubKey;
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "ad_id"].forEach(function (k) {
      var v = qs.get(k);
      if (v) body[k] = v.slice(0, 120);
    });
    var reqHeaders = { "Content-Type": "application/json" };
    if (pubKey) reqHeaders["X-Workspace-Key"] = pubKey;
    return fetch("/api/public/leads", {
      method: "POST",
      headers: reqHeaders,
      body: JSON.stringify(body),
    })
      .then(function (r) {
        return r.json().catch(function () {
          return { ok: r.ok };
        });
      })
      .catch(function () {
        return { ok: false };
      });
  };

  // Seção 5F — Confirmação com botão wa.me iniciado pelo próprio lead (zero envio ativo a frio)
  window.NEXUS_SHOW_WHATSAPP_CONFIRMATION = function (containerEl, opts) {
    if (!containerEl) return;
    var o = opts || {};
    var nome = String(o.nomeEmpreendimento || "Empreendimento").trim();
    var codigo = String(o.leadCodigo || "").replace(/^#/, "").trim();
    var msg =
      o.whatsappMessage ||
      "Olá! Acabei de enviar meus dados no site do " +
        nome +
        " e gostaria de receber as informações solicitadas pelo WhatsApp." +
        (codigo ? " (Ref: #" + codigo + ")" : "");
    var waUrl = o.whatsappUrl || "";
    if (!waUrl && o.whatsappNumber) {
      var digits = String(o.whatsappNumber).replace(/\D/g, "");
      if (digits.length >= 10) {
        var full = digits.indexOf("55") === 0 ? digits : "55" + digits;
        waUrl = "https://wa.me/" + full + "?text=" + encodeURIComponent(msg);
      }
    }
    var refBadge = codigo
      ? ' <span class="nx-lead-ref">Ref: #' + esc(codigo) + "</span>"
      : "";
    var waHtml = waUrl
      ? '<div class="nx-lead-actions"><a class="nx-wa-btn" target="_blank" rel="noopener noreferrer" href="' +
        esc(safeUrl(waUrl)) +
        '">Receber informações agora no WhatsApp</a></div>'
      : "";
    var fallbackHtml =
      !waUrl && (o.fallbackEmail || o.fallbackPhone)
        ? '<p class="nx-lead-sub">Canais diretos: ' +
          esc([o.fallbackPhone, o.fallbackEmail].filter(Boolean).join(" · ")) +
          "</p>"
        : "";
    containerEl.hidden = false;
    containerEl.style.display = "block";
    containerEl.innerHTML =
      '<div class="nx-lead-confirm">' +
      '<p class="nx-lead-title"><strong>Recebemos seus dados com sucesso!</strong>' +
      refBadge +
      "</p>" +
      '<p class="nx-lead-sub">Nossa equipe comercial já recebeu sua solicitação. Para agilizar, clique abaixo para iniciar o atendimento pelo WhatsApp:</p>' +
      waHtml +
      fallbackHtml +
      "</div>";
  };

  // ---------- LP Analytics Tracker (POST /api/public/lp/analytics) ----------
  var analyticsState = {
    siteSlug: SITE,
    sessionId: "",
    pageviewSent: false,
    started: false,
    visibleSince: document.visibilityState === "hidden" ? 0 : Date.now(),
    searchBound: false,
  };

  function getAnalyticsSessionId() {
    if (analyticsState.sessionId) return analyticsState.sessionId;
    var key = "nexus_lp_sid_" + SITE;
    var sid = "";
    try {
      sid = sessionStorage.getItem(key) || "";
    } catch (e) {}
    if (!sid) {
      try {
        sid =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : "lp_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
      } catch (e) {
        sid = "lp_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
      }
      try {
        sessionStorage.setItem(key, sid);
      } catch (e) {}
    }
    analyticsState.sessionId = sid;
    return sid;
  }

  function findSectionKey(el) {
    if (!el || !el.closest) return null;
    var sec = el.closest("section[id], [data-section-key], header, footer");
    if (!sec) return null;
    return sec.getAttribute("data-section-key") || sec.id || sec.tagName.toLowerCase();
  }

  function sendLpAnalytics(eventType, extra, preferBeacon) {
    var slug = analyticsState.siteSlug || SITE;
    if (!slug) return;
    var ex = extra || {};
    var body = {
      siteSlug: String(slug).slice(0, 120),
      sessionId: getAnalyticsSessionId(),
      eventType: eventType,
      pagePath: String(location.pathname || "/").slice(0, 260),
      sectionKey: ex.sectionKey ? String(ex.sectionKey).slice(0, 120) : null,
      linkLabel: ex.linkLabel ? String(ex.linkLabel).replace(/\s+/g, " ").trim().slice(0, 160) : null,
      linkUrl: ex.linkUrl ? String(ex.linkUrl).slice(0, 500) : null,
      dwellSeconds: typeof ex.dwellSeconds === "number" && ex.dwellSeconds > 0 ? Math.round(ex.dwellSeconds) : 0,
      searchQuery: ex.searchQuery ? String(ex.searchQuery).trim().slice(0, 160) : null,
      resultsCount: typeof ex.resultsCount === "number" && !isNaN(ex.resultsCount) ? Math.max(0, Math.round(ex.resultsCount)) : null,
    };
    var json = "";
    try {
      json = JSON.stringify(body);
    } catch (e) {
      return;
    }
    if (preferBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      try {
        var ok = navigator.sendBeacon(
          "/api/public/lp/analytics",
          new Blob([json], { type: "application/json" })
        );
        if (ok) return;
      } catch (e) {}
    }
    try {
      fetch("/api/public/lp/analytics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: json,
        keepalive: true,
      }).catch(function () {});
    } catch (e) {}
  }

  function flushLpDwell(preferBeacon) {
    if (!analyticsState.visibleSince) return;
    var now = Date.now();
    var elapsedSec = Math.floor((now - analyticsState.visibleSince) / 1000);
    if (elapsedSec > 0) {
      analyticsState.visibleSince = now;
      sendLpAnalytics("heartbeat", { dwellSeconds: elapsedSec }, preferBeacon);
    }
  }

  window.NEXUS_TRACK_LP_SEARCH = function (query, resultsCount) {
    var q = String(query == null ? "" : query).trim();
    if (!q) return;
    var activeEl = document.activeElement;
    sendLpAnalytics(
      "search",
      {
        searchQuery: q,
        resultsCount: typeof resultsCount === "number" ? resultsCount : null,
        sectionKey: findSectionKey(activeEl) || "busca",
      },
      false
    );
  };

  function bindAutoSearchInputs() {
    if (analyticsState.searchBound) return;
    analyticsState.searchBound = true;
    var inputs = document.querySelectorAll(
      'input[type="search"], input[data-lp-search], #busca, #store-search-input'
    );
    inputs.forEach(function (inp) {
      if (inp.dataset.nexusSearchBound === "1") return;
      inp.dataset.nexusSearchBound = "1";
      var timerId = null;
      var lastSent = "";
      inp.addEventListener("input", function () {
        clearTimeout(timerId);
        var val = String(inp.value || "").trim();
        if (!val) {
          lastSent = "";
          return;
        }
        timerId = setTimeout(function () {
          var nowVal = String(inp.value || "").trim();
          if (!nowVal || nowVal === lastSent) return;
          lastSent = nowVal;
          window.NEXUS_TRACK_LP_SEARCH(nowVal, null);
        }, 600);
      });
    });
  }

  function initLpAnalytics(resolvedSlug) {
    if (resolvedSlug) analyticsState.siteSlug = resolvedSlug;
    if (!analyticsState.pageviewSent) {
      analyticsState.pageviewSent = true;
      sendLpAnalytics("pageview", {}, false);
    }
    if (analyticsState.started) {
      bindAutoSearchInputs();
      return;
    }
    analyticsState.started = true;
    analyticsState.visibleSince = document.visibilityState === "hidden" ? 0 : Date.now();

    setInterval(function () {
      if (document.visibilityState === "visible") {
        flushLpDwell(false);
      }
    }, 15000);

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") {
        flushLpDwell(true);
        analyticsState.visibleSince = 0;
      } else {
        analyticsState.visibleSince = Date.now();
      }
    });

    window.addEventListener("pagehide", function () {
      flushLpDwell(true);
      analyticsState.visibleSince = 0;
    });

    document.addEventListener(
      "click",
      function (e) {
        var target = e.target;
        if (!target || !target.closest) return;
        var link = target.closest("a[href], button.btn, [data-cms-cta]");
        if (link) {
          var label =
            link.getAttribute("aria-label") ||
            link.getAttribute("title") ||
            link.textContent ||
            "";
          var url =
            link.getAttribute("href") ||
            (link.dataset && link.dataset.src) ||
            "";
          sendLpAnalytics(
            "click_link",
            {
              linkLabel: label || url || "CTA",
              linkUrl: url || "#",
              sectionKey: findSectionKey(link),
            },
            true
          );
          return;
        }
        var interactive = target.closest(
          '[role="tab"], [data-fp], [data-fg], .marca-card, .ancoras li, .motivos button, .faixas button, .galeria button, details summary, .cmsx-c'
        );
        if (interactive) {
          var secKey = findSectionKey(interactive);
          if (secKey) {
            var lbl =
              interactive.getAttribute("aria-label") ||
              interactive.textContent ||
              "";
            sendLpAnalytics(
              "click_section",
              {
                sectionKey: secKey,
                linkLabel: lbl,
              },
              false
            );
          }
        }
      },
      true
    );

    bindAutoSearchInputs();
  }

  // Garante pageview e listeners mesmo se o bundle CMS falhar ou demorar
  var analyticsFallback = setTimeout(function () {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        initLpAnalytics(SITE);
      });
    } else {
      initLpAnalytics(SITE);
    }
  }, 1200);

  function mountWebchat(nexus) {
    if (!wantWebchat || !nexus || !nexus.webchatEnabled || !nexus.publicKey) return;
    if (
      document.querySelector('script[src*="/widget/nexus-chat.js"]') ||
      document.querySelector('script[src*="/widget.js"]')
    ) {
      return;
    }
    var sc = document.createElement("script");
    sc.src = "/widget.js";
    sc.setAttribute("data-workspace", nexus.publicKey);
    sc.async = true;
    document.body.appendChild(sc);
  }

  var ctl = "AbortController" in window ? new AbortController() : null;
  var timer = setTimeout(function () {
    ctl && ctl.abort();
  }, 8000);

  fetch(
    "/api/public/cms/" + encodeURIComponent(SITE) + (preview ? "?preview=1" : ""),
    { signal: ctl && ctl.signal }
  )
    .then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })
    .then(function (payload) {
      if (!payload || !payload.site) return;
      window.__NEXUS_CMS = payload.nexus || {};
      if (payload.nexus && payload.nexus.publicKey) {
        window.__NEXUS_PUBLIC_KEY = payload.nexus.publicKey;
      }
      var go = function () {
        clearTimeout(analyticsFallback);
        apply(payload.site, payload.sections || [], payload.items || []);
        initLpAnalytics(payload.site.slug || SITE);
        mountWebchat(payload.nexus);
      };
      document.readyState === "loading"
        ? document.addEventListener("DOMContentLoaded", go)
        : go();
    })
    .catch(function (e) {
      if (window.console) console.info("[CMS] usando conteúdo estático:", e && e.message);
      clearTimeout(analyticsFallback);
      var startFallback = function () {
        initLpAnalytics(SITE);
      };
      document.readyState === "loading"
        ? document.addEventListener("DOMContentLoaded", startFallback)
        : startFallback();
    });

  function apply(site, sections, items) {
    var resolvedSlug = site.slug || SITE;
    var st = site.settings || {};
    var hooks = window.CMS_HOOKS || {};

    if (typeof hooks.__build === "function") {
      try {
        hooks.__build(site, sections, items);
      } catch (e) {
        console.warn("[CMS] layout", e);
      }
    }
    if (typeof hooks.__settings === "function") {
      try {
        hooks.__settings(st, site);
      } catch (e) {
        console.warn("[CMS] settings", e);
      }
    }

    if (st.seo_title) document.title = st.seo_title;
    if (st.seo_description) {
      var m = document.querySelector('meta[name="description"]');
      m && m.setAttribute("content", st.seo_description);
    }
    if (st.aviso && st.aviso_ativo !== false) {
      var bar = document.createElement("div");
      bar.className = "cms-bar";
      bar.innerHTML =
        (st.aviso_link
          ? '<a href="' + esc(safeUrl(st.aviso_link)) + '">' + esc(st.aviso) + " →</a>"
          : esc(st.aviso)) +
        '<button type="button" aria-label="Fechar aviso">×</button>';
      bar.querySelector("button").onclick = function () {
        bar.remove();
      };
      bar.setAttribute("role", "status");
      document.body.appendChild(bar);
    }

    var byKey = {};
    sections.forEach(function (s) {
      byKey[s.key] = s;
    });
    var anchor = document.querySelector("main section[id]") || document.querySelector("section[id]");
    var box = anchor && anchor.parentNode;
    var customPlacements = [];

    function getCustomMeta(s) {
      var ex = (s && s.extra && typeof s.extra === "object" ? s.extra : null) ||
        (s && s.data && s.data.extra && typeof s.data.extra === "object" ? s.data.extra : null) ||
        {};
      var d = (s && s.data && typeof s.data === "object" ? s.data : {}) || {};
      var isCustom =
        ex.is_custom_object === true ||
        d.is_custom_object === true ||
        s.type !== "native";
      return {
        isCustom: isCustom,
        objectType: ex.object_type || d.object_type || s.type || "text_image",
        placement: ex.placement || d.placement || "",
        afterSection: ex.after_section || d.after_section || "",
      };
    }

    sections.forEach(function (s) {
      var adCfg = s && s.data && s.data._ad_section && typeof s.data._ad_section === "object"
        ? s.data._ad_section
        : null;
      if (adCfg && adCfg.format === "ad_fullpage_modal") {
        if (s.visible !== false) {
          renderFullpageAdModal(s, adCfg, resolvedSlug);
        }
        return;
      }
      var meta = getCustomMeta(s);
      var el = document.getElementById(s.key);
      if (meta.isCustom && !el && box) {
        el = document.createElement("section");
        el.id = s.key;
        el.className = "cmsx cmsx-" + esc(meta.objectType);
        el.setAttribute("data-cms-custom", "1");
        box.appendChild(el);
      }
      if (!el) return;
      if (!s.visible) {
        el.hidden = true;
        el.style.display = "none";
        document.querySelectorAll('a[href="#' + s.key + '"]').forEach(function (a) {
          var li = a.closest("li");
          (li || a).style.display = "none";
        });
        return;
      }
      if (adCfg) {
        renderAdSection(el, s, adCfg, resolvedSlug);
      } else if (s.type === "native" && !el.hasAttribute("data-cms-custom")) {
        fill(el, s.data || {}, resolvedSlug);
      } else {
        render(el, s, items, resolvedSlug, meta);
      }
      overrides(s.data || {}, resolvedSlug);
      if (meta.isCustom && (meta.placement || meta.afterSection)) {
        customPlacements.push({ el: el, meta: meta, sort: Number(s.sort || 0) });
      }
    });

    if (box) {
      var kids = [].slice.call(box.children).filter(function (n) {
        return n.tagName === "SECTION" && n.id && byKey[n.id];
      });
      kids.sort(function (a, b) {
        return (byKey[a.id].sort || 0) - (byKey[b.id].sort || 0);
      });
      var ref = kids.length ? kids[0] : null;
      if (ref) {
        var marker = document.createComment("cms");
        box.insertBefore(marker, ref);
        kids.forEach(function (k) {
          box.insertBefore(k, marker);
        });
        marker.remove();
      }

      // Aplica posicionamento explícito para objetos customizados adicionados no Page Builder
      customPlacements.sort(function (a, b) {
        return a.sort - b.sort;
      });
      customPlacements.forEach(function (entry) {
        var el = entry.el;
        var p = entry.meta.placement;
        var afterKey = entry.meta.afterSection;
        if (!el || el.parentNode !== box) return;
        if (p === "top") {
          var firstSec = box.querySelector("section");
          if (firstSec && firstSec !== el) box.insertBefore(el, firstSec);
        } else if (p === "after_hero") {
          var hero =
            document.getElementById("inicio") ||
            document.getElementById("hero") ||
            box.querySelector("section");
          if (hero && hero !== el && hero.parentNode === box) {
            box.insertBefore(el, hero.nextSibling);
          }
        } else if (p === "after_section" && afterKey) {
          var targetSec = document.getElementById(afterKey);
          if (targetSec && targetSec !== el && targetSec.parentNode === box) {
            box.insertBefore(el, targetSec.nextSibling);
          }
        } else if (p === "before_footer" || p === "bottom") {
          box.appendChild(el);
        }
      });
    }

    var cats = {};
    items.forEach(function (i) {
      if (i.collection === "categorias") cats[i.id] = i.title;
    });
    var catNames = function (i) {
      return (i.categories || [])
        .map(function (id) {
          return cats[id];
        })
        .filter(Boolean);
    };
    var groups = {};
    items.forEach(function (i) {
      if (i.collection !== "categorias" && (i.sites || []).indexOf(resolvedSlug) > -1) {
        (groups[i.collection] = groups[i.collection] || []).push(i);
      }
    });
    Object.keys(groups).forEach(function (k) {
      if (typeof hooks[k] === "function") {
        try {
          hooks[k](groups[k], catNames);
        } catch (e) {
          console.warn("[CMS] gancho " + k, e);
        }
      }
    });

    if (
      groups.carrosseis &&
      groups.carrosseis.length &&
      typeof hooks.carrosseis !== "function"
    ) {
      renderCarousels(groups.carrosseis, resolvedSlug);
    }

    track(resolvedSlug);
    document.documentElement.classList.add("cms-ready");
  }

  function overrides(d, slug) {
    var T = d.texts || {},
      I = d.images || {},
      V = d.videos || {},
      L = d.links || {};
    Object.keys(T).forEach(function (id) {
      var el = document.querySelector('[data-t="' + id + '"]'),
        o = T[id];
      if (!el || o == null || typeof o !== "object") return;
      if (o.o && normWs(el.textContent) !== normWs(o.o)) return;
      if (o.v === "") {
        el.style.display = "none";
      } else {
        el.textContent = o.v;
        if (el.classList.contains("split") || el.hasAttribute("data-reveal") || el.classList.contains("rv")) {
          el.classList.add("in");
          el.classList.add("visto");
        }
      }
    });
    Object.keys(I).forEach(function (id) {
      var el = document.querySelector('[data-i="' + id + '"]'),
        o = I[id];
      if (!el || !o || !o.v) return;
      var src = normAsset(o.v, slug);
      if (el.tagName && el.tagName.toLowerCase() === "image") {
        el.setAttribute("href", src);
      } else {
        el.removeAttribute("srcset");
        el.src = src;
        if (o.alt != null) el.alt = o.alt;
        var parentBtn = el.closest && el.closest("button[data-full]");
        if (parentBtn) parentBtn.dataset.full = src;
      }
    });
    Object.keys(V).forEach(function (id) {
      var el = document.querySelector('[data-v="' + id + '"]'),
        o = V[id];
      if (!el || !o || typeof o !== "object") return;
      if (o.poster) {
        el.setAttribute("poster", normAsset(o.poster, slug));
      }
      if (o.v) {
        var vidUrl = normAsset(o.v, slug);
        var ytMatch = vidUrl.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
        if (ytMatch && el.tagName === "VIDEO" && !el.hasAttribute("autoplay")) {
          var ifr = document.createElement("iframe");
          ifr.src = "https://www.youtube.com/embed/" + ytMatch[1] + "?rel=0";
          ifr.title = el.getAttribute("data-v-label") || "Vídeo";
          ifr.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen";
          ifr.allowFullscreen = true;
          ifr.style.cssText = "width:100%;aspect-ratio:16/9;border:0;display:block;";
          el.replaceWith(ifr);
        } else if (el.tagName === "VIDEO") {
          var srcEl = el.querySelector("source");
          if (srcEl) {
            srcEl.src = vidUrl;
          } else {
            el.src = vidUrl;
          }
          try {
            el.load();
          } catch (e) {}
        }
      }
    });
    Object.keys(L).forEach(function (id) {
      var el = document.querySelector('[data-l="' + id + '"]'),
        o = L[id];
      if (!el || !o || !o.v) return;
      var href = safeUrl(normAsset(o.v, slug));
      if (el.tagName === "A") {
        el.href = href;
      } else if (el.tagName === "AUDIO") {
        el.src = normAsset(o.v, slug);
        try {
          el.load();
        } catch (e) {}
      } else if (el.hasAttribute("data-src")) {
        el.dataset.src = href;
      }
    });
  }

  function fill(el, d, slug) {
    var title =
      document.getElementById(el.getAttribute("aria-labelledby") || "") ||
      el.querySelector("h1,h2");
    if (d.title && title) {
      var span = title.querySelector("span[class]:not(.w)"),
        cls = span ? span.className : "hl";
      title.innerHTML = esc(d.title).replace(
        /\*([^*]+)\*/g,
        '<span class="' + esc(cls) + '">$1</span>'
      );
      if (title.classList.contains("split") || title.hasAttribute("data-reveal")) {
        title.classList.add("in");
      }
    }
    var k = el.querySelector("[data-cms=kicker]") || el.querySelector(".kick");
    if (d.kicker && k) k.textContent = d.kicker;
    var lead = el.querySelector("[data-cms=lead]") || el.querySelector(".lead, .sub");
    if (d.lead && lead) lead.textContent = d.lead;
    var img = el.querySelector("[data-cms-img]");
    if (d.image && img) {
      var imgSrc = normAsset(d.image, slug);
      img.tagName === "IMG"
        ? (img.src = imgSrc)
        : (img.style.backgroundImage = "url('" + imgSrc.replace(/'/g, "%27") + "')");
    }
    if (d.cta_label) {
      var cta = el.querySelector("[data-cms-cta]") || el.querySelector("a.btn");
      if (cta) {
        cta.textContent = d.cta_label;
        if (d.cta_url) cta.href = safeUrl(d.cta_url);
      }
    }
  }

  function head(d) {
    return (
      (d.kicker ? '<p class="cmsx-k">' + esc(d.kicker) + "</p>" : "") +
      (d.title ? "<h2>" + esc(d.title).replace(/\*([^*]+)\*/g, "<em>$1</em>") + "</h2>" : "") +
      (d.lead ? '<p class="cmsx-l">' + esc(d.lead) + "</p>" : "")
    );
  }
  function cta(d) {
    return d.cta_label
      ? '<a class="cmsx-b" href="' + esc(safeUrl(d.cta_url || "#")) + '">' + esc(d.cta_label) + "</a>"
      : "";
  }
  function card(c) {
    return (
      '<article class="cmsx-c">' +
      (c.image
        ? '<img src="' + esc(c.image) + '" alt="' + esc(c.title || "") + '" loading="lazy">'
        : "") +
      "<div>" +
      (c.tag ? '<span class="cmsx-t">' + esc(c.tag) + "</span>" : "") +
      (c.title ? "<h3>" + esc(c.title) + "</h3>" : "") +
      (c.text ? "<p>" + esc(c.text) + "</p>" : "") +
      (c.link
        ? '<a href="' + esc(safeUrl(c.link)) + '">' + esc(c.link_label || "Saiba mais") + " →</a>"
        : "") +
      "</div></article>"
    );
  }
  function render(el, s, items, resolvedSlug, customMeta) {
    var d = s.data || {};
    var kind = (customMeta && customMeta.objectType) || s.type || "text_image";
    if (d.bg) el.style.background = d.bg;
    if (d.color) el.style.color = d.color;
    var resolveImg = function (u) {
      return normAsset(u || "", resolvedSlug);
    };
    var cardNorm = function (c) {
      var copy = Object.assign({}, c || {});
      if (copy.image) copy.image = resolveImg(copy.image);
      return card(copy);
    };
    var h = "";
    if (kind === "text_image" || kind === "textos" || kind === "informacoes") {
      var imgUrl = resolveImg(d.image);
      h =
        '<div class="cmsx-w cmsx-ti' +
        (d.image_side === "left" ? " left" : "") +
        '"><div>' +
        head(d) +
        (d.body ? '<div class="cmsx-body">' + md(d.body) + "</div>" : "") +
        cta(d) +
        "</div>" +
        (imgUrl
          ? '<img src="' +
            esc(imgUrl) +
            '" alt="' +
            esc(d.image_alt || d.title || "") +
            '" loading="lazy">'
          : "") +
        "</div>";
    } else if (kind === "banner" || kind === "hero" || kind === "cta_formulario") {
      el.classList.add("cmsx-dark");
      var bgImg = resolveImg(d.image);
      if (bgImg) {
        el.style.backgroundImage =
          "linear-gradient(0deg,rgba(0,0,0,.72),rgba(0,0,0,.25)),url('" +
          bgImg.replace(/'/g, "%27") +
          "')";
      } else if (!d.bg) {
        el.style.background = "linear-gradient(135deg,#0c1440 0%,#202e65 100%)";
      }
      h =
        '<div class="cmsx-w cmsx-ban">' +
        head(d) +
        (d.body ? '<div class="cmsx-body">' + md(d.body) + "</div>" : "") +
        cta(d) +
        "</div>";
    } else if (kind === "cards" || kind === "icones_diferenciais") {
      h =
        '<div class="cmsx-w">' +
        head(d) +
        '<div class="cmsx-g">' +
        (d.items || []).map(cardNorm).join("") +
        "</div>" +
        cta(d) +
        "</div>";
    } else if (kind === "gallery" || kind === "galeria" || kind === "carrossel") {
      var galItems = (d.items || d.slides || []).map(function (c) {
        var src = resolveImg(c.image || c.url);
        return (
          '<figure><img src="' +
          esc(src) +
          '" alt="' +
          esc(c.title || c.alt || "") +
          '" loading="lazy">' +
          (c.title ? "<figcaption>" + esc(c.title) + "</figcaption>" : "") +
          "</figure>"
        );
      });
      h = '<div class="cmsx-w">' + head(d) + '<div class="cmsx-gal">' + galItems.join("") + "</div>" + cta(d) + "</div>";
    } else if (kind === "faq") {
      var faqList = (d.items && d.items.length ? d.items : items.filter(function (i) {
        return i.collection === "faq" && (i.sites || []).indexOf(resolvedSlug) > -1;
      })).slice(0, 20);
      h =
        '<div class="cmsx-w">' +
        head(d) +
        '<div class="cmsx-faq">' +
        faqList
          .map(function (i) {
            var q = i.question || i.title || "";
            var a = i.answer || (i.data && i.data.resposta) || i.text || "";
            return "<details><summary>" + esc(q) + "</summary><p>" + esc(a) + "</p></details>";
          })
          .join("") +
        "</div>" +
        cta(d) +
        "</div>";
    } else if (kind === "mapa_3d") {
      var mapSrc = safeUrl(resolveImg(d.cta_url || d.embed_url || d.url || ""));
      var poster = resolveImg(d.image);
      h =
        '<div class="cmsx-w">' +
        head(d) +
        (poster
          ? '<div style="margin:18px 0"><img src="' + esc(poster) + '" alt="' + esc(d.title || "Mapa 3D") + '" style="width:100%;border-radius:20px;object-fit:cover;max-height:460px" loading="lazy"></div>'
          : "") +
        (d.cta_label || mapSrc !== "#"
          ? '<a class="cmsx-b" href="' + esc(mapSrc) + '" target="_blank" rel="noopener">' + esc(d.cta_label || "Explorar Mapa 3D") + "</a>"
          : "") +
        "</div>";
    } else if (
      kind === "collection" ||
      kind === "eventos" ||
      kind === "marcas_logos" ||
      kind === "lojas_diretorio"
    ) {
      var src = s.source || {};
      var colName =
        src.collection ||
        (kind === "eventos"
          ? "eventos"
          : kind === "marcas_logos"
          ? "marcas"
          : kind === "lojas_diretorio"
          ? "lojas"
          : "");
      var list = items
        .filter(function (i) {
          return (
            (!colName || i.collection === colName) &&
            (i.sites || []).indexOf(resolvedSlug) > -1 &&
            (!src.featured || i.featured) &&
            (!src.category || (i.categories || []).indexOf(src.category) > -1)
          );
        })
        .slice(0, src.limit || 12);
      h =
        '<div class="cmsx-w">' +
        head(d) +
        '<div class="cmsx-g">' +
        list
          .map(function (i) {
            var x = i.data || {};
            return cardNorm({
              image: i.image_url || x.imagem || x.poster || x.logo,
              title: i.title,
              text: x.descricao || x.texto || x.resumo || x.resposta,
              tag: x.selo || x.periodo || x.piso || x.segmento,
              link: x.link || x.cta_url || x.ingresso_url,
              link_label: x.cta_label,
            });
          })
          .join("") +
        "</div>" +
        cta(d) +
        "</div>";
    } else {
      h =
        '<div class="cmsx-w">' +
        head(d) +
        (d.body ? '<div class="cmsx-body">' + md(d.body) + "</div>" : "") +
        cta(d) +
        "</div>";
    }
    el.innerHTML = h;
  }

  function renderAdSection(el, s, cfg, resolvedSlug) {
    var items = (Array.isArray(cfg.items) ? cfg.items : []).filter(function (it) {
      return it && it.image && it.active !== false;
    });
    if (!items.length) {
      el.style.display = "none";
      return;
    }
    var fmt = cfg.format || "ad_banner";
    var heading = (s.data && s.data.title) || "";
    var showBadge = cfg.show_sponsored_badge !== false;
    var badgeHtml = showBadge ? '<span class="cmsad-badge">Publicidade</span>' : "";
    var resolveImg = function (u) {
      return normAsset(u || "", resolvedSlug);
    };
    var isExternal = function (u) {
      return /^https?:\/\//i.test(String(u || ""));
    };
    var linkAttrs = function (u) {
      var href = safeUrl(u);
      return 'href="' + esc(href) + '"' + (isExternal(href) ? ' target="_blank" rel="noopener noreferrer"' : "");
    };

    el.className = "cmsx cmsad cmsad-" + esc(fmt);
    el.setAttribute("data-ad-section", fmt);

    var headerHtml = heading
      ? '<div class="cmsad-head"><h2>' + esc(heading) + "</h2></div>"
      : "";

    if (fmt === "ad_banner") {
      var one = items[0];
      var src = resolveImg(one.image);
      var inner =
        '<div class="cmsad-banner-frame">' +
        '<img src="' + esc(src) + '" alt="' + esc(one.title || one.advertiser || s.label || "Anúncio") + '" loading="lazy">' +
        badgeHtml +
        (one.cta_label && one.link
          ? '<span class="cmsad-cta-pill">' + esc(one.cta_label) + " →</span>"
          : "") +
        "</div>";
      el.innerHTML =
        '<div class="cmsx-w">' +
        headerHtml +
        (one.link
          ? '<a class="cmsad-link" data-ad-id="' + esc(one.id || s.id || "") + '" ' + linkAttrs(one.link) + ">" + inner + "</a>"
          : '<div class="cmsad-link" data-ad-id="' + esc(one.id || s.id || "") + '">' + inner + "</div>") +
        "</div>";
      return;
    }

    if (fmt === "ad_banner_carousel") {
      var slidesHtml = items
        .map(function (it, idx) {
          var src = resolveImg(it.image);
          var body =
            '<div class="cmsad-banner-frame">' +
            '<img src="' + esc(src) + '" alt="' + esc(it.title || it.advertiser || "Banner " + (idx + 1)) + '" loading="' + (idx === 0 ? "eager" : "lazy") + '">' +
            badgeHtml +
            (it.cta_label && it.link
              ? '<span class="cmsad-cta-pill">' + esc(it.cta_label) + " →</span>"
              : "") +
            "</div>";
          return (
            '<div class="cmsad-bcar-slide' + (idx === 0 ? " is-active" : "") + '" data-slide-idx="' + idx + '">' +
            (it.link
              ? '<a class="cmsad-link" data-ad-id="' + esc(it.id || s.id || "") + '" ' + linkAttrs(it.link) + ">" + body + "</a>"
              : '<div class="cmsad-link" data-ad-id="' + esc(it.id || s.id || "") + '">' + body + "</div>") +
            "</div>"
          );
        })
        .join("");
      var dotsHtml =
        items.length > 1
          ? '<div class="cmsad-dots">' +
            items
              .map(function (_, idx) {
                return '<button type="button" class="cmsad-dot' + (idx === 0 ? " is-active" : "") + '" data-dot-idx="' + idx + '" aria-label="Slide ' + (idx + 1) + '"></button>';
              })
              .join("") +
            "</div>"
          : "";
      var navHtml =
        items.length > 1
          ? '<button type="button" class="cmsad-arrow cmsad-prev" aria-label="Banner anterior">‹</button>' +
            '<button type="button" class="cmsad-arrow cmsad-next" aria-label="Próximo banner">›</button>'
          : "";
      el.innerHTML =
        '<div class="cmsx-w">' +
        headerHtml +
        '<div class="cmsad-bcar">' +
        '<div class="cmsad-bcar-stage">' + slidesHtml + "</div>" +
        navHtml +
        dotsHtml +
        "</div></div>";

      if (items.length > 1) {
        var cur = 0;
        var slideEls = el.querySelectorAll(".cmsad-bcar-slide");
        var dotEls = el.querySelectorAll(".cmsad-dot");
        var goTo = function (next) {
          cur = (next + items.length) % items.length;
          slideEls.forEach(function (n, i) {
            n.classList.toggle("is-active", i === cur);
          });
          dotEls.forEach(function (n, i) {
            n.classList.toggle("is-active", i === cur);
          });
        };
        var prevBtn = el.querySelector(".cmsad-prev");
        var nextBtn = el.querySelector(".cmsad-next");
        prevBtn && prevBtn.addEventListener("click", function () { goTo(cur - 1); });
        nextBtn && nextBtn.addEventListener("click", function () { goTo(cur + 1); });
        dotEls.forEach(function (btn, i) {
          btn.addEventListener("click", function () { goTo(i); });
        });
        var sec = Number(cfg.autoplay_seconds != null ? cfg.autoplay_seconds : 6);
        if (sec > 0) {
          var paused = false;
          el.addEventListener("mouseenter", function () { paused = true; });
          el.addEventListener("mouseleave", function () { paused = false; });
          setInterval(function () {
            if (!paused && document.visibilityState === "visible") goTo(cur + 1);
          }, sec * 1000);
        }
      }
      return;
    }

    if (fmt === "ad_vertical_grid") {
      var cols = cfg.columns === 1 ? 1 : 2;
      var gridItems = items.slice(0, 5);
      var cardsHtml = gridItems
        .map(function (it) {
          var src = resolveImg(it.image);
          var inner =
            '<div class="cmsad-sq-frame">' +
            '<img src="' + esc(src) + '" alt="' + esc(it.title || it.advertiser || "Anúncio") + '" loading="lazy">' +
            badgeHtml +
            "</div>" +
            (it.title || it.advertiser || (it.cta_label && it.link)
              ? '<div class="cmsad-card-meta">' +
                (it.advertiser ? '<span class="cmsad-adv">' + esc(it.advertiser) + "</span>" : "") +
                (it.title ? "<h3>" + esc(it.title) + "</h3>" : "") +
                (it.cta_label && it.link ? '<span class="cmsad-cta-txt">' + esc(it.cta_label) + " →</span>" : "") +
                "</div>"
              : "");
          return it.link
            ? '<a class="cmsad-sq-card" data-ad-id="' + esc(it.id || s.id || "") + '" ' + linkAttrs(it.link) + ">" + inner + "</a>"
            : '<article class="cmsad-sq-card" data-ad-id="' + esc(it.id || s.id || "") + '">' + inner + "</article>";
        })
        .join("");
      el.innerHTML =
        '<div class="cmsx-w">' +
        headerHtml +
        '<div class="cmsad-vgrid cmsad-cols-' + cols + '">' +
        cardsHtml +
        "</div></div>";
      return;
    }

    if (fmt === "ad_horizontal_carousel") {
      var hCards = items
        .map(function (it) {
          var src = resolveImg(it.image);
          var inner =
            '<div class="cmsad-p34-frame">' +
            '<img src="' + esc(src) + '" alt="' + esc(it.title || it.advertiser || "Anúncio") + '" loading="lazy">' +
            badgeHtml +
            "</div>" +
            (it.title || it.advertiser || (it.cta_label && it.link)
              ? '<div class="cmsad-card-meta">' +
                (it.advertiser ? '<span class="cmsad-adv">' + esc(it.advertiser) + "</span>" : "") +
                (it.title ? "<h3>" + esc(it.title) + "</h3>" : "") +
                (it.cta_label && it.link ? '<span class="cmsad-cta-txt">' + esc(it.cta_label) + " →</span>" : "") +
                "</div>"
              : "");
          return it.link
            ? '<a class="cmsad-p34-card" data-ad-id="' + esc(it.id || s.id || "") + '" ' + linkAttrs(it.link) + ">" + inner + "</a>"
            : '<article class="cmsad-p34-card" data-ad-id="' + esc(it.id || s.id || "") + '">' + inner + "</article>";
        })
        .join("");
      el.innerHTML =
        '<div class="cmsx-w">' +
        '<div class="cmsad-hcar-head">' +
        (heading ? "<h2>" + esc(heading) + "</h2>" : "<div></div>") +
        (items.length > 1
          ? '<div class="cmsx-car-nav">' +
            '<button type="button" class="cmsx-car-btn cmsad-hprev" aria-label="Anúncio anterior">‹</button>' +
            '<button type="button" class="cmsx-car-btn cmsad-hnext" aria-label="Próximo anúncio">›</button>' +
            "</div>"
          : "") +
        "</div>" +
        '<div class="cmsad-hcar-track">' + hCards + "</div>" +
        "</div>";

      var trackEl = el.querySelector(".cmsad-hcar-track");
      var stepScroll = function (dir) {
        if (!trackEl) return;
        var cardEl = trackEl.querySelector(".cmsad-p34-card");
        var step = cardEl ? cardEl.getBoundingClientRect().width + 18 : 280;
        if (dir > 0 && trackEl.scrollLeft + trackEl.clientWidth >= trackEl.scrollWidth - 8) {
          trackEl.scrollTo({ left: 0, behavior: "smooth" });
        } else if (dir < 0 && trackEl.scrollLeft <= 4) {
          trackEl.scrollTo({ left: trackEl.scrollWidth, behavior: "smooth" });
        } else {
          trackEl.scrollBy({ left: dir * step, behavior: "smooth" });
        }
      };
      var hp = el.querySelector(".cmsad-hprev");
      var hn = el.querySelector(".cmsad-hnext");
      hp && hp.addEventListener("click", function () { stepScroll(-1); });
      hn && hn.addEventListener("click", function () { stepScroll(1); });

      var hSec = Number(cfg.autoplay_seconds != null ? cfg.autoplay_seconds : 5);
      if (hSec > 0 && items.length > 1) {
        var hPaused = false;
        el.addEventListener("mouseenter", function () { hPaused = true; });
        el.addEventListener("mouseleave", function () { hPaused = false; });
        setInterval(function () {
          if (!hPaused && document.visibilityState === "visible") stepScroll(1);
        }, hSec * 1000);
      }
    }
  }

  function renderFullpageAdModal(s, cfg, resolvedSlug) {
    var items = (Array.isArray(cfg.items) ? cfg.items : []).filter(function (it) {
      return it && it.image && it.active !== false;
    });
    if (!items.length) return;
    var ad = items[0];
    var storageKey = "nexus_ad_fp_" + resolvedSlug + "_" + (s.id || s.key || "modal");
    if (cfg.dismiss_mode !== "always") {
      try {
        if (sessionStorage.getItem(storageKey) === "1") return;
      } catch (e) {}
    }
    var prev = document.getElementById("nexus-ad-fullpage-modal");
    if (prev) prev.remove();

    var src = normAsset(ad.image, resolvedSlug);
    var href = ad.link ? safeUrl(ad.link) : "";
    var isExt = /^https?:\/\//i.test(href);
    var showBadge = cfg.show_sponsored_badge !== false;

    var modal = document.createElement("div");
    modal.id = "nexus-ad-fullpage-modal";
    modal.className = "cmsad-fp-overlay";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", ad.title || s.label || "Anúncio em destaque");
    modal.setAttribute("data-ad-id", ad.id || s.id || "");

    var mediaHtml =
      '<img class="cmsad-fp-img" src="' + esc(src) + '" alt="' + esc(ad.title || ad.advertiser || s.label || "Anúncio") + '">';
    var actionHtml = href
      ? '<a class="cmsad-fp-cta" href="' + esc(href) + '"' + (isExt ? ' target="_blank" rel="noopener noreferrer"' : "") + ">" +
        esc(ad.cta_label || "Ver detalhes") +
        " →</a>"
      : "";

    modal.innerHTML =
      '<div class="cmsad-fp-shell">' +
      (showBadge ? '<span class="cmsad-fp-badge">Publicidade</span>' : "") +
      '<button type="button" class="cmsad-fp-close" aria-label="Fechar anúncio">×</button>' +
      (href
        ? '<a class="cmsad-fp-link" href="' + esc(href) + '"' + (isExt ? ' target="_blank" rel="noopener noreferrer"' : "") + ">" + mediaHtml + "</a>"
        : '<div class="cmsad-fp-link">' + mediaHtml + "</div>") +
      (ad.title || actionHtml
        ? '<div class="cmsad-fp-bar">' +
          '<div class="cmsad-fp-bar-txt">' +
          (ad.advertiser ? '<span class="cmsad-fp-adv">' + esc(ad.advertiser) + "</span>" : "") +
          (ad.title ? "<strong>" + esc(ad.title) + "</strong>" : "") +
          "</div>" +
          actionHtml +
          "</div>"
        : "") +
      "</div>";

    var closeModal = function () {
      try {
        if (cfg.dismiss_mode !== "always") sessionStorage.setItem(storageKey, "1");
      } catch (e) {}
      modal.remove();
      document.documentElement.style.overflow = "";
      document.removeEventListener("keydown", onKey);
    };
    var onKey = function (ev) {
      if (ev.key === "Escape") closeModal();
    };
    modal.querySelector(".cmsad-fp-close").addEventListener("click", closeModal);
    modal.addEventListener("click", function (ev) {
      if (ev.target === modal) closeModal();
    });
    document.addEventListener("keydown", onKey);
    document.documentElement.style.overflow = "hidden";
    document.body.appendChild(modal);
  }

  function renderCarousels(list, resolvedSlug) {
    var box = document.querySelector("main") || document.body;
    if (!box) return;
    list.forEach(function (item) {
      var d = item.data || {};
      var slides = Array.isArray(d.slides) ? d.slides.filter(function (s) {
        return s && (s.image || s.title || s.text);
      }) : [];
      if (!slides.length) return;

      var pos = String(d.posicao || "").trim();
      var targetSite = "";
      var targetKey = pos;
      var colonIdx = pos.indexOf(":");
      if (colonIdx > -1) {
        targetSite = pos.slice(0, colonIdx).trim();
        targetKey = pos.slice(colonIdx + 1).trim();
      }
      if (targetSite && targetSite !== resolvedSlug) return;

      var existing = document.querySelector('[data-cms-carousel-id="' + item.id + '"]');
      if (existing) existing.remove();

      var sec = document.createElement("section");
      sec.className = "cmsx cmsx-carousel";
      sec.setAttribute("data-cms-carousel-id", item.id || "");
      sec.setAttribute("aria-label", item.title || "Carrossel");

      var cardsHtml = slides
        .map(function (s) {
          var img = s.image ? normAsset(s.image, resolvedSlug) : "";
          var href = s.link ? safeUrl(s.link) : "";
          var inner =
            (img
              ? '<div class="cmsx-car-media"><img src="' +
                esc(img) +
                '" alt="' +
                esc(s.title || item.title || "") +
                '" loading="lazy"></div>'
              : "") +
            (s.title || s.text || href
              ? '<div class="cmsx-car-body">' +
                (s.title ? "<h3>" + esc(s.title) + "</h3>" : "") +
                (s.text ? "<p>" + esc(s.text) + "</p>" : "") +
                (href ? '<span class="cmsx-car-link">Saiba mais →</span>' : "") +
                "</div>"
              : "");
          return href
            ? '<a class="cmsx-car-slide" href="' + esc(href) + '" target="_blank" rel="noopener">' + inner + "</a>"
            : '<article class="cmsx-car-slide">' + inner + "</article>";
        })
        .join("");

      sec.innerHTML =
        '<div class="cmsx-w">' +
        '<div class="cmsx-car-head">' +
        (item.title ? "<h2>" + esc(item.title) + "</h2>" : "<div></div>") +
        (slides.length > 1
          ? '<div class="cmsx-car-nav">' +
            '<button type="button" class="cmsx-car-btn" data-dir="-1" aria-label="Slide anterior">‹</button>' +
            '<button type="button" class="cmsx-car-btn" data-dir="1" aria-label="Próximo slide">›</button>' +
            "</div>"
          : "") +
        "</div>" +
        '<div class="cmsx-car-track">' +
        cardsHtml +
        "</div>" +
        "</div>";

      var trackEl = sec.querySelector(".cmsx-car-track");
      sec.querySelectorAll(".cmsx-car-btn").forEach(function (btn) {
        btn.addEventListener("click", function () {
          if (!trackEl) return;
          var dir = parseInt(btn.getAttribute("data-dir") || "1", 10);
          var step = Math.max(280, Math.round(trackEl.clientWidth * 0.8));
          trackEl.scrollBy({ left: dir * step, behavior: "smooth" });
        });
      });

      if (targetKey === "__after_hero") {
        var hero =
          document.getElementById("inicio") ||
          document.getElementById("hero") ||
          box.querySelector("section");
        if (hero && hero.parentNode === box) {
          box.insertBefore(sec, hero.nextSibling);
          return;
        }
      } else if (targetKey && targetKey !== "__before_footer") {
        var targetSec = document.getElementById(targetKey);
        if (targetSec && targetSec.parentNode) {
          targetSec.parentNode.insertBefore(sec, targetSec.nextSibling);
          return;
        }
      }
      var footer = box.querySelector("footer");
      if (footer && footer.parentNode === box) {
        box.insertBefore(sec, footer);
      } else {
        box.appendChild(sec);
      }
    });
  }

  function track(resolvedSlug) {
    var seen = {};
    var send = function (id, kind) {
      fetch("/api/public/cms/track-ad", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item: id, site: resolvedSlug, kind: kind }),
        keepalive: true,
      }).catch(function () {});
    };
    var io =
      "IntersectionObserver" in window
        ? new IntersectionObserver(
            function (es) {
              es.forEach(function (e) {
                var id = e.target.dataset.adId;
                if (e.isIntersecting && id && !seen[id]) {
                  seen[id] = 1;
                  send(id, "view");
                }
              });
            },
            { threshold: 0.5 }
          )
        : null;
    document.querySelectorAll("[data-ad-id]").forEach(function (n) {
      io && io.observe(n);
    });
    document.addEventListener("click", function (e) {
      var a = e.target.closest("[data-ad-id] a, a[data-ad-id]");
      if (a) {
        var n = a.closest("[data-ad-id]");
        n && send(n.dataset.adId, "click");
      }
    });
  }

  var css = document.createElement("style");
  css.textContent =
    ".cms-bar{position:fixed;left:16px;bottom:20px;z-index:79;max-width:min(560px,calc(100vw - 110px));display:flex;align-items:center;gap:10px;padding:10px 10px 10px 16px;border-radius:16px;background:rgba(17,17,17,.92);color:#fff;font:600 14px/1.35 system-ui,sans-serif;box-shadow:0 14px 40px -12px rgba(0,0,0,.5);animation:cmsin .5s .8s both}.cms-bar a{color:inherit}.cms-bar button{flex:none;width:30px;height:30px;border:0;border-radius:8px;background:rgba(255,255,255,.15);color:#fff;font-size:18px;cursor:pointer}@keyframes cmsin{from{opacity:0;transform:translateY(12px)}}" +
    ".cmsx{padding:clamp(56px,7vw,100px) max(5vw,18px);background-size:cover;background-position:center}.cmsx-w{max-width:1240px;margin:0 auto}" +
    ".cmsx h2{font-size:clamp(28px,3.6vw,46px);line-height:1.1;margin:0 0 12px;text-wrap:balance}.cmsx h2 em{font-style:normal;opacity:.75}.cmsx-k{font-weight:700;font-size:14px;opacity:.75;margin:0 0 10px}.cmsx-l{font-size:18px;opacity:.8;max-width:60ch;margin:0 0 24px}" +
    ".cmsx-ti{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(24px,5vw,64px);align-items:center}.cmsx-ti.left img{order:-1}.cmsx-ti img{width:100%;border-radius:20px;object-fit:cover;aspect-ratio:4/3}" +
    ".cmsx-body p{margin:0 0 12px;max-width:65ch}.cmsx-b{display:inline-flex;align-items:center;min-height:48px;padding:0 24px;margin-top:18px;border-radius:999px;background:#0b0b0b;color:#fff;text-decoration:none;font-weight:700}.cmsx-dark .cmsx-b{background:#fff;color:#111}" +
    ".cmsx-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr));gap:18px}.cmsx-c{border-radius:18px;overflow:hidden;background:rgba(127,127,127,.08);border:1px solid rgba(127,127,127,.18);transition:transform .3s}.cmsx-c:hover{transform:translateY(-5px)}.cmsx-c img{width:100%;aspect-ratio:16/10;object-fit:cover}.cmsx-c div{padding:16px 18px 18px}.cmsx-c h3{margin:6px 0;font-size:18px}.cmsx-c p{margin:0;opacity:.8;font-size:15px}.cmsx-c a{display:inline-block;margin-top:10px;font-weight:700}.cmsx-t{font-size:12px;font-weight:700;opacity:.7}" +
    ".cmsx-gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr));gap:12px}.cmsx-gal figure{margin:0;position:relative;border-radius:16px;overflow:hidden}.cmsx-gal img{width:100%;aspect-ratio:1;object-fit:cover;transition:transform .6s}.cmsx-gal figure:hover img{transform:scale(1.06)}.cmsx-gal figcaption{position:absolute;left:10px;bottom:10px;padding:4px 10px;border-radius:99px;background:rgba(255,255,255,.92);color:#111;font-size:13px;font-weight:700}" +
    ".cmsx-dark{color:#fff;min-height:380px;display:grid;align-items:end}.cmsx-ban{max-width:1240px}" +
    ".cmsx-faq details{border-bottom:1px solid rgba(127,127,127,.22);padding:14px 0}.cmsx-faq summary{cursor:pointer;font-weight:700;font-size:16px}.cmsx-faq p{margin:8px 0 0;opacity:.85}" +
    ".cmsx-car-head{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:20px;flex-wrap:wrap}.cmsx-car-head h2{margin:0}" +
    ".cmsx-car-nav{display:flex;gap:8px}.cmsx-car-btn{width:42px;height:42px;border-radius:999px;border:1px solid rgba(127,127,127,.28);background:rgba(127,127,127,.08);color:inherit;font-size:22px;line-height:1;cursor:pointer;display:grid;place-items:center;transition:background .2s,transform .2s}.cmsx-car-btn:hover{background:rgba(127,127,127,.18);transform:translateY(-1px)}" +
    ".cmsx-car-track{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(min(84vw,320px),360px);gap:18px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:8px;scrollbar-width:thin}" +
    ".cmsx-car-slide{scroll-snap-align:start;display:flex;flex-direction:column;border-radius:18px;overflow:hidden;background:rgba(127,127,127,.07);border:1px solid rgba(127,127,127,.18);color:inherit;text-decoration:none;transition:transform .25s,box-shadow .25s}.cmsx-car-slide:hover{transform:translateY(-4px);box-shadow:0 16px 34px -18px rgba(0,0,0,.35)}" +
    ".cmsx-car-media{aspect-ratio:16/10;overflow:hidden;background:rgba(127,127,127,.12)}.cmsx-car-media img{width:100%;height:100%;object-fit:cover;display:block}" +
    ".cmsx-car-body{padding:16px 18px 18px;display:flex;flex-direction:column;gap:6px;flex:1}.cmsx-car-body h3{margin:0;font-size:18px;line-height:1.25}.cmsx-car-body p{margin:0;font-size:14.5px;opacity:.82;line-height:1.5}.cmsx-car-link{margin-top:auto;padding-top:8px;font-weight:700;font-size:14px}" +
    ".nx-lead-confirm{margin-top:12px;padding:16px 18px;border-radius:14px;background:rgba(16,185,129,.12);border:1px solid rgba(16,185,129,.35);text-align:left}" +
    ".nx-lead-title{margin:0 0 6px;font-size:15px;line-height:1.4;display:flex;flex-wrap:wrap;align-items:center;gap:8px}" +
    ".nx-lead-ref{display:inline-block;padding:2px 8px;border-radius:999px;background:rgba(16,185,129,.22);font:700 12px/1.4 monospace}" +
    ".nx-lead-sub{margin:0 0 12px;font-size:13.5px;opacity:.9;line-height:1.45}" +
    ".nx-lead-actions{display:flex;flex-wrap:wrap;gap:10px}" +
    ".nx-wa-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 18px;border-radius:999px;background:#25D366;color:#fff !important;font:700 14px/1.2 system-ui,sans-serif;text-decoration:none !important;box-shadow:0 8px 20px -6px rgba(37,211,102,.55);transition:transform .2s,filter .2s}" +
    ".nx-wa-btn:hover{transform:translateY(-1px);filter:brightness(1.05)}" +
    ".cmsad{padding:clamp(28px,4vw,52px) max(4vw,16px)}" +
    ".cmsad-head{margin-bottom:16px}.cmsad-head h2{margin:0;font-size:clamp(22px,2.8vw,34px)}" +
    ".cmsad-badge{position:absolute;left:12px;top:12px;z-index:2;padding:3px 10px;border-radius:999px;background:rgba(15,23,42,.72);color:#fff;font:700 10px/1.4 system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;backdrop-filter:blur(6px)}" +
    ".cmsad-cta-pill{position:absolute;right:16px;bottom:16px;z-index:2;padding:8px 16px;border-radius:999px;background:rgba(255,255,255,.94);color:#0f172a;font:700 13px/1.2 system-ui,sans-serif;box-shadow:0 8px 24px -8px rgba(0,0,0,.45)}" +
    ".cmsad-link{display:block;text-decoration:none;color:inherit}" +
    ".cmsad-banner-frame{position:relative;width:100%;aspect-ratio:32/9;border-radius:20px;overflow:hidden;background:rgba(15,23,42,.08);box-shadow:0 16px 38px -22px rgba(0,0,0,.38)}" +
    ".cmsad-banner-frame img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .45s ease}" +
    ".cmsad-link:hover .cmsad-banner-frame img{transform:scale(1.02)}" +
    ".cmsad-bcar{position:relative}.cmsad-bcar-stage{position:relative;overflow:hidden;border-radius:20px}" +
    ".cmsad-bcar-slide{display:none}.cmsad-bcar-slide.is-active{display:block;animation:cmsadfade .35s ease}" +
    "@keyframes cmsadfade{from{opacity:.45}to{opacity:1}}" +
    ".cmsad-arrow{position:absolute;top:50%;transform:translateY(-50%);z-index:4;width:44px;height:44px;border:0;border-radius:999px;background:rgba(15,23,42,.62);color:#fff;font-size:26px;line-height:1;cursor:pointer;display:grid;place-items:center;backdrop-filter:blur(6px);transition:background .2s,transform .2s}" +
    ".cmsad-arrow:hover{background:rgba(15,23,42,.88);transform:translateY(-50%) scale(1.05)}.cmsad-prev{left:14px}.cmsad-next{right:14px}" +
    ".cmsad-dots{display:flex;justify-content:center;gap:8px;margin-top:12px}" +
    ".cmsad-dot{width:10px;height:10px;border:0;border-radius:999px;background:rgba(127,127,127,.35);cursor:pointer;padding:0;transition:width .2s,background .2s}" +
    ".cmsad-dot.is-active{width:26px;background:currentColor}" +
    ".cmsad-vgrid{display:grid;gap:20px;margin:0 auto}.cmsad-vgrid.cmsad-cols-1{grid-template-columns:1fr;max-width:640px}.cmsad-vgrid.cmsad-cols-2{grid-template-columns:repeat(2,minmax(0,1fr));max-width:960px}" +
    ".cmsad-sq-card,.cmsad-p34-card{display:flex;flex-direction:column;border-radius:18px;overflow:hidden;background:rgba(127,127,127,.07);border:1px solid rgba(127,127,127,.18);text-decoration:none;color:inherit;transition:transform .25s,box-shadow .25s}" +
    ".cmsad-sq-card:hover,.cmsad-p34-card:hover{transform:translateY(-4px);box-shadow:0 16px 34px -18px rgba(0,0,0,.35)}" +
    ".cmsad-sq-frame{position:relative;width:100%;aspect-ratio:1/1;overflow:hidden;background:rgba(15,23,42,.08)}" +
    ".cmsad-sq-frame img,.cmsad-p34-frame img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .4s ease}" +
    ".cmsad-sq-card:hover .cmsad-sq-frame img,.cmsad-p34-card:hover .cmsad-p34-frame img{transform:scale(1.04)}" +
    ".cmsad-card-meta{padding:12px 14px 14px;display:flex;flex-direction:column;gap:4px}.cmsad-card-meta h3{margin:0;font-size:15.5px;line-height:1.3}.cmsad-adv{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;opacity:.65}.cmsad-cta-txt{margin-top:4px;font-size:13px;font-weight:700}" +
    ".cmsad-hcar-head{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:16px}.cmsad-hcar-head h2{margin:0;font-size:clamp(22px,2.8vw,34px)}" +
    ".cmsad-hcar-track{display:grid;grid-auto-flow:column;grid-auto-columns:calc((100% - 54px) / 4);gap:18px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:8px;scrollbar-width:thin}" +
    ".cmsad-p34-card{scroll-snap-align:start}.cmsad-p34-frame{position:relative;width:100%;aspect-ratio:3/4;overflow:hidden;background:rgba(15,23,42,.08)}" +
    ".cmsad-fp-overlay{position:fixed;inset:0;z-index:99999;background:rgba(6,10,22,.88);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:clamp(12px,3vw,28px);animation:cmsadfade .25s ease}" +
    ".cmsad-fp-shell{position:relative;width:min(96vw,1360px);height:min(92vh,860px);border-radius:22px;overflow:hidden;background:#0b1120;box-shadow:0 32px 90px -20px rgba(0,0,0,.75);display:flex;flex-direction:column}" +
    ".cmsad-fp-badge{position:absolute;left:18px;top:18px;z-index:5;padding:5px 12px;border-radius:999px;background:rgba(15,23,42,.75);color:#fff;font:700 11px/1.3 system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;backdrop-filter:blur(6px)}" +
    ".cmsad-fp-close{position:absolute;right:16px;top:16px;z-index:6;width:44px;height:44px;border:1px solid rgba(255,255,255,.35);border-radius:999px;background:rgba(15,23,42,.82);color:#fff;font-size:28px;line-height:1;cursor:pointer;display:grid;place-items:center;transition:background .2s,transform .2s}" +
    ".cmsad-fp-close:hover{background:#fff;color:#0f172a;transform:scale(1.06)}" +
    ".cmsad-fp-link{flex:1;min-height:0;display:block;width:100%;height:100%;overflow:hidden}" +
    ".cmsad-fp-img{width:100%;height:100%;object-fit:cover;display:block}" +
    ".cmsad-fp-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;background:rgba(15,23,42,.95);color:#fff;font-family:system-ui,sans-serif}" +
    ".cmsad-fp-bar-txt{display:flex;flex-direction:column;gap:2px}.cmsad-fp-adv{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;opacity:.7}" +
    ".cmsad-fp-cta{display:inline-flex;align-items:center;gap:6px;padding:10px 20px;border-radius:999px;background:#fff;color:#0f172a;font:700 14px/1.2 system-ui,sans-serif;text-decoration:none;transition:transform .2s}.cmsad-fp-cta:hover{transform:translateY(-1px)}" +
    "@media(max-width:1024px){.cmsad-hcar-track{grid-auto-columns:calc((100% - 18px) / 2)}}" +
    "@media(max-width:640px){.cmsad-vgrid.cmsad-cols-2{grid-template-columns:1fr}.cmsad-hcar-track{grid-auto-columns:76vw}.cmsad-banner-frame{aspect-ratio:16/7}}" +
    "@media(max-width:800px){.cmsx-ti{grid-template-columns:1fr}.cmsx-ti.left img{order:0}}";
  document.head.appendChild(css);
})();
