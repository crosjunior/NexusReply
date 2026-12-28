"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit, notify } from "@/lib/crm/audit";
import { runAutomations } from "@/lib/crm/automation-runner";
import { PIPELINE_TEMPLATES, validateStageTransition, type StageLike } from "@/lib/crm/pipelines";
import { createPipelineFromTemplate } from "@/lib/crm/defaults";

function revalidateDeals(id?: string) {
  revalidatePath("/app/deals");
  if (id) revalidatePath(`/app/deals/${id}`);
  revalidatePath("/app");
}

export interface DealInput {
  id?: string;
  title: string;
  pipeline_id: string;
  stage_id?: string;
  value?: number;
  recurring_value?: number;
  probability?: number | null;
  contact_id?: string | null;
  company_id?: string | null;
  owner_user_id?: string | null;
  expected_close_date?: string | null;
  source?: string | null;
  competitor?: string | null;
  notes?: string | null;
  conversation_id?: string | null;
}

export async function saveDeal(input: DealInput): Promise<ActionResult<{ id: string; stage_id?: string }>> {
  let ctxRef: Awaited<ReturnType<typeof getCrmContext>> | null = null;
  try {
    const ctx = await getCrmContext();
    ctxRef = ctx;
    assertCan(ctx, "deals", input.id ? "U" : "C");
    if (!input.title?.trim()) return { ok: false, error: "Informe o título do negócio." };
    const db = admin();

    const { data: stages } = await db
      .from("pipeline_stages")
      .select("id, position")
      .eq("pipeline_id", input.pipeline_id)
      .eq("workspace_id", ctx.workspaceId)
      .order("position");
    if (!stages?.length) return { ok: false, error: "Funil sem etapas configuradas." };

    const base = {
      workspace_id: ctx.workspaceId,
      title: input.title.trim(),
      pipeline_id: input.pipeline_id,
      value: Math.max(0, Number(input.value) || 0),
      recurring_value: Math.max(0, Number(input.recurring_value) || 0),
      probability: input.probability === null || input.probability === undefined || Number.isNaN(Number(input.probability)) ? null : Math.max(0, Math.min(100, Number(input.probability))),
      contact_id: input.contact_id || null,
      company_id: input.company_id || null,
      owner_user_id: input.owner_user_id || ctx.userId,
      expected_close_date: input.expected_close_date || null,
      source: input.source?.trim() || null,
      competitor: input.competitor?.trim() || null,
      notes: input.notes?.trim() || null,
      updated_at: new Date().toISOString(),
    };

    if (input.id) {
      const { data: before } = await db.from("deals").select("value, probability, expected_close_date").eq("id", input.id).eq("workspace_id", ctx.workspaceId).maybeSingle();
      const { error } = await db.from("deals").update(base).eq("id", input.id).eq("workspace_id", ctx.workspaceId);
      if (error) throw error;
      // histórico de valor/probabilidade (PRD §8.5)
      if (before && (Number(before.value) !== base.value || before.probability !== base.probability)) {
        await db.from("deal_stage_history").insert({
          workspace_id: ctx.workspaceId,
          deal_id: input.id,
          from_value: before.value,
          to_value: base.value,
          reason: `Valor/probabilidade alterados (prob.: ${before.probability ?? "etapa"} → ${base.probability ?? "etapa"})`,
          changed_by: ctx.userId,
        });
      }
      await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "update", entity: "deal", entityId: input.id, summary: `Negócio ${base.title} atualizado`, before, after: base });
      revalidateDeals(input.id);
      return { ok: true, data: { id: input.id } };
    }

    const stageId = input.stage_id && stages.some((s) => s.id === input.stage_id) ? input.stage_id : stages[0].id;
    const { data, error } = await db
      .from("deals")
      .insert({ ...base, stage_id: stageId, conversation_id: input.conversation_id || null })
      .select("*")
      .single();
    if (error) throw error;

    await db.from("deal_stage_history").insert({ workspace_id: ctx.workspaceId, deal_id: data.id, to_stage_id: stageId, to_value: base.value, reason: "Negócio criado", changed_by: ctx.userId });
    if (input.conversation_id) {
      await db.from("conversations").update({ deal_id: data.id }).eq("id", input.conversation_id).eq("workspace_id", ctx.workspaceId);
    }
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "create", entity: "deal", entityId: data.id, summary: `Negócio ${base.title} criado` });
    await runAutomations(ctx.workspaceId, "deal_created", data, { entityType: "deal", entityId: data.id });
    revalidateDeals();
    return { ok: true, data: { id: data.id, stage_id: stageId } };
  } catch (err) {
    return fail(err, {
      codigo: input.id ? "[CRM:DEAL_UPDATE]" : "[CRM:DEAL_CREATE]",
      workspaceId: ctxRef?.workspaceId,
      workspaceName: ctxRef?.workspaceName,
      userId: ctxRef?.userId,
      userEmail: ctxRef?.userEmail,
      forensic: {
        feature: "deals.saveDeal",
        screen: input.id ? `/app/deals/${input.id}` : "/app/deals",
        actionTrigger: input.id ? "Salvar negócio" : "Criar negócio",
        collections: ["deals", "pipeline_stages", "deal_stage_history", "conversations", "audit_logs"],
        screenData: { dealId: input.id ?? null, pipelineId: input.pipeline_id, title: input.title },
      },
    });
  }
}

/** Move o negócio aplicando os guardrails da etapa (campos obrigatórios, motivo de perda/retrocesso). */
export async function moveDealStage(input: { dealId: string; toStageId: string; reason?: string; lostReason?: string; competitor?: string }): Promise<ActionResult> {
  let ctxRef: Awaited<ReturnType<typeof getCrmContext>> | null = null;
  try {
    const ctx = await getCrmContext();
    ctxRef = ctx;
    assertCan(ctx, "deals", "U");
    const db = admin();
    const { data: deal } = await db.from("deals").select("*").eq("id", input.dealId).eq("workspace_id", ctx.workspaceId).maybeSingle();
    if (!deal) return { ok: false, error: "Negócio não encontrado." };
    if (deal.stage_id === input.toStageId) return { ok: true };

    const { data: stages } = await db
      .from("pipeline_stages")
      .select("id, name, position, probability, max_days, required_fields, is_won, is_lost, requires_approval")
      .eq("pipeline_id", deal.pipeline_id)
      .eq("workspace_id", ctx.workspaceId);
    const from = (stages ?? []).find((s) => s.id === deal.stage_id) as StageLike | undefined;
    const to = (stages ?? []).find((s) => s.id === input.toStageId) as (StageLike & { requires_approval: boolean }) | undefined;
    if (!to) return { ok: false, error: "Etapa de destino inválida para este funil." };
    if (to.requires_approval && !ctx.can("deals", "P") && !ctx.can("pipelines", "A")) {
      return { ok: false, error: `A etapa "${to.name}" exige aprovação de um gestor.` };
    }

    const v = validateStageTransition(deal, from ?? null, to, { reason: input.reason, lostReason: input.lostReason });
    if (!v.ok) return { ok: false, error: v.error };

    const now = new Date().toISOString();
    const status = to.is_won ? "won" : to.is_lost ? "lost" : "open";
    const patch: Record<string, unknown> = { stage_id: to.id, stage_entered_at: now, status, updated_at: now };
    if (status !== "open") patch.closed_at = now;
    else patch.closed_at = null;
    if (to.is_lost) {
      patch.lost_reason = input.lostReason?.trim();
      if (input.competitor) patch.competitor = input.competitor.trim();
    }

    const { error } = await db.from("deals").update(patch).eq("id", deal.id).eq("workspace_id", ctx.workspaceId);
    if (error) throw error;
    await db.from("deal_stage_history").insert({
      workspace_id: ctx.workspaceId,
      deal_id: deal.id,
      from_stage_id: deal.stage_id,
      to_stage_id: to.id,
      reason: input.lostReason || input.reason || null,
      changed_by: ctx.userId,
    });
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "stage_change", entity: "deal", entityId: deal.id, summary: `"${deal.title}": ${from?.name ?? "—"} → ${to.name}` });

    const payload = { ...deal, ...patch, stage_name: to.name, from_stage_name: from?.name };
    await runAutomations(ctx.workspaceId, "deal_stage_changed", payload, { entityType: "deal", entityId: deal.id });
    if (status === "won") {
      await runAutomations(ctx.workspaceId, "deal_won", payload, { entityType: "deal", entityId: deal.id });
      await notify(ctx.workspaceId, { type: "deal_won", title: `🎉 Negócio ganho: ${deal.title}`, link: `/app/deals/${deal.id}` });
      if (deal.contact_id) {
        await db
          .from("contacts")
          .update({ lifecycle_stage: "customer" })
          .eq("id", deal.contact_id)
          .eq("workspace_id", ctx.workspaceId);
      }
    }
    if (status === "lost") await runAutomations(ctx.workspaceId, "deal_lost", payload, { entityType: "deal", entityId: deal.id });

    revalidateDeals(deal.id);
    return { ok: true };
  } catch (err) {
    return fail(err, {
      codigo: "[CRM:DEAL_MOVE_STAGE]",
      workspaceId: ctxRef?.workspaceId,
      workspaceName: ctxRef?.workspaceName,
      userId: ctxRef?.userId,
      userEmail: ctxRef?.userEmail,
      forensic: {
        feature: "deals.moveDealStage",
        screen: `/app/deals/${input.dealId}`,
        actionTrigger: "Mover etapa do negócio",
        collections: ["deals", "pipeline_stages", "deal_stage_history", "contacts", "audit_logs"],
        screenData: { dealId: input.dealId, toStageId: input.toStageId },
      },
    });
  }
}

export async function deleteDeal(id: string): Promise<ActionResult> {
  let ctxRef: Awaited<ReturnType<typeof getCrmContext>> | null = null;
  try {
    const ctx = await getCrmContext();
    ctxRef = ctx;
    assertCan(ctx, "deals", "D");
    const { error } = await admin()
      .from("deals")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId);
    if (error) throw error;
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "delete", entity: "deal", entityId: id, summary: "Negócio excluído (lógico)", severity: "warning" });
    revalidateDeals();
    return { ok: true };
  } catch (err) {
    return fail(err, {
      codigo: "[CRM:DEAL_DELETE]",
      workspaceId: ctxRef?.workspaceId,
      workspaceName: ctxRef?.workspaceName,
      userId: ctxRef?.userId,
      userEmail: ctxRef?.userEmail,
      forensic: {
        feature: "deals.deleteDeal",
        screen: `/app/deals/${id}`,
        actionTrigger: "Excluir negócio",
        collections: ["deals", "audit_logs"],
        screenData: { dealId: id },
      },
    });
  }
}

// ---------------------------------------------------------------------
// Configuração de funis e etapas
// ---------------------------------------------------------------------
export async function createPipeline(input: { template?: string; name?: string }): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "pipelines", "C");
    const tpl = PIPELINE_TEMPLATES.find((t) => t.key === input.template) ?? {
      key: "products" as const,
      name: input.name?.trim() || "Novo funil",
      objective: "",
      customer_type: "B2B",
      stages: [
        { name: "Entrada", probability: 10, color: "#94a3b8", max_days: 7 },
        { name: "Em andamento", probability: 50, color: "#a78bfa", max_days: 14 },
        { name: "Ganho", probability: 100, color: "#10b981", max_days: null, is_won: true },
        { name: "Perdido", probability: 0, color: "#ef4444", max_days: null, is_lost: true },
      ],
    };
    const id = await createPipelineFromTemplate(ctx.workspaceId, { ...tpl, name: input.name?.trim() || tpl.name });
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "create", entity: "pipeline", entityId: id, summary: `Funil ${input.name || tpl.name} criado` });
    revalidatePath("/app/deals");
    revalidatePath("/app/deals/pipelines");
    return { ok: true, data: { id } };
  } catch (err) {
    return fail(err);
  }
}

export async function updatePipeline(input: { id: string; name: string; objective?: string; is_default?: boolean; archived?: boolean }): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "pipelines", "U");
    const db = admin();
    if (input.is_default) await db.from("pipelines").update({ is_default: false }).eq("workspace_id", ctx.workspaceId);
    await db
      .from("pipelines")
      .update({ name: input.name.trim(), objective: input.objective ?? null, is_default: !!input.is_default, archived: !!input.archived, updated_at: new Date().toISOString() })
      .eq("id", input.id)
      .eq("workspace_id", ctx.workspaceId);
    revalidatePath("/app/deals");
    revalidatePath("/app/deals/pipelines");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export interface StageInput {
  id?: string;
  name: string;
  probability: number;
  color: string;
  max_days: number | null;
  entry_criteria?: string | null;
  exit_criteria?: string | null;
  required_fields?: string[];
  requires_approval?: boolean;
  is_won?: boolean;
  is_lost?: boolean;
}

/** Salva todas as etapas do funil (ordem = posição). Etapas com negócios não podem ser removidas. */
export async function saveStages(pipelineId: string, stages: StageInput[]): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "pipelines", "U");
    if (!stages.length) return { ok: false, error: "O funil precisa de ao menos uma etapa." };
    if (stages.some((s) => !s.name.trim())) return { ok: false, error: "Todas as etapas precisam de nome." };
    const db = admin();
    const { data: existing } = await db.from("pipeline_stages").select("id").eq("pipeline_id", pipelineId).eq("workspace_id", ctx.workspaceId);
    const keepIds = new Set(stages.filter((s) => s.id).map((s) => s.id));
    const toRemove = (existing ?? []).filter((s) => !keepIds.has(s.id)).map((s) => s.id);
    if (toRemove.length) {
      const { count } = await db
        .from("deals")
        .select("id", { count: "exact", head: true })
        .eq("workspace_id", ctx.workspaceId)
        .in("stage_id", toRemove);
      if ((count ?? 0) > 0) return { ok: false, error: `Não é possível remover etapas com ${count} negócio(s). Mova-os antes.` };
      await db
        .from("pipeline_stages")
        .delete()
        .eq("workspace_id", ctx.workspaceId)
        .in("id", toRemove);
    }
    for (let i = 0; i < stages.length; i++) {
      const s = stages[i];
      const row = {
        workspace_id: ctx.workspaceId,
        pipeline_id: pipelineId,
        name: s.name.trim(),
        position: i,
        probability: Math.max(0, Math.min(100, Number(s.probability) || 0)),
        color: s.color || "#3B82F6",
        max_days: s.max_days ? Number(s.max_days) : null,
        entry_criteria: s.entry_criteria || null,
        exit_criteria: s.exit_criteria || null,
        required_fields: s.required_fields ?? [],
        requires_approval: !!s.requires_approval,
        is_won: !!s.is_won,
        is_lost: !!s.is_lost,
      };
      if (s.id) await db.from("pipeline_stages").update(row).eq("id", s.id).eq("workspace_id", ctx.workspaceId);
      else await db.from("pipeline_stages").insert(row);
    }
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "update", entity: "pipeline", entityId: pipelineId, summary: `Etapas do funil atualizadas (${stages.length})` });
    revalidatePath("/app/deals");
    revalidatePath("/app/deals/pipelines");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
