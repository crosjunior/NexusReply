import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { resolveWidgetPublicOrigin } from "@/lib/webchat/public-leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const origin = resolveWidgetPublicOrigin(req.headers, req.nextUrl.origin, env.appUrl);

  const script = `(function(){
  try {
    if (document.getElementById("nexus-webchat-launcher")) return;
    var s =
      document.currentScript ||
      document.querySelector('script[src*="/widget/nexus-chat.js"]') ||
      document.querySelector('script[data-workspace][src*="widget.js"]');
    var key = (s && s.getAttribute("data-workspace")) || window.__NEXUS_PUBLIC_KEY || "";
    var slug = (s && s.getAttribute("data-empreendimento-slug")) || document.documentElement.getAttribute("data-cms-site") || "";
    var fallbackColor = (s && s.getAttribute("data-color")) || "#2563eb";
    if (!key && !slug) return;
    var base = ${JSON.stringify(origin)};
    try {
      if (s && s.src) {
        var resolved = new URL(s.src, window.location.href);
        if (/^https?:$/i.test(resolved.protocol) && !/^0\\.0\\.0\\.0$/i.test(resolved.hostname)) {
          base = resolved.origin;
        }
      }
    } catch (e) {}
    base = base.replace(/\\/+$/, "");
    var cfgUrl = key
      ? base + "/api/public/webchat/config?key=" + encodeURIComponent(key)
      : base + "/api/public/webchat/config?slug=" + encodeURIComponent(slug);
    fetch(cfgUrl, { cache: "no-store" })
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(cfg){
        if (!cfg || !cfg.enabled) return;
        var resolvedKey = key || (typeof cfg.publicKey === "string" ? cfg.publicKey : "");
        if (!resolvedKey) return;
        if (document.getElementById("nexus-webchat-launcher")) return;
        var side = cfg.position === "left" ? "left:20px;" : "right:20px;";
        var color = cfg.primaryColor || fallbackColor || "#2563eb";
        var avatarUrl = typeof cfg.avatarUrl === "string" ? cfg.avatarUrl.trim() : "";
        var btn = document.createElement("button");
        btn.id = "nexus-webchat-launcher";
        btn.type = "button";
        btn.setAttribute("aria-label", cfg.title || "Abrir chat");
        btn.style.cssText = "position:fixed;bottom:20px;" + side + "z-index:2147483000;width:58px;height:58px;border-radius:9999px;border:2px solid " + color + ";cursor:pointer;color:#fff;font-size:22px;display:flex;align-items:center;justify-content:center;padding:0;line-height:1;overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,.24);background:" + color + ";";
        var avatarImg = null;
        if (avatarUrl) {
          avatarImg = document.createElement("img");
          avatarImg.src = avatarUrl;
          avatarImg.alt = cfg.title || "Avatar do chat";
          avatarImg.style.cssText = "width:100%;height:100%;object-fit:cover;aspect-ratio:1/1;border-radius:9999px;display:block;pointer-events:none;";
          avatarImg.onerror = function(){
            if (avatarImg && avatarImg.parentNode) avatarImg.parentNode.removeChild(avatarImg);
            avatarImg = null;
            if (!open) btn.textContent = "💬";
          };
          btn.appendChild(avatarImg);
        } else {
          btn.textContent = "💬";
        }
        var box = document.createElement("div");
        box.id = "nexus-webchat-panel";
        box.style.cssText = "position:fixed;bottom:88px;" + side + "z-index:2147483000;width:360px;max-width:calc(100vw - 32px);height:520px;max-height:calc(100vh - 110px);border-radius:16px;overflow:hidden;box-shadow:0 16px 40px rgba(0,0,0,.25);display:none;background:#fff;";
        var iframe = document.createElement("iframe");
        iframe.src = base + "/widget/chat?key=" + encodeURIComponent(resolvedKey);
        iframe.style.cssText = "width:100%;height:100%;border:0;";
        iframe.title = cfg.title || "Chat";
        box.appendChild(iframe);
        var open = false;
        function renderLauncherState(){
          if (open) {
            btn.textContent = "✕";
          } else if (avatarImg) {
            btn.textContent = "";
            btn.appendChild(avatarImg);
          } else {
            btn.textContent = "💬";
          }
        }
        btn.addEventListener("click", function(){
          open = !open;
          box.style.display = open ? "block" : "none";
          renderLauncherState();
        });
        function mount(){
          if (!document.body || document.getElementById("nexus-webchat-launcher")) return;
          document.body.appendChild(box);
          document.body.appendChild(btn);
        }
        if (document.body) mount();
        else document.addEventListener("DOMContentLoaded", mount, { once: true });
      })
      .catch(function(){});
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
