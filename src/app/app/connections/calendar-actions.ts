"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { isGoogleCalendarConfigured, isMicrosoftCalendarConfigured } from "@/lib/calendar/providers";
import type { AppointmentTypeRow } from "@/lib/calendar/types";

export interface UserCalendarSummary {
  id: string;
  provider: "google" | "outlook";
  account_email: string;
  status: string;
  user_id?: string | null;
}

export interface UserCalendarPayload {
  connections: UserCalendarSummary[];
  appointmentTypes: AppointmentTypeRow[];
  googleConfigured: boolean;
  microsoftConfigured: boolean;
  schemaReady: boolean;
}

const AppointmentTypeSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(80),
  duration_minutes: z.number().int().min(15).max(240),
  buffer_minutes: z.number().int().min(0).max(120),
  min_notice_hours: z.number().int().min(0).max(168),
  mode: z.enum(["online", "presencial"]),
  start_hour: z.string().regex(/^\d{2}:\d{2}$/),
  end_hour: z.string().regex(/^\d{2}:\d{2}$/),
});

/** Carrega conexões OAuth do usuário (sem NUNCA retornar tokens) e tipos de agendamento do workspace. */
export async function loadUserCalendarDataAction(): Promise<ActionResult<UserCalendarPayload>> {
  try {
    const ctx = await getCrmContext();
    const db = admin();

    let connections: UserCalendarSummary[] = [];
    const byUser = await db
      .from("calendar_connections")
      .select("id, provider, account_email, status, user_id")
      .eq("workspace_id", ctx.workspaceId)
      .eq("status", "active")
      .or(`user_id.eq.${ctx.userId},user_id.is.null`)
      .order("updated_at", { ascending: false });

    if (byUser.error && /user_id/i.test(byUser.error.message ?? "")) {
      const legacy = await db
        .from("calendar_connections")
        .select("id, provider, account_email, status")
        .eq("workspace_id", ctx.workspaceId)
        .eq("status", "active")
        .order("updated_at", { ascending: false });
      connections = (legacy.data ?? []) as UserCalendarSummary[];
    } else {
      connections = (byUser.data ?? []) as UserCalendarSummary[];
    }

    let schemaReady = true;
    let appointmentTypes: AppointmentTypeRow[] = [];
    const typesRes = await db
      .from("appointment_types")
      .select("id, workspace_id, name, duration_minutes, buffer_minutes, min_notice_hours, business_hours, mode, is_active")
      .eq("workspace_id", ctx.workspaceId)
      .eq("is_active", true)
      .order("created_at", { ascending: true });

    if (typesRes.error) {
      schemaReady = false;
    } else {
      appointmentTypes = (typesRes.data ?? []) as AppointmentTypeRow[];
    }

    return {
      ok: true,
      data: {
        connections,
        appointmentTypes,
        googleConfigured: isGoogleCalendarConfigured(),
        microsoftConfigured: isMicrosoftCalendarConfigured(),
        schemaReady,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function disconnectUserCalendarAction(connectionId: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    const db = admin();
    await db
      .from("calendar_connections")
      .update({ status: "disconnected", updated_at: new Date().toISOString() })
      .eq("id", connectionId)
      .eq("workspace_id", ctx.workspaceId);

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "disconnect",
      entity: "calendar_connection",
      entityId: connectionId,
      summary: "Agenda desconectada pelo usuário",
      severity: "warning",
    });

    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function saveAppointmentTypeAction(input: {
  id?: string;
  name: string;
  duration_minutes: number;
  buffer_minutes: number;
  min_notice_hours: number;
  mode: "online" | "presencial";
  start_hour: string;
  end_hour: string;
}): Promise<ActionResult<AppointmentTypeRow>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "company_profile", "U");

    const parsed = AppointmentTypeSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Tipo de agendamento inválido." };
    }

    const payload = {
      workspace_id: ctx.workspaceId,
      name: parsed.data.name,
      duration_minutes: parsed.data.duration_minutes,
      buffer_minutes: parsed.data.buffer_minutes,
      min_notice_hours: parsed.data.min_notice_hours,
      mode: parsed.data.mode,
      business_hours: {
        start: parsed.data.start_hour,
        end: parsed.data.end_hour,
        days: [1, 2, 3, 4, 5],
      },
      is_active: true,
      updated_at: new Date().toISOString(),
    };

    const db = admin();
    const res = parsed.data.id
      ? await db
          .from("appointment_types")
          .update(payload)
          .eq("id", parsed.data.id)
          .eq("workspace_id", ctx.workspaceId)
          .select("*")
          .single<AppointmentTypeRow>()
      : await db.from("appointment_types").insert(payload).select("*").single<AppointmentTypeRow>();

    if (res.error) throw res.error;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: parsed.data.id ? "update" : "create",
      entity: "appointment_type",
      entityId: res.data.id,
      summary: `Tipo de agendamento "${res.data.name}" salvo (${res.data.duration_minutes}min, ${res.data.mode})`,
    });

    revalidatePath("/app/company");
    return { ok: true, data: res.data };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteAppointmentTypeAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "company_profile", "U");
    await admin()
      .from("appointment_types")
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId);
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
