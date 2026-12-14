import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin.replace(/\/+$/, "");

  const script = `(function(){
  try {
    var s = document.currentScript;
    var key = s && s.getAttribute("data-workspace");
    if (!key) return;
    var base = "${origin}";
    fetch(base + "/api/public/webchat/config?key=" + encodeURIComponent(key))
      .then(function(r){ return r.json(); })
      .then(function(cfg){
        if (!cfg || !cfg.enabled) return;
        var side = cfg.position === "left" ? "left:20px;" : "right:20px;";
        var color = cfg.primaryColor || "#4f46e5";
        var btn = document.createElement("button");
        btn.setAttribute("aria-label", cfg.title || "Abrir chat");
        btn.style.cssText = "position:fixed;bottom:20px;" + side + "z-index:2147483000;width:56px;height:56px;border-radius:9999px;border:none;cursor:pointer;color:#fff;font-size:22px;box-shadow:0 8px 24px rgba(0,0,0,.22);background:" + color + ";";
        btn.textContent = "💬";
        var box = document.createElement("div");
        box.style.cssText = "position:fixed;bottom:86px;" + side + "z-index:2147483000;width:360px;max-width:calc(100vw - 32px);height:520px;max-height:calc(100vh - 110px);border-radius:16px;overflow:hidden;box-shadow:0 16px 40px rgba(0,0,0,.25);display:none;background:#fff;";
        var iframe = document.createElement("iframe");
        iframe.src = base + "/widget/chat?key=" + encodeURIComponent(key);
        iframe.style.cssText = "width:100%;height:100%;border:0;";
        iframe.title = cfg.title || "Chat";
        box.appendChild(iframe);
        var open = false;
        btn.addEventListener("click", function(){
          open = !open;
          box.style.display = open ? "block" : "none";
          btn.textContent = open ? "✕" : "💬";
        });
        document.body.appendChild(box);
        document.body.appendChild(btn);
      })
      .catch(function(){});
  } catch (e) {}
})();`;

  return new NextResponse(script, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
