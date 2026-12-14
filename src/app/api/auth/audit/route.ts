import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { logAudit } from "@/lib/crm/audit";

export const runtime = "nodejs";

type AuthAuditEvent =
  | "login_success"
  | "login_failed"
  | "mfa_verified"
  | "mfa_failed"
  | "mfa_enrolled"
  | "mfa_unenrolled";

const ALLOWED_EVENTS = new Set<AuthAuditEvent>([
  "login_success",
  "login_failed",
  "mfa_verified",
  "mfa_failed",
  "mfa_enrolled",
  "mfa_unenrolled",
]);

const EVENT_SUMMARY: Record<AuthAuditEvent, { action: string; summary: string; severity: "info" | "warning" }> = {
  login_success: { action: "login", summary: "Login realizado na plataforma", severity: "info" },
  login_failed: { action: "login_failed", summary: "Tentativa de login com falha", severity: "warning" },
  mfa_verified: { action: "mfa_verified", summary: "Verificação MFA (TOTP) concluída no login", severity: "info" },
  mfa_failed: { action: "mfa_failed", summary: "Código MFA (TOTP) inválido no login", severity: "warning" },
  mfa_enrolled: { action: "mfa_enabled", summary: "Autenticação em duas etapas (MFA) ativada pelo usuário", severity: "info" },
  mfa_unenrolled: { action: "mfa_disabled", summary: "Autenticação em duas etapas (MFA) desativada pelo usuário", severity: "warning" },
};

/**
 * Registra eventos de login e MFA na trilha de auditoria dos workspaces do usuário.
 * Nunca falha nem expõe existência de e-mails na resposta.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      event?: string;
      email?: string;
      reason?: string;
    };
    const event = body?.event as AuthAuditEvent | undefined;
    if (!event || !ALLOWED_EVENTS.has(event)) {
      return NextResponse.json({ ok: true });
    }

    const meta = EVENT_SUMMARY[event];
    const db = admin();

    if (event === "login_failed") {
      const cleanEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (cleanEmail && cleanEmail.includes("@")) {
        const { data: memberships } = await db
          .from("workspace_members")
          .select("workspace_id, user_id")
          .eq("email", cleanEmail)
          .limit(5);

        for (const m of memberships ?? []) {
          await logAudit(m.workspace_id as string, {
            actorUserId: (m.user_id as string) ?? null,
            actorEmail: cleanEmail,
            action: meta.action,
            entity: "auth_session",
            summary: meta.summary,
            after: body.reason ? { reason: String(body.reason).slice(0, 120) } : undefined,
            source: "api",
            severity: meta.severity,
          });
        }
      }
      return NextResponse.json({ ok: true });
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: true });

    const { data: memberships } = await db
      .from("workspace_members")
      .select("workspace_id")
      .eq("user_id", user.id)
      .limit(10);

    for (const m of memberships ?? []) {
      await logAudit(m.workspace_id as string, {
        actorUserId: user.id,
        actorEmail: user.email ?? null,
        action: meta.action,
        entity: "auth_session",
        entityId: user.id,
        summary: meta.summary,
        source: "api",
        severity: meta.severity,
      });
    }
  } catch (err) {
    console.warn("[auth/audit] erro ignorado:", err);
  }

  return NextResponse.json({ ok: true });
}
