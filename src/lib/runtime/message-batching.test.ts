import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockEnqueueDeduped = vi.fn();

vi.mock("./jobs", () => ({
  enqueueDeduped: (...args: unknown[]) => mockEnqueueDeduped(...args),
}));

import {
  collapsePendingUserTurns,
  computeBatchReschedule,
  mergePendingUserMessages,
  scheduleAiReplyBatch,
} from "./message-batching";

describe("message-batching", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("mergePendingUserMessages junta apenas mensagens do usuário após a última resposta em ordem cronológica", () => {
    const res = mergePendingUserMessages([
      { direction: "in", source: "user", text: "msg antiga", created_at: "2026-12-14T10:00:00.000Z" },
      { direction: "out", source: "bot", text: "resposta anterior", created_at: "2026-12-14T10:01:00.000Z" },
      { direction: "in", source: "user", text: "terceira parte", created_at: "2026-12-14T10:02:05.000Z" },
      { direction: "in", source: "user", text: "Oi", created_at: "2026-12-14T10:02:00.000Z" },
      { direction: "out", source: "system", text: "nota", created_at: "2026-12-14T10:02:02.000Z" },
      { direction: "in", source: "user", text: "quero alugar loja", created_at: "2026-12-14T10:02:03.000Z" },
    ]);

    expect(res).toEqual({
      mergedText: "Oi\nquero alugar loja\nterceira parte",
      lastUserMessageAt: "2026-12-14T10:02:05.000Z",
      count: 3,
    });
  });

  it("computeBatchReschedule reagenda quando chega mensagem após scheduledFor respeitando teto maxSec", () => {
    const t0 = 1_000_000;
    // Mensagem chegou em t0 + 3s, worker acorda em t0 + 8s: reagenda para t0 + 16s
    const r1 = computeBatchReschedule({
      firstQueuedAt: t0,
      scheduledFor: t0,
      lastUserMessageAt: t0 + 3_000,
      now: t0 + 8_000,
      delaySec: 8,
      maxSec: 30,
    });
    expect(r1.reschedule).toBe(true);
    expect(r1.nextRunAt?.getTime()).toBe(t0 + 16_000);

    // Worker acorda em t0 + 26s com nova mensagem em t0 + 24s: limita ao teto t0 + 30s
    const r2 = computeBatchReschedule({
      firstQueuedAt: t0,
      scheduledFor: t0 + 18_000,
      lastUserMessageAt: t0 + 24_000,
      now: t0 + 26_000,
      delaySec: 8,
      maxSec: 30,
    });
    expect(r2.reschedule).toBe(true);
    expect(r2.nextRunAt?.getTime()).toBe(t0 + 30_000);

    // Teto atingido (t0 + 30s): NÃO reagenda
    const r3 = computeBatchReschedule({
      firstQueuedAt: t0,
      scheduledFor: t0 + 26_000,
      lastUserMessageAt: t0 + 29_000,
      now: t0 + 30_000,
      delaySec: 8,
      maxSec: 30,
    });
    expect(r3).toEqual({ reschedule: false, nextRunAt: null });

    // Sem mensagem nova após scheduledFor: NÃO reagenda
    const r4 = computeBatchReschedule({
      firstQueuedAt: t0,
      scheduledFor: t0 + 8_000,
      lastUserMessageAt: t0 + 3_000,
      now: t0 + 16_000,
      delaySec: 8,
      maxSec: 30,
    });
    expect(r4).toEqual({ reschedule: false, nextRunAt: null });
  });

  it("collapsePendingUserTurns consolida mensagens finais do usuário em um único turno", () => {
    const collapsed = collapsePendingUserTurns(
      [
        { role: "user", content: "oi" },
        { role: "assistant", content: "olá!" },
        { role: "user", content: "parte 1" },
        { role: "user", content: "parte 2" },
      ],
      "parte 1\nparte 2",
    );
    expect(collapsed).toEqual([
      { role: "user", content: "oi" },
      { role: "assistant", content: "olá!" },
      { role: "user", content: "parte 1\nparte 2" },
    ]);
  });

  it("scheduleAiReplyBatch devolve fallbackImmediate=true quando enqueueDeduped falha", async () => {
    mockEnqueueDeduped.mockRejectedValueOnce(new Error("db offline"));
    const res = await scheduleAiReplyBatch({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      contactId: "c-1",
      channel: "whatsapp",
      delaySec: 8,
    });
    expect(res).toEqual({ scheduled: false, deduped: false, fallbackImmediate: true });

    mockEnqueueDeduped.mockResolvedValueOnce({ enqueued: false, deduped: true });
    const res2 = await scheduleAiReplyBatch({
      workspaceId: "ws-1",
      conversationId: "conv-1",
      contactId: "c-1",
      channel: "whatsapp",
      delaySec: 8,
      now: 100_000,
    });
    expect(res2.scheduled).toBe(true);
    expect(res2.deduped).toBe(true);
    expect(res2.fallbackImmediate).toBe(false);
    expect(mockEnqueueDeduped).toHaveBeenLastCalledWith(
      "ai_reply",
      expect.objectContaining({ workspaceId: "ws-1", conversationId: "conv-1", contactId: "c-1" }),
      new Date(108_000),
      "ai_reply:conv-1",
    );
  });
});
