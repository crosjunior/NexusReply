"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { fail, getCrmContext, isAdminUser, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { loadMembers } from "@/lib/crm/members";
import { isGoogleCalendarConfigured, isMicrosoftCalendarConfigured } from "@/lib/calendar/providers";
import {
  cancelOrRescheduleAppointment,
  createAppointment,
  getNextAvailableSlots,
} from "@/lib/calendar/service";
import {
  parseCalendarImportFile,
  type CalendarImportResult,
  type ImportedCalendarEntry,
} from "@/lib/calendar/importers";
import {
  normalizeWeeklyHours,
  type CalendarArea,
  type CalendarBlockKind,
  type CalendarBlockRow,
  type CalendarScheduleRow,
  type CalendarScopeType,
  type WeeklyHoursMap,
} from "@/lib/calendar/schedule-config";
import type { AvailableSlot } from "@/lib/calendar/types";
import {
  APPOINTMENT_CANCEL_REASON_KEYS,
  getCancelReasonLabel,
} from "@/lib/calendar/cancel-reasons";

export interface CalendarAppointmentView {
  id: string;
  workspace_id: string;
  contact_id: string | null;
  user_id: string | null;
  area: string | null;
  source: string | null;
  title: string;
  description: string | null;
  start_time: string;
  end_time: string;
  meeting_url: string | null;
  status: "scheduled" | "cancelled" | "rescheduled";
  contact_name: string | null;
  contact_phone: string | null;
  cancel_reason: string | null;
  cancel_notes: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
}

export interface CalendarConnectionView {
  id: string;
  provider: "google" | "outlook";
  account_email: string;
  status: string;
  user_id: string | null;
  settings?: {
    duration_minutes?: number;
    default_meeting_url?: string;
  } | null;
}

export interface CalendarMemberOption {
  user_id: string;
  name: string;
  email: string;
}

export interface CalendarContactOption {
  id: string;
  label: string;
  email: string | null;
}

export interface CalendarWorkspacePayload {
  appointments: CalendarAppointmentView[];
  blocks: CalendarBlockRow[];
  schedules: CalendarScheduleRow[];
  connections: CalendarConnectionView[];
  members: CalendarMemberOption[];
  contacts: CalendarContactOption[];
  nextSlots: AvailableSlot[];
  reminderEnabled: boolean;
  googleConfigured: boolean;
  microsoftConfigured: boolean;
  isAdmin: boolean;
  currentUserId: string;
  schemaReady: boolean;
}

function isMissingCalendarSchema(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "42703" || err.code === "PGRST204" || err.code === "PGRST205") return true;
  return /(calendar_schedules|calendar_blocks|appointment_reminder_settings|\barea\b|\bsource\b)/i.test(
    err.message ?? "",
  );
}

function canManageTargetScope(
  ctx: Awaited<ReturnType<typeof getCrmContext>>,
  scopeType: CalendarScopeType,
  targetUserId?: string | null,
): boolean {
  if (isAdminUser(ctx) || ctx.can("company_profile", "U")) return true;
  if (scopeType === "user" && targetUserId && targetUserId === ctx.userId) return true;
  return false;
}

export async function loadCalendarWorkspaceAction(opts?: {
  rangeStartIso?: string;
  rangeEndIso?: string;
  previewArea?: CalendarArea;
  previewUserId?: string | null;
}): Promise<ActionResult<CalendarWorkspacePayload>> {
  try {
    const ctx = await getCrmContext();
    const db = admin();
    const adminFlag = isAdminUser(ctx) || ctx.can("company_profile", "U");

    const now = new Date();
    const rangeStart = opts?.rangeStartIso ?? new Date(now.getTime() - 14 * 86_400_000).toISOString();
    const rangeEnd = opts?.rangeEndIso ?? new Date(now.getTime() + 60 * 86_400_000).toISOString();

    const [apptsRes, blocksRes, schedulesRes, connsRes, remSetRes, members, contactsRes, nextSlots] =
      await Promise.all([
        (async () => {
          const ext = await db
            .from("appointments")
            .select(
              "id, workspace_id, contact_id, user_id, area, source, title, description, start_time, end_time, meeting_url, status, cancel_reason, cancel_notes, cancelled_at, cancelled_by, contacts(name, phone_number)",
            )
            .eq("workspace_id", ctx.workspaceId)
            .gte("start_time", rangeStart)
            .lte("start_time", rangeEnd)
            .order("start_time", { ascending: true })
            .limit(300);
          if (!ext.error) return ext;
          const mid = await db
            .from("appointments")
            .select(
              "id, workspace_id, contact_id, user_id, area, source, title, description, start_time, end_time, meeting_url, status, contacts(name, phone_number)",
            )
            .eq("workspace_id", ctx.workspaceId)
            .gte("start_time", rangeStart)
            .lte("start_time", rangeEnd)
            .order("start_time", { ascending: true })
            .limit(300);
          if (!mid.error) return mid;
          return db
            .from("appointments")
            .select(
              "id, workspace_id, contact_id, title, description, start_time, end_time, meeting_url, status, contacts(name, phone_number)",
            )
            .eq("workspace_id", ctx.workspaceId)
            .gte("start_time", rangeStart)
            .lte("start_time", rangeEnd)
            .order("start_time", { ascending: true })
            .limit(300);
        })(),
        db
          .from("calendar_blocks")
          .select("*")
          .eq("workspace_id", ctx.workspaceId)
          .gte("end_time", rangeStart)
          .lte("start_time", rangeEnd)
          .order("start_time", { ascending: true })
          .limit(500),
        db
          .from("calendar_schedules")
          .select("*")
          .eq("workspace_id", ctx.workspaceId)
          .order("scope_type", { ascending: true }),
        (async () => {
          const r = await db
            .from("calendar_connections")
            .select("id, provider, account_email, status, user_id, settings")
            .eq("workspace_id", ctx.workspaceId)
            .eq("status", "active")
            .order("updated_at", { ascending: false });
          if (!r.error) return r;
          return db
            .from("calendar_connections")
            .select("id, provider, account_email, status, settings")
            .eq("workspace_id", ctx.workspaceId)
            .eq("status", "active")
            .order("updated_at", { ascending: false });
        })(),
        db
          .from("appointment_reminder_settings")
          .select("enabled")
          .eq("workspace_id", ctx.workspaceId)
          .maybeSingle(),
        loadMembers([ctx.workspaceId]),
        db
          .from("contacts")
          .select("id, name, phone_number, email")
          .eq("workspace_id", ctx.workspaceId)
          .order("last_interaction_at", { ascending: false, nullsFirst: false })
          .limit(150),
        getNextAvailableSlots(ctx.workspaceId, 7, {
          area: opts?.previewArea ?? "commercial",
          userId: opts?.previewUserId ?? null,
          maxSlots: 6,
        }),
      ]);

    const schemaReady = !isMissingCalendarSchema(blocksRes.error) && !isMissingCalendarSchema(schedulesRes.error);

    const appointments: CalendarAppointmentView[] = (apptsRes.data ?? []).map((row) => {
      const r = row as Record<string, unknown> & {
        contacts?: { name?: string | null; phone_number?: string | null } | null;
      };
      return {
        id: String(r.id),
        workspace_id: String(r.workspace_id),
        contact_id: r.contact_id ? String(r.contact_id) : null,
        user_id: r.user_id ? String(r.user_id) : null,
        area: r.area ? String(r.area) : "commercial",
        source: r.source ? String(r.source) : "agent",
        title: String(r.title),
        description: r.description ? String(r.description) : null,
        start_time: String(r.start_time),
        end_time: String(r.end_time),
        meeting_url: r.meeting_url ? String(r.meeting_url) : null,
        status: (r.status as "scheduled" | "cancelled" | "rescheduled") ?? "scheduled",
        contact_name: r.contacts?.name ?? null,
        contact_phone: r.contacts?.phone_number ?? null,
        cancel_reason: r.cancel_reason ? String(r.cancel_reason) : null,
        cancel_notes: r.cancel_notes ? String(r.cancel_notes) : null,
        cancelled_at: r.cancelled_at ? String(r.cancelled_at) : null,
        cancelled_by: r.cancelled_by ? String(r.cancelled_by) : null,
      };
    });

    const blocks: CalendarBlockRow[] = schemaReady ? ((blocksRes.data ?? []) as CalendarBlockRow[]) : [];
    const schedules: CalendarScheduleRow[] = schemaReady
      ? (schedulesRes.data ?? []).map((s) => ({
          ...(s as CalendarScheduleRow),
          weekly_hours: normalizeWeeklyHours((s as { weekly_hours?: unknown }).weekly_hours),
        }))
      : [];

    const connections: CalendarConnectionView[] = (connsRes.data ?? []).map((c) => {
      const r = c as Record<string, unknown>;
      return {
        id: String(r.id),
        provider: (r.provider === "outlook" ? "outlook" : "google") as "google" | "outlook",
        account_email: String(r.account_email),
        status: String(r.status),
        user_id: r.user_id ? String(r.user_id) : null,
        settings: (r.settings as CalendarConnectionView["settings"]) ?? null,
      };
    });

    const contacts: CalendarContactOption[] = (contactsRes.data ?? []).map((c) => ({
      id: String(c.id),
      label: String(c.name || c.phone_number || c.email || "Contato"),
      email: c.email ? String(c.email) : null,
    }));

    return {
      ok: true,
      data: {
        appointments,
        blocks,
        schedules,
        connections,
        members: members.map((m) => ({ user_id: m.user_id, name: m.name, email: m.email })),
        contacts,
        nextSlots,
        reminderEnabled: remSetRes.error ? true : (remSetRes.data?.enabled ?? true),
        googleConfigured: isGoogleCalendarConfigured(),
        microsoftConfigured: isMicrosoftCalendarConfigured(),
        isAdmin: adminFlag,
        currentUserId: ctx.userId,
        schemaReady,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

const SaveScheduleSchema = z.object({
  scope_type: z.enum(["sector", "user"]),
  area: z.enum(["commercial", "relationship", "public"]).default("commercial"),
  user_id: z.string().uuid().nullable().optional(),
  label: z.string().trim().min(2).max(100),
  timezone: z.string().trim().min(3).max(60).default("America/Sao_Paulo"),
  slot_duration_minutes: z.number().int().min(15).max(240),
  buffer_minutes: z.number().int().min(0).max(120),
  min_notice_hours: z.number().int().min(0).max(168),
  max_days_ahead: z.number().int().min(1).max(90),
  default_meeting_url: z.string().trim().max(300).nullable().optional(),
  weekly_hours: z.record(z.string(), z.unknown()),
  is_active: z.boolean().default(true),
});

export async function saveCalendarScheduleAction(input: {
  scope_type: CalendarScopeType;
  area: CalendarArea;
  user_id?: string | null;
  label: string;
  timezone?: string;
  slot_duration_minutes: number;
  buffer_minutes: number;
  min_notice_hours: number;
  max_days_ahead: number;
  default_meeting_url?: string | null;
  weekly_hours: WeeklyHoursMap;
  is_active?: boolean;
}): Promise<ActionResult<CalendarScheduleRow>> {
  try {
    const ctx = await getCrmContext();
    const parsed = SaveScheduleSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Grade de horários inválida." };
    }

    const targetUserId = parsed.data.scope_type === "user" ? (parsed.data.user_id || ctx.userId) : null;
    if (!canManageTargetScope(ctx, parsed.data.scope_type, targetUserId)) {
      return {
        ok: false,
        error: "Apenas administradores podem alterar a agenda geral do setor ou a agenda de outros usuários.",
      };
    }

    const db = admin();
    const cleanWeekly = normalizeWeeklyHours(parsed.data.weekly_hours);
    const nowIso = new Date().toISOString();

    const existingQuery =
      parsed.data.scope_type === "user"
        ? db
            .from("calendar_schedules")
            .select("id")
            .eq("workspace_id", ctx.workspaceId)
            .eq("scope_type", "user")
            .eq("user_id", targetUserId!)
            .maybeSingle()
        : db
            .from("calendar_schedules")
            .select("id")
            .eq("workspace_id", ctx.workspaceId)
            .eq("scope_type", "sector")
            .eq("area", parsed.data.area)
            .is("user_id", null)
            .maybeSingle();

    const existingRes = await existingQuery;
    if (existingRes.error && isMissingCalendarSchema(existingRes.error)) {
      return {
        ok: false,
        error: "Aplique a migration 0052 no Supabase antes de salvar a grade de horários.",
      };
    }

    const payload = {
      workspace_id: ctx.workspaceId,
      scope_type: parsed.data.scope_type,
      area: parsed.data.area,
      user_id: targetUserId,
      label: parsed.data.label,
      timezone: parsed.data.timezone,
      slot_duration_minutes: parsed.data.slot_duration_minutes,
      buffer_minutes: parsed.data.buffer_minutes,
      min_notice_hours: parsed.data.min_notice_hours,
      max_days_ahead: parsed.data.max_days_ahead,
      default_meeting_url: parsed.data.default_meeting_url || null,
      weekly_hours: cleanWeekly,
      is_active: parsed.data.is_active,
      updated_at: nowIso,
    };

    const res = existingRes.data?.id
      ? await db
          .from("calendar_schedules")
          .update(payload)
          .eq("id", existingRes.data.id)
          .select("*")
          .single<CalendarScheduleRow>()
      : await db.from("calendar_schedules").insert(payload).select("*").single<CalendarScheduleRow>();

    if (res.error) throw res.error;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: existingRes.data?.id ? "update" : "create",
      entity: "calendar_schedule",
      entityId: res.data.id,
      summary: `Grade de horários "${res.data.label}" (${res.data.scope_type}) atualizada`,
    });

    revalidatePath("/app/calendar");
    return { ok: true, data: { ...res.data, weekly_hours: normalizeWeeklyHours(res.data.weekly_hours) } };
  } catch (err) {
    return fail(err);
  }
}

const ManualAppointmentSchema = z.object({
  title: z.string().trim().min(2).max(140),
  start_time: z.string().min(10),
  duration_minutes: z.number().int().min(15).max(360).default(30),
  contact_id: z.string().uuid().nullable().optional(),
  attendee_email: z.string().email().nullable().optional().or(z.literal("")),
  area: z.enum(["commercial", "relationship", "public"]).default("commercial"),
  user_id: z.string().uuid().nullable().optional(),
  description: z.string().trim().max(1000).optional(),
  enforce_availability: z.boolean().default(true),
});

export async function createManualAppointmentAction(input: {
  title: string;
  start_time: string;
  duration_minutes?: number;
  contact_id?: string | null;
  attendee_email?: string | null;
  area?: CalendarArea;
  user_id?: string | null;
  description?: string;
  enforce_availability?: boolean;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCrmContext();
    const parsed = ManualAppointmentSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Dados do agendamento inválidos." };
    }

    const scopeType: CalendarScopeType = parsed.data.user_id ? "user" : "sector";
    if (!canManageTargetScope(ctx, scopeType, parsed.data.user_id)) {
      return { ok: false, error: "Você só pode criar agendamentos na sua própria agenda." };
    }

    const appt = await createAppointment({
      workspaceId: ctx.workspaceId,
      contactId: parsed.data.contact_id || undefined,
      userId: parsed.data.user_id ?? null,
      area: parsed.data.area,
      source: "manual",
      attendeeEmail: parsed.data.attendee_email || null,
      title: parsed.data.title,
      description: parsed.data.description,
      startTime: parsed.data.start_time,
      durationMinutes: parsed.data.duration_minutes,
      enforceAvailability: parsed.data.enforce_availability,
    });

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "create",
      entity: "appointment",
      entityId: appt.id,
      summary: `Agendamento manual "${appt.title}" criado na agenda interna`,
    });

    revalidatePath("/app/calendar");
    return { ok: true, data: { id: appt.id } };
  } catch (err) {
    return fail(err);
  }
}

const CancelAppointmentSchema = z.object({
  cancelReason: z.enum(APPOINTMENT_CANCEL_REASON_KEYS, {
    message: "Selecione um motivo de cancelamento.",
  }),
  cancelNotes: z
    .string()
    .trim()
    .min(5, "Descreva a justificativa do cancelamento (mínimo 5 caracteres).")
    .max(1000, "A justificativa deve ter no máximo 1000 caracteres."),
});

export async function updateAppointmentStatusAction(input: {
  appointmentId: string;
  action: "cancel" | "reschedule";
  newStartTime?: string;
  cancelReason?: string;
  cancelNotes?: string;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    let cancelReason: string | undefined;
    let cancelNotes: string | undefined;

    if (input.action === "cancel") {
      const parsed = CancelAppointmentSchema.safeParse({
        cancelReason: input.cancelReason,
        cancelNotes: input.cancelNotes,
      });
      if (!parsed.success) {
        return {
          ok: false,
          error: parsed.error.issues[0]?.message || "Informe o motivo e a justificativa do cancelamento.",
        };
      }
      cancelReason = parsed.data.cancelReason;
      cancelNotes = parsed.data.cancelNotes;
    }

    const res = await cancelOrRescheduleAppointment({
      workspaceId: ctx.workspaceId,
      appointmentId: input.appointmentId,
      action: input.action,
      newStartTime: input.newStartTime,
      cancelReason,
      cancelNotes,
      cancelledBy: ctx.userId,
    });
    if (!res.ok) return { ok: false, error: "Agendamento não encontrado." };

    const reasonLabel = cancelReason ? getCancelReasonLabel(cancelReason) : "";
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "appointment",
      entityId: input.appointmentId,
      summary:
        input.action === "cancel"
          ? `Agendamento cancelado — Motivo: ${reasonLabel}. Justificativa: ${cancelNotes}`
          : "Agendamento remarcado pela agenda",
    });

    revalidatePath("/app/calendar");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

const CreateBlockSchema = z.object({
  scope_type: z.enum(["sector", "user"]),
  area: z.enum(["commercial", "relationship", "public"]).default("commercial"),
  user_id: z.string().uuid().nullable().optional(),
  kind: z.enum(["busy", "available"]).default("busy"),
  title: z.string().trim().min(2).max(140),
  notes: z.string().trim().max(500).optional(),
  start_time: z.string().min(10),
  end_time: z.string().min(10),
  all_day: z.boolean().default(false),
});

export async function createCalendarBlockAction(input: {
  scope_type: CalendarScopeType;
  area: CalendarArea;
  user_id?: string | null;
  kind: CalendarBlockKind;
  title: string;
  notes?: string;
  start_time: string;
  end_time: string;
  all_day?: boolean;
}): Promise<ActionResult<CalendarBlockRow>> {
  try {
    const ctx = await getCrmContext();
    const parsed = CreateBlockSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Bloqueio inválido." };
    }

    const targetUserId = parsed.data.scope_type === "user" ? (parsed.data.user_id || ctx.userId) : null;
    if (!canManageTargetScope(ctx, parsed.data.scope_type, targetUserId)) {
      return { ok: false, error: "Sem permissão para alterar a agenda selecionada." };
    }

    if (Date.parse(parsed.data.end_time) <= Date.parse(parsed.data.start_time)) {
      return { ok: false, error: "O horário de término deve ser posterior ao início." };
    }

    const { data, error } = await admin()
      .from("calendar_blocks")
      .insert({
        workspace_id: ctx.workspaceId,
        scope_type: parsed.data.scope_type,
        area: parsed.data.area,
        user_id: targetUserId,
        kind: parsed.data.kind,
        source: "manual",
        title: parsed.data.title,
        notes: parsed.data.notes || null,
        start_time: new Date(parsed.data.start_time).toISOString(),
        end_time: new Date(parsed.data.end_time).toISOString(),
        all_day: parsed.data.all_day,
        created_by: ctx.userId,
      })
      .select("*")
      .single<CalendarBlockRow>();

    if (error) {
      if (isMissingCalendarSchema(error)) {
        return { ok: false, error: "Aplique a migration 0052 no Supabase antes de criar bloqueios." };
      }
      throw error;
    }

    revalidatePath("/app/calendar");
    return { ok: true, data };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteCalendarBlockAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    const db = admin();
    const { data: existing } = await db
      .from("calendar_blocks")
      .select("id, scope_type, user_id")
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();

    if (!existing) return { ok: false, error: "Item não encontrado." };
    if (!canManageTargetScope(ctx, existing.scope_type as CalendarScopeType, existing.user_id as string | null)) {
      return { ok: false, error: "Sem permissão para remover este item." };
    }

    const { error } = await db.from("calendar_blocks").delete().eq("id", id).eq("workspace_id", ctx.workspaceId);
    if (error) throw error;

    revalidatePath("/app/calendar");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function previewCalendarImportAction(formData: FormData): Promise<ActionResult<CalendarImportResult>> {
  try {
    await getCrmContext();
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, error: "Selecione um arquivo .ics, .xlsx ou .csv." };
    }
    if (file.size > 5 * 1024 * 1024) {
      return { ok: false, error: "Arquivo excede o limite de 5 MB." };
    }

    const defaultKind = String(formData.get("default_kind") || "busy") === "available" ? "available" : "busy";
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await parseCalendarImportFile(buffer, file.name, {
      timezone: "America/Sao_Paulo",
      defaultKind,
      defaultDurationMinutes: 60,
    });

    if (result.entries.length === 0 && result.warnings.length > 0) {
      return { ok: false, error: result.warnings[0] };
    }

    return { ok: true, data: { ...result, entries: result.entries.slice(0, 500) } };
  } catch (err) {
    return fail(err);
  }
}

export async function commitCalendarImportAction(input: {
  scope_type: CalendarScopeType;
  area: CalendarArea;
  user_id?: string | null;
  entries: ImportedCalendarEntry[];
}): Promise<ActionResult<{ imported: number; skippedDuplicates: number }>> {
  try {
    const ctx = await getCrmContext();
    const targetUserId = input.scope_type === "user" ? (input.user_id || ctx.userId) : null;
    if (!canManageTargetScope(ctx, input.scope_type, targetUserId)) {
      return { ok: false, error: "Sem permissão para importar para a agenda selecionada." };
    }
    if (!Array.isArray(input.entries) || input.entries.length === 0) {
      return { ok: false, error: "Nenhum evento válido para importar." };
    }

    const db = admin();
    let imported = 0;
    let skippedDuplicates = 0;

    for (const e of input.entries.slice(0, 500)) {
      if (!e.start_time || !e.end_time || Date.parse(e.end_time) <= Date.parse(e.start_time)) continue;
      const { error } = await db.from("calendar_blocks").insert({
        workspace_id: ctx.workspaceId,
        scope_type: input.scope_type,
        area: input.area,
        user_id: targetUserId,
        kind: e.kind === "available" ? "available" : "busy",
        source: e.source,
        external_uid: e.external_uid || null,
        title: String(e.title || "Importado").slice(0, 140),
        notes: e.notes ? String(e.notes).slice(0, 500) : null,
        start_time: new Date(e.start_time).toISOString(),
        end_time: new Date(e.end_time).toISOString(),
        all_day: Boolean(e.all_day),
        created_by: ctx.userId,
      });

      if (error) {
        if (error.code === "23505") {
          skippedDuplicates += 1;
          continue;
        }
        if (isMissingCalendarSchema(error)) {
          return { ok: false, error: "Aplique a migration 0052 no Supabase antes de importar arquivos." };
        }
        throw error;
      }
      imported += 1;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "create",
      entity: "calendar_import",
      entityId: targetUserId ?? input.area,
      summary: `Importação de agenda (${input.scope_type}): ${imported} eventos gravados, ${skippedDuplicates} duplicados ignorados`,
    });

    revalidatePath("/app/calendar");
    return { ok: true, data: { imported, skippedDuplicates } };
  } catch (err) {
    return fail(err);
  }
}
