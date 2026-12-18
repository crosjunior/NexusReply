import "server-only";
import { admin } from "../supabase/admin";
import { decrypt } from "../crypto";
import { decodePayload } from "../engine/core";
import { pickTrigger, type TriggerRow } from "../engine/matching";
import type { EngineEvent, EntryContext } from "../engine/types";
import { getUserProfile, sendMessage } from "../instagram/api";
import type { NormalizedEvent } from "../instagram/webhook";
import { markWaRead } from "../whatsapp/api";
import { fetchEvolutionMediaBase64, markEvolutionRead } from "../whatsapp/evolution";
import { detectWhatsAppLeadAttribution } from "../whatsapp/lead-attribution";
import type { NormalizedWaEvent } from "../whatsapp/webhook";
import { findActiveAgentForChannel, matchesHandoffKeyword } from "../ai/agent-service";
import { transcribeAudio } from "../ai/transcribe";
import { loadHistory, publicReply, recordOutbound } from "./effects";
import { contextFor, latestSessionForFlow, latestWaitingSession, loadFlow, runSession } from "./sessions";
import type { ContactRow, ConversationRow, FlowRow, IgAccountRow, RunContext, WaAccountRow } from "./types";
import { enqueue } from "./jobs";
import { isEvolutionAccount, waSendText } from "./wa-send";
import { runAutomations } from "../crm/automation-runner";
import { ensureAutoDealForContact } from "../crm/auto-deal";
import { refreshContactLeadScore } from "../crm/lead-scoring-realtime";
import { getFeatureConfig, isFeatureEnabled } from "../workspace/feature-keys";
import {
  classifyOutgoingEcho,
  computePauseUntilIso,
  isBotPaused,
  isContactOptedOut,
  isMissingP3ColumnError,
  matchesOptOutPhrase,
} from "./bot-control";
import { scheduleAiReplyBatch } from "./message-batching";
import { runWaAiAttendanceReply } from "./wa-ai-reply";
import { evaluateMediaUrgency, storeInboundMediaInStorage } from "./media-ticket";
import { findPendingSurvey, handleSurveyReply, readSurveyAnswer, recordAgentInteraction } from "./agent-metrics";
import {
  handleInstagramAiReply,
  isInstagramWindowOpen,
  transcribeInstagramAudioUrl,
} from "./ig-agent-reply";
import { applyAreaTag, resolveChannelRouting } from "../crm/areas";
import { classifyConversationTopic } from "../crm/agent-analytics";
import {
  buildCommercialLeadPromptContext,
  extractLeadCodeFromText,
  lookupLeadByCode,
  type CommercialLeadContext,
} from "../crm/commercial-leads";

const wsSettingsCache = new Map<string, { at: number; settings: Record<string, unknown> | null }>();
async function loadWorkspaceSettings(workspaceId: string): Promise<Record<string, unknown> | null> {
  const hit = wsSettingsCache.get(workspaceId);
  if (hit && Date.now() - hit.at < 15_000) return hit.settings;
  const { data } = await admin().from("workspaces").select("settings").eq("id", workspaceId).maybeSingle();
  const settings = (data?.settings as Record<string, unknown> | null) ?? null;
  wsSettingsCache.set(workspaceId, { at: Date.now(), settings });
  return settings;
}

export class LockBusy extends Error {}

const OPTOUT_CONFIRMATION_TEXT =
  "Você foi descadastrado e não receberá mais mensagens automáticas por aqui. Se precisar falar com nossa equipe no futuro, basta enviar uma mensagem.";

async function updateConversationBotState(
  conversationId: string,
  patch: { status: "bot" | "human"; bot_paused_until: string | null },
) {
  const db = admin();
  const { error } = await db.from("conversations").update(patch).eq("id", conversationId);
  if (error && isMissingP3ColumnError(error)) {
    await db.from("conversations").update({ status: patch.status }).eq("id", conversationId);
  }
}

async function handleOutgoingEcho(
  ctx: RunContext,
  wsSettings: Record<string, unknown> | null,
  opts: { mid: string; text?: string },
): Promise<"done"> {
  if (!isFeatureEnabled(wsSettings, "bot_control_v2")) {
    await insertInbound(ctx, {
      mid: opts.mid,
      text: opts.text,
      kind: "text",
      direction: "out",
      source: "agent",
    });
    return "done";
  }

  try {
    let existingSource: string | null = null;
    if (opts.mid) {
      const { data: existingMsg } = await admin()
        .from("messages")
        .select("source")
        .eq("mid", opts.mid)
        .maybeSingle();
      existingSource = (existingMsg as { source?: string } | null)?.source ?? null;
    }

    const cls = classifyOutgoingEcho({
      existingMessageSource: existingSource,
      text: opts.text,
      botControlEnabled: true,
    });

    if (!cls.shouldRecord) {
      return "done";
    }

    if (cls.kind === "command_off") {
      await insertInbound(ctx, {
        mid: opts.mid,
        text: "Bot pausado manualmente (#off).",
        kind: "system",
        direction: "out",
        source: "system",
      });
      await updateConversationBotState(ctx.conversation.id, {
        status: "human",
        bot_paused_until: null,
      });
      ctx.conversation.status = "human";
      ctx.conversation.bot_paused_until = null;
      return "done";
    }

    if (cls.kind === "command_on") {
      if (isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(ctx.contact)) {
        await insertInbound(ctx, {
          mid: opts.mid,
          text: "Contato possui opt-out LGPD ativo: bot mantido pausado.",
          kind: "system",
          direction: "out",
          source: "system",
        });
        return "done";
      }
      await insertInbound(ctx, {
        mid: opts.mid,
        text: "Bot reativado manualmente (#on).",
        kind: "system",
        direction: "out",
        source: "system",
      });
      await updateConversationBotState(ctx.conversation.id, {
        status: "bot",
        bot_paused_until: null,
      });
      ctx.conversation.status = "bot";
      ctx.conversation.bot_paused_until = null;
      return "done";
    }

    await insertInbound(ctx, {
      mid: opts.mid,
      text: opts.text,
      kind: "text",
      direction: "out",
      source: "agent",
    });
    const cfg = getFeatureConfig(wsSettings);
    const pauseUntil = computePauseUntilIso(cfg.bot_pause_hours);
    await updateConversationBotState(ctx.conversation.id, {
      status: "human",
      bot_paused_until: pauseUntil,
    });
    ctx.conversation.status = "human";
    ctx.conversation.bot_paused_until = pauseUntil;
    return "done";
  } catch (err) {
    console.warn("[bot-control] erro isolado ao classificar eco/fromMe:", err);
    await insertInbound(ctx, {
      mid: opts.mid,
      text: opts.text,
      kind: "text",
      direction: "out",
      source: "agent",
    });
    return "done";
  }
}

async function handleInboundBotControlAndOptOut(
  ctx: RunContext,
  wsSettings: Record<string, unknown> | null,
  text: string | undefined,
): Promise<boolean> {
  const db = admin();

  if (isFeatureEnabled(wsSettings, "optout_lgpd")) {
    if (isContactOptedOut(ctx.contact)) {
      try {
        if (ctx.conversation.status !== "human") {
          await updateConversationBotState(ctx.conversation.id, {
            status: "human",
            bot_paused_until: null,
          });
          ctx.conversation.status = "human";
          ctx.conversation.bot_paused_until = null;
        }
      } catch (err) {
        console.warn("[optout_lgpd] falha ao manter status human em reabertura:", err);
      }
      return true;
    }

    const cfg = getFeatureConfig(wsSettings);
    if (matchesOptOutPhrase(text, cfg.optout_keywords)) {
      try {
        const nowIso = new Date().toISOString();
        const { error: cErr } = await db
          .from("contacts")
          .update({
            opted_out_at: nowIso,
            consent_whatsapp: false,
            consent_marketing: false,
            consent_updated_at: nowIso,
          })
          .eq("id", ctx.contact.id);
        if (cErr) {
          if (isMissingP3ColumnError(cErr)) {
            await db
              .from("contacts")
              .update({
                consent_whatsapp: false,
                consent_marketing: false,
                consent_updated_at: nowIso,
              })
              .eq("id", ctx.contact.id);
          } else {
            console.warn("[optout_lgpd] falha ao marcar opted_out_at:", cErr.message);
          }
        }
        ctx.contact.opted_out_at = nowIso;

        await updateConversationBotState(ctx.conversation.id, {
          status: "human",
          bot_paused_until: null,
        });
        ctx.conversation.status = "human";
        ctx.conversation.bot_paused_until = null;

        await db.from("privacy_requests").insert({
          workspace_id: ctx.account.workspace_id,
          contact_id: ctx.contact.id,
          requester_name:
            ctx.contact.name ||
            ctx.contact.username ||
            ctx.contact.phone_number ||
            ctx.contact.igsid ||
            "Contato",
          type: "revoke_consent",
          status: "done",
          resolved_at: nowIso,
          notes: `Opt-out automático via ${ctx.channel}: "${(text ?? "").slice(0, 120)}"`,
        });

        try {
          const { data: cancelledSessions } = await db
            .from("flow_sessions")
            .update({ status: "cancelled" })
            .eq("contact_id", ctx.contact.id)
            .in("status", ["waiting_input", "waiting_any", "waiting_click", "scheduled"])
            .select("id");
          await db
            .from("jobs")
            .update({ status: "done", last_error: "cancelled_optout" })
            .eq("status", "queued")
            .eq("type", "send_effects")
            .contains("payload", { contactId: ctx.contact.id });
          for (const s of (cancelledSessions ?? []) as Array<{ id: string }>) {
            await db
              .from("jobs")
              .update({ status: "done", last_error: "cancelled_optout" })
              .eq("status", "queued")
              .eq("type", "resume_session")
              .contains("payload", { sessionId: s.id });
          }
        } catch (cancelErr) {
          console.warn("[optout_lgpd] falha ao cancelar sessões/jobs pendentes:", cancelErr);
        }

        let confirmMid: string | undefined;
        try {
          if (ctx.channel === "whatsapp") {
            confirmMid = await waSendText(ctx, OPTOUT_CONFIRMATION_TEXT);
          } else if (ctx.contact.igsid) {
            const sent = await sendMessage(
              ctx.token,
              { id: ctx.contact.igsid },
              { text: OPTOUT_CONFIRMATION_TEXT },
              { igUserId: (ctx.account as IgAccountRow).ig_user_id },
            );
            confirmMid = sent.message_id;
          }
        } catch (sendErr) {
          console.warn("[optout_lgpd] falha ao enviar confirmação de saída:", sendErr);
        }

        try {
          await recordOutbound(ctx, {
            mid: confirmMid,
            text: OPTOUT_CONFIRMATION_TEXT,
            kind: "text",
            source: "bot",
          });
        } catch {
          // não impede conclusão do opt-out
        }
      } catch (err) {
        console.error("[optout_lgpd] erro isolado ao processar saída LGPD:", err);
      }
      return true;
    }
  }

  if (isFeatureEnabled(wsSettings, "bot_control_v2")) {
    try {
      if (ctx.conversation.status === "human") {
        if (isBotPaused(ctx.conversation)) {
          return true;
        }
        await updateConversationBotState(ctx.conversation.id, {
          status: "bot",
          bot_paused_until: null,
        });
        ctx.conversation.status = "bot";
        ctx.conversation.bot_paused_until = null;
        try {
          await recordOutbound(ctx, {
            kind: "system",
            text: "Pausa automática expirada: bot reativado.",
            source: "system",
          });
        } catch {
          // ignora falha de log
        }
      }
    } catch (err) {
      console.warn("[bot-control] falha ao verificar pausa automática:", err);
    }
  }

  return ctx.conversation.status !== "bot";
}

/** Processa um evento normalizado de webhook (idempotente por dedupe_key). */
export async function processEvent(ev: NormalizedEvent): Promise<"done" | "ignored"> {
  if (ev.kind === "ignored") return "ignored";
  const db = admin();

  const { data: account } = await db
    .from("ig_accounts")
    .select("id, workspace_id, ig_user_id, username, access_token_enc, token_expires_at, status")
    .eq("ig_user_id", ev.igUserId)
    .eq("status", "active")
    .maybeSingle<IgAccountRow>();
  if (!account) return "ignored";

  const userId = ev.kind === "comment" ? ev.fromId : ev.senderId;
  if (userId === account.ig_user_id) return "ignored"; // a própria conta comentando

  // lock por contato: evita duas execuções concorrentes do motor
  const lockKey = `contact:${account.id}:${userId}`;
  const { data: locked } = await db.rpc("acquire_lock", { lock_key: lockKey, ttl_seconds: 60 });
  if (!locked) throw new LockBusy(lockKey);

  try {
    const token = decrypt(account.access_token_enc);
    const opensWindow = ev.kind !== "comment" && !(ev.kind === "message" && ev.isEcho);
    const { contact, isNew: isNewContact } = await upsertContact(account, token, userId, {
      username: ev.kind === "comment" ? ev.fromUsername : undefined,
      opensWindow,
    });
    if (opensWindow) {
      contact.window_expires_at = new Date(Date.now() + 24 * 3600_000).toISOString();
    }
    const wsSettings = await loadWorkspaceSettings(account.workspace_id);
    const igRouting = resolveChannelRouting(account as unknown as Record<string, unknown>, wsSettings, account.id);
    const conversation = await upsertConversation(account, contact, wsSettings);
    const ctx = contextFor(account, contact, conversation);

    const outcome = await (async (): Promise<"done" | "ignored"> => {
      if (ev.kind === "message" && ev.isEcho) {
        // mensagem enviada pela equipe direto no app do Instagram (ou eco do próprio bot)
        return await handleOutgoingEcho(ctx, wsSettings, { mid: ev.mid, text: ev.text });
      }

      if (ev.kind === "comment") return await handleComment(ctx, ev);

      const isPostback = ev.kind === "postback";
      const audioAtt =
        ev.kind === "message"
          ? ev.attachments?.find((a) => a.type === "audio" && Boolean(a.payload?.url))
          : undefined;
      // Resposta da pesquisa de satisfação não reabre a conversa nem segue para o agente
      const igSurvey = ev.kind === "message" && ev.text ? await findPendingSurvey(conversation.id) : null;
      const igSurveyAnswer = igSurvey && ev.kind === "message" ? readSurveyAnswer(igSurvey, ev.text) !== null : false;
      const inserted = await insertInbound(ctx, {
        mid: ev.mid,
        text: isPostback ? ev.title : ev.text || attachmentLabel(ev),
        kind: isPostback ? "postback" : ev.storyReply ? "story_reply" : isStoryMention(ev) ? "story_mention" : audioAtt ? "audio" : "text",
        payload: isPostback ? { payload: ev.payload } : { attachments: ev.attachments, quick_reply: ev.quickReplyPayload, story: ev.storyReply },
        direction: "in",
        source: "user",
        skipReopen: (isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(contact)) || igSurveyAnswer,
      });
      if (!inserted) return "ignored"; // duplicado
      if (igSurvey && ev.kind === "message" && (await handleSurveyReply(ctx, igSurvey, ev.text))) return "done";

      let effectiveIgText = isPostback ? ev.title : ev.text;
      const igOptedOut = isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(contact);

      if (
        audioAtt?.payload?.url &&
        !igOptedOut &&
        isFeatureEnabled(wsSettings, "instagram_ai_agent") &&
        isFeatureEnabled(wsSettings, "audio_transcription")
      ) {
        let igTranscript: string | null = null;
        try {
          const tr = await transcribeInstagramAudioUrl(audioAtt.payload.url, {
            preferredProvider: getFeatureConfig(wsSettings).transcription_provider,
            workspaceId: account.workspace_id,
          });
          if (tr.ok && tr.text) {
            igTranscript = tr.text;
            await db
              .from("messages")
              .update({
                text: tr.text,
                payload: {
                  attachments: ev.kind === "message" ? ev.attachments : undefined,
                  transcript: tr.text,
                  transcription_provider: tr.provider,
                  transcription_model: tr.model,
                },
              })
              .eq("mid", ev.mid);
            await db
              .from("conversations")
              .update({ last_message_preview: tr.text.slice(0, 120) })
              .eq("id", conversation.id);
          }
        } catch (err) {
          console.warn("[processEvent] falha isolada na transcrição de áudio IG:", err);
        }

        if (igTranscript) {
          effectiveIgText = igTranscript;
        } else {
          const canReplyAudioErr =
            conversation.status === "bot" &&
            !(isFeatureEnabled(wsSettings, "bot_control_v2") && isBotPaused(conversation)) &&
            isInstagramWindowOpen(contact.window_expires_at);
          if (canReplyAudioErr) {
            const fallbackMsg =
              "Recebi seu áudio, mas não consegui transcrevê-lo agora. Pode me enviar por texto, por favor?";
            try {
              const sent = await sendMessage(
                token,
                { id: contact.igsid! },
                { text: fallbackMsg },
                { igUserId: account.ig_user_id },
              );
              await recordOutbound(ctx, { mid: sent.message_id, text: fallbackMsg, kind: "text", source: "bot" });
            } catch (sendErr) {
              console.warn("[processEvent] falha ao pedir texto após erro de áudio IG:", sendErr);
            }
          }
          return "done";
        }
      }

      if (await handleInboundBotControlAndOptOut(ctx, wsSettings, effectiveIgText)) return "done";

      // ---- clique em botão / quick reply --------------------------------
      const rawPayload = isPostback ? ev.payload : ev.quickReplyPayload;
      console.log("[processEvent] Inbound text/payload:", { isPostback, rawPayload, text: ev.kind === "message" ? effectiveIgText : undefined });
      const pb = decodePayload(rawPayload);
      if (pb) {
        console.log("[processEvent] Decoded payload:", pb);
        const flow = await loadFlow(pb.flowId);
        if (flow && flow.workspace_id === account.workspace_id) {
          const session = await latestSessionForFlow(contact.id, flow.id);
          const event: EngineEvent = { type: "postback", nodeId: pb.nodeId, handleId: pb.handleId };
          if (await runSession(ctx, flow, event, { session })) return "done";
        }
      }

      const text = effectiveIgText;

      // ---- sessão aguardando resposta -----------------------------------
      const waiting = await latestWaitingSession(contact.id);
      const triggers = await loadTriggers(account.workspace_id);

      // palavra-chave de DM tem prioridade sobre um "aguardando clique"
      const kw = text ? pickTrigger(triggers, "dm_keyword", text) : null;
      const waitingNeedsText = waiting && ["waiting_input", "waiting_ai", "waiting_any"].includes(waiting.status);

      if (waiting && (waitingNeedsText || !kw)) {
        const flow = await loadFlow(waiting.flow_id);
        if (flow && (await runSession(ctx, flow, { type: "text", text: text ?? "" }, { session: waiting }))) return "done";
      }

      // ---- gatilhos --------------------------------------------------------
      if (!isPostback && isStoryMention(ev)) {
        const t = pickTrigger(triggers, "story_mention", "");
        if (t && (await startFlow(ctx, t, { type: "story_mention", text }))) return "done";
      }
      if (!isPostback && ev.storyReply) {
        const t = pickTrigger(triggers, "story_reply", text ?? "");
        if (t && (await startFlow(ctx, t, { type: "story_reply", text }))) return "done";
      }
      if (kw && (await startFlow(ctx, kw, { type: "dm", text }))) return "done";

      const def = pickTrigger(triggers, "default_reply", "");
      if (def && (await cooldownOk(contact.id, def)) && (await startFlow(ctx, def, { type: "dm", text }))) {
        return "done";
      }

      // ---- Agente de IA no Instagram Direct (somente se nenhum fluxo/gatilho respondeu) ----
      if (
        ev.kind === "message" &&
        !ev.isEcho &&
        text &&
        isFeatureEnabled(wsSettings, "instagram_ai_agent")
      ) {
        try {
          let scheduled = false;
          if (isFeatureEnabled(wsSettings, "message_batching") && isInstagramWindowOpen(contact.window_expires_at)) {
            const igAgent = await findActiveAgentForChannel(account.workspace_id, "instagram", {
              preferredAgentId: igRouting.agent_id,
              area: igRouting.area,
            });
            if (!(igAgent && matchesHandoffKeyword(igAgent, text))) {
              const cfg = getFeatureConfig(wsSettings);
              const batch = await scheduleAiReplyBatch({
                workspaceId: account.workspace_id,
                conversationId: conversation.id,
                contactId: contact.id,
                channel: "instagram",
                delaySec: cfg.message_batching_delay_sec,
              });
              scheduled = !batch.fallbackImmediate;
            }
          }

          if (!scheduled) {
            await handleInstagramAiReply({
              account,
              contact,
              conversation,
              ctx,
              token,
              wsSettings,
              igRouting,
              userMessage: text,
            });
          }
        } catch (err) {
          console.error("[processEvent] Falha isolada em instagram_ai_agent:", err);
        }
      }

      return "done";
    })();

    if (
      outcome === "done" &&
      ev.kind !== "comment" &&
      !(ev.kind === "message" && ev.isEcho)
    ) {
      if (isFeatureEnabled(wsSettings, "auto_deal_from_conversation")) {
        try {
          if (isNewContact) {
            await runAutomations(
              account.workspace_id,
              "contact_created",
              contact as unknown as Record<string, unknown>,
              { entityType: "contact", entityId: contact.id },
            );
          }
          await ensureAutoDealForContact({
            workspaceId: account.workspace_id,
            contactId: contact.id,
            conversationId: conversation.id,
            channel: "instagram",
            area: (conversation as { area?: string | null }).area ?? igRouting.area,
            contactName: contact.name || contact.username,
            settings: wsSettings,
          });
        } catch (err) {
          console.error("[processEvent] Falha isolada em auto-deal/contact_created:", err);
        }
      }
      try {
        await refreshContactLeadScore(account.workspace_id, contact.id);
      } catch (err) {
        console.warn("[processEvent] Falha isolada em refreshContactLeadScore:", err);
      }
    }

    return outcome;
  } finally {
    await db.rpc("release_lock", { lock_key: lockKey });
  }
}

// ---------------------------------------------------------------------

async function handleComment(ctx: RunContext, ev: Extract<NormalizedEvent, { kind: "comment" }>) {
  const db = admin();
  await insertInbound(ctx, {
    mid: `comment:${ev.commentId}`,
    text: ev.text,
    kind: "comment",
    payload: { comment_id: ev.commentId, media_id: ev.mediaId, media_type: ev.mediaProductType },
    direction: "in",
    source: "user",
  });

  const triggers = await loadTriggers(ctx.account.workspace_id);
  const t = pickTrigger(triggers, "comment_keyword", ev.text, { mediaId: ev.mediaId });
  if (!t) return "done" as const;

  // 1 private reply por comentário (a Meta rejeita o segundo)
  const { error } = await db
    .from("comment_replies")
    .insert({ comment_id: ev.commentId, ig_account_id: ctx.account.id, trigger_id: t.id });
  if (error) return "ignored" as const;

  await publicReply(ctx.token, ev.commentId, t.config.publicReplies);
  await startFlow(ctx, t, { type: "comment", commentId: ev.commentId, mediaId: ev.mediaId, text: ev.text });
  return "done" as const;
}

async function startFlow(ctx: RunContext, t: TriggerRow, entry: EntryContext) {
  const flow = await loadFlow(t.flow_id);
  if (!flow) return false;
  return runSession(ctx, flow, { type: "start" }, { entry });
}

async function cooldownOk(contactId: string, t: TriggerRow) {
  const hours = Number(t.config.cooldownHours ?? 12);
  if (!hours) return true;
  const { count } = await admin()
    .from("flow_sessions")
    .select("id", { count: "exact", head: true })
    .eq("contact_id", contactId)
    .eq("flow_id", t.flow_id)
    .gte("created_at", new Date(Date.now() - hours * 3600_000).toISOString());
  return !count;
}

// Cache curto de gatilhos por workspace (instância serverless "quente")
const triggerCache = new Map<string, { at: number; rows: TriggerRow[] }>();
async function loadTriggers(workspaceId: string): Promise<TriggerRow[]> {
  const hit = triggerCache.get(workspaceId);
  if (hit && Date.now() - hit.at < 15_000) return hit.rows;
  const { data } = await admin()
    .from("triggers")
    .select("id, flow_id, type, config, priority")
    .eq("workspace_id", workspaceId)
    .eq("active", true);
  const rows = (data ?? []) as TriggerRow[];
  triggerCache.set(workspaceId, { at: Date.now(), rows });
  return rows;
}

async function upsertContact(
  account: IgAccountRow,
  token: string,
  igsid: string,
  opts: { username?: string; opensWindow: boolean },
): Promise<{ contact: ContactRow; isNew: boolean }> {
  const db = admin();
  const now = new Date();
  const { data: existing } = await db
    .from("contacts")
    .select("*")
    .eq("ig_account_id", account.id)
    .eq("igsid", igsid)
    .maybeSingle<ContactRow>();

  const windowPatch = opts.opensWindow
    ? { last_interaction_at: now.toISOString(), window_expires_at: new Date(now.getTime() + 24 * 3600_000).toISOString() }
    : {};

  if (existing) {
    const patch: Record<string, unknown> = { ...windowPatch };
    if (opts.username && !existing.username) patch.username = opts.username;
    if (Object.keys(patch).length) {
      await db.from("contacts").update(patch).eq("id", existing.id);
      Object.assign(existing, patch);
    }
    return { contact: existing, isNew: false };
  }

  const profile = await getUserProfile(token, igsid);
  const upsertPayload: Record<string, unknown> = {
    workspace_id: account.workspace_id,
    ig_account_id: account.id,
    igsid,
    origin: "instagram",
    username: profile?.username ?? opts.username ?? null,
    name: profile?.name ?? null,
    profile_pic: profile?.profile_pic ?? null,
    ...windowPatch,
  };
  let { data, error } = await db
    .from("contacts")
    .upsert(upsertPayload, { onConflict: "ig_account_id,igsid" })
    .select("*")
    .single<ContactRow>();
  if (error && /origin/i.test(error.message ?? "") && /column|schema cache|does not exist/i.test(error.message ?? "")) {
    const legacyPayload: Record<string, unknown> = { ...upsertPayload };
    delete legacyPayload.origin;
    ({ data, error } = await db
      .from("contacts")
      .upsert(legacyPayload, { onConflict: "ig_account_id,igsid" })
      .select("*")
      .single<ContactRow>());
  }
  if (error) throw error;
  return { contact: data!, isNew: true };
}

async function upsertConversation(
  account: IgAccountRow,
  contact: ContactRow,
  preloadedSettings?: Record<string, unknown> | null,
): Promise<ConversationRow> {
  const db = admin();
  const { data: existing, error: exErr } = await db
    .from("conversations")
    .select("id, workspace_id, contact_id, status, empreendimento_id, bot_paused_until")
    .eq("contact_id", contact.id)
    .maybeSingle<ConversationRow>();
  if (existing) return existing;
  if (exErr) {
    const { data: legacy } = await db
      .from("conversations")
      .select("id, workspace_id, contact_id, status")
      .eq("contact_id", contact.id)
      .maybeSingle<ConversationRow>();
    if (legacy) return legacy;
  }

  const wsSettings = preloadedSettings !== undefined ? preloadedSettings : await loadWorkspaceSettings(account.workspace_id);
  const routing = resolveChannelRouting(account as unknown as Record<string, unknown>, wsSettings, account.id);
  const basePayload = {
    workspace_id: account.workspace_id,
    ig_account_id: account.id,
    contact_id: contact.id,
    queue_id: routing.queue_id ?? null,
    conv_tags: applyAreaTag([], routing.area),
  };

  let res = await db
    .from("conversations")
    .upsert({ ...basePayload, area: routing.area }, { onConflict: "contact_id" })
    .select("id, workspace_id, contact_id, status")
    .single<ConversationRow>();
  if (res.error) {
    res = await db
      .from("conversations")
      .upsert(basePayload, { onConflict: "contact_id" })
      .select("id, workspace_id, contact_id, status")
      .single<ConversationRow>();
  }
  if (res.error) throw res.error;
  return res.data;
}

async function insertInbound(
  ctx: RunContext,
  m: {
    mid: string;
    text?: string;
    kind: string;
    payload?: unknown;
    direction: "in" | "out";
    source: "user" | "agent" | "system";
    skipReopen?: boolean;
  },
): Promise<boolean> {
  const db = admin();
  const { data } = await db
    .from("messages")
    .upsert(
      {
        workspace_id: ctx.account.workspace_id,
        conversation_id: ctx.conversation.id,
        direction: m.direction,
        source: m.source,
        mid: m.mid,
        kind: m.kind,
        text: m.text ?? null,
        payload: m.payload ?? null,
      },
      { onConflict: "mid", ignoreDuplicates: true },
    )
    .select("id");
  const inserted = (data?.length ?? 0) > 0;
  if (inserted) {
    const nowIso = new Date().toISOString();
    const { data: conv } = await db.from("conversations").select("unread_count, topic, first_inbound_at, reopen_count").eq("id", ctx.conversation.id).maybeSingle();
    const shouldReopen = m.direction === "in" && ctx.conversation.status === "closed" && !m.skipReopen;
    const baseUpdate = {
      last_message_at: nowIso,
      last_message_preview: (m.text ?? `[${m.kind}]`).slice(0, 120),
      unread_count: m.direction === "in" ? (conv?.unread_count ?? 0) + 1 : conv?.unread_count ?? 0,
      ...(shouldReopen ? { status: "bot" } : {}),
    };
    const detectedTopic = m.direction === "in" ? classifyConversationTopic(m.text) : null;
    const isReopen = shouldReopen;
    const metricsUpdate = {
      ...baseUpdate,
      ...(m.direction === "in" && !conv?.first_inbound_at ? { first_inbound_at: nowIso } : {}),
      ...(detectedTopic && (!conv?.topic || conv.topic === "outros") ? { topic: detectedTopic } : {}),
      ...(isReopen ? { reopen_count: (Number(conv?.reopen_count) || 0) + 1, resolved_at: null } : {}),
    };
    const { error: mErr } = await db.from("conversations").update(metricsUpdate).eq("id", ctx.conversation.id);
    if (mErr) {
      await db.from("conversations").update(baseUpdate).eq("id", ctx.conversation.id);
    }
    if (shouldReopen) ctx.conversation.status = "bot";
  }
  return inserted;
}

function isStoryMention(ev: Extract<NormalizedEvent, { kind: "message" | "postback" }>) {
  return ev.kind === "message" && !!ev.attachments?.some((a) => a.type === "story_mention");
}

function attachmentLabel(ev: Extract<NormalizedEvent, { kind: "message" }>) {
  const a = ev.attachments?.[0];
  if (!a) return "";
  if (a.type === "story_mention") return "[mencionou você no story]";
  return `[${a.type}]`;
}

// ---------------------------------------------------------------------
// Processamento de eventos do WhatsApp (Cloud API e Evolution API)
// ---------------------------------------------------------------------
export async function processWaEvent(ev: NormalizedWaEvent): Promise<"done" | "ignored"> {
  if (ev.kind !== "wa_message") return "ignored";
  const db = admin();

  const { data: account } = await db
    .from("whatsapp_accounts")
    .select("id, workspace_id, phone_number_id, waba_id, display_phone_number, name, access_token_enc, status, provider, instance_name, api_url")
    .eq("phone_number_id", ev.phoneNumberId)
    .eq("status", "active")
    .maybeSingle<WaAccountRow>();
  if (!account) return "ignored";

  const lockKey = `contact:wa:${account.id}:${ev.from || ev.jid}`;
  const { data: locked } = await db.rpc("acquire_lock", { lock_key: lockKey, ttl_seconds: 60 });
  if (!locked) throw new LockBusy(lockKey);

  try {
    const token = decrypt(account.access_token_enc);
    const now = new Date();
    const isEvo = isEvolutionAccount(account);
    const windowPatch = ev.fromMe
      ? {}
      : {
          last_interaction_at: now.toISOString(),
          window_expires_at: new Date(now.getTime() + 24 * 3600_000).toISOString(),
        };

    let existingContact: ContactRow | null = null;
    if (ev.from) {
      const { data } = await db
        .from("contacts")
        .select("*")
        .eq("wa_account_id", account.id)
        .eq("phone_number", ev.from)
        .maybeSingle<ContactRow>();
      existingContact = data;
    }
    if (!existingContact && ev.jid) {
      const { data } = await db
        .from("contacts")
        .select("*")
        .eq("wa_account_id", account.id)
        .eq("wa_jid", ev.jid)
        .maybeSingle<ContactRow>();
      existingContact = data;
    }

    const attribution = ev.fromMe
      ? null
      : detectWhatsAppLeadAttribution({ referral: ev.referral, text: ev.text });

    let contact: ContactRow;
    let isNewContact = false;
    if (existingContact) {
      const patch: Record<string, unknown> = { ...windowPatch };
      if (!ev.fromMe && ev.name && !existingContact.name) patch.name = ev.name;
      if (ev.jid && existingContact.wa_jid !== ev.jid) patch.wa_jid = ev.jid;
      const existingLeadSource = (existingContact as { lead_source?: string | null }).lead_source;
      if (
        attribution?.isAd &&
        (!existingLeadSource || existingLeadSource.toLowerCase() === "whatsapp")
      ) {
        patch.lead_source = attribution.leadSource;
        const curTags = Array.isArray(existingContact.tags) ? existingContact.tags : [];
        const mergedTags = Array.from(new Set([...curTags, ...attribution.tags]));
        if (mergedTags.length !== curTags.length) patch.tags = mergedTags;
        if (attribution.adReferral) {
          const curFields =
            existingContact.fields && typeof existingContact.fields === "object"
              ? (existingContact.fields as Record<string, unknown>)
              : {};
          patch.fields = { ...curFields, ad_referral: attribution.adReferral };
        }
      }
      if (Object.keys(patch).length) {
        const upRes = await db.from("contacts").update(patch).eq("id", existingContact.id);
        if (upRes.error && /lead_source/i.test(upRes.error.message ?? "")) {
          const fallbackPatch = { ...patch };
          delete fallbackPatch.lead_source;
          await db.from("contacts").update(fallbackPatch).eq("id", existingContact.id);
        }
      }
      contact = { ...existingContact, ...patch };
    } else {
      const insertPayload: Record<string, unknown> = {
        workspace_id: account.workspace_id,
        wa_account_id: account.id,
        channel: "whatsapp",
        origin: "whatsapp",
        lead_source: attribution?.leadSource ?? "WhatsApp",
        phone_number: ev.from,
        wa_jid: ev.jid ?? null,
        name: ev.name ?? null,
        tags: attribution?.tags ?? [],
        fields: attribution?.adReferral ? { ad_referral: attribution.adReferral } : {},
        ...windowPatch,
      };
      let { data, error } = await db
        .from("contacts")
        .insert(insertPayload)
        .select("*")
        .single<ContactRow>();
      if (error && /(origin|lead_source)/i.test(error.message ?? "") && /column|schema cache|does not exist/i.test(error.message ?? "")) {
        const legacyPayload: Record<string, unknown> = { ...insertPayload };
        if (/origin/i.test(error.message ?? "")) delete legacyPayload.origin;
        if (/lead_source/i.test(error.message ?? "")) delete legacyPayload.lead_source;
        ({ data, error } = await db
          .from("contacts")
          .insert(legacyPayload)
          .select("*")
          .single<ContactRow>());
      }
      if (error) throw error;
      contact = data!;
      isNewContact = true;
    }

    const wsSettings = await loadWorkspaceSettings(account.workspace_id);
    const waRouting = resolveChannelRouting(account as unknown as Record<string, unknown>, wsSettings, account.id);

    let { data: existingConv, error: exConvErr } = await db
      .from("conversations")
      .select("id, workspace_id, contact_id, status, empreendimento_id, bot_paused_until")
      .eq("contact_id", contact.id)
      .maybeSingle<ConversationRow>();
    if (exConvErr) {
      const legacy = await db
        .from("conversations")
        .select("id, workspace_id, contact_id, status")
        .eq("contact_id", contact.id)
        .maybeSingle<ConversationRow>();
      existingConv = legacy.data;
    }

    let conversation: ConversationRow;
    if (existingConv) {
      conversation = existingConv;
    } else {
      const baseWaConv = {
        workspace_id: account.workspace_id,
        wa_account_id: account.id,
        contact_id: contact.id,
        channel: "whatsapp",
        status: "bot",
        queue_id: waRouting.queue_id ?? null,
        conv_tags: applyAreaTag([], waRouting.area),
      };
      let res = await db
        .from("conversations")
        .insert({ ...baseWaConv, area: waRouting.area })
        .select("id, workspace_id, contact_id, status")
        .single<ConversationRow>();
      if (res.error) {
        res = await db
          .from("conversations")
          .insert(baseWaConv)
          .select("id, workspace_id, contact_id, status")
          .single<ConversationRow>();
      }
      if (res.error) throw res.error;
      conversation = res.data;
    }

    const ctx = contextFor(account, contact, conversation, "whatsapp");

    const outcome = await (async (): Promise<"done" | "ignored"> => {
    // Mensagem enviada pelo próprio aparelho / WhatsApp Web (eco do bot é ignorado pelo mid único)
    if (ev.fromMe) {
      return await handleOutgoingEcho(ctx, wsSettings, { mid: ev.mid, text: ev.text });
    }

    const isPostback = !!ev.isButtonReply;
    const isAudio = !isPostback && (ev.mediaType === "audio" || ev.text === "[áudio]");
    const isImage = !isPostback && ev.mediaType === "image";
    const isVideo = !isPostback && ev.mediaType === "video";
    const inboundKind = isPostback ? "postback" : isAudio ? "audio" : isImage ? "image" : isVideo ? "video" : "text";
    // Resposta da pesquisa de satisfação não reabre a conversa nem segue para o agente
    const waSurvey = !isPostback && !isAudio && ev.text ? await findPendingSurvey(conversation.id) : null;
    const waSurveyAnswer = waSurvey ? readSurveyAnswer(waSurvey, ev.text) !== null : false;
    const inserted = await insertInbound(ctx, {
      mid: ev.mid,
      text: ev.text,
      kind: inboundKind,
      payload: isPostback
        ? { payload: ev.buttonPayload, title: ev.buttonTitle }
        : isAudio
          ? { audioMimeType: ev.audioMimeType ?? null }
          : isImage || isVideo
            ? { mediaType: ev.mediaType }
            : null,
      direction: "in",
      source: "user",
      skipReopen: (isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(contact)) || waSurveyAnswer,
    });
    if (!inserted) return "ignored";

    if (isEvo) {
      const readJid = ev.remoteJid || ev.jid;
      if (readJid) {
        markEvolutionRead(
          account.instance_name || account.phone_number_id.replace(/^evo:/, ""),
          readJid,
          ev.mid,
          { baseUrl: account.api_url || undefined, apiKey: token },
        ).catch(() => {});
      }
    } else {
      markWaRead(token, account.phone_number_id, ev.mid).catch(() => {});
    }

    if (waSurvey && (await handleSurveyReply(ctx, waSurvey, ev.text))) return "done";

    let effectiveText = ev.text;
    const optedOutContact = isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(contact);

    if ((isImage || isVideo) && !optedOutContact && isEvo && ev.waMessageKey) {
      try {
        const instanceName = account.instance_name || account.phone_number_id.replace(/^evo:/, "");
        const media = await fetchEvolutionMediaBase64(instanceName, ev.waMessageKey, {
          baseUrl: account.api_url || undefined,
          apiKey: token,
        });
        if (media?.base64) {
          const mediaTypeKey = isImage ? "image" : "video";
          const [stored, urgencyEval] = await Promise.all([
            storeInboundMediaInStorage({
              workspaceId: account.workspace_id,
              mediaType: mediaTypeKey,
              base64: media.base64,
              mimeType: media.mimetype,
            }),
            evaluateMediaUrgency({
              workspaceId: account.workspace_id,
              mediaType: mediaTypeKey,
              mimeType: media.mimetype || (isImage ? "image/jpeg" : "video/mp4"),
              base64: media.base64,
              caption: effectiveText,
            }),
          ]);
          await db
            .from("messages")
            .update({
              payload: {
                mediaType: mediaTypeKey,
                mimeType: stored?.mimeType ?? media.mimetype ?? null,
                fileUrl: stored?.fileUrl ?? null,
                fileName: stored?.fileName ?? null,
                fileSize: stored?.fileSize ?? null,
                aiUrgency: urgencyEval?.urgency ?? null,
                aiUrgencyReason: urgencyEval?.reason ?? null,
              },
            })
            .eq("mid", ev.mid);
          if (urgencyEval) {
            const label = isImage ? "Foto" : "Vídeo";
            const prefix = `[${label} recebida${stored?.fileUrl ? ` (${stored.fileUrl})` : ""} · Urgência estimada pela IA: ${urgencyEval.urgency} — ${urgencyEval.reason}]`;
            effectiveText = effectiveText ? `${effectiveText}\n${prefix}` : prefix;
          } else if (stored?.fileUrl && !effectiveText) {
            effectiveText = `[${isImage ? "Foto" : "Vídeo"} recebida e salva como anexo (${stored.fileUrl})]`;
          }
        }
      } catch (err) {
        console.warn("[processWaEvent] falha isolada ao salvar mídia de imagem/vídeo:", err);
      }
    }

    if (isAudio && !optedOutContact && isFeatureEnabled(wsSettings, "audio_transcription")) {
      const cfg = getFeatureConfig(wsSettings);
      let transcriptText: string | null = null;
      try {
        const instanceName = account.instance_name || account.phone_number_id.replace(/^evo:/, "");
        const media =
          isEvo && ev.waMessageKey
            ? await fetchEvolutionMediaBase64(instanceName, ev.waMessageKey, {
                baseUrl: account.api_url || undefined,
                apiKey: token,
              })
            : null;
        if (media?.base64) {
          const [tr, storedAudio] = await Promise.all([
            transcribeAudio({
              base64: media.base64,
              mimeType: media.mimetype || ev.audioMimeType,
              preferredProvider: cfg.transcription_provider,
              workspaceId: account.workspace_id,
              channel: "whatsapp",
            }),
            storeInboundMediaInStorage({
              workspaceId: account.workspace_id,
              mediaType: "audio",
              base64: media.base64,
              mimeType: media.mimetype || ev.audioMimeType,
            }),
          ]);
          if (tr.ok && tr.text) {
            transcriptText = tr.text;
            await db
              .from("messages")
              .update({
                text: tr.text,
                payload: {
                  audioMimeType: media.mimetype || ev.audioMimeType || null,
                  fileUrl: storedAudio?.fileUrl ?? null,
                  fileName: storedAudio?.fileName ?? null,
                  fileSize: storedAudio?.fileSize ?? null,
                  transcript: tr.text,
                  transcription_provider: tr.provider,
                  transcription_model: tr.model,
                },
              })
              .eq("mid", ev.mid);
            await db
              .from("conversations")
              .update({ last_message_preview: tr.text.slice(0, 120) })
              .eq("id", conversation.id);
          }
        }
      } catch (err) {
        console.warn("[processWaEvent] falha isolada na transcrição de áudio:", err);
      }

      if (transcriptText) {
        effectiveText = transcriptText;
      } else {
        const botActive =
          conversation.status === "bot" &&
          !(isFeatureEnabled(wsSettings, "bot_control_v2") && isBotPaused(conversation));
        if (botActive) {
          const fallbackMsg =
            "Recebi seu áudio, mas não consegui transcrevê-lo agora. Pode me enviar por texto, por favor?";
          try {
            const mid = await waSendText(ctx, fallbackMsg);
            await recordOutbound(ctx, { mid, text: fallbackMsg, kind: "text", source: "bot" });
          } catch (sendErr) {
            console.warn("[processWaEvent] falha ao pedir texto após erro de áudio:", sendErr);
          }
        }
        return "done";
      }
    }

    if (await handleInboundBotControlAndOptOut(ctx, wsSettings, effectiveText)) return "done";

    if (isPostback && ev.buttonPayload) {
      const pb = decodePayload(ev.buttonPayload);
      if (pb) {
        const flow = await loadFlow(pb.flowId);
        if (flow && flow.workspace_id === account.workspace_id) {
          const session = await latestSessionForFlow(contact.id, flow.id);
          const event: EngineEvent = { type: "postback", nodeId: pb.nodeId, handleId: pb.handleId };
          if (await runSession(ctx, flow, event, { session })) return "done";
        }
      }
    }

    const waiting = await latestWaitingSession(contact.id);
    const triggers = await loadTriggers(account.workspace_id);

    const kw = effectiveText
      ? pickTrigger(triggers, "dm_keyword", effectiveText) ?? pickTrigger(triggers, "wa_keyword" as any, effectiveText)
      : null;
    const waitingNeedsText = waiting && ["waiting_input", "waiting_ai", "waiting_any"].includes(waiting.status);

    if (waiting && (waitingNeedsText || !kw)) {
      const flow = await loadFlow(waiting.flow_id);
      if (flow && (await runSession(ctx, flow, { type: "text", text: effectiveText }, { session: waiting }))) return "done";
    }

    if (kw && (await startFlow(ctx, kw, { type: "dm", text: effectiveText }))) return "done";

    // Prioriza o Agente de IA ativo configurado para o canal/área (evita que default_reply genérico reinicie a conversa)
    const agent = await findActiveAgentForChannel(account.workspace_id, "whatsapp", {
      preferredAgentId: waRouting.agent_id,
      area: waRouting.area,
      areas: waRouting.areas,
    });
    if (effectiveText) {
      // Ponte Site -> WhatsApp (P12): só age se houver código [REF:XXXXXX] válido, isolada em try/catch
      if (/\[REF:[A-Z0-9]{6,12}\]/i.test(effectiveText)) {
        try {
          const { tryConsumeSiteWhatsappBridge } = await import("./site-agent-reply");
          await tryConsumeSiteWhatsappBridge({
            workspaceId: account.workspace_id,
            waContactId: contact.id,
            waConversationId: conversation.id,
            inboundText: effectiveText,
          });
        } catch (bridgeErr) {
          console.warn("[processWaEvent] erro isolado na ponte site->whatsapp:", bridgeErr);
        }
      }

      // Interceptor comercial determinístico #LD-XXXX: vincula empreendimento e injeta contexto do lead antes da IA
      let commercialLead: CommercialLeadContext | null = null;
      const detectedLeadCode = extractLeadCodeFromText(effectiveText);
      if (detectedLeadCode) {
        try {
          commercialLead = await lookupLeadByCode(detectedLeadCode, {
            workspaceId: account.workspace_id,
            contactId: contact.id,
            conversationId: conversation.id,
            markWhatsappStarted: true,
          });
          if (commercialLead) {
            if (
              commercialLead.empreendimentoId &&
              conversation.empreendimento_id !== commercialLead.empreendimentoId
            ) {
              conversation.empreendimento_id = commercialLead.empreendimentoId;
              const { error: convEmpErr } = await db
                .from("conversations")
                .update({ empreendimento_id: commercialLead.empreendimentoId, area: "commercial" })
                .eq("id", conversation.id);
              if (convEmpErr) {
                await db
                  .from("conversations")
                  .update({ empreendimento_id: commercialLead.empreendimentoId })
                  .eq("id", conversation.id);
              }
            }
            const contactExt = contact as ContactRow & { email?: string | null; company?: string | null };
            const contactPatch: Record<string, unknown> = {};
            if (commercialLead.nome && !contact.name) {
              contactPatch.name = commercialLead.nome;
              contact.name = commercialLead.nome;
            }
            if (commercialLead.email && !contactExt.email) {
              contactPatch.email = commercialLead.email;
              contactExt.email = commercialLead.email;
            }
            if (commercialLead.empresa && !contactExt.company) {
              contactPatch.company = commercialLead.empresa;
              contactExt.company = commercialLead.empresa;
            }
            if (Object.keys(contactPatch).length > 0) {
              await db.from("contacts").update(contactPatch).eq("id", contact.id);
            }
            await db.from("messages").insert({
              workspace_id: account.workspace_id,
              conversation_id: conversation.id,
              direction: "in",
              source: "system",
              kind: "system",
              text: buildCommercialLeadPromptContext(commercialLead),
            });
          }
        } catch (leadErr) {
          console.warn("[processWaEvent] erro isolado no interceptor #LD-XXXX:", leadErr);
        }
      }

      if (agent && matchesHandoffKeyword(agent, effectiveText)) {
        const handoffMsg =
          "Certo! Estou transferindo seu atendimento para um especialista humano. Em instantes alguém da equipe continua por aqui.";
        const handoffStartedAt = Date.now();
        const mid = await waSendText(ctx, handoffMsg);
        await recordOutbound(ctx, { mid, text: handoffMsg, kind: "text", source: "bot" });
        await recordAgentInteraction({
          workspaceId: account.workspace_id,
          agentId: agent.id,
          conversationId: conversation.id,
          contactId: contact.id,
          channel: "whatsapp",
          question: effectiveText,
          answer: handoffMsg,
          handoff: true,
          startedAt: handoffStartedAt,
        });
        const { error: hErr } = await db
          .from("conversations")
          .update({ status: "human", unread_count: 1, human_handoff: true })
          .eq("id", conversation.id);
        if (hErr) {
          await db.from("conversations").update({ status: "human", unread_count: 1 }).eq("id", conversation.id);
        }
        await recordOutbound(ctx, { kind: "system", text: "Conversa transferida para atendimento humano", source: "system" });
        try {
          await runAutomations(account.workspace_id, "conversation_handoff", {
            entityType: "conversation",
            entityId: conversation.id,
            data: {
              channel: "whatsapp",
              contact_id: contact.id,
              contact_name: contact.name,
              contact_phone: contact.phone_number,
              message_text: effectiveText,
            },
          });
        } catch (err) {
          console.error("[processWaEvent] Erro em automação pós-handoff:", err);
        }
        if (isFeatureEnabled(wsSettings, "qualification_v2") || isFeatureEnabled(wsSettings, "round_robin")) {
          try {
            const { processQualificationTurn } = await import("../crm/qualification-server");
            const history = await loadHistory(conversation.id);
            await processQualificationTurn({
              workspaceId: account.workspace_id,
              channel: "whatsapp",
              area: waRouting.area,
              contactId: contact.id,
              contactLabel: contact.name || contact.phone_number || "Lead",
              conversationId: conversation.id,
              userMessage: effectiveText,
              history,
              extractedAnswers: {},
              forceHandoff: true,
              handoffReason: "Palavra-chave de transferência para humano",
            });
          } catch (err) {
            console.warn("[processWaEvent] erro isolado em handoff P7:", err);
          }
        }
        return "done";
      }

      if (isFeatureEnabled(wsSettings, "message_batching")) {
        const cfg = getFeatureConfig(wsSettings);
        const batch = await scheduleAiReplyBatch({
          workspaceId: account.workspace_id,
          conversationId: conversation.id,
          contactId: contact.id,
          channel: "whatsapp",
          delaySec: cfg.message_batching_delay_sec,
        });
        if (!batch.fallbackImmediate) {
          return "done";
        }
      }

      const history = await loadHistory(conversation.id);
      if (history.at(-1)?.content !== effectiveText) history.push({ role: "user", content: effectiveText });
      const aiOutcome = await runWaAiAttendanceReply({
        account,
        contact,
        conversation,
        ctx,
        waRouting,
        agent,
        userMessage: effectiveText,
        history,
        commercialLead,
      });
      if (aiOutcome === "handled") return "done";
    }

    const def = pickTrigger(triggers, "default_reply", "") ?? pickTrigger(triggers, "wa_default" as any, "");
    if (def && (await cooldownOk(contact.id, def)) && (await startFlow(ctx, def, { type: "dm", text: effectiveText }))) {
      return "done";
    }

    return "done";
    })();

    if (outcome === "done" && !ev.fromMe) {
      if (isFeatureEnabled(wsSettings, "auto_deal_from_conversation")) {
        try {
          if (isNewContact) {
            await runAutomations(
              account.workspace_id,
              "contact_created",
              contact as unknown as Record<string, unknown>,
              { entityType: "contact", entityId: contact.id },
            );
          }
          await ensureAutoDealForContact({
            workspaceId: account.workspace_id,
            contactId: contact.id,
            conversationId: conversation.id,
            channel: "whatsapp",
            area: (conversation as { area?: string | null }).area ?? waRouting.area,
            contactName: contact.name || contact.phone_number,
            settings: wsSettings,
          });
        } catch (err) {
          console.error("[processWaEvent] Falha isolada em auto-deal/contact_created:", err);
        }
      }
      try {
        await refreshContactLeadScore(account.workspace_id, contact.id);
      } catch (err) {
        console.warn("[processWaEvent] Falha isolada em refreshContactLeadScore:", err);
      }
    }

    return outcome;
  } finally {
    await db.rpc("release_lock", { lock_key: lockKey });
  }
}

// ---------------------------------------------------------------------
// Execução a partir da tabela webhook_events
// ---------------------------------------------------------------------
export async function processStoredEvent(eventId: string) {
  const db = admin();
  const { data: row } = await db
    .from("webhook_events")
    .update({ status: "processing" })
    .eq("id", eventId)
    .in("status", ["pending", "failed"])
    .select("id, payload, attempts")
    .maybeSingle();
  if (!row) return; // outro worker já pegou

  try {
    const p = row.payload as { kind?: string };
    const status =
      p?.kind === "wa_message"
        ? await processWaEvent(row.payload as NormalizedWaEvent)
        : await processEvent(row.payload as NormalizedEvent);

    await db
      .from("webhook_events")
      .update({ status, processed_at: new Date().toISOString(), attempts: row.attempts + 1 })
      .eq("id", eventId);
  } catch (err) {
    const busy = err instanceof LockBusy;
    await db
      .from("webhook_events")
      .update({
        status: busy ? "pending" : "failed",
        attempts: row.attempts + (busy ? 0 : 1),
        last_error: err instanceof Error ? err.message.slice(0, 1000) : String(err),
      })
      .eq("id", eventId);
    if (busy) {
      await enqueue("process_event", { eventId }, new Date(Date.now() + 3000));
    } else {
      console.error("[processStoredEvent]", eventId, err);
    }
  }
}

