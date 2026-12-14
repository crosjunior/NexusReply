"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { decrypt, encrypt } from "@/lib/crypto";
import { AI_PROVIDERS, AI_PROVIDER_MAP, isAiProviderId, type AiProviderId } from "@/lib/ai/providers";
import { listProviderModels, testProviderConnection } from "@/lib/ai/client";
import { invalidateAiProviderCache } from "@/lib/ai/global-config";
import { isPlatformSuperAdmin } from "@/lib/platform/super-admin";

function ensureSuperAdmin(email?: string | null) {
  if (!isPlatformSuperAdmin(email)) {
    throw new Error("Acesso não autorizado. Apenas o Admin Global pode configurar provedores de IA.");
  }
}

function maskKey(key: string): string {
  const s = key.trim();
  if (s.length <= 8) return "••••••••";
  return `${s.slice(0, 5)}••••${s.slice(-4)}`;
}

export interface AiProviderState {
  provider: AiProviderId;
  displayName: string;
  model: string;
  baseUrl: string;
  hasKey: boolean;
  maskedKey: string | null;
  isEnabled: boolean;
  isDefault: boolean;
  status: "unconfigured" | "connected" | "error";
  lastValidatedAt: string | null;
  lastError: string | null;
}

export async function listAiProviderConfigs(): Promise<{
  providers: AiProviderState[];
  migrationPending: boolean;
}> {
  const { user } = await requireSession();
  ensureSuperAdmin(user.email);

  const { data, error } = await admin().from("ai_provider_configs").select("*");
  if (error) {
    return {
      migrationPending: true,
      providers: AI_PROVIDERS.map((meta) => ({
        provider: meta.id,
        displayName: meta.name,
        model: meta.defaultModel,
        baseUrl: meta.defaultBaseUrl,
        hasKey: false,
        maskedKey: null,
        isEnabled: false,
        isDefault: meta.id === "gemini",
        status: "unconfigured",
        lastValidatedAt: null,
        lastError: null,
      })),
    };
  }

  const byId = new Map((data ?? []).map((r) => [r.provider as string, r]));
  const hasAnyDefault = (data ?? []).some((r) => Boolean(r.is_default));

  const providers: AiProviderState[] = AI_PROVIDERS.map((meta) => {
    const row = byId.get(meta.id);
    let maskedKey: string | null = null;
    if (row?.api_key_enc) {
      try {
        maskedKey = maskKey(decrypt(row.api_key_enc));
      } catch {
        maskedKey = "••••";
      }
    }
    return {
      provider: meta.id,
      displayName: row?.display_name || meta.name,
      model: row?.model || meta.defaultModel,
      baseUrl: row?.base_url || meta.defaultBaseUrl,
      hasKey: Boolean(row?.api_key_enc),
      maskedKey,
      isEnabled: Boolean(row?.is_enabled),
      isDefault: row ? Boolean(row.is_default) : !hasAnyDefault && meta.id === "gemini",
      status: (row?.status as AiProviderState["status"]) || "unconfigured",
      lastValidatedAt: row?.last_validated_at ?? null,
      lastError: row?.last_error ?? null,
    };
  });

  return { providers, migrationPending: false };
}

export async function fetchProviderModelsAction(input: {
  provider: string;
  apiKey?: string;
  baseUrl?: string;
}) {
  const { user } = await requireSession();
  ensureSuperAdmin(user.email);
  if (!isAiProviderId(input.provider)) {
    return { ok: false as const, error: "Provedor inválido." };
  }

  let keyToUse = input.apiKey?.trim() || "";
  if (!keyToUse) {
    const { data: existing } = await admin()
      .from("ai_provider_configs")
      .select("api_key_enc")
      .eq("provider", input.provider)
      .maybeSingle();
    if (existing?.api_key_enc) keyToUse = decrypt(existing.api_key_enc);
  }

  if (!keyToUse) {
    return { ok: false as const, error: "Informe a API Key para buscar os modelos disponíveis na sua conta." };
  }

  return await listProviderModels({
    provider: input.provider,
    apiKey: keyToUse,
    baseUrl: input.baseUrl,
  });
}

export async function testAiProviderAction(input: {
  provider: string;
  apiKey?: string;
  model: string;
  baseUrl?: string;
}) {
  const { user, workspaceId } = await requireSession();
  ensureSuperAdmin(user.email);
  if (!isAiProviderId(input.provider)) {
    return { ok: false, latencyMs: 0, error: "Provedor inválido." };
  }

  const db = admin();
  let keyToUse = input.apiKey?.trim() || "";
  if (!keyToUse) {
    const { data: existing } = await db
      .from("ai_provider_configs")
      .select("api_key_enc")
      .eq("provider", input.provider)
      .maybeSingle();
    if (existing?.api_key_enc) keyToUse = decrypt(existing.api_key_enc);
  }

  if (!keyToUse) {
    return { ok: false, latencyMs: 0, error: "Informe a chave de API (API Key) para validar a conexão." };
  }

  const model = input.model.trim() || AI_PROVIDER_MAP[input.provider].defaultModel;
  const res = await testProviderConnection({
    provider: input.provider,
    apiKey: keyToUse,
    model,
    baseUrl: input.baseUrl,
    workspaceId,
  });

  // Atualiza status se o registro já existir
  await db
    .from("ai_provider_configs")
    .update({
      status: res.ok ? "connected" : "error",
      last_validated_at: new Date().toISOString(),
      last_error: res.ok ? null : res.error,
      updated_at: new Date().toISOString(),
    })
    .eq("provider", input.provider);

  revalidatePath("/app/admin");
  return res;
}

export async function saveAiProviderAction(input: {
  provider: string;
  apiKey?: string;
  model: string;
  baseUrl?: string;
  isEnabled: boolean;
  isDefault: boolean;
  validateBeforeSave?: boolean;
}) {
  const { user, workspaceId } = await requireSession();
  ensureSuperAdmin(user.email);
  if (!isAiProviderId(input.provider)) {
    return { ok: false, error: "Provedor inválido." };
  }

  const db = admin();
  const meta = AI_PROVIDER_MAP[input.provider];
  const model = input.model.trim() || meta.defaultModel;
  const baseUrl = input.baseUrl?.trim() || meta.defaultBaseUrl;

  const { data: existing } = await db
    .from("ai_provider_configs")
    .select("*")
    .eq("provider", input.provider)
    .maybeSingle();

  let plainKey = input.apiKey?.trim() || "";
  let apiKeyEnc: string | null = existing?.api_key_enc ?? null;
  if (plainKey) {
    apiKeyEnc = encrypt(plainKey);
  } else if (apiKeyEnc) {
    plainKey = decrypt(apiKeyEnc);
  }

  if (!apiKeyEnc && (input.isEnabled || input.isDefault)) {
    return { ok: false, error: "Informe e valide uma API Key antes de disponibilizar este provedor." };
  }

  let status: "unconfigured" | "connected" | "error" = existing?.status || "unconfigured";
  let lastValidatedAt: string | null = existing?.last_validated_at ?? null;
  let lastError: string | null = existing?.last_error ?? null;
  let latencyMs: number | undefined;

  if (plainKey && (input.validateBeforeSave || Boolean(input.apiKey?.trim()))) {
    const check = await testProviderConnection({
      provider: input.provider,
      apiKey: plainKey,
      model,
      baseUrl,
      workspaceId,
    });
    latencyMs = check.latencyMs;
    lastValidatedAt = new Date().toISOString();
    if (check.ok) {
      status = "connected";
      lastError = null;
    } else {
      status = "error";
      lastError = check.error;
      // Salva o erro no registro se já existir, mas bloqueia ativação
      if (existing) {
        await db
          .from("ai_provider_configs")
          .update({
            status: "error",
            last_validated_at: lastValidatedAt,
            last_error: lastError,
            updated_at: new Date().toISOString(),
          })
          .eq("provider", input.provider);
      }
      return { ok: false, error: `Falha ao validar conexão: ${check.error}` };
    }
  }

  const isDefault = Boolean(input.isDefault);
  const isEnabled = isDefault ? true : Boolean(input.isEnabled);

  if (isDefault) {
    await db.from("ai_provider_configs").update({ is_default: false }).neq("provider", input.provider);
  }

  const { error } = await db.from("ai_provider_configs").upsert(
    {
      provider: input.provider,
      display_name: meta.name,
      api_key_enc: apiKeyEnc,
      base_url: baseUrl === meta.defaultBaseUrl ? null : baseUrl,
      model,
      is_enabled: isEnabled,
      is_default: isDefault,
      status,
      last_validated_at: lastValidatedAt,
      last_error: lastError,
      updated_by: user.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "provider" },
  );

  if (error) return { ok: false, error: error.message };

  invalidateAiProviderCache();
  revalidatePath("/app/admin");
  return { ok: true, latencyMs };
}

export async function setDefaultAiProviderAction(provider: string) {
  const { user } = await requireSession();
  ensureSuperAdmin(user.email);
  if (!isAiProviderId(provider)) return { ok: false, error: "Provedor inválido." };

  const db = admin();
  const { data: existing } = await db
    .from("ai_provider_configs")
    .select("id, api_key_enc")
    .eq("provider", provider)
    .maybeSingle();

  if (!existing?.api_key_enc) {
    return { ok: false, error: "Configure e valide a API Key deste provedor antes de defini-lo como padrão." };
  }

  await db.from("ai_provider_configs").update({ is_default: false }).neq("provider", provider);
  const { error } = await db
    .from("ai_provider_configs")
    .update({ is_default: true, is_enabled: true, updated_at: new Date().toISOString(), updated_by: user.id })
    .eq("provider", provider);

  if (error) return { ok: false, error: error.message };

  invalidateAiProviderCache();
  revalidatePath("/app/admin");
  return { ok: true };
}

export async function toggleAiProviderEnabledAction(provider: string, enabled: boolean) {
  const { user } = await requireSession();
  ensureSuperAdmin(user.email);
  if (!isAiProviderId(provider)) return { ok: false, error: "Provedor inválido." };

  const db = admin();
  const { data: existing } = await db
    .from("ai_provider_configs")
    .select("id, api_key_enc, is_default")
    .eq("provider", provider)
    .maybeSingle();

  if (enabled && !existing?.api_key_enc) {
    return { ok: false, error: "Configure e valide uma API Key primeiro." };
  }

  const { error } = await db
    .from("ai_provider_configs")
    .update({
      is_enabled: enabled,
      is_default: enabled ? existing?.is_default ?? false : false,
      updated_at: new Date().toISOString(),
      updated_by: user.id,
    })
    .eq("provider", provider);

  if (error) return { ok: false, error: error.message };

  invalidateAiProviderCache();
  revalidatePath("/app/admin");
  return { ok: true };
}
