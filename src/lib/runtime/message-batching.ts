import "server-only";
import { enqueueDeduped } from "./jobs";

export interface BatchMessageRow {
  direction: "in" | "out";
  source: string;
  text: string | null;
  created_at: string;
}

export interface AiReplyJobPayload {
  workspaceId: string;
  conversationId: string;
  contactId: string;
  channel: "whatsapp" | "instagram";
  firstQueuedAt: number;
  scheduledFor: number;
}

/**
 * Junta todas as mensagens de entrada do usuário (`direction='in'`, `source='user'`)
 * recebidas após a última resposta (`direction='out'`, `source in ('bot','agent')`)
 * em ordem cronológica.
 */
export function mergePendingUserMessages(messages: readonly BatchMessageRow[]): {
  mergedText: string;
  lastUserMessageAt: string | null;
  count: number;
} {
  if (!messages.length) {
    return { mergedText: "", lastUserMessageAt: null, count: 0 };
  }

  const sorted = [...messages].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
  );

  let lastOutboundIdx = -1;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const m = sorted[i];
    if (m.direction === "out" && (m.source === "bot" || m.source === "agent")) {
      lastOutboundIdx = i;
      break;
    }
  }

  const slice = lastOutboundIdx >= 0 ? sorted.slice(lastOutboundIdx + 1) : sorted;
  const pending = slice.filter(
    (m) => m.direction === "in" && m.source === "user" && typeof m.text === "string" && m.text.trim().length > 0,
  );

  if (!pending.length) {
    return { mergedText: "", lastUserMessageAt: null, count: 0 };
  }

  return {
    mergedText: pending.map((m) => m.text!.trim()).join("\n"),
    lastUserMessageAt: pending[pending.length - 1].created_at,
    count: pending.length,
  };
}

/**
 * Decide se o job `ai_reply` deve ser reagendado porque chegaram novas mensagens
 * do usuário após `scheduledFor`, respeitando o teto total `maxSec` desde `firstQueuedAt`.
 */
export function computeBatchReschedule(params: {
  firstQueuedAt: number;
  lastUserMessageAt: number | null;
  scheduledFor: number;
  now?: number;
  delaySec: number;
  maxSec: number;
}): { reschedule: boolean; nextRunAt: Date | null } {
  const now = params.now ?? Date.now();
  const delayMs = Math.max(1, params.delaySec) * 1000;
  const maxMs = Math.max(1, params.maxSec) * 1000;

  if (now - params.firstQueuedAt >= maxMs) {
    return { reschedule: false, nextRunAt: null };
  }

  if (params.lastUserMessageAt === null || params.lastUserMessageAt <= params.scheduledFor) {
    return { reschedule: false, nextRunAt: null };
  }

  const targetMs = Math.min(now + delayMs, params.firstQueuedAt + maxMs);
  if (targetMs <= now) {
    return { reschedule: false, nextRunAt: null };
  }

  return { reschedule: true, nextRunAt: new Date(targetMs) };
}

/** Substitui os turnos finais do usuário no histórico pelo texto consolidado do lote. */
export function collapsePendingUserTurns(
  history: { role: "user" | "assistant"; content: string }[],
  mergedUserText: string,
): { role: "user" | "assistant"; content: string }[] {
  const out = [...history];
  while (out.length > 0 && out[out.length - 1].role === "user") {
    out.pop();
  }
  if (mergedUserText.trim()) {
    out.push({ role: "user", content: mergedUserText.trim() });
  }
  return out;
}

/**
 * Enfileira `ai_reply` deduplicado por conversa (`ai_reply:<conversationId>`).
 * Em qualquer falha de fila, devolve `fallbackImmediate: true` para resposta síncrona imediata.
 */
export async function scheduleAiReplyBatch(opts: {
  workspaceId: string;
  conversationId: string;
  contactId: string;
  channel: "whatsapp" | "instagram";
  delaySec: number;
  firstQueuedAt?: number;
  now?: number;
}): Promise<{
  scheduled: boolean;
  deduped: boolean;
  fallbackImmediate: boolean;
  runAt?: Date;
}> {
  const now = opts.now ?? Date.now();
  const delayMs = Math.max(1, opts.delaySec) * 1000;
  const runAt = new Date(now + delayMs);
  const firstQueuedAt = opts.firstQueuedAt ?? now;
  const payload: AiReplyJobPayload = {
    workspaceId: opts.workspaceId,
    conversationId: opts.conversationId,
    contactId: opts.contactId,
    channel: opts.channel,
    firstQueuedAt,
    scheduledFor: now,
  };

  try {
    const res = await enqueueDeduped(
      "ai_reply",
      payload as unknown as Record<string, unknown>,
      runAt,
      `ai_reply:${opts.conversationId}`,
    );
    return {
      scheduled: true,
      deduped: res.deduped,
      fallbackImmediate: false,
      runAt,
    };
  } catch (err) {
    console.warn("[message-batching] fallback imediato após falha em enqueueDeduped:", err);
    return {
      scheduled: false,
      deduped: false,
      fallbackImmediate: true,
    };
  }
}
