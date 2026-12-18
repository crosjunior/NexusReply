import "server-only";
import { randomUUID } from "node:crypto";
import { decrypt, encrypt } from "../crypto";
import { env } from "../env";
import { admin } from "../supabase/admin";
import type { BusyRange } from "./slots";

export function isGoogleCalendarConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CALENDAR_CLIENT_ID?.trim() && process.env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim());
}

export function isMicrosoftCalendarConfigured(): boolean {
  return Boolean(
    process.env.MICROSOFT_CALENDAR_CLIENT_ID?.trim() && process.env.MICROSOFT_CALENDAR_CLIENT_SECRET?.trim(),
  );
}

export function googleCallbackUrl(): string {
  return `${env.appUrl.replace(/\/+$/, "")}/api/calendar/google/callback`;
}

export function microsoftCallbackUrl(): string {
  return `${env.appUrl.replace(/\/+$/, "")}/api/calendar/microsoft/callback`;
}

export function buildGoogleCalendarAuthUrl(state: string): string {
  const clientId = process.env.GOOGLE_CALENDAR_CLIENT_ID?.trim() || "";
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: googleCallbackUrl(),
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/calendar.events",
      "https://www.googleapis.com/auth/calendar.readonly",
      "https://www.googleapis.com/auth/userinfo.email",
    ].join(" "),
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function buildMicrosoftCalendarAuthUrl(state: string): string {
  const clientId = process.env.MICROSOFT_CALENDAR_CLIENT_ID?.trim() || "";
  const tenant = process.env.MICROSOFT_CALENDAR_TENANT_ID?.trim() || "common";
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: microsoftCallbackUrl(),
    response_type: "code",
    response_mode: "query",
    scope: "offline_access User.Read Calendars.ReadWrite OnlineMeetings.ReadWrite",
    state,
  });
  return `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize?${params.toString()}`;
}

export interface OAuthTokenBundle {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string;
  email: string;
}

export async function exchangeGoogleCode(code: string): Promise<OAuthTokenBundle> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CALENDAR_CLIENT_ID?.trim() || "",
      client_secret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim() || "",
      redirect_uri: googleCallbackUrl(),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Google OAuth token HTTP ${res.status}`);
  const data = (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
  const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${data.access_token}` },
    cache: "no-store",
  });
  const userJson = (await userRes.json().catch(() => ({}))) as { email?: string };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt: new Date(Date.now() + (data.expires_in ?? 3600) * 1000).toISOString(),
    email: userJson.email || "google-calendar@conectado",
  };
}

export async function exchangeMicrosoftCode(code: string): Promise<OAuthTokenBundle> {
  const tenant = process.env.MICROSOFT_CALENDAR_TENANT_ID?.trim() || "common";
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.MICROSOFT_CALENDAR_CLIENT_ID?.trim() || "",
      client_secret: process.env.MICROSOFT_CALENDAR_CLIENT_SECRET?.trim() || "",
      redirect_uri: microsoftCallbackUrl(),
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Microsoft OAuth token HTTP ${res.status}`);
  const data = (await res.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
  const meRes = await fetch("https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", {
    headers: { Authorization: `Bearer ${data.access_token}` },
    cache: "no-store",
  });
  const meJson = (await meRes.json().catch(() => ({}))) as { mail?: string; userPrincipalName?: string };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token ?? null,
    expiresAt: new Date(Date.now() + (data.expires_in ?? 3600) * 1000).toISOString(),
    email: meJson.mail || meJson.userPrincipalName || "outlook-calendar@conectado",
  };
}

export interface StoredCalendarConn {
  id: string;
  workspace_id: string;
  provider: "google" | "outlook";
  account_email: string;
  calendar_id: string | null;
  access_token_enc: string;
  refresh_token_enc: string | null;
  token_expires_at: string | null;
  user_id?: string | null;
}

/** Verifica se a conexão possui token OAuth real (não placeholder estático). */
export function hasRealOAuthToken(conn: Pick<StoredCalendarConn, "access_token_enc" | "refresh_token_enc">): boolean {
  try {
    const plain = decrypt(conn.access_token_enc);
    if (!plain || plain === "calendar_invite_connected") return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Retorna access_token válido para a conexão, renovando automaticamente via refresh_token
 * quando expirado (< 2 min). Nunca registra tokens em log.
 */
export async function ensureValidCalendarAccessToken(conn: StoredCalendarConn): Promise<string | null> {
  if (!hasRealOAuthToken(conn)) return null;
  const expMs = conn.token_expires_at ? Date.parse(conn.token_expires_at) : Number.POSITIVE_INFINITY;
  if (!Number.isNaN(expMs) && expMs - Date.now() > 120_000) {
    return decrypt(conn.access_token_enc);
  }
  if (!conn.refresh_token_enc) {
    return decrypt(conn.access_token_enc);
  }

  const refreshToken = decrypt(conn.refresh_token_enc);
  let newAccessToken: string | null = null;
  let newRefreshToken: string | null = null;
  let expiresIn = 3600;

  if (conn.provider === "google" && isGoogleCalendarConfigured()) {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CALENDAR_CLIENT_ID!.trim(),
        client_secret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET!.trim(),
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      cache: "no-store",
    });
    if (!res.ok) {
      console.error("[calendar/providers] Google OAuth refresh_token falhou: HTTP", res.status);
      return null;
    }
    const json = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number };
    newAccessToken = json.access_token ?? null;
    newRefreshToken = json.refresh_token ?? null;
    expiresIn = json.expires_in ?? 3600;
  } else if (conn.provider === "outlook" && isMicrosoftCalendarConfigured()) {
    const tenant = process.env.MICROSOFT_CALENDAR_TENANT_ID?.trim() || "common";
    const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.MICROSOFT_CALENDAR_CLIENT_ID!.trim(),
        client_secret: process.env.MICROSOFT_CALENDAR_CLIENT_SECRET!.trim(),
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
      cache: "no-store",
    });
    if (!res.ok) {
      console.error("[calendar/providers] Google OAuth refresh_token falhou: HTTP", res.status);
      return null;
    }
    const json = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number };
    newAccessToken = json.access_token ?? null;
    newRefreshToken = json.refresh_token ?? null;
    expiresIn = json.expires_in ?? 3600;
  }

  if (!newAccessToken) return null;

  await admin()
    .from("calendar_connections")
    .update({
      access_token_enc: encrypt(newAccessToken),
      ...(newRefreshToken ? { refresh_token_enc: encrypt(newRefreshToken) } : {}),
      token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", conn.id);

  return newAccessToken;
}

/** Consulta intervalos ocupados reais via Google FreeBusy ou Microsoft Graph getSchedule. */
export async function fetchProviderBusyRanges(
  conn: StoredCalendarConn,
  timeMinIso: string,
  timeMaxIso: string,
  timeZone = "America/Sao_Paulo",
): Promise<BusyRange[]> {
  const token = await ensureValidCalendarAccessToken(conn);
  if (!token) return [];

  if (conn.provider === "google") {
    const calId = conn.calendar_id || "primary";
    const res = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ timeMin: timeMinIso, timeMax: timeMaxIso, timeZone, items: [{ id: calId }] }),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      calendars?: Record<string, { busy?: Array<{ start: string; end: string }> }>;
    };
    return json.calendars?.[calId]?.busy ?? [];
  }

  const res = await fetch("https://graph.microsoft.com/v1.0/me/calendar/getSchedule", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: `outlook.timezone="${timeZone}"`,
    },
    body: JSON.stringify({
      schedules: [conn.account_email],
      startTime: { dateTime: timeMinIso, timeZone: "UTC" },
      endTime: { dateTime: timeMaxIso, timeZone: "UTC" },
      availabilityViewInterval: 30,
    }),
    cache: "no-store",
  });
  if (!res.ok) return [];
  const json = (await res.json()) as {
    value?: Array<{ scheduleItems?: Array<{ start?: { dateTime?: string }; end?: { dateTime?: string } }> }>;
  };
  const items = json.value?.[0]?.scheduleItems ?? [];
  return items
    .filter((i) => i.start?.dateTime && i.end?.dateTime)
    .map((i) => ({ start: i.start!.dateTime!, end: i.end!.dateTime! }));
}

export interface ExternalEventResult {
  providerEventId: string;
  meetingUrl: string | null;
}

/** Cria evento real com sala de vídeo automática (Google Meet ou Microsoft Teams). */
export async function createProviderEvent(
  conn: StoredCalendarConn,
  opts: {
    title: string;
    description: string;
    startIso: string;
    endIso: string;
    attendeeEmail?: string | null;
    isOnline?: boolean;
    timeZone?: string;
  },
): Promise<ExternalEventResult | null> {
  const token = await ensureValidCalendarAccessToken(conn);
  if (!token) return null;
  const tz = opts.timeZone || "America/Sao_Paulo";
  const online = opts.isOnline !== false;

  if (conn.provider === "google") {
    const calId = encodeURIComponent(conn.calendar_id || "primary");
    const url = `https://www.googleapis.com/calendar/v3/calendars/${calId}/events?conferenceDataVersion=1&sendUpdates=all`;
    const body: Record<string, unknown> = {
      summary: opts.title,
      description: opts.description,
      start: { dateTime: opts.startIso, timeZone: tz },
      end: { dateTime: opts.endIso, timeZone: tz },
      ...(opts.attendeeEmail ? { attendees: [{ email: opts.attendeeEmail }] } : {}),
      ...(online
        ? {
            conferenceData: {
              createRequest: {
                requestId: randomUUID(),
                conferenceSolutionKey: { type: "hangoutsMeet" },
              },
            },
          }
        : {}),
    };
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      console.error("[calendar/providers] Google Calendar createEvent falhou:", res.status, errBody.slice(0, 300));
      return null;
    }
    const data = (await res.json()) as {
      id: string;
      hangoutLink?: string;
      htmlLink?: string;
      conferenceData?: { entryPoints?: Array<{ entryPointType?: string; uri?: string }> };
    };
    const meetUri =
      data.hangoutLink ||
      data.conferenceData?.entryPoints?.find((e) => e.entryPointType === "video")?.uri ||
      data.htmlLink ||
      null;
    return { providerEventId: data.id, meetingUrl: meetUri };
  }

  const res = await fetch("https://graph.microsoft.com/v1.0/me/events", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      subject: opts.title,
      body: { contentType: "Text", content: opts.description },
      start: { dateTime: opts.startIso, timeZone: "UTC" },
      end: { dateTime: opts.endIso, timeZone: "UTC" },
      ...(opts.attendeeEmail
        ? { attendees: [{ emailAddress: { address: opts.attendeeEmail }, type: "required" }] }
        : {}),
      isOnlineMeeting: online,
      ...(online ? { onlineMeetingProvider: "teamsForBusiness" } : {}),
    }),
    cache: "no-store",
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => "");
    console.error("[calendar/providers] Microsoft Graph createEvent falhou:", res.status, errBody.slice(0, 300));
    return null;
  }
  const data = (await res.json()) as {
    id: string;
    onlineMeeting?: { joinUrl?: string };
    webLink?: string;
  };
  return {
    providerEventId: data.id,
    meetingUrl: data.onlineMeeting?.joinUrl || data.webLink || null,
  };
}

/** Cancela ou remarca um evento existente no provedor (Google ou Microsoft). */
export async function syncProviderEventUpdate(
  conn: StoredCalendarConn,
  providerEventId: string,
  action: "cancel" | "reschedule",
  newTimes?: { startIso: string; endIso: string; timeZone?: string },
): Promise<boolean> {
  const token = await ensureValidCalendarAccessToken(conn);
  if (!token || !providerEventId) return false;

  if (conn.provider === "google") {
    const calId = encodeURIComponent(conn.calendar_id || "primary");
    const evId = encodeURIComponent(providerEventId);
    if (action === "cancel") {
      const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calId}/events/${evId}?sendUpdates=all`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      return res.ok || res.status === 410;
    }
    if (!newTimes) return false;
    const tz = newTimes.timeZone || "America/Sao_Paulo";
    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${calId}/events/${evId}?sendUpdates=all`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        start: { dateTime: newTimes.startIso, timeZone: tz },
        end: { dateTime: newTimes.endIso, timeZone: tz },
      }),
      cache: "no-store",
    });
    return res.ok;
  }

  const evId = encodeURIComponent(providerEventId);
  if (action === "cancel") {
    const res = await fetch(`https://graph.microsoft.com/v1.0/me/events/${evId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    return res.ok || res.status === 404;
  }
  if (!newTimes) return false;
  const res = await fetch(`https://graph.microsoft.com/v1.0/me/events/${evId}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      start: { dateTime: newTimes.startIso, timeZone: "UTC" },
      end: { dateTime: newTimes.endIso, timeZone: "UTC" },
    }),
    cache: "no-store",
  });
  return res.ok;
}
