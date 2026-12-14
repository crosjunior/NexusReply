import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockResolveById = vi.fn();
const mockRecordUsage = vi.fn().mockResolvedValue(undefined);

vi.mock("./global-config", () => ({
  resolveAiProviderById: (...args: unknown[]) => mockResolveById(...args),
}));

vi.mock("./usage", () => ({
  recordAiTokenUsage: (...args: unknown[]) => mockRecordUsage(...args),
}));

import { transcribeAudio } from "./transcribe";

describe("transcribeAudio (P4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("transcreve áudio via Gemini multimodal por padrão e registra ai_token_usage", async () => {
    mockResolveById.mockImplementation(async (id: string) =>
      id === "gemini"
        ? { provider: "gemini", apiKey: "gem-key", model: "gemini-3.5-flash-lite", baseUrl: null }
        : null,
    );

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Oi, gostaria de visitar uma loja amanhã." }] } }],
          usageMetadata: { promptTokenCount: 420, candidatesTokenCount: 15 },
        }),
        { status: 200 },
      ),
    );

    const res = await transcribeAudio({
      base64: Buffer.from("fake-ogg-bytes").toString("base64"),
      mimeType: "audio/ogg; codecs=opus",
      preferredProvider: "gemini",
      workspaceId: "ws-1",
      channel: "whatsapp",
    });

    expect(res).toEqual({
      ok: true,
      text: "Oi, gostaria de visitar uma loja amanhã.",
      provider: "gemini",
      model: "gemini-3.5-flash-lite",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("gemini-3.5-flash-lite:generateContent");
    const parsedBody = JSON.parse(String(init.body));
    expect(parsedBody.contents[0].parts[1].inlineData.mimeType).toBe("audio/ogg");
    expect(mockRecordUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-1",
        provider: "gemini",
        source: "audio_transcription",
        inputTokens: 420,
        outputTokens: 15,
      }),
    );
    fetchSpy.mockRestore();
  });

  it("transcreve áudio via OpenAI Whisper quando preferredProvider='openai'", async () => {
    mockResolveById.mockImplementation(async (id: string) =>
      id === "openai"
        ? { provider: "openai", apiKey: "sk-test", model: "gpt-4o-mini", baseUrl: null }
        : null,
    );

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ text: "Qual o valor do aluguel?" }), { status: 200 }),
    );

    const res = await transcribeAudio({
      base64: Buffer.from("fake-mp3").toString("base64"),
      mimeType: "audio/mpeg",
      preferredProvider: "openai",
      workspaceId: "ws-2",
    });

    expect(res).toEqual({
      ok: true,
      text: "Qual o valor do aluguel?",
      provider: "openai",
      model: "whisper-1",
    });
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/audio/transcriptions");
    expect(init.body).toBeInstanceOf(FormData);
    expect(mockRecordUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: "ws-2",
        provider: "openai",
        model: "whisper-1",
        source: "audio_transcription",
      }),
    );
    fetchSpy.mockRestore();
  });

  it("retorna erro amigável sem lançar exceção quando não há provedor ou a API falha", async () => {
    mockResolveById.mockResolvedValue(null);
    const noProv = await transcribeAudio({ base64: "AAAA", mimeType: "audio/ogg" });
    expect(noProv).toEqual({ ok: false, error: "no_provider" });

    mockResolveById.mockResolvedValue({ provider: "gemini", apiKey: "k", model: "gemini-3.5-flash-lite" });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("rate limit", { status: 429 }));
    const failRes = await transcribeAudio({ base64: "AAAA", mimeType: "audio/ogg" });
    expect(failRes.ok).toBe(false);
    expect(mockRecordUsage).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
