import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockRunAutomations = vi.fn();
const mockEnsureAutoDeal = vi.fn();
const mockAfter = vi.fn();
const mockEnqueue = vi.fn();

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
}));

vi.mock("@/lib/whatsapp/api", () => ({
  markWaRead: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/whatsapp/evolution", () => ({
  DEFAULT_EVOLUTION_API_KEY: "test-evo-key",
  markEvolutionRead: vi.fn().mockResolvedValue(undefined),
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
  generateReply: vi.fn().mockResolvedValue("Resposta IA"),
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

vi.mock("@/lib/runtime/jobs", () => ({
  enqueue: (...args: unknown[]) => mockEnqueue(...args),
}));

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
  privacyRequestsInsert: Record<string, unknown>[];
  dealsTouched: boolean;
}

function createSupabaseMock(opts: {
  wsId: string;
  settings: Record<string, unknown>;
  existingContact?: Record<string, unknown> | null;
  existingConversation?: Record<string, unknown> | null;
}) {
  const calls: TableCalls = {
    contactsInsert: [],
    contactsUpsert: [],
    contactsUpdate: [],
    conversationsInsert: [],
    conversationsUpsert: [],
    conversationsUpdate: [],
    messagesUpsert: [],
    privacyRequestsInsert: [],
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
            eq: async () => ({ error: null }),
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
            eq: async () => ({ error: null }),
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
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: null, error: null }),
        upsert: (payload: Record<string, unknown>) => {
          calls.messagesUpsert.push(payload);
          return {
            select: async () => ({ data: [{ id: "msg-1" }], error: null }),
          };
        },
      };
      return chain;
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
        then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      return chain;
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
  });

  it("WhatsApp contato já existente: NÃO dispara contact_created nem ensureAutoDealForContact", async () => {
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
    expect(mockEnsureAutoDeal).not.toHaveBeenCalled();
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
