"use server";

import { requireSession } from "@/lib/supabase/server";
import { currentMonthKey } from "@/lib/ai/pricing";
import { getAiUsageDetailPage, type AiUsageDetailPage } from "@/lib/ai/usage";
import { isPlatformSuperAdmin } from "@/lib/platform/super-admin";

function ensureSuperAdmin(email?: string | null, isSuperAdmin?: boolean) {
  if (!isSuperAdmin || !isPlatformSuperAdmin(email)) {
    throw new Error("Acesso não autorizado. Apenas o Administrador Global pode consultar o consumo de tokens.");
  }
}

export async function fetchAiUsagePageAction(params: {
  month?: string;
  provider?: string;
  model?: string;
  page?: number;
}): Promise<{ ok: true; data: AiUsageDetailPage } | { ok: false; error: string }> {
  try {
    const { user, workspace } = await requireSession();
    ensureSuperAdmin(user.email, workspace.isSuperAdmin);

    const data = await getAiUsageDetailPage({
      month: params.month || currentMonthKey(),
      provider: params.provider || undefined,
      model: params.model || undefined,
      page: Math.max(1, Number(params.page) || 1),
      pageSize: 30,
    });
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao consultar consumo de tokens." };
  }
}
