import "server-only";
import { admin } from "../supabase/admin";
import { env } from "../env";
import { IgApiError, replyToComment, sendMessage, toGraphMessage, typingOn } from "../instagram/api";
import { WaApiError } from "../whatsapp/api";
import { EvolutionApiError } from "../whatsapp/evolution";
import { searchKnowledge } from "../knowledge/search";
import { buildAgentPrompt, findActiveAgentForChannel } from "../ai/agent-service";
import type { Effect } from "../engine/types";
import type { IgAccountRow, RunContext } from "./types";
import { generateReply } from "./ai";
import { enqueue } from "./jobs";
import { waSendMessage, waSendText } from "./wa-send";
import { recordAgentInteraction } from "./agent-metrics";

export interface ExecResult {
  /** A janela fechou ou a conta caiu: sessão deve expirar */
  aborted: boolean;
  /** Efeitos restantes foram reagendados (rate limit) */
  deferred: boolean;
}

export async function recordOutbound(
  ctx: RunContext,
  opts: { mid?: string; text?: string; kind: string; payload?: unknown; source: "bot" | "agent" | "system" },
) {
  const db = admin();
  await db.from("messages").upsert(
    {
      workspace_id: ctx.account.workspace_id,
      conversation_id: ctx.conversation.id,
      direction: "out",
      source: opts.source,
      mid: opts.mid ?? null,
      kind: opts.kind,
      text: opts.text ?? null,
      payload: opts.payload ?? null,
    },
    { onConflict: "mid", ignoreDuplicates: true },
  );
  const nowIso = new Date().toISOString();
  const basePatch = {
    last_message_at: nowIso,
    last_message_preview: (opts.text ?? `[${opts.kind}]`).slice(0, 120),
  };
  const { error: outErr } = await db
    .from("conversations")
    .update(basePatch)
    .eq("id", ctx.conversation.id);
  void outErr;
  if (opts.source === "bot" || opts.source === "agent") {
    // Registra first_response_at apenas uma vez (O(1) quando migration 0015 aplicada)
    await db
      .from("conversations")
      .update({ first_response_at: nowIso })
      .eq("id", ctx.conversation.id)
      .is("first_response_at", null);
  }
}

function windowOpen(ctx: RunContext) {
  // Se o contato acabou de interagir por clique de botão ou mensagem, ou ainda não teve data registrada,
  // permitimos o envio e deixamos a Meta validar (se expirado, a Meta retorna erro específico capturado abaixo).
  if (!ctx.contact.window_expires_at) return true;
  return new Date(ctx.contact.window_expires_at) > new Date();
}

/**
 * Executa os efeitos do motor em ordem. Tags/campos são acumulados e gravados
 * de uma vez no final. Em rate limit, os efeitos restantes viram um job.
 */
export async function executeEffects(
  ctx: RunContext,
  effects: Effect[],
  meta: { flowId: string; sessionId?: string },
): Promise<ExecResult> {
  const db = admin();
  const tags = new Set(ctx.contact.tags);
  const fields = { ...ctx.contact.fields };
  let contactDirty = false;
  const result: ExecResult = { aborted: false, deferred: false };

  for (let i = 0; i < effects.length; i++) {
    const e = effects[i];

    if (e.type === "send" || e.type === "ai_reply") {
      const viaComment = e.viaCommentId;
      if (!viaComment && !windowOpen(ctx)) {
        result.aborted = true; // fora da janela de 24h: não envia
        break;
      }
      const allowed = await db.rpc("consume_rate", { account: ctx.account.id, max_per_hour: env.maxSendsPerHour });
      if (allowed.data === false) {
        const next = new Date();
        next.setUTCMinutes(60, 5, 0);
        await enqueue("send_effects", {
          accountId: ctx.account.id,
          contactId: ctx.contact.id,
          flowId: meta.flowId,
          sessionId: meta.sessionId,
          effects: effects.slice(i),
        }, next);
        result.deferred = true;
        break;
      }

      try {
        let text: string | undefined;
        let aiAgentId: string | null = null;
        const aiStartedAt = Date.now();

        if (e.type === "ai_reply") {
          const history = await loadHistory(ctx.conversation.id);
          if (e.userText && history.at(-1)?.content !== e.userText) history.push({ role: "user", content: e.userText });

          let prompt = e.systemPrompt;
          try {
            const agentChannel = ctx.channel === "instagram" ? "instagram" : "whatsapp";
            const agent = await findActiveAgentForChannel(ctx.account.workspace_id, agentChannel);

            if (agent) {
              aiAgentId = agent.id;
              prompt = await buildAgentPrompt(agent, e.userText || history.at(-1)?.content || "", {
                contactId: ctx.contact.id,
                conversationId: ctx.conversation.id,
                hasHistory: history.length > 1,
                channel: agentChannel,
                historyText: history
                  .filter((h) => h.role === "user")
                  .map((h) => h.content)
                  .join(" "),
                recentMessages: history,
              });
            } else {
              const res = await searchKnowledge(ctx.account.workspace_id, e.userText || history.at(-1)?.content || "", undefined, 3);
              if (res.length > 0) {
                prompt += `\n\n--- BASE DE CONHECIMENTO ---\n` + res.map((r) => r.content).join("\n\n");
              }
            }
          } catch (err) {
            console.warn("[effects ai_reply] Falha ao enriquecer com agente/base:", err);
          }

          text = await generateReply({
            systemPrompt: prompt,
            history,
            channel: ctx.channel === "instagram" ? "instagram" : "whatsapp",
            workspaceId: ctx.account.workspace_id,
            source: "flow_ai_reply",
          });
        }

        if (ctx.channel === "whatsapp") {
          if (e.type === "ai_reply") {
            const mid = await waSendText(ctx, text!);
            await recordOutbound(ctx, {
              mid,
              text,
              kind: "text",
              source: "bot",
            });
          } else {
            const mid = await waSendMessage(ctx, e.message, meta.flowId, e.nodeId);
            text = e.message.text ?? (e.message.imageUrl ? "[imagem]" : undefined);
            await recordOutbound(ctx, {
              mid,
              text,
              kind: e.message.buttons?.length ? "buttons" : e.message.imageUrl && !e.message.text ? "image" : "text",
              payload: e.message,
              source: "bot",
            });
          }
        } else if (ctx.channel === "site") {
          const outText = e.type === "ai_reply" ? text : e.message.text ?? "[mensagem]";
          await recordOutbound(ctx, {
            text: outText,
            kind: "text",
            source: "bot",
          });
        } else {
          const igAcc = ctx.account as IgAccountRow;
          let message: Record<string, unknown>;
          if (e.type === "ai_reply") {
            if (!viaComment && ctx.contact.igsid) await typingOn(ctx.token, ctx.contact.igsid);
            message = { text: text! };
          } else {
            message = toGraphMessage(e.message, meta.flowId, e.nodeId);
            text = e.message.text ?? (e.message.imageUrl ? "[imagem]" : undefined);
          }
          const recipient = viaComment ? { comment_id: viaComment } : { id: ctx.contact.igsid! };
          const sent = await sendMessage(ctx.token, recipient, message, { igUserId: igAcc.ig_user_id });
          await recordOutbound(ctx, {
            mid: sent.message_id,
            text,
            kind: e.type === "send" && e.message.buttons?.length ? "buttons" : e.type === "send" && e.message.imageUrl && !e.message.text ? "image" : "text",
            payload: e.type === "send" ? e.message : null,
            source: "bot",
          });
        }

        if (e.type === "ai_reply") {
          await recordAgentInteraction({
            workspaceId: ctx.account.workspace_id,
            agentId: aiAgentId,
            conversationId: ctx.conversation.id,
            contactId: ctx.contact.id,
            channel: ctx.channel,
            question: e.userText ?? "",
            answer: text ?? "",
            startedAt: aiStartedAt,
          });
        }
      } catch (err) {
        if (err instanceof IgApiError) {
          if (err.isAuth) {
            await db.from("ig_accounts").update({ status: "token_expired" }).eq("id", ctx.account.id);
            result.aborted = true;
            break;
          }
          if (err.isWindowClosed) {
            result.aborted = true;
            break;
          }
        }
        if (err instanceof WaApiError) {
          if (err.status === 401 || err.code === 190) {
            await db.from("whatsapp_accounts").update({ status: "disconnected" }).eq("id", ctx.account.id);
            result.aborted = true;
            break;
          }
        }
        if (err instanceof EvolutionApiError) {
          if (err.status === 401 || err.status === 403 || err.status === 404) {
            await db.from("whatsapp_accounts").update({ status: "disconnected" }).eq("id", ctx.account.id);
            result.aborted = true;
            break;
          }
        }
        throw err;
      }
      continue;
    }

    switch (e.type) {
      case "add_tag":
        tags.add(e.tag);
        contactDirty = true;
        break;
      case "remove_tag":
        tags.delete(e.tag);
        contactDirty = true;
        break;
      case "set_field":
        fields[e.field] = e.value;
        contactDirty = true;
        break;
      case "handoff":
        await db.from("conversations").update({ status: "human", unread_count: 1 }).eq("id", ctx.conversation.id);
        ctx.conversation.status = "human";
        await recordOutbound(ctx, { kind: "system", text: "Conversa transferida para atendimento humano", source: "system" });
        break;
      case "webhook":
        try {
          await fetch(e.url, {
            method: "POST",
            headers: { "Content-Type": "application/json", "User-Agent": "ReplyFlow-Webhook/1.0" },
            body: JSON.stringify({ ...e.body, contact: { id: ctx.contact.id, igsid: ctx.contact.igsid, username: ctx.contact.username, tags: [...tags], fields } }),
            signal: AbortSignal.timeout(5000),
          });
        } catch (err) {
          console.warn("[webhook action] falhou", e.url, err);
        }
        break;
      case "schedule":
        if (meta.sessionId) {
          await enqueue("resume_session", { sessionId: meta.sessionId }, new Date(Date.now() + e.minutes * 60_000));
        }
        break;
    }
  }

  if (contactDirty) {
    const upd = { tags: [...tags], fields };
    await db.from("contacts").update(upd).eq("id", ctx.contact.id);
    Object.assign(ctx.contact, upd);
  }
  return result;
}

export interface SessionMessageRow {
  direction: string;
  text: string | null;
  source?: string | null;
  created_at?: string | null;
}

/**
 * Isola apenas os turnos pertencentes à sessão ativa contínua.
 * Se houver um hiato > `maxGapHours` (padrão 6h) entre mensagens consecutivas
 * ou entre a última mensagem registrada e o instante atual (`nowMs`),
 * mensagens anteriores ao hiato são descartadas (pertencem a atendimentos passados).
 */
export function filterSessionMessagesByGap<T extends { created_at?: string | null }>(
  rowsChronological: T[],
  maxGapHours = 6,
  nowMs: number = Date.now(),
): T[] {
  if (rowsChronological.length === 0) return [];
  const maxGapMs = Math.max(0.5, maxGapHours) * 3600_000;

  const parseTs = (val?: string | null): number | null => {
    if (!val) return null;
    const ms = Date.parse(val);
    return Number.isNaN(ms) ? null : ms;
  };

  // Se a mensagem mais recente já está fora da janela contínua em relação ao agora, inicia sessão limpa
  const lastTs = parseTs(rowsChronological[rowsChronological.length - 1]?.created_at);
  if (lastTs !== null && nowMs - lastTs > maxGapMs) {
    return [];
  }

  let startIdx = 0;
  for (let i = rowsChronological.length - 1; i >= 1; i--) {
    const currTs = parseTs(rowsChronological[i]?.created_at);
    const prevTs = parseTs(rowsChronological[i - 1]?.created_at);
    if (currTs !== null && prevTs !== null && currTs - prevTs > maxGapMs) {
      startIdx = i;
      break;
    }
  }

  return rowsChronological.slice(startIdx);
}

/**
 * Carrega apenas o histórico da sessão ativa (janela contínua com hiato máximo de `maxGapHours`, padrão 6h),
 * evitando puxar assuntos ou chamados de atendimentos de outras datas.
 */
export async function loadSessionHistory(conversationId: string, maxGapHours = 6) {
  const { data } = await admin()
    .from("messages")
    .select("direction, text, source, created_at")
    .eq("conversation_id", conversationId)
    .not("text", "is", null)
    .neq("source", "system")
    .order("created_at", { ascending: false })
    .limit(24);
  const chronological = ((data ?? []) as SessionMessageRow[]).reverse();
  const activeSession = filterSessionMessagesByGap(chronological, maxGapHours);
  return activeSession.map((m) => ({
    role: m.direction === "in" ? ("user" as const) : ("assistant" as const),
    content: m.text as string,
  }));
}

export async function loadHistory(conversationId: string, maxGapHours = 6) {
  return loadSessionHistory(conversationId, maxGapHours);
}

/** Resposta pública ao comentário (sorteia uma das opções). */
export async function publicReply(token: string, commentId: string, options: string[] | undefined) {
  const list = (options ?? []).map((s) => s.trim()).filter(Boolean);
  if (!list.length) return;
  const text = list[Math.floor(Math.random() * list.length)];
  try {
    await replyToComment(token, commentId, text);
  } catch (err) {
    console.warn("[public reply] falhou", err);
  }
}
