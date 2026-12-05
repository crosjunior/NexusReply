"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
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

export async function loadInboxCrmContext(contactId: string): Promise<ActionResult<InboxCrmContext>> {
  try {
    const ctx = await getCrmContext();
    await ensureCrmDefaults(ctx.workspaceId);
    const db = admin();

    const [cRes, dRes, tRes, pRes] = await Promise.all([
      db
        .from("contacts")
        .select("id, name, email, phone_number, company, score, lifecycle_stage, tags")
        .eq("id", contactId)
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle(),
      db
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
      db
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
