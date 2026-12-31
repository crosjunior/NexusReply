import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const mockAdminFrom = vi.fn();
const mockAdminRpc = vi.fn();
const mockUserFrom = vi.fn();
const mockWaSendText = vi.fn().mockResolvedValue("wa-mid-agent-1");
const mockIgSendMessage = vi.fn().mockResolvedValue({ message_id: "ig-mid-agent-1" });
const mockRecordOutbound = vi.fn().mockResolvedValue(undefined);
const mockExecuteEffects = vi.fn().mockResolvedValue({ aborted: false, deferred: false });
const mockRunSession = vi.fn().mockResolvedValue(false);
const mockLoadFlow = vi.fn().mockResolvedValue({ id: "flow-1", workspace_id: "ws-1", status: "published" });

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: (...args: unknown[]) => mockAdminFrom(...args),
    rpc: (...args: unknown[]) => mockAdminRpc(...args),
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  requireSession: vi.fn().mockResolvedValue({
    supabase: { from: (...args: unknown[]) => mockUserFrom(...args) },
    workspaceId: "ws-1",
    workspace: { isUnlimited: true, isTrialExpired: false },
  }),
}));

vi.mock("@/lib/crm/context", () => ({
  getCrmContext: vi.fn().mockResolvedValue({ can: () => true }),
  assertCan: vi.fn(),
}));

vi.mock("@/lib/crm/audit", () => ({
  logAudit: vi.fn(),
  notify: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/crypto", () => ({
  decrypt: (v: string) => v,
  encrypt: (v: string) => v,
}));

vi.mock("@/lib/runtime/wa-send", () => ({
  waSendText: (...args: unknown[]) => mockWaSendText(...args),
}));

vi.mock("@/lib/instagram/api", () => ({
  sendMessage: (...args: unknown[]) => mockIgSendMessage(...args),
  IgApiError: class extends Error {},
  getAccountMedia: vi.fn(),
  getMe: vi.fn(),
}));

vi.mock("@/lib/whatsapp/api", () => ({
  getWaPhoneNumberDetails: vi.fn(),
  sendWaText: vi.fn(),
  WaApiError: class extends Error {},
}));

vi.mock("@/lib/whatsapp/evolution", () => ({
  EvolutionApiError: class extends Error {},
}));

vi.mock("@/lib/runtime/effects", () => ({
  recordOutbound: (...args: unknown[]) => mockRecordOutbound(...args),
  executeEffects: (...args: unknown[]) => mockExecuteEffects(...args),
}));

vi.mock("@/lib/runtime/sessions", () => ({
  contextFor: (account: unknown, contact: unknown, conversation: unknown, channel = "whatsapp") => ({
    channel,
    account,
    token: "tok",
    contact,
    conversation,
  }),
  loadFlow: (...args: unknown[]) => mockLoadFlow(...args),
  runSession: (...args: unknown[]) => mockRunSession(...args),
}));

vi.mock("@/app/app/settings/evolution-actions", () => ({
  checkDuplicateWhatsAppPhone: vi.fn(),
}));

import { workspaceSettingsCache } from "@/lib/cache/server-ttl";
import { sendAgentMessage } from "@/app/app/actions";
import { resumeExpiredBotPauses, runJob } from "./worker";
import { runAutomations } from "../crm/automation-runner";

describe("P3 Inbox actions, worker e automações", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workspaceSettingsCache.clear();
  });

  it("sendAgentMessage: intercepta #off e #on localmente sem chamar WA/IG e renova pausa em envio humano", async () => {
    const convUpdates: Record<string, unknown>[] = [];
    const insertedMsgs: Record<string, unknown>[] = [];
    let contactOptedOutAt: string | null = null;

    mockUserFrom.mockImplementation(() => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        single: async () => ({
          data: {
            id: "conv-1",
            workspace_id: "ws-inbox-1",
            contact_id: "contact-1",
            status: "bot",
            channel: "whatsapp",
            wa_account_id: "wa-1",
            ig_account_id: null,
            contacts: {
              id: "contact-1",
              channel: "whatsapp",
              phone_number: "5511999998888",
              wa_jid: "5511999998888@s.whatsapp.net",
              window_expires_at: null,
              last_interaction_at: null,
              wa_account_id: "wa-1",
            },
          },
          error: null,
        }),
      };
      return chain;
    });

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "workspaces") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({
            data: { settings: { features: { bot_control_v2: true, optout_lgpd: true }, feature_config: { bot_pause_hours: 8 } } },
            error: null,
          }),
        };
        return chain;
      }
      if (table === "conversations") {
        return {
          update: (payload: Record<string, unknown>) => {
            convUpdates.push(payload);
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      if (table === "messages") {
        return {
          insert: async (payload: Record<string, unknown>) => {
            insertedMsgs.push(payload);
            return { error: null };
          },
        };
      }
      if (table === "contacts") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: { opted_out_at: contactOptedOutAt }, error: null }),
        };
        return chain;
      }
      if (table === "whatsapp_accounts") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          single: async () => ({
            data: {
              id: "wa-1",
              workspace_id: "ws-inbox-1",
              phone_number_id: "evo:Inst1",
              access_token_enc: "enc",
              status: "active",
            },
            error: null,
          }),
        };
        return chain;
      }
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
    });

    // #off local
    const offRes = await sendAgentMessage("conv-1", " #OFF ");
    expect(offRes).toEqual({ ok: true, command: "off" });
    expect(mockWaSendText).not.toHaveBeenCalled();
    expect(mockIgSendMessage).not.toHaveBeenCalled();
    expect(convUpdates[0]).toEqual({ status: "human", bot_paused_until: null });
    expect(insertedMsgs[0]).toMatchObject({ source: "system", kind: "system" });

    // #on local (contato normal)
    const onRes = await sendAgentMessage("conv-1", "#on");
    expect(onRes).toEqual({ ok: true, command: "on" });
    expect(mockWaSendText).not.toHaveBeenCalled();
    expect(convUpdates[1]).toEqual({ status: "bot", bot_paused_until: null });

    // #on bloqueado se opted_out_at estiver preenchido
    contactOptedOutAt = "2026-12-14T09:00:00.000Z";
    const onBlocked = await sendAgentMessage("conv-1", "#on");
    expect(onBlocked.ok).toBe(false);
    expect(mockWaSendText).not.toHaveBeenCalled();

    // Mensagem humana normal envia via WhatsApp e agenda pausa
    const beforeMs = Date.now();
    const msgRes = await sendAgentMessage("conv-1", "Olá, tudo bem?");
    expect(msgRes).toEqual({ ok: true });
    expect(mockWaSendText).toHaveBeenCalledTimes(1);
    const pauseCall = convUpdates.at(-1)!;
    expect(pauseCall.status).toBe("human");
    expect(Date.parse(String(pauseCall.bot_paused_until)) - beforeMs).toBeGreaterThanOrEqual(7.9 * 3600_000);
    expect(Date.parse(String(pauseCall.bot_paused_until)) - beforeMs).toBeLessThanOrEqual(8.1 * 3600_000);
  });

  it("worker runJob bloqueia send_effects e resume_session para contato opted_out ou bot pausado", async () => {
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "contacts") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          single: async () => ({
            data: {
              id: "c-worker-opt",
              workspace_id: "ws-w1",
              channel: "whatsapp",
              wa_account_id: "wa-w1",
              opted_out_at: "2026-12-14T08:00:00.000Z",
              tags: [],
              fields: {},
            },
            error: null,
          }),
        };
        return chain;
      }
      if (table === "conversations") {
        const convRow = {
          id: "conv-w1",
          workspace_id: "ws-w1",
          contact_id: "c-worker-opt",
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
            data: { id: "wa-w1", workspace_id: "ws-w1", phone_number_id: "evo:Inst1", access_token_enc: "enc", status: "active" },
            error: null,
          }),
        };
        return chain;
      }
      if (table === "workspaces") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: { settings: { features: { optout_lgpd: true, bot_control_v2: true } } }, error: null }),
        };
        return chain;
      }
      if (table === "flow_sessions") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({
            data: { id: "s-1", flow_id: "f-1", contact_id: "c-worker-opt", status: "scheduled" },
            error: null,
          }),
        };
        return chain;
      }
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
    });

    await runJob({
      id: "j-1",
      type: "send_effects",
      payload: { contactId: "c-worker-opt", flowId: "f-1", effects: [{ type: "text", text: "Disparo" }] },
      attempts: 0,
      max_attempts: 5,
    });
    await runJob({
      id: "j-2",
      type: "resume_session",
      payload: { sessionId: "s-1" },
      attempts: 0,
      max_attempts: 5,
    });

    expect(mockExecuteEffects).not.toHaveBeenCalled();
    expect(mockRunSession).not.toHaveBeenCalled();
  });

  it("resumeExpiredBotPauses reativa apenas workspaces com bot_control_v2=true e contatos sem opt-out", async () => {
    mockAdminRpc.mockResolvedValue({ data: true, error: null });
    const resumedConvIds: string[] = [];

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "conversations") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          not: () => chain,
          lte: () => chain,
          limit: async () => ({
            data: [
              { id: "conv-res-1", workspace_id: "ws-on", contact_id: "c-ok" },
              { id: "conv-skip-off", workspace_id: "ws-off", contact_id: "c-ws-off" },
              { id: "conv-skip-opt", workspace_id: "ws-on", contact_id: "c-opted" },
            ],
            error: null,
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: (col: string, id: string) => {
              if (col === "id" && payload.status === "bot") {
                resumedConvIds.push(id);
                return { eq: async () => ({ error: null }) };
              }
              return Promise.resolve({ error: null });
            },
          }),
        };
        return chain;
      }
      if (table === "workspaces") {
        let wsId = "";
        const chain = {
          select: () => chain,
          eq: (_c: string, v: string) => {
            wsId = v;
            return chain;
          },
          maybeSingle: async () => ({
            data: {
              settings:
                wsId === "ws-on"
                  ? { features: { bot_control_v2: true, optout_lgpd: true } }
                  : { features: { bot_control_v2: false, optout_lgpd: true } },
            },
            error: null,
          }),
        };
        return chain;
      }
      if (table === "contacts") {
        let cid = "";
        const chain = {
          select: () => chain,
          eq: (_c: string, v: string) => {
            cid = v;
            return chain;
          },
          maybeSingle: async () => ({
            data: { opted_out_at: cid === "c-opted" ? "2026-12-14T08:00:00.000Z" : null },
            error: null,
          }),
        };
        return chain;
      }
      if (table === "messages") {
        return { insert: async () => ({ error: null }) };
      }
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
    });

    const count = await resumeExpiredBotPauses();
    expect(count).toBe(1);
    expect(resumedConvIds).toEqual(["conv-res-1"]);
  });

  it("runAutomations pula automações quando contato tem opted_out_at e optout_lgpd=true", async () => {
    let automationsQueried = false;
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "workspaces") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: { settings: { features: { optout_lgpd: true } } }, error: null }),
        };
        return chain;
      }
      if (table === "contacts") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({ data: { opted_out_at: "2026-12-14T09:00:00.000Z" }, error: null }),
        };
        return chain;
      }
      if (table === "automations") {
        automationsQueried = true;
      }
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
    });

    await runAutomations("ws-auto-opt", "contact_created", { id: "c-opt", contact_id: "c-opt" }, {
      entityType: "contact",
      entityId: "c-opt",
    });

    expect(automationsQueried).toBe(false);
  });
});
