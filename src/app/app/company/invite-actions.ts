"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import type { AccessProfile } from "@/lib/crm/rbac";
import { invalidateUserCompanyCache, invalidateWorkspaceCache } from "@/lib/cache/server-ttl";
import { env } from "@/lib/env";
import { sendCompanyEmail } from "@/lib/email/workspace-mailer";
import {
  buildMemberInviteEmail,
  generateInviteToken,
  INVITE_TTL_HOURS,
  verifyInviteTokenHash,
  type PendingInviteMetadata,
} from "@/lib/company/invite-email";
import {
  formatCep,
  formatCpf,
  isValidCpf,
  sanitizeBioHtml,
} from "@/lib/company/profile-fields";

const ALLOWED_PROFILES = new Set<AccessProfile>([
  "administrador",
  "diretor",
  "gestor",
  "supervisor",
  "coordenador",
  "analista",
  "atendente",
  "visualizador",
]);

export interface InviteCompanyMemberInput {
  full_name: string;
  email: string;
  phone?: string;
  cpf?: string;
  avatar_url?: string;
  department?: string;
  job_title?: string;
  manager_user_id?: string | null;
  default_entry_mode?: string | null;
  bio?: string;
  address_cep?: string;
  address_street?: string;
  address_number?: string;
  address_complement?: string;
  address_neighborhood?: string;
  address_city?: string;
  address_state?: string;
  access_profile: AccessProfile;
  team_id?: string | null;
}

async function resolvePublicBaseUrl(): Promise<string> {
  try {
    const h = await headers();
    const fwdHost = h.get("x-forwarded-host")?.split(",")[0]?.trim();
    const host = fwdHost || h.get("host")?.trim();
    if (host && !host.includes("0.0.0.0")) {
      const fwdProto = h.get("x-forwarded-proto")?.split(",")[0]?.trim();
      const proto = fwdProto || (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
      return `${proto}://${host}`.replace(/\/$/, "");
    }
  } catch {
    // Fallback para env.appUrl
  }
  return env.appUrl;
}

async function findAuthUserByEmail(email: string) {
  const db = admin();
  const target = email.trim().toLowerCase();
  let page = 1;
  while (page <= 10) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !data?.users?.length) break;
    const found = data.users.find((u) => (u.email || "").trim().toLowerCase() === target);
    if (found) return found;
    if (data.users.length < 200) break;
    page++;
  }
  return null;
}

export async function inviteCompanyMemberAction(
  input: InviteCompanyMemberInput,
): Promise<ActionResult<{ userId: string; emailSent: boolean; emailError?: string; confirmUrl: string; loginUrl: string }>> {
  try {
    const ctx = await getCrmContext();
    if (ctx.isReadOnlyGroupViewer || (!ctx.isSuperAdmin && ctx.profile !== "administrador")) {
      return {
        ok: false,
        error: "Somente o Administrador Global ou o Administrador da Empresa podem adicionar novos profissionais.",
      };
    }

    const fullName = input.full_name?.trim() || "";
    const email = (input.email?.trim() || "").toLowerCase();
    if (!fullName) return { ok: false, error: "Informe o nome completo do profissional." };
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: "Informe um e-mail válido." };
    }
    if (!ALLOWED_PROFILES.has(input.access_profile)) {
      return { ok: false, error: "Perfil de acesso inválido." };
    }
    if (input.cpf?.trim() && !isValidCpf(input.cpf)) {
      return { ok: false, error: "CPF inválido. Confira os dígitos ou deixe em branco (campo opcional)." };
    }

    const db = admin();
    const { data: ws, error: wsErr } = await db
      .from("workspaces")
      .select("id, name, trade_name, slug, brand")
      .eq("id", ctx.workspaceId)
      .single();
    if (wsErr || !ws) {
      return { ok: false, error: "Empresa não encontrada." };
    }

    const companyName = (ws.trade_name as string | null) || (ws.name as string) || "Empresa";
    const companySlug = ((ws.slug as string | null) || "").trim() || null;
    const brand = (ws.brand as Record<string, unknown> | null) ?? {};
    const companyLogoUrl = (brand.logo_url as string | undefined) || null;
    const primaryColor = (brand.primary_color as string | undefined) || null;

    const cleanCpf = input.cpf?.trim() ? formatCpf(input.cpf) : null;
    const cleanCep = input.address_cep?.trim() ? formatCep(input.address_cep) : null;
    const cleanBio = sanitizeBioHtml(input.bio) || null;
    const cleanJobTitle = input.job_title?.trim() || null;
    const cleanDepartment = input.department?.trim() || null;
    const cleanPhone = input.phone?.trim() || null;
    const cleanAvatarUrl = input.avatar_url?.trim() || null;
    const cleanManagerId = input.manager_user_id?.trim() || null;
    const cleanEntryMode = input.default_entry_mode?.trim() || ctx.workspaceId;

    const { rawToken, tokenHash } = generateInviteToken();
    const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 60 * 60 * 1000).toISOString();
    const pendingInvite: PendingInviteMetadata = {
      token_hash: tokenHash,
      workspace_id: ctx.workspaceId,
      company_slug: companySlug,
      company_name: companyName,
      job_title: cleanJobTitle,
      access_profile: input.access_profile,
      expires_at: expiresAt,
      created_at: new Date().toISOString(),
    };

    const extendedMeta = {
      cpf: cleanCpf,
      address_cep: cleanCep,
      address_street: input.address_street?.trim() || null,
      address_number: input.address_number?.trim() || null,
      address_complement: input.address_complement?.trim() || null,
      address_neighborhood: input.address_neighborhood?.trim() || null,
      address_city: input.address_city?.trim() || null,
      address_state: input.address_state?.trim().toUpperCase().slice(0, 2) || null,
    };

    let existingUser = await findAuthUserByEmail(email);
    let userId: string;

    if (!existingUser) {
      const { data: created, error: createErr } = await db.auth.admin.createUser({
        email,
        email_confirm: false,
        user_metadata: {
          full_name: fullName,
          default_entry_mode: cleanEntryMode,
          ...extendedMeta,
        },
        app_metadata: {
          pending_invite: pendingInvite,
        },
      });
      if (createErr || !created?.user) {
        throw new Error(createErr?.message || "Não foi possível criar o usuário de autenticação.");
      }
      userId = created.user.id;
    } else {
      userId = existingUser.id;
      const prevUserMeta = (existingUser.user_metadata as Record<string, unknown> | undefined) ?? {};
      const prevAppMeta = (existingUser.app_metadata as Record<string, unknown> | undefined) ?? {};
      const { error: updErr } = await db.auth.admin.updateUserById(userId, {
        user_metadata: {
          ...prevUserMeta,
          full_name: fullName,
          default_entry_mode: cleanEntryMode,
          ...extendedMeta,
        },
        app_metadata: {
          ...prevAppMeta,
          pending_invite: pendingInvite,
        },
      });
      if (updErr) {
        throw new Error(updErr.message || "Não foi possível atualizar os dados do convite.");
      }
    }

    // Registra na tabela user_invites se a migration 0067 já tiver sido aplicada
    try {
      await db.from("user_invites").insert({
        workspace_id: ctx.workspaceId,
        user_id: userId,
        email,
        token_hash: tokenHash,
        company_slug: companySlug,
        invited_by_user_id: ctx.userId,
        expires_at: expiresAt,
      });
    } catch {
      // Fallback já gravado em app_metadata.pending_invite
    }

    // Salva perfil profissional completo (com fallback caso migration 0067 ainda não esteja aplicada)
    const baseProfile = {
      user_id: userId,
      full_name: fullName,
      email,
      company_name: companyName,
      job_title: cleanJobTitle,
      department: cleanDepartment,
      avatar_url: cleanAvatarUrl,
      bio: cleanBio,
      phone: cleanPhone,
      updated_at: new Date().toISOString(),
    };
    const withManager = {
      ...baseProfile,
      manager_user_id: cleanManagerId,
      default_entry_mode: cleanEntryMode,
    };
    const withExtended = {
      ...withManager,
      ...extendedMeta,
    };

    const upExt = await db.from("user_profiles").upsert(withExtended);
    if (upExt.error) {
      const upMgr = await db.from("user_profiles").upsert(withManager);
      if (upMgr.error) {
        const upBase = await db.from("user_profiles").upsert(baseProfile);
        if (upBase.error) {
          throw new Error(upBase.error.message || "Não foi possível salvar o perfil profissional.");
        }
      }
    }

    // Cria/atualiza vínculo na empresa (workspace_members)
    const { data: existingMember } = await db
      .from("workspace_members")
      .select("user_id, status")
      .eq("workspace_id", ctx.workspaceId)
      .eq("user_id", userId)
      .maybeSingle();

    const memberStatus = existingMember?.status === "active" && existingUser?.email_confirmed_at
      ? "active"
      : "pending";

    const memberPayload = {
      workspace_id: ctx.workspaceId,
      user_id: userId,
      email,
      display_name: fullName,
      job_title: cleanJobTitle,
      access_profile: input.access_profile,
      role: input.access_profile === "administrador" ? "admin" : "member",
      team_id: input.team_id?.trim() || null,
      status: memberStatus,
      updated_at: new Date().toISOString(),
    };

    const memRes = existingMember
      ? await db
          .from("workspace_members")
          .update(memberPayload)
          .eq("workspace_id", ctx.workspaceId)
          .eq("user_id", userId)
      : await db.from("workspace_members").insert(memberPayload);

    if (memRes.error) {
      throw new Error(memRes.error.message || "Não foi possível vincular o profissional à empresa.");
    }

    // Monta links de confirmação e login personalizado da empresa
    const baseUrl = await resolvePublicBaseUrl();
    const empresaParam = companySlug ? `&empresa=${encodeURIComponent(companySlug)}` : "";
    const confirmUrl = `${baseUrl}/convite?uid=${encodeURIComponent(userId)}&token=${encodeURIComponent(rawToken)}${empresaParam}`;
    const loginUrl = companySlug ? `${baseUrl}/${companySlug}` : `${baseUrl}/login`;

    const mailContent = buildMemberInviteEmail({
      recipientName: fullName,
      recipientEmail: email,
      companyName,
      companyLogoUrl,
      primaryColor,
      jobTitle: cleanJobTitle,
      accessProfile: input.access_profile,
      confirmUrl,
      loginUrl,
    });

    const mailResult = await sendCompanyEmail({
      workspaceId: ctx.workspaceId,
      to: email,
      fromName: companyName,
      subject: mailContent.subject,
      html: mailContent.html,
      text: mailContent.text,
    });

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "create",
      entity: "workspace_member",
      entityId: userId,
      summary: `Profissional "${fullName}" (${email}) cadastrado com cargo "${cleanJobTitle || "—"}" e perfil "${input.access_profile}"`,
      severity: "info",
    });

    invalidateUserCompanyCache(userId);
    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");

    return {
      ok: true,
      data: {
        userId,
        emailSent: mailResult.sent,
        emailError: mailResult.error,
        confirmUrl,
        loginUrl,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function resendMemberInviteAction(
  targetUserId: string,
): Promise<ActionResult<{ emailSent: boolean; emailError?: string; confirmUrl: string }>> {
  try {
    const ctx = await getCrmContext();
    if (ctx.isReadOnlyGroupViewer || (!ctx.isSuperAdmin && ctx.profile !== "administrador")) {
      return {
        ok: false,
        error: "Somente o Administrador Global ou o Administrador da Empresa podem reenviar convites.",
      };
    }

    const db = admin();
    const [{ data: member }, { data: ws }, { data: authUserRes }] = await Promise.all([
      db
        .from("workspace_members")
        .select("user_id, email, display_name, job_title, access_profile")
        .eq("workspace_id", ctx.workspaceId)
        .eq("user_id", targetUserId)
        .maybeSingle(),
      db
        .from("workspaces")
        .select("id, name, trade_name, slug, brand")
        .eq("id", ctx.workspaceId)
        .single(),
      db.auth.admin.getUserById(targetUserId),
    ]);

    if (!member || !authUserRes?.user || !ws) {
      return { ok: false, error: "Profissional não encontrado nesta empresa." };
    }

    const email = (authUserRes.user.email || (member.email as string) || "").trim().toLowerCase();
    const fullName = (member.display_name as string) || email;
    const companyName = (ws.trade_name as string | null) || (ws.name as string) || "Empresa";
    const companySlug = ((ws.slug as string | null) || "").trim() || null;
    const brand = (ws.brand as Record<string, unknown> | null) ?? {};
    const companyLogoUrl = (brand.logo_url as string | undefined) || null;
    const primaryColor = (brand.primary_color as string | undefined) || null;

    const { rawToken, tokenHash } = generateInviteToken();
    const expiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 60 * 60 * 1000).toISOString();
    const pendingInvite: PendingInviteMetadata = {
      token_hash: tokenHash,
      workspace_id: ctx.workspaceId,
      company_slug: companySlug,
      company_name: companyName,
      job_title: (member.job_title as string | null) ?? null,
      access_profile: (member.access_profile as string) || "atendente",
      expires_at: expiresAt,
      created_at: new Date().toISOString(),
    };

    const prevAppMeta = (authUserRes.user.app_metadata as Record<string, unknown> | undefined) ?? {};
    await db.auth.admin.updateUserById(targetUserId, {
      app_metadata: { ...prevAppMeta, pending_invite: pendingInvite },
    });

    try {
      await db.from("user_invites").insert({
        workspace_id: ctx.workspaceId,
        user_id: targetUserId,
        email,
        token_hash: tokenHash,
        company_slug: companySlug,
        invited_by_user_id: ctx.userId,
        expires_at: expiresAt,
      });
    } catch {
      // Fallback já em app_metadata
    }

    const baseUrl = await resolvePublicBaseUrl();
    const empresaParam = companySlug ? `&empresa=${encodeURIComponent(companySlug)}` : "";
    const confirmUrl = `${baseUrl}/convite?uid=${encodeURIComponent(targetUserId)}&token=${encodeURIComponent(rawToken)}${empresaParam}`;
    const loginUrl = companySlug ? `${baseUrl}/${companySlug}` : `${baseUrl}/login`;

    const mailContent = buildMemberInviteEmail({
      recipientName: fullName,
      recipientEmail: email,
      companyName,
      companyLogoUrl,
      primaryColor,
      jobTitle: (member.job_title as string | null) ?? null,
      accessProfile: (member.access_profile as string) || "atendente",
      confirmUrl,
      loginUrl,
    });

    const mailResult = await sendCompanyEmail({
      workspaceId: ctx.workspaceId,
      to: email,
      fromName: companyName,
      subject: mailContent.subject,
      html: mailContent.html,
      text: mailContent.text,
    });

    return {
      ok: true,
      data: { emailSent: mailResult.sent, emailError: mailResult.error, confirmUrl },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function confirmInviteAndSetPasswordAction(input: {
  uid: string;
  token: string;
  password: string;
  confirmPassword: string;
}): Promise<ActionResult<{ loginPath: string }>> {
  try {
    const uid = input.uid?.trim() || "";
    const token = input.token?.trim() || "";
    const password = input.password || "";
    const confirmPassword = input.confirmPassword || "";

    if (!uid || !token) {
      return { ok: false, error: "Link de confirmação inválido ou incompleto." };
    }
    if (password.length < 6) {
      return { ok: false, error: "A senha deve ter pelo menos 6 caracteres." };
    }
    if (password !== confirmPassword) {
      return { ok: false, error: "A confirmação da senha não confere." };
    }

    const db = admin();
    const { data: userRes, error: userErr } = await db.auth.admin.getUserById(uid);
    if (userErr || !userRes?.user) {
      return { ok: false, error: "Convite não encontrado ou expirado." };
    }

    const user = userRes.user;
    const prevAppMeta = (user.app_metadata as Record<string, unknown> | undefined) ?? {};
    const pending = prevAppMeta.pending_invite as PendingInviteMetadata | null | undefined;

    if (!pending || !pending.token_hash) {
      return { ok: false, error: "Este link de confirmação já foi utilizado ou foi substituído por um mais recente." };
    }
    if (!verifyInviteTokenHash(token, pending.token_hash)) {
      return { ok: false, error: "Token de confirmação inválido." };
    }
    if (new Date(pending.expires_at).getTime() < Date.now()) {
      return { ok: false, error: "Este link de confirmação expirou. Solicite um novo convite ao administrador da empresa." };
    }

    const { error: updErr } = await db.auth.admin.updateUserById(uid, {
      password,
      email_confirm: true,
      app_metadata: {
        ...prevAppMeta,
        pending_invite: null,
      },
    });
    if (updErr) {
      throw new Error(updErr.message || "Não foi possível confirmar sua conta e definir a senha.");
    }

    // Marca convite como usado na tabela user_invites (se existir)
    try {
      await db
        .from("user_invites")
        .update({ used_at: new Date().toISOString() })
        .eq("token_hash", pending.token_hash);
    } catch {
      // ignora se tabela não existir
    }

    // Ativa o membro na empresa
    if (pending.workspace_id) {
      await db
        .from("workspace_members")
        .update({ status: "active", updated_at: new Date().toISOString() })
        .eq("workspace_id", pending.workspace_id)
        .eq("user_id", uid);

      await logAudit(pending.workspace_id, {
        actorUserId: uid,
        actorEmail: user.email ?? null,
        action: "update",
        entity: "workspace_member",
        entityId: uid,
        summary: `Cadastro confirmado e senha definida pelo profissional (${user.email})`,
        severity: "info",
      });

      invalidateWorkspaceCache(pending.workspace_id);
    }

    invalidateUserCompanyCache(uid);

    const loginPath = pending.company_slug ? `/${pending.company_slug}?confirmado=1` : "/login?confirmado=1";
    return { ok: true, data: { loginPath } };
  } catch (err) {
    return fail(err);
  }
}
