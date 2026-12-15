"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";

export interface WebchatAdminState {
  publicKey: string | null;
  allowedOrigins: string[];
  isEnabled: boolean;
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

    const [keyRes, cfgRes] = await Promise.all([
      db
        .from("workspace_public_keys")
        .select("public_key, allowed_origins, is_active")
        .eq("workspace_id", ctx.workspaceId)
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      db.from("webchat_configs").select("*").eq("workspace_id", ctx.workspaceId).maybeSingle(),
    ]);

    if (keyRes.error || cfgRes.error) {
      return {
        ok: true,
        data: {
          publicKey: null,
          allowedOrigins: [],
          isEnabled: false,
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

    return {
      ok: true,
      data: {
        publicKey: (keyRes.data?.public_key as string | null) ?? null,
        allowedOrigins: ((keyRes.data?.allowed_origins as string[] | null) ?? []),
        isEnabled: Boolean(cfgRes.data?.is_enabled),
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
  title: string;
  greeting: string;
  primaryColor: string;
  avatarUrl?: string;
  position: "left" | "right";
  whatsappNumber?: string;
  whatsappBridgeEnabled: boolean;
  allowedOrigins: string[];
}): Promise<ActionResult<{ publicKey: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "channels", "U");

    const parsed = SaveWebchatSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Configuração do chat do site inválida." };
    }

    const db = admin();
    const { data: existingKey } = await db
      .from("workspace_public_keys")
      .select("id, public_key")
      .eq("workspace_id", ctx.workspaceId)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();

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
      summary: `Webchat do site atualizado (${parsed.data.isEnabled ? "ativo" : "inativo"})`,
    });

    revalidatePath("/app/settings");
    revalidatePath("/app/templates");
    revalidatePath("/app/inbox");
    revalidatePath("/app/reports");
    return { ok: true, data: { publicKey } };
  } catch (err) {
    return fail(err);
  }
}
