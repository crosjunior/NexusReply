import "server-only";
import { requireSession } from "../supabase/server";
import { admin } from "../supabase/admin";
import { can, normalizeProfile, type AccessProfile, type Action, type Resource } from "./rbac";

export interface CrmContext {
  userId: string;
  userEmail: string;
  workspaceId: string;
  workspaceName: string;
  profile: AccessProfile;
  isSuperAdmin: boolean;
  settings: Record<string, unknown>;
  can: (resource: Resource, action: Action) => boolean;
}

/** Sessão + perfil de acesso do membro (tenant derivado da sessão, nunca do cliente). */
export async function getCrmContext(): Promise<CrmContext> {
  const session = await requireSession();
  const db = admin();
  const [{ data: member }, { data: ws }] = await Promise.all([
    db
      .from("workspace_members")
      .select("role, access_profile, status")
      .eq("workspace_id", session.workspaceId)
      .eq("user_id", session.user.id)
      .maybeSingle(),
    db.from("workspaces").select("settings").eq("id", session.workspaceId).maybeSingle(),
  ]);

  const profile = session.workspace.isSuperAdmin
    ? "administrador"
    : normalizeProfile(member?.access_profile as string | undefined, member?.role as string | undefined);

  return {
    userId: session.user.id,
    userEmail: session.user.email ?? "",
    workspaceId: session.workspaceId,
    workspaceName: session.workspaceName,
    profile,
    isSuperAdmin: session.workspace.isSuperAdmin,
    settings: ((ws?.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>,
    can: (resource, action) => can(profile, resource, action),
  };
}

export class ForbiddenError extends Error {}

export function assertCan(ctx: CrmContext, resource: Resource, action: Action) {
  if (!ctx.can(resource, action)) {
    throw new ForbiddenError("Seu perfil de acesso não permite esta ação.");
  }
}

/** Resultado padrão das server actions. */
export type ActionResult<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

export function fail(err: unknown): { ok: false; error: string } {
  if (err instanceof ForbiddenError) return { ok: false, error: err.message };
  const msg = err instanceof Error ? err.message : String(err);
  console.error("[crm action]", msg);
  return { ok: false, error: msg || "Erro inesperado." };
}
