import "server-only";
import { admin } from "../supabase/admin";
import { decrypt } from "../crypto";
import { decodePayload } from "../engine/core";
import { pickTrigger, type TriggerRow } from "../engine/matching";
import type { EngineEvent, EntryContext } from "../engine/types";
import { getUserProfile, sendMessage } from "../instagram/api";
import type { NormalizedEvent } from "../instagram/webhook";
import { markWaRead } from "../whatsapp/api";
import { markEvolutionRead } from "../whatsapp/evolution";
import type { NormalizedWaEvent } from "../whatsapp/webhook";
import { buildAgentPrompt, findActiveAgentForChannel, matchesHandoffKeyword } from "../ai/agent-service";
import { createAppointment } from "../calendar/service";
import { generateReply } from "./ai";
import { loadHistory, publicReply, recordOutbound } from "./effects";
import { contextFor, latestSessionForFlow, latestWaitingSession, loadFlow, runSession } from "./sessions";
import type { ContactRow, ConversationRow, FlowRow, IgAccountRow, RunContext, WaAccountRow } from "./types";
import { enqueue } from "./jobs";
import { isEvolutionAccount, waSendImage, waSendText } from "./wa-send";
import { runAutomations } from "../crm/automation-runner";
import { ensureAutoDealForContact } from "../crm/auto-deal";
import { getFeatureConfig, isFeatureEnabled } from "../workspace/feature-keys";
import {
  classifyOutgoingEcho,
  computePauseUntilIso,
  isBotPaused,
  isContactOptedOut,
  isMissingP3ColumnError,
  matchesOptOutPhrase,
} from "./bot-control";
import { applyAreaTag, resolveChannelRouting } from "../crm/areas";
import { loadCustomerIdentityContext } from "../crm/customer-identity";
import { classifyTicketQueue, parseOpenTicketTag } from "../crm/ticket-routing";
import { createTicketRecord } from "../crm/tickets-server";
import { notify } from "../crm/audit";
import { classifyConversationTopic } from "../crm/agent-analytics";
import { runCmsUnifiedAttendance } from "../cms/orchestrator";
import { env } from "../env";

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
      const inserted = await insertInbound(ctx, {
        mid: ev.mid,
        text: isPostback ? ev.title : ev.text || attachmentLabel(ev),
        kind: isPostback ? "postback" : ev.storyReply ? "story_reply" : isStoryMention(ev) ? "story_mention" : "text",
        payload: isPostback ? { payload: ev.payload } : { attachments: ev.attachments, quick_reply: ev.quickReplyPayload, story: ev.storyReply },
        direction: "in",
        source: "user",
        skipReopen: isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(contact),
      });
      if (!inserted) return "ignored"; // duplicado

      const inboundText = isPostback ? ev.title : ev.text;
      if (await handleInboundBotControlAndOptOut(ctx, wsSettings, inboundText)) return "done";

      // ---- clique em botão / quick reply --------------------------------
      const rawPayload = isPostback ? ev.payload : ev.quickReplyPayload;
      console.log("[processEvent] Inbound text/payload:", { isPostback, rawPayload, text: ev.kind === "message" ? ev.text : undefined });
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

      const text = isPostback ? ev.title : ev.text;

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
      if (def && (await cooldownOk(contact.id, def))) {
        await startFlow(ctx, def, { type: "dm", text });
      }
      return "done";
    })();

    if (
      outcome === "done" &&
      isNewContact &&
      ev.kind !== "comment" &&
      !(ev.kind === "message" && ev.isEcho) &&
      isFeatureEnabled(wsSettings, "auto_deal_from_conversation")
    ) {
      try {
        await runAutomations(
          account.workspace_id,
          "contact_created",
          contact as unknown as Record<string, unknown>,
          { entityType: "contact", entityId: contact.id },
        );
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

    let contact: ContactRow;
    let isNewContact = false;
    if (existingContact) {
      const patch: Record<string, unknown> = { ...windowPatch };
      if (!ev.fromMe && ev.name && !existingContact.name) patch.name = ev.name;
      if (ev.jid && existingContact.wa_jid !== ev.jid) patch.wa_jid = ev.jid;
      if (Object.keys(patch).length) {
        await db.from("contacts").update(patch).eq("id", existingContact.id);
      }
      contact = { ...existingContact, ...patch };
    } else {
      const insertPayload: Record<string, unknown> = {
        workspace_id: account.workspace_id,
        wa_account_id: account.id,
        channel: "whatsapp",
        origin: "whatsapp",
        phone_number: ev.from,
        wa_jid: ev.jid ?? null,
        name: ev.name ?? null,
        tags: [],
        fields: {},
        ...windowPatch,
      };
      let { data, error } = await db
        .from("contacts")
        .insert(insertPayload)
        .select("*")
        .single<ContactRow>();
      if (error && /origin/i.test(error.message ?? "") && /column|schema cache|does not exist/i.test(error.message ?? "")) {
        const legacyPayload: Record<string, unknown> = { ...insertPayload };
        delete legacyPayload.origin;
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
    const inserted = await insertInbound(ctx, {
      mid: ev.mid,
      text: ev.text,
      kind: isPostback ? "postback" : "text",
      payload: isPostback ? { payload: ev.buttonPayload, title: ev.buttonTitle } : null,
      direction: "in",
      source: "user",
      skipReopen: isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(contact),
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

    if (await handleInboundBotControlAndOptOut(ctx, wsSettings, ev.text)) return "done";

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

    const kw = ev.text ? pickTrigger(triggers, "dm_keyword", ev.text) ?? pickTrigger(triggers, "wa_keyword" as any, ev.text) : null;
    const waitingNeedsText = waiting && ["waiting_input", "waiting_ai", "waiting_any"].includes(waiting.status);

    if (waiting && (waitingNeedsText || !kw)) {
      const flow = await loadFlow(waiting.flow_id);
      if (flow && (await runSession(ctx, flow, { type: "text", text: ev.text }, { session: waiting }))) return "done";
    }

    if (kw && (await startFlow(ctx, kw, { type: "dm", text: ev.text }))) return "done";

    // Prioriza o Agente de IA ativo configurado para o canal/área (evita que default_reply genérico reinicie a conversa)
    const agent = await findActiveAgentForChannel(account.workspace_id, "whatsapp", {
      preferredAgentId: waRouting.agent_id,
      area: waRouting.area,
    });
    if (ev.text) {
      if (agent && matchesHandoffKeyword(agent, ev.text)) {
        const handoffMsg =
          "Certo! Estou transferindo seu atendimento para um especialista humano. Em instantes alguém da equipe continua por aqui.";
        const mid = await waSendText(ctx, handoffMsg);
        await recordOutbound(ctx, { mid, text: handoffMsg, kind: "text", source: "bot" });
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
              message_text: ev.text,
            },
          });
        } catch (err) {
          console.error("[processWaEvent] Erro em automação pós-handoff:", err);
        }
        return "done";
      }

      const history = await loadHistory(conversation.id);
      const hasHistory = history.length > 1;
      if (history.at(-1)?.content !== ev.text) history.push({ role: "user", content: ev.text });
      const customerIdentity = await loadCustomerIdentityContext(account.workspace_id, contact);

      // Tenta primeiro o Orquestrador Unificado (multi-unidade + CMS + links rastreáveis + cache)
      const cmsResult = await runCmsUnifiedAttendance({
        workspaceId: account.workspace_id,
        channel: "whatsapp",
        userMessage: ev.text,
        history,
        conversationId: conversation.id,
        sessionEmpreendimentoId: conversation.empreendimento_id ?? null,
        baseAgent: agent,
        contactContext: {
          contactName: customerIdentity.contactName || contact.name,
          contactPhone: customerIdentity.phoneNumber || contact.phone_number,
          isKnownCustomer: customerIdentity.isKnownCustomer,
          companyName: customerIdentity.companyName,
          email: customerIdentity.email,
          document: customerIdentity.document,
          openTicketsCount: customerIdentity.openTicketsCount,
          portalUrl: `${env.appUrl}/portal/${account.workspace_id}`,
          queueNames: customerIdentity.queues.map((q) => q.name),
        },
      });

      if (!cmsResult.handled && !agent) {
        // Sem empreendimentos CMS e sem agente ativo: cai para default_reply abaixo
      } else {
        let reply = "";
        if (cmsResult.handled) {
          reply = cmsResult.reply;
        } else if (agent) {
          let prompt = await buildAgentPrompt(agent, ev.text, {
            contactName: customerIdentity.contactName || contact.name,
            contactPhone: customerIdentity.phoneNumber || contact.phone_number,
            hasHistory,
            isKnownCustomer: customerIdentity.isKnownCustomer,
            companyName: customerIdentity.companyName,
            email: customerIdentity.email,
            document: customerIdentity.document,
            openTicketsCount: customerIdentity.openTicketsCount,
            portalUrl: `${env.appUrl}/portal/${account.workspace_id}`,
            queueNames: customerIdentity.queues.map((q) => q.name),
          });
          if (waRouting.areas.length > 1) {
            prompt += `\n\n[MODO ORQUESTRADOR MULTI-ÁREA]\nEste canal atende múltiplas áreas: ${waRouting.areas.join(", ")}.\nIdentifique o interesse do usuário (comercial = compra/locação/lead; relationship = cliente B2B/lojista/suporte/manutenção; public = visitante/dúvida geral/horários/eventos). Quando identificar claramente a área, inclua ao final da resposta exatamente a tag oculta [[ROUTE:commercial]], [[ROUTE:relationship]] ou [[ROUTE:public]].`;
          }
          reply = await generateReply({
            systemPrompt: prompt,
            history,
            channel: "whatsapp",
            workspaceId: account.workspace_id,
            source: "whatsapp_agent",
          });
        }

      // 0. Roteamento automático do Agente Orquestrador [[ROUTE:area]]
      const routeMatch = reply.match(/\[\[ROUTE:(commercial|relationship|public)\]\]/i);
      if (routeMatch) {
        const targetArea = routeMatch[1].toLowerCase() as "commercial" | "relationship" | "public";
        reply = reply.replace(/\[\[ROUTE:(?:commercial|relationship|public)\]\]/gi, "");
        await db
          .from("conversations")
          .update({ area: targetArea, conv_tags: applyAreaTag([], targetArea) })
          .eq("id", conversation.id);
      }

      // 0.5. Abertura automática de chamado via IA [[OPEN_TICKET:...]]
      const openTicketCmd = parseOpenTicketTag(reply);
      if (openTicketCmd) {
        const ticketRoute = classifyTicketQueue(
          openTicketCmd.subject,
          openTicketCmd.description,
          customerIdentity.queues,
        );
        try {
          const createdTicket = await createTicketRecord(
            account.workspace_id,
            {
              subject: openTicketCmd.subject,
              description: openTicketCmd.description || null,
              category: ticketRoute.category,
              impact: openTicketCmd.impact,
              urgency: openTicketCmd.urgency,
              channel: "whatsapp",
              contactId: contact.id,
              companyId: customerIdentity.companyId,
              queueId: ticketRoute.queue?.id ?? null,
              assigneeUserId: ticketRoute.queue?.responsible_user_id ?? null,
              conversationId: conversation.id,
              requesterName: customerIdentity.contactName || contact.name || contact.phone_number,
              requesterEmail: customerIdentity.email,
              type: "incident",
            },
            { source: "ai" },
          );

          const convPatch = {
            queue_id: ticketRoute.queue?.id ?? null,
            ticket_id: createdTicket.id,
            conv_tags: applyAreaTag([], ticketRoute.area),
          };
          const { error: convAreaErr } = await db
            .from("conversations")
            .update({ ...convPatch, area: ticketRoute.area })
            .eq("id", conversation.id);
          if (convAreaErr) {
            await db.from("conversations").update(convPatch).eq("id", conversation.id);
          }

          const queueLabel = ticketRoute.queue?.name || ticketRoute.category;
          await notify(account.workspace_id, {
            type: "new_ticket_ai",
            title: `Novo chamado #${createdTicket.number} — ${queueLabel}`,
            body: `${customerIdentity.companyName || customerIdentity.contactName || contact.phone_number}: ${openTicketCmd.subject}`,
            link: `/app/tickets/${createdTicket.id}`,
            severity: openTicketCmd.urgency === "critical" || openTicketCmd.urgency === "high" ? "critical" : "warning",
            userId: ticketRoute.queue?.responsible_user_id ?? null,
          });

          const ticketNotice = `\n\n✅ *Chamado #${createdTicket.number} aberto com sucesso!*\n📌 Equipe direcionada: *${queueLabel}*`;
          reply = `${openTicketCmd.cleanReply}${ticketNotice}`;
        } catch (err) {
          console.error("[processWaEvent] Falha ao abrir chamado pela IA:", err);
          reply = openTicketCmd.cleanReply;
        }
      }

      // 1. Processa agendamentos [[SCHEDULE:ISO|Título]] gerando link real de convite
      const scheduleMatches = [...reply.matchAll(/\[\[SCHEDULE:([^|\]]+)(?:\|([^\]]*))?\]\]/g)];
      for (const m of scheduleMatches) {
        const isoStart = m[1].trim();
        const title = (m[2] || `Reunião com ${contact.name || "Cliente"}`).trim();
        try {
          const appt = await createAppointment({
            workspaceId: account.workspace_id,
            contactId: contact.id,
            title,
            startTime: isoStart,
          });
          reply = reply.replace(m[0], appt.meeting_url || "");
        } catch (err) {
          console.error("[processWaEvent] Falha ao criar agendamento:", err);
          reply = reply.replace(m[0], "");
        }
      }

      // 2. Extrai fotos solicitadas [[SEND_IMAGE:URL|Legenda]]
      const imageMatches = [...reply.matchAll(/\[\[SEND_IMAGE:(https?:\/\/[^|\]]+)(?:\|([^\]]*))?\]\]/g)];
      for (const m of imageMatches) {
        reply = reply.replace(m[0], "");
      }
      const cleanReply = reply.replace(/\n{3,}/g, "\n\n").trim();

      if (cleanReply) {
        const mid = await waSendText(ctx, cleanReply);
        await recordOutbound(ctx, { mid, text: cleanReply, kind: "text", source: "bot" });
      }

      for (const m of imageMatches) {
        const imageUrl = m[1].trim();
        const caption = m[2]?.trim() || undefined;
        try {
          const imgMid = await waSendImage(ctx, imageUrl, caption);
          await recordOutbound(ctx, {
            mid: imgMid,
            text: caption || "[foto]",
            kind: "image",
            payload: { imageUrl },
            source: "bot",
          });
        } catch (err) {
          console.error("[processWaEvent] Falha ao enviar imagem da base:", imageUrl, err);
        }
      }
      return "done";
      }
    }

    const def = pickTrigger(triggers, "default_reply", "") ?? pickTrigger(triggers, "wa_default" as any, "");
    if (def && (await cooldownOk(contact.id, def)) && (await startFlow(ctx, def, { type: "dm", text: ev.text }))) {
      return "done";
    }

    return "done";
    })();

    if (
      outcome === "done" &&
      isNewContact &&
      !ev.fromMe &&
      isFeatureEnabled(wsSettings, "auto_deal_from_conversation")
    ) {
      try {
        await runAutomations(
          account.workspace_id,
          "contact_created",
          contact as unknown as Record<string, unknown>,
          { entityType: "contact", entityId: contact.id },
        );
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

