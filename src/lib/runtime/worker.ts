import "server-only";
import os from "node:os";
import { admin } from "../supabase/admin";
import { knowledgeArchiveCutoff } from "../knowledge/limits";
import { encrypt, decrypt } from "../crypto";
import { refreshToken } from "../instagram/api";
import { claimJobs, completeJob, enqueueDeduped, failJob, type JobRow } from "./jobs";
import { processStoredEvent } from "./process-event";
import { contextFor, loadFlow, runSession } from "./sessions";
import { executeEffects, loadHistory } from "./effects";
import type { Effect } from "../engine/types";
import type { ContactRow, ConversationRow, IgAccountRow, SessionRow, WaAccountRow } from "./types";
import { isBotPaused, isContactOptedOut, isMissingP3ColumnError } from "./bot-control";
import { getFeatureConfig, isFeatureEnabled } from "../workspace/feature-keys";
import { isWorkspaceFeatureEnabled, loadWorkspaceSettingsCached } from "../workspace/features";
import { findActiveAgentForChannel } from "../ai/agent-service";
import { resolveChannelRouting } from "../crm/areas";
import {
  collapsePendingUserTurns,
  computeBatchReschedule,
  mergePendingUserMessages,
  type AiReplyJobPayload,
  type BatchMessageRow,
} from "./message-batching";
import { runWaAiAttendanceReply } from "./wa-ai-reply";
import { handleInstagramAiReply } from "./ig-agent-reply";
import { maybeSendAgentSurvey } from "./agent-metrics";

async function loadCtxByContact(contactId: string) {
  const db = admin();
  const { data: contact } = await db.from("contacts").select("*").eq("id", contactId).single<ContactRow>();
  if (!contact) return null;

  let { data: conversation, error: convErr } = await db
    .from("conversations")
    .select("id, workspace_id, contact_id, status, empreendimento_id, bot_paused_until")
    .eq("contact_id", contact.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<ConversationRow>();
  if (convErr) {
    const legacy = await db
      .from("conversations")
      .select("id, workspace_id, contact_id, status")
      .eq("contact_id", contact.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<ConversationRow>();
    conversation = legacy.data;
  }
  if (!conversation) return null;

  if (contact.channel === "whatsapp" && contact.wa_account_id) {
    const { data: waAccount } = await db
      .from("whatsapp_accounts")
      .select("id, workspace_id, phone_number_id, waba_id, display_phone_number, name, access_token_enc, status, provider, instance_name, api_url")
      .eq("id", contact.wa_account_id)
      .eq("status", "active")
      .maybeSingle<WaAccountRow>();
    if (!waAccount) return null;
    return contextFor(waAccount, contact, conversation, "whatsapp");
  }

  const { data: account } = await db
    .from("ig_accounts")
    .select("id, workspace_id, ig_user_id, username, access_token_enc, token_expires_at, status")
    .eq("id", contact.ig_account_id)
    .eq("status", "active")
    .maybeSingle<IgAccountRow>();
  if (!account) return null;
  return contextFor(account, contact, conversation, "instagram");
}

export async function runJob(job: JobRow) {
  const db = admin();
  switch (job.type) {
    case "process_event":
      await processStoredEvent(String(job.payload.eventId));
      return;

    case "resume_session": {
      const { data: session } = await db
        .from("flow_sessions")
        .select("*")
        .eq("id", String(job.payload.sessionId))
        .maybeSingle<SessionRow>();
      if (!session || session.status !== "scheduled") return;
      const ctx = await loadCtxByContact(session.contact_id);
      const flow = await loadFlow(session.flow_id);
      if (!ctx || !flow) return;
      try {
        const wsSettings = await loadWorkspaceSettingsCached(ctx.account.workspace_id);
        if (isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(ctx.contact)) return;
        if (isFeatureEnabled(wsSettings, "bot_control_v2")) {
          if (isBotPaused(ctx.conversation)) return;
        } else if (ctx.conversation.status !== "bot") {
          return;
        }
      } catch {
        if (ctx.conversation.status !== "bot") return;
      }
      if (ctx.conversation.status !== "bot") return;
      await runSession(ctx, flow, { type: "resume" }, { session });
      return;
    }

    case "send_effects": {
      const ctx = await loadCtxByContact(String(job.payload.contactId));
      if (!ctx) return;
      try {
        const wsSettings = await loadWorkspaceSettingsCached(ctx.account.workspace_id);
        if (isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(ctx.contact)) return;
        if (isFeatureEnabled(wsSettings, "bot_control_v2") && isBotPaused(ctx.conversation)) return;
      } catch {
        // segue execução padrão se leitura de settings falhar
      }
      await executeEffects(ctx, job.payload.effects as Effect[], {
        flowId: String(job.payload.flowId),
        sessionId: job.payload.sessionId ? String(job.payload.sessionId) : undefined,
      });
      return;
    }

    case "refresh_tokens":
      await refreshExpiringTokens();
      return;

    case "ai_reply": {
      await handleAiReplyJob(job.payload as unknown as AiReplyJobPayload);
      return;
    }

    case "agent_survey": {
      const ctx = await loadCtxByContact(String(job.payload.contactId));
      if (!ctx || ctx.conversation.id !== job.payload.conversationId) return;
      await maybeSendAgentSurvey(ctx, job.payload.trigger === "closed" ? "closed" : "idle");
      return;
    }
  }
}

async function handleAiReplyJob(payload: AiReplyJobPayload) {
  const db = admin();
  const initialCtx = await loadCtxByContact(String(payload.contactId));
  if (!initialCtx) return;

  const lockKey =
    initialCtx.channel === "whatsapp"
      ? `contact:wa:${initialCtx.account.id}:${initialCtx.contact.phone_number || initialCtx.contact.wa_jid}`
      : `contact:${initialCtx.account.id}:${initialCtx.contact.igsid}`;
  const { data: locked } = await db.rpc("acquire_lock", { lock_key: lockKey, ttl_seconds: 60 });
  if (!locked) {
    // Reagenda brevemente se o contato ainda estiver sendo processado em paralelo
    await enqueueDeduped(
      "ai_reply",
      payload as unknown as Record<string, unknown>,
      new Date(Date.now() + 3_000),
      `ai_reply:${payload.conversationId}`,
    );
    return;
  }

  try {
    const ctx = await loadCtxByContact(String(payload.contactId));
    if (!ctx) return;

    let wsSettings: Record<string, unknown> = {};
    try {
      wsSettings = await loadWorkspaceSettingsCached(ctx.account.workspace_id);
    } catch {
      wsSettings = {};
    }

    if (isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(ctx.contact)) return;
    if (isFeatureEnabled(wsSettings, "bot_control_v2")) {
      if (isBotPaused(ctx.conversation)) return;
    } else if (ctx.conversation.status !== "bot") {
      return;
    }
    if (ctx.conversation.status !== "bot") return;

    const cfg = getFeatureConfig(wsSettings);
    const { data: recentMsgs } = await db
      .from("messages")
      .select("direction, source, text, created_at")
      .eq("conversation_id", ctx.conversation.id)
      .order("created_at", { ascending: false })
      .limit(30);

    const pending = mergePendingUserMessages((recentMsgs ?? []) as BatchMessageRow[]);
    if (!pending.mergedText) return;

    const lastMs = pending.lastUserMessageAt ? Date.parse(pending.lastUserMessageAt) : null;
    const resched = computeBatchReschedule({
      firstQueuedAt: Number(payload.firstQueuedAt) || Date.now(),
      lastUserMessageAt: lastMs !== null && !Number.isNaN(lastMs) ? lastMs : null,
      scheduledFor: Number(payload.scheduledFor) || 0,
      delaySec: cfg.message_batching_delay_sec,
      maxSec: cfg.message_batching_max_sec,
    });

    if (resched.reschedule && resched.nextRunAt) {
      await enqueueDeduped(
        "ai_reply",
        {
          ...payload,
          scheduledFor: Date.now(),
        },
        resched.nextRunAt,
        `ai_reply:${ctx.conversation.id}`,
      );
      return;
    }

    if (ctx.channel === "whatsapp") {
      const waAccount = ctx.account as WaAccountRow;
      const waRouting = resolveChannelRouting(
        waAccount as unknown as Record<string, unknown>,
        wsSettings,
        waAccount.id,
      );
      const agent = await findActiveAgentForChannel(waAccount.workspace_id, "whatsapp", {
        preferredAgentId: waRouting.agent_id,
        area: waRouting.area,
        areas: waRouting.areas,
      });
      const history = collapsePendingUserTurns(await loadHistory(ctx.conversation.id), pending.mergedText);
      const AI_REPLY_TIMEOUT_MS = 25_000;
      await Promise.race([
        runWaAiAttendanceReply({
          account: waAccount,
          contact: ctx.contact,
          conversation: ctx.conversation,
          ctx,
          waRouting,
          agent,
          userMessage: pending.mergedText,
          history,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("ai_reply timeout (25s)")), AI_REPLY_TIMEOUT_MS),
        ),
      ]);
    } else if (ctx.channel === "instagram" && isFeatureEnabled(wsSettings, "instagram_ai_agent")) {
      const igAccount = ctx.account as IgAccountRow;
      const igRouting = resolveChannelRouting(
        igAccount as unknown as Record<string, unknown>,
        wsSettings,
        igAccount.id,
      );
      const history = collapsePendingUserTurns(await loadHistory(ctx.conversation.id), pending.mergedText);
      const AI_REPLY_TIMEOUT_MS = 25_000;
      await Promise.race([
        handleInstagramAiReply({
          account: igAccount,
          contact: ctx.contact,
          conversation: ctx.conversation,
          ctx,
          token: ctx.token,
          wsSettings,
          igRouting,
          userMessage: pending.mergedText,
          historyOverride: history,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("ai_reply timeout (25s)")), AI_REPLY_TIMEOUT_MS),
        ),
      ]);
    }
  } finally {
    await db.rpc("release_lock", { lock_key: lockKey });
  }
}

/** Tokens longos duram 60 dias; renovamos quando faltam < 10 dias. */
export async function refreshExpiringTokens() {
  const db = admin();
  const { data } = await db
    .from("ig_accounts")
    .select("id, access_token_enc, token_expires_at, updated_at")
    .eq("status", "active")
    .lt("token_expires_at", new Date(Date.now() + 10 * 86400_000).toISOString())
    .lt("updated_at", new Date(Date.now() - 86400_000).toISOString())
    .limit(50);
  for (const acc of data ?? []) {
    try {
      const r = await refreshToken(decrypt(acc.access_token_enc));
      await db
        .from("ig_accounts")
        .update({
          access_token_enc: encrypt(r.access_token),
          token_expires_at: new Date(Date.now() + r.expires_in * 1000).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", acc.id);
    } catch (err) {
      console.error("[refresh token]", acc.id, err);
      await db.from("ig_accounts").update({ status: "token_expired", updated_at: new Date().toISOString() }).eq("id", acc.id);
    }
  }
}

let lastKnowledgePurgeAt = 0;

/** Cadência diferenciada por tarefa de manutenção (evita martelar o Postgres a cada 3s). */
const TASK_INTERVALS_MS = {
  stuckWebhooks: 60_000,         // 1 min (era a cada 3s → -95%)
  refreshTokens: 6 * 3_600_000,  // 6h (tokens duram 60 dias; era a cada 3s → -99.98%)
  slaMonitor: 60_000,            // 1 min
  resumeBotPauses: 60_000,       // 1 min
  noReplyRadar: 5 * 60_000,      // 5 min
  appointmentReminders: 5 * 60_000, // 5 min
  proactiveAgents: 5 * 60_000,   // 5 min
  metaAdsSync: 15 * 60_000,      // 15 min
  rateBucketCleanup: 3_600_000,  // 1h
  retryErrorEmails: 5 * 60_000,  // 5 min (outbox de alertas de erro ao suporte)
  heartbeat: 30_000,             // 30s (stale threshold = 120s)
} as const;

const lastTaskRunAt = new Map<string, number>();

function shouldRunPeriodic(key: string, intervalMs: number, now: number): boolean {
  const prev = lastTaskRunAt.get(key) ?? 0;
  if (now - prev < intervalMs) return false;
  lastTaskRunAt.set(key, now);
  return true;
}

/** Limpa janelas expiradas de rate_buckets / public_rate_buckets / locks (1x por hora). */
async function cleanupExpiredRateBuckets() {
  const db = admin();
  const cutoffIso = new Date(Date.now() - 24 * 3_600_000).toISOString();
  const nowIso = new Date().toISOString();
  await Promise.allSettled([
    db.from("rate_buckets").delete().lt("bucket", cutoffIso),
    db.from("public_rate_buckets").delete().lt("bucket", cutoffIso),
    db.from("locks").delete().lt("locked_until", nowIso),
  ]);
}

/** Exclui em definitivo as bases arquivadas há mais de 30 dias (no máximo uma vez por hora). */
async function purgeArchivedKnowledgeBases() {
  if (Date.now() - lastKnowledgePurgeAt < 3_600_000) return;
  lastKnowledgePurgeAt = Date.now();
  const db = admin();
  const { data, error } = await db
    .from("knowledge_bases")
    .delete()
    .lt("archived_at", knowledgeArchiveCutoff())
    .select("id, workspace_id");
  if (error) throw new Error(error.message);

  for (const base of data ?? []) {
    console.log(`[knowledge] base arquivada excluída permanentemente: ${base.id}`);
    const folder = `${base.workspace_id}/${base.id}`;
    const bucket = db.storage.from("knowledge-media");
    const { data: files } = await bucket.list(folder, { limit: 1000 });
    if (files?.length) await bucket.remove(files.map((f) => `${folder}/${f.name}`));
  }
}

function resolveWorkerId(explicitId?: string): string {
  const clean = explicitId?.trim() || process.env.WORKER_ID?.trim();
  if (clean) return clean;
  return `${os.hostname()}-${process.pid}`;
}

/** Uma "batida": processa jobs e executa rotinas de manutenção em cadências escalonadas. Seguro para rodar em paralelo. */
export async function tick(budgetMs = 45_000, opts?: { workerId?: string }) {
  const started = Date.now();
  const db = admin();
  let processed = 0;

  // 1. Reprocessamento de webhooks presos/falhos (1x por minuto — usa índices parciais dedicados)
  if (shouldRunPeriodic("stuckWebhooks", TASK_INTERVALS_MS.stuckWebhooks, started)) {
    const stalePendingCutoff = new Date(started - 60_000).toISOString();
    const [pendingRes, failedRes] = await Promise.all([
      db
        .from("webhook_events")
        .select("id")
        .eq("status", "pending")
        .lt("created_at", stalePendingCutoff)
        .limit(25),
      db
        .from("webhook_events")
        .select("id")
        .eq("status", "failed")
        .lt("attempts", 5)
        .limit(25),
    ]);
    const stuckIds = new Set<string>([
      ...(pendingRes.data ?? []).map((r) => String(r.id)),
      ...(failedRes.data ?? []).map((r) => String(r.id)),
    ]);
    for (const eventId of stuckIds) {
      await processStoredEvent(eventId);
      processed++;
    }
  }

  // 2. Fila de jobs (sempre verificado no tick — usa índice parcial status='queued')
  while (Date.now() - started < budgetMs) {
    const jobs = await claimJobs(25);
    if (!jobs.length) break;
    await Promise.all(
      jobs.map(async (job) => {
        try {
          await runJob(job);
          await completeJob(job.id);
        } catch (err) {
          await failJob(job, err);
        }
      }),
    );
    processed += jobs.length;
  }

  // 3. Renovação de tokens Instagram (a cada 6 horas; tokens duram 60 dias)
  if (shouldRunPeriodic("refreshTokens", TASK_INTERVALS_MS.refreshTokens, started)) {
    await refreshExpiringTokens();
  }

  // 4. Monitor de SLA dos chamados (a cada 60s)
  if (shouldRunPeriodic("slaMonitor", TASK_INTERVALS_MS.slaMonitor, started)) {
    try {
      const { checkAllSlas } = await import("../crm/sla-monitor");
      await checkAllSlas();
    } catch (err) {
      console.error("[tick] monitor de SLA falhou", err);
    }
  }

  // 5. Purga de bases arquivadas (1x por hora)
  try {
    await purgeArchivedKnowledgeBases();
  } catch (err) {
    console.error("[tick] limpeza de bases arquivadas falhou", err);
  }

  // 6. Reativação automática do bot (a cada 60s)
  if (shouldRunPeriodic("resumeBotPauses", TASK_INTERVALS_MS.resumeBotPauses, started)) {
    try {
      await resumeExpiredBotPauses();
    } catch (err) {
      console.error("[tick] reativação automática do bot falhou", err);
    }
  }

  // 7. Radar de conversas sem resposta (a cada 5 min)
  if (shouldRunPeriodic("noReplyRadar", TASK_INTERVALS_MS.noReplyRadar, started)) {
    try {
      const { runNoReplyRadar } = await import("../crm/no-reply-radar");
      await runNoReplyRadar();
    } catch (err) {
      console.error("[tick] radar de sem resposta falhou", err);
    }
  }

  // 8. Lembretes de agendamento 24h/1h (a cada 5 min)
  if (shouldRunPeriodic("appointmentReminders", TASK_INTERVALS_MS.appointmentReminders, started)) {
    try {
      const { runAppointmentReminders } = await import("../calendar/reminders");
      await runAppointmentReminders();
    } catch (err) {
      console.error("[tick] lembretes de agenda falharam", err);
    }
  }

  // 9. Agentes proativos (a cada 5 min)
  if (shouldRunPeriodic("proactiveAgents", TASK_INTERVALS_MS.proactiveAgents, started)) {
    try {
      const { runProactiveAgents } = await import("./proactive");
      await runProactiveAgents();
    } catch (err) {
      console.error("[tick] agentes proativos falharam", err);
    }
  }

  // 10. Sincronização diária Meta Ads (verifica a cada 15 min; lock interno de 1h + janela de 20h)
  if (shouldRunPeriodic("metaAdsSync", TASK_INTERVALS_MS.metaAdsSync, started)) {
    try {
      const { runDailyMetaAdsSync } = await import("../marketing/meta-ads");
      await runDailyMetaAdsSync();
    } catch (err) {
      console.error("[tick] sincronização Meta Ads falhou", err);
    }
  }

  // 11. Limpeza horária de rate_buckets / locks expirados
  if (shouldRunPeriodic("rateBucketCleanup", TASK_INTERVALS_MS.rateBucketCleanup, started)) {
    try {
      await cleanupExpiredRateBuckets();
    } catch (err) {
      console.warn("[tick] limpeza de rate_buckets falhou:", err);
    }
  }

  // 11b. Reprocessamento da outbox de e-mails de erro pendentes (a cada 5 min)
  if (shouldRunPeriodic("retryErrorEmails", TASK_INTERVALS_MS.retryErrorEmails, started)) {
    try {
      const { retryPendingErrorEmails } = await import("../errors/service");
      await retryPendingErrorEmails(10);
    } catch (err) {
      console.warn("[tick] reenvio da outbox de e-mails de erro falhou:", err);
    }
  }

  const ms = Date.now() - started;

  // 12. Heartbeat isolado do worker/cron (a cada 30s por workerId — nunca derruba o tick)
  const workerId = resolveWorkerId(opts?.workerId);
  if (shouldRunPeriodic(`heartbeat:${workerId}`, TASK_INTERVALS_MS.heartbeat, Date.now())) {
    try {
      const nowIso = new Date().toISOString();
      await db.from("worker_heartbeats").upsert(
        {
          worker_id: workerId,
          last_tick_at: nowIso,
          last_processed: processed,
          last_ms: ms,
          last_error: null,
          updated_at: nowIso,
        },
        { onConflict: "worker_id" },
      );
    } catch (err) {
      console.warn("[tick] falha ao registrar heartbeat do worker:", err);
    }
  }

  return { processed, ms };
}

/**
 * Reativa conversas cuja pausa automática (`bot_paused_until`) expirou.
 * Protegida por lock distribuído, verifica `bot_control_v2` por workspace e
 * nunca reativa contatos com opt-out LGPD.
 */
export async function resumeExpiredBotPauses(): Promise<number> {
  const db = admin();
  const lockKey = "job:resume_bot_pauses";
  const { data: locked } = await db.rpc("acquire_lock", { lock_key: lockKey, ttl_seconds: 55 });
  if (!locked) return 0;

  try {
    const nowIso = new Date().toISOString();
    const { data: expired, error } = await db
      .from("conversations")
      .select("id, workspace_id, contact_id")
      .eq("status", "human")
      .not("bot_paused_until", "is", null)
      .lte("bot_paused_until", nowIso)
      .limit(100);

    if (error) {
      if (isMissingP3ColumnError(error)) return 0;
      console.warn("[resumeExpiredBotPauses] consulta falhou:", error.message);
      return 0;
    }
    const rows = (expired ?? []) as Array<{ id: string; workspace_id: string; contact_id: string }>;
    if (!rows.length) return 0;

    const wsFlagCache = new Map<string, { botControl: boolean; optout: boolean }>();
    let resumed = 0;

    for (const conv of rows) {
      let flags = wsFlagCache.get(conv.workspace_id);
      if (!flags) {
        flags = {
          botControl: await isWorkspaceFeatureEnabled(conv.workspace_id, "bot_control_v2"),
          optout: await isWorkspaceFeatureEnabled(conv.workspace_id, "optout_lgpd"),
        };
        wsFlagCache.set(conv.workspace_id, flags);
      }
      if (!flags.botControl) continue;

      if (flags.optout) {
        const { data: contactRow, error: cErr } = await db
          .from("contacts")
          .select("opted_out_at")
          .eq("id", conv.contact_id)
          .maybeSingle();
        if (!cErr && isContactOptedOut(contactRow as { opted_out_at?: string | null } | null)) {
          await db.from("conversations").update({ bot_paused_until: null }).eq("id", conv.id);
          continue;
        }
      }

      const { error: uErr } = await db
        .from("conversations")
        .update({ status: "bot", bot_paused_until: null })
        .eq("id", conv.id)
        .eq("status", "human");
      if (!uErr) {
        resumed++;
        await db.from("messages").insert({
          workspace_id: conv.workspace_id,
          conversation_id: conv.id,
          direction: "out",
          source: "system",
          kind: "system",
          text: "Pausa automática expirada: bot reativado.",
        });
      }
    }

    return resumed;
  } finally {
    await db.rpc("release_lock", { lock_key: lockKey });
  }
}
