import "server-only";
import { admin } from "@/lib/supabase/admin";
import { TtlCache } from "@/lib/cache/server-ttl";
import {
  MAX_COMPANY_SLUG_LENGTH,
  isReservedSlug,
  normalizeCompanySlug,
} from "./slug";

export interface ResolvedTenantBrand {
  slug: string;
  kind: "workspace" | "group";
  companyName: string;
  workspaceId: string | null;
  groupId: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  logoUrl: string | null;
  logoFormat?: "square" | "rect" | null;
  portalTitle: string | null;
  portalGreeting: string | null;
  loginBgUrl?: string | null;
  loginBgOverlay?: number | null;
  loginShowRightLogo?: boolean;
  loginBadgeText?: string | null;
  loginHeadline?: string | null;
  loginDescription?: string | null;
}

const TENANT_CACHE_TTL_MS = 60_000;
const tenantSlugCache = new TtlCache<ResolvedTenantBrand | null>(500);

export function invalidateTenantSlugCache(slug?: string | null) {
  const clean = normalizeCompanySlug(slug);
  if (clean) {
    tenantSlugCache.delete(clean);
  } else {
    tenantSlugCache.clear();
  }
}

type WsBrandRow = {
  id: string;
  name: string;
  trade_name?: string | null;
  slug?: string | null;
  is_active?: boolean | null;
  brand?: {
    primary_color?: string;
    secondary_color?: string;
    logo_url?: string;
    logo_format?: "square" | "rect";
    portal_title?: string;
    portal_greeting?: string;
    login_bg_url?: string;
    login_bg_overlay?: number;
    login_show_right_logo?: boolean;
    login_badge_text?: string;
    login_headline?: string;
    login_description?: string;
  } | null;
};

async function findWorkspaceBySlug(cleanSlug: string): Promise<WsBrandRow | null> {
  const db = admin();
  const res = await db
    .from("workspaces")
    .select("id, name, trade_name, slug, is_active, brand")
    .ilike("slug", cleanSlug)
    .limit(1)
    .maybeSingle();

  if (!res.error && res.data) {
    return res.data as WsBrandRow;
  }

  // Fallback quando a coluna slug ainda não foi criada ou ainda não foi preenchida
  const listRes = await db
    .from("workspaces")
    .select("id, name, trade_name, is_active, brand")
    .limit(200);
  if (!listRes.error && listRes.data) {
    const activeRows = (listRes.data as WsBrandRow[]).filter((r) => r.is_active !== false);
    for (const row of activeRows) {
      if (
        normalizeCompanySlug(row.trade_name) === cleanSlug ||
        normalizeCompanySlug(row.name) === cleanSlug
      ) {
        return row;
      }
    }
    if (cleanSlug.length >= 4) {
      for (const row of activeRows) {
        const label = (row.trade_name || row.name || "").trim();
        const firstWord = normalizeCompanySlug(label.split(/\s+/)[0] ?? "");
        if (firstWord && firstWord === cleanSlug) {
          return row;
        }
      }
    }
  }
  return null;
}

async function findGroupBySlug(cleanSlug: string): Promise<{
  id: string;
  name: string;
  logo_url?: string | null;
  slug?: string | null;
} | null> {
  const db = admin();
  const res = await db
    .from("workspace_groups")
    .select("id, name, logo_url, slug")
    .ilike("slug", cleanSlug)
    .limit(1)
    .maybeSingle();

  if (!res.error && res.data) {
    return res.data as { id: string; name: string; logo_url?: string | null; slug?: string | null };
  }

  const listRes = await db.from("workspace_groups").select("id, name, logo_url").limit(200);
  if (!listRes.error && listRes.data) {
    for (const row of listRes.data as Array<{ id: string; name: string; logo_url?: string | null }>) {
      if (normalizeCompanySlug(row.name) === cleanSlug) {
        return row;
      }
    }
  }
  return null;
}

/**
 * Resolve um slug de URL (`/<empresa>` ou `/<grupo>`) para os dados de marca e
 * empresa/grupo associados, com cache de 60s.
 */
export async function resolveTenantBySlug(rawSlug: string): Promise<ResolvedTenantBrand | null> {
  const cleanSlug = normalizeCompanySlug(rawSlug);
  if (!cleanSlug || cleanSlug.length < 2 || isReservedSlug(cleanSlug)) return null;

  const cached = tenantSlugCache.get(cleanSlug);
  if (cached !== undefined) return cached;

  try {
    // 1. Tenta resolver diretamente como empresa (workspace)
    const ws = await findWorkspaceBySlug(cleanSlug);
    if (ws && ws.is_active !== false) {
      const brand = ws.brand ?? {};
      const resolved: ResolvedTenantBrand = {
        slug: ws.slug || cleanSlug,
        kind: "workspace",
        companyName: ws.trade_name || ws.name,
        workspaceId: ws.id,
        groupId: null,
        primaryColor: brand.primary_color || null,
        secondaryColor: brand.secondary_color || null,
        logoUrl: brand.logo_url || null,
        logoFormat: brand.logo_format ?? null,
        portalTitle: brand.portal_title || ws.trade_name || ws.name,
        portalGreeting: brand.portal_greeting || null,
        loginBgUrl: brand.login_bg_url || null,
        loginBgOverlay: typeof brand.login_bg_overlay === "number" ? brand.login_bg_overlay : null,
        loginShowRightLogo: brand.login_show_right_logo !== false,
        loginBadgeText: brand.login_badge_text ?? null,
        loginHeadline: brand.login_headline ?? null,
        loginDescription: brand.login_description ?? null,
      };
      tenantSlugCache.set(cleanSlug, resolved, TENANT_CACHE_TTL_MS);
      return resolved;
    }

    // 2. Tenta resolver como grupo de empresas (workspace_groups)
    const grp = await findGroupBySlug(cleanSlug);
    if (grp) {
      const db = admin();
      let primaryWs: WsBrandRow | null = null;

      const { data: links } = await db
        .from("workspace_group_companies")
        .select("workspace_id, workspaces(id, name, trade_name, slug, is_active, brand)")
        .eq("group_id", grp.id)
        .eq("status", "accepted")
        .limit(20);

      const candidates = (links ?? [])
        .map((l) => {
          const w = l.workspaces as WsBrandRow | WsBrandRow[] | null;
          return Array.isArray(w) ? w[0] : w;
        })
        .filter((w): w is WsBrandRow => !!w && w.is_active !== false);

      // Prefere a primeira empresa ativa do grupo com identidade visual configurada
      primaryWs =
        candidates.find((w) => !!(w.brand?.primary_color || w.brand?.logo_url)) ??
        candidates[0] ??
        null;

      const brand = primaryWs?.brand ?? {};
      const resolved: ResolvedTenantBrand = {
        slug: grp.slug || cleanSlug,
        kind: "group",
        companyName: primaryWs?.trade_name || primaryWs?.name || grp.name,
        workspaceId: primaryWs?.id ?? null,
        groupId: grp.id,
        primaryColor: brand.primary_color || null,
        secondaryColor: brand.secondary_color || null,
        logoUrl: brand.logo_url || grp.logo_url || null,
        logoFormat: brand.logo_format ?? null,
        portalTitle: brand.portal_title || grp.name,
        portalGreeting: brand.portal_greeting || null,
        loginBgUrl: brand.login_bg_url || null,
        loginBgOverlay: typeof brand.login_bg_overlay === "number" ? brand.login_bg_overlay : null,
        loginShowRightLogo: brand.login_show_right_logo !== false,
        loginBadgeText: brand.login_badge_text ?? null,
        loginHeadline: brand.login_headline ?? null,
        loginDescription: brand.login_description ?? null,
      };
      tenantSlugCache.set(cleanSlug, resolved, TENANT_CACHE_TTL_MS);
      return resolved;
    }

    tenantSlugCache.set(cleanSlug, null, TENANT_CACHE_TTL_MS);
    return null;
  } catch {
    return null;
  }
}

/**
 * Gera um slug único válido (<= 25 chars) verificando colisões em `workspaces` e `workspace_groups`.
 */
export async function generateUniqueCompanySlug(
  rawName: string,
  excludeWorkspaceId?: string,
): Promise<string> {
  const db = admin();
  let base = normalizeCompanySlug(rawName);
  if (!base || base.length < 2 || isReservedSlug(base)) {
    base = "empresa";
  }

  for (let i = 0; i < 100; i++) {
    const suffix = i === 0 ? "" : String(i);
    const candidate = `${base.slice(0, MAX_COMPANY_SLUG_LENGTH - suffix.length)}${suffix}`;
    if (isReservedSlug(candidate)) continue;

    let wsQuery = db.from("workspaces").select("id").ilike("slug", candidate).limit(1);
    if (excludeWorkspaceId) wsQuery = wsQuery.neq("id", excludeWorkspaceId);
    const [wsRes, grpRes] = await Promise.all([
      wsQuery.maybeSingle(),
      db.from("workspace_groups").select("id").ilike("slug", candidate).limit(1).maybeSingle(),
    ]);

    if (!wsRes.error && !wsRes.data && !grpRes.data) {
      return candidate;
    }
    if (wsRes.error) {
      return candidate;
    }
  }
  return `${base.slice(0, 19)}${Date.now().toString().slice(-6)}`;
}
