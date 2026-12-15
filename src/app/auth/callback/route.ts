import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { shouldChallengeMfa } from "@/lib/crm/mfa";
import { logAudit } from "@/lib/crm/audit";
import { listAccessibleCompaniesForUser, loadUserProfile } from "@/lib/company/multi-company";
import {
  ACTIVE_COMPANY_COOKIE,
  WORKSPACE_SELECTED_IDS_COOKIE,
  WORKSPACE_VIEW_MODE_COOKIE,
  resolveWorkspaceViewScope,
} from "@/lib/company/rules";
import { ACTIVE_SLUG_COOKIE } from "@/lib/company/slug";
import { isPlatformSuperAdmin } from "@/lib/platform/super-admin";

/** Confirmação de e-mail / magic link / OAuth do Supabase Auth. */
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const rawNext = req.nextUrl.searchParams.get("next");
  const safeNext = rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/app";
  let finalRedirect = safeNext;

  const cookiesToSet: Array<{ name: string; value: string }> = [];
  const cookiesToDelete: string[] = [];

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

        if (!rawNext || rawNext === "/app") {
          const isSuperAdmin = isPlatformSuperAdmin(user.email);
          const companies = await listAccessibleCompaniesForUser(user.id, user.email, isSuperAdmin);
          const metaDefault = (user.user_metadata?.default_entry_mode as string | undefined) ?? null;
          const profile = await loadUserProfile(user.id, user.email ?? "", metaDefault);
          const pref = profile.default_entry_mode?.trim() || null;

          if (pref === "workspace") {
            const scope = resolveWorkspaceViewScope({
              accessibleCompanies: companies,
              activeWorkspaceId: companies[0]?.workspaceId || "",
              rawViewMode: "workspace",
              isSuperAdmin,
            });
            if (scope.isWorkspaceAdmin) {
              cookiesToSet.push({ name: WORKSPACE_VIEW_MODE_COOKIE, value: "workspace" });
              cookiesToDelete.push(WORKSPACE_SELECTED_IDS_COOKIE, ACTIVE_SLUG_COOKIE);
              finalRedirect = "/app";
            }
          } else if (pref) {
            const target = companies.find((c) => c.workspaceId === pref);
            if (target) {
              cookiesToSet.push(
                { name: ACTIVE_COMPANY_COOKIE, value: target.workspaceId },
                { name: WORKSPACE_VIEW_MODE_COOKIE, value: "company" },
              );
              cookiesToDelete.push(WORKSPACE_SELECTED_IDS_COOKIE);
              if (target.slug) {
                cookiesToSet.push({ name: ACTIVE_SLUG_COOKIE, value: target.slug });
                finalRedirect = `/${target.slug}`;
              } else {
                cookiesToDelete.push(ACTIVE_SLUG_COOKIE);
              }
            }
          }
        }
      }
    } catch {
      // Nunca impede o retorno do callback
    }
  }

  const res = NextResponse.redirect(new URL(finalRedirect, req.url));
  for (const c of cookiesToSet) {
    res.cookies.set(c.name, c.value, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
  }
  for (const name of cookiesToDelete) {
    res.cookies.delete(name);
  }
  return res;
}
