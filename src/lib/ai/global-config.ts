import "server-only";
import { admin } from "../supabase/admin";
import { decrypt } from "../crypto";
import { env } from "../env";
import { AI_PROVIDER_MAP, isAiProviderId, type AiProviderId } from "./providers";

export interface ResolvedAiProvider {
  provider: AiProviderId;
  apiKey: string;
  model: string;
  baseUrl?: string | null;
}

let cached: { at: number; value: ResolvedAiProvider | null } | null = null;
const CACHE_TTL_MS = 30_000;

export function invalidateAiProviderCache() {
  cached = null;
}

/**
 * Resolve o provedor de IA ativo globalmente (configurado pelo Admin Global).
 * Prioridade: provedor padrão habilitado no banco -> qualquer habilitado ->
 * GEMINI_API_KEY (padrão) -> OPENAI_API_KEY.
 */
export async function resolveActiveAiProvider(): Promise<ResolvedAiProvider | null> {
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  let resolved: ResolvedAiProvider | null = null;

  try {
    const { data, error } = await admin()
      .from("ai_provider_configs")
      .select("provider, api_key_enc, base_url, model, is_enabled, is_default")
      .eq("is_enabled", true)
      .not("api_key_enc", "is", null);

    if (!error && data && data.length > 0) {
      const pick =
        data.find((r) => r.is_default) ??
        data.find((r) => r.provider === "gemini") ??
        data[0];

      if (pick && isAiProviderId(pick.provider) && pick.api_key_enc) {
        resolved = {
          provider: pick.provider,
          apiKey: decrypt(pick.api_key_enc),
          model: pick.model || AI_PROVIDER_MAP[pick.provider].defaultModel,
          baseUrl: pick.base_url,
        };
      }
    }
  } catch (err) {
    console.warn("[AI Config] Falha ao ler ai_provider_configs, usando fallback de ambiente:", err);
  }

  if (!resolved) {
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    if (geminiKey) {
      resolved = {
        provider: "gemini",
        apiKey: geminiKey,
        model: process.env.GEMINI_MODEL?.trim() || AI_PROVIDER_MAP.gemini.defaultModel,
        baseUrl: null,
      };
    } else if (env.openaiKey?.trim()) {
      resolved = {
        provider: "openai",
        apiKey: env.openaiKey.trim(),
        model: env.openaiModel,
        baseUrl: env.openaiBaseUrl,
      };
    }
  }

  cached = { at: Date.now(), value: resolved };
  return resolved;
}
