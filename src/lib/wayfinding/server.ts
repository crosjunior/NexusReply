import "server-only";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { canAccessEmpreendimento } from "@/lib/cms/permissions";
import { findCmsSiteBySlug, type CmsApiAuth } from "@/lib/cms-v2/server";
import { sanitizeStorageUrlsDeep } from "@/lib/supabase/storage-url";
import { resolvePublicLpSlugCandidates } from "@/lib/cms/public-lp";
import type { Site } from "@/lib/cms-v2/types";
import type {
  EnterpriseBrandTheme,
  FloorPlan3DData,
  FloorPlan3DStoreGeom,
  PublicWayfindingPayload,
  TotemAdScheduleSlot,
  TotemAdvertiserSlide,
  TotemHighlightItem,
  WayfindingEdge,
  WayfindingFloor,
  WayfindingNode,
  WayfindingStore,
  WayfindingTotem,
} from "./types";
import praiamarPlanRaw from "./praiamar-2p-plan.json";

interface RawPraiamarPlanJson extends FloorPlan3DData {
  others?: FloorPlan3DStoreGeom[];
}

const PRAIAMAR_2P_PLAN = praiamarPlanRaw as unknown as RawPraiamarPlanJson;
const PRAIAMAR_2P_FLOOR_IMG = "/wayfinding-samples/praiamar-2p-floor.jpg";

function isPraiamarSlug(slug: string): boolean {
  const s = slug.toLowerCase();
  return s === "praiamarshopping" || s === "praiamar" || s === "praiamar-shopping";
}

function asRect(v: unknown): [number, number, number, number] | null {
  if (!Array.isArray(v) || v.length !== 4) return null;
  const nums = v.map(Number);
  return nums.every(Number.isFinite) ? [nums[0], nums[1], nums[2], nums[3]] : null;
}

function asDoor(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const nums = v.map(Number);
  return nums.every(Number.isFinite) ? [nums[0], nums[1]] : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

interface EmpRow {
  id: string;
  slug: string;
  nome: string;
  workspace_id?: string;
  identidade_lp?: Record<string, unknown> | null;
  contatos?: Record<string, unknown> | null;
}

export function extractBrandTheme(
  site: Site | null,
  emp: EmpRow | null,
  fallbackSlug: string,
): EnterpriseBrandTheme {
  const settings = (site?.settings ?? {}) as Record<string, unknown>;
  const identidade = (emp?.identidade_lp ?? {}) as Record<string, unknown>;
  const contatos = (emp?.contatos ?? {}) as Record<string, unknown>;

  const resolvedSlug = site?.slug ?? emp?.slug ?? fallbackSlug;
  const safeSlug = resolvedSlug.trim().toLowerCase();
  const dynamicMap3dPath =
    /^[a-z0-9-]+$/.test(safeSlug) &&
    fs.existsSync(path.join(process.cwd(), "public", "cms-sites", safeSlug, "mapa-3d", "index.html"))
      ? `/cms-sites/${safeSlug}/mapa-3d/index.html`
      : null;
  const rawLogo =
    str(settings.logo) ??
    str(settings.logo_url) ??
    str(identidade.logo_url) ??
    null;

  return {
    slug: resolvedSlug,
    enterpriseId: emp?.id ?? site?.empreendimento_id ?? "",
    name: site?.name ?? emp?.nome ?? fallbackSlug,
    primaryColor:
      str(settings.cor_primaria) ??
      str(identidade.cor_primaria) ??
      "#202e65",
    accentColor:
      str(settings.cor_destaque) ??
      str(identidade.cor_secundaria) ??
      "#00aeef",
    logoUrl: rawLogo,
    whatsapp:
      str(settings.whatsapp) ??
      str(contatos.whatsapp) ??
      null,
    openingHours:
      str(settings.horarios) ??
      null,
    address:
      str(settings.endereco) ??
      null,
    map3dUrl:
      str(settings.mapa_3d_url) ??
      str(identidade.mapa_3d_url) ??
      dynamicMap3dPath,
  };
}

export interface ResolvedEnterprise {
  enterpriseId: string;
  site: Site | null;
  brand: EnterpriseBrandTheme;
}

/**
 * Resolve o UUID `enterprise_id` (public.empreendimentos.id) para um site do CMS.
 * Caso o `cms_sites` ainda não possua `empreendimento_id` vinculado, vincula ou cria
 * automaticamente o registro correspondente em `empreendimentos` para garantir isolamento multi-tenant.
 */
export async function resolveEnterpriseForCmsSite(
  siteSlug: string,
  auth: CmsApiAuth,
): Promise<{ data: ResolvedEnterprise; error: null } | { data: null; error: NextResponse }> {
  const db = admin();
  const cleanSlug = siteSlug.trim().toLowerCase();
  if (!cleanSlug) {
    return {
      data: null,
      error: NextResponse.json({ error: "Informe o parâmetro ?site=<slug> do empreendimento." }, { status: 400 }),
    };
  }

  const site = await findCmsSiteBySlug(cleanSlug, { preview: true });
  let empRow: EmpRow | null = null;

  if (site?.empreendimento_id) {
    const { data } = await db
      .from("empreendimentos")
      .select("id, slug, nome, workspace_id, identidade_lp, contatos")
      .eq("id", site.empreendimento_id)
      .maybeSingle();
    if (data) empRow = data as EmpRow;
  }

  if (!empRow) {
    const targetSlug = site?.slug ?? cleanSlug;
    const { data } = await db
      .from("empreendimentos")
      .select("id, slug, nome, workspace_id, identidade_lp, contatos")
      .eq("slug", targetSlug)
      .maybeSingle();
    if (data) {
      empRow = data as EmpRow;
      if (site && !site.empreendimento_id) {
        await db.from("cms_sites").update({ empreendimento_id: empRow.id }).eq("slug", site.slug);
      }
    }
  }

  if (!empRow && site) {
    // Auto-cria empreendimento para o site CMS se ainda não existir
    const workspaceId = site.workspace_id || auth.workspaceId;
    const { data: created, error: createErr } = await db
      .from("empreendimentos")
      .insert({
        workspace_id: workspaceId,
        nome: site.name,
        slug: site.slug,
        tipo_negocio: "shopping",
        dominio_ou_rota_lp: site.url ?? `/lp/${site.slug}`,
        ativo: true,
      })
      .select("id, slug, nome, workspace_id, identidade_lp, contatos")
      .single();

    if (createErr || !created) {
      return {
        data: null,
        error: NextResponse.json(
          { error: createErr?.message || "Não foi possível vincular empreendimento ao site." },
          { status: 500 },
        ),
      };
    }

    empRow = created as EmpRow;
    await db.from("cms_sites").update({ empreendimento_id: empRow.id }).eq("slug", site.slug);
  }

  if (!empRow) {
    return {
      data: null,
      error: NextResponse.json({ error: "Empreendimento não encontrado." }, { status: 404 }),
    };
  }

  if (!auth.isUnrestricted && !canAccessEmpreendimento(auth, empRow.id)) {
    return {
      data: null,
      error: NextResponse.json(
        { error: "Você não tem permissão para acessar este empreendimento." },
        { status: 403 },
      ),
    };
  }

  return {
    data: {
      enterpriseId: empRow.id,
      site,
      brand: extractBrandTheme(site, empRow, cleanSlug),
    },
    error: null,
  };
}

function mapFloor(row: Record<string, unknown>): WayfindingFloor {
  const rawType = str(row.source_file_type);
  const sourceType =
    rawType === "pdf" || rawType === "image" || rawType === "svg"
      ? rawType
      : undefined;
  return {
    id: String(row.id),
    enterprise_id: String(row.enterprise_id),
    name: String(row.name ?? ""),
    level_order: num(row.level_order, 1),
    svg_url: String(row.svg_url ?? ""),
    width_px: num(row.width_px, 1000),
    height_px: num(row.height_px, 650),
    meters_per_px: num(row.meters_per_px, 0.1),
    is_active: row.is_active !== false,
    plan_data:
      row.plan_data && typeof row.plan_data === "object"
        ? (row.plan_data as FloorPlan3DData)
        : null,
    source_file_url: str(row.source_file_url),
    source_file_type: sourceType,
    source_page_number:
      row.source_page_number != null && Number.isFinite(Number(row.source_page_number))
        ? Number(row.source_page_number)
        : null,
    created_at: str(row.created_at) ?? undefined,
  };
}

function mapNode(row: Record<string, unknown>): WayfindingNode {
  return {
    id: String(row.id),
    enterprise_id: String(row.enterprise_id),
    floor_id: String(row.floor_id),
    node_type: String(row.node_type ?? "corridor") as WayfindingNode["node_type"],
    label: String(row.label ?? ""),
    pos_x: num(row.pos_x, 0),
    pos_y: num(row.pos_y, 0),
    qr_slug: str(row.qr_slug),
    created_at: str(row.created_at) ?? undefined,
  };
}

function mapEdge(row: Record<string, unknown>): WayfindingEdge {
  return {
    id: String(row.id),
    enterprise_id: String(row.enterprise_id),
    from_node_id: String(row.from_node_id),
    to_node_id: String(row.to_node_id),
    distance_weight: num(row.distance_weight, 1),
    is_accessible: row.is_accessible !== false,
    is_bidirectional: row.is_bidirectional !== false,
    transition_type: String(row.transition_type ?? "walk") as WayfindingEdge["transition_type"],
    created_at: str(row.created_at) ?? undefined,
  };
}

function mapStore(row: Record<string, unknown>): WayfindingStore {
  const rawKind = str(row.store_kind);
  const storeKind =
    rawKind === "loja" ||
    rawKind === "quiosque" ||
    rawKind === "cinema" ||
    rawKind === "vago" ||
    rawKind === "serv"
      ? rawKind
      : undefined;
  return {
    id: String(row.id),
    enterprise_id: String(row.enterprise_id),
    floor_id: str(row.floor_id),
    node_id: str(row.node_id),
    name: String(row.name ?? ""),
    category: String(row.category ?? "Geral"),
    search_tags: Array.isArray(row.search_tags) ? row.search_tags.map(String).filter(Boolean) : [],
    unit_number: str(row.unit_number),
    logo_url: str(row.logo_url),
    storefront_image_url: str(row.storefront_image_url),
    description: str(row.description),
    opening_hours: str(row.opening_hours),
    whatsapp: str(row.whatsapp),
    phone: str(row.phone),
    website: str(row.website),
    area_sqm:
      row.area_sqm != null && Number.isFinite(Number(row.area_sqm))
        ? Number(row.area_sqm)
        : null,
    map_rect: asRect(row.map_rect),
    map_door: asDoor(row.map_door),
    map_height:
      row.map_height != null && Number.isFinite(Number(row.map_height))
        ? Number(row.map_height)
        : null,
    store_kind: storeKind,
    is_featured: Boolean(row.is_featured),
    is_active: row.is_active !== false,
    created_at: str(row.created_at) ?? undefined,
  };
}

function mapTotem(row: Record<string, unknown>): WayfindingTotem {
  return {
    id: String(row.id),
    enterprise_id: String(row.enterprise_id),
    node_id: str(row.node_id),
    code: String(row.code ?? ""),
    name: String(row.name ?? ""),
    location_description: str(row.location_description),
    description: str(row.description),
    image_url: str(row.image_url),
    active_date: str(row.active_date),
    status: String(row.status ?? "online") as WayfindingTotem["status"],
    orientation: String(row.orientation ?? "vertical") as WayfindingTotem["orientation"],
    idle_timeout_seconds: num(row.idle_timeout_seconds, 60),
    idle_animation: String(row.idle_animation ?? "fade") as WayfindingTotem["idle_animation"],
    idle_headline: str(row.idle_headline),
    idle_media_url: str(row.idle_media_url),
    ads_enabled: Boolean(row.ads_enabled),
    ad_item_ids: Array.isArray(row.ad_item_ids) ? row.ad_item_ids.map(String) : [],
    ad_advertisers: Array.isArray(row.ad_advertisers) ? (row.ad_advertisers as TotemAdvertiserSlide[]) : [],
    ad_schedule: Array.isArray(row.ad_schedule) ? (row.ad_schedule as TotemAdScheduleSlot[]) : [],
    ad_display_format: String(row.ad_display_format ?? "fullscreen_carousel") as WayfindingTotem["ad_display_format"],
    ad_rotation_seconds: num(row.ad_rotation_seconds, 10),
    highlights: Array.isArray(row.highlights) ? (row.highlights as TotemHighlightItem[]) : [],
    last_heartbeat_at: str(row.last_heartbeat_at),
    created_at: str(row.created_at) ?? undefined,
    updated_at: str(row.updated_at) ?? undefined,
  };
}

function mapCmsAdItem(item: Record<string, unknown>): TotemAdvertiserSlide {
  const data = (item.data ?? {}) as Record<string, unknown>;
  return {
    id: String(item.id),
    cms_item_id: String(item.id),
    advertiser_name: str(data.anunciante_nome) ?? str(data.anunciante) ?? "Anunciante",
    title: String(item.title ?? "Destaque"),
    subtitle: str(data.subtitulo) ?? str(data.descricao) ?? undefined,
    media_url: str(data.imagem) ?? str(data.banner) ?? "",
    cta_label: str(data.cta_label) ?? "Ver oferta",
    duration_seconds: 10,
    is_highlight: Boolean(item.featured),
  };
}

export async function loadEnterpriseWayfindingAdminBundle(enterpriseId: string, siteSlug: string) {
  const db = admin();
  const [floorsRes, nodesRes, edgesRes, storesRes, totemsRes, adsRes] = await Promise.all([
    db.from("crmv2_map_floors").select("*").eq("enterprise_id", enterpriseId).order("level_order", { ascending: true }).order("name", { ascending: true }),
    db.from("crmv2_map_nodes").select("*").eq("enterprise_id", enterpriseId).order("created_at", { ascending: true }),
    db.from("crmv2_map_edges").select("*").eq("enterprise_id", enterpriseId).order("created_at", { ascending: true }),
    db.from("crmv2_stores").select("*").eq("enterprise_id", enterpriseId).order("name", { ascending: true }),
    db.from("crmv2_totems").select("*").eq("enterprise_id", enterpriseId).order("created_at", { ascending: true }),
    db.from("cms_items").select("id, title, data, sites, status, featured, starts_at, ends_at").eq("collection", "anuncios").order("sort", { ascending: true }),
  ]);

  const tableMissing = Boolean(
    floorsRes.error?.message?.includes("does not exist") ||
      floorsRes.error?.code === "42P01" ||
      floorsRes.error?.code === "PGRST205",
  );

  if (tableMissing) {
    return {
      migrationReady: false,
      floors: [] as WayfindingFloor[],
      nodes: [] as WayfindingNode[],
      edges: [] as WayfindingEdge[],
      stores: [] as WayfindingStore[],
      totems: [] as WayfindingTotem[],
      cmsAds: [] as TotemAdvertiserSlide[],
    };
  }

  const allAds = (adsRes.data ?? []) as Array<Record<string, unknown>>;
  const siteAds = allAds
    .filter((a) => {
      const sites = Array.isArray(a.sites) ? a.sites.map(String) : [];
      return sites.length === 0 || sites.includes(siteSlug);
    })
    .map(mapCmsAdItem);

  return {
    migrationReady: true,
    floors: ((floorsRes.data ?? []) as Array<Record<string, unknown>>).map(mapFloor),
    nodes: ((nodesRes.data ?? []) as Array<Record<string, unknown>>).map(mapNode),
    edges: ((edgesRes.data ?? []) as Array<Record<string, unknown>>).map(mapEdge),
    stores: ((storesRes.data ?? []) as Array<Record<string, unknown>>).map(mapStore),
    totems: ((totemsRes.data ?? []) as Array<Record<string, unknown>>).map(mapTotem),
    cmsAds: siteAds,
  };
}

/** Carrega o grafo completo público de um empreendimento em uma única requisição JSON. */
export async function loadPublicWayfindingPayload(rawSlug: string): Promise<PublicWayfindingPayload | null> {
  const db = admin();
  const cleanSlug = rawSlug.trim().toLowerCase();
  if (!cleanSlug) return null;

  const candidates = resolvePublicLpSlugCandidates(cleanSlug);

  let site = await findCmsSiteBySlug(cleanSlug, { preview: false });
  if (!site) {
    for (const candidate of candidates) {
      if (candidate === cleanSlug) continue;
      site = await findCmsSiteBySlug(candidate, { preview: false });
      if (site) break;
    }
  }

  let empRow: EmpRow | null = null;

  if (site?.empreendimento_id) {
    const { data } = await db
      .from("empreendimentos")
      .select("id, slug, nome, identidade_lp, contatos")
      .eq("id", site.empreendimento_id)
      .maybeSingle();
    if (data) empRow = data as EmpRow;
  }

  if (!empRow) {
    const empCandidates = Array.from(
      new Set([...(site?.slug ? resolvePublicLpSlugCandidates(site.slug) : []), ...candidates]),
    );
    const { data: empRows } = await db
      .from("empreendimentos")
      .select("id, slug, nome, identidade_lp, contatos")
      .in("slug", empCandidates.length ? empCandidates : [site?.slug ?? cleanSlug]);
    if (empRows && empRows.length > 0) {
      const matched =
        empCandidates
          .map((cand) => empRows.find((r) => String(r.slug).toLowerCase() === cand))
          .find(Boolean) ?? empRows[0];
      empRow = matched as EmpRow;
    }
  }

  if (!empRow) return null;

  const enterpriseId = empRow.id;
  const siteSlug = site?.slug ?? empRow.slug;

  const [floorsRes, nodesRes, edgesRes, storesRes, totemsRes, adsRes, cmsStoresRes] = await Promise.all([
    db.from("crmv2_map_floors").select("*").eq("enterprise_id", enterpriseId).eq("is_active", true).order("level_order", { ascending: true }),
    db.from("crmv2_map_nodes").select("*").eq("enterprise_id", enterpriseId),
    db.from("crmv2_map_edges").select("*").eq("enterprise_id", enterpriseId),
    db.from("crmv2_stores").select("*").eq("enterprise_id", enterpriseId).eq("is_active", true).order("is_featured", { ascending: false }).order("name", { ascending: true }),
    db.from("crmv2_totems").select("*").eq("enterprise_id", enterpriseId),
    db.from("cms_items").select("id, title, data, sites, status, featured, starts_at, ends_at").eq("collection", "anuncios").eq("status", "published"),
    db
      .from("cms_items")
      .select("id, title, data, sites, status, featured")
      .eq("collection", "lojas")
      .eq("status", "published")
      .contains("sites", [siteSlug])
      .order("title", { ascending: true }),
  ]);

  const brand = extractBrandTheme(site, empRow, cleanSlug);
  const floors = floorsRes.error
    ? []
    : ((floorsRes.data ?? []) as Array<Record<string, unknown>>).map(mapFloor);
  const nodes = floorsRes.error
    ? []
    : ((nodesRes.data ?? []) as Array<Record<string, unknown>>).map(mapNode);
  const edges = floorsRes.error
    ? []
    : ((edgesRes.data ?? []) as Array<Record<string, unknown>>).map(mapEdge);
  const rawWayfindingStores = floorsRes.error
    ? []
    : ((storesRes.data ?? []) as Array<Record<string, unknown>>).map(mapStore);
  const totems = floorsRes.error
    ? []
    : ((totemsRes.data ?? []) as Array<Record<string, unknown>>).map(mapTotem);

  // Para Praiamar Shopping: garante o modelo 3D arquitetônico completo do 2º Piso
  // caso o administrador ainda não tenha substituído a planta baixa por SVG/PDF customizado.
  const praiamarMode = isPraiamarSlug(siteSlug) || isPraiamarSlug(cleanSlug);
  if (praiamarMode) {
    const planPayload: FloorPlan3DData = {
      box: PRAIAMAR_2P_PLAN.box,
      scale: 1 / 6.35,
      walls: PRAIAMAR_2P_PLAN.walls,
      cols: PRAIAMAR_2P_PLAN.cols,
      cinema: PRAIAMAR_2P_PLAN.cinema,
      kiosks: PRAIAMAR_2P_PLAN.kiosks,
      graph: PRAIAMAR_2P_PLAN.graph,
      points: PRAIAMAR_2P_PLAN.points,
      stores: PRAIAMAR_2P_PLAN.stores,
    };

    if (floors.length === 0) {
      floors.push(
        {
          id: "praiamar-terreo",
          enterprise_id: enterpriseId,
          name: "Térreo",
          level_order: 1,
          svg_url: "",
          width_px: 2360,
          height_px: 745,
          meters_per_px: 1 / 6.35,
          is_active: true,
          plan_data: null,
        },
        {
          id: "praiamar-piso-1",
          enterprise_id: enterpriseId,
          name: "1º Piso",
          level_order: 2,
          svg_url: "",
          width_px: 2360,
          height_px: 745,
          meters_per_px: 1 / 6.35,
          is_active: true,
          plan_data: null,
        },
        {
          id: "praiamar-piso-2",
          enterprise_id: enterpriseId,
          name: "2º Piso",
          level_order: 3,
          svg_url: PRAIAMAR_2P_FLOOR_IMG,
          width_px: 2190,
          height_px: 660,
          meters_per_px: 1 / 6.35,
          is_active: true,
          plan_data: planPayload,
          source_file_type: "image",
        },
      );
    } else {
      const floor2p = floors.find(
        (f) => /2[º°o]?\s*piso/i.test(f.name) || f.level_order === 3,
      );
      if (floor2p && !floor2p.plan_data && !floor2p.source_file_url) {
        floor2p.plan_data = planPayload;
        if (!floor2p.svg_url || floor2p.svg_url.includes("wayfinding-samples/piso-")) {
          floor2p.svg_url = PRAIAMAR_2P_FLOOR_IMG;
        }
      }
    }
  }

  // Motor unificado: mescla crmv2_stores + coleção CMS "lojas" do empreendimento
  const normKey = (v: string) =>
    v
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .trim();

  const resolveFloorId = (rawPiso: string | null): string | null => {
    if (!floors.length) return null;
    if (!rawPiso) return floors[0].id;
    const pNorm = rawPiso.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const direct = floors.find((f) => {
      const fn = f.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      return fn === pNorm || fn.includes(pNorm) || pNorm.includes(fn);
    });
    if (direct) return direct.id;
    if (/terreo|piso\s*0\b/.test(pNorm)) {
      return floors.find((f) => /terreo/i.test(f.name) || f.level_order === 0)?.id ?? floors[0].id;
    }
    const numM = pNorm.match(/(\d+)/);
    if (numM) {
      const n = Number(numM[1]);
      return floors.find((f) => f.level_order === n || f.name.includes(String(n)))?.id ?? floors[0].id;
    }
    return floors[0].id;
  };

  const resolveFallbackNodeId = (storeName: string, floorId: string | null): string | null => {
    if (!nodes.length) return null;
    const targetKey = normKey(storeName);
    const exactStoreNode = nodes.find(
      (n) => n.node_type === "store" && normKey(n.label) === targetKey,
    );
    if (exactStoreNode) return exactStoreNode.id;
    const floorNodes = floorId ? nodes.filter((n) => n.floor_id === floorId) : nodes;
    const pool = floorNodes.length ? floorNodes : nodes;
    const storeNodes = pool.filter((n) => n.node_type === "store");
    if (storeNodes.length) {
      let hash = 0;
      for (let i = 0; i < targetKey.length; i++) hash = (hash * 31 + targetKey.charCodeAt(i)) >>> 0;
      return storeNodes[hash % storeNodes.length].id;
    }
    const corridor = pool.find((n) => n.node_type === "corridor" || n.node_type === "qr_point");
    return corridor?.id ?? pool[0]?.id ?? null;
  };

  const mergedByKey = new Map<string, WayfindingStore>();
  for (const st of rawWayfindingStores) {
    mergedByKey.set(normKey(st.name), st);
  }

  for (const item of (cmsStoresRes.data ?? []) as Array<Record<string, unknown>>) {
    const title = str(item.title);
    if (!title) continue;
    const d = (item.data ?? {}) as Record<string, unknown>;
    const key = normKey(title);
    const cmsLogo = str(d.logo) ?? str(d.imagem);
    const cmsStorefront = str(d.imagem) ?? str(d.fachada);
    const cmsCategory = str(d.segmento) ?? str(d.categoria) ?? str(d.tipo) ?? "Geral";
    const cmsUnit = str(d.numero) ?? str(d.luc);
    const cmsPiso = str(d.piso);
    const cmsHours = str(d.horario) ?? brand.openingHours;
    const cmsWa = str(d.whatsapp);
    const cmsPhone = str(d.telefone);
    const cmsWebsite = str(d.site) ?? str(d.website) ?? str(d.url);
    const cmsArea = d.area != null && Number.isFinite(Number(d.area)) ? Number(d.area) : null;
    const cmsDesc = str(d.descricao);
    const cmsTags = [
      str(d.segmento),
      str(d.tipo),
      cmsPiso,
      cmsUnit ? `Loja ${cmsUnit}` : null,
      ...(Array.isArray(d.tags) ? d.tags.map(String) : []),
    ].filter((v): v is string => Boolean(v));

    const existing = mergedByKey.get(key);
    if (existing) {
      mergedByKey.set(key, {
        ...existing,
        category: existing.category && existing.category !== "Geral" ? existing.category : cmsCategory,
        unit_number: existing.unit_number ?? cmsUnit,
        logo_url: existing.logo_url ?? cmsLogo,
        storefront_image_url: existing.storefront_image_url ?? cmsStorefront,
        opening_hours: existing.opening_hours ?? cmsHours,
        whatsapp: existing.whatsapp ?? cmsWa ?? cmsPhone,
        phone: existing.phone ?? cmsPhone,
        website: existing.website ?? cmsWebsite,
        area_sqm: existing.area_sqm ?? cmsArea,
        description: existing.description ?? cmsDesc,
        search_tags: existing.search_tags.length ? existing.search_tags : cmsTags,
        floor_id: existing.floor_id ?? resolveFloorId(cmsPiso),
        node_id: existing.node_id ?? resolveFallbackNodeId(title, existing.floor_id ?? resolveFloorId(cmsPiso)),
      });
    } else {
      const flId = resolveFloorId(cmsPiso);
      mergedByKey.set(key, {
        id: String(item.id),
        enterprise_id: enterpriseId,
        floor_id: flId,
        node_id: resolveFallbackNodeId(title, flId),
        name: title,
        category: cmsCategory,
        search_tags: cmsTags,
        unit_number: cmsUnit,
        logo_url: cmsLogo,
        storefront_image_url: cmsStorefront,
        description: cmsDesc,
        opening_hours: cmsHours,
        whatsapp: cmsWa ?? cmsPhone,
        phone: cmsPhone,
        website: cmsWebsite,
        area_sqm: cmsArea,
        is_featured: Boolean(item.featured),
        is_active: true,
      });
    }
  }

  // Vincula geometria 3D (rect, door, h) de qualquer piso que possua `plan_data.stores`
  // às lojas vindas da base de dados, e inclui lojas do plano arquitetônico ainda não cadastradas.
  for (const fl of floors) {
    if (!fl.plan_data?.stores?.length) continue;
    for (const ps of fl.plan_data.stores) {
      const pKey = normKey(ps.name);
      const existing = mergedByKey.get(pKey);
      if (existing) {
        mergedByKey.set(pKey, {
          ...existing,
          floor_id: existing.floor_id ?? fl.id,
          unit_number: existing.unit_number ?? (ps.code && ps.code !== "—" ? ps.code : null),
          category:
            existing.category && existing.category !== "Geral"
              ? existing.category
              : ps.cat || "Geral",
          storefront_image_url: existing.storefront_image_url ?? ps.banner ?? null,
          phone: existing.phone ?? ps.tel ?? null,
          whatsapp: existing.whatsapp ?? (ps.wa || null),
          website: existing.website ?? (ps.dom || ps.page || null),
          area_sqm: existing.area_sqm ?? (ps.area || null),
          map_rect: existing.map_rect ?? ps.rect ?? null,
          map_door: existing.map_door ?? ps.door ?? null,
          map_height: existing.map_height ?? ps.h ?? (ps.kind === "quiosque" ? 2.4 : 3.4),
          store_kind: existing.store_kind ?? ps.kind ?? "loja",
          search_tags: Array.from(new Set([...(existing.search_tags ?? []), ...(ps.kws ?? [])])),
        });
      } else {
        mergedByKey.set(pKey, {
          id: `plan-${fl.id}-${ps.slug || pKey}`,
          enterprise_id: enterpriseId,
          floor_id: fl.id,
          node_id: resolveFallbackNodeId(ps.name, fl.id),
          name: ps.name,
          category: ps.cat || "Geral",
          search_tags: ps.kws ?? [],
          unit_number: ps.code && ps.code !== "—" ? ps.code : null,
          logo_url: null,
          storefront_image_url: ps.banner ?? null,
          description: null,
          opening_hours: brand.openingHours,
          whatsapp: ps.wa || null,
          phone: ps.tel || null,
          website: ps.dom || ps.page || null,
          area_sqm: ps.area || null,
          map_rect: ps.rect ?? null,
          map_door: ps.door ?? null,
          map_height: ps.h ?? (ps.kind === "quiosque" ? 2.4 : 3.4),
          store_kind: ps.kind ?? "loja",
          is_featured: false,
          is_active: true,
        });
      }
    }
  }

  // Se for Praiamar sem lojas cadastradas nos outros pisos (Térreo / 1º Piso), mescla catálogo de referência
  if (praiamarMode && Array.isArray(PRAIAMAR_2P_PLAN.others)) {
    const floorByLevel = new Map<number, string>();
    for (const fl of floors) floorByLevel.set(fl.level_order, fl.id);
    for (const other of PRAIAMAR_2P_PLAN.others) {
      const oKey = normKey(other.name);
      if (mergedByKey.has(oKey)) continue;
      const flId = floorByLevel.get(other.f ?? 1) ?? floors[0]?.id ?? null;
      mergedByKey.set(oKey, {
        id: `plan-other-${other.slug || oKey}`,
        enterprise_id: enterpriseId,
        floor_id: flId,
        node_id: null,
        name: other.name,
        category: other.cat || "Geral",
        search_tags: other.kws ?? [],
        unit_number: other.code && other.code !== "—" ? other.code : null,
        logo_url: null,
        storefront_image_url: other.banner ?? null,
        description: null,
        opening_hours: brand.openingHours,
        whatsapp: other.wa || null,
        phone: other.tel || null,
        website: other.dom || other.page || null,
        area_sqm: other.area || null,
        map_rect: null,
        map_door: null,
        map_height: null,
        store_kind: "loja",
        is_featured: false,
        is_active: true,
      });
    }
  }

  const stores = Array.from(mergedByKey.values()).sort((a, b) => {
    if (a.is_featured !== b.is_featured) return a.is_featured ? -1 : 1;
    return a.name.localeCompare(b.name, "pt-BR");
  });

  const now = Date.now();
  const resolvedAds = ((adsRes.data ?? []) as Array<Record<string, unknown>>)
    .filter((a) => {
      const sites = Array.isArray(a.sites) ? a.sites.map(String) : [];
      if (sites.length > 0 && !sites.includes(siteSlug)) return false;
      if (a.starts_at && Date.parse(String(a.starts_at)) > now) return false;
      if (a.ends_at && Date.parse(String(a.ends_at)) < now) return false;
      return true;
    })
    .map(mapCmsAdItem);

  return sanitizeStorageUrlsDeep({
    brand,
    floors,
    nodes,
    edges,
    stores,
    totems,
    resolvedAds,
  });
}

/** Popula um mapa demonstrativo realista de 2 pisos para testes imediatos no editor e no visitante. */
export async function seedDemoWayfindingGraph(enterpriseId: string, siteSlug: string) {
  const db = admin();
  const slugPrefix = siteSlug.replace(/[^a-z0-9]/g, "").slice(0, 12) || "mall";
  const uniq = Date.now().toString(36).slice(-4);

  const { data: floors, error: fErr } = await db
    .from("crmv2_map_floors")
    .insert([
      {
        enterprise_id: enterpriseId,
        name: "Piso 1 (Térreo)",
        level_order: 1,
        svg_url: "/wayfinding-samples/piso-1-terreo.svg",
        width_px: 1000,
        height_px: 650,
        meters_per_px: 0.08,
        is_active: true,
      },
      {
        enterprise_id: enterpriseId,
        name: "Piso 2 (Alimentação & Lazer)",
        level_order: 2,
        svg_url: "/wayfinding-samples/piso-2-alimentacao.svg",
        width_px: 1000,
        height_px: 650,
        meters_per_px: 0.08,
        is_active: true,
      },
    ])
    .select("*");

  if (fErr || !floors || floors.length < 2) {
    throw new Error(fErr?.message || "Erro ao criar pisos demonstrativos.");
  }

  const f1 = floors.find((f) => Number(f.level_order) === 1)!;
  const f2 = floors.find((f) => Number(f.level_order) === 2)!;

  const nodeDefs: Array<{
    key: string;
    floor_id: string;
    node_type: WayfindingNode["node_type"];
    label: string;
    pos_x: number;
    pos_y: number;
    qr_slug?: string | null;
  }> = [
    // Piso 1
    { key: "T1", floor_id: f1.id, node_type: "totem", label: "Totem Entrada Principal", pos_x: 95, pos_y: 330, qr_slug: `${slugPrefix}-totem-entrada-${uniq}` },
    { key: "C1", floor_id: f1.id, node_type: "corridor", label: "Corredor Oeste", pos_x: 205, pos_y: 330 },
    { key: "C2", floor_id: f1.id, node_type: "corridor", label: "Corredor Central Oeste", pos_x: 375, pos_y: 330 },
    { key: "QR1", floor_id: f1.id, node_type: "qr_point", label: "Praça Central (Piso 1)", pos_x: 500, pos_y: 330, qr_slug: `${slugPrefix}-praca-central-${uniq}` },
    { key: "C3", floor_id: f1.id, node_type: "corridor", label: "Corredor Leste", pos_x: 640, pos_y: 330 },
    { key: "ESC1", floor_id: f1.id, node_type: "escalator", label: "Escada Rolante Leste (P1)", pos_x: 843, pos_y: 330 },
    { key: "ELV1", floor_id: f1.id, node_type: "elevator", label: "Elevador Panorâmico (P1)", pos_x: 500, pos_y: 495 },
    { key: "ENT_SUL", floor_id: f1.id, node_type: "entrance", label: "Entrada Sul", pos_x: 500, pos_y: 595, qr_slug: `${slugPrefix}-entrada-sul-${uniq}` },
    { key: "S101", floor_id: f1.id, node_type: "store", label: "Renner", pos_x: 205, pos_y: 190 },
    { key: "S102", floor_id: f1.id, node_type: "store", label: "Adcos Dermocosméticos", pos_x: 375, pos_y: 190 },
    { key: "S103", floor_id: f1.id, node_type: "store", label: "Café do Ponto", pos_x: 625, pos_y: 190 },
    { key: "S104", floor_id: f1.id, node_type: "store", label: "Adidas Originals", pos_x: 800, pos_y: 190 },
    { key: "S105", floor_id: f1.id, node_type: "store", label: "Drogaria São Paulo", pos_x: 195, pos_y: 460 },
    { key: "S107", floor_id: f1.id, node_type: "store", label: "Óticas Carol", pos_x: 645, pos_y: 460 },
    // Piso 2
    { key: "T2", floor_id: f2.id, node_type: "totem", label: "Totem Praça de Alimentação", pos_x: 230, pos_y: 330, qr_slug: `${slugPrefix}-totem-p2-${uniq}` },
    { key: "C2_1", floor_id: f2.id, node_type: "corridor", label: "Corredor Alimentação", pos_x: 370, pos_y: 330 },
    { key: "C2_2", floor_id: f2.id, node_type: "corridor", label: "Passarela Central (P2)", pos_x: 500, pos_y: 410 },
    { key: "C2_3", floor_id: f2.id, node_type: "corridor", label: "Corredor Lazer (P2)", pos_x: 640, pos_y: 330 },
    { key: "ESC2", floor_id: f2.id, node_type: "escalator", label: "Escada Rolante Leste (P2)", pos_x: 843, pos_y: 330 },
    { key: "ELV2", floor_id: f2.id, node_type: "elevator", label: "Elevador Panorâmico (P2)", pos_x: 500, pos_y: 495 },
    { key: "S201", floor_id: f2.id, node_type: "store", label: "Outback Steakhouse", pos_x: 490, pos_y: 205 },
    { key: "S202", floor_id: f2.id, node_type: "store", label: "Cineflix Stadium", pos_x: 765, pos_y: 205 },
    { key: "S206", floor_id: f2.id, node_type: "store", label: "Smart Fit", pos_x: 810, pos_y: 460 },
  ];

  const { data: insertedNodes, error: nErr } = await db
    .from("crmv2_map_nodes")
    .insert(
      nodeDefs.map((n) => ({
        enterprise_id: enterpriseId,
        floor_id: n.floor_id,
        node_type: n.node_type,
        label: n.label,
        pos_x: n.pos_x,
        pos_y: n.pos_y,
        qr_slug: n.qr_slug ?? null,
      })),
    )
    .select("*");

  if (nErr || !insertedNodes) {
    throw new Error(nErr?.message || "Erro ao criar nós demonstrativos.");
  }

  const keyToNode = new Map<string, WayfindingNode>();
  nodeDefs.forEach((def, idx) => {
    const row = insertedNodes[idx];
    if (row) keyToNode.set(def.key, mapNode(row as Record<string, unknown>));
  });

  const edgePairs: Array<[string, string, number, boolean, WayfindingEdge["transition_type"]]> = [
    // Piso 1
    ["T1", "C1", 9, true, "walk"],
    ["C1", "C2", 14, true, "walk"],
    ["C2", "QR1", 10, true, "walk"],
    ["QR1", "C3", 11, true, "walk"],
    ["C3", "ESC1", 16, true, "walk"],
    ["QR1", "ELV1", 13, true, "walk"],
    ["ELV1", "ENT_SUL", 8, true, "walk"],
    ["C1", "S101", 11, true, "walk"],
    ["C1", "S105", 10, true, "walk"],
    ["C2", "S102", 11, true, "walk"],
    ["C3", "S103", 11, true, "walk"],
    ["C3", "S107", 10, true, "walk"],
    ["ESC1", "S104", 12, true, "walk"],
    // Transições verticais
    ["ESC1", "ESC2", 6, false, "escalator"],
    ["ELV1", "ELV2", 12, true, "elevator"],
    // Piso 2
    ["T2", "C2_1", 11, true, "walk"],
    ["C2_1", "C2_2", 12, true, "walk"],
    ["C2_2", "ELV2", 7, true, "walk"],
    ["C2_2", "C2_3", 12, true, "walk"],
    ["C2_3", "ESC2", 16, true, "walk"],
    ["C2_1", "S201", 14, true, "walk"],
    ["C2_3", "S202", 14, true, "walk"],
    ["ESC2", "S206", 11, true, "walk"],
  ];

  const edgeRows = edgePairs
    .map(([a, b, w, acc, trans]) => {
      const na = keyToNode.get(a);
      const nb = keyToNode.get(b);
      if (!na || !nb) return null;
      return {
        enterprise_id: enterpriseId,
        from_node_id: na.id,
        to_node_id: nb.id,
        distance_weight: w,
        is_accessible: acc,
        is_bidirectional: true,
        transition_type: trans,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  if (edgeRows.length > 0) {
    await db.from("crmv2_map_edges").insert(edgeRows);
  }

  const storeDefs = [
    { key: "S101", floor_id: f1.id, name: "Renner", category: "Moda & Vestuário", unit: "101", tags: ["roupas", "moda", "calçados", "jaqueta", "presente"], hours: "Seg a Sáb 10h–22h · Dom 13h–20h", featured: true },
    { key: "S102", floor_id: f1.id, name: "Adcos", category: "Perfumaria & Cosméticos", unit: "102", tags: ["protetor solar", "skincare", "beleza", "dermocosméticos"], hours: "Seg a Sáb 10h–22h", featured: false },
    { key: "S103", floor_id: f1.id, name: "Café do Ponto", category: "Cafeteria & Doceria", unit: "103", tags: ["café", "espresso", "pão de queijo", "lanche", "bolo"], hours: "Todos os dias 09h–22h", featured: false },
    { key: "S104", floor_id: f1.id, name: "Adidas", category: "Moda Jovem & Esporte", unit: "104", tags: ["tênis", "esporte", "corrida", "camisa", "academia"], hours: "Seg a Sáb 10h–22h · Dom 14h–20h", featured: true },
    { key: "S105", floor_id: f1.id, name: "Drogaria São Paulo", category: "Farmácia & Saúde", unit: "105", tags: ["remédio", "farmácia", "medicamento", "higiene", "vitamina"], hours: "Todos os dias 08h–22h", featured: false },
    { key: "S107", floor_id: f1.id, name: "Óticas Carol", category: "Ótica & Acessórios", unit: "107", tags: ["óculos", "óculos de sol", "lente", "armação"], hours: "Seg a Sáb 10h–22h", featured: false },
    { key: "S201", floor_id: f2.id, name: "Outback Steakhouse", category: "Gastronomia", unit: "201", tags: ["almoço", "jantar", "carne", "costela", "chopp", "restaurante"], hours: "Todos os dias 11h30–23h", featured: true },
    { key: "S202", floor_id: f2.id, name: "Cineflix", category: "Cinema & Lazer", unit: "202", tags: ["cinema", "filme", "pipoca", "ingresso", "lazer"], hours: "Todos os dias 13h–23h30", featured: true },
    { key: "S206", floor_id: f2.id, name: "Smart Fit", category: "Academia & Bem-estar", unit: "206", tags: ["academia", "treino", "musculação", "fitness"], hours: "Seg a Sex 06h–23h · Sáb/Dom 08h–18h", featured: false },
  ];

  await db.from("crmv2_stores").insert(
    storeDefs.map((s) => ({
      enterprise_id: enterpriseId,
      floor_id: s.floor_id,
      node_id: keyToNode.get(s.key)?.id ?? null,
      name: s.name,
      category: s.category,
      search_tags: s.tags,
      unit_number: s.unit,
      opening_hours: s.hours,
      is_featured: s.featured,
      is_active: true,
    })),
  );

  // Cria 2 totens gerenciados no módulo de Totens do CMS
  const t1Node = keyToNode.get("T1");
  const t2Node = keyToNode.get("T2");
  await db.from("crmv2_totems").insert([
    {
      enterprise_id: enterpriseId,
      node_id: t1Node?.id ?? null,
      code: `TOTEM-P1-${uniq.toUpperCase()}`,
      name: "Totem Entrada Principal (Piso 1)",
      location_description: "Hall da Entrada A — próximo à Renner",
      description: "Totem interativo vertical 55\" de recepção de visitantes.",
      status: "online",
      orientation: "vertical",
      idle_timeout_seconds: 45,
      idle_animation: "ken_burns",
      idle_headline: "Toque na tela para encontrar sua loja",
      ads_enabled: true,
      ad_display_format: "fullscreen_carousel",
      ad_rotation_seconds: 8,
      highlights: [
        { title: "Novas coleções no Piso 1", subtitle: "Moda, esportes e acessórios", badge: "Destaque" },
        { title: "Estreias no Cinema", subtitle: "Confira a programação no Piso 2", badge: "Lazer" },
      ],
    },
    {
      enterprise_id: enterpriseId,
      node_id: t2Node?.id ?? null,
      code: `TOTEM-P2-${uniq.toUpperCase()}`,
      name: "Totem Praça de Alimentação (Piso 2)",
      location_description: "Corredor central da Praça de Alimentação",
      description: "Totem horizontal de consulta de restaurantes, lazer e serviços.",
      status: "online",
      orientation: "horizontal",
      idle_timeout_seconds: 60,
      idle_animation: "fade",
      idle_headline: "Encontre restaurantes, cinema e lojas",
      ads_enabled: true,
      ad_display_format: "split_banner",
      ad_rotation_seconds: 10,
      highlights: [
        { title: "Happy Hour & Gastronomia", subtitle: "Outback e Praça de Alimentação", badge: "Sabores" },
      ],
    },
  ]);
}

/**
 * Semeia a planta arquitetônica 3D completa (modelo Praiamar 2º Piso) na base do empreendimento,
 * incluindo plan_data (paredes, pilares, cinema, quiosques, grafo), pontos de origem, lojas e totens.
 */
export async function seedPraiamar3DFloor(enterpriseId: string, siteSlug: string) {
  const db = admin();
  const slugPrefix = siteSlug.replace(/[^a-z0-9]/g, "").slice(0, 12) || "praiamar";
  const uniq = Date.now().toString(36).slice(-4);

  const planPayload: FloorPlan3DData = {
    box: PRAIAMAR_2P_PLAN.box,
    scale: 1 / 6.35,
    walls: PRAIAMAR_2P_PLAN.walls,
    cols: PRAIAMAR_2P_PLAN.cols,
    cinema: PRAIAMAR_2P_PLAN.cinema,
    kiosks: PRAIAMAR_2P_PLAN.kiosks,
    graph: PRAIAMAR_2P_PLAN.graph,
    points: PRAIAMAR_2P_PLAN.points,
    stores: PRAIAMAR_2P_PLAN.stores,
  };

  const fullInsert = await db
    .from("crmv2_map_floors")
    .insert([
      {
        enterprise_id: enterpriseId,
        name: "Térreo",
        level_order: 1,
        svg_url: "/wayfinding-samples/piso-1-terreo.svg",
        width_px: 2190,
        height_px: 660,
        meters_per_px: 1 / 6.35,
        is_active: true,
        source_file_type: "svg",
      },
      {
        enterprise_id: enterpriseId,
        name: "1º Piso",
        level_order: 2,
        svg_url: "/wayfinding-samples/piso-2-alimentacao.svg",
        width_px: 2190,
        height_px: 660,
        meters_per_px: 1 / 6.35,
        is_active: true,
        source_file_type: "svg",
      },
      {
        enterprise_id: enterpriseId,
        name: "2º Piso",
        level_order: 3,
        svg_url: PRAIAMAR_2P_FLOOR_IMG,
        width_px: 2190,
        height_px: 660,
        meters_per_px: 1 / 6.35,
        is_active: true,
        plan_data: planPayload,
        source_file_type: "image",
      },
    ])
    .select("*");

  let floors = fullInsert.data;
  if (fullInsert.error) {
    // Fallback caso a migration 0062 ainda não tenha sido aplicada
    const fallback = await db
      .from("crmv2_map_floors")
      .insert([
        {
          enterprise_id: enterpriseId,
          name: "2º Piso",
          level_order: 3,
          svg_url: PRAIAMAR_2P_FLOOR_IMG,
          width_px: 2190,
          height_px: 660,
          meters_per_px: 1 / 6.35,
          is_active: true,
        },
      ])
      .select("*");
    if (fallback.error || !fallback.data?.length) {
      throw new Error(fallback.error?.message || fullInsert.error.message);
    }
    floors = fallback.data;
  }

  const floor2p =
    (floors ?? []).find((f) => Number(f.level_order) === 3) ?? (floors ?? [])[0];
  if (!floor2p) return;

  const originPoints = PRAIAMAR_2P_PLAN.points ?? [];
  const { data: insertedNodes } = await db
    .from("crmv2_map_nodes")
    .insert(
      originPoints.map((pt) => ({
        enterprise_id: enterpriseId,
        floor_id: floor2p.id,
        node_type: pt.id.startsWith("totem") ? "totem" : "escalator",
        label: pt.name,
        pos_x: pt.pt[0],
        pos_y: pt.pt[1],
        qr_slug: `${slugPrefix}-${pt.id}-${uniq}`,
      })),
    )
    .select("*");

  const totemNodes = (insertedNodes ?? []).filter((n) => n.node_type === "totem");
  if (totemNodes.length > 0) {
    await db.from("crmv2_totems").insert(
      totemNodes.map((n, idx) => ({
        enterprise_id: enterpriseId,
        node_id: n.id,
        code: `TOTEM-2P-0${idx + 1}-${uniq.toUpperCase()}`,
        name: String(n.label),
        location_description: `2º Piso · ${String(n.label)}`,
        description: "Totem interativo 3D de localização e rotas.",
        status: "online",
        orientation: "vertical",
        idle_timeout_seconds: 90,
        idle_animation: "fade",
        idle_headline: "Toque para localizar lojas e traçar sua rota 3D",
        ads_enabled: true,
        ad_display_format: "fullscreen_carousel",
        ad_rotation_seconds: 10,
      })),
    );
  }
}
