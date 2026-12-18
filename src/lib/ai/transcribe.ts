import "server-only";
import { resolveAiProviderById, type ResolvedAiProvider } from "./global-config";
import { AI_PROVIDER_MAP } from "./providers";
import { recordAiTokenUsage } from "./usage";

const MAX_AUDIO_BASE64_CHARS = 14_000_000;
const TRANSCRIBE_TIMEOUT_MS = 15_000;
/** Modelo econômico fixo para transcrição de áudio (evita uso de modelo caro global). */
export const PINNED_GEMINI_TRANSCRIPTION_MODEL = "gemini-2.5-flash-lite";

export interface TranscribeAudioInput {
  base64: string;
  mimeType?: string;
  preferredProvider?: "gemini" | "openai";
  workspaceId?: string | null;
  channel?: string | null;
}

export type TranscribeAudioResult =
  | { ok: true; text: string; provider: "gemini" | "openai"; model: string }
  | { ok: false; error: string };

function sanitizeMimeType(mime?: string): string {
  const raw = (mime ?? "audio/ogg").split(";")[0].trim().toLowerCase();
  if (!raw || !raw.startsWith("audio/")) return "audio/ogg";
  return raw;
}

function extensionForMime(mime: string): string {
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  if (mime.includes("mp4") || mime.includes("m4a") || mime.includes("aac")) return "m4a";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("webm")) return "webm";
  return "ogg";
}

async function resolveTranscriptionProvider(
  preferred: "gemini" | "openai",
): Promise<ResolvedAiProvider | null> {
  const order: Array<"gemini" | "openai"> =
    preferred === "openai" ? ["openai", "gemini"] : ["gemini", "openai"];
  for (const id of order) {
    const resolved = await resolveAiProviderById(id);
    if (resolved) return resolved;
  }
  return null;
}

async function transcribeWithGemini(
  provider: ResolvedAiProvider,
  cleanBase64: string,
  mimeType: string,
): Promise<{ text: string; model: string; inputTokens: number; outputTokens: number }> {
  const base = (provider.baseUrl?.trim() || AI_PROVIDER_MAP.gemini.defaultBaseUrl).replace(/\/+$/, "");
  const model = PINNED_GEMINI_TRANSCRIPTION_MODEL;
  const url = `${base}/models/${encodeURIComponent(model)}:generateContent`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": provider.apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "Transcreva fielmente este áudio no idioma falado (geralmente português). Retorne apenas o texto transcrito, sem comentários nem prefixos.",
            },
            { inlineData: { mimeType, data: cleanBase64 } },
          ],
        },
      ],
      generationConfig: { temperature: 0, maxOutputTokens: 1024 },
    }),
    signal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS),
  });

  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}: ${raw.slice(0, 200)}`);
  }

  const json = JSON.parse(raw);
  const parts = json?.candidates?.[0]?.content?.parts;
  const text = Array.isArray(parts)
    ? parts.map((p: { text?: string }) => p.text ?? "").join("").trim()
    : "";
  const um = json?.usageMetadata;
  const inputTokens = Number(um?.promptTokenCount) || Math.max(1, Math.ceil(cleanBase64.length / 40));
  const outputTokens = Number(um?.candidatesTokenCount) || Math.max(1, Math.ceil(text.length / 4));
  return { text, model, inputTokens, outputTokens };
}

async function transcribeWithOpenAi(
  provider: ResolvedAiProvider,
  cleanBase64: string,
  mimeType: string,
): Promise<{ text: string; model: string; inputTokens: number; outputTokens: number }> {
  const base = (provider.baseUrl?.trim() || AI_PROVIDER_MAP.openai.defaultBaseUrl).replace(/\/+$/, "");
  const model = /transcribe|whisper/i.test(provider.model) ? provider.model : "whisper-1";
  const bytes = Buffer.from(cleanBase64, "base64");
  const form = new FormData();
  form.append(
    "file",
    new Blob([bytes], { type: mimeType }),
    `audio.${extensionForMime(mimeType)}`,
  );
  form.append("model", model);

  const res = await fetch(`${base}/audio/transcriptions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: form,
    signal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS),
  });

  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`OpenAI Whisper HTTP ${res.status}: ${raw.slice(0, 200)}`);
  }

  const json = JSON.parse(raw) as { text?: string };
  const text = (json.text ?? "").trim();
  const inputTokens = Math.max(1, Math.ceil(bytes.length / 1000));
  const outputTokens = Math.max(1, Math.ceil(text.length / 4));
  return { text, model, inputTokens, outputTokens };
}

/**
 * Transcreve áudio em base64 usando Gemini multimodal (padrão) ou OpenAI Whisper.
 * Registra o uso em `ai_token_usage` (`source: "audio_transcription"`) sem lançar exceções.
 */
export async function transcribeAudio(input: TranscribeAudioInput): Promise<TranscribeAudioResult> {
  const cleanBase64 = (input.base64 ?? "").trim().replace(/^data:[^;]+;base64,/, "");
  if (!cleanBase64) {
    return { ok: false, error: "empty_audio" };
  }
  if (cleanBase64.length > MAX_AUDIO_BASE64_CHARS) {
    return { ok: false, error: "audio_too_large" };
  }

  const preferred = input.preferredProvider === "openai" ? "openai" : "gemini";
  const provider = await resolveTranscriptionProvider(preferred);
  if (!provider) {
    return { ok: false, error: "no_provider" };
  }

  const mimeType = sanitizeMimeType(input.mimeType);
  const started = Date.now();

  try {
    if (provider.provider === "openai") {
      const out = await transcribeWithOpenAi(provider, cleanBase64, mimeType);
      if (!out.text) return { ok: false, error: "empty_transcript" };
      await recordAiTokenUsage({
        workspaceId: input.workspaceId,
        provider: "openai",
        model: out.model,
        inputTokens: out.inputTokens,
        outputTokens: out.outputTokens,
        source: "audio_transcription",
        channel: input.channel ?? "whatsapp",
        latencyMs: Date.now() - started,
      });
      return { ok: true, text: out.text, provider: "openai", model: out.model };
    }

    const out = await transcribeWithGemini(provider, cleanBase64, mimeType);
    if (!out.text) return { ok: false, error: "empty_transcript" };
    await recordAiTokenUsage({
      workspaceId: input.workspaceId,
      provider: "gemini",
      model: out.model,
      inputTokens: out.inputTokens,
      outputTokens: out.outputTokens,
      source: "audio_transcription",
      channel: input.channel ?? "whatsapp",
      latencyMs: Date.now() - started,
    });
    return { ok: true, text: out.text, provider: "gemini", model: out.model };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("[transcribeAudio] falha na transcrição:", msg);
    return { ok: false, error: msg };
  }
}
