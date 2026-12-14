import "server-only";
import { admin } from "../supabase/admin";
import { runAutomations } from "../crm/automation-runner";
import type { ServiceArea } from "../crm/areas";
import { isFeatureEnabled } from "../workspace/feature-keys";
import { recordOutbound } from "./effects";
import type { RunContext } from "./types";

/**
 * Passa a conversa para a equipe humana quando a IA pede [[HANDOFF]]:
 * mesmo tratamento da transferência por palavra-chave.
 */
export async function transferConversationToHuman(
  ctx: RunContext,
  opts: {
    channel: "whatsapp" | "instagram";
    area: ServiceArea;
    contactLabel: string;
    userMessage: string;
    history: { role: "user" | "assistant"; content: string }[];
    wsSettings: Record<string, unknown> | null;
  },
): Promise<void> {
  const db = admin();
  const { error } = await db
    .from("conversations")
    .update({ status: "human", unread_count: 1, human_handoff: true })
    .eq("id", ctx.conversation.id);
  if (error) {
    await db.from("conversations").update({ status: "human", unread_count: 1 }).eq("id", ctx.conversation.id);
  }
  ctx.conversation.status = "human";
  await recordOutbound(ctx, { kind: "system", text: "Conversa transferida para atendimento humano", source: "system" });

  try {
    await runAutomations(ctx.account.workspace_id, "conversation_handoff", {
      entityType: "conversation",
      entityId: ctx.conversation.id,
      data: {
        channel: opts.channel,
        contact_id: ctx.contact.id,
        contact_name: ctx.contact.name,
        message_text: opts.userMessage,
      },
    });
  } catch (err) {
    console.error("[transferConversationToHuman] erro em automação pós-handoff:", err);
  }

  if (isFeatureEnabled(opts.wsSettings, "qualification_v2") || isFeatureEnabled(opts.wsSettings, "round_robin")) {
    try {
      const { processQualificationTurn } = await import("../crm/qualification-server");
      await processQualificationTurn({
        workspaceId: ctx.account.workspace_id,
        channel: opts.channel,
        area: opts.area,
        contactId: ctx.contact.id,
        contactLabel: opts.contactLabel,
        conversationId: ctx.conversation.id,
        userMessage: opts.userMessage,
        history: opts.history,
        extractedAnswers: {},
        forceHandoff: true,
        handoffReason: "IA solicitou transferência para humano",
      });
    } catch (err) {
      console.warn("[transferConversationToHuman] erro isolado em handoff P7:", err);
    }
  }
}
