import "server-only";
import { cache } from "react";
import { requireSession } from "../supabase/server";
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

/** Sessão + perfil de acesso do membro (reutiliza sessão em cache, sem queries extras). */
export const getCrmContext = cache(async (): Promise<CrmContext> => {
  const session = await requireSession();
  const profile = session.workspace.isSuperAdmin
    ? "administrador"
    : normalizeProfile(session.accessProfile ?? undefined, session.role ?? undefined);

  return {
    userId: session.user.id,
    userEmail: session.user.email ?? "",
    workspaceId: session.workspaceId,
    workspaceName: session.workspaceName,
    profile,
    isSuperAdmin: session.workspace.isSuperAdmin,
    settings: session.settings,
    can: (resource, action) => can(profile, resource, action),
  };
});

export class ForbiddenError extends Error {}

export function isAdminUser(ctx: Pick<CrmContext, "profile" | "isSuperAdmin">): boolean {
  return ctx.isSuperAdmin || ctx.profile === "administrador";
}

export function assertAdminForDelete(
  ctx: Pick<CrmContext, "profile" | "isSuperAdmin">,
  message = "Apenas Administradores ou Admin Global podem excluir registros. Utilize a opção Arquivar.",
) {
  if (!isAdminUser(ctx)) {
    throw new ForbiddenError(message);
  }
}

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
