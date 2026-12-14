"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { sanitizePilotGoals, type PilotConfig, type PilotGoals } from "@/lib/crm/pilot-kpis";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function savePilotConfigAction(input: {
  pilot_start_date: string;
  goals: PilotGoals;
}): Promise<ActionResult<PilotConfig>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "reports", "U");

    const startDate = String(input.pilot_start_date || "").trim();
    if (!DATE_RE.test(startDate) || Number.isNaN(Date.parse(`${startDate}T00:00:00Z`))) {
      return { ok: false, error: "Informe uma data de início válida (AAAA-MM-DD)." };
    }

    const goals = sanitizePilotGoals(input.goals);
    const nowIso = new Date().toISOString();

    const { data, error } = await admin()
      .from("pilot_configs")
      .upsert(
        {
          workspace_id: ctx.workspaceId,
          pilot_start_date: startDate,
          goals,
          updated_by: ctx.userId,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id" },
      )
      .select("workspace_id, pilot_start_date, goals, updated_at")
      .single();

    if (error) {
      if (/pilot_configs/i.test(error.message ?? "") && /does not exist|schema cache/i.test(error.message ?? "")) {
        return {
          ok: false,
          error: "A tabela pilot_configs ainda não foi aplicada no banco (migration 0034).",
        };
      }
      throw error;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "pilot_config",
      entityId: ctx.workspaceId,
      summary: `Configuração do piloto atualizada (início: ${startDate})`,
      after: { pilot_start_date: startDate, goals },
    });

    revalidatePath("/app/reports/pilot");
    return {
      ok: true,
      data: {
        workspace_id: ctx.workspaceId,
        pilot_start_date: String(data.pilot_start_date).slice(0, 10),
        goals: sanitizePilotGoals(data.goals),
        updated_at: (data.updated_at as string | null) ?? nowIso,
      },
    };
  } catch (err) {
    return fail(err);
  }
}
