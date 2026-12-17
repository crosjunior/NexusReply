"use server";

import { revalidatePath } from "next/cache";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";

export async function updateDemandStatusAction(
  id: string,
  status: "resolved" | "ignored",
): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCrmContext();
    const scopeIds =
      ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];

    const db = admin();
    const { error } = await db
      .from("unanswered_demands")
      .update({
        status,
        resolved_at: status === "resolved" ? new Date().toISOString() : null,
        resolved_by: ctx.userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .in("workspace_id", scopeIds);

    if (error) return { ok: false, error: error.message };
    revalidatePath("/app");
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Erro ao atualizar demanda.",
    };
  }
}
