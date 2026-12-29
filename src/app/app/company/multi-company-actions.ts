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
  WORKSPACE_SELECTED_IDS_COOKIE,
  WORKSPACE_VIEW_MODE_COOKIE,
  canApproveGroupLink,
  normalizeCnpjDigits,
  resolveWorkspaceViewScope,
  type GroupAccessMode,
  type GroupLinkDirection,
  type WorkspaceGroupType,
} from "@/lib/company/rules";
import { listAccessibleCompaniesForUser, loadUserProfile } from "@/lib/company/multi-company";
import { ACTIVE_SLUG_COOKIE } from "@/lib/company/slug";
import { generateUniqueCompanySlug } from "@/lib/company/tenant";

const GROUP_INVITE_TTL_DAYS = 7;

export async function switchActiveCompanyAction(
  targetWorkspaceId: string,
): Promise<ActionResult<{ slug: string | null }>> {
  try {
    const session = await requireSession();
    const cleanId = targetWorkspaceId.trim();
    if (!cleanId) return { ok: false, error: "Empresa inválida." };

    const companies = await listAccessibleCompaniesForUser(
      session.user.id,
      session.user.email,
      session.workspace.isSuperAdmin,
    );
    const targetCompany = companies.find((c) => c.workspaceId === cleanId);
    if (!targetCompany) {
      return { ok: false, error: "Você não possui permissão para acessar esta empresa." };
    }

    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_COMPANY_COOKIE, cleanId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    cookieStore.set(WORKSPACE_VIEW_MODE_COOKIE, "company", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    cookieStore.delete(WORKSPACE_SELECTED_IDS_COOKIE);
    if (targetCompany.slug) {
      cookieStore.set(ACTIVE_SLUG_COOKIE, targetCompany.slug, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
    } else {
      cookieStore.delete(ACTIVE_SLUG_COOKIE);
    }

    invalidateUserCompanyCache(session.user.id);
    revalidatePath("/app", "layout");
    revalidatePath("/app/company");
    return { ok: true, data: { slug: targetCompany.slug ?? null } };
  } catch (err) {
    return fail(err);
  }
}

export async function setWorkspaceViewScopeAction(input: {
  mode: "company" | "workspace";
  workspaceId?: string;
  selectedWorkspaceIds?: string[];
}): Promise<ActionResult<{ mode: "company" | "workspace"; slug: string | null; selectedWorkspaceIds: string[] }>> {
  try {
    const session = await requireSession();
    const companies = await listAccessibleCompaniesForUser(
      session.user.id,
      session.user.email,
      session.workspace.isSuperAdmin,
    );

    if (input.mode === "company") {
      const targetId = input.workspaceId?.trim() || session.workspaceId;
      const targetCompany = companies.find((c) => c.workspaceId === targetId);
      if (!targetCompany) {
        return { ok: false, error: "Você não possui permissão para acessar esta empresa." };
      }
      const cookieStore = await cookies();
      cookieStore.set(ACTIVE_COMPANY_COOKIE, targetCompany.workspaceId, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
      cookieStore.set(WORKSPACE_VIEW_MODE_COOKIE, "company", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
      cookieStore.delete(WORKSPACE_SELECTED_IDS_COOKIE);
      if (targetCompany.slug) {
        cookieStore.set(ACTIVE_SLUG_COOKIE, targetCompany.slug, {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 60 * 24 * 30,
        });
      } else {
        cookieStore.delete(ACTIVE_SLUG_COOKIE);
      }
      invalidateUserCompanyCache(session.user.id);
      revalidatePath("/app", "layout");
      return {
        ok: true,
        data: { mode: "company", slug: targetCompany.slug ?? null, selectedWorkspaceIds: [targetCompany.workspaceId] },
      };
    }

    const scopeCheck = resolveWorkspaceViewScope({
      accessibleCompanies: companies,
      activeWorkspaceId: session.workspaceId,
      rawViewMode: "workspace",
      isSuperAdmin: session.workspace.isSuperAdmin,
    });
    if (!scopeCheck.isWorkspaceAdmin) {
      return { ok: false, error: "Apenas administradores do Workspace podem ativar a visão consolidada." };
    }

    const allIds = companies.map((c) => c.workspaceId);
    const allowedSet = new Set(allIds);
    const requestedValid = Array.from(
      new Set((input.selectedWorkspaceIds ?? []).map((id) => id.trim()).filter((id) => allowedSet.has(id))),
    );
    const effectiveSelected = requestedValid.length > 0 ? requestedValid : allIds;
    const isAll = effectiveSelected.length === allIds.length;
    const anchorId =
      effectiveSelected.includes(session.workspaceId) ? session.workspaceId : effectiveSelected[0] || session.workspaceId;

    const cookieStore = await cookies();
    cookieStore.set(WORKSPACE_VIEW_MODE_COOKIE, "workspace", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });
    if (isAll) {
      cookieStore.delete(WORKSPACE_SELECTED_IDS_COOKIE);
    } else {
      cookieStore.set(WORKSPACE_SELECTED_IDS_COOKIE, effectiveSelected.join(","), {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
    }
    if (anchorId) {
      cookieStore.set(ACTIVE_COMPANY_COOKIE, anchorId, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
    }
    cookieStore.delete(ACTIVE_SLUG_COOKIE);

    invalidateUserCompanyCache(session.user.id);
    revalidatePath("/app", "layout");
    return {
      ok: true,
      data: { mode: "workspace", slug: null, selectedWorkspaceIds: effectiveSelected },
    };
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
  manager_user_id?: string | null;
  default_entry_mode?: string | null;
  cpf?: string;
  address_cep?: string;
  address_street?: string;
  address_number?: string;
  address_complement?: string;
  address_neighborhood?: string;
  address_city?: string;
  address_state?: string;
  public_profile_consent?: boolean;
  mark_profile_completed?: boolean;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    const fullName = input.full_name.trim();
    const email = (input.email.trim() || ctx.userEmail).toLowerCase();
    if (!fullName || !email.includes("@")) {
      return { ok: false, error: "Informe nome completo e um e-mail válido." };
    }

    let cleanEntryMode: string | null = input.default_entry_mode?.trim() || null;
    if (cleanEntryMode === "workspace" && !ctx.isWorkspaceAdmin) {
      cleanEntryMode = null;
    } else if (
      cleanEntryMode &&
      cleanEntryMode !== "workspace" &&
      !ctx.accessibleCompanies.some((c) => c.workspaceId === cleanEntryMode)
    ) {
      cleanEntryMode = null;
    }

    const db = admin();
    const nowIso = new Date().toISOString();
    const basePayload = {
      user_id: ctx.userId,
      full_name: fullName,
      email,
      company_name: input.company_name?.trim() || null,
      job_title: input.job_title?.trim() || null,
      department: input.department?.trim() || null,
      avatar_url: input.avatar_url?.trim() || null,
      bio: input.bio?.trim() || null,
      phone: input.phone?.trim() || null,
      updated_at: nowIso,
    };

    const extendedFields = {
      cpf: input.cpf?.trim() || null,
      address_cep: input.address_cep?.trim() || null,
      address_street: input.address_street?.trim() || null,
      address_number: input.address_number?.trim() || null,
      address_complement: input.address_complement?.trim() || null,
      address_neighborhood: input.address_neighborhood?.trim() || null,
      address_city: input.address_city?.trim() || null,
      address_state: input.address_state?.trim().toUpperCase().slice(0, 2) || null,
    };

    const consentFields: Record<string, unknown> = {};
    if (typeof input.public_profile_consent === "boolean") {
      consentFields.public_profile_consent = input.public_profile_consent;
      consentFields.public_profile_consent_at = input.public_profile_consent ? nowIso : null;
    }
    const isCoreComplete = Boolean(fullName && input.job_title?.trim() && input.phone?.trim());
    if (input.mark_profile_completed || isCoreComplete) {
      consentFields.profile_completed_at = nowIso;
    }

    const with0072 = await db.from("user_profiles").upsert({
      ...basePayload,
      manager_user_id: input.manager_user_id?.trim() || null,
      default_entry_mode: cleanEntryMode,
      ...extendedFields,
      ...consentFields,
    });
    if (with0072.error) {
      const withAllExtended = await db.from("user_profiles").upsert({
        ...basePayload,
        manager_user_id: input.manager_user_id?.trim() || null,
        default_entry_mode: cleanEntryMode,
        ...extendedFields,
      });
      if (withAllExtended.error) {
        const withAll = await db.from("user_profiles").upsert({
          ...basePayload,
          manager_user_id: input.manager_user_id?.trim() || null,
          default_entry_mode: cleanEntryMode,
        });
        if (withAll.error) {
          const withManager = await db.from("user_profiles").upsert({
            ...basePayload,
            manager_user_id: input.manager_user_id?.trim() || null,
          });
          if (withManager.error) {
            const fallback = await db.from("user_profiles").upsert(basePayload);
            if (fallback.error) throw fallback.error;
          }
        }
      }
    }

    try {
      const { data: userRes } = await db.auth.admin.getUserById(ctx.userId);
      const prevMeta = (userRes?.user?.user_metadata as Record<string, unknown> | undefined) ?? {};
      await db.auth.admin.updateUserById(ctx.userId, {
        user_metadata: {
          ...prevMeta,
          default_entry_mode: cleanEntryMode,
          ...extendedFields,
          ...consentFields,
        },
      });
    } catch {
      // Metadata é redundância de compatibilidade; nunca bloqueia o salvamento do perfil
    }

    if (typeof input.public_profile_consent === "boolean") {
      await db
        .from("audit_logs")
        .insert({
          workspace_id: ctx.workspaceId,
          actor_user_id: ctx.userId,
          actor_email: ctx.userEmail,
          action: input.public_profile_consent
            ? "user.public_profile_consent_granted"
            : "user.public_profile_consent_revoked",
          entity: "user_profile",
          entity_id: ctx.userId,
          summary: input.public_profile_consent
            ? `${fullName} autorizou exibição pública do perfil em confirmações de agendamento.`
            : `${fullName} revogou exibição pública do perfil em confirmações de agendamento.`,
        })
        .then(() => undefined, () => undefined);
    }

    // Atualiza também display_name e job_title nos vínculos ativos de workspace_members
    await db
      .from("workspace_members")
      .update({
        display_name: fullName,
        job_title: input.job_title?.trim() || null,
        updated_at: nowIso,
      })
      .eq("user_id", ctx.userId);

    invalidateUserCompanyCache(ctx.userId);
    revalidatePath("/app/profile");
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function acceptFirstLoginTermsAction(input: {
  termsVersion: string;
  publicProfileConsent: boolean;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    const db = admin();
    const nowIso = new Date().toISOString();
    const version = input.termsVersion?.trim() || "2026-12-v1";

    const upd = await db
      .from("user_profiles")
      .upsert({
        user_id: ctx.userId,
        full_name: ctx.userEmail.split("@")[0] || "Usuário",
        email: ctx.userEmail,
        terms_accepted_at: nowIso,
        terms_version: version,
        public_profile_consent: Boolean(input.publicProfileConsent),
        public_profile_consent_at: input.publicProfileConsent ? nowIso : null,
        updated_at: nowIso,
      }, { onConflict: "user_id" });

    if (upd.error) {
      // Fallback caso o registro já exista e o upsert falhe apenas por constraint/schema antigo
      const patchRes = await db
        .from("user_profiles")
        .update({
          terms_accepted_at: nowIso,
          terms_version: version,
          public_profile_consent: Boolean(input.publicProfileConsent),
          public_profile_consent_at: input.publicProfileConsent ? nowIso : null,
          updated_at: nowIso,
        })
        .eq("user_id", ctx.userId);
      if (patchRes.error && !/column .* does not exist|schema cache/i.test(patchRes.error.message ?? "")) {
        throw patchRes.error;
      }
    }

    try {
      const { data: userRes } = await db.auth.admin.getUserById(ctx.userId);
      const prevMeta = (userRes?.user?.user_metadata as Record<string, unknown> | undefined) ?? {};
      await db.auth.admin.updateUserById(ctx.userId, {
        user_metadata: {
          ...prevMeta,
          terms_accepted_at: nowIso,
          terms_version: version,
          public_profile_consent: Boolean(input.publicProfileConsent),
          public_profile_consent_at: input.publicProfileConsent ? nowIso : null,
        },
      });
    } catch {
      // Metadata é redundância de compatibilidade
    }

    await db
      .from("audit_logs")
      .insert({
        workspace_id: ctx.workspaceId,
        actor_user_id: ctx.userId,
        actor_email: ctx.userEmail,
        action: "user.terms_accepted",
        entity: "user_profile",
        entity_id: ctx.userId,
        summary: `Aceite dos termos (${version}) no primeiro acesso · Consentimento de perfil público: ${input.publicProfileConsent ? "Sim" : "Não"}`,
        after: {
          terms_version: version,
          terms_accepted_at: nowIso,
          public_profile_consent: Boolean(input.publicProfileConsent),
        },
      })
      .then(() => undefined, () => undefined);

    invalidateUserCompanyCache(ctx.userId);
    revalidatePath("/app/profile");
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function completeOnboardingTourAction(): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    const db = admin();
    const nowIso = new Date().toISOString();

    await db
      .from("user_profiles")
      .update({ onboarding_tour_completed_at: nowIso, updated_at: nowIso })
      .eq("user_id", ctx.userId)
      .then(() => undefined, () => undefined);

    try {
      const { data: userRes } = await db.auth.admin.getUserById(ctx.userId);
      const prevMeta = (userRes?.user?.user_metadata as Record<string, unknown> | undefined) ?? {};
      await db.auth.admin.updateUserById(ctx.userId, {
        user_metadata: { ...prevMeta, onboarding_tour_completed_at: nowIso },
      });
    } catch {
      // compatibilidade
    }

    invalidateUserCompanyCache(ctx.userId);
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function applyPostLoginEntryModeAction(opts?: {
  fromBrandedSlug?: string | null;
}): Promise<ActionResult<{ redirectPath: string }>> {
  try {
    const session = await requireSession();
    const companies = session.accessibleCompanies;
    const cookieStore = await cookies();

    if (opts?.fromBrandedSlug) {
      const matched = companies.find((c) => c.slug === opts.fromBrandedSlug);
      if (matched) {
        cookieStore.set(ACTIVE_COMPANY_COOKIE, matched.workspaceId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
        cookieStore.set(WORKSPACE_VIEW_MODE_COOKIE, "company", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
        cookieStore.delete(WORKSPACE_SELECTED_IDS_COOKIE);
        if (matched.slug) {
          cookieStore.set(ACTIVE_SLUG_COOKIE, matched.slug, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
        }
        invalidateUserCompanyCache(session.user.id);
        return { ok: true, data: { redirectPath: matched.slug ? `/${matched.slug}` : "/app" } };
      }
    }

    const metaDefault = (session.user.user_metadata?.default_entry_mode as string | undefined) ?? null;
    const profile = await loadUserProfile(session.user.id, session.user.email ?? "", metaDefault);
    const pref = profile.default_entry_mode?.trim() || null;

    if (pref === "workspace" && session.isWorkspaceAdmin) {
      cookieStore.set(WORKSPACE_VIEW_MODE_COOKIE, "workspace", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
      cookieStore.delete(WORKSPACE_SELECTED_IDS_COOKIE);
      cookieStore.delete(ACTIVE_SLUG_COOKIE);
      invalidateUserCompanyCache(session.user.id);
      return { ok: true, data: { redirectPath: "/app" } };
    }

    if (pref && pref !== "workspace") {
      const target = companies.find((c) => c.workspaceId === pref);
      if (target) {
        cookieStore.set(ACTIVE_COMPANY_COOKIE, target.workspaceId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
        cookieStore.set(WORKSPACE_VIEW_MODE_COOKIE, "company", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
        cookieStore.delete(WORKSPACE_SELECTED_IDS_COOKIE);
        if (target.slug) {
          cookieStore.set(ACTIVE_SLUG_COOKIE, target.slug, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
        } else {
          cookieStore.delete(ACTIVE_SLUG_COOKIE);
        }
        invalidateUserCompanyCache(session.user.id);
        return { ok: true, data: { redirectPath: target.slug ? `/${target.slug}` : "/app" } };
      }
    }

    return { ok: true, data: { redirectPath: session.viewMode === "workspace" ? "/app" : session.activeSlug ? `/${session.activeSlug}` : "/app" } };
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
    const ctx = await getCrmContext();
    if (ctx.profile === "visualizador") {
      return { ok: false, error: "Seu perfil de acesso permite apenas visualização." };
    }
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

    const autoSlug = await generateUniqueCompanySlug(cleanName);

    const { data: created, error: createErr } = await db
      .from("workspaces")
      .insert({
        name: input.name.trim() || cleanName,
        slug: autoSlug,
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
    cookieStore.set(ACTIVE_SLUG_COOKIE, autoSlug, {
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

export interface WorkspaceGroupFormInput {
  name: string;
  description?: string;
  group_type?: WorkspaceGroupType;
  legal_name?: string;
  cnpj?: string;
  segment?: string;
  website?: string;
  phone?: string;
  contact_email?: string;
  address?: string;
  logo_url?: string;
}

function buildGroupDbFields(input: WorkspaceGroupFormInput) {
  const name = input.name.trim();
  if (!name) throw new Error("Informe o nome do Workspace (Grupo).");

  const rawCnpj = input.cnpj?.trim() ?? "";
  let cleanCnpj: string | null = null;
  if (rawCnpj) {
    const digits = normalizeCnpjDigits(rawCnpj);
    if (!digits) {
      throw new Error("CNPJ do Grupo inválido. Informe 14 dígitos.");
    }
    cleanCnpj = digits;
  }

  return {
    name,
    description: input.description?.trim() || null,
    group_type: (input.group_type === "integrador" ? "integrador" : "empresa_grupo") as WorkspaceGroupType,
    legal_name: input.legal_name?.trim() || null,
    cnpj: cleanCnpj,
    segment: input.segment?.trim() || null,
    website: input.website?.trim() || null,
    phone: input.phone?.trim() || null,
    contact_email: input.contact_email?.trim() || null,
    address: input.address?.trim() || null,
    logo_url: input.logo_url?.trim() || null,
  };
}

export async function createWorkspaceGroupAction(
  input: WorkspaceGroupFormInput,
): Promise<ActionResult<{ groupId: string }>> {
  try {
    const ctx = await getCrmContext();
    if (ctx.isReadOnlyGroupViewer || (ctx.profile !== "administrador" && !ctx.isSuperAdmin)) {
      return {
        ok: false,
        error: "Apenas um Administrador da empresa ativa pode criar um Workspace (Grupo).",
      };
    }

    const fields = buildGroupDbFields(input);
    const db = admin();
    let group: { id: string } | null = null;

    const fullInsert = await db
      .from("workspace_groups")
      .insert({ ...fields, owner_user_id: ctx.userId })
      .select("id")
      .single();

    if (!fullInsert.error && fullInsert.data) {
      group = fullInsert.data as { id: string };
    } else {
      const fbInsert = await db
        .from("workspace_groups")
        .insert({ name: fields.name, description: fields.description, owner_user_id: ctx.userId })
        .select("id")
        .single();
      if (fbInsert.error || !fbInsert.data) {
        throw new Error(fullInsert.error?.message || fbInsert.error?.message || "Erro ao criar Workspace (Grupo).");
      }
      group = fbInsert.data as { id: string };
    }

    const groupId = group.id;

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
      summary: `Workspace (Grupo) "${fields.name}" criado`,
    });

    invalidateUserCompanyCache(ctx.userId);
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    return { ok: true, data: { groupId } };
  } catch (err) {
    return fail(err);
  }
}

export async function updateWorkspaceGroupAction(
  input: WorkspaceGroupFormInput & { groupId: string },
): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    const groupId = input.groupId.trim();
    if (!groupId) return { ok: false, error: "Workspace (Grupo) inválido." };

    const db = admin();
    const { data: gAdmin } = await db
      .from("workspace_group_admins")
      .select("role")
      .eq("group_id", groupId)
      .eq("user_id", ctx.userId)
      .maybeSingle();

    if (!gAdmin && !ctx.isSuperAdmin) {
      return {
        ok: false,
        error: "Apenas administradores deste Workspace (Grupo) podem editar os dados.",
      };
    }

    const fields = buildGroupDbFields(input);
    const { error } = await db
      .from("workspace_groups")
      .update({
        ...fields,
        updated_at: new Date().toISOString(),
      })
      .eq("id", groupId);

    if (error) {
      throw new Error(error.message || "Não foi possível atualizar o Workspace (Grupo).");
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "workspace_group",
      entityId: groupId,
      summary: `Dados do Workspace "${fields.name}" atualizados`,
    });

    invalidateUserCompanyCache(ctx.userId);
    revalidatePath("/app/company");
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function toggleCompanyActiveStatusAction(input: {
  workspaceId: string;
  isActive: boolean;
}): Promise<ActionResult<{ switchedToWorkspaceId?: string }>> {
  try {
    const ctx = await getCrmContext();
    const targetWorkspaceId = input.workspaceId.trim();
    if (!targetWorkspaceId) return { ok: false, error: "Empresa inválida." };

    const db = admin();

    // Verifica permissão administrativa na empresa (membro admin direto, SuperAdmin ou admin de grupo com full_admin)
    let authorized = ctx.isSuperAdmin;
    if (!authorized) {
      const { data: member } = await db
        .from("workspace_members")
        .select("role, access_profile, status")
        .eq("workspace_id", targetWorkspaceId)
        .eq("user_id", ctx.userId)
        .maybeSingle();
      if (
        member &&
        member.status !== "suspended" &&
        (member.role === "owner" || member.role === "admin" || member.access_profile === "administrador")
      ) {
        authorized = true;
      }
    }
    if (!authorized) {
      const { data: grpLinks } = await db
        .from("workspace_group_companies")
        .select("group_id, access_mode, status")
        .eq("workspace_id", targetWorkspaceId)
        .eq("status", "accepted")
        .eq("access_mode", "full_admin");
      const groupIds = (grpLinks ?? []).map((l) => l.group_id as string).filter(Boolean);
      if (groupIds.length > 0) {
        const { data: grpAdmin } = await db
          .from("workspace_group_admins")
          .select("group_id")
          .in("group_id", groupIds)
          .eq("user_id", ctx.userId)
          .limit(1)
          .maybeSingle();
        if (grpAdmin) authorized = true;
      }
    }

    if (!authorized) {
      return { ok: false, error: "Apenas administradores com acesso completo podem alterar o status da empresa." };
    }

    let switchedToWorkspaceId: string | undefined;
    if (!input.isActive) {
      const activeCompanies = await listAccessibleCompaniesForUser(
        ctx.userId,
        ctx.userEmail,
        ctx.isSuperAdmin,
      );
      const remaining = activeCompanies.filter((c) => c.workspaceId !== targetWorkspaceId);
      if (remaining.length === 0) {
        return {
          ok: false,
          error: "Mantenha ao menos uma empresa ativa para não perder acesso à aplicação.",
        };
      }
      if (ctx.workspaceId === targetWorkspaceId) {
        switchedToWorkspaceId = remaining[0].workspaceId;
        const cookieStore = await cookies();
        cookieStore.set(ACTIVE_COMPANY_COOKIE, switchedToWorkspaceId, {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 60 * 24 * 30,
        });
      }
    }

    const { error } = await db
      .from("workspaces")
      .update({
        is_active: input.isActive,
        updated_at: new Date().toISOString(),
      })
      .eq("id", targetWorkspaceId);

    if (error) {
      throw new Error(
        error.message.includes("is_active")
          ? "Aplique a migration 0020 no banco de dados para gerenciar status Ativo/Desativado."
          : error.message,
      );
    }

    await logAudit(targetWorkspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: input.isActive ? "activate" : "deactivate",
      entity: "workspace_company",
      entityId: targetWorkspaceId,
      summary: `Empresa ${input.isActive ? "ativada" : "desativada (oculta fora do Workspace)"}`,
    });

    invalidateUserCompanyCache(ctx.userId);
    invalidateWorkspaceCache(targetWorkspaceId);
    revalidatePath("/app", "layout");
    revalidatePath("/app/company");
    return { ok: true, data: { switchedToWorkspaceId } };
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

export async function updateWorkspaceCompanySummaryAction(input: {
  workspaceId: string;
  trade_name: string;
  legal_name?: string;
  cnpj?: string;
  segment?: string;
  website?: string;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    const targetId = input.workspaceId.trim();
    if (!targetId) return { ok: false, error: "Empresa inválida." };

    const companies = await listAccessibleCompaniesForUser(ctx.userId, ctx.userEmail, ctx.isSuperAdmin);
    const target = companies.find((c) => c.workspaceId === targetId);
    const canEdit =
      ctx.isSuperAdmin ||
      target?.accessLevel === "admin" ||
      target?.accessLevel === "group_admin";
    if (!canEdit) {
      return { ok: false, error: "Você precisa ser administrador desta empresa para editar seus dados." };
    }

    const tradeName = input.trade_name.trim();
    if (!tradeName) return { ok: false, error: "Informe o nome fantasia da empresa." };

    const cleanCnpj = input.cnpj?.trim() ? normalizeCnpjDigits(input.cnpj) : null;
    if (input.cnpj?.trim() && !cleanCnpj) {
      return { ok: false, error: "CNPJ inválido. Informe os 14 dígitos." };
    }

    const db = admin();
    const { error } = await db
      .from("workspaces")
      .update({
        name: tradeName,
        trade_name: tradeName,
        legal_name: input.legal_name?.trim() || null,
        cnpj: cleanCnpj,
        segment: input.segment?.trim() || null,
        website: input.website?.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", targetId);
    if (error) throw error;

    await logAudit(targetId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "workspace_company",
      entityId: targetId,
      summary: `Dados da empresa "${tradeName}" atualizados via gestão do Workspace`,
    });

    invalidateUserCompanyCache(ctx.userId);
    invalidateWorkspaceCache(targetId);
    revalidatePath("/app/company");
    revalidatePath("/app/workspaces");
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
