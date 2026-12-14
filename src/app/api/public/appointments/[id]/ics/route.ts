import { NextRequest, NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { buildAppointmentIcs, verifyAppointmentIcsToken } from "@/lib/calendar/invite";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const token = request.nextUrl.searchParams.get("t");
  const payload = verifyAppointmentIcsToken(token, id);

  if (!payload) {
    return NextResponse.json({ error: "Link de convite inválido ou expirado." }, { status: 401 });
  }

  const db = admin();
  const { data: appt, error } = await db
    .from("appointments")
    .select("id, workspace_id, calendar_connection_id, contact_id, title, description, start_time, end_time, meeting_url, status")
    .eq("id", id)
    .eq("workspace_id", payload.workspaceId)
    .maybeSingle();

  if (error || !appt) {
    return NextResponse.json({ error: "Agendamento não encontrado." }, { status: 404 });
  }

  const [wsRes, calRes, contactRes] = await Promise.all([
    db.from("workspaces").select("name").eq("id", payload.workspaceId).maybeSingle(),
    appt.calendar_connection_id
      ? db.from("calendar_connections").select("account_email, settings").eq("id", appt.calendar_connection_id).maybeSingle()
      : db
          .from("calendar_connections")
          .select("account_email, settings")
          .eq("workspace_id", payload.workspaceId)
          .eq("status", "active")
          .order("updated_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
    appt.contact_id
      ? db.from("contacts").select("name, email").eq("id", appt.contact_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const organizerName = payload.organizerName || (wsRes.data?.name as string | null) || "Equipe Comercial";
  const organizerEmail =
    payload.organizerEmail || (calRes.data?.account_email as string | null) || "agenda@atendimento.local";
  const attendeeName = payload.attendeeName || (contactRes.data?.name as string | null) || "Convidado";
  const attendeeEmail = payload.attendeeEmail || (contactRes.data?.email as string | null) || null;
  const calSettings = (calRes.data?.settings ?? {}) as { default_meeting_url?: string };
  const roomUrl =
    appt.meeting_url && !String(appt.meeting_url).includes("/ics")
      ? String(appt.meeting_url)
      : calSettings.default_meeting_url || null;

  const ics = buildAppointmentIcs({
    uid: String(appt.id),
    title: String(appt.title || "Reunião"),
    description: appt.description ? String(appt.description) : undefined,
    startTime: String(appt.start_time),
    endTime: String(appt.end_time),
    organizerName,
    organizerEmail,
    attendeeName,
    attendeeEmail,
    meetingUrl: roomUrl,
  });

  const safeFileId = String(appt.id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 36) || "reuniao";
  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8; method=REQUEST",
      "Content-Disposition": `attachment; filename="convite-${safeFileId}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
