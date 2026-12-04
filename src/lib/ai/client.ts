import { AI_PROVIDER_MAP, type AiProviderId } from "./providers";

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

async function callGemini(opts: LlmCallOptions): Promise<string> {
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
  if (!Array.isArray(parts)) return "";
  return parts.map((p: { text?: string }) => p.text ?? "").join("");
}

async function callClaude(opts: LlmCallOptions): Promise<string> {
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
  if (!Array.isArray(json?.content)) return "";
  return json.content.map((c: { text?: string }) => c.text ?? "").join("");
}

async function callOpenAiCompat(opts: LlmCallOptions): Promise<string> {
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
  return String(json?.choices?.[0]?.message?.content ?? "");
}

/** Executa uma chamada de chat em qualquer provedor configurado. */
export async function callLlm(opts: LlmCallOptions): Promise<string> {
  if (opts.provider === "gemini") return await callGemini(opts);
  if (opts.provider === "claude") return await callClaude(opts);
  return await callOpenAiCompat(opts);
}

/** Valida chave, endpoint e modelo executando uma chamada mínima real. */
export async function testProviderConnection(opts: {
  provider: AiProviderId;
  apiKey: string;
  model: string;
  baseUrl?: string | null;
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
