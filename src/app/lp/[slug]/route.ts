import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { findCmsSiteBySlug } from "@/lib/cms-v2/server";
import { injectUnifiedWebchatScript, isWebchatEnabledForLandingPage } from "@/lib/cms-v2/webchat";
import { resolveCanonicalLpSlug, resolvePublicLpSlugCandidates } from "@/lib/cms/public-lp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SAFE_LAYOUT_RE = /^[a-z0-9-]+$/;

function escapeHtmlAttr(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
}

function rewriteRobotsMeta(html: string, seoIndexavel: boolean): string {
  const content = seoIndexavel ? "index, follow" : "noindex, nofollow";
  const metaTag = `<meta name="robots" content="${content}">`;
  const robotsRe = /<meta\s+[^>]*name\s*=\s*["']robots["'][^>]*>/i;
  if (robotsRe.test(html)) {
    return html.replace(robotsRe, metaTag);
  }
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `  ${metaTag}\n</head>`);
  }
  return `${metaTag}\n${html}`;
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
  const slugCandidates = resolvePublicLpSlugCandidates(slug);

  let site = await findCmsSiteBySlug(slug, { preview });
  if (!site) {
    for (const candidate of slugCandidates) {
      if (candidate === slug.trim().toLowerCase()) continue;
      site = await findCmsSiteBySlug(candidate, { preview });
      if (site) break;
    }
  }

  if (!site) {
    // Fallback para empreendimentos legados sem site CMS
    const { data: legacyEmp } = await admin()
      .from("empreendimentos")
      .select("slug")
      .in("slug", slugCandidates.length ? slugCandidates : [slug.trim().toLowerCase()])
      .eq("ativo", true)
      .limit(1)
      .maybeSingle();

    if (legacyEmp?.slug) {
      const target = req.nextUrl.clone();
      target.pathname = `/lp/legacy/${encodeURIComponent(String(legacyEmp.slug))}`;
      return NextResponse.redirect(target, 307);
    }

    return new NextResponse(
      `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>Página não encontrada</title><style>body{margin:0;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;background:#0a1628;color:#fff;text-align:center;padding:24px}h1{font-size:28px;margin:0 0 8px}p{opacity:.7;margin:0}</style></head><body><div><h1>Landing page não encontrada</h1><p>Esta página não está publicada ou o endereço está incorreto.</p></div></body></html>`,
      { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex, nofollow" } },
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
  const activePortalSlug = encodeURIComponent(slug.trim() || String(site.slug));
  if (!isCustomTemplate) {
    // Injeta data-cms-site para o motor dinâmico de 3 layouts carregar direto em /lp/<slug>
    html = html.replace(/<html([^>]*)>/i, `<html$1 data-cms-site="${safeSlug}" data-nexus-webchat="1">`);
  } else if (site.slug !== layout) {
    html = html.replace(/data-site="[^"]*"/, `data-site="${safeSlug}"`);
  }
  // Garante que links de páginas do portal (Mapa Virtual, Lojas e Grupo Mendes) preservem o slug ativo na URL (ex: /lp/brisamarshopping vs /lp/brisamar)
  html = html.replace(
    /\/lp\/(?:brisamar|brisamarshopping|praiamarshopping|villamar|villamarshopping|praiamarcorporate)\/(mapa|lojas|grupo-mendes)/gi,
    (_m, sub: string) => `/lp/${activePortalSlug}/${sub.toLowerCase()}`,
  );

  const db = admin();
  const siteCandidates = resolvePublicLpSlugCandidates(site.slug);

  const [empRes, keyRes, cfgRes] = await Promise.all([
    site.empreendimento_id
      ? db
          .from("empreendimentos")
          .select("slug, seo_indexavel")
          .eq("id", site.empreendimento_id)
          .maybeSingle()
      : db
          .from("empreendimentos")
          .select("slug, seo_indexavel")
          .in("slug", siteCandidates.length ? siteCandidates : [site.slug])
          .limit(1)
          .maybeSingle(),
    site.workspace_id
      ? db
          .from("workspace_public_keys")
          .select("public_key")
          .eq("workspace_id", site.workspace_id)
          .eq("is_active", true)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    site.workspace_id
      ? db
          .from("webchat_configs")
          .select("is_enabled, show_on_landing_pages, landing_page_slugs, primary_color")
          .eq("workspace_id", site.workspace_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  // Resolve SEO indexavel: prioridade para toggle salvo em cms_sites.settings.seo_indexavel,
  // depois coluna cms_sites.seo_indexavel, depois empreendimentos.seo_indexavel (default: false)
  const settingsObj = (site.settings as Record<string, unknown> | null) ?? null;
  const siteWithSeo = site as typeof site & { seo_indexavel?: boolean | null };
  const empWithSeo = empRes.data as { slug?: string; seo_indexavel?: boolean | null } | null;

  const seoIndexavel =
    typeof settingsObj?.seo_indexavel === "boolean"
      ? settingsObj.seo_indexavel
      : typeof siteWithSeo.seo_indexavel === "boolean"
        ? siteWithSeo.seo_indexavel
        : typeof empWithSeo?.seo_indexavel === "boolean"
          ? empWithSeo.seo_indexavel
          : false;

  const robotsContent = seoIndexavel ? "index, follow" : "noindex, nofollow";
  html = rewriteRobotsMeta(html, seoIndexavel);

  // Injeta /widget/nexus-chat.js (que carrega o iframe oficial WebchatIframeClient)
  // respeitando a configuração salva em webchat_configs (cor, foto, título e LPs habilitadas)
  const empreendimentoSlug = resolveCanonicalLpSlug(empWithSeo?.slug || site.slug);
  const pubKey = keyRes.data?.public_key ? String(keyRes.data.public_key) : null;
  const webchatCfg = cfgRes.data as {
    is_enabled?: boolean | null;
    show_on_landing_pages?: boolean | null;
    landing_page_slugs?: string[] | null;
    primary_color?: string | null;
  } | null;
  const slugChecks = Array.from(new Set([site.slug, empreendimentoSlug, ...siteCandidates].filter(Boolean)));
  const webchatEnabledForLp = slugChecks.some((s) => isWebchatEnabledForLandingPage(webchatCfg, s));

  if (pubKey && webchatEnabledForLp) {
    html = injectUnifiedWebchatScript(html, {
      publicKey: pubKey,
      empreendimentoSlug,
      primaryColor: webchatCfg?.primary_color || "#2563eb",
    });
  }

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Robots-Tag": robotsContent,
      "Cache-Control": "no-store, max-age=0",
    },
  });
}
