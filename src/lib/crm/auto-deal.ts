import "server-only";
import { admin } from "../supabase/admin";
import { getFeatureConfig, isFeatureEnabled } from "../workspace/feature-keys";
import { ensureCrmDefaults } from "./defaults";

export interface EnsureAutoDealInput {
  workspaceId: string;
  contactId: string;
  conversationId?: string | null;
  channel: "whatsapp" | "instagram" | "site";
  area?: string | null;
  contactName?: string | null;
  settings?: Record<string, unknown> | null;
}

export interface EnsureAutoDealResult {
  created: boolean;
  dealId?: string;
  reason?:
    | "feature_disabled"
    | "area_filtered"
    | "locked"
    | "already_exists"
    | "no_pipeline"
    | "error";
}

function channelDisplayLabel(channel: EnsureAutoDealInput["channel"]): string {
  if (channel === "whatsapp") return "WhatsApp";
  if (channel === "instagram") return "Instagram";
  return "Site";
}

/**
 * Cria automaticamente 1 negócio aberto na primeira etapa do funil configurado
 * para um contato recém-criado por mensagem recebida, com idempotência por lock
 * e checagem de negócio aberto pré-existente.
 * Nunca lança erro para o chamador (falha isolada).
 */
export async function ensureAutoDealForContact(
  input: EnsureAutoDealInput,
): Promise<EnsureAutoDealResult> {
  try {
    if (!isFeatureEnabled(input.settings, "auto_deal_from_conversation")) {
      return { created: false, reason: "feature_disabled" };
    }

    const cfg = getFeatureConfig(input.settings);
    const effectiveArea = (input.area || "commercial").trim().toLowerCase();
    if (!cfg.auto_deal_areas.includes(effectiveArea)) {
      return { created: false, reason: "area_filtered" };
    }

    const db = admin();
    const lockKey = `auto_deal:${input.contactId}`;
    const { data: locked, error: lockErr } = await db.rpc("acquire_lock", {
      lock_key: lockKey,
      ttl_seconds: 30,
    });
    if (lockErr) {
      console.error("[auto-deal] falha ao adquirir lock:", lockErr.message);
      return { created: false, reason: "error" };
    }
    if (!locked) {
      return { created: false, reason: "locked" };
    }

    try {
      const { data: existingDeal } = await db
        .from("deals")
        .select("id")
        .eq("workspace_id", input.workspaceId)
        .eq("contact_id", input.contactId)
        .eq("status", "open")
        .is("deleted_at", null)
        .limit(1)
        .maybeSingle();

      if (existingDeal?.id) {
        return {
          created: false,
          dealId: String(existingDeal.id),
          reason: "already_exists",
        };
      }

      let pipelineId: string | null = null;
      if (cfg.auto_deal_pipeline_id) {
        const { data: chosen } = await db
          .from("pipelines")
          .select("id")
          .eq("id", cfg.auto_deal_pipeline_id)
          .eq("workspace_id", input.workspaceId)
          .eq("archived", false)
          .maybeSingle();
        if (chosen?.id) pipelineId = String(chosen.id);
      }

      if (!pipelineId) {
        const { data: defPipe } = await db
          .from("pipelines")
          .select("id")
          .eq("workspace_id", input.workspaceId)
          .eq("archived", false)
          .order("is_default", { ascending: false })
          .order("position", { ascending: true })
          .limit(1)
          .maybeSingle();

        if (defPipe?.id) {
          pipelineId = String(defPipe.id);
        } else {
          await ensureCrmDefaults(input.workspaceId);
          const { data: seededPipe } = await db
            .from("pipelines")
            .select("id")
            .eq("workspace_id", input.workspaceId)
            .eq("archived", false)
            .order("is_default", { ascending: false })
            .order("position", { ascending: true })
            .limit(1)
            .maybeSingle();
          if (seededPipe?.id) pipelineId = String(seededPipe.id);
        }
      }

      if (!pipelineId) {
        return { created: false, reason: "no_pipeline" };
      }

      const { data: firstStage } = await db
        .from("pipeline_stages")
        .select("id")
        .eq("pipeline_id", pipelineId)
        .eq("workspace_id", input.workspaceId)
        .order("position", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (!firstStage?.id) {
        return { created: false, reason: "no_pipeline" };
      }

      const stageId = String(firstStage.id);
      const label = channelDisplayLabel(input.channel);
      const cleanName = input.contactName?.trim();
      const title = cleanName ? `${cleanName} (${label})` : `Novo lead (${label})`;

      const { data: created, error: insErr } = await db
        .from("deals")
        .insert({
          workspace_id: input.workspaceId,
          pipeline_id: pipelineId,
          stage_id: stageId,
          title,
          value: 0,
          contact_id: input.contactId,
          conversation_id: input.conversationId ?? null,
          source: input.channel,
          status: "open",
        })
        .select("id")
        .single();

      if (insErr || !created?.id) {
        console.error("[auto-deal] falha ao inserir deal:", insErr?.message);
        return { created: false, reason: "error" };
      }

      const dealId = String(created.id);

      await db.from("deal_stage_history").insert({
        workspace_id: input.workspaceId,
        deal_id: dealId,
        to_stage_id: stageId,
        to_value: 0,
        reason: `Card criado automaticamente via ${label}`,
      });

      if (input.conversationId) {
        await db
          .from("conversations")
          .update({ deal_id: dealId })
          .eq("id", input.conversationId)
          .eq("workspace_id", input.workspaceId);
      }

      return { created: true, dealId };
    } finally {
      try {
        await db.rpc("release_lock", { lock_key: lockKey });
      } catch {
        // liberação do lock nunca propaga erro
      }
    }
  } catch (err) {
    console.error("[auto-deal] erro inesperado:", err);
    return { created: false, reason: "error" };
  }
}
