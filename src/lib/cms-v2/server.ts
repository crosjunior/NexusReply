import "server-only";
import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { getSessionContext } from "@/lib/supabase/server";
import { resolveCmsEffectiveRole } from "@/lib/cms/permissions";
import { invalidarCacheEmpreendimento } from "@/lib/cms/cache";
import type { CmsPapel } from "@/lib/cms/types";
import type { Item, Section, Site } from "./types";
import { isWebchatEnabledForLandingPage } from "./webchat";

export const CMS_MEDIA_BUCKET = "cms-media";

/** Normaliza slug de entrada para busca em `cms_sites` e `empreendimentos`. */
export function resolveCmsSiteSlug(rawSlug: string): string {
  return rawSlug.trim().toLowerCase();
}

/**
 * Resolve um registro em `cms_sites` aceitando tanto o slug direto do CMS quanto
 * o slug legado da tabela `empreendimentos` vinculada via `empreendimento_id`.
 */
export async function findCmsSiteBySlug(
  rawSlug: string,
  opts?: { preview?: boolean },
): Promise<Site | null> {
  const db = admin();
  const clean = resolveCmsSiteSlug(rawSlug);
  if (!clean) return null;
  const preview = Boolean(opts?.preview);

  let directQuery = db.from("cms_sites").select("*").eq("slug", clean);
  if (!preview) directQuery = directQuery.eq("published", true);
  const { data: direct } = await directQuery.maybeSingle();
  if (direct) return direct as Site;

  // Fallback dinâmico multiempresa: busca vínculo pelo slug em `empreendimentos`
  const { data: emp } = await db
    .from("empreendimentos")
    .select("id")
    .eq("slug", clean)
    .maybeSingle();
  if (emp?.id) {
    let linkedQuery = db.from("cms_sites").select("*").eq("empreendimento_id", emp.id);
    if (!preview) linkedQuery = linkedQuery.eq("published", true);
    const { data: linked } = await linkedQuery.maybeSingle();
    if (linked) return linked as Site;
  }

  // Fallback compacto sem hífens (ex.: "praiamar-shopping" -> "praiamarshopping")
  const compact = clean.replace(/[^a-z0-9]/g, "");
  if (compact && compact !== clean) {
    let compactQuery = db.from("cms_sites").select("*").eq("slug", compact);
    if (!preview) compactQuery = compactQuery.eq("published", true);
    const { data: compactHit } = await compactQuery.maybeSingle();
    if (compactHit) return compactHit as Site;
  }

  return null;
}

export interface CmsApiAuth {
  userId: string;
  email: string;
  workspaceId: string;
  role: "owner" | "editor" | "viewer";
  isOwner: boolean;
  canWrite: boolean;
}

export async function requireCmsApiAuth(opts?: {
  write?: boolean;
  owner?: boolean;
}): Promise<{ auth: CmsApiAuth; error: null } | { auth: null; error: NextResponse }> {
  const session = await getSessionContext();
  if (!session) {
    return {
      auth: null,
      error: NextResponse.json({ error: "Não autenticado." }, { status: 401 }),
    };
  }

  const db = admin();
  const email = (session.user.email ?? "").trim().toLowerCase();

  const [memberRes, cmsAdminRes] = await Promise.all([
    db
      .from("workspace_members")
      .select("cms_papel, access_profile, role")
      .eq("workspace_id", session.workspaceId)
      .eq("user_id", session.user.id)
      .maybeSingle(),
    email
      ? db.from("cms_admins").select("role").ilike("email", email).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const rawPapel = memberRes.data?.cms_papel as string | null | undefined;
  const cmsPapelDb: CmsPapel | null =
    rawPapel === "admin_geral" || rawPapel === "gestor_unidade" || rawPapel === "editor_conteudo"
      ? rawPapel
      : null;

  const { cmsPapel, isReadOnly } = resolveCmsEffectiveRole({
    isReadOnlyGroupViewer: session.isReadOnlyGroupViewer,
    isSuperAdmin: session.workspace.isSuperAdmin,
    accessProfile: session.accessProfile,
    role: session.role,
    cmsPapelDb,
  });

  const cmsDbRole = cmsAdminRes.data?.role as "owner" | "editor" | undefined;

  let role: "owner" | "editor" | "viewer" = "viewer";
  if (session.workspace.isSuperAdmin || cmsDbRole === "owner" || (!isReadOnly && cmsPapel === "admin_geral")) {
    role = "owner";
  } else if (cmsDbRole === "editor" || (!isReadOnly && cmsPapel !== "visualizador")) {
    role = "editor";
  }

  const isOwner = role === "owner";
  const canWrite = role === "owner" || role === "editor";

  if (opts?.owner && !isOwner) {
    return {
      auth: null,
      error: NextResponse.json({ error: "Apenas Administradores (owner) podem realizar esta ação." }, { status: 403 }),
    };
  }
  if (opts?.write && !canWrite) {
    return {
      auth: null,
      error: NextResponse.json({ error: "Seu perfil permite apenas visualização no CMS." }, { status: 403 }),
    };
  }

  return {
    auth: {
      userId: session.user.id,
      email,
      workspaceId: session.workspaceId,
      role,
      isOwner,
      canWrite,
    },
    error: null,
  };
}

/** Invalida cache dos empreendimentos vinculados aos slugs alterados (integração com Agentes IA). */
export async function invalidateLinkedEmpreendimentos(slugs: string[]): Promise<void> {
  const unique = [...new Set(slugs.map((s) => s.trim()).filter(Boolean))];
  if (!unique.length) return;
  try {
    const { data } = await admin()
      .from("cms_sites")
      .select("empreendimento_id, workspace_id")
      .in("slug", unique);
    await Promise.all(
      (data ?? [])
        .filter((r) => r.empreendimento_id)
        .map((r) => invalidarCacheEmpreendimento(String(r.empreendimento_id), r.workspace_id ? String(r.workspace_id) : undefined)),
    );
  } catch (err) {
    console.warn("[cms-v2] falha ao invalidar cache de empreendimentos vinculados:", err);
  }
}

export interface PublicCmsBundle {
  site: Site;
  sections: Section[];
  items: Item[];
  nexus: {
    publicKey: string | null;
    webchatEnabled: boolean;
    workspaceId: string | null;
  };
}

export function isItemScheduledActive(item: Pick<Item, "status" | "starts_at" | "ends_at">, nowMs = Date.now()): boolean {
  if (item.status !== "published") return false;
  if (item.starts_at && Date.parse(item.starts_at) > nowMs) return false;
  if (item.ends_at && Date.parse(item.ends_at) < nowMs) return false;
  return true;
}

const ASSET_KEYS = new Set(["imagem", "image", "logo", "foto", "banner", "poster", "img", "video", "arquivo"]);

/** Normaliza caminhos legados (/<prefixo>/<site>/img/...) ou relativos (img/..., assets/...) para /cms-sites/<site>/... */
export function normalizeCmsAssetUrl(raw: unknown, siteSlug: string): unknown {
  if (typeof raw !== "string") return raw;
  const v = raw.trim();
  if (!v) return raw;
  if (v.startsWith("/cms-sites/")) return v;
  const escapedSlug = siteSlug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const legacySitePrefix = new RegExp(`^/[^/]+/(${escapedSlug}/(?:img|assets)/.+)$`, "i");
  const m = v.match(legacySitePrefix);
  if (m) {
    return `/cms-sites/${m[1]}`;
  }
  if (/^(\.\/)?(img|assets)\//i.test(v)) {
    const clean = v.replace(/^\.\//, "");
    return `/cms-sites/${siteSlug}/${clean}`;
  }
  return raw;
}

function normalizeRecordAssets(obj: Record<string, unknown> | null | undefined, siteSlug: string): Record<string, unknown> {
  if (!obj || typeof obj !== "object") return {};
  const out: Record<string, unknown> = { ...obj };
  for (const k of Object.keys(out)) {
    const val = out[k];
    if (ASSET_KEYS.has(k) && typeof val === "string") {
      out[k] = normalizeCmsAssetUrl(val, siteSlug);
    } else if ((k === "images" || k === "videos" || k === "links") && val && typeof val === "object" && !Array.isArray(val)) {
      const mapped: Record<string, unknown> = {};
      for (const [ik, iv] of Object.entries(val as Record<string, unknown>)) {
        if (iv && typeof iv === "object") {
          const rec = { ...(iv as Record<string, unknown>) };
          if ("v" in rec) rec.v = normalizeCmsAssetUrl(rec.v, siteSlug);
          if ("poster" in rec) rec.poster = normalizeCmsAssetUrl(rec.poster, siteSlug);
          mapped[ik] = rec;
        } else {
          mapped[ik] = iv;
        }
      }
      out[k] = mapped;
    } else if (k === "items" && Array.isArray(val)) {
      out[k] = val.map((entry) =>
        entry && typeof entry === "object" ? normalizeRecordAssets(entry as Record<string, unknown>, siteSlug) : entry,
      );
    }
  }
  return out;
}

/** Carrega bundle completo público de um site CMS em 1 operação consolidada. */
export async function loadPublicCmsBundle(
  rawSlug: string,
  opts?: { preview?: boolean },
): Promise<PublicCmsBundle | null> {
  const db = admin();
  const preview = Boolean(opts?.preview);
  const site = await findCmsSiteBySlug(rawSlug, { preview });
  if (!site) return null;

  let sectionsQuery = db
    .from("cms_sections")
    .select("*")
    .eq("site", site.slug)
    .order("sort", { ascending: true });
  if (!preview) {
    sectionsQuery = sectionsQuery.eq("visible", true);
  }

  let itemsQuery = db
    .from("cms_items")
    .select("*")
    .or(`sites.cs.{${site.slug}},collection.eq.categorias`)
    .order("featured", { ascending: false })
    .order("sort", { ascending: true })
    .order("title", { ascending: true })
    .range(0, 4999);
  if (!preview) {
    itemsQuery = itemsQuery.eq("status", "published");
  }

  const wsId = site.workspace_id ? String(site.workspace_id) : null;

  const [sectionsRes, itemsRes, pubKeyRes, webchatRes] = await Promise.all([
    sectionsQuery,
    itemsQuery,
    wsId
      ? db
          .from("workspace_public_keys")
          .select("public_key")
          .eq("workspace_id", wsId)
          .eq("is_active", true)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    wsId
      ? db
          .from("webchat_configs")
          .select("is_enabled, show_on_landing_pages, landing_page_slugs")
          .eq("workspace_id", wsId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const nowMs = Date.now();
  const rawItems = (itemsRes.data ?? []) as Item[];
  const items = (preview ? rawItems : rawItems.filter((it) => isItemScheduledActive(it, nowMs))).map((it) => ({
    ...it,
    data: normalizeRecordAssets(it.data as Record<string, unknown>, site.slug),
  }));
  const sections = ((sectionsRes.data ?? []) as Section[]).map((sec) => ({
    ...sec,
    data: normalizeRecordAssets(sec.data as Record<string, unknown>, site.slug),
  }));

  const webchatEnabled = isWebchatEnabledForLandingPage(
    webchatRes.data as {
      is_enabled?: boolean | null;
      show_on_landing_pages?: boolean | null;
      landing_page_slugs?: string[] | null;
    } | null,
    site.slug,
  );

  return {
    site,
    sections,
    items,
    nexus: {
      publicKey: pubKeyRes.data?.public_key ? String(pubKeyRes.data.public_key) : null,
      webchatEnabled,
      workspaceId: wsId,
    },
  };
}
