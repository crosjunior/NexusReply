import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { sanitizeStorageUrlsDeep } from "@/lib/supabase/storage-url";
import {
  assertCmsSiteAccess,
  assertCmsSitesAccess,
  invalidateLinkedEmpreendimentos,
  requireCmsApiAuth,
} from "@/lib/cms-v2/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth();
  if (error) return error;

  const site = req.nextUrl.searchParams.get("site")?.trim();
  if (!site) return NextResponse.json({ error: "Parâmetro 'site' obrigatório." }, { status: 400 });

  const denied = await assertCmsSiteAccess(auth, site);
  if (denied) return denied;

  const { data, error: dbErr } = await admin()
    .from("cms_sections")
    .select("*")
    .eq("site", site)
    .order("sort", { ascending: true });
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  return NextResponse.json(
    (data ?? []).map((row) => ({ ...row, data: sanitizeStorageUrlsDeep(row.data) })),
  );
}

export async function POST(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const db = admin();

  if (Array.isArray(body)) {
    const sites = (body as Array<{ site?: string }>).map((r) => String(r.site ?? "")).filter(Boolean);
    const denied = await assertCmsSitesAccess(auth, sites);
    if (denied) return denied;

    const { data, error: dbErr } = await db.from("cms_sections").insert(body).select("*");
    if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
    await invalidateLinkedEmpreendimentos(sites);
    return NextResponse.json(data ?? []);
  }

  const rawBody = body as Record<string, unknown>;
  const placement = typeof rawBody.placement === "string" ? rawBody.placement : undefined;
  const afterSection = typeof rawBody.after_section === "string" ? rawBody.after_section : undefined;

  const row: Record<string, unknown> = {
    ...rawBody,
    ...(rawBody.data !== undefined ? { data: sanitizeStorageUrlsDeep(rawBody.data) } : {}),
  };
  delete row.placement;
  delete row.after_section;

  const isCreating = !row.id;
  if (!row.id) {
    delete row.id;
  }
  const targetSites: string[] = [];
  if (row.site) targetSites.push(String(row.site));
  if (row.id && !auth.isUnrestricted) {
    const { data: existing } = await db
      .from("cms_sections")
      .select("site")
      .eq("id", String(row.id))
      .maybeSingle();
    if (existing?.site) targetSites.push(String(existing.site));
  }
  const denied = await assertCmsSitesAccess(auth, targetSites);
  if (denied) return denied;

  const siteSlug = row.site ? String(row.site) : "";
  let siblingReindex: Array<{ id: string; sort: number }> = [];

  if (siteSlug && (isCreating || placement)) {
    const { data: siblings } = await db
      .from("cms_sections")
      .select("id,key,sort")
      .eq("site", siteSlug)
      .order("sort", { ascending: true });
    const ordered = (siblings ?? []).filter((s) => !row.id || s.id !== String(row.id));

    if (isCreating) {
      const usedKeys = new Set(ordered.map((s) => String(s.key)));
      const baseKey = String(row.key || "secao").trim() || "secao";
      let uniqueKey = baseKey;
      let suffix = 2;
      while (usedKeys.has(uniqueKey)) {
        uniqueKey = `${baseKey}-${suffix++}`;
      }
      row.key = uniqueKey;
    }

    if (placement && placement !== "custom") {
      let insertIdx = ordered.length;
      if (placement === "top") {
        insertIdx = 0;
      } else if (placement === "after_hero") {
        const heroIdx = ordered.findIndex((s) => /^(hero|topo|inicio|banner-principal)/i.test(String(s.key)));
        insertIdx = heroIdx >= 0 ? heroIdx + 1 : Math.min(1, ordered.length);
      } else if (placement === "after_section" && afterSection) {
        const targetIdx = ordered.findIndex(
          (s) => String(s.key) === afterSection || String(s.id) === afterSection,
        );
        insertIdx = targetIdx >= 0 ? targetIdx + 1 : ordered.length;
      } else if (placement === "before_footer") {
        const footerIdx = ordered.findIndex((s) => /(rodape|footer|contato)/i.test(String(s.key)));
        insertIdx = footerIdx >= 0 ? footerIdx : ordered.length;
      }

      row.sort = insertIdx * 10;
      siblingReindex = ordered.map((s, idx) => ({
        id: String(s.id),
        sort: (idx >= insertIdx ? idx + 1 : idx) * 10,
      }));
    }
  }

  if (siblingReindex.length > 0) {
    await Promise.all(
      siblingReindex.map((r) => db.from("cms_sections").update({ sort: r.sort }).eq("id", r.id)),
    );
  }

  const { data, error: dbErr } = await db
    .from("cms_sections")
    .upsert(row)
    .select("*")
    .single();
  if (dbErr) return NextResponse.json({ error: dbErr.message }, { status: 500 });
  if (siteSlug) await invalidateLinkedEmpreendimentos([siteSlug]);
  return NextResponse.json(data);
}

export async function PATCH(req: NextRequest) {
  const { auth, error } = await requireCmsApiAuth({ write: true });
  if (error) return error;

  let body: { rows?: Array<{ id: string; sort: number }>; site?: string };
  try {
    body = (await req.json()) as { rows?: Array<{ id: string; sort: number }>; site?: string };
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const rows = body.rows ?? [];
  if (!Array.isArray(rows) || !rows.length) {
    return NextResponse.json({ ok: true });
  }

  const db = admin();
  if (!auth.isUnrestricted) {
    const ids = rows.map((r) => r.id).filter(Boolean);
    const { data: existing } = await db.from("cms_sections").select("site").in("id", ids);
    const sites = [
      ...(existing ?? []).map((r) => String(r.site ?? "")),
      ...(body.site ? [body.site] : []),
    ].filter(Boolean);
    const denied = await assertCmsSitesAccess(auth, sites);
    if (denied) return denied;
  }

  const results = await Promise.all(
    rows.map((r) => db.from("cms_sections").update({ sort: Number(r.sort) }).eq("id", r.id)),
  );
  const firstErr = results.find((r) => r.error)?.error;
  if (firstErr) return NextResponse.json({ error: firstErr.message }, { status: 500 });

  if (body.site) await invalidateLinkedEmpreendimentos([body.site]);
  return NextResponse.json({ ok: true });
}
