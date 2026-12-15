"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertAdminForDelete, assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { normalizeArea, type ServiceArea } from "@/lib/crm/areas";
import { logAudit } from "@/lib/crm/audit";

export interface QueueDetailRow {
  id: string;
  name: string;
  description: string | null;
  area: ServiceArea;
  responsible_user_id: string | null;
  responsible_name: string | null;
  phone: string | null;
  email: string | null;
  service_period: string | null;
  channels: string[];
  is_default: boolean;
}

export async function saveQueueDetailAction(input: {
  id?: string;
  name: string;
  description?: string;
  area: ServiceArea;
  responsible_user_id?: string | null;
  phone?: string;
  email?: string;
  service_period?: string;
  channels?: string[];
  is_default?: boolean;
}): Promise<ActionResult<QueueDetailRow>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "tickets", input.id ? "U" : "C");
    const db = admin();

    const name = input.name.trim();
    if (!name) return { ok: false, error: "Informe o nome da fila." };

    let responsibleName: string | null = null;
    if (input.responsible_user_id) {
      const [{ data: member }, { data: profile }] = await Promise.all([
        db
          .from("workspace_members")
          .select("display_name, email")
          .eq("workspace_id", ctx.workspaceId)
          .eq("user_id", input.responsible_user_id)
          .maybeSingle(),
        db
          .from("user_profiles")
          .select("full_name")
          .eq("user_id", input.responsible_user_id)
          .maybeSingle(),
      ]);
      const fullName = typeof profile?.full_name === "string" ? profile.full_name.trim() : "";
      const rawDisplay = typeof member?.display_name === "string" ? member.display_name.trim() : "";
      const nonEmailDisplay = rawDisplay && !rawDisplay.includes("@") ? rawDisplay : "";
      const emailPrefix = typeof member?.email === "string" ? member.email.split("@")[0]?.trim() || "" : "";
      responsibleName = fullName || nonEmailDisplay || rawDisplay || emailPrefix || null;
    }

    const payload = {
      name,
      description: input.description?.trim() || null,
      area: normalizeArea(input.area),
      responsible_user_id: input.responsible_user_id || null,
      responsible_name: responsibleName,
      phone: input.phone?.trim() || null,
      email: input.email?.trim() || null,
      service_period: input.service_period?.trim() || null,
      channels: input.channels?.length ? input.channels : ["whatsapp", "instagram", "portal", "manual"],
      is_default: Boolean(input.is_default),
    };

    let saved: QueueDetailRow;
    if (input.id) {
      const { data, error } = await db
        .from("queues")
        .update(payload)
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId)
        .select("id, name, description, area, responsible_user_id, responsible_name, phone, email, service_period, channels, is_default")
        .single<QueueDetailRow>();
      if (error) throw error;
      saved = data;
    } else {
      const { data, error } = await db
        .from("queues")
        .insert({ ...payload, workspace_id: ctx.workspaceId })
        .select("id, name, description, area, responsible_user_id, responsible_name, phone, email, service_period, channels, is_default")
        .single<QueueDetailRow>();
      if (error) throw error;
      saved = data;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: input.id ? "update" : "create",
      entity: "queue",
      entityId: saved.id,
      summary: `Fila "${saved.name}" (${saved.area}) salva`,
    });

    revalidatePath("/app/queues");
    revalidatePath("/app/company");
    revalidatePath("/app/inbox");
    revalidatePath("/app/settings");
    revalidatePath("/app/tickets");
    return { ok: true, data: saved };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteQueueDetailAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "tickets", "D");
    assertAdminForDelete(ctx);
    const { error } = await admin().from("queues").delete().eq("id", id).eq("workspace_id", ctx.workspaceId);
    if (error) throw error;
    revalidatePath("/app/queues");
    revalidatePath("/app/company");
    revalidatePath("/app/inbox");
    revalidatePath("/app/settings");
    revalidatePath("/app/tickets");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
