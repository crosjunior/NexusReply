"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { encrypt } from "@/lib/crypto";
import { assertCan, getCrmContext } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";

export async function saveCalendarConnection(formData: FormData): Promise<void> {
  const ctx = await getCrmContext();
  assertCan(ctx, "channels", "U");
  const { workspaceId } = await requireSession();
  const provider = String(formData.get("provider") ?? "google").trim() as "google" | "outlook";
  const email = String(formData.get("email") ?? "").trim();
  const calendarId = String(formData.get("calendarId") ?? "primary").trim() || "primary";
  const duration = Number(formData.get("duration") ?? 30) || 30;
  const defaultMeetingUrl = String(formData.get("defaultMeetingUrl") ?? "").trim() || undefined;

  if (!email) return;

  const db = admin();
  const { data: existing } = await db
    .from("calendar_connections")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("account_email", email)
    .maybeSingle();

  const payload = {
    workspace_id: workspaceId,
    provider,
    account_email: email,
    calendar_id: calendarId,
    access_token_enc: encrypt("calendar_invite_connected"),
    status: "active",
    settings: {
      duration_minutes: duration,
      create_meeting_link: true,
      default_meeting_url: defaultMeetingUrl,
      business_hours: { start: "09:00", end: "18:00" },
    },
    updated_at: new Date().toISOString(),
  };

  if (existing?.id) {
    await db.from("calendar_connections").update(payload).eq("id", existing.id);
  } else {
    await db.from("calendar_connections").insert(payload);
  }

  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "connect",
    entity: "calendar_connection",
    summary: `Agenda ${provider} conectada (${email})`,
  });

  revalidatePath("/app/settings");
  revalidatePath("/app/connections");
}

export async function disconnectCalendar(id: string) {
  const ctx = await getCrmContext();
  assertCan(ctx, "channels", "U");
  const { workspaceId } = await requireSession();
  const db = admin();
  await db
    .from("calendar_connections")
    .update({ status: "disconnected", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("workspace_id", workspaceId);
  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "disconnect",
    entity: "calendar_connection",
    entityId: id,
    summary: "Agenda desconectada",
    severity: "warning",
  });
  revalidatePath("/app/settings");
  revalidatePath("/app/connections");
}
