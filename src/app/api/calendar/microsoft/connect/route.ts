import { NextResponse, type NextRequest } from "next/server";
import { getSessionContext } from "@/lib/supabase/server";
import { signState } from "@/lib/crypto";
import { env } from "@/lib/env";
import { buildMicrosoftCalendarAuthUrl, isMicrosoftCalendarConfigured } from "@/lib/calendar/providers";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const ctx = await getSessionContext();
  if (!ctx) return NextResponse.redirect(`${env.appUrl}/login`);
  const returnTo = req.nextUrl.searchParams.get("returnTo") === "connections" ? "connections" : "profile";
  if (!isMicrosoftCalendarConfigured()) {
    const fallbackUrl =
      returnTo === "connections"
        ? `${env.appUrl}/app/agents?tab=connections&subtab=calendar&error=${encodeURIComponent("Microsoft Calendar OAuth não configurado no servidor.")}`
        : `${env.appUrl}/app/company?aba=user_profile&calendar=unconfigured`;
    return NextResponse.redirect(fallbackUrl);
  }
  const state = signState({ ws: ctx.workspaceId, uid: ctx.user.id, provider: "outlook", rt: returnTo });
  return NextResponse.redirect(buildMicrosoftCalendarAuthUrl(state));
}
