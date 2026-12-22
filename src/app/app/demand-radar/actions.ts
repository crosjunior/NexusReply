"use server";

import { revalidatePath } from "next/cache";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import {
  appendDemandHistory,
  generateAiImprovementSuggestion,
  getDemandRadarItemDetail,
  type DemandRadarRow,
} from "@/lib/security/demand-radar";

async function resolveActorInfo(ctx: { userId: string; userEmail: string; workspaceId: string }) {
  try {
    const db = admin();
    const { data: prof } = await db
      .from("user_profiles")
      .select("full_name")
      .eq("user_id", ctx.userId)
      .maybeSingle();
    const name =
      (typeof prof?.full_name === "string" && prof.full_name.trim()) ||
      ctx.userEmail.split("@")[0] ||
      "Usuário";
    return { name, email: ctx.userEmail || null };
  } catch {
    return { name: ctx.userEmail.split("@")[0] || "Usuário", email: ctx.userEmail || null };
  }
}

export async function getDemandDetailAction(
  id: string,
): Promise<{ ok: true; item: DemandRadarRow } | { ok: false; error: string }> {
  try {
    const ctx = await getCrmContext();
    const scopeIds =
      ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
    const item = await getDemandRadarItemDetail(scopeIds, id);
    if (!item) return { ok: false, error: "Item não encontrado no Radar de Melhorias." };
    return { ok: true, item };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao carregar detalhes do item.",
    };
  }
}

export async function generateDemandAiSuggestionAction(
  id: string,
  forceRefresh = false,
): Promise<{ ok: true; suggestion: string; item: DemandRadarRow } | { ok: false; error: string }> {
  try {
    const ctx = await getCrmContext();
    const scopeIds =
      ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];

    const existing = await getDemandRadarItemDetail(scopeIds, id);
    if (!existing) return { ok: false, error: "Item não encontrado." };

    if (existing.ai_suggestion && !forceRefresh) {
      return { ok: true, suggestion: existing.ai_suggestion, item: existing };
    }

    const targetWsId = existing.workspace_id || ctx.workspaceId;
    const suggestion = await generateAiImprovementSuggestion({
      workspaceId: targetWsId,
      question: existing.question,
      missingItem: existing.missing_item,
      intent: existing.intent,
      channel: existing.channel,
      agentReply: existing.agent_reply,
    });

    const nowIso = new Date().toISOString();
    const db = admin();
    await db
      .from("unanswered_demands")
      .update({
        ai_suggestion: suggestion,
        ai_suggestion_generated_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", id)
      .in("workspace_id", scopeIds);

    const actor = await resolveActorInfo(ctx);
    await appendDemandHistory({
      workspaceId: targetWsId,
      demandId: id,
      action: "ai_suggestion_generated",
      aiSuggestion: suggestion,
      actorUserId: ctx.userId,
      actorName: actor.name,
      actorEmail: actor.email,
    });

    const refreshed = (await getDemandRadarItemDetail(scopeIds, id)) ?? {
      ...existing,
      ai_suggestion: suggestion,
      ai_suggestion_generated_at: nowIso,
    };

    revalidatePath("/app");
    return { ok: true, suggestion, item: refreshed };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao gerar sugestão da IA.",
    };
  }
}

export async function authorizeDemandAiSuggestionAction(
  id: string,
  authorized: boolean,
): Promise<{ ok: true; item: DemandRadarRow } | { ok: false; error: string }> {
  try {
    const ctx = await getCrmContext();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Seu perfil permite apenas visualização nesta empresa." };
    }

    const scopeIds =
      ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
    const existing = await getDemandRadarItemDetail(scopeIds, id);
    if (!existing) return { ok: false, error: "Item não encontrado." };

    const actor = await resolveActorInfo(ctx);
    const nowIso = new Date().toISOString();
    const db = admin();

    const { error } = await db
      .from("unanswered_demands")
      .update({
        ai_suggestion_authorized: authorized,
        ai_suggestion_authorized_by: ctx.userId,
        ai_suggestion_authorized_by_name: actor.name,
        ai_suggestion_authorized_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", id)
      .in("workspace_id", scopeIds);

    if (error) return { ok: false, error: error.message };

    await appendDemandHistory({
      workspaceId: existing.workspace_id || ctx.workspaceId,
      demandId: id,
      action: authorized ? "ai_suggestion_authorized" : "ai_suggestion_rejected",
      aiSuggestion: existing.ai_suggestion,
      aiSuggestionAuthorized: authorized,
      actorUserId: ctx.userId,
      actorName: actor.name,
      actorEmail: actor.email,
    });

    const refreshed = (await getDemandRadarItemDetail(scopeIds, id)) ?? {
      ...existing,
      ai_suggestion_authorized: authorized,
      ai_suggestion_authorized_by_name: actor.name,
      ai_suggestion_authorized_at: nowIso,
    };

    revalidatePath("/app");
    return { ok: true, item: refreshed };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao registrar autorização da sugestão IA.",
    };
  }
}

export async function resolveDemandWithNoteAction(input: {
  id: string;
  resolutionNote: string;
  aiSuggestionAuthorized?: boolean | null;
  aiSuggestion?: string | null;
}): Promise<{ ok: true; item: DemandRadarRow } | { ok: false; error: string }> {
  try {
    const ctx = await getCrmContext();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Seu perfil permite apenas visualização nesta empresa." };
    }

    const note = input.resolutionNote?.trim();
    if (!note || note.length < 3) {
      return {
        ok: false,
        error: "Informe como o item foi resolvido ou como será resolvido.",
      };
    }

    const scopeIds =
      ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
    const existing = await getDemandRadarItemDetail(scopeIds, input.id);
    if (!existing) return { ok: false, error: "Item não encontrado." };

    const actor = await resolveActorInfo(ctx);
    const nowIso = new Date().toISOString();
    const db = admin();

    const suggestionToSave = input.aiSuggestion?.trim() || existing.ai_suggestion || null;
    const authValue =
      typeof input.aiSuggestionAuthorized === "boolean"
        ? input.aiSuggestionAuthorized
        : existing.ai_suggestion_authorized;

    const updatePayload: Record<string, unknown> = {
      status: "resolved",
      resolution_note: note,
      resolved_at: nowIso,
      resolved_by: ctx.userId,
      resolved_by_name: actor.name,
      updated_at: nowIso,
    };

    if (suggestionToSave) {
      updatePayload.ai_suggestion = suggestionToSave;
      if (!existing.ai_suggestion_generated_at) {
        updatePayload.ai_suggestion_generated_at = nowIso;
      }
    }

    if (typeof input.aiSuggestionAuthorized === "boolean") {
      updatePayload.ai_suggestion_authorized = input.aiSuggestionAuthorized;
      updatePayload.ai_suggestion_authorized_by = ctx.userId;
      updatePayload.ai_suggestion_authorized_by_name = actor.name;
      updatePayload.ai_suggestion_authorized_at = nowIso;
    }

    const { error } = await db
      .from("unanswered_demands")
      .update(updatePayload)
      .eq("id", input.id)
      .in("workspace_id", scopeIds);

    if (error) {
      // Fallback caso colunas novas da migration 0064 ainda não estejam aplicadas
      if (/column .* does not exist|schema cache/i.test(error.message ?? "")) {
        const fb = await db
          .from("unanswered_demands")
          .update({ status: "resolved" })
          .eq("id", input.id)
          .in("workspace_id", scopeIds);
        if (fb.error) return { ok: false, error: fb.error.message };
      } else {
        return { ok: false, error: error.message };
      }
    }

    await appendDemandHistory({
      workspaceId: existing.workspace_id || ctx.workspaceId,
      demandId: input.id,
      action: "resolved",
      resolutionNote: note,
      aiSuggestion: suggestionToSave,
      aiSuggestionAuthorized: authValue,
      targetType: "manual",
      actorUserId: ctx.userId,
      actorName: actor.name,
      actorEmail: actor.email,
    });

    const refreshed = (await getDemandRadarItemDetail(scopeIds, input.id)) ?? {
      ...existing,
      status: "resolved" as const,
      resolution_note: note,
      resolved_at: nowIso,
      resolved_by_name: actor.name,
      ai_suggestion: suggestionToSave,
      ai_suggestion_authorized: authValue,
    };

    revalidatePath("/app");
    return { ok: true, item: refreshed };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao resolver melhoria.",
    };
  }
}

export async function addDemandSolutionNoteAction(input: {
  id: string;
  resolutionNote: string;
}): Promise<{ ok: true; item: DemandRadarRow } | { ok: false; error: string }> {
  try {
    const ctx = await getCrmContext();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Seu perfil permite apenas visualização nesta empresa." };
    }

    const note = input.resolutionNote?.trim();
    if (!note || note.length < 3) {
      return { ok: false, error: "Digite uma atualização válida para o histórico." };
    }

    const scopeIds =
      ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
    const existing = await getDemandRadarItemDetail(scopeIds, input.id);
    if (!existing) return { ok: false, error: "Item não encontrado." };

    const actor = await resolveActorInfo(ctx);
    const nowIso = new Date().toISOString();
    const db = admin();

    await db
      .from("unanswered_demands")
      .update({ resolution_note: note, updated_at: nowIso })
      .eq("id", input.id)
      .in("workspace_id", scopeIds);

    await appendDemandHistory({
      workspaceId: existing.workspace_id || ctx.workspaceId,
      demandId: input.id,
      action: "note_added",
      resolutionNote: note,
      aiSuggestion: existing.ai_suggestion,
      aiSuggestionAuthorized: existing.ai_suggestion_authorized,
      actorUserId: ctx.userId,
      actorName: actor.name,
      actorEmail: actor.email,
    });

    const refreshed = (await getDemandRadarItemDetail(scopeIds, input.id)) ?? existing;
    revalidatePath("/app");
    return { ok: true, item: refreshed };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao registrar nota no histórico.",
    };
  }
}

export async function updateDemandStatusAction(
  id: string,
  status: "open" | "resolved" | "ignored",
  note?: string,
): Promise<{ ok: boolean; error?: string; item?: DemandRadarRow }> {
  try {
    const ctx = await getCrmContext();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Seu perfil permite apenas visualização nesta empresa." };
    }

    const scopeIds =
      ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
    const existing = await getDemandRadarItemDetail(scopeIds, id);
    if (!existing) return { ok: false, error: "Item não encontrado." };

    const actor = await resolveActorInfo(ctx);
    const nowIso = new Date().toISOString();
    const db = admin();

    const updateFields: Record<string, unknown> = {
      status,
      updated_at: nowIso,
      ...(status === "resolved"
        ? {
            resolved_at: nowIso,
            resolved_by: ctx.userId,
            resolved_by_name: actor.name,
            ...(note?.trim() ? { resolution_note: note.trim() } : {}),
          }
        : {}),
    };

    const { error } = await db
      .from("unanswered_demands")
      .update(updateFields)
      .eq("id", id)
      .in("workspace_id", scopeIds);

    if (error) {
      if (/column .* does not exist|schema cache/i.test(error.message ?? "")) {
        const fb = await db
          .from("unanswered_demands")
          .update({ status })
          .eq("id", id)
          .in("workspace_id", scopeIds);
        if (fb.error) return { ok: false, error: fb.error.message };
      } else {
        return { ok: false, error: error.message };
      }
    }

    await appendDemandHistory({
      workspaceId: existing.workspace_id || ctx.workspaceId,
      demandId: id,
      action: status === "open" ? "reopened" : status === "resolved" ? "resolved" : "ignored",
      resolutionNote: note?.trim() || null,
      aiSuggestion: existing.ai_suggestion,
      aiSuggestionAuthorized: existing.ai_suggestion_authorized,
      actorUserId: ctx.userId,
      actorName: actor.name,
      actorEmail: actor.email,
    });

    const refreshed = await getDemandRadarItemDetail(scopeIds, id);
    revalidatePath("/app");
    return { ok: true, item: refreshed ?? undefined };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao atualizar melhoria.",
    };
  }
}
