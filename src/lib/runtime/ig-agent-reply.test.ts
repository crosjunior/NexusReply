import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockFrom = vi.fn();
const mockFindActiveAgent = vi.fn();
const mockMatchesHandoff = vi.fn().mockReturnValue(false);
const mockBuildAgentPrompt = vi.fn().mockResolvedValue("prompt IG");
const mockGenerateReply = vi.fn().mockResolvedValue("Resposta IG");
const mockLoadHistory = vi.fn().mockResolvedValue([]);
const mockRecordOutbound = vi.fn().mockResolvedValue(undefined);
const mockSendMessage = vi.fn().mockResolvedValue({ message_id: "ig-sent-1" });
const mockTypingOn = vi.fn().mockResolvedValue(undefined);
const mockRunCms = vi.fn().mockResolvedValue({ handled: false, reply: "", selectedEmpreendimentoId: null });
const mockLoadIdentity = vi.fn().mockResolvedValue({
  contactName: "Maria",
  phoneNumber: null,
  isKnownCustomer: false,
  companyId: null,
  companyName: null,
  email: null,
  document: null,
  openTicketsCount: 0,
  queues: [],
});

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: (...args: unknown[]) => mockFrom(...args),
  }),
}));

vi.mock("@/lib/ai/agent-service", () => ({
  findActiveAgentForChannel: (...args: unknown[]) => mockFindActiveAgent(...args),
  matchesHandoffKeyword: (...args: unknown[]) => mockMatchesHandoff(...args),
  buildAgentPrompt: (...args: unknown[]) => mockBuildAgentPrompt(...args),
}));

vi.mock("@/lib/runtime/ai", () => ({
  generateReply: (...args: unknown[]) => mockGenerateReply(...args),
}));

vi.mock("@/lib/runtime/effects", () => ({
  loadHistory: (...args: unknown[]) => mockLoadHistory(...args),
  recordOutbound: (...args: unknown[]) => mockRecordOutbound(...args),
}));

vi.mock("@/lib/instagram/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/instagram/api")>();
  return {
    ...actual,
    sendMessage: (...args: unknown[]) => mockSendMessage(...args),
    typingOn: (...args: unknown[]) => mockTypingOn(...args),
  };
});

vi.mock("@/lib/cms/orchestrator", () => ({
  runCmsUnifiedAttendance: (...args: unknown[]) => mockRunCms(...args),
}));

vi.mock("@/lib/crm/customer-identity", () => ({
  loadCustomerIdentityContext: (...args: unknown[]) => mockLoadIdentity(...args),
}));

vi.mock("@/lib/env", () => ({
  env: { appUrl: "https://app.example.com" },
}));

import { IgApiError } from "@/lib/instagram/api";
import {
  handleInstagramAiReply,
  isInstagramWindowOpen,
  splitInstagramMessage,
} from "./ig-agent-reply";

const baseAccount = {
  id: "ig-acc-1",
  workspace_id: "ws-ig-1",
  ig_user_id: "ig-biz-1",
  username: "empresa_ig",
  access_token_enc: "enc",
  token_expires_at: null,
  status: "active",
};

const baseContact = {
  id: "c-ig-1",
  workspace_id: "ws-ig-1",
  ig_account_id: "ig-acc-1",
  igsid: "igsid-user-1",
  username: "maria.ig",
  name: "Maria",
  tags: [],
  fields: {},
  window_expires_at: new Date(Date.now() + 3600_000).toISOString(),
  last_interaction_at: new Date().toISOString(),
  opted_out_at: null,
};

const baseConv = {
  id: "conv-ig-1",
  workspace_id: "ws-ig-1",
  contact_id: "c-ig-1",
  status: "bot" as const,
  bot_paused_until: null,
};

describe("ig-agent-reply (P5)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFrom.mockImplementation(() => ({
      update: () => ({ eq: async () => ({ error: null }) }),
    }));
  });

  it("splitInstagramMessage divide respostas > 1000 chars em até 2 DMs <= 950 chars sem cortar palavras no meio", () => {
    const p1 = "Primeiro parágrafo detalhado. ".repeat(22).trim(); // ~660 chars
    const p2 = "Segundo parágrafo com informações extras. ".repeat(18).trim(); // ~756 chars
    const parts = splitInstagramMessage(`${p1}\n\n${p2}`, 950, 2);

    expect(parts.length).toBe(2);
    expect(parts[0].length).toBeLessThanOrEqual(950);
    expect(parts[1].length).toBeLessThanOrEqual(950);
    expect(parts[0]).toBe(p1);
  });

  it("janela de 24h fechada ou ausente NÃO chama LLM nem envia mensagem", async () => {
    expect(isInstagramWindowOpen(null)).toBe(false);
    expect(isInstagramWindowOpen(new Date(Date.now() - 1000).toISOString())).toBe(false);

    const out = await handleInstagramAiReply({
      account: baseAccount,
      contact: { ...baseContact, window_expires_at: new Date(Date.now() - 60_000).toISOString() },
      conversation: baseConv,
      ctx: { channel: "instagram", account: baseAccount, token: "tok", contact: baseContact, conversation: baseConv },
      token: "tok",
      wsSettings: { features: { instagram_ai_agent: true } },
      igRouting: { agent_id: null, area: "commercial", areas: ["commercial"] },
      userMessage: "Olá!",
    });

    expect(out).toBe("window_closed");
    expect(mockFindActiveAgent).not.toHaveBeenCalled();
    expect(mockGenerateReply).not.toHaveBeenCalled();
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it("envia resposta dividida (<=950) + imagem separada de [[SEND_IMAGE:...]] e remove tags ocultas", async () => {
    mockFindActiveAgent.mockResolvedValueOnce({ id: "ag-ig", workspace_id: "ws-ig-1", name: "Bot IG" });
    const longPart = "Texto inicial longo. ".repeat(35).trim();
    const tailPart = "Texto final da resposta. ".repeat(20).trim();
    mockGenerateReply.mockResolvedValueOnce(
      `${longPart}\n\n${tailPart}\n[[ROUTE:commercial]]\n[[SEND_IMAGE:https://cdn.example.com/loja.jpg|Fachada da loja]]`,
    );

    const out = await handleInstagramAiReply({
      account: baseAccount,
      contact: baseContact,
      conversation: baseConv,
      ctx: { channel: "instagram", account: baseAccount, token: "tok", contact: baseContact, conversation: baseConv },
      token: "tok",
      wsSettings: { features: { instagram_ai_agent: true } },
      igRouting: { agent_id: null, area: "commercial", areas: ["commercial", "relationship"] },
      userMessage: "Quero ver fotos da loja",
    });

    expect(out).toBe("replied");
    expect(mockTypingOn).toHaveBeenCalledWith("tok", "igsid-user-1");
    // 2 DMs de texto + 1 DM de imagem = 3 chamadas
    expect(mockSendMessage).toHaveBeenCalledTimes(3);
    const firstMsg = mockSendMessage.mock.calls[0][2] as { text: string };
    const secondMsg = mockSendMessage.mock.calls[1][2] as { text: string };
    const thirdMsg = mockSendMessage.mock.calls[2][2] as { attachment: { type: string; payload: { url: string } } };
    expect(firstMsg.text.length).toBeLessThanOrEqual(950);
    expect(secondMsg.text.length).toBeLessThanOrEqual(950);
    expect(secondMsg.text).not.toContain("[[ROUTE");
    expect(secondMsg.text).not.toContain("[[SEND_IMAGE");
    expect(thirdMsg).toEqual({
      attachment: { type: "image", payload: { url: "https://cdn.example.com/loja.jpg" } },
    });
    expect(mockRecordOutbound).toHaveBeenCalledTimes(3);
  });

  it("marca ig_accounts como token_expired em IgApiError isAuth sem lançar exceção", async () => {
    const accountUpdates: Record<string, unknown>[] = [];
    mockFrom.mockImplementation((table: string) => ({
      update: (payload: Record<string, unknown>) => {
        if (table === "ig_accounts") accountUpdates.push(payload);
        return { eq: async () => ({ error: null }) };
      },
    }));
    mockFindActiveAgent.mockResolvedValueOnce({ id: "ag-ig", workspace_id: "ws-ig-1", name: "Bot IG" });
    mockGenerateReply.mockResolvedValueOnce("Oi!");
    mockSendMessage.mockRejectedValueOnce(new IgApiError("Invalid OAuth token", 401, 190));

    const out = await handleInstagramAiReply({
      account: baseAccount,
      contact: baseContact,
      conversation: baseConv,
      ctx: { channel: "instagram", account: baseAccount, token: "tok", contact: baseContact, conversation: baseConv },
      token: "tok",
      wsSettings: { features: { instagram_ai_agent: true } },
      igRouting: { agent_id: null, area: "commercial", areas: ["commercial"] },
      userMessage: "Oi",
    });

    expect(out).toBe("error");
    expect(accountUpdates).toContainEqual({ status: "token_expired" });
  });
});
