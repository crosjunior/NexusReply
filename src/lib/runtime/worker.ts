import "server-only";
import os from "node:os";
import { admin } from "../supabase/admin";
import { knowledgeArchiveCutoff } from "../knowledge/limits";
import { encrypt, decrypt } from "../crypto";
import { refreshToken } from "../instagram/api";
import { claimJobs, completeJob, failJob, type JobRow } from "./jobs";
import { processStoredEvent } from "./process-event";
import { contextFor, loadFlow, runSession } from "./sessions";
import { executeEffects } from "./effects";
import type { Effect } from "../engine/types";
import type { ContactRow, ConversationRow, IgAccountRow, SessionRow, WaAccountRow } from "./types";

async function loadCtxByContact(contactId: string) {
  const db = admin();
  const { data: contact } = await db.from("contacts").select("*").eq("id", contactId).single<ContactRow>();
  if (!contact) return null;

  const { data: conversation } = await db
    .from("conversations")
    .select("id, workspace_id, contact_id, status")
    .eq("contact_id", contact.id)
    .single<ConversationRow>();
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
      if (!ctx || !flow || ctx.conversation.status !== "bot") return;
      await runSession(ctx, flow, { type: "resume" }, { session });
      return;
    }

    case "send_effects": {
      const ctx = await loadCtxByContact(String(job.payload.contactId));
      if (!ctx) return;
      await executeEffects(ctx, job.payload.effects as Effect[], {
        flowId: String(job.payload.flowId),
        sessionId: job.payload.sessionId ? String(job.payload.sessionId) : undefined,
      });
      return;
    }

    case "refresh_tokens":
      await refreshExpiringTokens();
      return;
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

/** Uma "batida": processa jobs e reprocessa webhooks presos. Seguro para rodar em paralelo. */
export async function tick(budgetMs = 45_000, opts?: { workerId?: string }) {
  const started = Date.now();
  const db = admin();
  let processed = 0;

  // webhooks que ficaram pendentes (falha no after()) ou falharam (retry até 5x)
  const { data: stuck } = await db
    .from("webhook_events")
    .select("id")
    .or(
      `and(status.eq.pending,created_at.lt.${new Date(Date.now() - 60_000).toISOString()}),and(status.eq.failed,attempts.lt.5)`,
    )
    .limit(50);
  for (const e of stuck ?? []) {
    await processStoredEvent(e.id);
    processed++;
  }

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

  await refreshExpiringTokens();

  // Monitor de SLA dos chamados (alertas 75/90% e violação) — falhas não afetam o worker
  try {
    const { checkAllSlas } = await import("../crm/sla-monitor");
    await checkAllSlas();
  } catch (err) {
    console.error("[tick] monitor de SLA falhou", err);
  }

  try {
    await purgeArchivedKnowledgeBases();
  } catch (err) {
    console.error("[tick] limpeza de bases arquivadas falhou", err);
  }

  const ms = Date.now() - started;

  // Heartbeat isolado do worker/cron (P17) — nunca derruba o tick
  try {
    const nowIso = new Date().toISOString();
    await db.from("worker_heartbeats").upsert(
      {
        worker_id: resolveWorkerId(opts?.workerId),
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

  return { processed, ms };
}
