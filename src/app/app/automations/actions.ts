"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import {
  ACTION_TYPES,
  allConditionsMatch,
  isSafeWebhookUrl,
  planActions,
  TRIGGERS,
  type AutomationAction,
  type Condition,
  type TriggerType,
} from "@/lib/crm/automation";

export interface AutomationInput {
  id?: string;
  name: string;
  description?: string;
  trigger_type: TriggerType;
  conditions: Condition[];
  actions: AutomationAction[];
  status: "active" | "paused" | "draft";
}

export async function saveAutomation(input: AutomationInput): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "automations", input.id ? "U" : "C");
    if (input.status === "active") assertCan(ctx, "automations", "P");
    if (!input.name?.trim()) return { ok: false, error: "Dê um nome à automação." };
    if (!TRIGGERS.some((t) => t.key === input.trigger_type)) return { ok: false, error: "Gatilho inválido." };
    if (!input.actions?.length) return { ok: false, error: "Adicione ao menos uma ação." };
    for (const a of input.actions) {
      if (!ACTION_TYPES.some((t) => t.key === a.type)) return { ok: false, error: `Ação inválida: ${a.type}` };
      if (a.type === "webhook" && !isSafeWebhookUrl(a.params?.url ?? "")) return { ok: false, error: "Webhook deve usar URL https pública." };
    }
    const db = admin();
    const payload = {
      workspace_id: ctx.workspaceId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      trigger_type: input.trigger_type,
      conditions: (input.conditions ?? []).filter((c) => c.field?.trim()),
      actions: input.actions,
      status: input.status,
      updated_at: new Date().toISOString(),
    };
    if (input.id) {
      const { data: before } = await db.from("automations").select("version").eq("id", input.id).eq("workspace_id", ctx.workspaceId).maybeSingle();
      await db.from("automations").update({ ...payload, version: (Number(before?.version) || 1) + 1 }).eq("id", input.id).eq("workspace_id", ctx.workspaceId);
      await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "update", entity: "automation", entityId: input.id, summary: `Automação "${payload.name}" atualizada (v${(Number(before?.version) || 1) + 1})`, after: payload });
      revalidatePath("/app/automations");
      return { ok: true, data: { id: input.id } };
    }
    const { data, error } = await db.from("automations").insert({ ...payload, created_by: ctx.userId }).select("id").single();
    if (error) throw error;
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "create", entity: "automation", entityId: data.id, summary: `Automação "${payload.name}" criada`, after: payload });
    revalidatePath("/app/automations");
    return { ok: true, data: { id: data.id } };
  } catch (err) {
    return fail(err);
  }
}

export async function setAutomationStatus(id: string, status: "active" | "paused"): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "automations", status === "active" ? "P" : "U");
    await admin().from("automations").update({ status, updated_at: new Date().toISOString() }).eq("id", id).eq("workspace_id", ctx.workspaceId);
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: status === "active" ? "activate" : "pause", entity: "automation", entityId: id, summary: status === "active" ? "Automação ativada" : "Automação pausada (kill switch)" });
    revalidatePath("/app/automations");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteAutomation(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "automations", "D");
    await admin().from("automations").delete().eq("id", id).eq("workspace_id", ctx.workspaceId);
    revalidatePath("/app/automations");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Dry-run (PRD §15.4): avalia condições e planeja ações sobre o registro mais recente, sem executar. */
export async function dryRunAutomation(input: AutomationInput): Promise<ActionResult<{ matched: boolean; sample: string; steps: string[] }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "automations", "R");
    const trigger = TRIGGERS.find((t) => t.key === input.trigger_type);
    if (!trigger) return { ok: false, error: "Gatilho inválido." };
    const db = admin();
    const table = trigger.entity === "deal" ? "deals" : trigger.entity === "ticket" ? "tickets" : trigger.entity === "conversation" ? "conversations" : "contacts";
    const { data: sample } = await db.from(table).select("*").eq("workspace_id", ctx.workspaceId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!sample) return { ok: true, data: { matched: false, sample: `Nenhum registro de ${trigger.entity} para simular.`, steps: [] } };
    const matched = allConditionsMatch(input.conditions ?? [], sample);
    const steps = planActions({ actions: input.actions }, sample).map((s) => s.description);
    const label = (sample.subject || sample.title || sample.name || sample.id) as string;
    await db.from("automation_runs").insert({
      workspace_id: ctx.workspaceId,
      automation_id: input.id ?? null,
      trigger_type: input.trigger_type,
      entity_type: trigger.entity,
      entity_id: sample.id,
      status: "dry_run",
      steps: steps.map((s) => ({ description: s, ok: matched })),
    });
    return { ok: true, data: { matched, sample: `${trigger.entity}: ${label}`, steps } };
  } catch (err) {
    return fail(err);
  }
}
