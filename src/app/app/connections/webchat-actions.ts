"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";

export interface WebchatLandingPageOption {
  slug: string;
  name: string;
  url: string;
  published: boolean;
}

export interface WebchatAdminState {
  publicKey: string | null;
  allowedOrigins: string[];
  isEnabled: boolean;
  showOnLandingPages: boolean;
  landingPageSlugs: string[];
  landingPages: WebchatLandingPageOption[];
  title: string;
  greeting: string;
  primaryColor: string;
  avatarUrl: string;
  position: "left" | "right";
  whatsappNumber: string;
  whatsappBridgeEnabled: boolean;
  schemaReady: boolean;
}

const SaveWebchatSchema = z.object({
  isEnabled: z.boolean(),
  showOnLandingPages: z.boolean().optional().default(false),
  landingPageSlugs: z.array(z.string().trim().min(1).max(80)).max(50).optional().default([]),
  title: z.string().trim().min(2).max(80),
  greeting: z.string().trim().min(2).max(300),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  avatarUrl: z.string().trim().max(300).optional().or(z.literal("")),
  position: z.enum(["left", "right"]),
  whatsappNumber: z.string().trim().max(30).optional().or(z.literal("")),
  whatsappBridgeEnabled: z.boolean(),
  allowedOrigins: z.array(z.string().trim().min(4).max(200)).max(20),
});

export async function loadWebchatAdminAction(): Promise<ActionResult<WebchatAdminState>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "channels", "R");
    const db = admin();

    const [keyRes, cfgRes, lpRes] = await Promise.all([
      db
        .from("workspace_public_keys")
        .select("public_key, allowed_origins, is_active")
        .eq("workspace_id", ctx.workspaceId)
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      db.from("webchat_configs").select("*").eq("workspace_id", ctx.workspaceId).maybeSingle(),
      db
        .from("cms_sites")
        .select("slug, name, url, published")
        .eq("workspace_id", ctx.workspaceId)
        .order("name", { ascending: true }),
    ]);

    const landingPages: WebchatLandingPageOption[] = (lpRes.error ? [] : (lpRes.data ?? [])).map((row) => ({
      slug: String(row.slug),
      name: String(row.name || row.slug),
      url: String(row.url || `/lp/${row.slug}`),
      published: Boolean(row.published),
    }));

    if (keyRes.error || cfgRes.error) {
      return {
        ok: true,
        data: {
          publicKey: null,
          allowedOrigins: [],
          isEnabled: false,
          showOnLandingPages: false,
          landingPageSlugs: [],
          landingPages,
          title: "Atendimento Online",
          greeting: "Olá! Como podemos ajudar você hoje?",
          primaryColor: "#4f46e5",
          avatarUrl: "",
          position: "right",
          whatsappNumber: "",
          whatsappBridgeEnabled: true,
          schemaReady: false,
        },
      };
    }

    const rawSlugs = Array.isArray(cfgRes.data?.landing_page_slugs)
      ? (cfgRes.data.landing_page_slugs as string[]).map((s) => String(s).trim().toLowerCase()).filter(Boolean)
      : [];
    const showOnLandingPages = Boolean(cfgRes.data?.show_on_landing_pages);
    const effectiveSlugs =
      showOnLandingPages && landingPages.length === 1
        ? [landingPages[0].slug]
        : rawSlugs.filter((s) => landingPages.some((lp) => lp.slug === s));

    return {
      ok: true,
      data: {
        publicKey: (keyRes.data?.public_key as string | null) ?? null,
        allowedOrigins: ((keyRes.data?.allowed_origins as string[] | null) ?? []),
        isEnabled: Boolean(cfgRes.data?.is_enabled),
        showOnLandingPages,
        landingPageSlugs: effectiveSlugs,
        landingPages,
        title: (cfgRes.data?.title as string) || "Atendimento Online",
        greeting: (cfgRes.data?.greeting as string) || "Olá! Como podemos ajudar você hoje?",
        primaryColor: (cfgRes.data?.primary_color as string) || "#4f46e5",
        avatarUrl: (cfgRes.data?.avatar_url as string) || "",
        position: cfgRes.data?.position === "left" ? "left" : "right",
        whatsappNumber: (cfgRes.data?.whatsapp_number as string) || "",
        whatsappBridgeEnabled: cfgRes.data?.whatsapp_bridge_enabled !== false,
        schemaReady: true,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function saveWebchatSettingsAction(input: {
  isEnabled: boolean;
  showOnLandingPages?: boolean;
  landingPageSlugs?: string[];
  title: string;
  greeting: string;
  primaryColor: string;
  avatarUrl?: string;
  position: "left" | "right";
  whatsappNumber?: string;
  whatsappBridgeEnabled: boolean;
  allowedOrigins: string[];
}): Promise<ActionResult<{ publicKey: string; landingPageSlugs: string[] }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "channels", "U");

    const parsed = SaveWebchatSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Configuração do chat do site inválida." };
    }

    const db = admin();
    const [existingKeyRes, lpRes] = await Promise.all([
      db
        .from("workspace_public_keys")
        .select("id, public_key")
        .eq("workspace_id", ctx.workspaceId)
        .eq("is_active", true)
        .limit(1)
        .maybeSingle(),
      db.from("cms_sites").select("slug").eq("workspace_id", ctx.workspaceId),
    ]);

    const workspaceSlugs = (lpRes.error ? [] : (lpRes.data ?? [])).map((r) => String(r.slug).toLowerCase());
    const wantLp = parsed.data.isEnabled && parsed.data.showOnLandingPages && workspaceSlugs.length > 0;

    let resolvedSlugs: string[] = [];
    if (wantLp) {
      if (workspaceSlugs.length === 1) {
        resolvedSlugs = [workspaceSlugs[0]];
      } else {
        resolvedSlugs = Array.from(
          new Set(
            parsed.data.landingPageSlugs
              .map((s) => s.trim().toLowerCase())
              .filter((s) => workspaceSlugs.includes(s)),
          ),
        );
        if (resolvedSlugs.length === 0) {
          return {
            ok: false,
            error: "Selecione ao menos uma Landing Page da empresa para exibir o chatbot.",
          };
        }
      }
    }

    const existingKey = existingKeyRes.data;
    let publicKey = existingKey?.public_key ? String(existingKey.public_key) : `pk_${randomBytes(16).toString("hex")}`;
    const nowIso = new Date().toISOString();

    if (existingKey?.id) {
      await db
        .from("workspace_public_keys")
        .update({ allowed_origins: parsed.data.allowedOrigins, updated_at: nowIso })
        .eq("id", existingKey.id)
        .eq("workspace_id", ctx.workspaceId);
    } else {
      const ins = await db
        .from("workspace_public_keys")
        .insert({
          workspace_id: ctx.workspaceId,
          public_key: publicKey,
          allowed_origins: parsed.data.allowedOrigins,
          is_active: true,
        })
        .select("public_key")
        .single();
      if (ins.error) throw ins.error;
      publicKey = String(ins.data.public_key);
    }

    const { error: cfgErr } = await db.from("webchat_configs").upsert(
      {
        workspace_id: ctx.workspaceId,
        is_enabled: parsed.data.isEnabled,
        show_on_landing_pages: wantLp,
        landing_page_slugs: resolvedSlugs,
        title: parsed.data.title,
        greeting: parsed.data.greeting,
        primary_color: parsed.data.primaryColor,
        avatar_url: parsed.data.avatarUrl || null,
        position: parsed.data.position,
        whatsapp_number: parsed.data.whatsappNumber?.replace(/\D/g, "") || null,
        whatsapp_bridge_enabled: parsed.data.whatsappBridgeEnabled,
        updated_at: nowIso,
      },
      { onConflict: "workspace_id" },
    );
    if (cfgErr) throw cfgErr;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "webchat_config",
      entityId: ctx.workspaceId,
      summary: `Webchat do site atualizado (${parsed.data.isEnabled ? "ativo" : "inativo"}${
        wantLp ? ` · LPs: ${resolvedSlugs.join(", ")}` : ""
      })`,
    });

    revalidatePath("/app/agents");
    revalidatePath("/app/settings");
    revalidatePath("/app/templates");
    revalidatePath("/app/inbox");
    revalidatePath("/app/reports");
    for (const slug of workspaceSlugs) {
      revalidatePath(`/lp/${slug}`);
    }
    return { ok: true, data: { publicKey, landingPageSlugs: resolvedSlugs } };
  } catch (err) {
    return fail(err);
  }
}
