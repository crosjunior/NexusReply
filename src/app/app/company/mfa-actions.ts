"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { assertCan, fail, getCrmContext, isAdminUser, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { hasVerifiedTotpFactor } from "@/lib/crm/mfa";
import { invalidateWorkspaceCache } from "@/lib/cache/server-ttl";
import { getFeatureConfig, type WorkspaceFeatureConfig } from "@/lib/workspace/feature-keys";

export interface FilteredAuditLogRow {
  id: string;
  actor_email: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  summary: string | null;
  severity: string;
  source: string;
  created_at: string;
}

/**
 * Liga ou desliga a exigência de MFA (TOTP) para todos os usuários do workspace.
 * Salvaguarda obrigatória: apenas Administrador da empresa pode ligar e somente se ele próprio
 * já tiver ao menos um fator TOTP verificado.
 */
export async function setWorkspaceMfaRequirementAction(
  enabled: boolean,
): Promise<ActionResult<{ mfa_required_roles: boolean }>> {
  try {
    const ctx = await getCrmContext();
    if (!isAdminUser(ctx)) {
      return { ok: false, error: "Apenas Administradores da empresa podem exigir MFA." };
    }

    if (enabled) {
      const supabase = await createClient();
      const { data: factors, error: factorErr } = await supabase.auth.mfa.listFactors();
      if (factorErr || !hasVerifiedTotpFactor(factors)) {
        return {
          ok: false,
          error: "Ative e verifique primeiro o seu próprio autenticador (MFA) em Meu Perfil antes de exigir MFA na empresa.",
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

    currentFeatures.mfa_required_roles = Boolean(enabled);
    const mergedConfig: WorkspaceFeatureConfig = getFeatureConfig({
      feature_config: {
        ...getFeatureConfig(currentSettings),
        mfa_required_profiles: "all",
      },
    });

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
      action: enabled ? "mfa_policy_enabled" : "mfa_policy_disabled",
      entity: "workspace_security",
      entityId: ctx.workspaceId,
      summary: enabled
        ? "Exigência de MFA (TOTP) ativada para todos os membros da empresa"
        : "Exigência de MFA (TOTP) desativada na empresa",
      severity: "warning",
      after: { mfa_required_roles: enabled, mfa_required_profiles: "all" },
    });

    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    return { ok: true, data: { mfa_required_roles: Boolean(enabled) } };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Caminho de recuperação de conta: outro Administrador da empresa remove os fatores MFA
 * de um membro que perdeu o dispositivo autenticador.
 */
export async function resetMemberMfaAction(
  targetUserId: string,
): Promise<ActionResult<{ deletedCount: number }>> {
  try {
    const ctx = await getCrmContext();
    if (!isAdminUser(ctx)) {
      return { ok: false, error: "Apenas Administradores da empresa podem resetar o MFA de um membro." };
    }
    const cleanTargetId = targetUserId.trim();
    if (!cleanTargetId) return { ok: false, error: "Usuário inválido." };
    if (cleanTargetId === ctx.userId) {
      return {
        ok: false,
        error: "Para remover o seu próprio autenticador, utilize o botão Desativar em Meu Perfil.",
      };
    }

    const db = admin();
    const { data: member } = await db
      .from("workspace_members")
      .select("user_id, email, display_name")
      .eq("workspace_id", ctx.workspaceId)
      .eq("user_id", cleanTargetId)
      .maybeSingle();

    if (!member) {
      return { ok: false, error: "Membro não encontrado nesta empresa." };
    }

    const authAdmin = db.auth.admin;
    const { data: listed, error: listErr } = await authAdmin.mfa.listFactors({ userId: cleanTargetId });
    if (listErr) throw listErr;

    const factors = listed?.factors ?? [];
    let deletedCount = 0;
    for (const f of factors) {
      const { error: delErr } = await authAdmin.mfa.deleteFactor({
        id: f.id,
        userId: cleanTargetId,
      });
      if (delErr) throw delErr;
      deletedCount++;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "mfa_reset",
      entity: "workspace_member",
      entityId: cleanTargetId,
      summary: `Fatores MFA resetados para ${member.email || member.display_name || cleanTargetId} (${deletedCount} fator(es))`,
      severity: "warning",
      after: { deletedCount },
    });

    revalidatePath("/app/company");
    return {
      ok: true,
      data: { deletedCount },
      message:
        deletedCount > 0
          ? `${deletedCount} fator(es) MFA removido(s) com sucesso.`
          : "Este usuário não possuía fatores MFA cadastrados.",
    };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Consulta a trilha de auditoria do workspace com filtros por usuário, ação e período.
 */
export async function listAuditLogsFilteredAction(filters: {
  actorEmail?: string;
  action?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  limit?: number;
}): Promise<ActionResult<FilteredAuditLogRow[]>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "audit", "R");

    const db = admin();
    const maxRows = Math.min(500, Math.max(20, Number(filters.limit) || 200));

    let query = db
      .from("audit_logs")
      .select("id, actor_email, action, entity, entity_id, summary, severity, source, created_at")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(maxRows);

    const actor = filters.actorEmail?.trim();
    if (actor) {
      query = query.ilike("actor_email", `%${actor}%`);
    }

    const action = filters.action?.trim();
    if (action) {
      query = query.eq("action", action);
    }

    const dateFrom = filters.dateFrom?.trim();
    if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      query = query.gte("created_at", `${dateFrom}T00:00:00.000Z`);
    }

    const dateTo = filters.dateTo?.trim();
    if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      query = query.lte("created_at", `${dateTo}T23:59:59.999Z`);
    }

    const search = filters.search?.trim();
    if (search) {
      const safe = search.replace(/[,%()]/g, " ").trim();
      if (safe) {
        query = query.or(`summary.ilike.%${safe}%,entity.ilike.%${safe}%,actor_email.ilike.%${safe}%`);
      }
    }

    const { data, error } = await query;
    if (error) throw error;
    return { ok: true, data: (data ?? []) as FilteredAuditLogRow[] };
  } catch (err) {
    return fail(err);
  }
}
