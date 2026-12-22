import { admin } from "../supabase/admin";
import { isWorkspaceFeatureEnabled } from "../workspace/features";
import { notify } from "../crm/audit";
import { refreshContactLeadScore } from "../crm/lead-scoring-realtime";
import {
  createProviderEvent,
  fetchProviderBusyRanges,
  hasRealOAuthToken,
  syncProviderEventUpdate,
  type StoredCalendarConn,
} from "./providers";
import { computeAvailableSlots, hasSlotConflict, type BusyRange } from "./slots";
import {
  normalizeWeeklyHours,
  type CalendarArea,
  type CalendarScheduleRow,
} from "./schedule-config";
import type { Appointment, AppointmentTypeRow, AvailableSlot, CalendarConnection } from "./types";

function formatGCalDate(d: Date) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function isMissingP8SchemaError(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "42P01" || err.code === "PGRST204" || err.code === "PGRST205") return true;
  const msg = err.message ?? "";
  return /(appointment_types|meeting_type|reminder_24h_sent_at|reminder_2h_sent_at|reminder_1h_sent_at|attendance_status|calendar_schedules|calendar_blocks|\buser_id\b|\barea\b|\bsource\b)/i.test(
    msg,
  );
}

function buildInviteUrl(opts: {
  provider: "google" | "outlook";
  title: string;
  description: string;
  start: Date;
  end: Date;
  hostEmail?: string;
  defaultMeetingUrl?: string;
}): string {
  const detailsParts = [opts.description];
  if (opts.defaultMeetingUrl) {
    detailsParts.push(`Link da reunião: ${opts.defaultMeetingUrl}`);
  }
  const details = detailsParts.filter(Boolean).join("\n\n");

  if (opts.provider === "outlook") {
    const params = new URLSearchParams({
      path: "/calendar/action/compose",
      rru: "addevent",
      subject: opts.title,
      startdt: opts.start.toISOString(),
      enddt: opts.end.toISOString(),
      body: details,
    });
    return `https://outlook.live.com/calendar/0/deeplink/compose?${params.toString()}`;
  }

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: opts.title,
    dates: `${formatGCalDate(opts.start)}/${formatGCalDate(opts.end)}`,
    details,
  });
  if (opts.hostEmail) params.set("add", opts.hostEmail);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

async function resolveCalendarConnection(
  workspaceId: string,
  userId?: string | null,
): Promise<(CalendarConnection & StoredCalendarConn) | null> {
  const db = admin();
  if (userId) {
    const byUser = await db
      .from("calendar_connections")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .eq("status", "active")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle<CalendarConnection & StoredCalendarConn>();
    if (!byUser.error && byUser.data) return byUser.data;
  }

  const { data } = await db
    .from("calendar_connections")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle<CalendarConnection & StoredCalendarConn>();

  return data ?? null;
}

async function loadActiveAppointmentType(workspaceId: string): Promise<AppointmentTypeRow | null> {
  try {
    const { data, error } = await admin()
      .from("appointment_types")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("is_active", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle<AppointmentTypeRow>();
    if (error) return null;
    return data ?? null;
  } catch {
    return null;
  }
}

export async function getConnectedCalendarInfo(workspaceId: string): Promise<{
  id: string;
  provider: "google" | "outlook";
  account_email: string;
  default_meeting_url?: string;
} | null> {
  const { data } = await admin()
    .from("calendar_connections")
    .select("id, provider, account_email, settings")
    .eq("workspace_id", workspaceId)
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data) return null;
  const settings = (data.settings ?? {}) as { default_meeting_url?: string };
  return {
    id: data.id as string,
    provider: data.provider as "google" | "outlook",
    account_email: data.account_email as string,
    default_meeting_url: settings.default_meeting_url,
  };
}

export interface PipelineStageLike {
  id: string;
  name?: string | null;
  position?: number | null;
  is_won?: boolean | null;
  is_lost?: boolean | null;
}

/**
 * Seleciona a coluna de destino no funil ao agendar uma reunião com um lead qualificado:
 * 1) Etapa explícita de reunião/agendamento/visita;
 * 2) Etapa de lead interessado / descoberta / demonstração / qualificado;
 * 3) Etapa de qualificação.
 * Nunca retrocede o card se ele já estiver em uma etapa posterior do funil.
 */
export function pickMeetingTargetStage(
  stages: PipelineStageLike[],
  currentStageId?: string | null,
): PipelineStageLike | null {
  const active = [...stages]
    .filter((s) => !s.is_won && !s.is_lost)
    .sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0));
  if (active.length === 0) return null;

  const target =
    active.find((s) => /(reuni[aã]o|agendad|visita)/i.test(String(s.name ?? ""))) ??
    active.find((s) => /(interessad|descoberta|demonstra[cç][aã]o|qualificad)/i.test(String(s.name ?? ""))) ??
    active.find((s) => /qualifica[cç][aã]o/i.test(String(s.name ?? ""))) ??
    null;

  if (!target || target.id === currentStageId) return null;

  if (currentStageId) {
    const current = active.find((s) => s.id === currentStageId);
    if (current && (Number(current.position) || 0) >= (Number(target.position) || 0)) {
      return null;
    }
  }
  return target;
}

async function maybeMoveDealToMeetingScheduled(
  workspaceId: string,
  contactId?: string | null,
  dealId?: string | null,
  dossierSummary?: string | null,
): Promise<{ dealId: string | null; movedToStageName: string | null }> {
  try {
    const db = admin();
    let targetDealId = dealId ?? null;
    let pipelineId: string | null = null;
    let currentStageId: string | null = null;
    let existingSummary: string | null = null;

    if (targetDealId) {
      const { data: d } = await db
        .from("deals")
        .select("id, pipeline_id, stage_id, qualification_summary")
        .eq("id", targetDealId)
        .eq("workspace_id", workspaceId)
        .maybeSingle();
      pipelineId = (d?.pipeline_id as string) ?? null;
      currentStageId = (d?.stage_id as string) ?? null;
      existingSummary = (d?.qualification_summary as string | null) ?? null;
    } else if (contactId) {
      const { data: d } = await db
        .from("deals")
        .select("id, pipeline_id, stage_id, qualification_summary")
        .eq("workspace_id", workspaceId)
        .eq("contact_id", contactId)
        .eq("status", "open")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (d?.id) {
        targetDealId = String(d.id);
        pipelineId = String(d.pipeline_id);
        currentStageId = String(d.stage_id);
        existingSummary = (d.qualification_summary as string | null) ?? null;
      }
    }

    if (!targetDealId || !pipelineId) return { dealId: targetDealId, movedToStageName: null };

    const { data: stages } = await db
      .from("pipeline_stages")
      .select("id, name, position, is_won, is_lost")
      .eq("pipeline_id", pipelineId)
      .eq("workspace_id", workspaceId);

    const meetingStage = pickMeetingTargetStage((stages ?? []) as PipelineStageLike[], currentStageId);
    const summarySnippet = dossierSummary?.trim() ? dossierSummary.trim().slice(0, 1500) : null;

    if (meetingStage) {
      const updatePatch: Record<string, unknown> = {
        stage_id: meetingStage.id,
        stage_entered_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      if (summarySnippet && !existingSummary?.trim()) {
        updatePatch.qualification_summary = summarySnippet;
      }

      const upRes = await db
        .from("deals")
        .update(updatePatch)
        .eq("id", targetDealId)
        .eq("workspace_id", workspaceId);

      if (upRes.error && /qualification_summary/i.test(upRes.error.message ?? "")) {
        delete updatePatch.qualification_summary;
        await db.from("deals").update(updatePatch).eq("id", targetDealId).eq("workspace_id", workspaceId);
      }

      await db.from("deal_stage_history").insert({
        workspace_id: workspaceId,
        deal_id: targetDealId,
        from_stage_id: currentStageId,
        to_stage_id: meetingStage.id,
        reason: "Reunião agendada automaticamente pelo Agente IA",
      });

      return { dealId: targetDealId, movedToStageName: meetingStage.name ?? null };
    }

    if (summarySnippet && !existingSummary?.trim()) {
      await db
        .from("deals")
        .update({ qualification_summary: summarySnippet, updated_at: new Date().toISOString() })
        .eq("id", targetDealId)
        .eq("workspace_id", workspaceId)
        .then(() => undefined, () => undefined);
    }

    return { dealId: targetDealId, movedToStageName: null };
  } catch (err) {
    console.warn("[calendar] falha isolada ao mover card para etapa de reunião/interesse:", err);
    return { dealId: dealId ?? null, movedToStageName: null };
  }
}

async function loadEffectiveCalendarSchedule(
  workspaceId: string,
  opts?: { userId?: string | null; area?: CalendarArea | null },
): Promise<CalendarScheduleRow | null> {
  try {
    const db = admin();
    const area: CalendarArea = opts?.area ?? "commercial";
    if (opts?.userId) {
      const userRes = await db
        .from("calendar_schedules")
        .select("*")
        .eq("workspace_id", workspaceId)
        .eq("scope_type", "user")
        .eq("user_id", opts.userId)
        .eq("is_active", true)
        .maybeSingle<CalendarScheduleRow>();
      if (!userRes.error && userRes.data) {
        return { ...userRes.data, weekly_hours: normalizeWeeklyHours(userRes.data.weekly_hours) };
      }
    }

    const sectorRes = await db
      .from("calendar_schedules")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("scope_type", "sector")
      .eq("area", area)
      .eq("is_active", true)
      .maybeSingle<CalendarScheduleRow>();
    if (!sectorRes.error && sectorRes.data) {
      return { ...sectorRes.data, weekly_hours: normalizeWeeklyHours(sectorRes.data.weekly_hours) };
    }
    return null;
  } catch {
    return null;
  }
}

async function loadConsolidatedCalendarRanges(
  workspaceId: string,
  fromIso: string,
  toIso: string,
  opts?: { userId?: string | null; area?: CalendarArea | null; includeExternalOAuth?: boolean },
): Promise<{ busyRanges: BusyRange[]; extraAvailableRanges: BusyRange[]; hasNativeData: boolean }> {
  const db = admin();
  const busyRanges: BusyRange[] = [];
  const extraAvailableRanges: BusyRange[] = [];
  let hasNativeData = false;
  const area: CalendarArea = opts?.area ?? "commercial";

  // 1. Agendamentos já confirmados na Agenda Interna (appointments)
  try {
    let apptQuery = db
      .from("appointments")
      .select("id, start_time, end_time, user_id")
      .eq("workspace_id", workspaceId)
      .eq("status", "scheduled")
      .lt("start_time", toIso)
      .gt("end_time", fromIso)
      .limit(300);
    if (opts?.userId) {
      apptQuery = apptQuery.or(`user_id.eq.${opts.userId},user_id.is.null`);
    }
    const { data: appts, error } = await apptQuery;
    if (!error && Array.isArray(appts)) {
      if (appts.length > 0) hasNativeData = true;
      for (const a of appts) {
        if (a.start_time && a.end_time) {
          busyRanges.push({ start: String(a.start_time), end: String(a.end_time) });
        }
      }
    }
  } catch {
    // mocks mínimos sem select em appointments seguem silenciosamente
  }

  // 2. Bloqueios manuais e eventos importados (.ics, .xlsx, .csv) em calendar_blocks
  try {
    let blockQuery = db
      .from("calendar_blocks")
      .select("start_time, end_time, kind, scope_type, area, user_id")
      .eq("workspace_id", workspaceId)
      .lt("start_time", toIso)
      .gt("end_time", fromIso)
      .limit(500);
    if (opts?.userId) {
      blockQuery = blockQuery.or(`user_id.eq.${opts.userId},user_id.is.null`);
    } else {
      blockQuery = blockQuery.eq("scope_type", "sector").eq("area", area);
    }
    const { data: blocks, error } = await blockQuery;
    if (!error && Array.isArray(blocks)) {
      if (blocks.length > 0) hasNativeData = true;
      for (const b of blocks) {
        if (opts?.userId && b.scope_type === "sector" && b.area && b.area !== area) continue;
        if (b.start_time && b.end_time) {
          const range = { start: String(b.start_time), end: String(b.end_time) };
          if (b.kind === "available") extraAvailableRanges.push(range);
          else busyRanges.push(range);
        }
      }
    }
  } catch {
    // tabela ainda não aplicada ou mock simplificado
  }

  // 3. Google Calendar / Microsoft Outlook (OAuth em tempo real)
  if (opts?.includeExternalOAuth !== false) {
    try {
      const integrationEnabled = await isWorkspaceFeatureEnabled(workspaceId, "calendar_integration");
      if (integrationEnabled) {
        const conn = await resolveCalendarConnection(workspaceId, opts?.userId);
        if (conn && hasRealOAuthToken(conn)) {
          const extBusy = await fetchProviderBusyRanges(conn, fromIso, toIso, "America/Sao_Paulo");
          if (extBusy.length > 0) hasNativeData = true;
          busyRanges.push(...extBusy);
        }
      }
    } catch (err) {
      console.warn("[calendar] erro ao consultar freeBusy externo:", err);
    }
  }

  return { busyRanges, extraAvailableRanges, hasNativeData };
}

/** Verifica em tempo real se um horário está livre considerando agenda interna, bloqueios, importações e OAuth. */
export async function checkSlotAvailability(
  workspaceId: string,
  startIso: string,
  endIso: string,
  opts?: { userId?: string | null; area?: CalendarArea | null; bufferMinutes?: number },
): Promise<{ available: boolean; conflictReason?: string }> {
  try {
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      return { available: false, conflictReason: "Horário inválido." };
    }
    const winFrom = new Date(startMs - 4 * 3600_000).toISOString();
    const winTo = new Date(endMs + 4 * 3600_000).toISOString();
    const { busyRanges } = await loadConsolidatedCalendarRanges(workspaceId, winFrom, winTo, opts);
    const conflict = hasSlotConflict(startIso, endIso, busyRanges, opts?.bufferMinutes ?? 0);
    return conflict
      ? { available: false, conflictReason: "Este horário já está ocupado na agenda." }
      : { available: true };
  } catch {
    return { available: true };
  }
}

/**
 * Cria um agendamento no banco. Quando `calendar_integration` está ligada e há conexão OAuth real,
 * cria evento real com Google Meet ou Microsoft Teams e convida o lead; caso contrário, mantém o
 * FALLBACK atual de link estático de convite.
 * Inclui trava anti-duplicidade para o mesmo contato/horário (±10 min) e suporte a agenda interna.
 */
export async function createAppointment(opts: {
  workspaceId: string;
  contactId?: string;
  dealId?: string | null;
  userId?: string | null;
  area?: CalendarArea | null;
  source?: "agent" | "manual" | "import" | "external";
  attendeeEmail?: string | null;
  meetingType?: string | null;
  title: string;
  description?: string;
  startTime: string; // ISO 8601
  durationMinutes?: number;
  preferIcsInvite?: boolean;
  enforceAvailability?: boolean;
}): Promise<Appointment> {
  const db = admin();
  const integrationEnabled = await isWorkspaceFeatureEnabled(opts.workspaceId, "calendar_integration");
  const [conn, apptType, effectiveSchedule] = await Promise.all([
    resolveCalendarConnection(opts.workspaceId, integrationEnabled ? opts.userId : null),
    integrationEnabled ? loadActiveAppointmentType(opts.workspaceId) : Promise.resolve(null),
    loadEffectiveCalendarSchedule(opts.workspaceId, { userId: opts.userId, area: opts.area }),
  ]);

  const duration =
    opts.durationMinutes ??
    effectiveSchedule?.slot_duration_minutes ??
    apptType?.duration_minutes ??
    conn?.settings?.duration_minutes ??
    30;
  const start = new Date(opts.startTime);
  const safeStart = Number.isNaN(start.getTime()) ? new Date(Date.now() + 24 * 3600_000) : start;
  const end = new Date(safeStart.getTime() + duration * 60_000);

  // Deduplicação na origem: evita criar 2 agendamentos idênticos para o mesmo contato no mesmo horário (±10 min)
  if (opts.contactId) {
    try {
      const dupFrom = new Date(safeStart.getTime() - 10 * 60_000).toISOString();
      const dupTo = new Date(safeStart.getTime() + 10 * 60_000).toISOString();
      const { data: existing } = await db
        .from("appointments")
        .select("*")
        .eq("workspace_id", opts.workspaceId)
        .eq("contact_id", opts.contactId)
        .eq("status", "scheduled")
        .gte("start_time", dupFrom)
        .lte("start_time", dupTo)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle<Appointment>();
      if (existing) {
        return existing;
      }
    } catch {
      // mocks mínimos sem select seguem normalmente
    }
  }

  if (opts.enforceAvailability) {
    const check = await checkSlotAvailability(opts.workspaceId, safeStart.toISOString(), end.toISOString(), {
      userId: opts.userId,
      area: opts.area,
      bufferMinutes: effectiveSchedule?.buffer_minutes ?? 0,
    });
    if (!check.available) {
      throw new Error(check.conflictReason || "Horário indisponível na agenda.");
    }
  }

  const settings = (conn?.settings ?? {}) as { default_meeting_url?: string };
  const resolvedDefaultRoom = settings.default_meeting_url || effectiveSchedule?.default_meeting_url || undefined;
  const provider = conn?.provider ?? "google";
  const description =
    opts.description || `Reunião agendada via NexusReply com ${conn?.account_email || "nossa equipe"}.`;

  let meetingUrl: string | null = opts.preferIcsInvite
    ? resolvedDefaultRoom ?? null
    : buildInviteUrl({
        provider,
        title: opts.title,
        description,
        start: safeStart,
        end,
        hostEmail: conn?.account_email,
        defaultMeetingUrl: resolvedDefaultRoom,
      });
  let providerEventId: string | null = conn ? `${provider}_${Date.now()}` : null;
  let createdRealEvent = false;

  if (integrationEnabled && conn && hasRealOAuthToken(conn)) {
    try {
      const ext = await createProviderEvent(conn, {
        title: opts.title,
        description,
        startIso: safeStart.toISOString(),
        endIso: end.toISOString(),
        attendeeEmail: opts.attendeeEmail ?? null,
        isOnline: apptType?.mode !== "presencial",
        timeZone: effectiveSchedule?.timezone || "America/Sao_Paulo",
      });
      if (ext) {
        providerEventId = ext.providerEventId;
        if (ext.meetingUrl) meetingUrl = ext.meetingUrl;
        createdRealEvent = true;
      }
    } catch (err) {
      console.warn("[calendar] falha ao criar evento externo, usando fallback de link:", err);
    }
  }

  const baseInsert = {
    workspace_id: opts.workspaceId,
    calendar_connection_id: conn?.id ?? null,
    contact_id: opts.contactId ?? null,
    title: opts.title,
    description: opts.description ?? null,
    start_time: safeStart.toISOString(),
    end_time: end.toISOString(),
    meeting_url: meetingUrl,
    provider_event_id: providerEventId,
    status: "scheduled" as const,
  };

  const extendedInsert = {
    ...baseInsert,
    ...(opts.dealId ? { deal_id: opts.dealId } : {}),
    ...(opts.userId || conn?.user_id ? { user_id: opts.userId ?? conn?.user_id ?? null } : {}),
    ...(opts.meetingType || apptType?.mode ? { meeting_type: opts.meetingType ?? apptType?.mode ?? "online" } : {}),
    ...(opts.area ? { area: opts.area } : {}),
    ...(opts.source ? { source: opts.source } : {}),
  };

  let res = await db.from("appointments").insert(extendedInsert).select("*").single<Appointment>();
  if (res.error && isMissingP8SchemaError(res.error)) {
    res = await db.from("appointments").insert(baseInsert).select("*").single<Appointment>();
  }
  if (res.error) throw res.error;

  if (integrationEnabled) {
    const moveRes = await maybeMoveDealToMeetingScheduled(
      opts.workspaceId,
      opts.contactId,
      opts.dealId,
      opts.description ?? null,
    );
    if (opts.contactId) {
      await refreshContactLeadScore(opts.workspaceId, opts.contactId).catch(() => {});
    }
    const execUserId = opts.userId ?? conn?.user_id ?? null;
    const whenBr = safeStart.toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "short",
      timeStyle: "short",
    });
    const bodyParts = [
      `${whenBr}${createdRealEvent ? " (evento criado na agenda com sala e dossiê completo)" : ""}`,
      opts.attendeeEmail ? `Lead: ${opts.attendeeEmail}` : null,
      moveRes.movedToStageName ? `Card movido para: ${moveRes.movedToStageName}` : null,
    ].filter(Boolean);
    await notify(opts.workspaceId, {
      type: "appointment_scheduled",
      title: `Reunião marcada: ${opts.title}`,
      body: bodyParts.join(" · "),
      link: moveRes.dealId ? `/app/deals/${moveRes.dealId}` : "/app/crm/activities",
      severity: "info",
      userId: execUserId,
    });
  }

  return res.data;
}

/** Cancela ou remarca agendamento e sincroniza com Google Calendar / Microsoft Graph quando aplicável. */
export async function cancelOrRescheduleAppointment(opts: {
  workspaceId: string;
  appointmentId: string;
  action: "cancel" | "reschedule";
  newStartTime?: string;
  durationMinutes?: number;
  cancelReason?: string;
  cancelNotes?: string;
  cancelledBy?: string | null;
}): Promise<{ ok: boolean; syncedExternal: boolean }> {
  const db = admin();
  const { data: appt } = await db
    .from("appointments")
    .select("*")
    .eq("id", opts.appointmentId)
    .eq("workspace_id", opts.workspaceId)
    .maybeSingle<Appointment>();
  if (!appt) return { ok: false, syncedExternal: false };

  let syncedExternal = false;
  const durationMs =
    (opts.durationMinutes ?? Math.max(15, Math.round((Date.parse(appt.end_time) - Date.parse(appt.start_time)) / 60_000))) *
    60_000;
  const newStart = opts.newStartTime ? new Date(opts.newStartTime) : null;
  const newEnd = newStart && !Number.isNaN(newStart.getTime()) ? new Date(newStart.getTime() + durationMs) : null;

  if (appt.calendar_connection_id && appt.provider_event_id) {
    const { data: conn } = await db
      .from("calendar_connections")
      .select("*")
      .eq("id", appt.calendar_connection_id)
      .maybeSingle<StoredCalendarConn>();
    if (conn && hasRealOAuthToken(conn)) {
      try {
        syncedExternal = await syncProviderEventUpdate(
          conn,
          appt.provider_event_id,
          opts.action,
          newStart && newEnd
            ? { startIso: newStart.toISOString(), endIso: newEnd.toISOString(), timeZone: "America/Sao_Paulo" }
            : undefined,
        );
      } catch (err) {
        console.warn("[calendar] falha ao sincronizar atualização externa:", err);
      }
    }
  }

  if (opts.action === "cancel") {
    const cancelPatch: Record<string, unknown> = { status: "cancelled" };
    if (opts.cancelReason !== undefined) cancelPatch.cancel_reason = opts.cancelReason || null;
    if (opts.cancelNotes !== undefined) cancelPatch.cancel_notes = opts.cancelNotes || null;
    if (opts.cancelReason !== undefined || opts.cancelNotes !== undefined) {
      cancelPatch.cancelled_at = new Date().toISOString();
      cancelPatch.cancelled_by = opts.cancelledBy ?? null;
    }
    const upRes = await db
      .from("appointments")
      .update(cancelPatch)
      .eq("id", appt.id)
      .eq("workspace_id", opts.workspaceId);
    if (upRes.error && /(cancel_reason|cancel_notes|cancelled_at|cancelled_by)/i.test(upRes.error.message ?? "")) {
      await db
        .from("appointments")
        .update({ status: "cancelled" })
        .eq("id", appt.id)
        .eq("workspace_id", opts.workspaceId);
    }
  } else if (newStart && newEnd) {
    await db
      .from("appointments")
      .update({
        status: "rescheduled",
        start_time: newStart.toISOString(),
        end_time: newEnd.toISOString(),
      })
      .eq("id", appt.id)
      .eq("workspace_id", opts.workspaceId);
  }

  return { ok: true, syncedExternal };
}

/**
 * Retorna os próximos horários disponíveis para agendamento consolidando TODAS as fontes:
 * 1) Grade semanal da Agenda Interna (por usuário ou por setor);
 * 2) Agendamentos já confirmados na Agenda Interna (`appointments`);
 * 3) Bloqueios manuais e arquivos importados (.ics, .xlsx, .csv) em `calendar_blocks`;
 * 4) Google Calendar / Microsoft Outlook (OAuth) quando conectados.
 */
export async function getNextAvailableSlots(
  workspaceId: string,
  daysAhead = 3,
  opts?: { userId?: string | null; area?: CalendarArea | null; maxSlots?: number },
): Promise<AvailableSlot[]> {
  try {
    const [integrationEnabled, schedule] = await Promise.all([
      isWorkspaceFeatureEnabled(workspaceId, "calendar_integration"),
      loadEffectiveCalendarSchedule(workspaceId, { userId: opts?.userId, area: opts?.area }),
    ]);

    const conn = integrationEnabled ? await resolveCalendarConnection(workspaceId, opts?.userId) : null;
    const apptType = integrationEnabled ? await loadActiveAppointmentType(workspaceId) : null;

    const now = new Date();
    const horizonDays = Math.max(daysAhead, schedule?.max_days_ahead ?? 5);
    const timeMax = new Date(now.getTime() + horizonDays * 86_400_000).toISOString();

    const { busyRanges, extraAvailableRanges, hasNativeData } = await loadConsolidatedCalendarRanges(
      workspaceId,
      now.toISOString(),
      timeMax,
      {
        userId: opts?.userId,
        area: opts?.area,
        includeExternalOAuth: Boolean(integrationEnabled && conn && hasRealOAuthToken(conn)),
      },
    );

    if (schedule || hasNativeData || (integrationEnabled && conn && hasRealOAuthToken(conn))) {
      const computed = computeAvailableSlots({
        busyRanges,
        extraAvailableRanges,
        weeklyHours: schedule?.weekly_hours ?? null,
        businessHours: schedule ? null : (apptType?.business_hours ?? conn?.settings?.business_hours),
        durationMinutes:
          schedule?.slot_duration_minutes ?? apptType?.duration_minutes ?? conn?.settings?.duration_minutes ?? 30,
        bufferMinutes: schedule?.buffer_minutes ?? apptType?.buffer_minutes ?? 15,
        minNoticeHours: schedule?.min_notice_hours ?? apptType?.min_notice_hours ?? 2,
        now,
        timezone: schedule?.timezone || "America/Sao_Paulo",
        maxSlots: opts?.maxSlots ?? 4,
        daysAhead: horizonDays,
      });
      if (computed.length > 0) return computed;
    }
  } catch (err) {
    console.warn("[calendar] fallback de slots após erro na agenda consolidada:", err);
  }

  const slots: AvailableSlot[] = [];
  const now = new Date();
  const maxSlots = opts?.maxSlots ?? 4;

  const fmtDateParts = (d: Date) => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(d);
    const y = parts.find((p) => p.type === "year")?.value ?? "2026";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const day = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${day}`;
  };

  for (let i = 1; i <= Math.max(daysAhead, 5) && slots.length < maxSlots; i++) {
    const day = new Date(now.getTime() + i * 86_400_000);
    const isoDay = fmtDateParts(day);
    const weekday = new Date(`${isoDay}T12:00:00-03:00`).getUTCDay();

    if (weekday === 0 || weekday === 6) continue;

    for (const hour of [10, 14, 16]) {
      if (slots.length >= maxSlots) break;
      const hh = String(hour).padStart(2, "0");
      const start = new Date(`${isoDay}T${hh}:00:00-03:00`);
      const end = new Date(start.getTime() + 30 * 60_000);

      const label = `${start.toLocaleDateString("pt-BR", {
        weekday: "short",
        day: "2-digit",
        month: "2-digit",
        timeZone: "America/Sao_Paulo",
      })} às ${start.toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Sao_Paulo",
      })}`;

      slots.push({
        start: start.toISOString(),
        end: end.toISOString(),
        label,
      });
    }
  }

  return slots;
}

export {
  buildAppointmentCancelIcs,
  buildAppointmentIcs,
  buildSchedulingPromptSection,
  buildSignedAppointmentIcsUrl,
  extractEmailFromConversation,
  extractEmailFromText,
  formatAppointmentConfirmationBlock,
  formatSaoPauloDateTime,
  getUpcomingAppointmentForContact,
  hasRecentScheduledAppointment,
  isRescheduleRequest,
  isTemplateCalendarUrl,
  processScheduleTagsInReply,
  sanitizeHallucinatedCalendarUrls,
  signAppointmentIcsToken,
  verifyAppointmentIcsToken,
} from "./invite";
