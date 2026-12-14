import "server-only";
import { admin } from "../supabase/admin";
import { sendMessage } from "../instagram/api";
import {
  countWords,
  isUnanswered,
  parseSurveyRating,
  parseSurveyResolution,
  SESSION_GAP_MS,
  SURVEY_RESOLUTION_PROMPT,
  SURVEY_THANKS,
  surveyRatingPrompt,
  type SurveyResolution,
} from "../agents/metrics";
import { recordOutbound } from "./effects";
import { enqueueDeduped } from "./jobs";
import type { IgAccountRow, RunContext } from "./types";
import { waSendText } from "./wa-send";

/**
 * Registra uma pergunta respondida (ou transferida) por um agente e agenda a
 * pesquisa de satisfação por inatividade. Nunca interrompe o atendimento.
 */
export async function recordAgentInteraction(opts: {
  workspaceId: string;
  agentId: string | null | undefined;
  conversationId: string | null | undefined;
  contactId?: string | null;
  channel: string;
  question: string;
  answer: string;
  kbHits?: number | null;
  handoff?: boolean;
  startedAt: number;
}): Promise<void> {
  if (!opts.agentId) return;
  try {
    await admin()
      .from("agent_interactions")
      .insert({
        workspace_id: opts.workspaceId,
        agent_id: opts.agentId,
        conversation_id: opts.conversationId ?? null,
        channel: opts.channel,
        question: opts.question.slice(0, 500),
        answer_words: countWords(opts.answer),
        kb_hits: opts.kbHits ?? null,
        unanswered: !opts.handoff && isUnanswered({ answer: opts.answer, kbHits: opts.kbHits }),
        handoff: Boolean(opts.handoff),
        latency_ms: Math.max(0, Date.now() - opts.startedAt),
      });

    const surveyable = opts.channel === "whatsapp" || opts.channel === "instagram";
    if (surveyable && !opts.handoff && opts.conversationId && opts.contactId) {
      await enqueueDeduped(
        "agent_survey",
        { conversationId: opts.conversationId, contactId: opts.contactId, trigger: "idle" },
        new Date(Date.now() + SESSION_GAP_MS),
        `agent_survey:${opts.conversationId}`,
      );
    }
  } catch (err) {
    console.warn("[agent-metrics] falha ao registrar interação do agente:", err);
  }
}

async function sendSurveyText(ctx: RunContext, text: string): Promise<void> {
  let mid: string | undefined;
  if (ctx.channel === "whatsapp") {
    mid = await waSendText(ctx, text);
  } else if (ctx.channel === "instagram" && ctx.contact.igsid) {
    const acc = ctx.account as IgAccountRow;
    const sent = await sendMessage(ctx.token, { id: ctx.contact.igsid }, { text }, { igUserId: acc.ig_user_id });
    mid = sent.message_id;
  } else {
    return;
  }
  await recordOutbound(ctx, { mid, text, kind: "text", source: "bot", payload: { agent_survey: true } });
}

/**
 * Envia a pesquisa ao fim do atendimento: quando a conversa é encerrada ou
 * após SESSION_GAP_MS sem resposta do cliente. Uma pesquisa por atendimento.
 */
export async function maybeSendAgentSurvey(
  ctx: RunContext,
  trigger: "closed" | "idle",
): Promise<void> {
  const db = admin();
  const conversationId = ctx.conversation.id;

  const [{ data: lastInteraction }, { data: lastSurvey }] = await Promise.all([
    db
      .from("agent_interactions")
      .select("agent_id, created_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("agent_surveys")
      .select("sent_at")
      .eq("conversation_id", conversationId)
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (!lastInteraction) return;
  if (lastSurvey && Date.parse(lastSurvey.sent_at) >= Date.parse(lastInteraction.created_at)) return;

  if (trigger === "idle") {
    // Atendimento passou para humano: a pesquisa sai quando a equipe encerrar
    if (ctx.conversation.status !== "bot") return;

    const { data: lastMsg } = await db
      .from("messages")
      .select("direction, created_at")
      .eq("conversation_id", conversationId)
      .neq("source", "system")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const lastAt = lastMsg ? Date.parse(lastMsg.created_at) : 0;
    const dueAt = lastAt + SESSION_GAP_MS;
    if (Date.now() < dueAt || lastMsg?.direction === "in") {
      // A conversa continuou: confere de novo quando completar o tempo de inatividade
      if (Date.now() - lastAt < 24 * 3600_000) {
        await enqueueDeduped(
          "agent_survey",
          { conversationId, contactId: ctx.contact.id, trigger: "idle" },
          new Date(Math.max(dueAt, Date.now() + 60_000)),
          `agent_survey:${conversationId}`,
        );
      }
      return;
    }
  }

  // Janela de 24h da Meta
  if (ctx.contact.window_expires_at && Date.parse(ctx.contact.window_expires_at) <= Date.now()) return;

  await sendSurveyText(ctx, surveyRatingPrompt(ctx.channel));
  await db.from("agent_surveys").insert({
    workspace_id: ctx.account.workspace_id,
    agent_id: lastInteraction.agent_id,
    conversation_id: conversationId,
    channel: ctx.channel,
    trigger,
  });
}

export interface PendingSurvey {
  id: string;
  status: "awaiting_rating" | "awaiting_resolution";
}

/** Pesquisa enviada nas últimas 24h aguardando resposta do cliente. */
export async function findPendingSurvey(conversationId: string): Promise<PendingSurvey | null> {
  try {
    const { data } = await admin()
      .from("agent_surveys")
      .select("id, status")
      .eq("conversation_id", conversationId)
      .in("status", ["awaiting_rating", "awaiting_resolution"])
      .gt("sent_at", new Date(Date.now() - 24 * 3600_000).toISOString())
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return (data as PendingSurvey | null) ?? null;
  } catch {
    return null;
  }
}

export function readSurveyAnswer(
  survey: PendingSurvey,
  text: string | null | undefined,
): number | SurveyResolution | null {
  return survey.status === "awaiting_rating" ? parseSurveyRating(text) : parseSurveyResolution(text);
}

/**
 * Trata a mensagem do cliente enquanto há pesquisa pendente.
 * Retorna true quando a mensagem era resposta da pesquisa (não segue para o agente).
 */
export async function handleSurveyReply(
  ctx: RunContext,
  survey: PendingSurvey,
  text: string | null | undefined,
): Promise<boolean> {
  const db = admin();
  const answer = readSurveyAnswer(survey, text);
  if (answer === null) {
    // O cliente mudou de assunto: a pesquisa fica sem resposta e o atendimento segue
    await db.from("agent_surveys").update({ status: "ignored" }).eq("id", survey.id);
    return false;
  }

  if (survey.status === "awaiting_rating") {
    await db
      .from("agent_surveys")
      .update({ rating: answer, status: "awaiting_resolution", answered_at: new Date().toISOString() })
      .eq("id", survey.id);
    await sendSurveyText(ctx, SURVEY_RESOLUTION_PROMPT);
  } else {
    await db
      .from("agent_surveys")
      .update({ resolution: answer, status: "completed", answered_at: new Date().toISOString() })
      .eq("id", survey.id);
    await sendSurveyText(ctx, SURVEY_THANKS);
  }
  return true;
}
