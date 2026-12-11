"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { requireSession } from "@/lib/supabase/server";
import { fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import { invalidateUserCompanyCache, invalidateWorkspaceCache } from "@/lib/cache/server-ttl";
import {
  ACTIVE_COMPANY_COOKIE,
  canApproveGroupLink,
  normalizeCnpjDigits,
  type GroupAccessMode,
  type GroupLinkDirection,
} from "@/lib/company/rules";
import { listAccessibleCompaniesForUser } from "@/lib/company/multi-company";

const GROUP_INVITE_TTL_DAYS = 7;

export async function switchActiveCompanyAction(targetWorkspaceId: string): Promise<ActionResult> {
  try {
    const session = await requireSession();
    const cleanId = targetWorkspaceId.trim();
    if (!cleanId) return { ok: false, error: "Empresa inválida." };

    const companies = await listAccessibleCompaniesForUser(
      session.user.id,
      session.user.email,
      session.workspace.isSuperAdmin,
    );
    const allowed = companies.some((c) => c.workspaceId === cleanId);
    if (!allowed) {
      return { ok: false, error: "Você não possui permissão para acessar esta empresa." };
    }

    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_COMPANY_COOKIE, cleanId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });

    invalidateUserCompanyCache(session.user.id);
    revalidatePath("/app", "layout");
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function saveUserProfileAction(input: {
  full_name: string;
  email: string;
  company_name?: string;
  job_title?: string;
  department?: string;
  avatar_url?: string;
  bio?: string;
  phone?: string;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    const fullName = input.full_name.trim();
    const email = (input.email.trim() || ctx.userEmail).toLowerCase();
    if (!fullName || !email.includes("@")) {
      return { ok: false, error: "Informe nome completo e um e-mail válido." };
    }

    const db = admin();
    const { error } = await db.from("user_profiles").upsert({
      user_id: ctx.userId,
      full_name: fullName,
      email,
      company_name: input.company_name?.trim() || null,
      job_title: input.job_title?.trim() || null,
      department: input.department?.trim() || null,
      avatar_url: input.avatar_url?.trim() || null,
      bio: input.bio?.trim() || null,
      phone: input.phone?.trim() || null,
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;

    // Atualiza também display_name e job_title nos vínculos ativos de workspace_members
    await db
      .from("workspace_members")
      .update({
        display_name: fullName,
        job_title: input.job_title?.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", ctx.userId);

    invalidateUserCompanyCache(ctx.userId);
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function createCompanyWorkspaceAction(input: {
  name: string;
  legal_name?: string;
  trade_name?: string;
  cnpj?: string;
  segment?: string;
  company_size?: string;
  service_nature?: string;
  website?: string;
  phone?: string;
  contact_email?: string;
  groupId?: string;
}): Promise<ActionResult<{ workspaceId: string }>> {
  try {
    const session = await requireSession();
    const cleanName = (input.trade_name || input.name).trim();
    if (!cleanName) return { ok: false, error: "Informe o nome da empresa." };

    const cleanCnpj = input.cnpj?.trim() ? normalizeCnpjDigits(input.cnpj) : null;
    if (input.cnpj?.trim() && !cleanCnpj) {
      return { ok: false, error: "CNPJ inválido. Informe os 14 dígitos." };
    }

    const db = admin();
    if (cleanCnpj) {
      const { data: dup } = await db
        .from("workspaces")
        .select("id")
        .eq("cnpj", cleanCnpj)
        .limit(1)
        .maybeSingle();
      if (dup) {
        return {
          ok: false,
          error: "Já existe uma empresa cadastrada com este CNPJ. Caso pertença a outro administrador, envie um convite pelo Grupo.",
        };
      }
    }

    const { data: created, error: createErr } = await db
      .from("workspaces")
      .insert({
        name: input.name.trim() || cleanName,
        legal_name: input.legal_name?.trim() || null,
        trade_name: input.trade_name?.trim() || cleanName,
        cnpj: cleanCnpj,
        segment: input.segment?.trim() || null,
        company_size: input.company_size?.trim() || null,
        service_nature: input.service_nature?.trim() || "Misto (Comercial + Suporte)",
        website: input.website?.trim() || null,
        phone: input.phone?.trim() || null,
        contact_email: input.contact_email?.trim() || session.user.email || null,
        owner_id: session.user.id,
        timezone: "America/Sao_Paulo",
      })
      .select("id")
      .single();

    if (createErr || !created) {
      throw new Error(createErr?.message || "Não foi possível cadastrar a empresa.");
    }

    const newWsId = created.id as string;

    // Quem cria a empresa se torna Admin com poderes totais sobre ela
    const { error: memErr } = await db.from("workspace_members").insert({
      workspace_id: newWsId,
      user_id: session.user.id,
      role: "owner",
      access_profile: "administrador",
      status: "active",
      email: session.user.email?.toLowerCase() ?? null,
    });
    if (memErr) throw memErr;

    await ensureCrmDefaults(newWsId);

    // Se criada a partir de um Grupo onde o usuário é Admin, vincula com acesso full_admin automaticamente
    if (input.groupId?.trim()) {
      const { data: gAdmin } = await db
        .from("workspace_group_admins")
        .select("role")
        .eq("group_id", input.groupId.trim())
        .eq("user_id", session.user.id)
        .maybeSingle();

      if (gAdmin) {
        await db.from("workspace_group_companies").insert({
          group_id: input.groupId.trim(),
          workspace_id: newWsId,
          status: "accepted",
          access_mode: "full_admin",
          direction: "group_invite",
          requested_by_user_id: session.user.id,
          requested_by_email: session.user.email?.toLowerCase() ?? null,
          decided_by_user_id: session.user.id,
          decided_at: new Date().toISOString(),
        });
      }
    }

    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_COMPANY_COOKIE, newWsId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });

    await logAudit(newWsId, {
      actorUserId: session.user.id,
      actorEmail: session.user.email ?? "",
      action: "create",
      entity: "workspace_company",
      entityId: newWsId,
      summary: `Empresa "${cleanName}" cadastrada por ${session.user.email}`,
    });

    invalidateUserCompanyCache(session.user.id);
    invalidateWorkspaceCache(newWsId);
    revalidatePath("/app", "layout");
    revalidatePath("/app/company");
    return { ok: true, data: { workspaceId: newWsId } };
  } catch (err) {
    return fail(err);
  }
}

export async function createWorkspaceGroupAction(input: {
  name: string;
  description?: string;
}): Promise<ActionResult<{ groupId: string }>> {
  try {
    const ctx = await getCrmContext();
    if (ctx.isReadOnlyGroupViewer || (ctx.profile !== "administrador" && !ctx.isSuperAdmin)) {
      return {
        ok: false,
        error: "Apenas um Administrador da empresa ativa pode criar um Workspace (Grupo).",
      };
    }

    const name = input.name.trim();
    if (!name) return { ok: false, error: "Informe o nome do Workspace (Grupo)." };

    const db = admin();
    const { data: group, error: gErr } = await db
      .from("workspace_groups")
      .insert({
        name,
        description: input.description?.trim() || null,
        owner_user_id: ctx.userId,
      })
      .select("id")
      .single();

    if (gErr || !group) {
      throw new Error(gErr?.message || "Erro ao criar Workspace (Grupo).");
    }

    const groupId = group.id as string;

    await db.from("workspace_group_admins").insert({
      group_id: groupId,
      user_id: ctx.userId,
      role: "owner",
    });

    // Vincula a empresa atual do administrador ao grupo criado (full_admin)
    await db.from("workspace_group_companies").upsert({
      group_id: groupId,
      workspace_id: ctx.workspaceId,
      status: "accepted",
      access_mode: "full_admin",
      direction: "group_invite",
      requested_by_user_id: ctx.userId,
      requested_by_email: ctx.userEmail.toLowerCase(),
      decided_by_user_id: ctx.userId,
      decided_at: new Date().toISOString(),
    });

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "create",
      entity: "workspace_group",
      entityId: groupId,
      summary: `Workspace (Grupo) "${name}" criado`,
    });

    invalidateUserCompanyCache(ctx.userId);
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    return { ok: true, data: { groupId } };
  } catch (err) {
    return fail(err);
  }
}

export async function inviteCompanyByCnpjAction(input: {
  groupId: string;
  cnpj: string;
  adminEmail: string;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    const cleanCnpj = normalizeCnpjDigits(input.cnpj);
    const cleanEmail = input.adminEmail.trim().toLowerCase();

    if (!input.groupId.trim()) return { ok: false, error: "Selecione o Workspace (Grupo)." };
    if (!cleanCnpj) return { ok: false, error: "Informe um CNPJ válido com 14 dígitos." };
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return { ok: false, error: "Informe o e-mail válido do administrador da empresa." };
    }

    const db = admin();
    const { data: isGrpAdmin } = await db
      .from("workspace_group_admins")
      .select("role")
      .eq("group_id", input.groupId.trim())
      .eq("user_id", ctx.userId)
      .maybeSingle();

    if (!isGrpAdmin && !ctx.isSuperAdmin) {
      return { ok: false, error: "Somente administradores deste Workspace (Grupo) podem enviar convites." };
    }

    const { data: groupRow } = await db
      .from("workspace_groups")
      .select("id, name")
      .eq("id", input.groupId.trim())
      .maybeSingle();

    if (!groupRow) return { ok: false, error: "Workspace (Grupo) não encontrado." };

    // Mensagem neutra para não vazar se um CNPJ ou e-mail existe na plataforma
    const neutralSuccess =
      "Solicitação processada. Caso o CNPJ e o e-mail correspondam a um administrador ativo, o pedido foi enviado para aprovação.";

    // Busca empresa pelo CNPJ normalizado
    const { data: candidates } = await db
      .from("workspaces")
      .select("id, name, trade_name, cnpj")
      .not("cnpj", "is", null)
      .limit(200);

    const targetWs = (candidates ?? []).find((w) => normalizeCnpjDigits(w.cnpj as string | null) === cleanCnpj);
    if (!targetWs) {
      return { ok: true, message: neutralSuccess };
    }

    // Confirma que o e-mail informado é realmente Admin ativo dessa empresa
    const { data: targetAdmin } = await db
      .from("workspace_members")
      .select("user_id, email, role, access_profile, status")
      .eq("workspace_id", targetWs.id)
      .ilike("email", cleanEmail)
      .maybeSingle();

    const isTargetCompanyAdmin =
      targetAdmin &&
      targetAdmin.status !== "suspended" &&
      targetAdmin.status !== "removed" &&
      (targetAdmin.access_profile === "administrador" || targetAdmin.role === "owner");

    if (!isTargetCompanyAdmin) {
      return { ok: true, message: neutralSuccess };
    }

    const { data: existingLink } = await db
      .from("workspace_group_companies")
      .select("id, status")
      .eq("group_id", groupRow.id)
      .eq("workspace_id", targetWs.id)
      .maybeSingle();

    if (existingLink?.status === "accepted") {
      return { ok: false, error: "Esta empresa já está vinculada a este Workspace (Grupo)." };
    }

    const expiresAt = new Date(Date.now() + GROUP_INVITE_TTL_DAYS * 86_400_000).toISOString();
    await db.from("workspace_group_companies").upsert({
      group_id: groupRow.id,
      workspace_id: targetWs.id,
      status: "pending",
      access_mode: "read_only",
      direction: "group_invite",
      requested_by_user_id: ctx.userId,
      requested_by_email: ctx.userEmail.toLowerCase(),
      target_cnpj: cleanCnpj,
      target_admin_email: cleanEmail,
      decided_by_user_id: null,
      decided_at: null,
      expires_at: expiresAt,
      updated_at: new Date().toISOString(),
    });

    await db.from("notifications").insert({
      workspace_id: targetWs.id,
      user_id: targetAdmin.user_id,
      type: "group_invite",
      severity: "info",
      title: `Convite de grupo: ${groupRow.name}`,
      body: `${ctx.userEmail} convidou "${targetWs.trade_name || targetWs.name}" para integrar o Workspace (Grupo) "${groupRow.name}". Acesse Administração da Empresa → Empresas & Grupos para aceitar ou recusar.`,
      link: "/app/company",
    });

    await logAudit(targetWs.id, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "invite",
      entity: "workspace_group_company",
      entityId: groupRow.id,
      summary: `Convite enviado do grupo "${groupRow.name}" para "${targetWs.trade_name || targetWs.name}"`,
    });

    return { ok: true, message: neutralSuccess };
  } catch (err) {
    return fail(err);
  }
}

export async function requestJoinGroupAction(input: { groupId: string }): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    if (ctx.isReadOnlyGroupViewer || (ctx.profile !== "administrador" && !ctx.isSuperAdmin)) {
      return { ok: false, error: "Apenas o Administrador da empresa pode solicitar vínculo a um Grupo." };
    }
    const cleanGroupId = input.groupId.trim();
    if (!cleanGroupId) return { ok: false, error: "Informe o ID do Workspace (Grupo)." };

    const db = admin();
    const { data: groupRow } = await db
      .from("workspace_groups")
      .select("id, name, owner_user_id")
      .eq("id", cleanGroupId)
      .maybeSingle();

    if (!groupRow) return { ok: false, error: "Workspace (Grupo) não encontrado." };

    const expiresAt = new Date(Date.now() + GROUP_INVITE_TTL_DAYS * 86_400_000).toISOString();
    await db.from("workspace_group_companies").upsert({
      group_id: cleanGroupId,
      workspace_id: ctx.workspaceId,
      status: "pending",
      access_mode: "read_only",
      direction: "company_request",
      requested_by_user_id: ctx.userId,
      requested_by_email: ctx.userEmail.toLowerCase(),
      expires_at: expiresAt,
      updated_at: new Date().toISOString(),
    });

    await db.from("notifications").insert({
      workspace_id: ctx.workspaceId,
      user_id: groupRow.owner_user_id,
      type: "group_request",
      severity: "info",
      title: `Solicitação de vínculo ao grupo ${groupRow.name}`,
      body: `A empresa "${ctx.workspaceName}" solicitou entrada no Workspace (Grupo) "${groupRow.name}".`,
      link: "/app/company",
    });

    revalidatePath("/app/company");
    return { ok: true, message: `Solicitação enviada para os administradores do grupo "${groupRow.name}".` };
  } catch (err) {
    return fail(err);
  }
}

export async function respondGroupLinkAction(input: {
  linkId: string;
  decision: "accept" | "reject" | "revoke";
  accessMode?: GroupAccessMode;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    const db = admin();

    const { data: link } = await db
      .from("workspace_group_companies")
      .select("id, group_id, workspace_id, status, direction")
      .eq("id", input.linkId)
      .maybeSingle();

    if (!link) return { ok: false, error: "Vínculo ou convite não encontrado." };

    const [grpAdminRes, compAdminRes] = await Promise.all([
      db
        .from("workspace_group_admins")
        .select("role")
        .eq("group_id", link.group_id)
        .eq("user_id", ctx.userId)
        .maybeSingle(),
      db
        .from("workspace_members")
        .select("role, access_profile, status")
        .eq("workspace_id", link.workspace_id)
        .eq("user_id", ctx.userId)
        .maybeSingle(),
    ]);

    const isGroupAdmin = Boolean(grpAdminRes.data);
    const isCompanyAdmin = Boolean(
      compAdminRes.data &&
        compAdminRes.data.status !== "suspended" &&
        compAdminRes.data.status !== "removed" &&
        (compAdminRes.data.access_profile === "administrador" || compAdminRes.data.role === "owner"),
    );

    if (input.decision === "revoke") {
      if (!isGroupAdmin && !isCompanyAdmin && !ctx.isSuperAdmin) {
        return { ok: false, error: "Você não possui permissão para desvincular esta empresa." };
      }
      await db
        .from("workspace_group_companies")
        .update({
          status: "revoked",
          decided_by_user_id: ctx.userId,
          decided_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", link.id);
    } else {
      const canApprove = canApproveGroupLink({
        direction: (link.direction as GroupLinkDirection) || "group_invite",
        isGroupAdmin,
        isCompanyAdmin,
        isSuperAdmin: ctx.isSuperAdmin,
      });
      if (!canApprove) {
        return { ok: false, error: "Apenas o administrador autorizado pode responder a esta solicitação." };
      }

      const nextStatus = input.decision === "accept" ? "accepted" : "rejected";
      const mode: GroupAccessMode = input.accessMode === "full_admin" ? "full_admin" : "read_only";

      await db
        .from("workspace_group_companies")
        .update({
          status: nextStatus,
          ...(input.decision === "accept" ? { access_mode: mode } : {}),
          decided_by_user_id: ctx.userId,
          decided_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", link.id);
    }

    await logAudit(link.workspace_id as string, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: input.decision,
      entity: "workspace_group_company",
      entityId: link.id as string,
      summary: `Vínculo com grupo ${input.decision === "accept" ? `aceito (${input.accessMode || "read_only"})` : input.decision === "reject" ? "recusado" : "revogado"}`,
    });

    invalidateUserCompanyCache(ctx.userId);
    invalidateWorkspaceCache(link.workspace_id as string);
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
