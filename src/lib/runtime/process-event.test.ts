import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockRunAutomations = vi.fn();
const mockEnsureAutoDeal = vi.fn();
const mockRefreshLeadScore = vi.fn().mockResolvedValue({ scored: true, priority: 50 });
const mockAfter = vi.fn();
const mockEnqueue = vi.fn();
const mockIgSendMessage = vi.fn();
const mockFetchEvoMedia = vi.fn();
const mockTranscribeAudio = vi.fn();
const mockGenerateReply = vi.fn().mockResolvedValue("Resposta IA");

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: (...args: unknown[]) => mockFrom(...args),
    rpc: (...args: unknown[]) => mockRpc(...args),
  }),
}));

vi.mock("@/lib/crypto", () => ({
  decrypt: (v: string) => v,
  verifyMetaSignature: () => true,
}));

vi.mock("@/lib/instagram/api", () => ({
  getUserProfile: vi.fn().mockResolvedValue({ username: "maria.ig", name: "Maria IG", profile_pic: null }),
  sendMessage: (...args: unknown[]) => mockIgSendMessage(...args),
  typingOn: vi.fn().mockResolvedValue(undefined),
  IgApiError: class extends Error {
    isAuth = false;
    isWindowClosed = false;
  },
}));

vi.mock("@/lib/whatsapp/api", () => ({
  markWaRead: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/whatsapp/evolution", () => ({
  DEFAULT_EVOLUTION_API_KEY: "test-evo-key",
  markEvolutionRead: vi.fn().mockResolvedValue(undefined),
  fetchEvolutionMediaBase64: (...args: unknown[]) => mockFetchEvoMedia(...args),
}));

vi.mock("@/lib/ai/transcribe", () => ({
  transcribeAudio: (...args: unknown[]) => mockTranscribeAudio(...args),
}));

vi.mock("@/lib/whatsapp/evolution-account", () => ({
  ensureEvolutionAccount: vi.fn().mockResolvedValue({ id: "wa-1", workspace_id: "ws-1", phone_number_id: "evo:Inst", status: "active" }),
  setEvolutionAccountStatus: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/ai/agent-service", () => ({
  findActiveAgentForChannel: vi.fn().mockResolvedValue(null),
  buildAgentPrompt: vi.fn().mockResolvedValue("prompt"),
  matchesHandoffKeyword: vi.fn().mockReturnValue(false),
}));

vi.mock("@/lib/calendar/service", () => ({
  createAppointment: vi.fn(),
}));

vi.mock("@/lib/runtime/ai", () => ({
  generateReply: (...args: unknown[]) => mockGenerateReply(...args),
}));

vi.mock("@/lib/runtime/effects", () => ({
  loadHistory: vi.fn().mockResolvedValue([]),
  publicReply: vi.fn().mockResolvedValue(undefined),
  recordOutbound: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/runtime/sessions", () => ({
  contextFor: (account: unknown, contact: unknown, conversation: unknown, channel = "instagram") => ({
    channel,
    account,
    token: "tok",
    contact,
    conversation,
  }),
  latestSessionForFlow: vi.fn().mockResolvedValue(null),
  latestWaitingSession: vi.fn().mockResolvedValue(null),
  loadFlow: vi.fn().mockResolvedValue(null),
  runSession: vi.fn().mockResolvedValue(false),
}));

vi.mock("@/lib/runtime/jobs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/runtime/jobs")>();
  return {
    ...actual,
    enqueue: (...args: unknown[]) => mockEnqueue(...args),
  };
});

vi.mock("@/lib/runtime/wa-send", () => ({
  isEvolutionAccount: () => true,
  waSendText: vi.fn().mockResolvedValue("mid-bot-1"),
  waSendImage: vi.fn().mockResolvedValue("mid-bot-img-1"),
}));

vi.mock("@/lib/crm/automation-runner", () => ({
  runAutomations: (...args: unknown[]) => mockRunAutomations(...args),
}));

vi.mock("@/lib/crm/auto-deal", () => ({
  ensureAutoDealForContact: (...args: unknown[]) => mockEnsureAutoDeal(...args),
}));

vi.mock("@/lib/crm/lead-scoring-realtime", () => ({
  refreshContactLeadScore: (...args: unknown[]) => mockRefreshLeadScore(...args),
}));

vi.mock("@/lib/crm/customer-identity", () => ({
  loadCustomerIdentityContext: vi.fn().mockResolvedValue({
    contactName: null,
    phoneNumber: null,
    isKnownCustomer: false,
    companyId: null,
    companyName: null,
    email: null,
    document: null,
    openTicketsCount: 0,
    queues: [],
  }),
}));

vi.mock("@/lib/crm/tickets-server", () => ({
  createTicketRecord: vi.fn(),
}));

vi.mock("@/lib/crm/audit", () => ({
  notify: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/cms/orchestrator", () => ({
  runCmsUnifiedAttendance: vi.fn().mockResolvedValue({ handled: false, reply: "", selectedEmpreendimentoId: null }),
}));

vi.mock("@/lib/env", () => ({
  env: {
    appUrl: "https://app.example.com",
    igAppSecret: "secret",
    igVerifyToken: "verify",
  },
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: (fn: () => unknown) => mockAfter(fn),
  };
});

import { NextRequest } from "next/server";
import { findActiveAgentForChannel } from "@/lib/ai/agent-service";
import { workspaceSettingsCache } from "@/lib/cache/server-ttl";
import { ensureEvolutionAccount } from "@/lib/whatsapp/evolution-account";
import { publicReply, recordOutbound } from "@/lib/runtime/effects";
import { loadFlow, runSession } from "@/lib/runtime/sessions";
import { waSendText } from "@/lib/runtime/wa-send";
import { processEvent, processWaEvent } from "./process-event";
import { POST as evolutionPost } from "@/app/api/webhooks/evolution/route";
import { POST as instagramPost } from "@/app/api/webhooks/instagram/route";

interface TableCalls {
  contactsInsert: Record<string, unknown>[];
  contactsUpsert: Record<string, unknown>[];
  contactsUpdate: Record<string, unknown>[];
  conversationsInsert: Record<string, unknown>[];
  conversationsUpsert: Record<string, unknown>[];
  conversationsUpdate: Record<string, unknown>[];
  messagesUpsert: Record<string, unknown>[];
  messagesUpdate: Record<string, unknown>[];
  jobsInsert: Record<string, unknown>[];
  privacyRequestsInsert: Record<string, unknown>[];
  flowSessionsCancelled: boolean;
  jobsCancelled: boolean;
  dealsTouched: boolean;
}

function createSupabaseMock(opts: {
  wsId: string;
  settings: Record<string, unknown>;
  existingContact?: Record<string, unknown> | null;
  existingConversation?: Record<string, unknown> | null;
  existingMessageByMid?: Record<string, { source: string }>;
  simulateMissingP3Columns?: boolean;
  failJobsInsert?: boolean;
  triggers?: Array<Record<string, unknown>>;
}) {
  const calls: TableCalls = {
    contactsInsert: [],
    contactsUpsert: [],
    contactsUpdate: [],
    conversationsInsert: [],
    conversationsUpsert: [],
    conversationsUpdate: [],
    messagesUpsert: [],
    messagesUpdate: [],
    jobsInsert: [],
    privacyRequestsInsert: [],
    flowSessionsCancelled: false,
    jobsCancelled: false,
    dealsTouched: false,
  };

  mockRpc.mockResolvedValue({ data: true, error: null });

  mockFrom.mockImplementation((table: string) => {
    if (table === "deals") {
      calls.dealsTouched = true;
    }

    if (table === "whatsapp_accounts") {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data: {
            id: "wa-acc-1",
            workspace_id: opts.wsId,
            phone_number_id: "evo:Inst1",
            waba_id: null,
            display_phone_number: "+5511999999999",
            name: "WhatsApp",
            access_token_enc: "enc",
            status: "active",
            provider: "evolution",
            instance_name: "Inst1",
            api_url: null,
          },
          error: null,
        }),
      };
      return chain;
    }

    if (table === "ig_accounts") {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data: {
            id: "ig-acc-1",
            workspace_id: opts.wsId,
            ig_user_id: "ig-biz-1",
            username: "loja_oficial",
            access_token_enc: "enc",
            token_expires_at: null,
            status: "active",
          },
          error: null,
        }),
      };
      return chain;
    }

    if (table === "workspaces") {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: { settings: opts.settings }, error: null }),
      };
      return chain;
    }

    if (table === "contacts") {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: opts.existingContact ?? null, error: null }),
        update: (payload: Record<string, unknown>) => {
          calls.contactsUpdate.push(payload);
          return {
            eq: async () => {
              if (opts.simulateMissingP3Columns && "opted_out_at" in payload) {
                return { error: { message: 'column "opted_out_at" does not exist' } };
              }
              return { error: null };
            },
          };
        },
        insert: (payload: Record<string, unknown>) => {
          calls.contactsInsert.push(payload);
          return {
            select: () => ({
              single: async () => ({
                data: {
                  id: "contact-new-1",
                  workspace_id: opts.wsId,
                  tags: [],
                  fields: {},
                  window_expires_at: null,
                  last_interaction_at: null,
                  ...payload,
                },
                error: null,
              }),
            }),
          };
        },
        upsert: (payload: Record<string, unknown>) => {
          calls.contactsUpsert.push(payload);
          return {
            select: () => ({
              single: async () => ({
                data: {
                  id: "contact-ig-1",
                  workspace_id: opts.wsId,
                  tags: [],
                  fields: {},
                  window_expires_at: null,
                  last_interaction_at: null,
                  ...payload,
                },
                error: null,
              }),
            }),
          };
        },
      };
      return chain;
    }

    if (table === "conversations") {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: opts.existingConversation ?? null, error: null }),
        update: (payload: Record<string, unknown>) => {
          calls.conversationsUpdate.push(payload);
          return {
            eq: async () => {
              if (opts.simulateMissingP3Columns && "bot_paused_until" in payload) {
                return { error: { message: 'column "bot_paused_until" does not exist' } };
              }
              return { error: null };
            },
          };
        },
        insert: (payload: Record<string, unknown>) => {
          calls.conversationsInsert.push(payload);
          return {
            select: () => ({
              single: async () => ({
                data: {
                  id: "conv-new-1",
                  workspace_id: opts.wsId,
                  contact_id: payload.contact_id,
                  status: "bot",
                },
                error: null,
              }),
            }),
          };
        },
        upsert: (payload: Record<string, unknown>) => {
          calls.conversationsUpsert.push(payload);
          return {
            select: () => ({
              single: async () => ({
                data: {
                  id: "conv-ig-1",
                  workspace_id: opts.wsId,
                  contact_id: payload.contact_id,
                  status: "bot",
                },
                error: null,
              }),
            }),
          };
        },
      };
      return chain;
    }

    if (table === "messages") {
      let midFilter: string | null = null;
      const chain = {
        select: () => chain,
        eq: (col: string, val: string) => {
          if (col === "mid") midFilter = val;
          return chain;
        },
        maybeSingle: async () => ({
          data: midFilter && opts.existingMessageByMid?.[midFilter] ? opts.existingMessageByMid[midFilter] : null,
          error: null,
        }),
        upsert: (payload: Record<string, unknown>) => {
          calls.messagesUpsert.push(payload);
          const isBotDuplicate =
            typeof payload.mid === "string" && Boolean(opts.existingMessageByMid?.[payload.mid]);
          return {
            select: async () => ({ data: isBotDuplicate ? [] : [{ id: "msg-1" }], error: null }),
          };
        },
        update: (payload: Record<string, unknown>) => {
          calls.messagesUpdate.push(payload);
          return {
            eq: async () => ({ error: null }),
          };
        },
      };
      return chain;
    }

    if (table === "flow_sessions") {
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => ({ data: null, error: null }),
        update: () => {
          calls.flowSessionsCancelled = true;
          return {
            eq: () => ({
              in: () => ({
                select: async () => ({ data: [{ id: "sess-1" }], error: null }),
              }),
            }),
          };
        },
      };
      return chain;
    }

    if (table === "jobs") {
      return {
        insert: async (payload: Record<string, unknown>) => {
          if (opts.failJobsInsert) {
            return { error: { message: "jobs table unavailable" } };
          }
          calls.jobsInsert.push(payload);
          return { error: null };
        },
        update: () => {
          calls.jobsCancelled = true;
          return {
            eq: () => ({
              eq: () => ({
                contains: async () => ({ error: null }),
              }),
            }),
          };
        },
      };
    }

    if (table === "privacy_requests") {
      return {
        insert: async (payload: Record<string, unknown>) => {
          calls.privacyRequestsInsert.push(payload);
          return { data: [{ id: "pr-1" }], error: null };
        },
      };
    }

    if (table === "triggers") {
      const chain = {
        select: () => chain,
        eq: () => chain,
        then: (resolve: (v: unknown) => unknown) =>
          Promise.resolve({ data: opts.triggers ?? [], error: null }).then(resolve),
      };
      return chain;
    }

    if (table === "comment_replies") {
      return {
        insert: async () => ({ error: null }),
      };
    }

    if (table === "webhook_events") {
      return {
        upsert: (rows: Array<{ kind?: string; payload?: Record<string, unknown> }>) => ({
          select: async () => ({
            data: rows.map((r, i) => ({
              id: `we-${i + 1}`,
              kind: r.kind ?? "wa_message",
              payload: r.payload ?? {},
            })),
            error: null,
          }),
        }),
      };
    }

    return {
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    };
  });

  return calls;
}

describe("process-event (caracterização com auto_deal_from_conversation DESLIGADA)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workspaceSettingsCache.clear();
  });

  it("WhatsApp: contato novo cria contato e conversa, sem criar card em deals nem disparar contact_created", async () => {
    const calls = createSupabaseMock({ wsId: "ws-char-wa", settings: {} });

    const status = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511988887777",
      jid: "5511988887777@s.whatsapp.net",
      fromMe: false,
      name: "Lead Teste",
      mid: "wa-mid-1",
      timestamp: Date.now(),
      text: "Olá, quero informações",
    });

    expect(status).toBe("done");
    expect(calls.contactsInsert).toHaveLength(1);
    expect(calls.conversationsInsert).toHaveLength(1);
    expect(calls.dealsTouched).toBe(false);
    expect(mockRunAutomations).not.toHaveBeenCalled();
  });

  it("WhatsApp fromMe=true: apenas registra mensagem outbound e não cria deal", async () => {
    const calls = createSupabaseMock({ wsId: "ws-char-fromme", settings: {} });

    const status = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511988887777",
      jid: "5511988887777@s.whatsapp.net",
      fromMe: true,
      mid: "wa-mid-fromme",
      timestamp: Date.now(),
      text: "Resposta pelo celular",
    });

    expect(status).toBe("done");
    expect(calls.dealsTouched).toBe(false);
    expect(mockRunAutomations).not.toHaveBeenCalled();
  });

  it("Instagram: contato novo cria contato e conversa, sem criar card em deals nem disparar contact_created", async () => {
    const calls = createSupabaseMock({ wsId: "ws-char-ig", settings: {} });

    const status = await processEvent({
      kind: "message",
      igUserId: "ig-biz-1",
      senderId: "igsid-123",
      mid: "ig-mid-1",
      text: "Oi pelo Direct",
      isEcho: false,
      timestamp: Date.now(),
    });

    expect(status).toBe("done");
    expect(calls.contactsUpsert).toHaveLength(1);
    expect(calls.conversationsUpsert).toHaveLength(1);
    expect(calls.dealsTouched).toBe(false);
    expect(mockRunAutomations).not.toHaveBeenCalled();
  });

  it("Webhooks Evolution e Instagram respondem 200 rápido e delegam processamento para after() sem tocar deals", async () => {
    const calls = createSupabaseMock({ wsId: "ws-char-hook", settings: {} });
    process.env.EVOLUTION_WEBHOOK_APIKEY = "test-evo-key";

    const evoReq = new NextRequest("http://localhost:3000/api/webhooks/evolution", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "messages.upsert",
        instance: "Inst1",
        apikey: "test-evo-key",
        data: {
          key: { id: "HOOK1", fromMe: false, remoteJid: "5511977776666@s.whatsapp.net" },
          pushName: "Joao",
          message: { conversation: "Oi" },
        },
      }),
    });

    const evoRes = await evolutionPost(evoReq);
    expect(evoRes.status).toBe(200);
    expect(await evoRes.json()).toEqual({ ok: true });
    expect(mockAfter).toHaveBeenCalledTimes(1);
    expect(calls.dealsTouched).toBe(false);

    const igReq = new NextRequest("http://localhost:3000/api/webhooks/instagram", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-hub-signature-256": "sha256=abc" },
      body: JSON.stringify({
        object: "instagram",
        entry: [
          {
            id: "ig-biz-1",
            time: 1,
            messaging: [{ sender: { id: "U1" }, recipient: { id: "ig-biz-1" }, timestamp: 1, message: { mid: "m1", text: "oi" } }],
          },
        ],
      }),
    });

    const igRes = await instagramPost(igReq);
    expect(igRes.status).toBe(200);
    expect(await igRes.json()).toEqual({ ok: true });
    expect(mockAfter).toHaveBeenCalledTimes(2);
    expect(calls.dealsTouched).toBe(false);
  });

  it("P3 OFF: WhatsApp fromMe=true grava outbound sem pausar conversa nem preencher bot_paused_until", async () => {
    const calls = createSupabaseMock({
      wsId: "ws-char-p3-wa-off",
      settings: { features: { bot_control_v2: false, optout_lgpd: false } },
      existingContact: {
        id: "contact-p3-1",
        workspace_id: "ws-char-p3-wa-off",
        phone_number: "5511988887777",
        tags: [],
        fields: {},
      },
      existingConversation: {
        id: "conv-p3-1",
        workspace_id: "ws-char-p3-wa-off",
        contact_id: "contact-p3-1",
        status: "bot",
      },
    });

    const status = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511988887777",
      jid: "5511988887777@s.whatsapp.net",
      fromMe: true,
      mid: "wa-mid-char-fromme",
      timestamp: Date.now(),
      text: "Oi pelo celular",
    });

    expect(status).toBe("done");
    expect(calls.messagesUpsert[0]).toMatchObject({ direction: "out", source: "agent", text: "Oi pelo celular" });
    expect(calls.conversationsUpdate.some((u) => u.status === "human" || "bot_paused_until" in u)).toBe(false);
  });

  it("P3 OFF: Instagram isEcho=true grava outbound sem pausar conversa", async () => {
    const calls = createSupabaseMock({
      wsId: "ws-char-p3-ig-off",
      settings: { features: { bot_control_v2: false, optout_lgpd: false } },
      existingContact: {
        id: "contact-p3-ig-1",
        workspace_id: "ws-char-p3-ig-off",
        igsid: "igsid-p3-1",
        tags: [],
        fields: {},
      },
      existingConversation: {
        id: "conv-p3-ig-1",
        workspace_id: "ws-char-p3-ig-off",
        contact_id: "contact-p3-ig-1",
        status: "bot",
      },
    });

    const status = await processEvent({
      kind: "message",
      igUserId: "ig-biz-1",
      senderId: "igsid-p3-1",
      mid: "ig-mid-char-echo",
      text: "Eco humano IG",
      isEcho: true,
      timestamp: Date.now(),
    });

    expect(status).toBe("done");
    expect(calls.messagesUpsert[0]).toMatchObject({ direction: "out", source: "agent", text: "Eco humano IG" });
    expect(calls.conversationsUpdate.some((u) => u.status === "human" || "bot_paused_until" in u)).toBe(false);
  });

  it("P3 OFF: mensagem 'SAIR' e '#off' seguem fluxo normal do bot sem opt-out LGPD ou pausa", async () => {
    const calls = createSupabaseMock({
      wsId: "ws-char-p3-opt-off",
      settings: { features: { bot_control_v2: false, optout_lgpd: false } },
      existingContact: {
        id: "contact-p3-opt",
        workspace_id: "ws-char-p3-opt-off",
        phone_number: "5511977770000",
        tags: [],
        fields: {},
      },
      existingConversation: {
        id: "conv-p3-opt",
        workspace_id: "ws-char-p3-opt-off",
        contact_id: "contact-p3-opt",
        status: "bot",
      },
    });

    const s1 = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511977770000",
      jid: "5511977770000@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-sair-off",
      timestamp: Date.now(),
      text: "SAIR",
    });
    const s2 = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511977770000",
      jid: "5511977770000@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-off-off",
      timestamp: Date.now(),
      text: "#off",
    });

    expect(s1).toBe("done");
    expect(s2).toBe("done");
    expect(findActiveAgentForChannel).toHaveBeenCalledTimes(2);
    expect(calls.privacyRequestsInsert).toHaveLength(0);
    expect(calls.contactsUpdate.some((u) => "opted_out_at" in u)).toBe(false);
    expect(calls.conversationsUpdate.some((u) => u.status === "human" || "bot_paused_until" in u)).toBe(false);
  });

  it("P3 OFF: webhook Evolution com fromMe=true continua usando after() imediato sem enqueue com delay", async () => {
    createSupabaseMock({ wsId: "ws-char-evo-fromme", settings: { features: { bot_control_v2: false } } });
    process.env.EVOLUTION_WEBHOOK_APIKEY = "test-evo-key";

    const evoReq = new NextRequest("http://localhost:3000/api/webhooks/evolution", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "messages.upsert",
        instance: "Inst1",
        apikey: "test-evo-key",
        data: {
          key: { id: "HOOK_FROMME_OFF", fromMe: true, remoteJid: "5511977776666@s.whatsapp.net" },
          message: { conversation: "Resposta celular" },
        },
      }),
    });

    const evoRes = await evolutionPost(evoReq);
    expect(evoRes.status).toBe(200);
    expect(mockAfter).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("P4 OFF: message_batching e audio_transcription desligadas respondem imediato sem enfileirar ai_reply e preservam '[áudio]'", async () => {
    vi.mocked(findActiveAgentForChannel).mockResolvedValueOnce({
      id: "agent-p4-char",
      workspace_id: "ws-char-p4-off",
      name: "Atendente",
    } as never);
    const calls = createSupabaseMock({
      wsId: "ws-char-p4-off",
      settings: { features: { message_batching: false, audio_transcription: false } },
      existingContact: { id: "c-p4-char", workspace_id: "ws-char-p4-off", phone_number: "5511977771111", tags: [], fields: {} },
      existingConversation: { id: "conv-p4-char", workspace_id: "ws-char-p4-off", contact_id: "c-p4-char", status: "bot" },
    });

    const status = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511977771111",
      jid: "5511977771111@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-p4-char-audio",
      timestamp: Date.now(),
      text: "[áudio]",
    });

    expect(status).toBe("done");
    expect(calls.messagesUpsert[0]).toMatchObject({ text: "[áudio]", direction: "in", source: "user" });
    expect(waSendText).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("P3 ON: webhook Evolution com fromMe=true agenda process_event com delay de ~6s sem after()", async () => {
    workspaceSettingsCache.clear();
    vi.mocked(ensureEvolutionAccount).mockResolvedValueOnce({
      id: "wa-1",
      workspace_id: "ws-p3-evo-fromme-on",
      phone_number_id: "evo:Inst",
      status: "active",
    });
    createSupabaseMock({ wsId: "ws-p3-evo-fromme-on", settings: { features: { bot_control_v2: true } } });
    process.env.EVOLUTION_WEBHOOK_APIKEY = "test-evo-key";
    mockEnqueue.mockResolvedValueOnce(undefined);

    const beforeMs = Date.now();
    const evoReq = new NextRequest("http://localhost:3000/api/webhooks/evolution", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "messages.upsert",
        instance: "Inst1",
        apikey: "test-evo-key",
        data: {
          key: { id: "HOOK_FROMME_ON", fromMe: true, remoteJid: "5511977776666@s.whatsapp.net" },
          message: { conversation: "Resposta celular" },
        },
      }),
    });

    const evoRes = await evolutionPost(evoReq);
    expect(evoRes.status).toBe(200);
    expect(mockAfter).not.toHaveBeenCalled();
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
    const [jobType, payload, runAt] = mockEnqueue.mock.calls[0] as [string, Record<string, unknown>, Date];
    expect(jobType).toBe("process_event");
    expect(payload).toEqual({ eventId: "we-1" });
    expect(runAt).toBeInstanceOf(Date);
    expect(runAt.getTime() - beforeMs).toBeGreaterThanOrEqual(5000);
  });
});

describe("process-event com P3 LIGADO (bot_control_v2 e optout_lgpd)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workspaceSettingsCache.clear();
    mockIgSendMessage.mockResolvedValue({ message_id: "ig-optout-mid-1" });
  });

  it("eco do bot (mid com source='bot') com fromMe=true NUNCA pausa a conversa", async () => {
    const calls = createSupabaseMock({
      wsId: "ws-p3-echo",
      settings: { features: { bot_control_v2: true } },
      existingContact: { id: "c-echo", workspace_id: "ws-p3-echo", phone_number: "5511999990001", tags: [], fields: {} },
      existingConversation: { id: "conv-echo", workspace_id: "ws-p3-echo", contact_id: "c-echo", status: "bot" },
      existingMessageByMid: { "wa-mid-bot-echo": { source: "bot" } },
    });

    const status = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999990001",
      jid: "5511999990001@s.whatsapp.net",
      fromMe: true,
      mid: "wa-mid-bot-echo",
      timestamp: Date.now(),
      text: "Olá! Sou a assistente virtual.",
    });

    expect(status).toBe("done");
    expect(calls.messagesUpsert).toHaveLength(0);
    expect(calls.conversationsUpdate.some((u) => u.status === "human" || "bot_paused_until" in u)).toBe(false);
  });

  it("intervenção humana pelo aparelho (fromMe=true com mid novo) pausa conversa por bot_pause_hours", async () => {
    const beforeMs = Date.now();
    const calls = createSupabaseMock({
      wsId: "ws-p3-human-phone",
      settings: { features: { bot_control_v2: true }, feature_config: { bot_pause_hours: 6 } },
      existingContact: { id: "c-hp", workspace_id: "ws-p3-human-phone", phone_number: "5511999990002", tags: [], fields: {} },
      existingConversation: { id: "conv-hp", workspace_id: "ws-p3-human-phone", contact_id: "c-hp", status: "bot" },
    });

    const status = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999990002",
      jid: "5511999990002@s.whatsapp.net",
      fromMe: true,
      mid: "wa-mid-human-phone",
      timestamp: Date.now(),
      text: "Oi! Aqui é o consultor pelo celular.",
    });

    expect(status).toBe("done");
    expect(calls.messagesUpsert[0]).toMatchObject({ direction: "out", source: "agent" });
    const pausePatch = calls.conversationsUpdate.find((u) => u.status === "human");
    expect(pausePatch).toBeDefined();
    const untilMs = Date.parse(String(pausePatch?.bot_paused_until));
    expect(untilMs - beforeMs).toBeGreaterThanOrEqual(5.9 * 3600_000);
    expect(untilMs - beforeMs).toBeLessThanOrEqual(6.1 * 3600_000);
  });

  it("mensagem inbound durante pausa ativa mantém o bot silencioso; após expiração, auto-retoma", async () => {
    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    createSupabaseMock({
      wsId: "ws-p3-paused",
      settings: { features: { bot_control_v2: true } },
      existingContact: { id: "c-p", workspace_id: "ws-p3-paused", phone_number: "5511999990003", tags: [], fields: {} },
      existingConversation: {
        id: "conv-p",
        workspace_id: "ws-p3-paused",
        contact_id: "c-p",
        status: "human",
        bot_paused_until: futureIso,
      },
    });

    const pausedRes = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999990003",
      jid: "5511999990003@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-during-pause",
      timestamp: Date.now(),
      text: "Ainda estou aguardando",
    });
    expect(pausedRes).toBe("done");
    expect(findActiveAgentForChannel).not.toHaveBeenCalled();

    // Agora com bot_paused_until expirado no passado: auto-retoma
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const expiredCalls = createSupabaseMock({
      wsId: "ws-p3-expired",
      settings: { features: { bot_control_v2: true } },
      existingContact: { id: "c-exp", workspace_id: "ws-p3-expired", phone_number: "5511999990004", tags: [], fields: {} },
      existingConversation: {
        id: "conv-exp",
        workspace_id: "ws-p3-expired",
        contact_id: "c-exp",
        status: "human",
        bot_paused_until: pastIso,
      },
    });

    const resumedRes = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999990004",
      jid: "5511999990004@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-after-pause",
      timestamp: Date.now(),
      text: "Voltei",
    });
    expect(resumedRes).toBe("done");
    expect(expiredCalls.conversationsUpdate).toContainEqual({ status: "bot", bot_paused_until: null });
    expect(findActiveAgentForChannel).toHaveBeenCalledTimes(1);
  });

  it("comandos #off e #on pelo aparelho pausam indefinidamente e reativam (bloqueando #on se opted_out)", async () => {
    const callsOff = createSupabaseMock({
      wsId: "ws-p3-cmd-off",
      settings: { features: { bot_control_v2: true } },
      existingContact: { id: "c-cmd", workspace_id: "ws-p3-cmd-off", phone_number: "5511999990005", tags: [], fields: {} },
      existingConversation: { id: "conv-cmd", workspace_id: "ws-p3-cmd-off", contact_id: "c-cmd", status: "bot" },
    });

    await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999990005",
      jid: "5511999990005@s.whatsapp.net",
      fromMe: true,
      mid: "wa-mid-cmd-off",
      timestamp: Date.now(),
      text: "#off",
    });
    expect(callsOff.conversationsUpdate).toContainEqual({ status: "human", bot_paused_until: null });

    const callsOn = createSupabaseMock({
      wsId: "ws-p3-cmd-on",
      settings: { features: { bot_control_v2: true, optout_lgpd: true } },
      existingContact: { id: "c-cmd", workspace_id: "ws-p3-cmd-on", phone_number: "5511999990005", tags: [], fields: {} },
      existingConversation: { id: "conv-cmd", workspace_id: "ws-p3-cmd-on", contact_id: "c-cmd", status: "human", bot_paused_until: null },
    });

    await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999990005",
      jid: "5511999990005@s.whatsapp.net",
      fromMe: true,
      mid: "wa-mid-cmd-on",
      timestamp: Date.now(),
      text: "#on",
    });
    expect(callsOn.conversationsUpdate).toContainEqual({ status: "bot", bot_paused_until: null });

    // Contato com opt-out LGPD não pode ser reativado por #on
    const callsOptBlocked = createSupabaseMock({
      wsId: "ws-p3-cmd-on-opt",
      settings: { features: { bot_control_v2: true, optout_lgpd: true } },
      existingContact: {
        id: "c-opt-cmd",
        workspace_id: "ws-p3-cmd-on-opt",
        phone_number: "5511999990006",
        opted_out_at: "2026-12-14T10:00:00.000Z",
        tags: [],
        fields: {},
      },
      existingConversation: { id: "conv-opt-cmd", workspace_id: "ws-p3-cmd-on-opt", contact_id: "c-opt-cmd", status: "human" },
    });
    await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999990006",
      jid: "5511999990006@s.whatsapp.net",
      fromMe: true,
      mid: "wa-mid-cmd-on-opt",
      timestamp: Date.now(),
      text: "#on",
    });
    expect(callsOptBlocked.conversationsUpdate.some((u) => u.status === "bot")).toBe(false);
  });

  it("Instagram isEcho=true pausa conversa como humano e ignora eco do bot", async () => {
    const callsHuman = createSupabaseMock({
      wsId: "ws-p3-ig-human",
      settings: { features: { bot_control_v2: true } },
      existingContact: { id: "c-ig-h", workspace_id: "ws-p3-ig-human", igsid: "ig-h-1", tags: [], fields: {} },
      existingConversation: { id: "conv-ig-h", workspace_id: "ws-p3-ig-human", contact_id: "c-ig-h", status: "bot" },
    });
    await processEvent({
      kind: "message",
      igUserId: "ig-biz-1",
      senderId: "ig-h-1",
      mid: "ig-mid-human-app",
      text: "Oi pelo app IG",
      isEcho: true,
      timestamp: Date.now(),
    });
    expect(callsHuman.conversationsUpdate.some((u) => u.status === "human" && Boolean(u.bot_paused_until))).toBe(true);

    const callsBotEcho = createSupabaseMock({
      wsId: "ws-p3-ig-bot",
      settings: { features: { bot_control_v2: true } },
      existingContact: { id: "c-ig-b", workspace_id: "ws-p3-ig-bot", igsid: "ig-b-1", tags: [], fields: {} },
      existingConversation: { id: "conv-ig-b", workspace_id: "ws-p3-ig-bot", contact_id: "c-ig-b", status: "bot" },
      existingMessageByMid: { "ig-mid-bot-echo": { source: "bot" } },
    });
    await processEvent({
      kind: "message",
      igUserId: "ig-biz-1",
      senderId: "ig-b-1",
      mid: "ig-mid-bot-echo",
      text: "Resposta automática",
      isEcho: true,
      timestamp: Date.now(),
    });
    expect(callsBotEcho.conversationsUpdate.some((u) => u.status === "human")).toBe(false);
  });

  it("Opt-out LGPD: grava opted_out_at, privacy_requests, cancela jobs, envia 1 confirmação e não dá falso positivo", async () => {
    const calls = createSupabaseMock({
      wsId: "ws-p3-optout",
      settings: { features: { optout_lgpd: true, bot_control_v2: true } },
      existingContact: {
        id: "c-opt-1",
        workspace_id: "ws-p3-optout",
        phone_number: "5511988881111",
        name: "Ana Teste",
        tags: [],
        fields: {},
      },
      existingConversation: { id: "conv-opt-1", workspace_id: "ws-p3-optout", contact_id: "c-opt-1", status: "bot" },
    });

    const status = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511988881111",
      jid: "5511988881111@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-sair",
      timestamp: Date.now(),
      text: "SAIR",
    });

    expect(status).toBe("done");
    expect(
      calls.contactsUpdate.some(
        (u) =>
          typeof u.opted_out_at === "string" &&
          u.consent_whatsapp === false &&
          u.consent_marketing === false,
      ),
    ).toBe(true);
    expect(calls.conversationsUpdate).toContainEqual({ status: "human", bot_paused_until: null });
    expect(calls.privacyRequestsInsert[0]).toMatchObject({
      workspace_id: "ws-p3-optout",
      contact_id: "c-opt-1",
      type: "revoke_consent",
      status: "done",
    });
    expect(calls.flowSessionsCancelled).toBe(true);
    expect(calls.jobsCancelled).toBe(true);
    expect(waSendText).toHaveBeenCalledTimes(1);
    expect(recordOutbound).toHaveBeenCalledTimes(1);
    expect(findActiveAgentForChannel).not.toHaveBeenCalled();

    // Falso positivo não dispara opt-out
    vi.clearAllMocks();
    const callsFp = createSupabaseMock({
      wsId: "ws-p3-optout-fp",
      settings: { features: { optout_lgpd: true } },
      existingContact: { id: "c-fp", workspace_id: "ws-p3-optout-fp", phone_number: "5511988882222", tags: [], fields: {} },
      existingConversation: { id: "conv-fp", workspace_id: "ws-p3-optout-fp", contact_id: "c-fp", status: "bot" },
    });
    await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511988882222",
      jid: "5511988882222@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-fp",
      timestamp: Date.now(),
      text: "quero sair do aluguel atual",
    });
    expect(callsFp.privacyRequestsInsert).toHaveLength(0);
    expect(findActiveAgentForChannel).toHaveBeenCalledTimes(1);
  });

  it("Opt-out LGPD: contato já descadastrado que escreve de novo (mesmo em conversa closed) fica human sem 2ª confirmação", async () => {
    const calls = createSupabaseMock({
      wsId: "ws-p3-optout-again",
      settings: { features: { optout_lgpd: true, bot_control_v2: true } },
      existingContact: {
        id: "c-opt-again",
        workspace_id: "ws-p3-optout-again",
        phone_number: "5511988883333",
        opted_out_at: "2026-12-10T10:00:00.000Z",
        tags: [],
        fields: {},
      },
      existingConversation: {
        id: "conv-opt-again",
        workspace_id: "ws-p3-optout-again",
        contact_id: "c-opt-again",
        status: "closed",
      },
    });

    await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511988883333",
      jid: "5511988883333@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-opt-again",
      timestamp: Date.now(),
      text: "Oi, queria falar com um atendente",
    });

    expect(calls.conversationsUpdate.some((u) => u.status === "bot")).toBe(false);
    expect(calls.conversationsUpdate).toContainEqual({ status: "human", bot_paused_until: null });
    expect(waSendText).not.toHaveBeenCalled();
    expect(calls.privacyRequestsInsert).toHaveLength(0);
    expect(findActiveAgentForChannel).not.toHaveBeenCalled();
  });

  it("Resiliência pré-migration 0026 e isolamento multi-tenant (ws-a vs ws-b)", async () => {
    const callsFallback = createSupabaseMock({
      wsId: "ws-a-fallback",
      settings: { features: { bot_control_v2: true } },
      existingContact: { id: "c-fb", workspace_id: "ws-a-fallback", phone_number: "5511988884444", tags: [], fields: {} },
      existingConversation: { id: "conv-fb", workspace_id: "ws-a-fallback", contact_id: "c-fb", status: "bot" },
      simulateMissingP3Columns: true,
    });

    const resA = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511988884444",
      jid: "5511988884444@s.whatsapp.net",
      fromMe: true,
      mid: "wa-mid-fb",
      timestamp: Date.now(),
      text: "Oi",
    });
    expect(resA).toBe("done");
    expect(callsFallback.conversationsUpdate).toContainEqual({ status: "human" });

    // ws-b com flag desligada não pausa
    const callsWsB = createSupabaseMock({
      wsId: "ws-b-off",
      settings: { features: { bot_control_v2: false } },
      existingContact: { id: "c-b", workspace_id: "ws-b-off", phone_number: "5511988885555", tags: [], fields: {} },
      existingConversation: { id: "conv-b", workspace_id: "ws-b-off", contact_id: "c-b", status: "bot" },
    });
    await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511988885555",
      jid: "5511988885555@s.whatsapp.net",
      fromMe: true,
      mid: "wa-mid-wsb",
      timestamp: Date.now(),
      text: "Oi ws-b",
    });
    expect(callsWsB.conversationsUpdate.some((u) => u.status === "human")).toBe(false);
  });
});

describe("process-event com auto_deal_from_conversation LIGADA (P2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnsureAutoDeal.mockResolvedValue({ created: true, dealId: "deal-1" });
    mockRunAutomations.mockResolvedValue(undefined);
  });

  it("WhatsApp contato novo: grava origin='whatsapp' e dispara contact_created + ensureAutoDealForContact", async () => {
    const calls = createSupabaseMock({
      wsId: "ws-p2-wa-on",
      settings: { features: { auto_deal_from_conversation: true } },
    });

    const status = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511966665555",
      jid: "5511966665555@s.whatsapp.net",
      fromMe: false,
      name: "Carlos Lead",
      mid: "wa-mid-p2-1",
      timestamp: Date.now(),
      text: "Tenho interesse",
    });

    expect(status).toBe("done");
    expect(calls.contactsInsert[0]).toMatchObject({ origin: "whatsapp", channel: "whatsapp" });
    expect(mockRunAutomations).toHaveBeenCalledTimes(1);
    expect(mockRunAutomations).toHaveBeenCalledWith(
      "ws-p2-wa-on",
      "contact_created",
      expect.objectContaining({ id: "contact-new-1" }),
      { entityType: "contact", entityId: "contact-new-1" },
    );
    expect(mockEnsureAutoDeal).toHaveBeenCalledTimes(1);
    expect(mockEnsureAutoDeal).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-p2-wa-on",
        contactId: "contact-new-1",
        conversationId: "conv-new-1",
        channel: "whatsapp",
        area: "commercial",
        contactName: "Carlos Lead",
      }),
    );
    expect(mockRefreshLeadScore).toHaveBeenCalledWith("ws-p2-wa-on", "contact-new-1");
  });

  it("WhatsApp contato já existente: NÃO dispara contact_created, mas chama ensureAutoDealForContact e refreshContactLeadScore", async () => {
    createSupabaseMock({
      wsId: "ws-p2-wa-existing",
      settings: { features: { auto_deal_from_conversation: true } },
      existingContact: {
        id: "contact-old-1",
        workspace_id: "ws-p2-wa-existing",
        phone_number: "5511966665555",
        name: "Contato Antigo",
        tags: [],
        fields: {},
      },
      existingConversation: {
        id: "conv-old-1",
        workspace_id: "ws-p2-wa-existing",
        contact_id: "contact-old-1",
        status: "bot",
      },
    });

    const status = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511966665555",
      jid: "5511966665555@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-p2-2",
      timestamp: Date.now(),
      text: "Segunda mensagem",
    });

    expect(status).toBe("done");
    expect(mockRunAutomations).not.toHaveBeenCalled();
    expect(mockEnsureAutoDeal).toHaveBeenCalledTimes(1);
    expect(mockEnsureAutoDeal).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-p2-wa-existing",
        contactId: "contact-old-1",
        conversationId: "conv-old-1",
        channel: "whatsapp",
      }),
    );
    expect(mockRefreshLeadScore).toHaveBeenCalledWith("ws-p2-wa-existing", "contact-old-1");
  });

  it("Instagram contato novo (DM): grava origin='instagram' e dispara contact_created + ensureAutoDealForContact", async () => {
    const calls = createSupabaseMock({
      wsId: "ws-p2-ig-on",
      settings: { features: { auto_deal_from_conversation: true } },
    });

    const status = await processEvent({
      kind: "message",
      igUserId: "ig-biz-1",
      senderId: "igsid-p2-1",
      mid: "ig-mid-p2-1",
      text: "Olá Instagram",
      isEcho: false,
      timestamp: Date.now(),
    });

    expect(status).toBe("done");
    expect(calls.contactsUpsert[0]).toMatchObject({ origin: "instagram" });
    expect(mockRunAutomations).toHaveBeenCalledTimes(1);
    expect(mockEnsureAutoDeal).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-p2-ig-on",
        contactId: "contact-ig-1",
        conversationId: "conv-ig-1",
        channel: "instagram",
      }),
    );
    expect(mockRefreshLeadScore).toHaveBeenCalledWith("ws-p2-ig-on", "contact-ig-1");
  });

  it("falha em ensureAutoDealForContact é isolada e não derruba processWaEvent", async () => {
    createSupabaseMock({
      wsId: "ws-p2-err",
      settings: { features: { auto_deal_from_conversation: true } },
    });
    mockEnsureAutoDeal.mockRejectedValueOnce(new Error("boom"));

    const status = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511955554444",
      jid: "5511955554444@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-p2-err",
      timestamp: Date.now(),
      text: "Oi",
    });

    expect(status).toBe("done");
  });
});

describe("process-event com P4 LIGADO (message_batching e audio_transcription)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workspaceSettingsCache.clear();
  });

  it("message_batching=true enfileira ai_reply deduplicado sem responder na hora; fallback imediato se fila falhar", async () => {
    vi.mocked(findActiveAgentForChannel).mockResolvedValue({
      id: "agent-p4",
      workspace_id: "ws-p4-batch",
      name: "Atendente",
    } as never);

    const callsOk = createSupabaseMock({
      wsId: "ws-p4-batch",
      settings: {
        features: { message_batching: true },
        feature_config: { message_batching_delay_sec: 8, message_batching_max_sec: 30 },
      },
      existingContact: { id: "c-p4-1", workspace_id: "ws-p4-batch", phone_number: "5511999997001", tags: [], fields: {} },
      existingConversation: { id: "conv-p4-1", workspace_id: "ws-p4-batch", contact_id: "c-p4-1", status: "bot" },
    });

    const st1 = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999997001",
      jid: "5511999997001@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-p4-b1",
      timestamp: Date.now(),
      text: "Oi, queria saber dos imóveis",
    });

    expect(st1).toBe("done");
    expect(callsOk.jobsInsert).toHaveLength(1);
    expect(callsOk.jobsInsert[0]).toMatchObject({
      type: "ai_reply",
      dedupe_key: "ai_reply:conv-p4-1",
    });
    expect(waSendText).not.toHaveBeenCalled();

    // Falha ao enfileirar -> fallback imediato garante que o lead receba resposta
    createSupabaseMock({
      wsId: "ws-p4-batch-fb",
      settings: { features: { message_batching: true } },
      existingContact: { id: "c-p4-2", workspace_id: "ws-p4-batch-fb", phone_number: "5511999997002", tags: [], fields: {} },
      existingConversation: { id: "conv-p4-2", workspace_id: "ws-p4-batch-fb", contact_id: "c-p4-2", status: "bot" },
      failJobsInsert: true,
    });

    const stFb = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999997002",
      jid: "5511999997002@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-p4-fb",
      timestamp: Date.now(),
      text: "Tem alguém aí?",
    });

    expect(stFb).toBe("done");
    expect(waSendText).toHaveBeenCalledTimes(1);
  });

  it("audio_transcription=true baixa áudio da Evolution, transcreve, atualiza mensagem e envia fallback amigável se falhar", async () => {
    vi.mocked(findActiveAgentForChannel).mockResolvedValue({
      id: "agent-p4-aud",
      workspace_id: "ws-p4-audio",
      name: "Atendente",
    } as never);
    mockFetchEvoMedia.mockResolvedValueOnce({ base64: "AAAA", mimetype: "audio/ogg" });
    mockTranscribeAudio.mockResolvedValueOnce({
      ok: true,
      text: "Quero agendar uma visita amanhã",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
    });

    const calls = createSupabaseMock({
      wsId: "ws-p4-audio",
      settings: {
        features: { audio_transcription: true, message_batching: false },
        feature_config: { transcription_provider: "gemini" },
      },
      existingContact: { id: "c-p4-aud", workspace_id: "ws-p4-audio", phone_number: "5511999997003", tags: [], fields: {} },
      existingConversation: { id: "conv-p4-aud", workspace_id: "ws-p4-audio", contact_id: "c-p4-aud", status: "bot" },
    });

    const st = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999997003",
      jid: "5511999997003@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-p4-aud-ok",
      timestamp: Date.now(),
      text: "[áudio]",
      mediaType: "audio",
      audioMimeType: "audio/ogg",
      waMessageKey: { id: "wa-mid-p4-aud-ok", remoteJid: "5511999997003@s.whatsapp.net", fromMe: false },
    });

    expect(st).toBe("done");
    expect(mockFetchEvoMedia).toHaveBeenCalledTimes(1);
    expect(mockTranscribeAudio).toHaveBeenCalledTimes(1);
    expect(calls.messagesUpdate[0]).toMatchObject({
      text: "Quero agendar uma visita amanhã",
    });
    expect(waSendText).toHaveBeenCalledTimes(1);

    // Falha no download/transcrição -> pede amigavelmente para enviar por texto
    vi.clearAllMocks();
    mockFetchEvoMedia.mockResolvedValueOnce(null);
    createSupabaseMock({
      wsId: "ws-p4-audio-fail",
      settings: { features: { audio_transcription: true } },
      existingContact: { id: "c-p4-aud-f", workspace_id: "ws-p4-audio-fail", phone_number: "5511999997004", tags: [], fields: {} },
      existingConversation: { id: "conv-p4-aud-f", workspace_id: "ws-p4-audio-fail", contact_id: "c-p4-aud-f", status: "bot" },
    });

    const stFail = await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999997004",
      jid: "5511999997004@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-p4-aud-fail",
      timestamp: Date.now(),
      text: "[áudio]",
      mediaType: "audio",
      waMessageKey: { id: "wa-mid-p4-aud-fail", remoteJid: "5511999997004@s.whatsapp.net", fromMe: false },
    });

    expect(stFail).toBe("done");
    expect(waSendText).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining("enviar por texto"),
    );
  });

  it("isolamento multi-tenant P4: ws-a com message_batching=true enfileira e ws-b com flag=false responde imediato", async () => {
    vi.mocked(findActiveAgentForChannel).mockResolvedValue({
      id: "agent-mt",
      workspace_id: "ws-mt",
      name: "Atendente",
    } as never);

    const callsA = createSupabaseMock({
      wsId: "ws-a-p4",
      settings: { features: { message_batching: true } },
      existingContact: { id: "c-a", workspace_id: "ws-a-p4", phone_number: "5511999997005", tags: [], fields: {} },
      existingConversation: { id: "conv-a", workspace_id: "ws-a-p4", contact_id: "c-a", status: "bot" },
    });
    await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999997005",
      jid: "5511999997005@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-wsa-p4",
      timestamp: Date.now(),
      text: "Oi ws-a",
    });
    expect(callsA.jobsInsert).toHaveLength(1);
    expect(waSendText).not.toHaveBeenCalled();

    const callsB = createSupabaseMock({
      wsId: "ws-b-p4",
      settings: { features: { message_batching: false } },
      existingContact: { id: "c-b", workspace_id: "ws-b-p4", phone_number: "5511999997006", tags: [], fields: {} },
      existingConversation: { id: "conv-b", workspace_id: "ws-b-p4", contact_id: "c-b", status: "bot" },
    });
    await processWaEvent({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:Inst1",
      from: "5511999997006",
      jid: "5511999997006@s.whatsapp.net",
      fromMe: false,
      mid: "wa-mid-wsb-p4",
      timestamp: Date.now(),
      text: "Oi ws-b",
    });
    expect(callsB.jobsInsert).toHaveLength(0);
    expect(waSendText).toHaveBeenCalledTimes(1);
  });

  it("P5 OFF: Instagram DM aberta com instagram_ai_agent desligada não chama LLM nem sendMessage", async () => {
    createSupabaseMock({
      wsId: "ws-char-p5-ig-off",
      settings: { features: { instagram_ai_agent: false } },
      existingContact: {
        id: "c-p5-char",
        workspace_id: "ws-char-p5-ig-off",
        igsid: "ig-p5-char",
        window_expires_at: new Date(Date.now() + 3600_000).toISOString(),
        tags: [],
        fields: {},
      },
      existingConversation: {
        id: "conv-p5-char",
        workspace_id: "ws-char-p5-ig-off",
        contact_id: "c-p5-char",
        status: "bot",
      },
    });

    const status = await processEvent({
      kind: "message",
      igUserId: "ig-biz-1",
      senderId: "ig-p5-char",
      mid: "ig-mid-p5-char-off",
      text: "Oi, tem loja para alugar?",
      isEcho: false,
      timestamp: Date.now(),
    });

    expect(status).toBe("done");
    expect(mockGenerateReply).not.toHaveBeenCalled();
    expect(mockIgSendMessage).not.toHaveBeenCalled();
  });
});

describe("process-event com P5 LIGADO (instagram_ai_agent)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workspaceSettingsCache.clear();
    mockGenerateReply.mockResolvedValue("Olá! Posso te ajudar por aqui no Direct.");
    mockIgSendMessage.mockResolvedValue({ message_id: "ig-sent-p5-1" });
  });

  it("fluxo/gatilho default_reply tem prioridade ESTRITA sobre o agente de IA do Instagram", async () => {
    vi.mocked(loadFlow).mockResolvedValueOnce({ id: "flow-def", workspace_id: "ws-p5-prio", status: "published" } as never);
    vi.mocked(runSession).mockResolvedValueOnce(true);
    createSupabaseMock({
      wsId: "ws-p5-prio",
      settings: { features: { instagram_ai_agent: true } },
      triggers: [
        { id: "tr-def", flow_id: "flow-def", type: "default_reply", config: { cooldownHours: 0 }, priority: 1 },
      ],
      existingContact: {
        id: "c-p5-prio",
        workspace_id: "ws-p5-prio",
        igsid: "ig-p5-prio",
        window_expires_at: new Date(Date.now() + 3600_000).toISOString(),
        tags: [],
        fields: {},
      },
      existingConversation: { id: "conv-p5-prio", workspace_id: "ws-p5-prio", contact_id: "c-p5-prio", status: "bot" },
    });

    const st = await processEvent({
      kind: "message",
      igUserId: "ig-biz-1",
      senderId: "ig-p5-prio",
      mid: "ig-mid-p5-prio",
      text: "Oi",
      isEcho: false,
      timestamp: Date.now(),
    });

    expect(st).toBe("done");
    expect(runSession).toHaveBeenCalledTimes(1);
    expect(mockGenerateReply).not.toHaveBeenCalled();
    expect(mockIgSendMessage).not.toHaveBeenCalled();
  });

  it("DM aberta com instagram_ai_agent=true responde usando agente do canal instagram e comentários ficam intocados", async () => {
    vi.mocked(findActiveAgentForChannel).mockResolvedValueOnce({
      id: "ag-ig-1",
      workspace_id: "ws-p5-on",
      name: "Assistente IG",
    } as never);
    createSupabaseMock({
      wsId: "ws-p5-on",
      settings: { features: { instagram_ai_agent: true } },
      existingContact: {
        id: "c-p5-on",
        workspace_id: "ws-p5-on",
        igsid: "ig-p5-on",
        window_expires_at: new Date(Date.now() + 3600_000).toISOString(),
        tags: [],
        fields: {},
      },
      existingConversation: { id: "conv-p5-on", workspace_id: "ws-p5-on", contact_id: "c-p5-on", status: "bot" },
    });

    const st = await processEvent({
      kind: "message",
      igUserId: "ig-biz-1",
      senderId: "ig-p5-on",
      mid: "ig-mid-p5-on",
      text: "Vocês atendem sábado?",
      isEcho: false,
      timestamp: Date.now(),
    });

    expect(st).toBe("done");
    expect(findActiveAgentForChannel).toHaveBeenCalledWith(
      "ws-p5-on",
      "instagram",
      expect.any(Object),
    );
    expect(mockGenerateReply).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "instagram", source: "instagram_agent" }),
    );
    expect(mockIgSendMessage).toHaveBeenCalledTimes(1);

    // Comentário continua usando handleComment sem chamar LLM
    vi.clearAllMocks();
    vi.mocked(loadFlow).mockResolvedValueOnce({ id: "flow-cmt", workspace_id: "ws-p5-cmt", status: "published" } as never);
    vi.mocked(runSession).mockResolvedValueOnce(true);
    createSupabaseMock({
      wsId: "ws-p5-cmt",
      settings: { features: { instagram_ai_agent: true } },
      triggers: [
        { id: "tr-cmt", flow_id: "flow-cmt", type: "comment_keyword", config: { keywords: ["eu quero"], publicReplies: ["Enviado!"] }, priority: 1 },
      ],
      existingContact: { id: "c-p5-cmt", workspace_id: "ws-p5-cmt", igsid: "ig-p5-cmt", tags: [], fields: {} },
      existingConversation: { id: "conv-p5-cmt", workspace_id: "ws-p5-cmt", contact_id: "c-p5-cmt", status: "bot" },
    });

    await processEvent({
      kind: "comment",
      igUserId: "ig-biz-1",
      commentId: "cmt-1",
      text: "Eu quero!",
      fromId: "ig-p5-cmt",
      fromUsername: "lead_cmt",
      timestamp: Date.now(),
    });

    expect(publicReply).toHaveBeenCalledTimes(1);
    expect(mockGenerateReply).not.toHaveBeenCalled();
  });

  it("instagram_ai_agent + message_batching enfileira ai_reply com channel='instagram' e respeita isolamento ws-a vs ws-b", async () => {
    vi.mocked(findActiveAgentForChannel).mockResolvedValue({
      id: "ag-ig-b",
      workspace_id: "ws-p5-batch",
      name: "Assistente IG",
    } as never);
    const callsBatch = createSupabaseMock({
      wsId: "ws-p5-batch",
      settings: { features: { instagram_ai_agent: true, message_batching: true } },
      existingContact: {
        id: "c-p5-b",
        workspace_id: "ws-p5-batch",
        igsid: "ig-p5-b",
        window_expires_at: new Date(Date.now() + 3600_000).toISOString(),
        tags: [],
        fields: {},
      },
      existingConversation: { id: "conv-p5-b", workspace_id: "ws-p5-batch", contact_id: "c-p5-b", status: "bot" },
    });

    await processEvent({
      kind: "message",
      igUserId: "ig-biz-1",
      senderId: "ig-p5-b",
      mid: "ig-mid-p5-b1",
      text: "Oi",
      isEcho: false,
      timestamp: Date.now(),
    });

    expect(callsBatch.jobsInsert).toHaveLength(1);
    expect(callsBatch.jobsInsert[0]).toMatchObject({
      type: "ai_reply",
      dedupe_key: "ai_reply:conv-p5-b",
      payload: expect.objectContaining({ channel: "instagram" }),
    });
    expect(mockGenerateReply).not.toHaveBeenCalled();

    // ws-b com flag desligada não chama LLM
    createSupabaseMock({
      wsId: "ws-p5-off-b",
      settings: { features: { instagram_ai_agent: false } },
      existingContact: {
        id: "c-p5-off-b",
        workspace_id: "ws-p5-off-b",
        igsid: "ig-p5-off-b",
        window_expires_at: new Date(Date.now() + 3600_000).toISOString(),
        tags: [],
        fields: {},
      },
      existingConversation: { id: "conv-p5-off-b", workspace_id: "ws-p5-off-b", contact_id: "c-p5-off-b", status: "bot" },
    });
    await processEvent({
      kind: "message",
      igUserId: "ig-biz-1",
      senderId: "ig-p5-off-b",
      mid: "ig-mid-p5-off-b",
      text: "Oi ws-b",
      isEcho: false,
      timestamp: Date.now(),
    });
    expect(mockGenerateReply).not.toHaveBeenCalled();
  });
});
