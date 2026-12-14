import { NextResponse, type NextRequest } from "next/server";
import { encrypt, readState } from "@/lib/crypto";
import { env } from "@/lib/env";
import { admin } from "@/lib/supabase/admin";
import { exchangeMicrosoftCode } from "@/lib/calendar/providers";
import { logAudit } from "@/lib/crm/audit";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const baseRedirect = `${env.appUrl}/app/company?aba=user_profile`;

  if (!code || !state) {
    return NextResponse.redirect(`${baseRedirect}&calendar=error`);
  }
  const parsed = readState(state);
  if (!parsed?.ws || !parsed?.uid || parsed.provider !== "outlook") {
    return NextResponse.redirect(`${baseRedirect}&calendar=invalid_state`);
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

    return NextResponse.redirect(`${baseRedirect}&calendar=connected`);
  } catch (err) {
    console.warn("[calendar/microsoft/callback] falha na autenticação OAuth:", err instanceof Error ? err.message : "erro");
    return NextResponse.redirect(`${baseRedirect}&calendar=error`);
  }
}
