"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { admin } from "@/lib/supabase/admin";
import { assertAdminForDelete, assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { wouldRemoveLastAdmin, type AccessProfile } from "@/lib/crm/rbac";
import { normalizeCnpj } from "@/lib/crm/import";
import { invalidateUserCompanyCache, invalidateWorkspaceCache } from "@/lib/cache/server-ttl";
import { OPERATIONAL_QUEUE_PRESETS } from "@/lib/crm/areas";
import { ACTIVE_SLUG_COOKIE, isReservedSlug, isValidCompanySlug, normalizeCompanySlug } from "@/lib/company/slug";
import { invalidateTenantSlugCache } from "@/lib/company/tenant";

export async function updateCompanyProfile(input: {
  name: string;
  slug?: string;
  slogan?: string;
  legal_name?: string;
  trade_name?: string;
  cnpj?: string;
  segment?: string;
  company_size?: string;
  service_nature?: string;
  website?: string;
  phone?: string;
  contact_email?: string;
  dpo_name?: string;
  dpo_email?: string;
  privacy_policy_url?: string;
  terms_url?: string;
  timezone?: string;
  address?: {
    cep?: string;
    street?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
  };
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "company_profile", "U");
    const db = admin();

    let cleanSlug: string | undefined;
    if (input.slug !== undefined) {
      cleanSlug = normalizeCompanySlug(input.slug);
      if (isReservedSlug(cleanSlug)) {
        return { ok: false, error: `O endereço "/${cleanSlug}" é reservado pelo sistema. Escolha outro.` };
      }
      if (!isValidCompanySlug(cleanSlug)) {
        return {
          ok: false,
          error: "O endereço personalizado (slug) deve ter entre 2 e 25 caracteres (apenas letras minúsculas e números).",
        };
      }

      const [dupWs, dupGrp] = await Promise.all([
        db.from("workspaces").select("id").ilike("slug", cleanSlug).neq("id", ctx.workspaceId).limit(1).maybeSingle(),
        db.from("workspace_groups").select("id").ilike("slug", cleanSlug).limit(1).maybeSingle(),
      ]);
      if (dupWs.data || dupGrp.data) {
        return { ok: false, error: `O endereço "/${cleanSlug}" já está em uso por outra empresa ou grupo.` };
      }
    }

    const updatePayload: Record<string, unknown> = {
      name: input.name.trim() || "Minha Empresa",
      legal_name: input.legal_name?.trim() || null,
      trade_name: input.trade_name?.trim() || null,
      cnpj: normalizeCnpj(input.cnpj) ?? (input.cnpj?.trim() || null),
      segment: input.segment?.trim() || null,
      company_size: input.company_size?.trim() || null,
      service_nature: input.service_nature?.trim() || null,
      website: input.website?.trim() || null,
      phone: input.phone?.trim() || null,
      contact_email: input.contact_email?.trim() || null,
      dpo_name: input.dpo_name?.trim() || null,
      dpo_email: input.dpo_email?.trim() || null,
      privacy_policy_url: input.privacy_policy_url?.trim() || null,
      terms_url: input.terms_url?.trim() || null,
      timezone: input.timezone?.trim() || "America/Sao_Paulo",
      updated_at: new Date().toISOString(),
    };
    if (cleanSlug) {
      updatePayload.slug = cleanSlug;
    }

    if (input.slogan !== undefined) {
      const { data: wsBrandRow } = await db
        .from("workspaces")
        .select("brand")
        .eq("id", ctx.workspaceId)
        .maybeSingle();
      const currentBrand = ((wsBrandRow?.brand as Record<string, unknown>) ?? {}) as Record<string, unknown>;
      updatePayload.brand = {
        ...currentBrand,
        slogan: input.slogan.trim() || null,
      };
    }

    if (input.address !== undefined) {
      const { data: wsSettingsRow } = await db
        .from("workspaces")
        .select("settings")
        .eq("id", ctx.workspaceId)
        .maybeSingle();
      const currentSettings = ((wsSettingsRow?.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>;
      updatePayload.settings = {
        ...currentSettings,
        company_address: {
          cep: input.address.cep?.replace(/\D/g, "").slice(0, 8) || "",
          street: input.address.street?.trim() || "",
          number: input.address.number?.trim() || "",
          complement: input.address.complement?.trim() || "",
          neighborhood: input.address.neighborhood?.trim() || "",
          city: input.address.city?.trim() || "",
          state: input.address.state?.trim().toUpperCase().slice(0, 2) || "",
        },
      };
    }

    const { error } = await db
      .from("workspaces")
      .update(updatePayload)
      .eq("id", ctx.workspaceId);
    if (error) throw error;

    if (cleanSlug) {
      const cookieStore = await cookies();
      cookieStore.set(ACTIVE_SLUG_COOKIE, cleanSlug, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
      invalidateTenantSlugCache();
      invalidateUserCompanyCache(ctx.userId);
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "workspace_profile",
      entityId: ctx.workspaceId,
      summary: `Dados institucionais atualizados (${input.trade_name || input.name}${cleanSlug ? ` · /${cleanSlug}` : ""})`,
    });
    invalidateWorkspaceCache(ctx.workspaceId);
    invalidateTenantSlugCache();
    revalidatePath("/app/company");
    revalidatePath("/app/wizard");
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function saveCompanyLgpdAction(input: {
  dpo_name?: string;
  dpo_email?: string;
  privacy_policy_url?: string;
  terms_url?: string;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "company_profile", "U");
    const db = admin();
    const { error } = await db
      .from("workspaces")
      .update({
        dpo_name: input.dpo_name?.trim() || null,
        dpo_email: input.dpo_email?.trim() || null,
        privacy_policy_url: input.privacy_policy_url?.trim() || null,
        terms_url: input.terms_url?.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", ctx.workspaceId);
    if (error) throw error;
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "workspace_lgpd",
      entityId: ctx.workspaceId,
      summary: "Dados de DPO e governança LGPD atualizados",
    });
    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function updateCompanyBrand(brand: {
  primary_color: string;
  secondary_color?: string;
  logo_url?: string;
  logo_format?: "square" | "rect";
  font_family?: string;
  portal_title?: string;
  portal_greeting?: string;
  support_email?: string;
  login_bg_url?: string;
  login_bg_overlay?: number;
  login_show_right_logo?: boolean;
  login_badge_text?: string;
  login_headline?: string;
  login_description?: string;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "brand", "U");
    const db = admin();
    const { data: wsRow } = await db
      .from("workspaces")
      .select("brand, slug")
      .eq("id", ctx.workspaceId)
      .maybeSingle();

    const currentBrand = ((wsRow?.brand as Record<string, unknown>) ?? {}) as Record<string, unknown>;
    const overlayRaw = Number(brand.login_bg_overlay);
    const normalizedOverlay = Number.isFinite(overlayRaw)
      ? Math.max(0, Math.min(85, Math.round(overlayRaw)))
      : 55;

    const mergedBrand = {
      ...currentBrand,
      primary_color: brand.primary_color?.trim() || "#3B82F6",
      secondary_color: brand.secondary_color?.trim() || "",
      logo_url: brand.logo_url?.trim() || "",
      logo_format: brand.logo_format ?? "square",
      font_family: brand.font_family?.trim() || "",
      portal_title: brand.portal_title?.trim() || "",
      portal_greeting: brand.portal_greeting?.trim() || "",
      support_email: brand.support_email?.trim() || "",
      login_bg_url: brand.login_bg_url?.trim() || "",
      login_bg_overlay: normalizedOverlay,
      login_show_right_logo: brand.login_show_right_logo !== false,
      login_badge_text: brand.login_badge_text?.trim() ?? "",
      login_headline: brand.login_headline?.trim() ?? "",
      login_description: brand.login_description?.trim() ?? "",
    };

    const { error } = await db
      .from("workspaces")
      .update({ brand: mergedBrand, updated_at: new Date().toISOString() })
      .eq("id", ctx.workspaceId);
    if (error) throw error;
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "workspace_brand",
      entityId: ctx.workspaceId,
      summary: "Identidade visual e portal white-label atualizados",
    });
    invalidateWorkspaceCache(ctx.workspaceId);
    invalidateTenantSlugCache();
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    if (wsRow?.slug) {
      revalidatePath(`/${wsRow.slug}`);
    }
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export interface HolidayEntryInput {
  date: string;
  name?: string;
  type?: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function normalizeHolidays(
  dates: string[],
  details?: HolidayEntryInput[],
): { holidays: string[]; holiday_details: HolidayEntryInput[] } {
  const map = new Map<string, HolidayEntryInput>();
  for (const d of details ?? []) {
    const clean = String(d?.date ?? "").trim();
    if (!ISO_DATE_RE.test(clean)) continue;
    map.set(clean, {
      date: clean,
      name: d.name ? String(d.name).trim() : undefined,
      type: d.type ? String(d.type).trim() : undefined,
    });
  }
  for (const raw of dates ?? []) {
    const clean = String(raw ?? "").trim();
    if (!ISO_DATE_RE.test(clean)) continue;
    if (!map.has(clean)) {
      map.set(clean, { date: clean, type: "custom" });
    }
  }
  const sorted = Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  return {
    holidays: sorted.map((item) => item.date),
    holiday_details: sorted,
  };
}

export async function fetchNationalHolidaysAction(year: number): Promise<
  ActionResult<{
    year: number;
    source: string;
    holidays: { date: string; name: string; type: string }[];
  }>
> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "sla", "U");
    const parsedYear = Math.trunc(Number(year));
    if (!Number.isFinite(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
      return { ok: false, error: "Informe um ano válido entre 2000 e 2100." };
    }

    const res = await fetch(`https://brasilapi.com.br/api/feriados/v1/${parsedYear}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return {
        ok: false,
        error: `Não foi possível consultar os feriados nacionais para ${parsedYear} (HTTP ${res.status}).`,
      };
    }

    const raw = (await res.json()) as unknown;
    if (!Array.isArray(raw)) {
      return { ok: false, error: "Resposta inválida da fonte de feriados nacionais." };
    }

    const holidays = raw
      .map((item) => {
        const rec = item as { date?: unknown; name?: unknown; type?: unknown };
        const date = String(rec?.date ?? "").trim();
        const name = String(rec?.name ?? "").trim();
        const type = String(rec?.type ?? "national").trim() || "national";
        return { date, name, type };
      })
      .filter((h) => ISO_DATE_RE.test(h.date) && h.name.length > 0)
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      ok: true,
      data: {
        year: parsedYear,
        source: "BrasilAPI",
        holidays,
      },
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === "TimeoutError"
        ? "A consulta de feriados nacionais expirou. Tente novamente."
        : "Não foi possível consultar os feriados nacionais agora. Verifique sua conexão e tente novamente.";
    return { ok: false, error: msg };
  }
}

export async function updateBusinessHours(bh: {
  days: number[];
  start: string;
  end: string;
  holidays: string[];
  holiday_details?: HolidayEntryInput[];
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "sla", "U");
    const db = admin();
    const { holidays, holiday_details } = normalizeHolidays(bh.holidays, bh.holiday_details);
    const { data: ws } = await db.from("workspaces").select("settings").eq("id", ctx.workspaceId).maybeSingle();
    const current = ((ws?.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>;
    const nextBh = {
      days: Array.from(new Set(bh.days.map(Number))).filter((n) => n >= 0 && n <= 6).sort(),
      start: bh.start || "09:00",
      end: bh.end || "18:00",
      holidays,
      holiday_details,
    };
    const { error } = await db
      .from("workspaces")
      .update({
        settings: { ...current, business_hours: nextBh },
        updated_at: new Date().toISOString(),
      })
      .eq("id", ctx.workspaceId);
    if (error) throw error;
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "business_hours",
      entityId: ctx.workspaceId,
      summary: `Expediente atualizado (${nextBh.start}–${nextBh.end}, ${holidays.length} feriado(s))`,
    });
    invalidateWorkspaceCache(ctx.workspaceId);
    invalidateTenantSlugCache();
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export interface DepartmentRecordInput {
  id?: string;
  name: string;
  description?: string;
  manager_user_id?: string | null;
  level: "executivo" | "estrategico" | "tatico" | "operacional";
  member_user_ids?: string[];
  archived?: boolean;
}

export async function saveTeam(input: {
  id?: string;
  name: string;
  kind: string;
  description?: string;
  capacity: number;
  manager_user_id?: string | null;
  member_user_ids?: string[];
  archived?: boolean;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "teams", input.id ? "U" : "C");
    const db = admin();
    const cleanName = input.name.trim();
    if (!cleanName) return { ok: false, error: "Informe o nome da equipe." };

    let existingBh: Record<string, unknown> = {};
    if (input.id) {
      const { data: cur } = await db
        .from("teams")
        .select("business_hours")
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle();
      if (cur?.business_hours && typeof cur.business_hours === "object") {
        existingBh = cur.business_hours as Record<string, unknown>;
      }
    }

    const memberIds = Array.from(
      new Set((input.member_user_ids ?? []).map((id) => String(id).trim()).filter(Boolean)),
    );

    const payload = {
      name: cleanName,
      kind: input.kind || "atendimento",
      description: input.description?.trim() || null,
      capacity: Math.max(1, Number(input.capacity) || 5),
      manager_user_id: input.manager_user_id?.trim() || null,
      business_hours: {
        ...existingBh,
        member_user_ids: memberIds,
        archived: Boolean(input.archived),
      },
      updated_at: new Date().toISOString(),
    };

    if (input.id) {
      const { error } = await db.from("teams").update(payload).eq("id", input.id).eq("workspace_id", ctx.workspaceId);
      if (error) throw error;
    } else {
      const { error } = await db.from("teams").insert({ ...payload, workspace_id: ctx.workspaceId });
      if (error) throw error;
    }
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: input.id ? "update" : "create",
      entity: "team",
      summary: `Equipe "${payload.name}" salva${payload.business_hours.archived ? " (arquivada)" : ""}`,
    });
    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function toggleTeamArchive(id: string, archived: boolean): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "teams", "U");
    const db = admin();
    const { data: cur } = await db
      .from("teams")
      .select("name, business_hours")
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (!cur) return { ok: false, error: "Equipe não encontrada." };
    const bh = (cur.business_hours && typeof cur.business_hours === "object"
      ? cur.business_hours
      : {}) as Record<string, unknown>;
    const { error } = await db
      .from("teams")
      .update({
        business_hours: { ...bh, archived },
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId);
    if (error) throw error;
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "team",
      entityId: id,
      summary: `Equipe "${cur.name}" ${archived ? "arquivada" : "reativada"}`,
    });
    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteTeam(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "teams", "D");
    assertAdminForDelete(ctx);
    await admin().from("teams").delete().eq("id", id).eq("workspace_id", ctx.workspaceId);
    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteQueue(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "tickets", "D");
    assertAdminForDelete(ctx);
    await admin().from("queues").delete().eq("id", id).eq("workspace_id", ctx.workspaceId);
    revalidatePath("/app/company");
    revalidatePath("/app/inbox");
    revalidatePath("/app/tickets");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

function isSafePublicHttpUrl(raw: string): URL | null {
  try {
    const normalized = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
    const u = new URL(normalized);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const h = u.hostname.toLowerCase();
    if (
      h === "localhost" ||
      h.endsWith(".local") ||
      /^127\./.test(h) ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
      h === "::1"
    ) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

function isNeutralHex(hex: string) {
  const h = hex.replace("#", "").toLowerCase();
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  if (full.length !== 6) return true;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max - min < 18 || max < 22 || min > 235;
}

export async function extractBrandFromWebsiteAction(websiteUrl: string): Promise<
  ActionResult<{
    primary_color?: string;
    secondary_color?: string;
    font_family?: string;
    logo_url?: string;
    site_name?: string;
  }>
> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "brand", "U");
    const target = isSafePublicHttpUrl(websiteUrl);
    if (!target) {
      return { ok: false, error: "Informe uma URL pública válida (ex.: https://suaempresa.com.br)." };
    }

    const res = await fetch(target.toString(), {
      headers: { "User-Agent": "NexusReplyBot/1.0 (+https://nexusia.work)" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false, error: `Não foi possível acessar o site (HTTP ${res.status}).` };
    const html = (await res.text()).slice(0, 350_000);

    // 1. Nome do site
    const ogSite = html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i)?.[1]
      ?? html.match(/<title[^>]*>([^<]{2,80})<\/title>/i)?.[1];
    const site_name = ogSite?.trim().split("|")[0]?.split("—")[0]?.trim();

    // 2. Logo / ícone
    const logoCandidates = [
      html.match(/<img[^>]+(?:class|id|alt)=["'][^"']*logo[^"']*["'][^>]+src=["']([^"']+)["']/i)?.[1],
      html.match(/<img[^>]+src=["']([^"']*logo[^"']+)["']/i)?.[1],
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1],
      html.match(/<link[^>]+rel=["'][^"']*apple-touch-icon[^"']*["'][^>]+href=["']([^"']+)["']/i)?.[1],
      html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["']/i)?.[1],
    ].filter((v): v is string => Boolean(v && !v.startsWith("data:")));

    let logo_url: string | undefined;
    if (logoCandidates[0]) {
      try {
        logo_url = new URL(logoCandidates[0], target).toString();
      } catch {
        logo_url = undefined;
      }
    }

    // 3. Cores (theme-color + CSS)
    const themeColor = html.match(/<meta[^>]+name=["']theme-color["'][^>]+content=["'](#[0-9a-fA-F]{3,6})["']/i)?.[1];
    const hexMatches = [...html.matchAll(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g)]
      .map((m) => `#${m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1]}`.toLowerCase())
      .filter((h) => !isNeutralHex(h));

    const freq = new Map<string, number>();
    for (const h of hexMatches) freq.set(h, (freq.get(h) ?? 0) + 1);
    const rankedColors = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);

    const primary_color = themeColor || rankedColors[0];
    const secondary_color = rankedColors.find((c) => c !== primary_color) || primary_color;

    // 4. Fonte (Google Fonts ou CSS font-family)
    const gfMatch = html.match(/fonts\.googleapis\.com\/css2?\?[^"']*family=([^"&:]+)/i)?.[1];
    const cssFont = html.match(/font-family\s*:\s*['"]?([A-Za-z0-9\s-]+)['"]?\s*[,;]/i)?.[1];
    const font_family = gfMatch
      ? decodeURIComponent(gfMatch).replace(/\+/g, " ").split(":")[0]?.trim()
      : cssFont && !["inherit", "sans-serif", "serif", "monospace", "system-ui"].includes(cssFont.toLowerCase())
        ? cssFont.trim()
        : undefined;

    return {
      ok: true,
      data: { primary_color, secondary_color, font_family, logo_url, site_name },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function saveQueue(input: {
  id?: string;
  name: string;
  description?: string;
  channels: string[];
  is_default?: boolean;
  responsible_user_id?: string | null;
  archived?: boolean;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "tickets", input.id ? "U" : "C");
    const db = admin();
    const payload = {
      name: input.name.trim(),
      description: input.description?.trim() || null,
      channels: input.channels.length ? input.channels : ["whatsapp", "instagram", "portal", "manual"],
      is_default: !!input.is_default,
    };
    if (!payload.name) return { ok: false, error: "Informe o nome da fila." };

    let queueId = input.id;
    if (queueId) {
      const { error } = await db.from("queues").update(payload).eq("id", queueId).eq("workspace_id", ctx.workspaceId);
      if (error) throw error;
    } else {
      const { data: inserted, error } = await db
        .from("queues")
        .insert({ ...payload, workspace_id: ctx.workspaceId })
        .select("id")
        .single();
      if (error) throw error;
      queueId = inserted?.id as string | undefined;
    }

    if (queueId && (input.responsible_user_id !== undefined || input.archived !== undefined)) {
      const { data: ws } = await db
        .from("workspaces")
        .select("settings")
        .eq("id", ctx.workspaceId)
        .maybeSingle();
      const currentSettings = ((ws?.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>;
      const currentMeta = ((currentSettings.queue_metadata as Record<string, Record<string, unknown>>) ?? {});
      const prev = currentMeta[queueId] ?? {};
      const nextMeta = {
        ...currentMeta,
        [queueId]: {
          ...prev,
          ...(input.responsible_user_id !== undefined
            ? { responsible_user_id: input.responsible_user_id?.trim() || null }
            : {}),
          ...(input.archived !== undefined ? { archived: Boolean(input.archived) } : {}),
        },
      };
      await db
        .from("workspaces")
        .update({
          settings: { ...currentSettings, queue_metadata: nextMeta },
          updated_at: new Date().toISOString(),
        })
        .eq("id", ctx.workspaceId);
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: input.id ? "update" : "create",
      entity: "queue",
      entityId: queueId,
      summary: `Fila "${payload.name}" salva`,
    });
    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/company");
    revalidatePath("/app/tickets");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function toggleQueueArchive(id: string, archived: boolean): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "tickets", "U");
    const db = admin();
    const { data: ws } = await db
      .from("workspaces")
      .select("settings")
      .eq("id", ctx.workspaceId)
      .maybeSingle();
    const currentSettings = ((ws?.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>;
    const currentMeta = ((currentSettings.queue_metadata as Record<string, Record<string, unknown>>) ?? {});
    const prev = currentMeta[id] ?? {};
    const { error } = await db
      .from("workspaces")
      .update({
        settings: {
          ...currentSettings,
          queue_metadata: {
            ...currentMeta,
            [id]: { ...prev, archived },
          },
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", ctx.workspaceId);
    if (error) throw error;
    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/company");
    revalidatePath("/app/tickets");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Cria de forma idempotente as equipes e filas operacionais padrão (Comercial, Relacionamento, Visitantes e Manutenção). */
export async function seedOperationalPresets(): Promise<ActionResult<{ createdTeams: number; createdQueues: number }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "teams", "C");
    const db = admin();

    const [{ data: existingTeams }, { data: existingQueues }] = await Promise.all([
      db.from("teams").select("id, name").eq("workspace_id", ctx.workspaceId),
      db.from("queues").select("id, name").eq("workspace_id", ctx.workspaceId),
    ]);

    const teamNames = new Set((existingTeams ?? []).map((t) => String(t.name).toLowerCase()));
    const queueNames = new Set((existingQueues ?? []).map((q) => String(q.name).toLowerCase()));
    let createdTeams = 0;
    let createdQueues = 0;

    for (const preset of OPERATIONAL_QUEUE_PRESETS) {
      let teamId: string | null =
        (existingTeams ?? []).find((t) => String(t.name).toLowerCase() === preset.name.toLowerCase())?.id ?? null;

      if (!teamNames.has(preset.name.toLowerCase())) {
        const { data: insertedTeam } = await db
          .from("teams")
          .insert({
            workspace_id: ctx.workspaceId,
            name: preset.name,
            kind: preset.teamKind,
            description: preset.description,
            capacity: 8,
          })
          .select("id")
          .single();
        if (insertedTeam?.id) {
          teamId = insertedTeam.id as string;
          teamNames.add(preset.name.toLowerCase());
          createdTeams++;
        }
      }

      if (!queueNames.has(preset.name.toLowerCase())) {
        const baseQueue = {
          workspace_id: ctx.workspaceId,
          name: preset.name,
          description: preset.description,
          channels: ["whatsapp", "instagram", "portal", "manual"],
          is_default: false,
        };
        const { error: qErr } = await db
          .from("queues")
          .insert({ ...baseQueue, area: preset.area, team_id: teamId });
        if (qErr) {
          await db.from("queues").insert(baseQueue);
        }
        queueNames.add(preset.name.toLowerCase());
        createdQueues++;
      }
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "create",
      entity: "operational_presets",
      summary: `Modelo operacional aplicado (${createdTeams} equipes, ${createdQueues} filas)`,
    });
    revalidatePath("/app/company");
    revalidatePath("/app/inbox");
    revalidatePath("/app/tickets");
    revalidatePath("/app/settings");
    return { ok: true, data: { createdTeams, createdQueues } };
  } catch (err) {
    return fail(err);
  }
}

export async function saveSlaPolicy(input: {
  id?: string;
  name: string;
  description?: string | null;
  criteria?: string[];
  priority: "P1" | "P2" | "P3" | "P4";
  first_response_minutes: number;
  resolution_minutes: number;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "sla", input.id ? "U" : "C");
    const db = admin();
    const firstMin = Math.max(5, Number(input.first_response_minutes) || 60);
    const cleanDescription = input.description?.trim() ? input.description.trim() : null;
    const cleanCriteria = Array.from(
      new Set(
        (input.criteria ?? [])
          .map((c) => String(c ?? "").trim())
          .filter(Boolean),
      ),
    );
    const basePayload = {
      name: input.name.trim(),
      priority: input.priority,
      first_response_minutes: firstMin,
      update_minutes: firstMin * 2,
      resolution_minutes: Math.max(15, Number(input.resolution_minutes) || 480),
      updated_at: new Date().toISOString(),
    };
    const extendedPayload = {
      ...basePayload,
      description: cleanDescription,
      criteria: cleanCriteria,
    };
    if (!basePayload.name) return { ok: false, error: "Informe o nome da política de SLA." };

    let policyId = input.id ?? null;
    let usedSettingsFallback = false;

    if (input.id) {
      const { error } = await db
        .from("sla_policies")
        .update(extendedPayload)
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId);
      if (error) {
        const isMissingCol =
          /column|schema cache/i.test(error.message ?? "") ||
          error.code === "42703" ||
          error.code === "PGRST204";
        if (!isMissingCol) throw error;
        const { error: retryErr } = await db
          .from("sla_policies")
          .update(basePayload)
          .eq("id", input.id)
          .eq("workspace_id", ctx.workspaceId);
        if (retryErr) throw retryErr;
        usedSettingsFallback = true;
      }
    } else {
      const { data: inserted, error } = await db
        .from("sla_policies")
        .insert({ ...extendedPayload, workspace_id: ctx.workspaceId })
        .select("id")
        .single();
      if (error) {
        const isMissingCol =
          /column|schema cache/i.test(error.message ?? "") ||
          error.code === "42703" ||
          error.code === "PGRST204";
        if (!isMissingCol) throw error;
        const { data: retryInserted, error: retryErr } = await db
          .from("sla_policies")
          .insert({ ...basePayload, workspace_id: ctx.workspaceId })
          .select("id")
          .single();
        if (retryErr) throw retryErr;
        policyId = retryInserted?.id ? String(retryInserted.id) : null;
        usedSettingsFallback = true;
      } else {
        policyId = inserted?.id ? String(inserted.id) : null;
      }
    }

    if (usedSettingsFallback && policyId) {
      const { data: ws } = await db.from("workspaces").select("settings").eq("id", ctx.workspaceId).maybeSingle();
      const current = ((ws?.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>;
      const prevMeta = ((current.sla_policy_meta as Record<string, unknown>) ?? {}) as Record<string, unknown>;
      const { error: wsErr } = await db
        .from("workspaces")
        .update({
          settings: {
            ...current,
            sla_policy_meta: {
              ...prevMeta,
              [policyId]: {
                description: cleanDescription,
                criteria: cleanCriteria,
              },
            },
          },
          updated_at: new Date().toISOString(),
        })
        .eq("id", ctx.workspaceId);
      if (wsErr) throw wsErr;
      invalidateWorkspaceCache(ctx.workspaceId);
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "sla_policy",
      summary: `Política SLA "${basePayload.name}" (${basePayload.priority}) salva (${cleanCriteria.length} critério(s))`,
    });
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function updateMemberAccess(input: {
  targetUserId: string;
  access_profile: AccessProfile;
  status: string;
  team_id: string | null;
  display_name?: string;
  job_title?: string;
  capacity?: number;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "users", "U");
    const db = admin();
    const { data: members } = await db
      .from("workspace_members")
      .select("user_id, access_profile, status, role")
      .eq("workspace_id", ctx.workspaceId);

    if (
      wouldRemoveLastAdmin(
        (members ?? []) as { user_id: string; access_profile: string; status: string; role?: string }[],
        input.targetUserId,
        { access_profile: input.access_profile, status: input.status },
      )
    ) {
      return { ok: false, error: "Não é possível rebaixar ou suspender o último Administrador ativo da empresa." };
    }

    const { error } = await db
      .from("workspace_members")
      .update({
        access_profile: input.access_profile,
        status: input.status,
        team_id: input.team_id || null,
        display_name: input.display_name?.trim() || null,
        job_title: input.job_title?.trim() || null,
        capacity: Math.max(1, Number(input.capacity) || 5),
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", ctx.workspaceId)
      .eq("user_id", input.targetUserId);
    if (error) throw error;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "workspace_member",
      entityId: input.targetUserId,
      summary: `Acesso atualizado para perfil "${input.access_profile}" (${input.status})`,
      severity: "warning",
    });
    invalidateWorkspaceCache(ctx.workspaceId);
    invalidateTenantSlugCache();
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Define quais Perfis de Acesso podem visualizar a barra "Visão por Perfil" no Dashboard.
 * Restrito ao Administrador da Empresa ou Administrador Global (Super Admin).
 */
export async function saveRoleSwitcherProfilesAction(
  profiles: AccessProfile[],
): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    if (ctx.isReadOnlyGroupViewer || (!ctx.isSuperAdmin && ctx.profile !== "administrador")) {
      return {
        ok: false,
        error: "Apenas o Administrador da Empresa pode alterar a permissão da barra de Visão por Perfil.",
      };
    }

    const allowed = new Set<AccessProfile>([
      "administrador",
      "diretor",
      "gestor",
      "supervisor",
      "coordenador",
      "analista",
      "atendente",
      "visualizador",
    ]);
    const clean = Array.from(new Set(profiles.filter((p) => allowed.has(p))));

    const db = admin();
    const { data: ws } = await db
      .from("workspaces")
      .select("settings")
      .eq("id", ctx.workspaceId)
      .maybeSingle();

    const currentSettings = ((ws?.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>;
    const nextSettings = {
      ...currentSettings,
      dashboard_role_switcher_profiles: clean,
    };

    const { error } = await db
      .from("workspaces")
      .update({ settings: nextSettings, updated_at: new Date().toISOString() })
      .eq("id", ctx.workspaceId);
    if (error) throw error;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "workspace_rbac_settings",
      entityId: ctx.workspaceId,
      summary: `Perfis com barra de Visão por Perfil atualizados: ${clean.join(", ") || "nenhum"}`,
      severity: "warning",
    });

    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app");
    revalidatePath("/dashboard");
    revalidatePath("/app/company");
    return { ok: true, message: "Configuração da barra de Visão por Perfil salva." };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Salva a lista de departamentos da empresa em `workspaces.settings.departments`.
 * Os departamentos cadastrados também alimentam o seletor de Departamento no modal Meu Perfil Profissional.
 */
export async function saveCompanyDepartmentRecordsAction(
  records: DepartmentRecordInput[],
): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "teams", "U");
    const allowedLevels = new Set(["executivo", "estrategico", "tatico", "operacional"]);
    const clean = records
      .map((r) => {
        const name = String(r.name ?? "").trim();
        if (name.length < 2) return null;
        const level = allowedLevels.has(r.level) ? r.level : "operacional";
        return {
          id: r.id?.trim() || `dept_${crypto.randomUUID().slice(0, 8)}`,
          name,
          description: String(r.description ?? "").trim(),
          manager_user_id: r.manager_user_id?.trim() || null,
          level,
          member_user_ids: Array.from(
            new Set((r.member_user_ids ?? []).map((id) => String(id).trim()).filter(Boolean)),
          ),
          archived: Boolean(r.archived),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .slice(0, 100);

    const activeNames = Array.from(new Set(clean.filter((d) => !d.archived).map((d) => d.name)));

    const db = admin();
    const { data: ws } = await db
      .from("workspaces")
      .select("settings")
      .eq("id", ctx.workspaceId)
      .maybeSingle();

    const currentSettings = ((ws?.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>;
    const { error } = await db
      .from("workspaces")
      .update({
        settings: {
          ...currentSettings,
          departments: activeNames,
          department_records: clean,
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", ctx.workspaceId);
    if (error) throw error;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "workspace_departments",
      entityId: ctx.workspaceId,
      summary: `Departamentos atualizados (${clean.length} registro(s), ${activeNames.length} ativo(s))`,
    });
    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    return { ok: true, message: "Departamentos atualizados." };
  } catch (err) {
    return fail(err);
  }
}

export async function saveCompanyDepartmentsAction(
  departments: string[],
): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "teams", "U");
    const clean = Array.from(
      new Set(
        departments
          .map((d) => d.trim())
          .filter((d) => d.length >= 2),
      ),
    ).slice(0, 100);

    const db = admin();
    const { data: ws } = await db
      .from("workspaces")
      .select("settings")
      .eq("id", ctx.workspaceId)
      .maybeSingle();

    const currentSettings = ((ws?.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>;
    const { error } = await db
      .from("workspaces")
      .update({
        settings: { ...currentSettings, departments: clean },
        updated_at: new Date().toISOString(),
      })
      .eq("id", ctx.workspaceId);
    if (error) throw error;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "workspace_departments",
      entityId: ctx.workspaceId,
      summary: `Departamentos atualizados (${clean.length})`,
    });
    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    return { ok: true, message: "Departamentos atualizados." };
  } catch (err) {
    return fail(err);
  }
}

export async function saveCustomField(input: {
  object: "contact" | "company" | "deal" | "ticket" | "product";
  key: string;
  label: string;
  field_type: string;
  required: boolean;
  sensitive: boolean;
  options: string[];
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "custom_fields", "C");
    const cleanKey = input.key
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "_");
    if (!cleanKey || !input.label.trim()) return { ok: false, error: "Chave e rótulo são obrigatórios." };
    const { error } = await admin().from("custom_field_definitions").insert({
      workspace_id: ctx.workspaceId,
      object: input.object,
      key: cleanKey,
      label: input.label.trim(),
      field_type: input.field_type || "text",
      required: !!input.required,
      sensitive: !!input.sensitive,
      options: input.options,
    });
    if (error) throw error;
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "create", entity: "custom_field", summary: `Campo customizado ${input.object}.${cleanKey} criado` });
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteCustomField(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "custom_fields", "D");
    await admin().from("custom_field_definitions").delete().eq("id", id).eq("workspace_id", ctx.workspaceId);
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function createPrivacyRequest(input: {
  requester_name: string;
  requester_email?: string;
  type: "access" | "correction" | "deletion" | "portability" | "anonymization" | "revoke_consent" | "information";
  notes?: string;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "privacy", "C");
    if (!input.requester_name.trim()) return { ok: false, error: "Informe o nome do titular." };
    const due = new Date(Date.now() + 15 * 86_400_000).toISOString();
    const { error } = await admin().from("privacy_requests").insert({
      workspace_id: ctx.workspaceId,
      requester_name: input.requester_name.trim(),
      requester_email: input.requester_email?.trim() || null,
      type: input.type,
      status: "open",
      due_at: due,
      notes: input.notes?.trim() || null,
    });
    if (error) throw error;
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "create", entity: "privacy_request", summary: `Solicitação LGPD (${input.type}) de ${input.requester_name}`, severity: "warning" });
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function updatePrivacyStatus(id: string, status: "open" | "in_progress" | "done" | "rejected"): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "privacy", "U");
    await admin()
      .from("privacy_requests")
      .update({
        status,
        resolved_at: status === "done" || status === "rejected" ? new Date().toISOString() : null,
      })
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId);
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "update", entity: "privacy_request", entityId: id, summary: `Status LGPD alterado para ${status}` });
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
