"use server";

import { revalidatePath } from "next/cache";
import { getCrmContext } from "@/lib/crm/context";
import { distributeQueueItem } from "@/lib/crm/brand-routing-server";

export async function assignBrandQueueAction(input: {
  queueId: string;
  executiveUserId: string;
  saveBrandMapping?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const ctx = await getCrmContext();
    const isManagerOrAdmin =
      ctx.isSuperAdmin ||
      ctx.profile === "administrador" ||
      ctx.profile === "gestor" ||
      ctx.profile === "coordenador" ||
      ctx.profile === "supervisor" ||
      ctx.profile === "diretor";

    if (!isManagerOrAdmin) {
      return { ok: false, error: "Apenas gestor ou administrador pode direcionar atendimentos." };
    }

    if (!input.queueId || !input.executiveUserId) {
      return { ok: false, error: "Selecione o executivo responsável." };
    }

    const res = await distributeQueueItem({
      workspaceId: ctx.workspaceId,
      queueId: input.queueId,
      executiveUserId: input.executiveUserId,
      distributedByUserId: ctx.userId,
      saveBrandMapping: Boolean(input.saveBrandMapping),
    });

    if (!res.ok) return res;

    revalidatePath("/dashboard");
    revalidatePath("/app");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
