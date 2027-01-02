import "server-only";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { TtlCache } from "@/lib/cache/server-ttl";

export const OKR_WEBHOOK_SETTINGS_KEY = "okr_webhook";

export interface OkrWebhookPlatformConfig {
  defaultWorkspaceId: string | null;
}

const DEFAULT_OKR_WEBHOOK_CONFIG: OkrWebhookPlatformConfig = {
  defaultWorkspaceId: null,
};

const UuidSchema = z.string().trim().uuid();

const okrWebhookCache = new TtlCache<OkrWebhookPlatformConfig>(10);
const CACHE_KEY = "okr_webhook_config";
const CACHE_TTL_MS = 30_000;

export function invalidateOkrWebhookConfigCache(): void {
  okrWebhookCache.delete(CACHE_KEY);
}

/**
 * Lê a configuração global do webhook de Diagnóstico de OKRs em `public.platform_settings`
 * (`key = 'okr_webhook'`), definindo o workspace padrão quando não informado na requisição.
 */
export async function getOkrWebhookConfig(): Promise<OkrWebhookPlatformConfig> {
  const cached = okrWebhookCache.get(CACHE_KEY);
  if (cached) return cached;

  try {
    const { data, error } = await admin()
      .from("platform_settings")
      .select("value")
      .eq("key", OKR_WEBHOOK_SETTINGS_KEY)
      .maybeSingle();

    if (!error && data?.value && typeof data.value === "object") {
      const val = data.value as { default_workspace_id?: unknown };
      const rawId = typeof val.default_workspace_id === "string" ? val.default_workspace_id.trim() : "";
      const parsed = rawId ? UuidSchema.safeParse(rawId) : null;
      const resolved: OkrWebhookPlatformConfig = {
        defaultWorkspaceId: parsed?.success ? parsed.data : null,
      };
      okrWebhookCache.set(CACHE_KEY, resolved, CACHE_TTL_MS);
      return resolved;
    }
  } catch {
    // Fallback silencioso caso a tabela platform_settings não esteja disponível
  }

  return DEFAULT_OKR_WEBHOOK_CONFIG;
}
