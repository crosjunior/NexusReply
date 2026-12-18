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
        apply(payload.site, payload.sections || [], payload.items || []);
        mountWebchat(payload.nexus);
      };
      document.readyState === "loading"
        ? document.addEventListener("DOMContentLoaded", go)
        : go();
    })
    .catch(function (e) {
      if (window.console) console.info("[CMS] usando conteúdo estático:", e && e.message);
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

    sections.forEach(function (s) {
      var el = document.getElementById(s.key);
      if (s.type !== "native" && !el && box) {
        el = document.createElement("section");
        el.id = s.key;
        el.className = "cmsx cmsx-" + s.type;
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
      if (s.type === "native") fill(el, s.data || {}, resolvedSlug);
      else render(el, s, items, resolvedSlug);
      overrides(s.data || {}, resolvedSlug);
    });

    if (box) {
      var kids = [].slice.call(box.children).filter(function (n) {
        return n.tagName === "SECTION" && n.id && byKey[n.id];
      });
      kids.sort(function (a, b) {
        return byKey[a.id].sort - byKey[b.id].sort;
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
  function render(el, s, items, resolvedSlug) {
    var d = s.data || {};
    if (d.bg) el.style.background = d.bg;
    if (d.color) el.style.color = d.color;
    var h = "";
    if (s.type === "text_image") {
      h =
        '<div class="cmsx-w cmsx-ti' +
        (d.image_side === "left" ? " left" : "") +
        '"><div>' +
        head(d) +
        (d.body ? '<div class="cmsx-body">' + md(d.body) + "</div>" : "") +
        cta(d) +
        "</div>" +
        (d.image
          ? '<img src="' +
            esc(d.image) +
            '" alt="' +
            esc(d.image_alt || d.title || "") +
            '" loading="lazy">'
          : "") +
        "</div>";
    } else if (s.type === "banner") {
      el.classList.add("cmsx-dark");
      if (d.image) {
        el.style.backgroundImage =
          "linear-gradient(0deg,rgba(0,0,0,.72),rgba(0,0,0,.25)),url('" +
          d.image.replace(/'/g, "%27") +
          "')";
      }
      h = '<div class="cmsx-w cmsx-ban">' + head(d) + cta(d) + "</div>";
    } else if (s.type === "cards") {
      h =
        '<div class="cmsx-w">' +
        head(d) +
        '<div class="cmsx-g">' +
        (d.items || []).map(card).join("") +
        "</div>" +
        cta(d) +
        "</div>";
    } else if (s.type === "gallery") {
      h =
        '<div class="cmsx-w">' +
        head(d) +
        '<div class="cmsx-gal">' +
        (d.items || [])
          .map(function (c) {
            return (
              '<figure><img src="' +
              esc(c.image) +
              '" alt="' +
              esc(c.title || "") +
              '" loading="lazy">' +
              (c.title ? "<figcaption>" + esc(c.title) + "</figcaption>" : "") +
              "</figure>"
            );
          })
          .join("") +
        "</div></div>";
    } else if (s.type === "collection") {
      var src = s.source || {};
      var list = items
        .filter(function (i) {
          return (
            i.collection === src.collection &&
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
            return card({
              image: x.imagem || x.poster || x.logo,
              title: i.title,
              text: x.descricao || x.texto || x.resumo || x.resposta,
              tag: x.selo || x.periodo || x.segmento,
              link: x.link || x.cta_url || x.ingresso_url,
              link_label: x.cta_label,
            });
          })
          .join("") +
        "</div>" +
        cta(d) +
        "</div>";
    } else if (s.type === "html") {
      h =
        '<div class="cmsx-w">' +
        head(d) +
        '<div class="cmsx-body">' +
        md(d.body || "") +
        "</div>" +
        cta(d) +
        "</div>";
    }
    el.innerHTML = h;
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
    ".nx-lead-confirm{margin-top:12px;padding:16px 18px;border-radius:14px;background:rgba(16,185,129,.12);border:1px solid rgba(16,185,129,.35);text-align:left}" +
    ".nx-lead-title{margin:0 0 6px;font-size:15px;line-height:1.4;display:flex;flex-wrap:wrap;align-items:center;gap:8px}" +
    ".nx-lead-ref{display:inline-block;padding:2px 8px;border-radius:999px;background:rgba(16,185,129,.22);font:700 12px/1.4 monospace}" +
    ".nx-lead-sub{margin:0 0 12px;font-size:13.5px;opacity:.9;line-height:1.45}" +
    ".nx-lead-actions{display:flex;flex-wrap:wrap;gap:10px}" +
    ".nx-wa-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 18px;border-radius:999px;background:#25D366;color:#fff !important;font:700 14px/1.2 system-ui,sans-serif;text-decoration:none !important;box-shadow:0 8px 20px -6px rgba(37,211,102,.55);transition:transform .2s,filter .2s}" +
    ".nx-wa-btn:hover{transform:translateY(-1px);filter:brightness(1.05)}" +
    "@media(max-width:800px){.cmsx-ti{grid-template-columns:1fr}.cmsx-ti.left img{order:0}}";
  document.head.appendChild(css);
})();
