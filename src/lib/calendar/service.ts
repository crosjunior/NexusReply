import { admin } from "../supabase/admin";
import type { Appointment, AvailableSlot, CalendarConnection } from "./types";

function formatGCalDate(d: Date) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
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

/**
 * Cria um agendamento no banco e gera um link real de convite de agenda
 * vinculado ao e-mail conectado (Google Calendar ou Microsoft Outlook).
 */
export async function createAppointment(opts: {
  workspaceId: string;
  contactId?: string;
  title: string;
  description?: string;
  startTime: string; // ISO 8601
  durationMinutes?: number;
}): Promise<Appointment> {
  const db = admin();

  const { data: conn } = await db
    .from("calendar_connections")
    .select("*")
    .eq("workspace_id", opts.workspaceId)
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle<CalendarConnection>();

  const duration = opts.durationMinutes ?? conn?.settings?.duration_minutes ?? 30;
  const start = new Date(opts.startTime);
  const safeStart = Number.isNaN(start.getTime()) ? new Date(Date.now() + 24 * 3600_000) : start;
  const end = new Date(safeStart.getTime() + duration * 60_000);

  const settings = (conn?.settings ?? {}) as { default_meeting_url?: string };
  const provider = conn?.provider ?? "google";

  const meetingUrl = buildInviteUrl({
    provider,
    title: opts.title,
    description: opts.description || `Reunião agendada via NexusReply com ${conn?.account_email || "nossa equipe"}.`,
    start: safeStart,
    end,
    hostEmail: conn?.account_email,
    defaultMeetingUrl: settings.default_meeting_url,
  });

  const providerEventId = conn ? `${provider}_${Date.now()}` : null;

  const { data, error } = await db
    .from("appointments")
    .insert({
      workspace_id: opts.workspaceId,
      calendar_connection_id: conn?.id ?? null,
      contact_id: opts.contactId ?? null,
      title: opts.title,
      description: opts.description ?? null,
      start_time: safeStart.toISOString(),
      end_time: end.toISOString(),
      meeting_url: meetingUrl,
      provider_event_id: providerEventId,
      status: "scheduled",
    })
    .select("*")
    .single<Appointment>();

  if (error) throw error;
  return data;
}

/**
 * Retorna os próximos horários disponíveis para agendamento.
 */
export async function getNextAvailableSlots(
  _workspaceId: string,
  daysAhead = 3,
): Promise<AvailableSlot[]> {
  const slots: AvailableSlot[] = [];
  const now = new Date();

  for (let i = 1; i <= daysAhead; i++) {
    const day = new Date(now);
    day.setDate(day.getDate() + i);

    if (day.getDay() === 0 || day.getDay() === 6) continue;

    for (const hour of [10, 14, 16]) {
      const start = new Date(day);
      start.setHours(hour, 0, 0, 0);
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
