import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { findCmsSiteBySlug } from "@/lib/cms-v2/server";
import { injectWebchatWidgetScript, isWebchatEnabledForLandingPage } from "@/lib/cms-v2/webchat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SAFE_LAYOUT_RE = /^[a-z0-9-]+$/;

function escapeHtmlAttr(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const preview = req.nextUrl.searchParams.get("preview") === "1";
  const site = await findCmsSiteBySlug(slug, { preview });

  if (!site) {
    // Fallback para empreendimentos legados sem site CMS
    const { data: legacyEmp } = await admin()
      .from("empreendimentos")
      .select("slug")
      .eq("slug", slug.trim().toLowerCase())
      .eq("ativo", true)
      .maybeSingle();

    if (legacyEmp?.slug) {
      const target = req.nextUrl.clone();
      target.pathname = `/lp/legacy/${encodeURIComponent(String(legacyEmp.slug))}`;
      return NextResponse.redirect(target, 307);
    }

    return new NextResponse(
      `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Página não encontrada</title><style>body{margin:0;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;background:#0a1628;color:#fff;text-align:center;padding:24px}h1{font-size:28px;margin:0 0 8px}p{opacity:.7;margin:0}</style></head><body><div><h1>Landing page não encontrada</h1><p>Esta página não está publicada ou o endereço está incorreto.</p></div></body></html>`,
      { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  const layout = String(site.layout || "").trim().toLowerCase();
  const baseDir = path.join(process.cwd(), "public", "cms-sites");
  const customFile =
    SAFE_LAYOUT_RE.test(layout) && layout !== "lp"
      ? path.join(baseDir, layout, "index.html")
      : null;
  const isCustomTemplate = customFile ? await fileExists(customFile) : false;
  const templateFile = isCustomTemplate && customFile ? customFile : path.join(baseDir, "lp", "index.html");

  let html: string;
  try {
    html = await fs.readFile(templateFile, "utf8");
  } catch {
    return new NextResponse("Template da landing page indisponível.", { status: 500 });
  }

  const safeSlug = escapeHtmlAttr(String(site.slug));
  if (!isCustomTemplate) {
    // Injeta data-cms-site para o motor dinâmico de 3 layouts carregar direto em /lp/<slug>
    html = html.replace(/<html([^>]*)>/i, `<html$1 data-cms-site="${safeSlug}" data-nexus-webchat="1">`);
  } else if (site.slug !== layout) {
    html = html.replace(/data-site="[^"]*"/, `data-site="${safeSlug}"`);
  }

  // Injeta dinamicamente o script do Chatbot do Site quando habilitado para esta Landing Page
  if (site.workspace_id) {
    const db = admin();
    const [cfgRes, keyRes] = await Promise.all([
      db
        .from("webchat_configs")
        .select("is_enabled, show_on_landing_pages, landing_page_slugs")
        .eq("workspace_id", site.workspace_id)
        .maybeSingle(),
      db
        .from("workspace_public_keys")
        .select("public_key")
        .eq("workspace_id", site.workspace_id)
        .eq("is_active", true)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle(),
    ]);
    const pubKey = keyRes.data?.public_key ? String(keyRes.data.public_key) : "";
    if (
      pubKey &&
      isWebchatEnabledForLandingPage(
        cfgRes.data as {
          is_enabled?: boolean | null;
          show_on_landing_pages?: boolean | null;
          landing_page_slugs?: string[] | null;
        } | null,
        site.slug,
      )
    ) {
      html = injectWebchatWidgetScript(html, pubKey);
    }
  }

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": preview
        ? "no-store, max-age=0"
        : "public, s-maxage=60, stale-while-revalidate=300",
    },
  });
}
