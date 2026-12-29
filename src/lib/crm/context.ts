import "server-only";
import { cache } from "react";
import { canMutateCompany, type AccessibleCompany, type CompanyAccessLevel, type WorkspaceViewMode } from "../company/rules";
import { reportSystemErrorAsync } from "../errors/service";
import { FRIENDLY_INSTABILITY_MESSAGE, type ErrorForensicContext } from "../errors/types";
import { requireSession } from "../supabase/server";
import { can, normalizeProfile, type AccessProfile, type Action, type Resource } from "./rbac";

export interface CrmContext {
  userId: string;
  userEmail: string;
  workspaceId: string;
  workspaceName: string;
  profile: AccessProfile;
  isSuperAdmin: boolean;
  companyAccessLevel: CompanyAccessLevel;
  isReadOnlyGroupViewer: boolean;
  accessibleCompanies: AccessibleCompany[];
  viewMode: WorkspaceViewMode;
  selectedWorkspaceIds: string[];
  isWorkspaceAdmin: boolean;
  workspaceGroupName: string;
  workspaceGroupLogoUrl: string | null;
  companyNameById: Record<string, string>;
  settings: Record<string, unknown>;
  can: (resource: Resource, action: Action) => boolean;
}

/** Sessão + perfil de acesso do membro (reutiliza sessão em cache, sem queries extras). */
export const getCrmContext = cache(async (): Promise<CrmContext> => {
  const session = await requireSession();
  const isReadOnlyGroupViewer = Boolean(session.isReadOnlyGroupViewer);
  const profile: AccessProfile = isReadOnlyGroupViewer
    ? "diretor"
    : session.workspace.isSuperAdmin
      ? "administrador"
      : normalizeProfile(session.accessProfile ?? undefined, session.role ?? undefined);

  return {
    userId: session.user.id,
    userEmail: session.user.email ?? "",
    workspaceId: session.workspaceId,
    workspaceName: session.workspaceName,
    profile,
    isSuperAdmin: session.workspace.isSuperAdmin,
    companyAccessLevel: session.companyAccessLevel ?? "admin",
    isReadOnlyGroupViewer,
    accessibleCompanies: session.accessibleCompanies ?? [],
    viewMode: session.viewMode ?? "company",
    selectedWorkspaceIds: session.selectedWorkspaceIds ?? [session.workspaceId],
    isWorkspaceAdmin: Boolean(session.isWorkspaceAdmin),
    workspaceGroupName: session.workspaceGroupName ?? "Workspace",
    workspaceGroupLogoUrl: session.workspaceGroupLogoUrl ?? null,
    companyNameById: session.companyNameById ?? { [session.workspaceId]: session.workspaceName },
    settings: session.settings,
    can: (resource, action) => {
      if (!canMutateCompany(session.companyAccessLevel ?? "admin") && action !== "R") {
        return false;
      }
      return can(profile, resource, action);
    },
  };
});

export class ForbiddenError extends Error {}

export function isAdminUser(ctx: Pick<CrmContext, "profile" | "isSuperAdmin" | "isReadOnlyGroupViewer">): boolean {
  if (ctx.isReadOnlyGroupViewer) return false;
  return ctx.isSuperAdmin || ctx.profile === "administrador";
}

export { canTransferContacts } from "./profile-access";

export function assertAdminForDelete(
  ctx: Pick<CrmContext, "profile" | "isSuperAdmin" | "isReadOnlyGroupViewer">,
  message = "Apenas Administradores ou Admin Global podem excluir registros. Utilize a opção Arquivar.",
) {
  if (!isAdminUser(ctx)) {
    throw new ForbiddenError(message);
  }
}

export function assertCan(ctx: CrmContext, resource: Resource, action: Action) {
  if (ctx.isReadOnlyGroupViewer && action !== "R") {
    throw new ForbiddenError(
      "Você está visualizando esta empresa pelo Grupo em modo somente leitura. Apenas administradores desta empresa podem alterar informações.",
    );
  }
  if (!ctx.can(resource, action)) {
    throw new ForbiddenError("Seu perfil de acesso não permite esta ação.");
  }
}

/** Resultado padrão das server actions. */
export type ActionResult<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; error: string };

export interface FailErrorOptions {
  codigo?: string;
  workspaceId?: string;
  workspaceName?: string | null;
  userId?: string | null;
  userEmail?: string | null;
  canal?: string;
  forensic?: ErrorForensicContext;
}

export function fail(err: unknown, options?: FailErrorOptions): { ok: false; error: string } {
  if (err instanceof ForbiddenError) return { ok: false, error: err.message };
  const msg = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? err.stack : undefined;
  console.error("[crm action]", msg);

  if (options?.workspaceId) {
    reportSystemErrorAsync({
      workspaceId: options.workspaceId,
      workspaceName: options.workspaceName ?? null,
      codigo: options.codigo || "[CRM:ACTION_ERR]",
      descricao: `Falha em ação CRM: ${msg.slice(0, 220)}`,
      origem: options.forensic?.screen ?? null,
      canal: options.canal || "crm",
      severidade: "high",
      reportadoPorUserId: options.userId ?? null,
      reportadoPorEmail: options.userEmail ?? null,
      forensic: {
        ...options.forensic,
        logs: options.forensic?.logs ?? [msg, stack].filter(Boolean).join("\n"),
      },
    });
  }

  return { ok: false, error: FRIENDLY_INSTABILITY_MESSAGE };
}
