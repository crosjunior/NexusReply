import "server-only";
import { admin } from "../supabase/admin";
import { invalidateNotificationsCache } from "../cache/server-ttl";

/** Trilha de auditoria (PRD §2.7.15 / §19.6). Falhas não interrompem a operação. */
export async function logAudit(
  workspaceId: string,
  entry: {
    actorUserId?: string | null;
    actorEmail?: string | null;
    action: string;
    entity: string;
    entityId?: string | null;
    summary?: string;
    before?: unknown;
    after?: unknown;
    source?: "ui" | "api" | "automation" | "ai" | "system" | "portal";
    severity?: "info" | "warning" | "critical";
  },
) {
  try {
    await admin()
      .from("audit_logs")
      .insert({
        workspace_id: workspaceId,
        actor_user_id: entry.actorUserId ?? null,
        actor_email: entry.actorEmail ?? null,
        action: entry.action,
        entity: entry.entity,
        entity_id: entry.entityId ?? null,
        summary: entry.summary ?? null,
        before: maskSecrets(entry.before),
        after: maskSecrets(entry.after),
        source: entry.source ?? "ui",
        severity: entry.severity ?? "info",
      });
  } catch (err) {
    console.warn("[audit] falha ao registrar", err);
  }
}

const SECRET_KEYS = /(token|secret|password|senha|api_key|apikey|access_token_enc|refresh_token)/i;

export function maskSecrets(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map(maskSecrets);
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEYS.test(k) ? "••••••" : maskSecrets(v)]),
    );
  }
  return value;
}

/** Central de notificações in-app (PRD §21). */
export async function notify(
  workspaceId: string,
  n: { type: string; title: string; body?: string; link?: string; severity?: "info" | "warning" | "critical"; userId?: string | null },
) {
  try {
    await admin()
      .from("notifications")
      .insert({
        workspace_id: workspaceId,
        user_id: n.userId ?? null,
        type: n.type,
        title: n.title.slice(0, 200),
        body: n.body?.slice(0, 1000) ?? null,
        link: n.link ?? null,
        severity: n.severity ?? "info",
      });
    invalidateNotificationsCache(workspaceId);
  } catch (err) {
    console.warn("[notify] falha", err);
  }
}
