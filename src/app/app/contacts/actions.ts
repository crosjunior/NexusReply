"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/supabase/server";
import { assertAdminForDelete, assertCan, canTransferContacts, getCrmContext, isAdminUser } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { loadOwnershipOptionsForUser } from "@/lib/company/multi-company";
import { resolveRecordOwnership } from "@/lib/company/rules";
import { admin } from "@/lib/supabase/admin";
import { waSendersCache } from "@/lib/cache/server-ttl";
import { decrypt } from "@/lib/crypto";
import { getUserProfile } from "@/lib/instagram/api";
import { sendWaText } from "@/lib/whatsapp/api";
import {
  DEFAULT_INSTANCE_NAME,
  fetchEvolutionProfilePic,
  getEvolutionConnectionState,
  sendEvolutionText,
} from "@/lib/whatsapp/evolution";
import type { ContactAddress, ContactSocialLinks, ParsedContactRow } from "@/lib/contacts/constants";

export interface CrmContact {
  id: string;
  workspace_id: string;
  channel?: string | null;
  origin?: string | null;
  username: string | null;
  name: string | null;
  email?: string | null;
  phone_number?: string | null;
  igsid?: string | null;
  wa_jid?: string | null;
  profile_pic: string | null;
  company?: string | null;
  birth_date?: string | null;
  address?: ContactAddress | null;
  lead_source?: string | null;
  social_links?: ContactSocialLinks | null;
  interest?: string | null;
  score_maturidade?: number | null;
  nivel_maturidade?: "Figurativo" | "Operacional" | "Estratégico" | null;
  oferta_sugerida?: string | null;
  tamanho_time?: string | null;
  prioridade?: "media" | "alta" | "urgente" | null;
  responsible?: string | null;
  owner_user_id?: string | null;
  lead_status?: string | null;
  deleted_at?: string | null;
  notes?: string | null;
  tags: string[];
  fields: Record<string, unknown>;
  wa_trusted_until?: string | null;
  wa_revoked_at?: string | null;
  wa_access_requested_at?: string | null;
  last_interaction_at: string | null;
  created_at: string;
}

export interface ContactInput {
  id?: string;
  target_workspace_id?: string;
  name: string;
  email?: string;
  phone_number?: string;
  username?: string;
  company?: string;
  birth_date?: string;
  address?: ContactAddress;
  lead_source?: string;
  social_links?: ContactSocialLinks;
  interest?: string;
  responsible?: string;
  notes?: string;
  profile_pic?: string;
  tags?: string[];
}

export interface ActiveWaSender {
  id: string;
  label: string;
  provider: "evolution" | "cloud";
  instanceName?: string;
  phoneNumberId: string;
}

export async function listActiveWaSenders(workspaceIdOrIds: string | string[]): Promise<ActiveWaSender[]> {
  const ids = Array.from(
    new Set((Array.isArray(workspaceIdOrIds) ? workspaceIdOrIds : [workspaceIdOrIds]).filter(Boolean)),
  );
  if (ids.length === 0) return [];

  const cacheKey = ids.join(",");
  const cached = waSendersCache.get(cacheKey) as ActiveWaSender[] | undefined;
  if (cached) return cached;

  const { data } = await admin()
    .from("whatsapp_accounts")
    .select("id, name, display_phone_number, provider, instance_name, phone_number_id, status")
    .in("workspace_id", ids)
    .eq("status", "active")
    .limit(50);

  const senders: ActiveWaSender[] = (data ?? [])
    .filter((r) => !String(r.phone_number_id).startsWith("deleted:"))
    .map((r) => ({
      id: r.id,
      label: `${r.name || r.instance_name || "WhatsApp"} (${r.display_phone_number || (r.provider === "evolution" ? "Evolution" : "Meta Oficial")})`,
      provider: r.provider === "evolution" ? "evolution" : "cloud",
      instanceName: r.instance_name || String(r.phone_number_id).replace(/^evo:/, ""),
      phoneNumberId: r.phone_number_id,
    }));

  if (senders.length === 0) {
    const state = await getEvolutionConnectionState(DEFAULT_INSTANCE_NAME);
    if (state === "open") {
      senders.push({
        id: `default:${DEFAULT_INSTANCE_NAME}`,
        label: `${DEFAULT_INSTANCE_NAME} (Evolution API)`,
        provider: "evolution",
        instanceName: DEFAULT_INSTANCE_NAME,
        phoneNumberId: `evo:${DEFAULT_INSTANCE_NAME}`,
      });
    }
  }

  waSendersCache.set(cacheKey, senders, 30_000);
  return senders;
}

const TRACKED_CONTACT_FIELDS = [
  "name",
  "email",
  "phone_number",
  "username",
  "company",
  "birth_date",
  "address",
  "lead_source",
  "social_links",
  "interest",
  "responsible",
  "owner_user_id",
  "notes",
  "tags",
  "lead_status",
  "deleted_at",
] as const;

/** Gera diff compacto contendo apenas os campos realmente alterados (baixo custo de disco). */
function buildContactDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { changed: string[]; beforeDiff: Record<string, unknown>; afterDiff: Record<string, unknown> } {
  const changed: string[] = [];
  const beforeDiff: Record<string, unknown> = {};
  const afterDiff: Record<string, unknown> = {};
  for (const field of TRACKED_CONTACT_FIELDS) {
    const prev = before[field] ?? null;
    const next = after[field] ?? null;
    if (JSON.stringify(prev) !== JSON.stringify(next)) {
      changed.push(field);
      beforeDiff[field] = prev;
      afterDiff[field] = next;
    }
  }
  return { changed, beforeDiff, afterDiff };
}

export async function saveContactAction(input: ContactInput) {
  const ctx = await getCrmContext();
  const { workspaceId, userId } = ctx;
  const db = admin();

  const ownershipOptions = await loadOwnershipOptionsForUser(ctx);
  let resolvedWsId = workspaceId;
  try {
    const resolved = resolveRecordOwnership({
      requestedWorkspaceId: input.target_workspace_id,
      activeWorkspaceId: workspaceId,
      writableCompanyIds: ownershipOptions.writableCompanies.map((c) => c.workspaceId),
      managedGroups: ownershipOptions.managedGroups,
      allowSharing: false,
    });
    resolvedWsId = resolved.workspaceId;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Empresa sem permissão." };
  }

  const cleanPhone = input.phone_number?.replace(/\D/g, "") || null;
  const cleanUser = input.username?.trim().replace(/^@/, "") || null;
  let profilePic = input.profile_pic?.trim() || null;

  // Tenta recuperar foto do WhatsApp automaticamente se não houver foto ainda
  if (!profilePic && cleanPhone) {
    const senders = await listActiveWaSenders(resolvedWsId);
    const evo = senders.find((s) => s.provider === "evolution" && s.instanceName);
    if (evo?.instanceName) {
      profilePic = await fetchEvolutionProfilePic(evo.instanceName, cleanPhone);
    }
  }

  const payload = {
    workspace_id: resolvedWsId,
    name: input.name.trim() || null,
    email: input.email?.trim() || null,
    phone_number: cleanPhone,
    username: cleanUser,
    company: input.company?.trim() || null,
    birth_date: input.birth_date?.trim() || null,
    address: input.address ?? {},
    lead_source: input.lead_source?.trim() || null,
    social_links: input.social_links ?? {},
    interest: input.interest?.trim() || null,
    responsible: input.responsible?.trim() || null,
    notes: input.notes?.trim() || null,
    profile_pic: profilePic,
    tags: input.tags ?? [],
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    assertCan(ctx, "contacts", "U");
    const { data: existing } = await db
      .from("contacts")
      .select(
        "id, name, email, phone_number, username, company, birth_date, address, lead_source, social_links, interest, responsible, owner_user_id, notes, tags, lead_status, deleted_at",
      )
      .eq("id", input.id)
      .eq("workspace_id", workspaceId)
      .maybeSingle();
    if (!existing) return { ok: false, error: "Contato não encontrado nesta empresa." };
    if (existing.owner_user_id && existing.owner_user_id !== userId && !isAdminUser(ctx)) {
      return { ok: false, error: "Apenas o dono do contato ou Administrador pode editar este contato." };
    }
    const { data, error } = await db
      .from("contacts")
      .update(payload)
      .eq("id", input.id)
      .eq("workspace_id", workspaceId)
      .select("*")
      .single<CrmContact>();
    if (error) return { ok: false, error: error.message };

    const { changed, beforeDiff, afterDiff } = buildContactDiff(
      existing as unknown as Record<string, unknown>,
      data as unknown as Record<string, unknown>,
    );
    if (changed.length > 0) {
      await logAudit(workspaceId, {
        actorUserId: ctx.userId,
        actorEmail: ctx.userEmail,
        action: "contact.updated",
        entity: "contact",
        entityId: data.id,
        summary: `Contato "${data.name || data.email || data.phone_number || data.id}" alterado (${changed.join(", ")})`,
        before: beforeDiff,
        after: afterDiff,
      });
    }

    revalidatePath("/app/contacts");
    revalidatePath("/app/inbox");
    return { ok: true, contact: data };
  }

  assertCan(ctx, "contacts", "C");
  const insertRow = {
    ...payload,
    owner_user_id: userId,
    channel: cleanPhone ? "whatsapp" : "manual",
    origin: "manual",
    fields: {},
  };
  let { data, error } = await db
    .from("contacts")
    .insert(insertRow)
    .select("*")
    .single<CrmContact>();

  if (error && /origin/i.test(error.message ?? "") && /column|schema cache|does not exist/i.test(error.message ?? "")) {
    const { origin: _omit, ...legacyRow } = insertRow;
    void _omit;
    ({ data, error } = await db
      .from("contacts")
      .insert(legacyRow)
      .select("*")
      .single<CrmContact>());
  }

  if (error || !data) return { ok: false, error: error?.message || "Erro ao criar contato." };
  await logAudit(resolvedWsId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "contact.created",
    entity: "contact",
    entityId: data.id,
    summary: `Contato "${data.name || data.email || data.phone_number || data.id}" criado`,
    after: {
      name: data.name,
      email: data.email ?? null,
      phone_number: data.phone_number ?? null,
      company: data.company ?? null,
    },
  });
  revalidatePath("/app/contacts");
  return { ok: true, contact: data };
}

export async function archiveContactAction(id: string, archived: boolean) {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "contacts", "U");
    const db = admin();
    const { data: existing } = await db
      .from("contacts")
      .select("id, owner_user_id")
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (!existing) return { ok: false, error: "Contato não encontrado." };
    if (existing.owner_user_id && existing.owner_user_id !== ctx.userId && !isAdminUser(ctx)) {
      return { ok: false, error: "Apenas o dono do contato ou Administrador pode arquivar este contato." };
    }

    const { data, error } = await db
      .from("contacts")
      .update({
        lead_status: archived ? "archived" : null,
        deleted_at: archived ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId)
      .select("*")
      .single<CrmContact>();
    if (error) return { ok: false, error: error.message };
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: archived ? "contact.archived" : "contact.restored",
      entity: "contact",
      entityId: data.id,
      summary: `Contato "${data.name || data.email || data.phone_number || data.id}" ${archived ? "arquivado" : "restaurado"}`,
      before: { archived: !archived },
      after: { archived },
    });
    revalidatePath("/app/contacts");
    revalidatePath("/app/inbox");
    return { ok: true, contact: data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao arquivar contato." };
  }
}

export async function transferContactAction(
  contactId: string,
  targetUserId: string,
  reason: string,
) {
  try {
    const ctx = await getCrmContext();
    if (!canTransferContacts(ctx)) {
      return {
        ok: false,
        error: "Apenas Administrador, Diretor ou Gerente Comercial podem transferir leads/contatos.",
      };
    }
    if (!targetUserId) return { ok: false, error: "Selecione o profissional de destino." };
    const cleanReason = (reason ?? "").trim();
    if (cleanReason.length < 5) {
      return { ok: false, error: "Informe uma justificativa com pelo menos 5 caracteres." };
    }
    const db = admin();

    const { data: existing } = await db
      .from("contacts")
      .select("id, owner_user_id, responsible, name, email, phone_number")
      .eq("id", contactId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (!existing) return { ok: false, error: "Contato não encontrado." };

    const [{ data: member }, { data: actorProfile }] = await Promise.all([
      db
        .from("workspace_members")
        .select("user_id, display_name, email")
        .eq("workspace_id", ctx.workspaceId)
        .eq("user_id", targetUserId)
        .eq("status", "active")
        .maybeSingle(),
      db
        .from("workspace_members")
        .select("display_name, email")
        .eq("workspace_id", ctx.workspaceId)
        .eq("user_id", ctx.userId)
        .maybeSingle(),
    ]);
    if (!member) return { ok: false, error: "Profissional de destino não encontrado ou inativo." };

    const responsibleName = (member.display_name as string) || (member.email as string) || "Equipe";
    const actorName = (actorProfile?.display_name as string) || ctx.userEmail || "Gestor";
    const nowIso = new Date().toISOString();

    let movedSummary = {
      moved_deals_count: 0,
      moved_conversations_count: 0,
      moved_activities_count: 0,
    };

    // Tenta executar RPC transacional (migration 0073) com fallback seguro
    const rpcRes = await db.rpc("transfer_contact_ownership", {
      p_workspace_id: ctx.workspaceId,
      p_contact_id: contactId,
      p_to_user_id: targetUserId,
      p_to_user_name: responsibleName,
      p_transferred_by: ctx.userId,
      p_transferred_by_name: actorName,
      p_reason: cleanReason,
    });

    if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object") {
      const r = rpcRes.data as Record<string, unknown>;
      movedSummary = {
        moved_deals_count: Number(r.moved_deals_count ?? 0),
        moved_conversations_count: Number(r.moved_conversations_count ?? 0),
        moved_activities_count: Number(r.moved_activities_count ?? 0),
      };
    } else {
      // Fallback caso a migration 0073 ainda não tenha sido aplicada no banco
      const { error: updErr } = await db
        .from("contacts")
        .update({
          owner_user_id: targetUserId,
          responsible: responsibleName,
          updated_at: nowIso,
        })
        .eq("id", contactId)
        .eq("workspace_id", ctx.workspaceId);
      if (updErr) return { ok: false, error: updErr.message };

      const [dealsUpd, convsUpd, actsUpd] = await Promise.all([
        db
          .from("deals")
          .update({ owner_user_id: targetUserId, updated_at: nowIso })
          .eq("contact_id", contactId)
          .eq("workspace_id", ctx.workspaceId)
          .eq("status", "open")
          .is("deleted_at", null)
          .select("id"),
        db
          .from("conversations")
          .update({ assigned_to: targetUserId })
          .eq("contact_id", contactId)
          .eq("workspace_id", ctx.workspaceId)
          .neq("status", "closed")
          .select("id"),
        db
          .from("activities")
          .update({ owner_user_id: targetUserId, updated_at: nowIso })
          .eq("contact_id", contactId)
          .eq("workspace_id", ctx.workspaceId)
          .is("completed_at", null)
          .select("id"),
      ]);
      movedSummary = {
        moved_deals_count: dealsUpd.data?.length ?? 0,
        moved_conversations_count: convsUpd.data?.length ?? 0,
        moved_activities_count: actsUpd.data?.length ?? 0,
      };
      await db
        .from("contact_transfer_history")
        .insert({
          workspace_id: ctx.workspaceId,
          contact_id: contactId,
          from_user_id: existing.owner_user_id ?? null,
          from_user_name: existing.responsible ?? null,
          to_user_id: targetUserId,
          to_user_name: responsibleName,
          transferred_by: ctx.userId,
          transferred_by_name: actorName,
          reason: cleanReason,
          ...movedSummary,
          created_at: nowIso,
        })
        .then(() => undefined, () => undefined);
    }

    const { data, error } = await db
      .from("contacts")
      .select("*")
      .eq("id", contactId)
      .eq("workspace_id", ctx.workspaceId)
      .single<CrmContact>();
    if (error || !data) return { ok: false, error: error?.message ?? "Erro ao recarregar contato." };

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "contact.transferred",
      entity: "contact",
      entityId: data.id,
      summary: `Contato "${data.name || data.email || data.phone_number || data.id}" transferido de ${existing.responsible || "Sem responsável"} para ${responsibleName}. Motivo: ${cleanReason}`,
      before: { owner_user_id: existing.owner_user_id ?? null, responsible: existing.responsible ?? null },
      after: {
        owner_user_id: targetUserId,
        responsible: responsibleName,
        reason: cleanReason,
        ...movedSummary,
      },
    });

    await db
      .from("notifications")
      .insert({
        workspace_id: ctx.workspaceId,
        user_id: targetUserId,
        type: "contact_transferred",
        title: `Novo lead atribuído: ${data.name || data.phone_number || data.email || "Contato"}`,
        body: `Transferido por ${actorName}. Motivo: ${cleanReason}`,
        link: `/app/contacts/${data.id}`,
        severity: "info",
      })
      .then(() => undefined, () => undefined);

    revalidatePath("/app/contacts");
    revalidatePath(`/app/contacts/${contactId}`);
    return { ok: true, contact: data, moved: movedSummary };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao transferir contato." };
  }
}

export async function deleteContactAction(id: string) {
  try {
    const ctx = await getCrmContext();
    assertAdminForDelete(ctx, "Apenas Administradores ou Admin Global podem excluir contatos. Utilize Arquivar.");
    const { error } = await admin()
      .from("contacts")
      .delete()
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId);
    if (error) return { ok: false, error: error.message };
    revalidatePath("/app/contacts");
    revalidatePath("/app/inbox");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Sem permissão para excluir." };
  }
}

export async function fetchContactAvatarAction(input: {
  contactId?: string;
  phoneNumber?: string | null;
  igsid?: string | null;
}) {
  const { workspaceId } = await requireSession();
  const db = admin();
  let pic: string | null = null;

  if (input.phoneNumber) {
    const senders = await listActiveWaSenders(workspaceId);
    const evo = senders.find((s) => s.provider === "evolution" && s.instanceName);
    if (evo?.instanceName) {
      pic = await fetchEvolutionProfilePic(evo.instanceName, input.phoneNumber);
    }
  }

  if (!pic && input.igsid) {
    const { data: igAcc } = await db
      .from("ig_accounts")
      .select("access_token_enc")
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();
    if (igAcc?.access_token_enc) {
      const prof = await getUserProfile(decrypt(igAcc.access_token_enc), input.igsid);
      pic = prof?.profile_pic ?? null;
    }
  }

  if (!pic) {
    return {
      ok: false,
      error: "Não foi possível recuperar a foto (verifique se há telefone com WhatsApp conectado ou IGSID do Instagram).",
    };
  }

  if (input.contactId) {
    await db
      .from("contacts")
      .update({ profile_pic: pic, updated_at: new Date().toISOString() })
      .eq("id", input.contactId)
      .eq("workspace_id", workspaceId);
    revalidatePath("/app/contacts");
    revalidatePath("/app/inbox");
  }

  return { ok: true, profilePic: pic };
}

export async function importContactsAction(rows: ParsedContactRow[]) {
  const { workspaceId } = await requireSession();
  if (!rows.length) return { ok: false, error: "Nenhum contato válido encontrado para importar." };

  const cleanRows = rows.slice(0, 500).map((r) => ({
    workspace_id: workspaceId,
    channel: r.phone_number ? "whatsapp" : "manual",
    name: r.name || null,
    email: r.email || null,
    phone_number: r.phone_number?.replace(/\D/g, "") || null,
    username: r.username?.replace(/^@/, "") || null,
    company: r.company || null,
    birth_date: r.birth_date || null,
    address: r.address ?? {},
    lead_source: r.lead_source || null,
    social_links: r.social_links ?? {},
    interest: r.interest || null,
    responsible: r.responsible || null,
    notes: r.notes || null,
    tags: r.tags ?? [],
    fields: {},
  }));

  const { data, error } = await admin().from("contacts").insert(cleanRows).select("*");
  if (error) return { ok: false, error: error.message };

  revalidatePath("/app/contacts");
  return { ok: true, contacts: (data ?? []) as CrmContact[], count: data?.length ?? 0 };
}

export async function sendDirectWhatsAppToContactAction(input: {
  contactId: string;
  phone: string;
  message: string;
  senderId?: string;
}) {
  try {
    const { workspaceId } = await requireSession();
    const cleanPhone = input.phone.replace(/\D/g, "");
    const text = input.message.trim();
    if (cleanPhone.length < 10) return { ok: false, error: "Informe um telefone válido com DDI e DDD." };
    if (!text) return { ok: false, error: "Digite a mensagem antes de enviar." };

    const db = admin();
    const senders = await listActiveWaSenders(workspaceId);
    const chosen = (input.senderId ? senders.find((s) => s.id === input.senderId) : undefined) ?? senders[0];
    if (!chosen) {
      return { ok: false, error: "Nenhuma conexão de WhatsApp ativa encontrada. Conecte em Conexões." };
    }

    let mid: string | undefined;
    let waAccountId: string | null = chosen.id.startsWith("default:") ? null : chosen.id;

    if (chosen.provider === "evolution") {
      const sent = await sendEvolutionText(chosen.instanceName!, cleanPhone, text);
      mid = sent.key?.id;
    } else {
      const { data: waAcc } = await db
        .from("whatsapp_accounts")
        .select("id, phone_number_id, access_token_enc")
        .eq("id", chosen.id)
        .single();
      if (!waAcc) return { ok: false, error: "Conta WhatsApp Oficial não encontrada." };
      const sent = await sendWaText(decrypt(waAcc.access_token_enc), waAcc.phone_number_id, cleanPhone, text);
      mid = sent.messages?.[0]?.id;
      waAccountId = waAcc.id;
    }

    // Atualiza telefone no contato se estava vazio e garante conversa no Inbox
    const { data: contact } = await db
      .from("contacts")
      .select("id, phone_number, wa_account_id")
      .eq("id", input.contactId)
      .eq("workspace_id", workspaceId)
      .single();

    if (contact) {
      const patch: Record<string, unknown> = { last_interaction_at: new Date().toISOString() };
      if (!contact.phone_number) patch.phone_number = cleanPhone;
      if (!contact.wa_account_id && waAccountId) patch.wa_account_id = waAccountId;
      await db.from("contacts").update(patch).eq("id", contact.id);

      const { data: existingConv } = await db
        .from("conversations")
        .select("id")
        .eq("contact_id", contact.id)
        .maybeSingle();

      let convId = existingConv?.id;
      if (!convId) {
        const { data: createdConv } = await db
          .from("conversations")
          .insert({
            workspace_id: workspaceId,
            contact_id: contact.id,
            wa_account_id: waAccountId,
            channel: "whatsapp",
            status: "human",
          })
          .select("id")
          .single();
        convId = createdConv?.id;
      }

      if (convId) {
        await db.from("messages").insert({
          workspace_id: workspaceId,
          conversation_id: convId,
          direction: "out",
          source: "agent",
          mid: mid ?? `wa_out_${Date.now()}`,
          kind: "text",
          text,
        });
        await db
          .from("conversations")
          .update({
            last_message_at: new Date().toISOString(),
            last_message_preview: text.slice(0, 120),
          })
          .eq("id", convId);
      }
    }

    revalidatePath("/app/inbox");
    revalidatePath("/app/contacts");
    return { ok: true, message: `Mensagem enviada para +${cleanPhone}!` };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao enviar mensagem pelo WhatsApp",
    };
  }
}

export async function revokeWhatsappAccessAction(contactId: string) {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "contacts", "U");
    const { revokeContactWhatsappAccess } = await import("@/lib/security/otp-service");
    const res = await revokeContactWhatsappAccess({
      workspaceId: ctx.workspaceId,
      contactId,
      actorUserId: ctx.userId,
    });
    if (!res.ok) return { ok: false, error: res.error ?? "Erro ao revogar acesso." };
    revalidatePath("/app/contacts");
    revalidatePath(`/app/contacts/${contactId}`);
    return { ok: true, revokedAt: res.revokedAt ?? new Date().toISOString() };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao revogar acesso WhatsApp.",
    };
  }
}
