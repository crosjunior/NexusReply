import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { requireCmsApiAuth } from "@/lib/cms-v2/server";
import { loadEnterpriseWayfindingAdminBundle, resolveEnterpriseForCmsSite } from "@/lib/wayfinding/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_STATUS = new Set(["online", "offline", "maintenance"]);
const VALID_ORIENTATION = new Set(["vertical", "horizontal"]);
const VALID_ANIMATION = new Set(["fade", "slide", "ken_burns", "pulse", "none"]);
const VALID_FORMAT = new Set(["fullscreen_carousel", "split_banner", "sidebar_ticker", "corner_card"]);

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42703" ||
    err.code === "PGRST204" ||
    /column .* does not exist|could not find the .* column/i.test(err.message ?? "")
  );
}

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const siteSlug = req.nextUrl.searchParams.get("site") ?? "";
  const resolved = await resolveEnterpriseForCmsSite(siteSlug, auth);
  if (resolved.error) return resolved.error;

  const bundle = await loadEnterpriseWayfindingAdminBundle(
    resolved.data.enterpriseId,
    resolved.data.brand.slug,
  );

  return NextResponse.json({
    enterpriseId: resolved.data.enterpriseId,
    brand: resolved.data.brand,
    canWrite: auth.canWrite,
    migrationReady: bundle.migrationReady,
    totems: bundle.totems,
    nodes: bundle.nodes.filter((n) => n.node_type === "totem" || n.node_type === "qr_point" || n.node_type === "entrance"),
    floors: bundle.floors,
    stores: bundle.stores,
    cmsAds: bundle.cmsAds,
  });
}

export async function POST(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const resolved = await resolveEnterpriseForCmsSite(String(body.site ?? ""), auth);
  if (resolved.error) return resolved.error;

  const name = String(body.name ?? "").trim();
  const code = String(body.code ?? "").trim().toUpperCase();
  if (!name || !code) {
    return NextResponse.json({ error: "Nome e código do totem são obrigatórios." }, { status: 400 });
  }

  const basePayload: Record<string, unknown> = {
    enterprise_id: resolved.data.enterpriseId,
    node_id: body.node_id ? String(body.node_id) : null,
    code,
    name,
    location_description: body.location_description ? String(body.location_description).trim() : null,
    description: body.description ? String(body.description).trim() : null,
    status: VALID_STATUS.has(String(body.status)) ? String(body.status) : "online",
    orientation: VALID_ORIENTATION.has(String(body.orientation)) ? String(body.orientation) : "vertical",
    idle_timeout_seconds: Math.max(10, Number(body.idle_timeout_seconds ?? 60) || 60),
    idle_animation: VALID_ANIMATION.has(String(body.idle_animation)) ? String(body.idle_animation) : "fade",
    idle_headline: body.idle_headline ? String(body.idle_headline).trim() : null,
    idle_media_url: body.idle_media_url ? String(body.idle_media_url).trim() : null,
    ads_enabled: Boolean(body.ads_enabled),
    ad_item_ids: Array.isArray(body.ad_item_ids) ? body.ad_item_ids.map(String) : [],
    ad_advertisers: Array.isArray(body.ad_advertisers) ? body.ad_advertisers : [],
    ad_display_format: VALID_FORMAT.has(String(body.ad_display_format))
      ? String(body.ad_display_format)
      : "fullscreen_carousel",
    ad_rotation_seconds: Math.max(3, Number(body.ad_rotation_seconds ?? 10) || 10),
    highlights: Array.isArray(body.highlights) ? body.highlights : [],
  };

  const extendedPayload: Record<string, unknown> = {
    ...basePayload,
    image_url: body.image_url ? String(body.image_url).trim() : null,
    active_date: body.active_date ? String(body.active_date).trim() : null,
    ad_schedule: Array.isArray(body.ad_schedule) ? body.ad_schedule : [],
  };

  let { data, error: dbErr } = await admin()
    .from("crmv2_totems")
    .insert(extendedPayload)
    .select("*")
    .single();

  if (dbErr && isMissingColumnError(dbErr)) {
    ({ data, error: dbErr } = await admin()
      .from("crmv2_totems")
      .insert(basePayload)
      .select("*")
      .single());
  }

  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const resolved = await resolveEnterpriseForCmsSite(String(body.site ?? ""), auth);
  if (resolved.error) return resolved.error;

  const id = String(body.id ?? "").trim();
  if (!id) return NextResponse.json({ error: "ID do totem obrigatório." }, { status: 400 });

  const basePatch: Record<string, unknown> = {};
  if (body.name !== undefined) basePatch.name = String(body.name).trim();
  if (body.code !== undefined) basePatch.code = String(body.code).trim().toUpperCase();
  if (body.node_id !== undefined) basePatch.node_id = body.node_id ? String(body.node_id) : null;
  if (body.location_description !== undefined) {
    basePatch.location_description = body.location_description ? String(body.location_description).trim() : null;
  }
  if (body.description !== undefined) basePatch.description = body.description ? String(body.description).trim() : null;
  if (body.status !== undefined && VALID_STATUS.has(String(body.status))) basePatch.status = String(body.status);
  if (body.orientation !== undefined && VALID_ORIENTATION.has(String(body.orientation))) {
    basePatch.orientation = String(body.orientation);
  }
  if (body.idle_timeout_seconds !== undefined) {
    basePatch.idle_timeout_seconds = Math.max(10, Number(body.idle_timeout_seconds) || 60);
  }
  if (body.idle_animation !== undefined && VALID_ANIMATION.has(String(body.idle_animation))) {
    basePatch.idle_animation = String(body.idle_animation);
  }
  if (body.idle_headline !== undefined) {
    basePatch.idle_headline = body.idle_headline ? String(body.idle_headline).trim() : null;
  }
  if (body.idle_media_url !== undefined) {
    basePatch.idle_media_url = body.idle_media_url ? String(body.idle_media_url).trim() : null;
  }
  if (body.ads_enabled !== undefined) basePatch.ads_enabled = Boolean(body.ads_enabled);
  if (body.ad_item_ids !== undefined) basePatch.ad_item_ids = Array.isArray(body.ad_item_ids) ? body.ad_item_ids.map(String) : [];
  if (body.ad_advertisers !== undefined) basePatch.ad_advertisers = Array.isArray(body.ad_advertisers) ? body.ad_advertisers : [];
  if (body.ad_display_format !== undefined && VALID_FORMAT.has(String(body.ad_display_format))) {
    basePatch.ad_display_format = String(body.ad_display_format);
  }
  if (body.ad_rotation_seconds !== undefined) {
    basePatch.ad_rotation_seconds = Math.max(3, Number(body.ad_rotation_seconds) || 10);
  }
  if (body.highlights !== undefined) basePatch.highlights = Array.isArray(body.highlights) ? body.highlights : [];

  const extendedPatch: Record<string, unknown> = { ...basePatch };
  if (body.image_url !== undefined) extendedPatch.image_url = body.image_url ? String(body.image_url).trim() : null;
  if (body.active_date !== undefined) extendedPatch.active_date = body.active_date ? String(body.active_date).trim() : null;
  if (body.ad_schedule !== undefined) extendedPatch.ad_schedule = Array.isArray(body.ad_schedule) ? body.ad_schedule : [];

  let { data, error: dbErr } = await admin()
    .from("crmv2_totems")
    .update(extendedPatch)
    .eq("id", id)
    .eq("enterprise_id", resolved.data.enterpriseId)
    .select("*")
    .single();

  if (dbErr && isMissingColumnError(dbErr)) {
    ({ data, error: dbErr } = await admin()
      .from("crmv2_totems")
      .update(basePatch)
      .eq("id", id)
      .eq("enterprise_id", resolved.data.enterpriseId)
      .select("*")
      .single());
  }

  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json(data);
}

export async function DELETE(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  const site = req.nextUrl.searchParams.get("site") ?? "";
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const resolved = await resolveEnterpriseForCmsSite(site, auth);
  if (resolved.error) return resolved.error;
  if (!id) return NextResponse.json({ error: "ID do totem obrigatório." }, { status: 400 });

  const { error: dbErr } = await admin()
    .from("crmv2_totems")
    .delete()
    .eq("id", id)
    .eq("enterprise_id", resolved.data.enterpriseId);

  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
