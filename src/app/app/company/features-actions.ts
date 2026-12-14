"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { assertCan, fail, getCrmContext, isAdminUser, type ActionResult } from "@/lib/crm/context";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import { logAudit } from "@/lib/crm/audit";
import { invalidateWorkspaceCache } from "@/lib/cache/server-ttl";
import {
  WORKSPACE_FEATURE_MAP,
  getFeatureConfig,
  isWorkspaceFeatureKey,
  type WorkspaceFeatureConfig,
  type WorkspaceFeatureKey,
} from "@/lib/workspace/feature-keys";

const FeatureConfigPatchSchema = z
  .object({
    auto_deal_pipeline_id: z.string().uuid().nullable().optional(),
    auto_deal_areas: z.array(z.enum(["commercial", "relationship", "public"])).min(1).optional(),
    bot_pause_hours: z.number().int().min(1).max(720).optional(),
    optout_keywords: z.array(z.string().trim().min(2).max(80)).min(1).max(30).optional(),
    message_batching_delay_sec: z.number().int().min(1).max(60).optional(),
    message_batching_max_sec: z.number().int().min(1).max(300).optional(),
    transcription_provider: z.enum(["gemini", "openai"]).optional(),
    mfa_required_profiles: z.enum(["all", "admins_and_managers"]).optional(),
    no_reply_radar_minutes: z.number().int().min(5).max(1440).optional(),
    no_reply_radar_max_alerts: z.number().int().min(1).max(10).optional(),
    proactive_dry_run: z.boolean().optional(),
    proactive_enforce_allowlist: z.boolean().optional(),
    proactive_max_per_hour: z.number().int().min(1).max(500).optional(),
    proactive_quiet_start: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    proactive_quiet_end: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  })
  .strict();

const SaveFeaturesInputSchema = z.object({
  features: z.record(z.string(), z.boolean()).superRefine((obj, ctx) => {
    for (const key of Object.keys(obj)) {
      if (!isWorkspaceFeatureKey(key)) {
        ctx.addIssue({
          code: "custom",
          message: `Recurso desconhecido: ${key}`,
          path: [key],
        });
        continue;
      }
      if (!WORKSPACE_FEATURE_MAP[key].available) {
        ctx.addIssue({
          code: "custom",
          message: `O recurso "${WORKSPACE_FEATURE_MAP[key].label}" ainda não está disponível para ativação.`,
          path: [key],
        });
      }
    }
  }),
  feature_config: FeatureConfigPatchSchema.optional(),
});

export interface SaveWorkspaceFeaturesInput {
  features: Partial<Record<WorkspaceFeatureKey, boolean>>;
  feature_config?: Partial<WorkspaceFeatureConfig>;
}

/**
 * Atualiza chaves de recursos (`workspaces.settings.features` e `feature_config`)
 * preservando todas as demais configurações da empresa (horário comercial, roteamento, etc.).
 */
export async function saveWorkspaceFeaturesAction(
  input: SaveWorkspaceFeaturesInput,
): Promise<ActionResult<{ features: Record<string, boolean>; feature_config: WorkspaceFeatureConfig }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "company_profile", "U");

    const parsed = SaveFeaturesInputSchema.safeParse(input);
    if (!parsed.success) {
      const firstMsg = parsed.error.issues[0]?.message || "Configuração de recursos inválida.";
      return { ok: false, error: firstMsg };
    }

    const submittedFeatures = parsed.data.features as Partial<Record<WorkspaceFeatureKey, boolean>>;
    for (const key of Object.keys(submittedFeatures) as WorkspaceFeatureKey[]) {
      if (WORKSPACE_FEATURE_MAP[key].adminOnly && !isAdminUser(ctx)) {
        return { ok: false, error: "Apenas administradores da empresa podem alterar esta configuração." };
      }
    }

    // Salvaguarda P6: exigir MFA para a empresa exige que o próprio usuário tenha fator TOTP verificado.
    if (submittedFeatures.mfa_required_roles === true) {
      const supabase = await createClient();
      const { data: factors, error: factorErr } = await supabase.auth.mfa.listFactors();
      const hasVerifiedTotp = !factorErr && Array.isArray(factors?.totp) && factors.totp.length > 0;
      if (!hasVerifiedTotp) {
        return {
          ok: false,
          error: "Para exigir MFA na empresa, ative e verifique primeiro o seu próprio fator TOTP em Meu Perfil.",
        };
      }
    }

    const db = admin();
    const { data: ws, error: readErr } = await db
      .from("workspaces")
      .select("settings")
      .eq("id", ctx.workspaceId)
      .maybeSingle();
    if (readErr) throw readErr;

    const currentSettings =
      ws?.settings && typeof ws.settings === "object" && !Array.isArray(ws.settings)
        ? (ws.settings as Record<string, unknown>)
        : {};
    const currentFeatures =
      currentSettings.features && typeof currentSettings.features === "object" && !Array.isArray(currentSettings.features)
        ? { ...(currentSettings.features as Record<string, boolean>) }
        : {};

    for (const [key, value] of Object.entries(submittedFeatures)) {
      if (isWorkspaceFeatureKey(key) && WORKSPACE_FEATURE_MAP[key].available && typeof value === "boolean") {
        currentFeatures[key] = value;
      }
    }

    const currentConfig = getFeatureConfig(currentSettings);
    const mergedConfig: WorkspaceFeatureConfig = parsed.data.feature_config
      ? getFeatureConfig({ feature_config: { ...currentConfig, ...parsed.data.feature_config } })
      : currentConfig;

    const nextSettings: Record<string, unknown> = {
      ...currentSettings,
      features: currentFeatures,
      feature_config: mergedConfig,
    };

    const { error: upErr } = await db
      .from("workspaces")
      .update({ settings: nextSettings, updated_at: new Date().toISOString() })
      .eq("id", ctx.workspaceId);
    if (upErr) throw upErr;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "workspace_features",
      entityId: ctx.workspaceId,
      summary: `Recursos da empresa atualizados (${Object.keys(submittedFeatures).join(", ") || "configuração"})`,
      after: { features: currentFeatures, feature_config: mergedConfig },
    });

    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/company");
    revalidatePath("/app/settings");

    return { ok: true, data: { features: currentFeatures, feature_config: mergedConfig } };
  } catch (err) {
    return fail(err);
  }
}

export interface FeaturePipelineOption {
  id: string;
  name: string;
  is_default: boolean;
}

/** Lista os funis ativos do workspace para configuração de recursos (ex.: P2). */
export async function listWorkspacePipelinesForFeaturesAction(): Promise<
  ActionResult<FeaturePipelineOption[]>
> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "company_profile", "R");
    await ensureCrmDefaults(ctx.workspaceId);

    const { data, error } = await admin()
      .from("pipelines")
      .select("id, name, is_default")
      .eq("workspace_id", ctx.workspaceId)
      .eq("archived", false)
      .order("is_default", { ascending: false })
      .order("position", { ascending: true });

    if (error) throw error;
    return {
      ok: true,
      data: (data ?? []).map((p) => ({
        id: String(p.id),
        name: String(p.name),
        is_default: Boolean(p.is_default),
      })),
    };
  } catch (err) {
    return fail(err);
  }
}
