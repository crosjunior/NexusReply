import { callLlm } from "../ai/client";
import { resolveActiveAiProvider } from "../ai/global-config";

/**
 * Gera resposta usando o provedor de IA global configurado pelo Admin Global
 * (padrão: Google Gemini, com suporte a OpenAI, Claude, Perplexity, Grok e OpenRouter).
 */
export async function generateReply(opts: {
  systemPrompt: string;
  history: { role: "user" | "assistant"; content: string }[];
  channel?: "instagram" | "whatsapp";
  workspaceId?: string | null;
  source?: string;
}): Promise<string> {
  const active = await resolveActiveAiProvider();
  if (!active) {
    console.warn("[AI] Nenhum provedor de IA configurado no Painel Admin Global.");
    return "Recebi sua mensagem! Em instantes alguém do time te responde. 🙂";
  }

  const isWa = opts.channel === "whatsapp";
  const channelRule = isWa
    ? "adequado para WhatsApp (use parágrafos curtos e naturais, máx. 1500 caracteres)."
    : "sem markdown, adequado para direct do Instagram (máx. 900 caracteres).";

  const text = await callLlm({
    provider: active.provider,
    apiKey: active.apiKey,
    model: active.model,
    baseUrl: active.baseUrl,
    systemPrompt: `${opts.systemPrompt}\n\nRegras: responda de forma direta e natural, ${channelRule}`,
    history: opts.history.slice(-24),
    temperature: 0.4,
    maxTokens: isWa ? 600 : 400,
    timeoutMs: 20_000,
    workspaceId: opts.workspaceId,
    channel: opts.channel,
    source: opts.source ?? "agent_reply",
  });

  return text.trim().slice(0, isWa ? 1600 : 950) || "Desculpe, não consegui responder agora.";
}
