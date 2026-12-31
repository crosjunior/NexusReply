import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockRunWaAiAttendanceReply = vi.fn().mockResolvedValue("handled");
const mockFindActiveAgent = vi.fn().mockResolvedValue({ id: "ag-1", name: "Agente" });
const mockLoadHistory = vi.fn().mockResolvedValue([
  { role: "user", content: "Oi" },
  { role: "user", content: "Quero saber" },
  { role: "user", content: "sobre loja" },
]);

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: (...args: unknown[]) => mockFrom(...args),
    rpc: (...args: unknown[]) => mockRpc(...args),
  }),
}));

vi.mock("@/lib/runtime/wa-ai-reply", () => ({
  runWaAiAttendanceReply: (...args: unknown[]) => mockRunWaAiAttendanceReply(...args),
}));

vi.mock("@/lib/ai/agent-service", () => ({
  findActiveAgentForChannel: (...args: unknown[]) => mockFindActiveAgent(...args),
}));

vi.mock("@/lib/runtime/effects", () => ({
  executeEffects: vi.fn(),
  loadHistory: (...args: unknown[]) => mockLoadHistory(...args),
}));

vi.mock("@/lib/runtime/sessions", () => ({
  contextFor: (account: unknown, contact: unknown, conversation: unknown, channel = "whatsapp") => ({
    channel,
    account,
    token: "tok",
    contact,
    conversation,
  }),
  loadFlow: vi.fn(),
  runSession: vi.fn(),
}));

import { workspaceSettingsCache } from "@/lib/cache/server-ttl";
import { runJob } from "./worker";

describe("worker case ai_reply (P4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workspaceSettingsCache.clear();
    mockRpc.mockResolvedValue({ data: true, error: null });
  });

  function setupTables(opts: {
    contact?: Record<string, unknown>;
    conversation?: Record<string, unknown>;
    settings?: Record<string, unknown>;
    messages?: Array<{ direction: string; source: string; text: string; created_at: string }>;
  }) {
    const jobsInserted: Record<string, unknown>[] = [];
    mockFrom.mockImplementation((table: string) => {
      if (table === "contacts") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          single: async () => ({
            data: opts.contact ?? {
              id: "c-1",
              workspace_id: "ws-batch",
              channel: "whatsapp",
              wa_account_id: "wa-1",
              phone_number: "5511999990000",
              opted_out_at: null,
              tags: [],
              fields: {},
            },
            error: null,
          }),
        };
        return chain;
      }
      if (table === "conversations") {
        const convRow = opts.conversation ?? {
          id: "conv-1",
          workspace_id: "ws-batch",
          contact_id: "c-1",
          status: "bot",
          bot_paused_until: null,
        };
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => ({ data: convRow, error: null }),
          single: async () => ({ data: convRow, error: null }),
        };
        return chain;
      }
      if (table === "whatsapp_accounts") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({
            data: { id: "wa-1", workspace_id: "ws-batch", phone_number_id: "evo:Inst1", access_token_enc: "enc", status: "active" },
            error: null,
          }),
        };
        return chain;
      }
      if (table === "workspaces") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({
            data: {
              settings: opts.settings ?? {
                features: { message_batching: true, bot_control_v2: true, optout_lgpd: true },
                feature_config: { message_batching_delay_sec: 8, message_batching_max_sec: 30 },
              },
            },
            error: null,
          }),
        };
        return chain;
      }
      if (table === "messages") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: async () => ({
            data: opts.messages ?? [],
            error: null,
          }),
        };
        return chain;
      }
      if (table === "jobs") {
        return {
          insert: async (payload: Record<string, unknown>) => {
            jobsInserted.push(payload);
            return { error: null };
          },
        };
      }
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
    });
    return { jobsInserted };
  }

  it("agrupa 3 mensagens seguidas em 1 única chamada à IA e libera o lock", async () => {
    const base = Date.now() - 10_000;
    setupTables({
      messages: [
        { direction: "in", source: "user", text: "sobre loja", created_at: new Date(base - 1_000).toISOString() },
        { direction: "in", source: "user", text: "Quero saber", created_at: new Date(base - 2_000).toISOString() },
        { direction: "in", source: "user", text: "Oi", created_at: new Date(base - 3_000).toISOString() },
      ],
    });

    await runJob({
      id: "job-batch-1",
      type: "ai_reply",
      payload: {
        workspaceId: "ws-batch",
        conversationId: "conv-1",
        contactId: "c-1",
        channel: "whatsapp",
        firstQueuedAt: base - 3_000,
        scheduledFor: base,
      },
      attempts: 0,
      max_attempts: 5,
    });

    expect(mockRunWaAiAttendanceReply).toHaveBeenCalledTimes(1);
    expect(mockRunWaAiAttendanceReply).toHaveBeenCalledWith(
      expect.objectContaining({
        userMessage: "Oi\nQuero saber\nsobre loja",
        history: [{ role: "user", content: "Oi\nQuero saber\nsobre loja" }],
      }),
    );
    expect(mockRpc).toHaveBeenCalledWith("release_lock", expect.objectContaining({ lock_key: "contact:wa:wa-1:5511999990000" }));
  });

  it("reagenda novo ai_reply dentro do teto maxSec quando chega mensagem após scheduledFor", async () => {
    const now = Date.now();
    const { jobsInserted } = setupTables({
      messages: [
        { direction: "in", source: "user", text: "Oi", created_at: new Date(now - 7_000).toISOString() },
        { direction: "in", source: "user", text: "nova mensagem!", created_at: new Date(now - 2_000).toISOString() },
      ],
    });

    await runJob({
      id: "job-batch-2",
      type: "ai_reply",
      payload: {
        workspaceId: "ws-batch",
        conversationId: "conv-1",
        contactId: "c-1",
        channel: "whatsapp",
        firstQueuedAt: now - 7_000,
        scheduledFor: now - 6_500,
      },
      attempts: 0,
      max_attempts: 5,
    });

    expect(mockRunWaAiAttendanceReply).not.toHaveBeenCalled();
    expect(jobsInserted).toHaveLength(1);
    expect(jobsInserted[0]).toMatchObject({
      type: "ai_reply",
      dedupe_key: "ai_reply:conv-1",
    });
  });

  it("cancela execução silenciosamente se conversa foi pausada ou contato deu opt-out no meio do lote", async () => {
    setupTables({
      conversation: {
        id: "conv-1",
        workspace_id: "ws-batch",
        contact_id: "c-1",
        status: "human",
        bot_paused_until: new Date(Date.now() + 3600_000).toISOString(),
      },
      messages: [{ direction: "in", source: "user", text: "Oi", created_at: new Date().toISOString() }],
    });

    await runJob({
      id: "job-batch-paused",
      type: "ai_reply",
      payload: {
        workspaceId: "ws-batch",
        conversationId: "conv-1",
        contactId: "c-1",
        channel: "whatsapp",
        firstQueuedAt: Date.now() - 8_000,
        scheduledFor: Date.now() - 8_000,
      },
      attempts: 0,
      max_attempts: 5,
    });
    expect(mockRunWaAiAttendanceReply).not.toHaveBeenCalled();

    setupTables({
      contact: {
        id: "c-1",
        workspace_id: "ws-batch",
        channel: "whatsapp",
        wa_account_id: "wa-1",
        phone_number: "5511999990000",
        opted_out_at: "2026-12-14T09:00:00.000Z",
        tags: [],
        fields: {},
      },
      messages: [{ direction: "in", source: "user", text: "Oi", created_at: new Date().toISOString() }],
    });

    await runJob({
      id: "job-batch-opt",
      type: "ai_reply",
      payload: {
        workspaceId: "ws-batch",
        conversationId: "conv-1",
        contactId: "c-1",
        channel: "whatsapp",
        firstQueuedAt: Date.now() - 8_000,
        scheduledFor: Date.now() - 8_000,
      },
      attempts: 0,
      max_attempts: 5,
    });
    expect(mockRunWaAiAttendanceReply).not.toHaveBeenCalled();
  });
});
