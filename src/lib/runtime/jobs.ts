import "server-only";
import { admin } from "../supabase/admin";

export type JobType = "process_event" | "resume_session" | "send_effects" | "refresh_tokens" | "ai_reply" | "agent_survey";

export async function enqueue(type: JobType, payload: Record<string, unknown>, runAt = new Date()) {
  const { error } = await admin().from("jobs").insert({ type, payload, run_at: runAt.toISOString() });
  if (error) throw error;
}

/**
 * Enfileira um job garantindo no máximo 1 job `queued` por `dedupe_key`.
 * Se a coluna `dedupe_key` ainda não existir no banco (antes da migration 0027),
 * degrada com fallback verificando `payload.conversationId` antes de inserir.
 */
export async function enqueueDeduped(
  type: JobType,
  payload: Record<string, unknown>,
  runAt: Date,
  dedupeKey: string,
): Promise<{ enqueued: boolean; deduped: boolean }> {
  const db = admin();
  const { error } = await db.from("jobs").insert({
    type,
    payload,
    run_at: runAt.toISOString(),
    dedupe_key: dedupeKey,
  });

  if (!error) {
    return { enqueued: true, deduped: false };
  }

  const msg = error.message ?? "";
  const code = (error as { code?: string }).code ?? "";

  if (code === "23505" || /duplicate key|unique/i.test(msg)) {
    return { enqueued: false, deduped: true };
  }

  if (/dedupe_key/i.test(msg) && /column|schema cache|does not exist/i.test(msg)) {
    if (typeof payload.conversationId === "string" && payload.conversationId) {
      const { data: existing } = await db
        .from("jobs")
        .select("id")
        .eq("type", type)
        .eq("status", "queued")
        .contains("payload", { conversationId: payload.conversationId })
        .maybeSingle();
      if (existing) {
        return { enqueued: false, deduped: true };
      }
    }
    await enqueue(type, payload, runAt);
    return { enqueued: true, deduped: false };
  }

  throw error;
}

export interface JobRow {
  id: string;
  type: JobType;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
}

export async function claimJobs(batch = 25): Promise<JobRow[]> {
  const { data, error } = await admin().rpc("claim_jobs", { batch });
  if (error) throw error;
  return (data ?? []) as JobRow[];
}

export async function completeJob(id: string) {
  await admin().from("jobs").update({ status: "done", locked_at: null }).eq("id", id);
}

/** Backoff exponencial: 30s, 2min, 8min, 32min... */
export async function failJob(job: JobRow, err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  const final = job.attempts >= job.max_attempts;
  await admin()
    .from("jobs")
    .update({
      status: final ? "failed" : "queued",
      locked_at: null,
      last_error: msg.slice(0, 1000),
      run_at: new Date(Date.now() + 30_000 * 4 ** (job.attempts - 1)).toISOString(),
    })
    .eq("id", job.id);
}
