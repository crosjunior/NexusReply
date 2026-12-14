import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { shouldChallengeMfa } from "@/lib/crm/mfa";
import { logAudit } from "@/lib/crm/audit";

/** Confirmação de e-mail / magic link / OAuth do Supabase Auth. */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const rawNext = req.nextUrl.searchParams.get("next") ?? "/app";
  const safeNext = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/app";

  if (code) {
    const supabase = await createClient();
    await supabase.auth.exchangeCodeForSession(code);

    try {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (shouldChallengeMfa(aal)) {
        const mfaUrl = new URL("/login", req.url);
        mfaUrl.searchParams.set("mfa", "1");
        mfaUrl.searchParams.set("next", safeNext);
        return NextResponse.redirect(mfaUrl);
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const { data: memberships } = await admin()
          .from("workspace_members")
          .select("workspace_id")
          .eq("user_id", user.id)
          .limit(5);
        for (const m of memberships ?? []) {
          await logAudit(m.workspace_id as string, {
            actorUserId: user.id,
            actorEmail: user.email ?? null,
            action: "login",
            entity: "auth_session",
            entityId: user.id,
            summary: "Login via OAuth/Link concluído",
            source: "api",
          });
        }
      }
    } catch {
      // Nunca impede o retorno do callback
    }
  }
  return NextResponse.redirect(new URL(safeNext, req.url));
}
