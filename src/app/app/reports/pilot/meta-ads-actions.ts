"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import {
  encryptMetaAdsToken,
  isMissingMetaAdsSchemaError,
  normalizeAdAccountId,
  redactSecret,
  sanitizeConnectionPublic,
  syncMetaAdsForWorkspace,
  type MarketingGoalRow,
  type MetaAdConnectionPublic,
  type SyncWorkspaceResult,
} from "@/lib/marketing/meta-ads";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeTargetInt(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

export async function saveMetaAdsConnectionAction(input: {
  ad_account_id: string;
  account_name?: string;
  access_token?: string;
}): Promise<ActionResult<MetaAdConnectionPublic>> {
  const rawToken = String(input.access_token ?? "").trim();
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "reports", "U");

    const adAccountId = normalizeAdAccountId(input.ad_account_id);
    const accountName = String(input.account_name ?? "").trim().slice(0, 120) || null;
    const db = admin();
    const nowIso = new Date().toISOString();

    let tokenEnc: string | null = null;
    if (rawToken) {
      tokenEnc = encryptMetaAdsToken(rawToken);
    } else {
      const { data: existing, error: exErr } = await db
        .from("meta_ad_connections")
        .select("access_token_enc")
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle();
      if (exErr) {
        if (isMissingMetaAdsSchemaError(exErr)) {
          return {
            ok: false,
            error: "A tabela meta_ad_connections ainda não foi aplicada no banco (migration 0038).",
          };
        }
        throw exErr;
      }
      if (!existing?.access_token_enc) {
        return { ok: false, error: "Informe o token de sistema do Business Manager." };
      }
      tokenEnc = String(existing.access_token_enc);
    }

    const { data, error } = await db
      .from("meta_ad_connections")
      .upsert(
        {
          workspace_id: ctx.workspaceId,
          ad_account_id: adAccountId,
          account_name: accountName,
          access_token_enc: tokenEnc,
          is_active: true,
          last_error: null,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id" },
      )
      .select("id, workspace_id, ad_account_id, account_name, is_active, last_synced_at, last_error, updated_at")
      .single();

    if (error) {
      if (isMissingMetaAdsSchemaError(error)) {
        return {
          ok: false,
          error: "A tabela meta_ad_connections ainda não foi aplicada no banco (migration 0038).",
        };
      }
      throw new Error(redactSecret(error.message, rawToken));
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "meta_ad_connection",
      entityId: String(data.id),
      summary: `Conexão Meta Ads configurada (${adAccountId})`,
      after: { ad_account_id: adAccountId, account_name: accountName, is_active: true },
    });

    revalidatePath("/app/reports/pilot");
    const safeConn = sanitizeConnectionPublic(data);
    return { ok: true, data: safeConn ?? undefined };
  } catch (err) {
    const res = fail(err);
    return { ok: false, error: redactSecret(res.error, rawToken) };
  }
}

export async function disconnectMetaAdsConnectionAction(): Promise<ActionResult<null>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "reports", "U");

    const { error } = await admin()
      .from("meta_ad_connections")
      .delete()
      .eq("workspace_id", ctx.workspaceId);

    if (error) {
      if (isMissingMetaAdsSchemaError(error)) {
        return {
          ok: false,
          error: "A tabela meta_ad_connections ainda não foi aplicada no banco (migration 0038).",
        };
      }
      throw error;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "delete",
      entity: "meta_ad_connection",
      entityId: ctx.workspaceId,
      summary: "Conexão Meta Ads desconectada",
    });

    revalidatePath("/app/reports/pilot");
    return { ok: true, data: null };
  } catch (err) {
    return fail(err);
  }
}

export async function syncMetaAdsNowAction(): Promise<ActionResult<SyncWorkspaceResult>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "reports", "U");

    const result = await syncMetaAdsForWorkspace(ctx.workspaceId);
    if (!result.ok) {
      return {
        ok: false,
        error:
          result.reason === "migration_pending"
            ? "A migration 0038 (Meta Ads) ainda não foi aplicada no banco."
            : result.error || "Não foi possível sincronizar os dados do Meta Ads.",
      };
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "sync",
      entity: "meta_ad_connection",
      entityId: ctx.workspaceId,
      summary: `Sincronização manual Meta Ads concluída (${result.syncedRows} registros)`,
      after: { syncedRows: result.syncedRows, skipped: Boolean(result.skipped) },
    });

    revalidatePath("/app/reports/pilot");
    return { ok: true, data: result };
  } catch (err) {
    return fail(err);
  }
}

export async function saveMarketingGoalsAction(input: {
  period_start: string;
  period_end: string;
  target_leads?: number | null;
  target_qualified?: number | null;
  target_meetings?: number | null;
  target_won?: number | null;
}): Promise<ActionResult<MarketingGoalRow>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "reports", "U");

    const periodStart = String(input.period_start || "").trim();
    const periodEnd = String(input.period_end || "").trim();
    if (!DATE_RE.test(periodStart) || !DATE_RE.test(periodEnd)) {
      return { ok: false, error: "Informe datas válidas para o período (AAAA-MM-DD)." };
    }
    if (periodStart > periodEnd) {
      return { ok: false, error: "A data inicial do período deve ser anterior ou igual à final." };
    }

    const row = {
      workspace_id: ctx.workspaceId,
      period_start: periodStart,
      period_end: periodEnd,
      target_leads: sanitizeTargetInt(input.target_leads),
      target_qualified: sanitizeTargetInt(input.target_qualified),
      target_meetings: sanitizeTargetInt(input.target_meetings),
      target_won: sanitizeTargetInt(input.target_won),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await admin()
      .from("marketing_goals")
      .upsert(row, { onConflict: "workspace_id,period_start,period_end" })
      .select("id, workspace_id, period_start, period_end, target_leads, target_qualified, target_meetings, target_won, updated_at")
      .single();

    if (error) {
      if (isMissingMetaAdsSchemaError(error)) {
        return {
          ok: false,
          error: "A tabela marketing_goals ainda não foi aplicada no banco (migration 0038).",
        };
      }
      throw error;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "marketing_goals",
      entityId: String(data.id),
      summary: `Metas de marketing salvas (${periodStart} a ${periodEnd})`,
      after: row,
    });

    revalidatePath("/app/reports/pilot");
    return { ok: true, data: data as MarketingGoalRow };
  } catch (err) {
    return fail(err);
  }
}
