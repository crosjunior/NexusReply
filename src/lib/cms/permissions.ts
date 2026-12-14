import "server-only";
import { cache } from "react";
import { requireSession } from "../supabase/server";
import { admin } from "../supabase/admin";
import { ForbiddenError } from "../crm/context";
import { normalizeProfile } from "../crm/rbac";
import type { CmsPapel } from "./types";

export type CmsEffectiveRole = CmsPapel | "visualizador";

export function resolveCmsEffectiveRole(opts: {
  isReadOnlyGroupViewer?: boolean;
  isSuperAdmin?: boolean;
  accessProfile?: string | null;
  role?: string | null;
  cmsPapelDb?: CmsPapel | null;
}): { cmsPapel: CmsEffectiveRole; isReadOnly: boolean } {
  const legacyProfile = normalizeProfile(opts.accessProfile ?? undefined, opts.role ?? undefined);
  const isReadOnly =
    Boolean(opts.isReadOnlyGroupViewer) || (!opts.isSuperAdmin && legacyProfile === "visualizador");

  if (isReadOnly) {
    return { cmsPapel: "visualizador", isReadOnly: true };
  }
  if (opts.isSuperAdmin) {
    return { cmsPapel: "admin_geral", isReadOnly: false };
  }
  if (opts.cmsPapelDb) {
    return { cmsPapel: opts.cmsPapelDb, isReadOnly: false };
  }
  if (legacyProfile === "administrador") {
    return { cmsPapel: "admin_geral", isReadOnly: false };
  }
  if (legacyProfile === "gestor" || legacyProfile === "diretor") {
    return { cmsPapel: "gestor_unidade", isReadOnly: false };
  }
  return { cmsPapel: "editor_conteudo", isReadOnly: false };
}

export interface CmsSessionContext {
  userId: string;
  userEmail: string;
  workspaceId: string;
  workspaceName: string;
  isSuperAdmin: boolean;
  isReadOnly: boolean;
  cmsPapel: CmsEffectiveRole;
  empreendimentosPermitidos: string[];
}

export function canAccessEmpreendimento(
  perm: { cmsPapel: CmsEffectiveRole; empreendimentosPermitidos: string[] },
  empreendimentoId: string,
): boolean {
  if (perm.cmsPapel === "admin_geral") return true;
  if (perm.cmsPapel === "visualizador") {
    return perm.empreendimentosPermitidos.length === 0 || perm.empreendimentosPermitidos.includes(empreendimentoId);
  }
  return perm.empreendimentosPermitidos.includes(empreendimentoId);
}

/** Resolve o contexto CMS do usuário logado com papel e unidades permitidas. */
export const getCmsSessionContext = cache(async (): Promise<CmsSessionContext> => {
  const session = await requireSession();
  const db = admin();

  let cmsPapelDb: CmsPapel | null = null;
  let permitidos: string[] = [];

  const { data: row, error } = await db
    .from("workspace_members")
    .select("cms_papel, empreendimentos_permitidos, access_profile, role")
    .eq("workspace_id", session.workspaceId)
    .eq("user_id", session.user.id)
    .maybeSingle();

  if (!error && row) {
    const rawPapel = row.cms_papel as string | null | undefined;
    if (rawPapel === "admin_geral" || rawPapel === "gestor_unidade" || rawPapel === "editor_conteudo") {
      cmsPapelDb = rawPapel;
    }
    if (Array.isArray(row.empreendimentos_permitidos)) {
      permitidos = row.empreendimentos_permitidos.map(String);
    }
  }

  const { cmsPapel: resolvedPapel, isReadOnly } = resolveCmsEffectiveRole({
    isReadOnlyGroupViewer: session.isReadOnlyGroupViewer,
    isSuperAdmin: session.workspace.isSuperAdmin,
    accessProfile: session.accessProfile,
    role: session.role,
    cmsPapelDb,
  });

  return {
    userId: session.user.id,
    userEmail: session.user.email ?? "",
    workspaceId: session.workspaceId,
    workspaceName: session.workspaceName,
    isSuperAdmin: session.workspace.isSuperAdmin,
    isReadOnly,
    cmsPapel: resolvedPapel,
    empreendimentosPermitidos: permitidos,
  };
});

export function assertCmsAdminGeral(ctx: CmsSessionContext) {
  if (ctx.isReadOnly || ctx.cmsPapel !== "admin_geral") {
    throw new ForbiddenError("Apenas Administradores Gerais do CMS podem realizar esta ação.");
  }
}

export async function assertEmpreendimentoAccess(
  ctx: CmsSessionContext,
  empreendimentoId: string,
): Promise<{ id: string; workspace_id: string; slug: string; nome: string }> {
  if (ctx.isReadOnly || ctx.cmsPapel === "visualizador") {
    throw new ForbiddenError("Seu perfil de acesso permite apenas visualização no CMS.");
  }
  if (!canAccessEmpreendimento(ctx, empreendimentoId)) {
    throw new ForbiddenError("Você não tem permissão para gerenciar este empreendimento.");
  }
  const { data: emp, error } = await admin()
    .from("empreendimentos")
    .select("id, workspace_id, slug, nome")
    .eq("id", empreendimentoId)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();

  if (error || !emp) {
    throw new ForbiddenError("Empreendimento não encontrado neste workspace.");
  }
  return emp as { id: string; workspace_id: string; slug: string; nome: string };
}
