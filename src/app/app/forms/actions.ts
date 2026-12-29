"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { slugifyFormTitle } from "@/lib/forms/engine";
import type {
  FormDeliveryMode,
  FormFieldDef,
  FormPurpose,
  FormSettings,
  FormTriggerType,
} from "@/lib/forms/types";

export async function saveFormAction(input: {
  id?: string | null;
  title: string;
  description?: string | null;
  purpose: FormPurpose;
  is_active: boolean;
  fields: FormFieldDef[];
  settings: FormSettings;
}): Promise<ActionResult<{ id: string; slug: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "agents", input.id ? "U" : "C");

    const title = input.title.trim();
    if (title.length < 2) {
      return { ok: false, error: "Informe um título para o formulário." };
    }
    if (!Array.isArray(input.fields) || input.fields.length === 0) {
      return { ok: false, error: "Adicione pelo menos 1 campo ao formulário." };
    }

    const cleanFields = input.fields.map((f, idx) => ({
      ...f,
      id: f.id || `f_${idx + 1}_${Date.now()}`,
      key: (f.key || slugifyFormTitle(f.label).replace(/-/g, "_")).slice(0, 60),
      label: f.label.trim() || `Pergunta ${idx + 1}`,
      required: Boolean(f.required),
    }));

    const db = admin();
    const nowIso = new Date().toISOString();

    if (input.id) {
      const { data: currentForm } = await db
        .from("crm_forms")
        .select("fields, version")
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle();

      const fieldsChanged =
        JSON.stringify(currentForm?.fields ?? []) !== JSON.stringify(cleanFields);
      const nextVersion =
        Number((currentForm as { version?: number } | null)?.version ?? 1) +
        (fieldsChanged ? 1 : 0);

      let { data, error } = await db
        .from("crm_forms")
        .update({
          title,
          description: input.description?.trim() || null,
          purpose: input.purpose,
          is_active: input.is_active,
          fields: cleanFields,
          settings: input.settings,
          version: nextVersion,
          updated_at: nowIso,
        })
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId)
        .select("id, slug")
        .single();

      if (error && /version|schema cache/i.test(error.message ?? "")) {
        ({ data, error } = await db
          .from("crm_forms")
          .update({
            title,
            description: input.description?.trim() || null,
            purpose: input.purpose,
            is_active: input.is_active,
            fields: cleanFields,
            settings: input.settings,
            updated_at: nowIso,
          })
          .eq("id", input.id)
          .eq("workspace_id", ctx.workspaceId)
          .select("id, slug")
          .single());
      }

      if (error || !data) {
        return { ok: false, error: error?.message ?? "Formulário não encontrado." };
      }

      revalidatePath("/app/forms");
      revalidatePath("/app/agents");
      return { ok: true, data: { id: String(data.id), slug: String(data.slug) }, message: "Formulário atualizado." };
    }

    const baseSlug = slugifyFormTitle(title);
    const { data: conflict } = await db
      .from("crm_forms")
      .select("id")
      .eq("workspace_id", ctx.workspaceId)
      .eq("slug", baseSlug)
      .maybeSingle();
    const finalSlug = conflict ? `${baseSlug}-${Math.random().toString(36).slice(2, 6)}` : baseSlug;

    const { data, error } = await db
      .from("crm_forms")
      .insert({
        workspace_id: ctx.workspaceId,
        slug: finalSlug,
        title,
        description: input.description?.trim() || null,
        purpose: input.purpose,
        is_active: input.is_active,
        fields: cleanFields,
        settings: input.settings,
        created_by: ctx.userId,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("id, slug")
      .single();

    if (error || !data) return { ok: false, error: error?.message ?? "Falha ao criar formulário." };

    revalidatePath("/app/forms");
    revalidatePath("/app/agents");
    return { ok: true, data: { id: String(data.id), slug: String(data.slug) }, message: "Formulário criado com sucesso." };
  } catch (err) {
    return fail(err);
  }
}

export async function toggleFormActiveAction(
  formId: string,
  isActive: boolean,
): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "agents", "U");
    const db = admin();
    const { error } = await db
      .from("crm_forms")
      .update({ is_active: isActive, updated_at: new Date().toISOString() })
      .eq("id", formId)
      .eq("workspace_id", ctx.workspaceId);
    if (error) return { ok: false, error: error.message };
    revalidatePath("/app/forms");
    revalidatePath("/app/agents");
    return { ok: true, message: isActive ? "Formulário ativado." : "Formulário desativado." };
  } catch (err) {
    return fail(err);
  }
}

export async function duplicateFormAction(formId: string): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "agents", "C");
    const db = admin();
    const { data: orig } = await db
      .from("crm_forms")
      .select("*")
      .eq("id", formId)
      .eq("workspace_id", ctx.workspaceId)
      .is("deleted_at", null)
      .maybeSingle();

    if (!orig) return { ok: false, error: "Formulário não encontrado." };

    const slug = `${slugifyFormTitle(`${orig.title} copia`)}-${Math.random().toString(36).slice(2, 6)}`;
    const { data: copy, error } = await db
      .from("crm_forms")
      .insert({
        workspace_id: ctx.workspaceId,
        slug,
        title: `${orig.title} (Cópia)`,
        description: orig.description,
        purpose: orig.purpose,
        is_active: false,
        fields: orig.fields,
        settings: orig.settings,
        created_by: ctx.userId,
      })
      .select("id")
      .single();

    if (error || !copy) return { ok: false, error: error?.message ?? "Erro ao duplicar formulário." };
    revalidatePath("/app/forms");
    return { ok: true, data: { id: String(copy.id) }, message: "Formulário duplicado." };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteFormAction(formId: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "agents", "D");
    const db = admin();
    const { error } = await db
      .from("crm_forms")
      .update({
        deleted_at: new Date().toISOString(),
        is_active: false,
        updated_at: new Date().toISOString(),
      })
      .eq("id", formId)
      .eq("workspace_id", ctx.workspaceId);
    if (error) return { ok: false, error: error.message };
    revalidatePath("/app/forms");
    revalidatePath("/app/agents");
    return { ok: true, message: "Formulário excluído (histórico preservado)." };
  } catch (err) {
    return fail(err);
  }
}

export async function upsertChannelFormTriggerAction(input: {
  channel: "whatsapp" | "instagram" | "webchat";
  account_id: string;
  form_id: string;
  trigger_type: FormTriggerType;
  trigger_keywords?: string[];
  delivery_mode: FormDeliveryMode;
  is_active: boolean;
  intro_message?: string | null;
  success_message?: string | null;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "channels", "U");
    const db = admin();
    const nowIso = new Date().toISOString();

    const { error } = await db
      .from("channel_form_triggers")
      .upsert(
        {
          workspace_id: ctx.workspaceId,
          channel: input.channel,
          account_id: input.account_id,
          form_id: input.form_id,
          trigger_type: input.trigger_type,
          trigger_keywords: (input.trigger_keywords ?? []).map((k) => k.trim()).filter(Boolean),
          delivery_mode: input.delivery_mode,
          is_active: input.is_active,
          intro_message: input.intro_message?.trim() || null,
          success_message: input.success_message?.trim() || null,
          updated_at: nowIso,
        },
        { onConflict: "workspace_id,channel,account_id,trigger_type" },
      );

    if (error) return { ok: false, error: error.message };
    revalidatePath("/app/agents");
    revalidatePath("/app/forms");
    return { ok: true, message: "Gatilho de formulário do canal salvo." };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteChannelFormTriggerAction(triggerId: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "channels", "U");
    const db = admin();
    const { error } = await db
      .from("channel_form_triggers")
      .delete()
      .eq("id", triggerId)
      .eq("workspace_id", ctx.workspaceId);
    if (error) return { ok: false, error: error.message };
    revalidatePath("/app/agents");
    revalidatePath("/app/forms");
    return { ok: true, message: "Gatilho removido." };
  } catch (err) {
    return fail(err);
  }
}
