import { NextResponse, type NextRequest } from "next/server";
import { encrypt, readState } from "@/lib/crypto";
import { env } from "@/lib/env";
import { admin } from "@/lib/supabase/admin";
import { exchangeMicrosoftCode } from "@/lib/calendar/providers";
import { logAudit } from "@/lib/crm/audit";

export const runtime = "nodejs";

function buildRedirect(returnTo: string | undefined, status: "connected" | "error" | "invalid_state", email?: string) {
  if (returnTo === "connections") {
    const base = `${env.appUrl}/app/agents?tab=connections&subtab=calendar`;
    if (status === "connected") {
      return `${base}&connected=${encodeURIComponent(`Microsoft Outlook conectado (${email || "OAuth"})`)}`;
    }
    return `${base}&error=${encodeURIComponent(status === "invalid_state" ? "Sessão OAuth da Microsoft expirada. Tente novamente." : "Falha ao conectar Microsoft Outlook.")}`;
  }
  return `${env.appUrl}/app/company?aba=user_profile&calendar=${status}`;
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");

  if (!code || !state) {
    return NextResponse.redirect(buildRedirect(undefined, "error"));
  }
  const parsed = readState(state);
  if (!parsed?.ws || !parsed?.uid || parsed.provider !== "outlook") {
    return NextResponse.redirect(buildRedirect(parsed?.rt, "invalid_state"));
  }

  try {
    const bundle = await exchangeMicrosoftCode(code);
    const db = admin();

    const { data: existing } = await db
      .from("calendar_connections")
      .select("id")
      .eq("workspace_id", parsed.ws)
      .eq("provider", "outlook")
      .eq("account_email", bundle.email)
      .maybeSingle();

    const basePayload = {
      workspace_id: parsed.ws,
      provider: "outlook" as const,
      account_email: bundle.email,
      calendar_id: "primary",
      access_token_enc: encrypt(bundle.accessToken),
      ...(bundle.refreshToken ? { refresh_token_enc: encrypt(bundle.refreshToken) } : {}),
      token_expires_at: bundle.expiresAt,
      status: "active" as const,
      updated_at: new Date().toISOString(),
    };

    const withUser = { ...basePayload, user_id: parsed.uid };
    if (existing?.id) {
      const up = await db.from("calendar_connections").update(withUser).eq("id", existing.id);
      if (up.error && /user_id/i.test(up.error.message ?? "")) {
        await db.from("calendar_connections").update(basePayload).eq("id", existing.id);
      }
    } else {
      const ins = await db.from("calendar_connections").insert(withUser);
      if (ins.error && /user_id/i.test(ins.error.message ?? "")) {
        await db.from("calendar_connections").insert(basePayload);
      }
    }

    await logAudit(parsed.ws, {
      actorUserId: parsed.uid,
      action: "connect",
      entity: "calendar_connection",
      summary: `Agenda Microsoft conectada via OAuth (${bundle.email})`,
    });

    return NextResponse.redirect(buildRedirect(parsed.rt, "connected", bundle.email));
  } catch (err) {
    console.warn("[calendar/microsoft/callback] falha na autenticação OAuth:", err instanceof Error ? err.message : "erro");
    return NextResponse.redirect(buildRedirect(parsed.rt, "error"));
  }
}
