"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { fail, getCrmContext, isAdminUser, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";

export interface TicketCategoryRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  color: string;
  default_queue_id: string | null;
  is_active: boolean;
  sort_order: number;
  created_at?: string;
}

const CAT_COLS =
  "id, workspace_id, name, description, color, default_queue_id, is_active, sort_order, created_at";

export async function listTicketCategories(workspaceId?: string): Promise<TicketCategoryRow[]> {
  try {
    const ctx = await getCrmContext();
    const wsId = workspaceId || ctx.workspaceId;
    const { data, error } = await admin()
      .from("ticket_categories")
      .select(CAT_COLS)
      .eq("workspace_id", wsId)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true })
      .limit(200);
    if (error) return [];
    return (data ?? []) as TicketCategoryRow[];
  } catch {
    return [];
  }
}

export async function saveTicketCategoryAction(input: {
  id?: string;
  name: string;
  description?: string | null;
  color?: string;
  default_queue_id?: string | null;
  is_active?: boolean;
  sort_order?: number;
}): Promise<ActionResult<TicketCategoryRow>> {
  try {
    const ctx = await getCrmContext();
    if (!isAdminUser(ctx) || ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Apenas administradores podem gerenciar categorias de chamados." };
    }
    const name = input.name.trim();
    if (!name) return { ok: false, error: "Informe o nome da categoria." };
    if (name.length > 80) return { ok: false, error: "O nome da categoria deve ter no máximo 80 caracteres." };

    const color = /^#[0-9a-fA-F]{6}$/.test(input.color ?? "") ? input.color! : "#3B82F6";
    const db = admin();
    const payload = {
      name,
      description: input.description?.trim() || null,
      color,
      default_queue_id: input.default_queue_id || null,
      is_active: input.is_active !== false,
      sort_order: Number.isFinite(input.sort_order) ? Number(input.sort_order) : 0,
      updated_at: new Date().toISOString(),
    };

    let saved: TicketCategoryRow;
    if (input.id) {
      const { data: oldRow } = await db
        .from("ticket_categories")
        .select("name")
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle();

      const { data, error } = await db
        .from("ticket_categories")
        .update(payload)
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId)
        .select(CAT_COLS)
        .single<TicketCategoryRow>();
      if (error) {
        if (error.code === "23505") {
          return { ok: false, error: "Já existe uma categoria com este nome." };
        }
        throw error;
      }
      saved = data;

      // Mantem consistencia nos chamados que referenciavam o nome anterior
      if (oldRow?.name && oldRow.name !== saved.name) {
        await db
          .from("tickets")
          .update({ category: saved.name })
          .eq("workspace_id", ctx.workspaceId)
          .eq("category", oldRow.name);
      }
    } else {
      const { data, error } = await db
        .from("ticket_categories")
        .insert({ ...payload, workspace_id: ctx.workspaceId })
        .select(CAT_COLS)
        .single<TicketCategoryRow>();
      if (error) {
        if (error.code === "23505") {
          return { ok: false, error: "Já existe uma categoria com este nome." };
        }
        throw error;
      }
      saved = data;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: input.id ? "update" : "create",
      entity: "ticket_category",
      entityId: saved.id,
      summary: `Categoria de chamado "${saved.name}" ${input.id ? "atualizada" : "criada"}`,
    });

    revalidatePath("/app/tickets");
    revalidatePath("/app/company");
    return { ok: true, data: saved };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteTicketCategoryAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    if (!isAdminUser(ctx) || ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Apenas administradores podem excluir categorias de chamados." };
    }
    const db = admin();
    const { data: existing } = await db
      .from("ticket_categories")
      .select("name")
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();

    const { error } = await db
      .from("ticket_categories")
      .delete()
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId);
    if (error) throw error;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "delete",
      entity: "ticket_category",
      entityId: id,
      summary: `Categoria de chamado "${existing?.name ?? id}" excluída`,
    });

    revalidatePath("/app/tickets");
    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
