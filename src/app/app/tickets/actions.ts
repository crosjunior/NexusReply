"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult, type CrmContext } from "@/lib/crm/context";
import { canMutateCompany } from "@/lib/company/rules";
import { logAudit, notify } from "@/lib/crm/audit";
import {
  canAccessTicketEmpreendimento,
  createTicketRecord,
  getTicketEmpreendimentoScope,
  type NewTicketInput,
} from "@/lib/crm/tickets-server";
import { runAutomations } from "@/lib/crm/automation-runner";
import { businessHoursFrom } from "@/lib/crm/defaults";
import {
  computeDueDates,
  PAUSING_STATUSES,
  STATUS_LABELS,
  validatePriorityChange,
  validateTransition,
  type Priority,
  type TicketStatus,
} from "@/lib/crm/sla";
import { sendAgentMessage } from "../actions";

function revalidateTicket(id?: string) {
  revalidatePath("/app/tickets");
  if (id) revalidatePath(`/app/tickets/${id}`);
  revalidatePath("/app");
}

function getTicketScopeIds(ctx: CrmContext): string[] {
  return ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
}

function isWritableWorkspace(ctx: CrmContext, wsId: string): boolean {
  if (ctx.accessibleCompanies.some((c) => c.workspaceId === wsId && canMutateCompany(c.accessLevel))) {
    return true;
  }
  return wsId === ctx.workspaceId && !ctx.isReadOnlyGroupViewer;
}

async function resolveTicketEmpScope(ctx: CrmContext, workspaceId: string) {
  return getTicketEmpreendimentoScope(workspaceId, ctx.userId, {
    isSuperAdmin: ctx.isSuperAdmin,
    accessProfile: ctx.profile,
    isReadOnlyGroupViewer: ctx.isReadOnlyGroupViewer,
  });
}

export async function createTicket(
  input: NewTicketInput & { workspaceId?: string },
): Promise<ActionResult<{ id: string; number: number }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "tickets", "C");
    if (!input.subject?.trim()) return { ok: false, error: "Informe o assunto do chamado." };
    const targetWsId = input.workspaceId?.trim() || ctx.workspaceId;
    if (!isWritableWorkspace(ctx, targetWsId)) {
      return { ok: false, error: "Sem permissão para criar chamados nesta empresa." };
    }
    const empScope = await resolveTicketEmpScope(ctx, targetWsId);
    if (input.empreendimentoId && !canAccessTicketEmpreendimento(empScope, input.empreendimentoId)) {
      return { ok: false, error: "Sem permissão para criar chamados neste empreendimento." };
    }
    if (input.priority && !ctx.can("tickets", "A") && input.priority === "P1") {
      // atendentes podem abrir P1 pela matriz, mas não forçar manualmente sem permissão
      input = { ...input, priority: null };
    }
    let contactId = input.contactId ?? null;
    if (!contactId && input.conversationId) {
      const { data: conv } = await admin()
        .from("conversations")
        .select("contact_id")
        .eq("id", input.conversationId)
        .eq("workspace_id", targetWsId)
        .maybeSingle();
      contactId = (conv?.contact_id as string) ?? null;
    }
    const t = await createTicketRecord(targetWsId, { ...input, contactId }, { userId: ctx.userId, email: ctx.userEmail, source: "ui" });
    revalidateTicket();
    return { ok: true, data: { id: t.id, number: t.number } };
  } catch (err) {
    return fail(err);
  }
}

export async function changeTicketStatus(input: { ticketId: string; status: TicketStatus; solution?: string; solutionCode?: string; cause?: string; reason?: string }): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "tickets", "U");
    const db = admin();
    const { data: t } = await db
      .from("tickets")
      .select("*")
      .eq("id", input.ticketId)
      .in("workspace_id", getTicketScopeIds(ctx))
      .maybeSingle();
    if (!t) return { ok: false, error: "Chamado não encontrado." };
    const ticketWsId = String(t.workspace_id || ctx.workspaceId);
    if (!isWritableWorkspace(ctx, ticketWsId)) {
      return { ok: false, error: "Sem permissão de alteração nesta empresa." };
    }
    const empScope = await resolveTicketEmpScope(ctx, ticketWsId);
    if (!canAccessTicketEmpreendimento(empScope, (t as { empreendimento_id?: string | null }).empreendimento_id)) {
      return { ok: false, error: "Sem permissão para alterar chamados deste empreendimento." };
    }
    const from = t.status as TicketStatus;
    const err = validateTransition(from, input.status, { solution: input.solution ?? t.solution, reason: input.reason });
    if (err) return { ok: false, error: err };

    const now = new Date();
    const patch: Record<string, unknown> = { status: input.status, updated_at: now.toISOString() };

    // pausa/retoma relógio de SLA (PRD §7.3 item 4)
    const pausing = PAUSING_STATUSES.includes(input.status);
    if (pausing && !t.sla_paused_at) patch.sla_paused_at = now.toISOString();
    if (!pausing && t.sla_paused_at) {
      const pausedMin = Math.round((now.getTime() - new Date(t.sla_paused_at).getTime()) / 60_000);
      patch.sla_paused_minutes = (Number(t.sla_paused_minutes) || 0) + pausedMin;
      patch.sla_paused_at = null;
    }
    if (input.status === "resolved") {
      patch.resolved_at = now.toISOString();
      patch.solution = input.solution?.trim() || t.solution;
      patch.solution_code = input.solutionCode?.trim() || t.solution_code;
      patch.cause = input.cause?.trim() || t.cause;
      const extra = ((patch.sla_paused_minutes as number) ?? Number(t.sla_paused_minutes) ?? 0) * 60_000;
      if (t.resolution_due_at && now.getTime() > new Date(t.resolution_due_at).getTime() + extra) patch.sla_breached = true;
    }
    if (input.status === "closed") patch.closed_at = now.toISOString();
    if (input.status === "reopened") {
      patch.resolved_at = null;
      patch.closed_at = null;
    }
    if (["in_progress", "triage"].includes(input.status) && !t.first_response_at) patch.first_response_at = now.toISOString();

    const { error } = await db.from("tickets").update(patch).eq("id", t.id);
    if (error) throw error;
    await db.from("ticket_events").insert({
      workspace_id: ticketWsId,
      ticket_id: t.id,
      type: "status_change",
      from_value: from,
      to_value: input.status,
      content: input.status === "resolved" ? `Solução: ${patch.solution}` : input.reason || null,
      author_user_id: ctx.userId,
      author_name: ctx.userEmail,
      is_public: true,
    });
    await logAudit(ticketWsId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "status_change", entity: "ticket", entityId: t.id, summary: `#${t.number}: ${STATUS_LABELS[from]} → ${STATUS_LABELS[input.status]}` });
    await runAutomations(ticketWsId, "ticket_status_changed", { ...t, ...patch, from_status: from }, { entityType: "ticket", entityId: t.id });
    revalidateTicket(t.id);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function changeTicketPriority(input: { ticketId: string; priority: Priority; reason?: string }): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "tickets", "U");
    const db = admin();
    const { data: t } = await db
      .from("tickets")
      .select("*")
      .eq("id", input.ticketId)
      .in("workspace_id", getTicketScopeIds(ctx))
      .maybeSingle();
    if (!t) return { ok: false, error: "Chamado não encontrado." };
    const ticketWsId = String(t.workspace_id || ctx.workspaceId);
    if (!isWritableWorkspace(ctx, ticketWsId)) {
      return { ok: false, error: "Sem permissão de alteração nesta empresa." };
    }
    const empScope = await resolveTicketEmpScope(ctx, ticketWsId);
    if (!canAccessTicketEmpreendimento(empScope, (t as { empreendimento_id?: string | null }).empreendimento_id)) {
      return { ok: false, error: "Sem permissão para alterar chamados deste empreendimento." };
    }
    if (t.priority === input.priority) return { ok: true };
    const err = validatePriorityChange(t.priority as Priority, input.priority, input.reason);
    if (err) return { ok: false, error: err };
    if (t.priority === "P1" && !ctx.can("sla", "U") && !ctx.can("tickets", "A")) {
      return { ok: false, error: "Seu perfil não pode reduzir a prioridade de chamados P1." };
    }

    // Recalcula prazos com a nova política
    const [{ data: policy }, { data: ws }] = await Promise.all([
      db.from("sla_policies").select("id, first_response_minutes, resolution_minutes, business_hours_only").eq("workspace_id", ticketWsId).eq("priority", input.priority).limit(1).maybeSingle(),
      db.from("workspaces").select("settings").eq("id", ticketWsId).maybeSingle(),
    ]);
    const patch: Record<string, unknown> = { priority: input.priority, updated_at: new Date().toISOString() };
    if (policy) {
      const due = computeDueDates(new Date(t.created_at), policy, businessHoursFrom(ws?.settings as Record<string, unknown>));
      patch.sla_policy_id = policy.id;
      patch.first_response_due_at = due.firstResponseDueAt.toISOString();
      patch.resolution_due_at = due.resolutionDueAt.toISOString();
      patch.sla_warning_level = 0;
    }
    await db.from("tickets").update(patch).eq("id", t.id);
    await db.from("ticket_events").insert({
      workspace_id: ticketWsId,
      ticket_id: t.id,
      type: "priority_change",
      from_value: t.priority,
      to_value: input.priority,
      content: input.reason || null,
      author_user_id: ctx.userId,
      author_name: ctx.userEmail,
    });
    await logAudit(ticketWsId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "priority_change", entity: "ticket", entityId: t.id, summary: `#${t.number}: ${t.priority} → ${input.priority}${input.reason ? ` (${input.reason})` : ""}`, severity: t.priority === "P1" ? "warning" : "info" });
    if (input.priority === "P1") {
      await notify(ticketWsId, { type: "ticket_p1", title: `Chamado #${t.number} elevado para P1`, body: t.subject, link: `/app/tickets/${t.id}`, severity: "critical" });
    }
    revalidateTicket(t.id);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function updateTicketFields(input: { ticketId: string; assignee_user_id?: string | null; queue_id?: string | null; category?: string | null; contact_id?: string | null; company_id?: string | null; product_id?: string | null }): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "tickets", "U");
    const db = admin();
    const { data: t } = await db
      .from("tickets")
      .select("id, workspace_id, number, assignee_user_id, queue_id, empreendimento_id")
      .eq("id", input.ticketId)
      .in("workspace_id", getTicketScopeIds(ctx))
      .maybeSingle();
    if (!t) return { ok: false, error: "Chamado não encontrado." };
    const ticketWsId = String(t.workspace_id || ctx.workspaceId);
    if (!isWritableWorkspace(ctx, ticketWsId)) {
      return { ok: false, error: "Sem permissão de alteração nesta empresa." };
    }
    const empScope = await resolveTicketEmpScope(ctx, ticketWsId);
    if (!canAccessTicketEmpreendimento(empScope, (t as { empreendimento_id?: string | null }).empreendimento_id)) {
      return { ok: false, error: "Sem permissão para alterar chamados deste empreendimento." };
    }
    const { ticketId, ...rest } = input;
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    for (const [k, v] of Object.entries(rest)) if (v !== undefined) patch[k] = v || null;
    await db.from("tickets").update(patch).eq("id", ticketId);
    if (input.assignee_user_id !== undefined && input.assignee_user_id !== t.assignee_user_id) {
      await db.from("ticket_events").insert({ workspace_id: ticketWsId, ticket_id: ticketId, type: "assignment", to_value: input.assignee_user_id, content: "Responsável alterado", author_user_id: ctx.userId, author_name: ctx.userEmail });
      if (input.assignee_user_id) {
        await notify(ticketWsId, { type: "assignment", title: `Chamado #${t.number} atribuído a você`, link: `/app/tickets/${ticketId}`, userId: input.assignee_user_id });
      }
    }
    revalidateTicket(ticketId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function addTicketComment(input: { ticketId: string; content: string; isPublic: boolean; sendToCustomer?: boolean }): Promise<ActionResult<{ sent?: boolean }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "tickets", "U");
    const text = input.content.trim();
    if (!text) return { ok: false, error: "Escreva o comentário." };
    const db = admin();
    const { data: t } = await db
      .from("tickets")
      .select("id, workspace_id, number, first_response_at, status, conversation_id, empreendimento_id")
      .eq("id", input.ticketId)
      .in("workspace_id", getTicketScopeIds(ctx))
      .maybeSingle();
    if (!t) return { ok: false, error: "Chamado não encontrado." };
    const ticketWsId = String(t.workspace_id || ctx.workspaceId);
    if (!isWritableWorkspace(ctx, ticketWsId)) {
      return { ok: false, error: "Sem permissão de alteração nesta empresa." };
    }
    const empScope = await resolveTicketEmpScope(ctx, ticketWsId);
    if (!canAccessTicketEmpreendimento(empScope, (t as { empreendimento_id?: string | null }).empreendimento_id)) {
      return { ok: false, error: "Sem permissão para alterar chamados deste empreendimento." };
    }

    await db.from("ticket_events").insert({
      workspace_id: ticketWsId,
      ticket_id: t.id,
      type: input.isPublic ? "comment" : "internal_note",
      content: text,
      is_public: input.isPublic,
      author_user_id: ctx.userId,
      author_name: ctx.userEmail,
    });

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.isPublic && !t.first_response_at) patch.first_response_at = new Date().toISOString();
    if (input.isPublic && t.status === "new") patch.status = "in_progress";
    await db.from("tickets").update(patch).eq("id", t.id);

    let sent = false;
    if (input.isPublic && input.sendToCustomer && t.conversation_id) {
      const r = await sendAgentMessage(t.conversation_id, `[Chamado #${t.number}] ${text}`);
      if (!r.ok) return { ok: false, error: `Comentário salvo, mas não foi enviado ao cliente: ${r.error}` };
      sent = true;
    }
    revalidateTicket(t.id);
    return { ok: true, data: { sent } };
  } catch (err) {
    return fail(err);
  }
}

export async function setTicketCsat(ticketId: string, csat: number): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "tickets", "U");
    if (csat < 1 || csat > 5) return { ok: false, error: "CSAT deve ser de 1 a 5." };
    const db = admin();
    const { data: t } = await db
      .from("tickets")
      .select("id, workspace_id, empreendimento_id")
      .eq("id", ticketId)
      .in("workspace_id", getTicketScopeIds(ctx))
      .maybeSingle();
    if (!t) return { ok: false, error: "Chamado não encontrado." };
    const ticketWsId = String(t.workspace_id || ctx.workspaceId);
    if (!isWritableWorkspace(ctx, ticketWsId)) {
      return { ok: false, error: "Sem permissão de alteração nesta empresa." };
    }
    const empScope = await resolveTicketEmpScope(ctx, ticketWsId);
    if (!canAccessTicketEmpreendimento(empScope, (t as { empreendimento_id?: string | null }).empreendimento_id)) {
      return { ok: false, error: "Sem permissão para alterar chamados deste empreendimento." };
    }
    await db.from("tickets").update({ csat }).eq("id", ticketId).eq("workspace_id", ticketWsId);
    revalidateTicket(ticketId);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Verifica SLAs abertos: alertas 75%/90% e violação (executado no cron e ao abrir a lista). */
export async function refreshSlaStates(): Promise<void> {
  const ctx = await getCrmContext();
  const { checkWorkspaceSlas } = await import("@/lib/crm/sla-monitor");
  await checkWorkspaceSlas(ctx.workspaceId);
}
