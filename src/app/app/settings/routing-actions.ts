"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { normalizeArea, type ServiceArea } from "@/lib/crm/areas";
import { AGENT_CHANNEL_LABELS, agentSupportsChannel } from "@/lib/agents/types";
import { invalidateWorkspaceCache } from "@/lib/cache/server-ttl";

export async function saveChannelRoutingAction(input: {
  channel: "whatsapp" | "instagram" | "webchat";
  accountId: string;
  areas: ServiceArea[];
  queueId: string | null;
  agentId: string | null;
  empreendimentoId?: string | null;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "channels", "U");
    const db = admin();
    const areas = input.areas.length > 0 ? Array.from(new Set(input.areas.map((a) => normalizeArea(a)))) : (["commercial"] as ServiceArea[]);
    const primaryArea = areas[0];
    const queueId = input.queueId || null;
    // Regra multi-área: quando o canal atende mais de 1 área, o Orquestrador Padrão
    // ("Automático por canal" → agent_id = null) é obrigatório e não pode ser alterado.
    const agentId = areas.length > 1 ? null : (input.agentId || null);
    if (agentId) {
      const { data: selectedAgent } = await db
        .from("ai_agents")
        .select("id, name, channels")
        .eq("id", agentId)
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle();

      if (!selectedAgent) {
        return { ok: false, error: "Agente selecionado não encontrado." };
      }

      const agentChannels = Array.isArray(selectedAgent.channels)
        ? selectedAgent.channels.map(String)
        : [];
      if (!agentSupportsChannel(agentChannels, input.channel)) {
        return {
          ok: false,
          error: `O agente "${selectedAgent.name}" não está habilitado para atender o canal ${AGENT_CHANNEL_LABELS[input.channel]}. Ative este canal na página do agente primeiro.`,
        };
      }
    }
    const empreendimentoId = input.empreendimentoId || null;
    const routingKey = input.channel === "webchat" ? "webchat" : input.accountId;

    // 1. Sempre persiste em workspaces.settings.channel_routing (compatibilidade progressiva)
    const { data: ws } = await db
      .from("workspaces")
      .select("settings")
      .eq("id", ctx.workspaceId)
      .maybeSingle();

    const currentSettings = ((ws?.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>;
    const currentRouting =
      ((currentSettings.channel_routing as Record<string, unknown>) ?? {}) as Record<string, unknown>;

    const nextSettings = {
      ...currentSettings,
      channel_routing: {
        ...currentRouting,
        [routingKey]: {
          area: primaryArea,
          areas,
          queue_id: queueId,
          agent_id: agentId,
          empreendimento_id: empreendimentoId,
        },
      },
    };

    await db
      .from("workspaces")
      .update({ settings: nextSettings, updated_at: new Date().toISOString() })
      .eq("id", ctx.workspaceId);

    // 2. Atualiza colunas nativas (migration 0013/0014) para contas WhatsApp e Instagram
    if (input.channel === "whatsapp" || input.channel === "instagram") {
      const table = input.channel === "whatsapp" ? "whatsapp_accounts" : "ig_accounts";
      const { error: upErr } = await db
        .from(table)
        .update({
          default_area: primaryArea,
          default_areas: areas,
          default_queue_id: queueId,
          default_agent_id: agentId,
        })
        .eq("id", input.accountId)
        .eq("workspace_id", ctx.workspaceId);

      if (upErr) {
        await db
          .from(table)
          .update({
            default_area: primaryArea,
            default_queue_id: queueId,
            default_agent_id: agentId,
          })
          .eq("id", input.accountId)
          .eq("workspace_id", ctx.workspaceId);
      }
    }

    invalidateWorkspaceCache(ctx.workspaceId);
    revalidatePath("/app/settings");
    revalidatePath("/app/agents");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
