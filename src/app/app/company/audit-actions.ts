"use server";

import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";

/** Registra exportações client-side (CSV/JSON) na trilha de auditoria e bloqueia quem não tem permissão "E". */
export async function logExportAuditAction(input: {
  entity: "companies" | "tickets" | "contacts" | "deals" | "reports" | "audit";
  count: number;
  format?: string;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "exports", "E");
    const fmt = (input.format ?? "CSV").toUpperCase();
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "export",
      entity: input.entity,
      summary: `Exportação ${fmt} de ${Math.max(0, Math.round(input.count))} registro(s) em ${input.entity}`,
      after: { entity: input.entity, count: input.count, format: fmt },
    });
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
