import "server-only";
import { admin } from "../supabase/admin";
import { decrypt } from "../crypto";
import { env } from "../env";
import { AI_PROVIDER_MAP, isAiProviderId, type AiProviderId } from "./providers";
import { resetAiHealthState } from "./health";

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
  resetAiHealthState();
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

/**
 * Retorna provedores alternativos habilitados para failover automático quando o provedor
 * principal falhar (ex.: créditos esgotados HTTP 402, rate limit 429 ou indisponibilidade 5xx).
 */
export async function resolveFallbackAiProviders(excludeProvider?: AiProviderId): Promise<ResolvedAiProvider[]> {
  const out: ResolvedAiProvider[] = [];
  const seen = new Set<string>(excludeProvider ? [excludeProvider] : []);

  try {
    const { data, error } = await admin()
      .from("ai_provider_configs")
      .select("provider, api_key_enc, base_url, model, is_enabled, is_default")
      .eq("is_enabled", true)
      .not("api_key_enc", "is", null);

    if (!error && data) {
      for (const row of data) {
        if (!row.api_key_enc || !isAiProviderId(row.provider) || seen.has(row.provider)) continue;
        try {
          out.push({
            provider: row.provider,
            apiKey: decrypt(row.api_key_enc),
            model: row.model || AI_PROVIDER_MAP[row.provider].defaultModel,
            baseUrl: row.base_url,
          });
          seen.add(row.provider);
        } catch {
          // ignora chave corrompida
        }
      }
    }
  } catch {
    // segue para fallback de variáveis de ambiente
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey && !seen.has("gemini")) {
    out.push({
      provider: "gemini",
      apiKey: geminiKey,
      model: process.env.GEMINI_MODEL?.trim() || AI_PROVIDER_MAP.gemini.defaultModel,
      baseUrl: null,
    });
    seen.add("gemini");
  }

  if (env.openaiKey?.trim() && !seen.has("openai")) {
    out.push({
      provider: "openai",
      apiKey: env.openaiKey.trim(),
      model: env.openaiModel,
      baseUrl: env.openaiBaseUrl,
    });
    seen.add("openai");
  }

  return out;
}

/**
 * Resolve um provedor específico (ex.: `gemini` ou `openai` para transcrição de áudio)
 * consultando primeiro `ai_provider_configs` habilitados e depois variáveis de ambiente.
 */
export async function resolveAiProviderById(providerId: AiProviderId): Promise<ResolvedAiProvider | null> {
  try {
    const { data, error } = await admin()
      .from("ai_provider_configs")
      .select("provider, api_key_enc, base_url, model, is_enabled")
      .eq("provider", providerId)
      .eq("is_enabled", true)
      .not("api_key_enc", "is", null)
      .maybeSingle();

    if (!error && data?.api_key_enc) {
      return {
        provider: providerId,
        apiKey: decrypt(data.api_key_enc),
        model: data.model || AI_PROVIDER_MAP[providerId].defaultModel,
        baseUrl: data.base_url,
      };
    }
  } catch (err) {
    console.warn(`[AI Config] Falha ao resolver provedor ${providerId}:`, err);
  }

  if (providerId === "gemini") {
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    if (geminiKey) {
      return {
        provider: "gemini",
        apiKey: geminiKey,
        model: process.env.GEMINI_MODEL?.trim() || AI_PROVIDER_MAP.gemini.defaultModel,
        baseUrl: null,
      };
    }
  } else if (providerId === "openai" && env.openaiKey?.trim()) {
    return {
      provider: "openai",
      apiKey: env.openaiKey.trim(),
      model: env.openaiModel,
      baseUrl: env.openaiBaseUrl,
    };
  }

  return null;
}
