import { callLlm } from "../ai/client";
import { resolveActiveAiProvider, resolveFallbackAiProviders } from "../ai/global-config";
import { recordAiHealthFailure } from "../ai/health";

/**
 * Gera resposta usando o provedor de IA global configurado pelo Admin Global
 * (padrão: Google Gemini, com failover automático para OpenAI, Claude, Perplexity, Grok e OpenRouter).
 */
export async function generateReply(opts: {
  systemPrompt: string;
  history: { role: "user" | "assistant"; content: string }[];
  channel?: "instagram" | "whatsapp";
  workspaceId?: string | null;
  source?: string;
  throwOnUnavailable?: boolean;
}): Promise<string> {
  const active = await resolveActiveAiProvider();
  if (!active) {
    console.warn("[AI] Nenhum provedor de IA configurado no Painel Admin Global.");
    if (opts.throwOnUnavailable) {
      throw new Error("Nenhum provedor de IA configurado.");
    }
    return "Recebi sua mensagem! Em instantes alguém do time te responde. 🙂";
  }

  const isWa = opts.channel === "whatsapp";
  const channelRule = isWa
    ? "adequado para WhatsApp (use parágrafos curtos e naturais, máx. 1500 caracteres)."
    : "sem markdown, adequado para direct do Instagram (máx. 900 caracteres).";

  const invoke = (provider: typeof active) =>
    callLlm({
      provider: provider.provider,
      apiKey: provider.apiKey,
      model: provider.model,
      baseUrl: provider.baseUrl,
      systemPrompt: `${opts.systemPrompt}\n\nRegras: responda de forma direta e natural, ${channelRule}`,
      history: opts.history.slice(-24),
      temperature: 0.4,
      maxTokens: isWa ? 600 : 400,
      timeoutMs: 20_000,
      workspaceId: opts.workspaceId,
      channel: opts.channel,
      source: opts.source ?? "agent_reply",
    });

  let text = "";
  let lastError: unknown = null;

  try {
    text = await invoke(active);
  } catch (primaryErr) {
    lastError = primaryErr;
    console.error(
      `[AI] falha no provedor ${active.provider} (${active.model}):`,
      primaryErr instanceof Error ? primaryErr.message : primaryErr,
    );

    const fallbacks = await resolveFallbackAiProviders(active.provider);
    let succeeded = false;
    for (const fb of fallbacks) {
      try {
        text = await invoke(fb);
        succeeded = true;
        break;
      } catch (fbErr) {
        lastError = fbErr;
        console.error(
          `[AI] falha no provedor fallback ${fb.provider} (${fb.model}):`,
          fbErr instanceof Error ? fbErr.message : fbErr,
        );
      }
    }

    if (!succeeded) {
      recordAiHealthFailure(lastError, active.provider);
      throw lastError;
    }
  }

  return text.trim().slice(0, isWa ? 1600 : 950) || "Desculpe, não consegui responder agora.";
}
