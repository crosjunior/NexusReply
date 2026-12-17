import { AI_PROVIDER_MAP, type AiModelOption, type AiProviderId } from "./providers";
import { recordAiHealthSuccess } from "./health";
import { recordAiTokenUsage } from "./usage";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface LlmCallOptions {
  provider: AiProviderId;
  apiKey: string;
  model: string;
  baseUrl?: string | null;
  systemPrompt: string;
  history: ChatTurn[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  workspaceId?: string | null;
  source?: string;
  channel?: string | null;
}

interface LlmResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

function estimateCharsTokens(parts: string[]): number {
  const totalChars = parts.reduce((sum, s) => sum + (s?.length ?? 0), 0);
  return Math.max(1, Math.ceil(totalChars / 4));
}

function cleanBaseUrl(provider: AiProviderId, baseUrl?: string | null) {
  return (baseUrl?.trim() || AI_PROVIDER_MAP[provider].defaultBaseUrl).replace(/\/+$/, "");
}

function extractApiError(status: number, raw: string) {
  try {
    const j = JSON.parse(raw);
    const msg = j?.error?.message || j?.message || j?.detail;
    if (msg) return `HTTP ${status}: ${String(msg).slice(0, 260)}`;
  } catch {
    // ignore
  }
  return `HTTP ${status}: ${raw.slice(0, 260) || "Erro desconhecido"}`;
}

/** Normaliza histórico para provedores estritos (Gemini/Claude exigem começar com user). */
function normalizeTurns(history: ChatTurn[]): ChatTurn[] {
  const clean = history.filter((m) => m.content.trim().length > 0);
  if (clean.length === 0) return [{ role: "user", content: "Olá" }];
  // Remove mensagens iniciais de assistant se houver
  const firstUser = clean.findIndex((m) => m.role === "user");
  return firstUser === -1 ? [{ role: "user", content: "Olá" }] : clean.slice(firstUser);
}

async function callGemini(opts: LlmCallOptions): Promise<LlmResult> {
  const base = cleanBaseUrl("gemini", opts.baseUrl);
  const url = `${base}/models/${encodeURIComponent(opts.model)}:generateContent`;
  const turns = normalizeTurns(opts.history);

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": opts.apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: opts.systemPrompt }] },
      contents: turns.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      generationConfig: {
        temperature: opts.temperature ?? 0.4,
        maxOutputTokens: opts.maxTokens ?? 600,
      },
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
  });

  const raw = await res.text();
  if (!res.ok) throw new Error(extractApiError(res.status, raw));

  const json = JSON.parse(raw);
  const parts = json?.candidates?.[0]?.content?.parts;
  const text = Array.isArray(parts) ? parts.map((p: { text?: string }) => p.text ?? "").join("") : "";
  const um = json?.usageMetadata;
  const inputTokens = Number(um?.promptTokenCount) || estimateCharsTokens([opts.systemPrompt, ...turns.map((t) => t.content)]);
  const outputTokens = Number(um?.candidatesTokenCount) || (text ? estimateCharsTokens([text]) : 0);
  return { text, inputTokens, outputTokens };
}

async function callClaude(opts: LlmCallOptions): Promise<LlmResult> {
  const base = cleanBaseUrl("claude", opts.baseUrl);
  const turns = normalizeTurns(opts.history);

  const res = await fetch(`${base}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": opts.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: opts.model,
      max_tokens: opts.maxTokens ?? 600,
      temperature: opts.temperature ?? 0.4,
      system: opts.systemPrompt,
      messages: turns,
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
  });

  const raw = await res.text();
  if (!res.ok) throw new Error(extractApiError(res.status, raw));

  const json = JSON.parse(raw);
  const text = Array.isArray(json?.content) ? json.content.map((c: { text?: string }) => c.text ?? "").join("") : "";
  const u = json?.usage;
  const inputTokens = Number(u?.input_tokens) || estimateCharsTokens([opts.systemPrompt, ...turns.map((t) => t.content)]);
  const outputTokens = Number(u?.output_tokens) || (text ? estimateCharsTokens([text]) : 0);
  return { text, inputTokens, outputTokens };
}

async function callOpenAiCompat(opts: LlmCallOptions): Promise<LlmResult> {
  const base = cleanBaseUrl(opts.provider, opts.baseUrl);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${opts.apiKey}`,
  };
  if (opts.provider === "openrouter") {
    headers["HTTP-Referer"] = "https://app.nexusia.work";
    headers["X-Title"] = "NexusReply";
  }

  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: opts.model,
      temperature: opts.temperature ?? 0.4,
      max_tokens: opts.maxTokens ?? 600,
      messages: [{ role: "system", content: opts.systemPrompt }, ...opts.history],
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
  });

  const raw = await res.text();
  if (!res.ok) throw new Error(extractApiError(res.status, raw));

  const json = JSON.parse(raw);
  const text = String(json?.choices?.[0]?.message?.content ?? "");
  const u = json?.usage;
  const inputTokens = Number(u?.prompt_tokens) || estimateCharsTokens([opts.systemPrompt, ...opts.history.map((t) => t.content)]);
  const outputTokens = Number(u?.completion_tokens) || (text ? estimateCharsTokens([text]) : 0);
  return { text, inputTokens, outputTokens };
}

/** Executa uma chamada de chat em qualquer provedor configurado, registra consumo e retorna métricas. */
export async function callLlmWithUsage(opts: LlmCallOptions): Promise<{
  text: string;
  inputTokens: number;
  outputTokens: number;
  model: string;
  latencyMs: number;
}> {
  const started = Date.now();
  const res =
    opts.provider === "gemini"
      ? await callGemini(opts)
      : opts.provider === "claude"
      ? await callClaude(opts)
      : await callOpenAiCompat(opts);

  const latencyMs = Date.now() - started;
  recordAiHealthSuccess(opts.provider);

  void recordAiTokenUsage({
    workspaceId: opts.workspaceId,
    provider: opts.provider,
    model: opts.model,
    inputTokens: res.inputTokens,
    outputTokens: res.outputTokens,
    source: opts.source ?? "chat",
    channel: opts.channel ?? null,
    latencyMs,
  });

  return {
    text: res.text,
    inputTokens: res.inputTokens,
    outputTokens: res.outputTokens,
    model: opts.model,
    latencyMs,
  };
}

/** Executa uma chamada de chat em qualquer provedor configurado e registra consumo de tokens. */
export async function callLlm(opts: LlmCallOptions): Promise<string> {
  const res = await callLlmWithUsage(opts);
  return res.text;
}

/** Lista em tempo real os modelos disponíveis para a API Key informada. */
export async function listProviderModels(opts: {
  provider: AiProviderId;
  apiKey: string;
  baseUrl?: string | null;
}): Promise<{ ok: true; models: AiModelOption[] } | { ok: false; error: string }> {
  const base = cleanBaseUrl(opts.provider, opts.baseUrl);
  const apiKey = opts.apiKey.trim();

  if (opts.provider === "perplexity") {
    return { ok: true, models: AI_PROVIDER_MAP.perplexity.models };
  }

  try {
    if (opts.provider === "gemini") {
      const res = await fetch(`${base}/models?pageSize=100`, {
        headers: { "x-goog-api-key": apiKey },
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      const raw = await res.text();
      if (!res.ok) return { ok: false, error: extractApiError(res.status, raw) };
      const json = JSON.parse(raw);
      const list = Array.isArray(json?.models) ? json.models : [];
      const models: AiModelOption[] = list
        .filter(
          (m: { name?: string; supportedGenerationMethods?: string[] }) =>
            typeof m.name === "string" &&
            Array.isArray(m.supportedGenerationMethods) &&
            m.supportedGenerationMethods.includes("generateContent") &&
            !/embedding|imagen|veo|tts|aqa/i.test(m.name),
        )
        .map((m: { name: string; displayName?: string }) => {
          const id = m.name.replace(/^models\//, "");
          const isLite = /flash-lite/i.test(id);
          return {
            id,
            label: m.displayName || id,
            badge: isLite ? "Mais barato e eficiente" : undefined,
          };
        })
        .sort((a: AiModelOption, b: AiModelOption) => {
          // Prioriza flash-lite mais recente primeiro
          const score = (id: string) =>
            (/flash-lite/i.test(id) ? 0 : /flash/i.test(id) ? 1 : 2);
          return score(a.id) - score(b.id) || b.id.localeCompare(a.id);
        });
      return { ok: true, models };
    }

    if (opts.provider === "claude") {
      const res = await fetch(`${base}/models`, {
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
      const raw = await res.text();
      if (!res.ok) return { ok: false, error: extractApiError(res.status, raw) };
      const json = JSON.parse(raw);
      const list = Array.isArray(json?.data) ? json.data : [];
      const models: AiModelOption[] = list.map((m: { id: string; display_name?: string }) => ({
        id: m.id,
        label: m.display_name || m.id,
        badge: /haiku/i.test(m.id) ? "Mais barato" : undefined,
      }));
      return { ok: true, models };
    }

    // OpenAI / Grok / OpenRouter
    const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
    if (opts.provider === "openrouter") {
      headers["HTTP-Referer"] = "https://app.nexusia.work";
      headers["X-Title"] = "NexusReply";
    }
    const res = await fetch(`${base}/models`, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    const raw = await res.text();
    if (!res.ok) return { ok: false, error: extractApiError(res.status, raw) };
    const json = JSON.parse(raw);
    const list = Array.isArray(json?.data) ? json.data : [];
    const filtered =
      opts.provider === "openai"
        ? list.filter((m: { id?: string }) => /^(gpt-|o1|o3|o4|chatgpt-)/i.test(m.id ?? "") && !/audio|realtime|transcribe|tts|image|search/i.test(m.id ?? ""))
        : list;
    const models: AiModelOption[] = filtered
      .slice(0, 60)
      .map((m: { id: string; name?: string }) => ({
        id: m.id,
        label: m.name || m.id,
      }));
    return { ok: true, models };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Valida chave, endpoint e modelo executando uma chamada mínima real. */
export async function testProviderConnection(opts: {
  provider: AiProviderId;
  apiKey: string;
  model: string;
  baseUrl?: string | null;
  workspaceId?: string | null;
}): Promise<{ ok: true; latencyMs: number; reply: string } | { ok: false; latencyMs: number; error: string }> {
  const started = Date.now();
  try {
    const reply = await callLlm({
      provider: opts.provider,
      apiKey: opts.apiKey.trim(),
      model: opts.model.trim(),
      baseUrl: opts.baseUrl,
      systemPrompt: "Você é um verificador de conexão.",
      history: [{ role: "user", content: "Responda apenas com: OK" }],
      temperature: 0,
      maxTokens: 16,
      timeoutMs: 15_000,
      workspaceId: opts.workspaceId,
      source: "connection_test",
    });
    const clean = reply.trim();
    if (!clean) {
      return { ok: false, latencyMs: Date.now() - started, error: "O modelo retornou uma resposta vazia." };
    }
    return { ok: true, latencyMs: Date.now() - started, reply: clean.slice(0, 80) };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
