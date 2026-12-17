import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  classifyAiError,
  getAiHealthSnapshot,
  hasRecentAiSuccess,
  isAiCurrentlyDegraded,
  recordAiHealthFailure,
  recordAiHealthSuccess,
  resetAiHealthState,
} from "../ai/health";
import {
  buildChatbotOfflineCode,
  buildFallbackAttendanceReply,
  buildMailtoHref,
  buildWhatsappBridgeMessage,
  formatPhoneDisplay,
  matchPhoneDigits,
  toTelHref,
} from "./fallback-helpers";

vi.mock("server-only", () => ({}));

const mockFrom = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({ from: mockFrom }),
}));

vi.mock("@/lib/crypto", () => ({
  decrypt: (v: string) => v.replace(/^enc:/, ""),
}));

describe("AI health circuit-breaker", () => {
  beforeEach(() => {
    resetAiHealthState();
  });

  it("classifica HTTP 402 (créditos esgotados) como billing_depleted e marca degradado", () => {
    const err = new Error(
      "HTTP 402: Your prepayment credits are depleted. Please go to AI Studio at https://aistudio.google.com/projects",
    );
    expect(classifyAiError(err)).toBe("billing_depleted");

    const t0 = 1_700_000_000_000;
    recordAiHealthFailure(err, "gemini", t0);
    expect(isAiCurrentlyDegraded(t0 + 30_000)).toBe(true);
    expect(getAiHealthSnapshot(t0 + 30_000).reason).toBe("billing_depleted");
    expect(isAiCurrentlyDegraded(t0 + 65_000)).toBe(false);
  });

  it("limpa estado degradado imediatamente após sucesso real de IA", () => {
    const t0 = 1_700_000_000_000;
    recordAiHealthFailure(new Error("HTTP 503: Service Unavailable"), "gemini", t0);
    expect(isAiCurrentlyDegraded(t0 + 1000)).toBe(true);

    recordAiHealthSuccess("openai", t0 + 2000);
    expect(isAiCurrentlyDegraded(t0 + 3000)).toBe(false);
    expect(hasRecentAiSuccess(60_000, t0 + 30_000)).toBe(true);
  });
});

describe("Webchat fallback helpers", () => {
  it("compara números de telefone com e sem DDI 55", () => {
    expect(matchPhoneDigits("+5534953309898", "5534953309898")).toBe(true);
    expect(matchPhoneDigits("+55 (34) 95330-9898", "34953309898")).toBe(true);
    expect(matchPhoneDigits("+551332287500", "5534953309898")).toBe(false);
  });

  it("formata telefone e gera links tel: e mailto:", () => {
    expect(formatPhoneDisplay("5534953309898")).toBe("+55 (34) 95330-9898");
    expect(formatPhoneDisplay("(13) 3228-7500")).toBe("(13) 3228-7500");
    expect(toTelHref("(13) 3228-7500")).toBe("tel:1332287500");
    expect(
      buildMailtoHref({
        email: "contato@grupomendes.com.br",
        subject: "Atendimento",
      }),
    ).toContain("mailto:contato@grupomendes.com.br?subject=Atendimento");
  });

  it("omite WhatsApp da resposta de fallback quando whatsappActive é false", () => {
    const text = buildFallbackAttendanceReply({
      contact: {
        unitName: "Shopping Villamar",
        phone: "(13) 3228-7500",
        email: "contato@grupomendes.com.br",
        address: "Av. Presidente Kennedy, 9001",
        whatsappActive: false,
        whatsappNumber: null,
        whatsappDisplay: "+55 (34) 95330-9898",
        whatsappUrl: null,
      },
      includeFormHint: true,
    });

    expect(text).not.toContain("WhatsApp");
    expect(text).toContain("(13) 3228-7500");
    expect(text).toContain("contato@grupomendes.com.br");
    expect(text).toContain("formulário de contato");
  });

  it("inclui WhatsApp na resposta de fallback somente quando whatsappActive é true", () => {
    const text = buildFallbackAttendanceReply({
      contact: {
        unitName: "Shopping Villamar",
        phone: "(13) 3228-7500",
        email: "contato@grupomendes.com.br",
        address: null,
        whatsappActive: true,
        whatsappNumber: "5534953309898",
        whatsappDisplay: "+55 (34) 95330-9898",
        whatsappUrl: "https://wa.me/5534953309898",
      },
    });

    expect(text).toContain("WhatsApp: +55 (34) 95330-9898");
    expect(text).toContain("(13) 3228-7500");
    expect(text).toContain("contato@grupomendes.com.br");
  });

  it("gera código [MILLA:C3H3A3T] na mensagem do WhatsApp quando o chatbot está fora do ar", () => {
    expect(buildChatbotOfflineCode("Milla | Villamar Expansão")).toBe("[MILLA:C3H3A3T]");
    expect(buildChatbotOfflineCode("Atendimento Online")).toBe("[CHATBOT:C3H3A3T]");

    const offlineNoRef = buildWhatsappBridgeMessage({
      bridgeCode: null,
      chatbotOffline: true,
      widgetTitle: "Milla | Villamar Expansão",
    });
    expect(offlineNoRef).toContain("[MILLA:C3H3A3T]");
    expect(offlineNoRef).not.toContain("[REF:");

    const offlineWithRef = buildWhatsappBridgeMessage({
      bridgeCode: "M2ZEZ4",
      chatbotOffline: true,
      widgetTitle: "Milla | Villamar Expansão",
    });
    expect(offlineWithRef).toContain("[REF:M2ZEZ4]");
    expect(offlineWithRef).toContain("[MILLA:C3H3A3T]");

    const onlineWithRef = buildWhatsappBridgeMessage({
      bridgeCode: "M2ZEZ4",
      chatbotOffline: false,
      widgetTitle: "Milla | Villamar Expansão",
    });
    expect(onlineWithRef).toContain("[REF:M2ZEZ4]");
    expect(onlineWithRef).not.toContain("C3H3A3T");
  });
});

describe("checkWorkspaceWhatsappHealth", () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function mockWhatsappAccounts(rows: unknown[]) {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      not: vi.fn().mockResolvedValue({ data: rows, error: null }),
    };
    mockFrom.mockReturnValue(query);
  }

  it("retorna active=true quando Evolution API responde state=open", async () => {
    const { checkWorkspaceWhatsappHealth, clearWebchatServiceHealthCaches } = await import("./service-health");
    clearWebchatServiceHealthCaches();

    mockWhatsappAccounts([
      {
        id: "acc-1",
        provider: "evolution",
        status: "active",
        display_phone_number: "+5534953309898",
        phone_number_id: "evo:NexusReplay",
        instance_name: "NexusReplay",
        api_url: "https://evol.nexusia.work",
        access_token_enc: "enc:secret-key",
      },
    ]);

    global.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ instance: { instanceName: "NexusReplay", state: "open" } }), { status: 200 }),
    );

    const res = await checkWorkspaceWhatsappHealth("ws-1", "5534953309898", { bypassCache: true });
    expect(res.active).toBe(true);
    expect(res.provider).toBe("evolution");
    expect(res.phoneNumber).toBe("5534953309898");
  });

  it("retorna active=false quando Evolution API responde state=close", async () => {
    const { checkWorkspaceWhatsappHealth, clearWebchatServiceHealthCaches } = await import("./service-health");
    clearWebchatServiceHealthCaches();

    mockWhatsappAccounts([
      {
        id: "acc-1",
        provider: "evolution",
        status: "active",
        display_phone_number: "+5534953309898",
        phone_number_id: "evo:NexusReplay",
        instance_name: "NexusReplay",
        api_url: "https://evol.nexusia.work",
        access_token_enc: "enc:secret-key",
      },
    ]);

    global.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ instance: { instanceName: "NexusReplay", state: "close" } }), { status: 200 }),
    );

    const res = await checkWorkspaceWhatsappHealth("ws-1", "5534953309898", { bypassCache: true });
    expect(res.active).toBe(false);
    expect(res.reason).toBe("evolution_close");
  });

  it("retorna active=false quando Evolution API está fora do ar", async () => {
    const { checkWorkspaceWhatsappHealth, clearWebchatServiceHealthCaches } = await import("./service-health");
    clearWebchatServiceHealthCaches();

    mockWhatsappAccounts([
      {
        id: "acc-1",
        provider: "evolution",
        status: "active",
        display_phone_number: "+5534953309898",
        phone_number_id: "evo:NexusReplay",
        instance_name: "NexusReplay",
        api_url: "https://evol.nexusia.work",
        access_token_enc: "enc:secret-key",
      },
    ]);

    global.fetch = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));

    const res = await checkWorkspaceWhatsappHealth("ws-1", "5534953309898", { bypassCache: true });
    expect(res.active).toBe(false);
    expect(res.reason).toBe("evolution_unreachable");
  });

  it("retorna active=false quando o número configurado não está conectado nas contas ativas", async () => {
    const { checkWorkspaceWhatsappHealth, clearWebchatServiceHealthCaches } = await import("./service-health");
    clearWebchatServiceHealthCaches();

    mockWhatsappAccounts([
      {
        id: "acc-1",
        provider: "evolution",
        status: "active",
        display_phone_number: "+5511999998888",
        phone_number_id: "evo:Outro",
        instance_name: "Outro",
      },
    ]);

    const res = await checkWorkspaceWhatsappHealth("ws-1", "5534953309898", { bypassCache: true });
    expect(res.active).toBe(false);
    expect(res.reason).toBe("configured_number_not_connected");
  });
});
