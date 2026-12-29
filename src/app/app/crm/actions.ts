"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertAdminForDelete, assertCan, fail, ForbiddenError, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { isValidCnpj, normalizeCnpj, normalizeEmail, normalizePhone } from "@/lib/crm/import";
import { runAutomations } from "@/lib/crm/automation-runner";
import { loadOwnershipOptionsForUser } from "@/lib/company/multi-company";
import { canEditOwnedRecord, resolveRecordOwnership, type DomainVisibilityScope } from "@/lib/company/rules";
import {
  formatProductDescription,
  normalizeSearchText,
  type AvailabilityStatus,
  type OfferType,
} from "@/lib/crm/products";

// ---------------------------------------------------------------------
// Empresas / contas
// ---------------------------------------------------------------------
export interface CompanyInput {
  id?: string;
  target_workspace_id?: string;
  visibility_scope?: DomainVisibilityScope;
  shared_workspace_ids?: string[];
  owner_group_id?: string | null;
  name: string;
  trade_name?: string;
  cnpj?: string;
  segment?: string;
  size?: string;
  website?: string;
  phone?: string;
  email?: string;
  parent_id?: string | null;
  tags?: string[];
  notes?: string;
}

export async function saveCompany(input: CompanyInput): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "companies", input.id ? "U" : "C");
    const name = input.name?.trim();
    if (!name) return { ok: false, error: "Informe a razão social/nome do cliente." };
    if (input.cnpj && !isValidCnpj(input.cnpj)) return { ok: false, error: "CNPJ inválido. Verifique os dígitos." };
    if (input.email && !normalizeEmail(input.email)) return { ok: false, error: "E-mail inválido." };
    if (input.id && input.parent_id === input.id) return { ok: false, error: "Um cliente não pode ser matriz de si mesmo." };

    const db = admin();
    const ownershipOptions = await loadOwnershipOptionsForUser(ctx);
    const writableIds = ownershipOptions.writableCompanies.map((c) => c.workspaceId);

    let existingRow: Record<string, unknown> | null = null;
    if (input.id) {
      const { data: before } = await db.from("companies").select("*").eq("id", input.id).maybeSingle();
      if (!before) return { ok: false, error: "Cliente não encontrado." };
      if (
        !canEditOwnedRecord({
          recordWorkspaceId: before.workspace_id as string,
          writableCompanyIds: writableIds,
          canEditActive: true,
        })
      ) {
        throw new ForbiddenError("Somente administradores da empresa dona deste cliente podem alterá-lo.");
      }
      existingRow = before as Record<string, unknown>;
    }

    const resolved = resolveRecordOwnership({
      requestedWorkspaceId: input.target_workspace_id ?? (existingRow?.workspace_id as string | undefined),
      requestedScope: input.visibility_scope ?? "company",
      requestedSharedIds: input.shared_workspace_ids ?? [],
      requestedGroupId: input.owner_group_id ?? null,
      activeWorkspaceId: ctx.workspaceId,
      writableCompanyIds: writableIds,
      managedGroups: ownershipOptions.managedGroups,
      allowSharing: true,
    });

    const cnpj = normalizeCnpj(input.cnpj);
    if (cnpj) {
      let q = db.from("companies").select("id").eq("workspace_id", resolved.workspaceId).eq("cnpj", cnpj).is("deleted_at", null);
      if (input.id) q = q.neq("id", input.id);
      const { data: dup } = await q.limit(1);
      if (dup && dup.length) return { ok: false, error: "Já existe um cliente cadastrado com este CNPJ nesta empresa." };
    }

    const website = input.website?.trim() || null;
    const basePayload = {
      workspace_id: resolved.workspaceId,
      name,
      trade_name: input.trade_name?.trim() || null,
      cnpj,
      segment: input.segment?.trim() || null,
      size: input.size?.trim() || null,
      website,
      domain: website ? website.replace(/^https?:\/\//, "").replace(/\/.*$/, "").toLowerCase() : null,
      phone: normalizePhone(input.phone) ?? (input.phone?.trim() || null),
      email: normalizeEmail(input.email),
      parent_id: input.parent_id || null,
      tags: (input.tags ?? []).map((t) => t.trim()).filter(Boolean),
      notes: input.notes?.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const extendedPayload = {
      ...basePayload,
      visibility_scope: resolved.visibilityScope,
      shared_workspace_ids: resolved.sharedWorkspaceIds,
      owner_group_id: resolved.ownerGroupId,
    };

    if (input.id && existingRow) {
      let { error } = await db
        .from("companies")
        .update(extendedPayload)
        .eq("id", input.id)
        .eq("workspace_id", existingRow.workspace_id as string);
      if (error && /column .* does not exist|schema cache/i.test(error.message ?? "")) {
        ({ error } = await db
          .from("companies")
          .update(basePayload)
          .eq("id", input.id)
          .eq("workspace_id", existingRow.workspace_id as string));
      }
      if (error) throw error;
      await logAudit(resolved.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "update", entity: "company", entityId: input.id, summary: `Cliente ${name} atualizado`, before: existingRow, after: extendedPayload });
      revalidatePath("/app/crm/companies");
      revalidatePath(`/app/crm/companies/${input.id}`);
      return { ok: true, data: { id: input.id } };
    }

    let { data, error } = await db
      .from("companies")
      .insert({ ...extendedPayload, owner_user_id: ctx.userId })
      .select("id")
      .single();
    if (error && /column .* does not exist|schema cache/i.test(error.message ?? "")) {
      ({ data, error } = await db
        .from("companies")
        .insert({ ...basePayload, owner_user_id: ctx.userId })
        .select("id")
        .single());
    }
    if (error || !data) throw error ?? new Error("Falha ao cadastrar cliente.");
    await logAudit(resolved.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "create", entity: "company", entityId: data.id, summary: `Cliente ${name} criado` });
    revalidatePath("/app/crm/companies");
    return { ok: true, data: { id: data.id } };
  } catch (err) {
    return fail(err);
  }
}

export async function archiveCompany(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "companies", "D");
    const db = admin();
    const ownershipOptions = await loadOwnershipOptionsForUser(ctx);
    const { data: comp } = await db.from("companies").select("id, workspace_id").eq("id", id).maybeSingle();
    if (!comp) return { ok: false, error: "Cliente não encontrado." };
    if (
      !canEditOwnedRecord({
        recordWorkspaceId: comp.workspace_id as string,
        writableCompanyIds: ownershipOptions.writableCompanies.map((c) => c.workspaceId),
        canEditActive: true,
      })
    ) {
      throw new ForbiddenError("Somente administradores da empresa dona deste cliente podem arquivá-lo.");
    }
    const { count } = await db
      .from("deals")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", comp.workspace_id as string)
      .eq("company_id", id)
      .eq("status", "open");
    if ((count ?? 0) > 0) return { ok: false, error: `O cliente possui ${count} negócio(s) aberto(s). Transfira ou encerre antes de arquivar.` };
    await db.from("companies").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("workspace_id", comp.workspace_id as string);
    await logAudit(comp.workspace_id as string, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "archive", entity: "company", entityId: id, summary: "Cliente arquivado", severity: "warning" });
    revalidatePath("/app/crm/companies");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------------
// Produtos e serviços
// ---------------------------------------------------------------------
export interface ProductInput {
  id?: string;
  target_workspace_id?: string;
  visibility_scope?: DomainVisibilityScope;
  shared_workspace_ids?: string[];
  owner_group_id?: string | null;
  parent_product_id?: string | null;
  product_type?: "enterprise" | "unit" | "product" | "service";
  unit_code?: string | null;
  area_m2?: number | null;
  floor_label?: string | null;
  segment?: string | null;
  total_units_count?: number | null;
  gallery_urls?: string[];
  map_reference?: Record<string, unknown> | null;
  map_unit_id?: string | null;
  name: string;
  sku?: string;
  kind: "product" | "service";
  category?: string;
  subcategory?: string;
  location?: string;
  availability_status?: AvailabilityStatus;
  offer_type?: OfferType;
  tags?: string[];
  attributes?: Record<string, string>;
  price: number;
  recurrence?: string;
  sla_hours?: number | null;
  description?: string;
  documentation_url?: string;
  image_url?: string;
  status?: "active" | "inactive";
}

export async function saveProduct(input: ProductInput): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "products", input.id ? "U" : "C");
    if (!input.name?.trim()) return { ok: false, error: "Informe o nome do produto/serviço." };
    if (!(Number(input.price) >= 0)) return { ok: false, error: "Preço inválido." };
    const db = admin();

    const ownershipOptions = await loadOwnershipOptionsForUser(ctx);
    const writableIds = ownershipOptions.writableCompanies.map((c) => c.workspaceId);

    let existingWsId: string | undefined;
    if (input.id) {
      const { data: before } = await db.from("products").select("id, workspace_id").eq("id", input.id).maybeSingle();
      if (!before) return { ok: false, error: "Item não encontrado." };
      existingWsId = before.workspace_id as string;
      if (!canEditOwnedRecord({ recordWorkspaceId: existingWsId, writableCompanyIds: writableIds, canEditActive: true })) {
        throw new ForbiddenError("Somente administradores da empresa dona deste item podem alterá-lo.");
      }
    }

    const resolved = resolveRecordOwnership({
      requestedWorkspaceId: input.target_workspace_id ?? existingWsId,
      requestedScope: input.visibility_scope ?? "company",
      requestedSharedIds: input.shared_workspace_ids ?? [],
      requestedGroupId: input.owner_group_id ?? null,
      activeWorkspaceId: ctx.workspaceId,
      writableCompanyIds: writableIds,
      managedGroups: ownershipOptions.managedGroups,
      allowSharing: true,
    });

    const formattedDescription = formatProductDescription(input.description ?? "", {
      availability_status: input.availability_status,
      offer_type: input.offer_type,
      subcategory: input.subcategory,
      location: input.location,
      tags: input.tags,
      attributes: input.attributes,
    });
    const basePayload = {
      workspace_id: resolved.workspaceId,
      name: input.name.trim(),
      sku: input.sku?.trim() || null,
      kind: input.kind === "service" ? "service" : "product",
      category: input.category?.trim() || null,
      price: Number(input.price) || 0,
      recurrence: input.recurrence || "one_time",
      sla_hours: input.sla_hours ? Number(input.sla_hours) : null,
      description: formattedDescription || null,
      documentation_url: input.documentation_url?.trim() || null,
      status: input.status === "inactive" ? "inactive" : "active",
      updated_at: new Date().toISOString(),
    };
    const extendedPayload = {
      ...basePayload,
      visibility_scope: resolved.visibilityScope,
      shared_workspace_ids: resolved.sharedWorkspaceIds,
      owner_group_id: resolved.ownerGroupId,
      availability_status: input.availability_status ?? "available",
      offer_type: input.offer_type ?? (basePayload.kind === "service" ? "service" : "sale"),
      subcategory: input.subcategory?.trim() || null,
      location: input.location?.trim() || null,
      tags: (input.tags ?? []).map((t) => t.trim()).filter(Boolean),
      attributes: input.attributes ?? {},
      image_url: input.image_url?.trim() || null,
      search_text: normalizeSearchText(
        basePayload.name,
        basePayload.sku,
        input.unit_code,
        input.floor_label,
        input.segment,
        basePayload.category,
        input.subcategory,
        input.location,
        ...(input.tags ?? []),
        ...Object.entries(input.attributes ?? {}).flat(),
        input.description,
      ),
    };
    const hierarchyPayload = {
      ...extendedPayload,
      parent_product_id: input.parent_product_id?.trim() || null,
      product_type: input.product_type ?? (basePayload.kind === "service" ? "service" : "product"),
      unit_code: input.unit_code?.trim() || null,
      area_m2: input.area_m2 !== undefined && input.area_m2 !== null && Number(input.area_m2) >= 0 ? Number(input.area_m2) : null,
      floor_label: input.floor_label?.trim() || null,
      segment: input.segment?.trim() || null,
      total_units_count:
        input.total_units_count !== undefined && input.total_units_count !== null && Number(input.total_units_count) >= 0
          ? Number(input.total_units_count)
          : null,
      gallery_urls: Array.isArray(input.gallery_urls) ? input.gallery_urls : [],
      map_reference: input.map_reference ?? null,
      map_unit_id: input.map_unit_id?.trim() || null,
    };
    const extendedPayloadNoImage = {
      ...extendedPayload,
    };
    delete (extendedPayloadNoImage as { image_url?: string | null }).image_url;
    if (input.sku) {
      let q = db.from("products").select("id").eq("workspace_id", resolved.workspaceId).eq("sku", input.sku.trim());
      if (input.id) q = q.neq("id", input.id);
      const { data: dup } = await q.limit(1);
      if (dup && dup.length) return { ok: false, error: "SKU já utilizado por outro produto nesta empresa." };
    }
    if (input.id && existingWsId) {
      let { error } = await db.from("products").update(hierarchyPayload).eq("id", input.id).eq("workspace_id", existingWsId);
      if (error && /parent_product_id|product_type|unit_code|area_m2|floor_label|segment|total_units_count|gallery_urls|map_reference|map_unit_id|schema cache/i.test(error.message ?? "")) {
        ({ error } = await db.from("products").update(extendedPayload).eq("id", input.id).eq("workspace_id", existingWsId));
      }
      if (error && /image_url|schema cache/i.test(error.message ?? "")) {
        ({ error } = await db.from("products").update(extendedPayloadNoImage).eq("id", input.id).eq("workspace_id", existingWsId));
      }
      if (error && /column .* does not exist|schema cache/i.test(error.message ?? "")) {
        ({ error } = await db.from("products").update(basePayload).eq("id", input.id).eq("workspace_id", existingWsId));
      }
      if (error) throw error;
      revalidatePath("/app/crm/products");
      return { ok: true, data: { id: input.id } };
    }
    let { data, error } = await db.from("products").insert(hierarchyPayload).select("id").single();
    if (error && /parent_product_id|product_type|unit_code|area_m2|floor_label|segment|total_units_count|gallery_urls|map_reference|map_unit_id|schema cache/i.test(error.message ?? "")) {
      ({ data, error } = await db.from("products").insert(extendedPayload).select("id").single());
    }
    if (error && /image_url|schema cache/i.test(error.message ?? "")) {
      ({ data, error } = await db.from("products").insert(extendedPayloadNoImage).select("id").single());
    }
    if (error && /column .* does not exist|schema cache/i.test(error.message ?? "")) {
      ({ data, error } = await db.from("products").insert(basePayload).select("id").single());
    }
    if (error || !data) throw error ?? new Error("Falha ao criar item.");
    await logAudit(resolved.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "create", entity: "product", entityId: data.id, summary: `Produto ${basePayload.name} criado` });
    revalidatePath("/app/crm/products");
    return { ok: true, data: { id: data.id } };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Aplica em lote os ajustes aprovados de conciliação de ABL (m²) para unidades
 * de um empreendimento, mantendo trilha de auditoria.
 */
export async function reconcileProductsAblAction(
  enterpriseId: string,
  updates: Array<{ product_id: string; unit_code: string; official_area_m2: number }>,
): Promise<ActionResult<{ updatedCount: number }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "products", "U");
    if (!enterpriseId || updates.length === 0) {
      return { ok: false, error: "Nenhuma divergência selecionada para atualizar." };
    }
    const db = admin();
    let updatedCount = 0;
    const nowIso = new Date().toISOString();

    for (const item of updates) {
      const { data: before } = await db
        .from("products")
        .select("id, area_m2, map_unit_id, name")
        .eq("id", item.product_id)
        .eq("workspace_id", ctx.workspaceId)
        .eq("parent_product_id", enterpriseId)
        .maybeSingle();
      if (!before) continue;

      const newArea = Number(item.official_area_m2);
      const { error } = await db
        .from("products")
        .update({ area_m2: newArea, updated_at: nowIso })
        .eq("id", item.product_id)
        .eq("workspace_id", ctx.workspaceId);
      if (error) continue;

      if (before.map_unit_id) {
        await db
          .from("map_units")
          .update({ area_m2: newArea, updated_at: nowIso })
          .eq("id", before.map_unit_id)
          .eq("workspace_id", ctx.workspaceId);
        await db
          .from("map_unit_history")
          .insert({
            workspace_id: ctx.workspaceId,
            unit_id: before.map_unit_id,
            previous_area: before.area_m2 ?? null,
            new_area: newArea,
            changed_by: ctx.userId,
            source: "abl_reconciliation",
            notes: `Conciliação ABL (${item.unit_code})`,
          })
          .then(() => undefined, () => undefined);
      }

      updatedCount += 1;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "product.abl_reconciled",
      entity: "product",
      entityId: enterpriseId,
      summary: `Conciliação de ABL aplicada em ${updatedCount} unidade(s) do empreendimento ${enterpriseId}`,
      after: { updatedCount, units: updates.map((u) => ({ code: u.unit_code, area: u.official_area_m2 })) },
    });

    revalidatePath("/app/crm/products");
    return { ok: true, data: { updatedCount } };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteProduct(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "products", "D");
    assertAdminForDelete(ctx);
    const db = admin();
    const ownershipOptions = await loadOwnershipOptionsForUser(ctx);
    const { data: prod } = await db.from("products").select("id, workspace_id").eq("id", id).maybeSingle();
    if (!prod) return { ok: false, error: "Item não encontrado." };
    if (
      !canEditOwnedRecord({
        recordWorkspaceId: prod.workspace_id as string,
        writableCompanyIds: ownershipOptions.writableCompanies.map((c) => c.workspaceId),
        canEditActive: true,
      })
    ) {
      throw new ForbiddenError("Somente administradores da empresa dona deste item podem excluí-lo.");
    }
    const { count } = await db.from("tickets").select("id", { count: "exact", head: true }).eq("product_id", id);
    if ((count ?? 0) > 0) {
      await db.from("products").update({ status: "inactive" }).eq("id", id).eq("workspace_id", prod.workspace_id as string);
      revalidatePath("/app/crm/products");
      return { ok: true, message: "Produto possui chamados vinculados e foi apenas inativado." };
    }
    await db.from("products").delete().eq("id", id).eq("workspace_id", prod.workspace_id as string);
    revalidatePath("/app/crm/products");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------------
// Atividades e tarefas
// ---------------------------------------------------------------------
export interface ActivityInput {
  id?: string;
  type: string;
  title: string;
  description?: string;
  due_at?: string | null;
  priority?: string;
  contact_id?: string | null;
  company_id?: string | null;
  deal_id?: string | null;
  ticket_id?: string | null;
  owner_user_id?: string | null;
}

export async function saveActivity(input: ActivityInput): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "activities", input.id ? "U" : "C");
    if (!input.title?.trim()) return { ok: false, error: "Informe o título da atividade." };
    const db = admin();
    const payload = {
      workspace_id: ctx.workspaceId,
      type: ["task", "call", "meeting", "message", "note", "email"].includes(input.type) ? input.type : "task",
      title: input.title.trim(),
      description: input.description?.trim() || null,
      due_at: input.due_at ? new Date(input.due_at).toISOString() : null,
      priority: ["low", "medium", "high"].includes(input.priority ?? "") ? input.priority : "medium",
      contact_id: input.contact_id || null,
      company_id: input.company_id || null,
      deal_id: input.deal_id || null,
      ticket_id: input.ticket_id || null,
      owner_user_id: input.owner_user_id || ctx.userId,
      updated_at: new Date().toISOString(),
    };
    if (input.id) {
      const { error } = await db.from("activities").update(payload).eq("id", input.id).eq("workspace_id", ctx.workspaceId);
      if (error) throw error;
      revalidatePath("/app/crm/activities");
      return { ok: true, data: { id: input.id } };
    }
    const { data, error } = await db.from("activities").insert({ ...payload, created_by: ctx.userId }).select("id").single();
    if (error) throw error;
    revalidatePath("/app/crm/activities");
    if (payload.deal_id) revalidatePath(`/app/deals/${payload.deal_id}`);
    if (payload.contact_id) revalidatePath(`/app/contacts/${payload.contact_id}`);
    return { ok: true, data: { id: data.id } };
  } catch (err) {
    return fail(err);
  }
}

export async function toggleActivity(id: string, done: boolean, result?: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "activities", "U");
    await admin()
      .from("activities")
      .update({ completed_at: done ? new Date().toISOString() : null, result: result?.trim() || null, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId);
    revalidatePath("/app/crm/activities");
    revalidatePath("/app");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteActivity(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "activities", "D");
    assertAdminForDelete(ctx);
    await admin().from("activities").delete().eq("id", id).eq("workspace_id", ctx.workspaceId);
    revalidatePath("/app/crm/activities");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------------
// Contatos: vínculos CRM (empresa, ciclo de vida, consentimentos)
// ---------------------------------------------------------------------
export async function updateContactCrm(input: {
  contactId: string;
  company_id?: string | null;
  lifecycle_stage?: string;
  job_title?: string;
  document?: string;
  consent_marketing?: boolean;
  consent_whatsapp?: boolean;
  owner_user_id?: string | null;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "contacts", "U");
    const db = admin();
    const { data: before } = await db
      .from("contacts")
      .select("company_id, lifecycle_stage, consent_marketing, consent_whatsapp")
      .eq("id", input.contactId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (!before) return { ok: false, error: "Contato não encontrado." };

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.company_id !== undefined) {
      patch.company_id = input.company_id || null;
      if (input.company_id) {
        const { data: comp } = await db.from("companies").select("name").eq("id", input.company_id).eq("workspace_id", ctx.workspaceId).maybeSingle();
        if (comp?.name) patch.company = comp.name;
      }
    }
    if (input.lifecycle_stage) patch.lifecycle_stage = input.lifecycle_stage;
    if (input.job_title !== undefined) patch.job_title = input.job_title.trim() || null;
    if (input.document !== undefined) patch.document = input.document.replace(/\D/g, "") || null;
    if (input.owner_user_id !== undefined) patch.owner_user_id = input.owner_user_id || null;
    if (input.consent_marketing !== undefined || input.consent_whatsapp !== undefined) {
      if (input.consent_marketing !== undefined) patch.consent_marketing = input.consent_marketing;
      if (input.consent_whatsapp !== undefined) patch.consent_whatsapp = input.consent_whatsapp;
      patch.consent_updated_at = new Date().toISOString();
    }
    const { error } = await db.from("contacts").update(patch).eq("id", input.contactId).eq("workspace_id", ctx.workspaceId);
    if (error) throw error;
    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "contact",
      entityId: input.contactId,
      summary: "Dados de CRM/consentimento do contato atualizados",
      before,
      after: patch,
    });
    revalidatePath(`/app/contacts/${input.contactId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function addContactNote(contactId: string, text: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "activities", "C");
    if (!text.trim()) return { ok: false, error: "Escreva a nota." };
    await admin().from("activities").insert({
      workspace_id: ctx.workspaceId,
      type: "note",
      title: text.trim().slice(0, 120),
      description: text.trim(),
      contact_id: contactId,
      completed_at: new Date().toISOString(),
      owner_user_id: ctx.userId,
      created_by: ctx.userId,
    });
    revalidatePath(`/app/contacts/${contactId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Dispara automações de "contato criado" para contatos recém-cadastrados manualmente. */
export async function triggerContactCreated(contactId: string) {
  const ctx = await getCrmContext();
  const { data } = await admin().from("contacts").select("*").eq("id", contactId).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (data) await runAutomations(ctx.workspaceId, "contact_created", data, { entityType: "contact", entityId: contactId });
}
