import "server-only";
import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { rewriteInternalStorageUrl, sanitizeStorageUrlsDeep } from "@/lib/supabase/storage-url";
import { getSessionContext } from "@/lib/supabase/server";
import {
  canAccessEmpreendimento,
  resolveCmsEffectiveRole,
  type CmsEffectiveRole,
} from "@/lib/cms/permissions";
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
 * Gera variações genéricas de slug (original, compacto sem hífens, sem prefixo `shopping-`
 * e sem sufixo `-shopping`) para resolver aliases canônicos sem acoplamento a nomes de tenants.
 */
export function buildCmsSlugCandidates(rawSlug: string): string[] {
  const norm = resolveCmsSiteSlug(rawSlug);
  if (!norm) return [];
  const compact = norm.replace(/[^a-z0-9]/g, "");
  const withoutPrefix = norm.replace(/^shopping-/, "");
  const withoutSuffix = norm.replace(/-shopping$/, "");
  const strippedCompact = withoutPrefix.replace(/-shopping$/, "").replace(/[^a-z0-9]/g, "");
  return Array.from(
    new Set([norm, compact, withoutPrefix, withoutSuffix, strippedCompact].filter(Boolean)),
  );
}

/**
 * Resolve um registro em `cms_sites` aceitando variações canônicas de slug, o slug direto
 * do CMS e o slug legado da tabela `empreendimentos` vinculada via `empreendimento_id`.
 */
export async function findCmsSiteBySlug(
  rawSlug: string,
  opts?: { preview?: boolean },
): Promise<Site | null> {
  const db = admin();
  const candidates = buildCmsSlugCandidates(rawSlug);
  if (!candidates.length) return null;
  const preview = Boolean(opts?.preview);

  let directQuery = db.from("cms_sites").select("*").in("slug", candidates);
  if (!preview) directQuery = directQuery.eq("published", true);
  const { data: directRows } = await directQuery;
  if (Array.isArray(directRows) && directRows.length > 0) {
    for (const candidate of candidates) {
      const hit = directRows.find((r) => String(r.slug).toLowerCase() === candidate);
      if (hit) return hit as Site;
    }
    return directRows[0] as Site;
  }

  // Fallback dinâmico multiempresa: busca vínculo pelo slug em `empreendimentos`
  const { data: emp } = await db
    .from("empreendimentos")
    .select("id")
    .in("slug", candidates)
    .limit(1)
    .maybeSingle();
  if (emp?.id) {
    let linkedQuery = db.from("cms_sites").select("*").eq("empreendimento_id", emp.id);
    if (!preview) linkedQuery = linkedQuery.eq("published", true);
    const { data: linked } = await linkedQuery.maybeSingle();
    if (linked) return linked as Site;
  }

  return null;
}

export interface CmsApiAuth {
  userId: string;
  email: string;
  workspaceId: string;
  role: "owner" | "editor" | "viewer";
  cmsPapel: CmsEffectiveRole;
  empreendimentosPermitidos: string[];
  isUnrestricted: boolean;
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
      .select("cms_papel, empreendimentos_permitidos, access_profile, role")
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

  const empreendimentosPermitidos: string[] = Array.isArray(memberRes.data?.empreendimentos_permitidos)
    ? (memberRes.data.empreendimentos_permitidos as unknown[]).map((id) => String(id).trim()).filter(Boolean)
    : [];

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
  const isUnrestricted =
    isOwner ||
    cmsPapel === "admin_geral" ||
    (cmsPapel === "visualizador" && empreendimentosPermitidos.length === 0);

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
      cmsPapel,
      empreendimentosPermitidos,
      isUnrestricted,
      isOwner,
      canWrite,
    },
    error: null,
  };
}

/**
 * Retorna os slugs de `cms_sites` permitidos ao usuário, ou `null` quando o acesso é irrestrito (`admin_geral`/owner).
 */
export async function getAllowedCmsSiteSlugs(auth: CmsApiAuth): Promise<string[] | null> {
  if (auth.isUnrestricted) return null;
  if (auth.empreendimentosPermitidos.length === 0) return [];

  const { data } = await admin()
    .from("cms_sites")
    .select("slug, empreendimento_id")
    .in("empreendimento_id", auth.empreendimentosPermitidos);

  return (data ?? [])
    .filter((s) => s.empreendimento_id && canAccessEmpreendimento(auth, String(s.empreendimento_id)))
    .map((s) => String(s.slug));
}

/**
 * Garante que o usuário tem permissão para ler/editar um site CMS específico.
 * Retorna `NextResponse(403)` se bloqueado ou `null` se autorizado.
 */
export async function assertCmsSiteAccess(
  auth: CmsApiAuth,
  siteSlug: string,
): Promise<NextResponse | null> {
  if (auth.isUnrestricted) return null;
  const candidates = buildCmsSlugCandidates(siteSlug);
  if (!candidates.length) {
    return NextResponse.json({ error: "Site inválido." }, { status: 400 });
  }

  const { data: siteRow } = await admin()
    .from("cms_sites")
    .select("slug, empreendimento_id")
    .in("slug", candidates)
    .limit(1)
    .maybeSingle();

  const empId = siteRow?.empreendimento_id ? String(siteRow.empreendimento_id) : null;
  if (!empId || !canAccessEmpreendimento(auth, empId)) {
    return NextResponse.json(
      { error: "Você não tem permissão para acessar ou editar este empreendimento." },
      { status: 403 },
    );
  }
  return null;
}

/**
 * Garante que todos os `siteSlugs` informados pertencem aos empreendimentos permitidos do usuário.
 * Retorna `NextResponse(403)` se qualquer site estiver fora do escopo ou `null` se autorizado.
 */
export async function assertCmsSitesAccess(
  auth: CmsApiAuth,
  siteSlugs: string[],
  opts?: { allowEmpty?: boolean },
): Promise<NextResponse | null> {
  if (auth.isUnrestricted) return null;
  const normalized = Array.from(
    new Set(siteSlugs.map((s) => resolveCmsSiteSlug(String(s ?? ""))).filter(Boolean)),
  );
  if (normalized.length === 0) {
    if (opts?.allowEmpty) return null;
    return NextResponse.json(
      { error: "Informe ao menos um site vinculado aos seus empreendimentos permitidos." },
      { status: 403 },
    );
  }

  const allowed = await getAllowedCmsSiteSlugs(auth);
  const allowedSet = new Set((allowed ?? []).map((s) => resolveCmsSiteSlug(s)));
  const forbidden = normalized.some((s) => !allowedSet.has(s));
  if (forbidden) {
    return NextResponse.json(
      { error: "Você não tem permissão para operar em um ou mais empreendimentos informados." },
      { status: 403 },
    );
  }
  return null;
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

const ASSET_KEYS = new Set(["imagem", "image", "logo", "foto", "banner", "poster", "img", "video", "arquivo", "image_url", "src"]);

/** Normaliza caminhos legados (/<prefixo>/<site>/img/...), URLs internas do Docker (nr-supabase-kong) ou relativos (img/..., assets/...) */
export function normalizeCmsAssetUrl(raw: unknown, siteSlug: string): unknown {
  if (typeof raw !== "string") return raw;
  const rewritten = rewriteInternalStorageUrl(raw);
  const v = rewritten.trim();
  if (!v) return rewritten;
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
  return rewritten;
}

function normalizeRecordAssets(obj: Record<string, unknown> | null | undefined, siteSlug: string): Record<string, unknown> {
  if (!obj || typeof obj !== "object") return {};
  const out: Record<string, unknown> = sanitizeStorageUrlsDeep({ ...obj });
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
    } else if (
      (k === "items" ||
        k === "slides" ||
        k === "galeria" ||
        k === "gallery" ||
        k === "ofertas" ||
        k === "promocoes") &&
      Array.isArray(val)
    ) {
      out[k] = val.map((entry) => {
        if (typeof entry === "string") return normalizeCmsAssetUrl(entry, siteSlug);
        if (entry && typeof entry === "object") return normalizeRecordAssets(entry as Record<string, unknown>, siteSlug);
        return entry;
      });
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
