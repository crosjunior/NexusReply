import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/supabase/server";
import { signState } from "@/lib/crypto";
import { env } from "@/lib/env";
import { buildMicrosoftCalendarAuthUrl, isMicrosoftCalendarConfigured } from "@/lib/calendar/providers";

export const runtime = "nodejs";

export async function GET() {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.redirect(`${env.appUrl}/login`);
  if (!isMicrosoftCalendarConfigured()) {
    return NextResponse.redirect(`${env.appUrl}/app/company?aba=user_profile&calendar=unconfigured`);
  }
  const state = signState({ ws: ctx.workspaceId, uid: ctx.user.id, provider: "outlook" });
  return NextResponse.redirect(buildMicrosoftCalendarAuthUrl(state));
}
