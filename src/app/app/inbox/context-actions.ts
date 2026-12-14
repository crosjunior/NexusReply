"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertAdminForDelete, assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import { applyAreaTag, type ServiceArea } from "@/lib/crm/areas";
import { saveDeal } from "@/app/app/deals/actions";
import { createTicket } from "@/app/app/tickets/actions";

export interface InboxCrmContext {
  contact: {
    id: string;
    name: string | null;
    email: string | null;
    phone_number: string | null;
    company: string | null;
    score: number;
    lifecycle_stage: string;
    tags: string[];
  } | null;
  deals: { id: string; title: string; value: number; status: string }[];
  tickets: { id: string; number: number; subject: string; status: string; priority: string }[];
  defaultPipelineId: string | null;
}

export async function loadInboxCrmContext(
  contactId: string,
  area?: ServiceArea,
): Promise<ActionResult<InboxCrmContext>> {
  try {
    const ctx = await getCrmContext();
    await ensureCrmDefaults(ctx.workspaceId);
    const db = admin();
    const skipDeals = area === "public";

    const [cRes, dRes, tRes, pRes] = await Promise.all([
      db
        .from("contacts")
        .select("id, name, email, phone_number, company, score, lifecycle_stage, tags")
        .eq("id", contactId)
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle(),
      skipDeals
        ? Promise.resolve({ data: [] as { id: string; title: string; value: number; status: string }[] })
        : db
            .from("deals")
            .select("id, title, value, status")
            .eq("contact_id", contactId)
            .eq("workspace_id", ctx.workspaceId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .limit(5),
      db
        .from("tickets")
        .select("id, number, subject, status, priority")
        .eq("contact_id", contactId)
        .eq("workspace_id", ctx.workspaceId)
        .order("created_at", { ascending: false })
        .limit(5),
      skipDeals
        ? Promise.resolve({ data: null as { id: string } | null })
        : db
            .from("pipelines")
            .select("id")
            .eq("workspace_id", ctx.workspaceId)
            .eq("archived", false)
            .order("is_default", { ascending: false })
            .limit(1)
            .maybeSingle(),
    ]);

    return {
      ok: true,
      data: {
        contact: (cRes.data as InboxCrmContext["contact"]) ?? null,
        deals: ((dRes.data ?? []) as { id: string; title: string; value: number; status: string }[]),
        tickets: ((tRes.data ?? []) as { id: string; number: number; subject: string; status: string; priority: string }[]),
        defaultPipelineId: (pRes.data?.id as string) ?? null,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function quickDealFromInbox(input: {
  title: string;
  value: number;
  pipelineId: string;
  contactId: string;
  conversationId: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "deals", "C");
    const res = await saveDeal({
      title: input.title,
      value: input.value,
      pipeline_id: input.pipelineId,
      contact_id: input.contactId,
      conversation_id: input.conversationId,
      source: "inbox",
    });
    if (res.ok) revalidatePath("/app/inbox");
    return res;
  } catch (err) {
    return fail(err);
  }
}

export async function quickTicketFromInbox(input: {
  subject: string;
  description?: string;
  contactId: string;
  conversationId: string;
  channel: "whatsapp" | "instagram" | "manual";
}): Promise<ActionResult<{ id: string; number: number }>> {
  const ctx = await getCrmContext();
  assertCan(ctx, "tickets", "C");
  const res = await createTicket({
    subject: input.subject,
    description: input.description,
    contactId: input.contactId,
    conversationId: input.conversationId,
    channel: input.channel,
  });
  if (res.ok) revalidatePath("/app/inbox");
  return res;
}

export async function updateConversationRouting(input: {
  conversationId: string;
  area: ServiceArea;
  queueId?: string | null;
  promoteToLead?: boolean;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "conversations", "U");
    const db = admin();

    const { data: conv } = await db
      .from("conversations")
      .select("id, contact_id, conv_tags")
      .eq("id", input.conversationId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();

    if (!conv) return { ok: false, error: "Conversa não encontrada." };

    const nextTags = applyAreaTag((conv.conv_tags as string[]) ?? [], input.area);
    const patchWithArea = {
      area: input.area,
      queue_id: input.queueId === undefined ? undefined : input.queueId || null,
      conv_tags: nextTags,
    };

    const { error: upErr } = await db
      .from("conversations")
      .update(patchWithArea)
      .eq("id", input.conversationId)
      .eq("workspace_id", ctx.workspaceId);

    if (upErr) {
      // Fallback caso migration 0013 ainda não tenha sido aplicada no banco
      const { error: fallbackErr } = await db
        .from("conversations")
        .update({
          queue_id: input.queueId === undefined ? undefined : input.queueId || null,
          conv_tags: nextTags,
        })
        .eq("id", input.conversationId)
        .eq("workspace_id", ctx.workspaceId);
      if (fallbackErr) throw fallbackErr;
    }

    if (input.promoteToLead && conv.contact_id) {
      await db
        .from("contacts")
        .update({ lifecycle_stage: "lead" })
        .eq("id", conv.contact_id as string)
        .eq("workspace_id", ctx.workspaceId);

      await db.from("messages").insert({
        workspace_id: ctx.workspaceId,
        conversation_id: input.conversationId,
        direction: "out",
        source: "system",
        kind: "system",
        text: "Atendimento promovido para Lead Comercial",
      });
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "transfer",
      entity: "conversation",
      entityId: input.conversationId,
      summary: `Conversa transferida para área "${input.area}"${input.queueId ? ` (fila ${input.queueId})` : ""}`,
      after: { area: input.area, queueId: input.queueId ?? null, promoteToLead: !!input.promoteToLead },
    });

    revalidatePath("/app/inbox");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function archiveConversationAction(conversationId: string, archived: boolean): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "conversations", "U");
    const db = admin();

    const { data: conv } = await db
      .from("conversations")
      .select("id, conv_tags")
      .eq("id", conversationId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();

    if (!conv) return { ok: false, error: "Conversa não encontrada." };

    const tags = Array.isArray(conv.conv_tags) ? (conv.conv_tags as string[]).filter((t) => t !== "archived") : [];
    const nextTags = archived ? [...tags, "archived"] : tags;

    const { error } = await db
      .from("conversations")
      .update({
        conv_tags: nextTags,
        status: archived ? "closed" : "human",
      })
      .eq("id", conversationId)
      .eq("workspace_id", ctx.workspaceId);

    if (error) throw error;
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: archived ? "archive" : "restore",
      entity: "conversation",
      entityId: conversationId,
      summary: archived ? "Conversa arquivada" : "Conversa restaurada",
    });

    revalidatePath("/app/inbox");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteConversationAction(conversationId: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertAdminForDelete(ctx, "Apenas Administradores ou Admin Global podem excluir conversas. Utilize Arquivar.");
    const db = admin();

    await db.from("messages").delete().eq("conversation_id", conversationId).eq("workspace_id", ctx.workspaceId);
    const { error } = await db
      .from("conversations")
      .delete()
      .eq("id", conversationId)
      .eq("workspace_id", ctx.workspaceId);

    if (error) throw error;
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "delete",
      entity: "conversation",
      entityId: conversationId,
      summary: "Conversa excluída",
      severity: "warning",
    });

    revalidatePath("/app/inbox");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
