import "server-only";
import { admin } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import { env } from "@/lib/env";
import { callLlmWithUsage } from "@/lib/ai/client";
import { resolveActiveAiProvider, resolveFallbackAiProviders } from "@/lib/ai/global-config";
import {
  classifyAiError,
  getAiHealthSnapshot,
  hasRecentAiSuccess,
  isAiCurrentlyDegraded,
  onAiHealthReset,
  recordAiHealthFailure,
  recordAiHealthSuccess,
} from "@/lib/ai/health";
import { TtlCache } from "@/lib/cache/server-ttl";
import { resolveChannelRouting } from "@/lib/crm/areas";
import { getPlatformSupportEmail } from "@/lib/platform/super-admin";
import { loadWorkspaceSettingsCached } from "@/lib/workspace/features";
import { DEFAULT_EVOLUTION_API_KEY, DEFAULT_EVOLUTION_URL } from "@/lib/whatsapp/evolution";
import {
  formatPhoneDisplay,
  matchPhoneDigits,
  normalizePhoneDigits,
  type WebchatFallbackContact,
} from "./fallback-helpers";

export interface WhatsappHealthResult {
  active: boolean;
  provider: "evolution" | "meta" | null;
  phoneNumber: string | null;
  displayPhone: string | null;
  reason: string;
}

export interface AiAvailabilityResult {
  available: boolean;
  reason: string;
}

interface WhatsappAccountRow {
  id: string;
  provider?: string | null;
  status?: string | null;
  display_phone_number?: string | null;
  phone_number_id?: string | null;
  instance_name?: string | null;
  api_url?: string | null;
  access_token_enc?: string | null;
}

const waHealthCache = new TtlCache<WhatsappHealthResult>(200);
const aiProbeCache = new TtlCache<AiAvailabilityResult>(10);
let inflightAiProbe: Promise<AiAvailabilityResult> | null = null;

onAiHealthReset(() => {
  aiProbeCache.clear();
  inflightAiProbe = null;
});

export function clearWebchatServiceHealthCaches() {
  waHealthCache.clear();
  aiProbeCache.clear();
  inflightAiProbe = null;
}

async function probeEvolutionInstance(opts: {
  instanceName: string;
  baseUrl?: string | null;
  apiKey?: string | null;
}): Promise<{ ok: boolean; reason: string }> {
  const baseUrl = (opts.baseUrl?.trim() || DEFAULT_EVOLUTION_URL).replace(/\/+$/, "");
  const apiKey = opts.apiKey?.trim() || DEFAULT_EVOLUTION_API_KEY;
  try {
    const res = await fetch(
      `${baseUrl}/instance/connectionState/${encodeURIComponent(opts.instanceName)}`,
      {
        headers: { apikey: apiKey },
        cache: "no-store",
        signal: AbortSignal.timeout(3_000),
      },
    );
    if (!res.ok) {
      return { ok: false, reason: `evolution_http_${res.status}` };
    }
    const json = (await res.json().catch(() => ({}))) as {
      instance?: { state?: string };
      state?: string;
    };
    const state = json?.instance?.state ?? json?.state ?? "close";
    return state === "open"
      ? { ok: true, reason: "evolution_open" }
      : { ok: false, reason: `evolution_${state}` };
  } catch {
    return { ok: false, reason: "evolution_unreachable" };
  }
}

async function probeMetaAccount(opts: {
  phoneNumberId: string;
  accessToken: string;
}): Promise<{ ok: boolean; reason: string }> {
  try {
    const res = await fetch(
      `https://graph.facebook.com/${env.graphVersion}/${encodeURIComponent(opts.phoneNumberId)}?fields=id`,
      {
        headers: { Authorization: `Bearer ${opts.accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(3_000),
      },
    );
    return res.ok
      ? { ok: true, reason: "meta_connected" }
      : { ok: false, reason: `meta_http_${res.status}` };
  } catch {
    return { ok: false, reason: "meta_unreachable" };
  }
}

function safeDecryptToken(enc?: string | null): string | null {
  if (!enc) return null;
  try {
    return decrypt(enc);
  } catch {
    return null;
  }
}

/**
 * Verifica em tempo real se o serviço de WhatsApp do workspace está realmente ativo e funcionando
 * (Evolution API com estado `open` ou Meta Cloud API respondendo com token válido).
 * Fail-closed: em caso de desconexão, ausência de conta ativa ou erro de rede, retorna `active: false`.
 */
export async function checkWorkspaceWhatsappHealth(
  workspaceId: string,
  preferredNumber?: string | null,
  opts: { bypassCache?: boolean } = {},
): Promise<WhatsappHealthResult> {
  const cleanPreferred = normalizePhoneDigits(preferredNumber);
  const cacheKey = `${workspaceId}:${cleanPreferred || "*"}`;

  if (!opts.bypassCache) {
    const hit = waHealthCache.get(cacheKey);
    if (hit) return hit;
  }

  const db = admin();
  const { data: rows, error } = await db
    .from("whatsapp_accounts")
    .select("id, provider, status, display_phone_number, phone_number_id, instance_name, api_url, access_token_enc")
    .eq("workspace_id", workspaceId)
    .eq("status", "active")
    .not("phone_number_id", "like", "deleted:%");

  const accounts = (!error && Array.isArray(rows) ? rows : []) as WhatsappAccountRow[];
  if (accounts.length === 0) {
    const res: WhatsappHealthResult = {
      active: false,
      provider: null,
      phoneNumber: null,
      displayPhone: null,
      reason: "no_active_whatsapp_account",
    };
    waHealthCache.set(cacheKey, res, 20_000);
    return res;
  }

  let candidates = accounts;
  if (cleanPreferred) {
    const matched = accounts.filter((a) => matchPhoneDigits(a.display_phone_number, cleanPreferred));
    if (matched.length === 0) {
      const res: WhatsappHealthResult = {
        active: false,
        provider: null,
        phoneNumber: null,
        displayPhone: null,
        reason: "configured_number_not_connected",
      };
      waHealthCache.set(cacheKey, res, 20_000);
      return res;
    }
    candidates = matched;
  }

  let lastReason = "whatsapp_inactive";
  for (const acc of candidates) {
    const isEvolution = acc.provider === "evolution" || String(acc.phone_number_id ?? "").startsWith("evo:");
    if (isEvolution) {
      const instanceName =
        acc.instance_name?.trim() ||
        String(acc.phone_number_id ?? "").replace(/^evo:/, "").trim();
      if (!instanceName) {
        lastReason = "evolution_missing_instance";
        continue;
      }
      const apiKey = safeDecryptToken(acc.access_token_enc) ?? DEFAULT_EVOLUTION_API_KEY;
      const probe = await probeEvolutionInstance({
        instanceName,
        baseUrl: acc.api_url,
        apiKey,
      });
      if (probe.ok) {
        const digits = cleanPreferred || normalizePhoneDigits(acc.display_phone_number);
        const res: WhatsappHealthResult = {
          active: true,
          provider: "evolution",
          phoneNumber: digits || null,
          displayPhone: formatPhoneDisplay(digits || acc.display_phone_number),
          reason: probe.reason,
        };
        waHealthCache.set(cacheKey, res, 30_000);
        return res;
      }
      lastReason = probe.reason;
    } else {
      const token = safeDecryptToken(acc.access_token_enc);
      if (!acc.phone_number_id || !token) {
        lastReason = "meta_missing_credentials";
        continue;
      }
      const probe = await probeMetaAccount({
        phoneNumberId: acc.phone_number_id,
        accessToken: token,
      });
      if (probe.ok) {
        const digits = cleanPreferred || normalizePhoneDigits(acc.display_phone_number);
        const res: WhatsappHealthResult = {
          active: true,
          provider: "meta",
          phoneNumber: digits || null,
          displayPhone: formatPhoneDisplay(digits || acc.display_phone_number),
          reason: probe.reason,
        };
        waHealthCache.set(cacheKey, res, 30_000);
        return res;
      }
      lastReason = probe.reason;
    }
  }

  const failedRes: WhatsappHealthResult = {
    active: false,
    provider: null,
    phoneNumber: null,
    displayPhone: null,
    reason: lastReason,
  };
  waHealthCache.set(cacheKey, failedRes, 20_000);
  return failedRes;
}

/**
 * Verifica se há pelo menos um provedor de IA configurado e operante para o chatbot.
 * - Se uma chamada real de IA teve sucesso nos últimos 3 min, evita probe extra (custo zero).
 * - Se o circuito está degradado (ex.: HTTP 402 créditos esgotados), retorna imediatamente `available: false`.
 * - Caso contrário, faz um probe mínimo deduplicado (maxTokens: 4, timeout: 4.5s) e guarda em cache.
 */
export async function checkWebchatAiAvailability(
  opts: { bypassCache?: boolean } = {},
): Promise<AiAvailabilityResult> {
  const active = await resolveActiveAiProvider();
  if (!active) {
    return { available: false, reason: "no_provider" };
  }

  if (!opts.bypassCache) {
    if (isAiCurrentlyDegraded()) {
      const snap = getAiHealthSnapshot();
      return { available: false, reason: snap.reason };
    }
    if (hasRecentAiSuccess(3 * 60_000)) {
      return { available: true, reason: "recent_success" };
    }
    const cached = aiProbeCache.get("global");
    if (cached) return cached;
  }

  if (inflightAiProbe) return inflightAiProbe;

  inflightAiProbe = (async (): Promise<AiAvailabilityResult> => {
    const candidates = [active, ...(await resolveFallbackAiProviders(active.provider))];
    let lastErr: unknown = null;

    for (const provider of candidates) {
      try {
        // Modelos com raciocínio interno (ex.: Gemini 3.5 Flash-Lite) precisam de >= 32 tokens
        // para não encerrar com finishReason=MAX_TOKENS e texto vazio.
        const res = await callLlmWithUsage({
          provider: provider.provider,
          apiKey: provider.apiKey,
          model: provider.model,
          baseUrl: provider.baseUrl,
          systemPrompt: "Responda apenas OK.",
          history: [{ role: "user", content: "OK" }],
          temperature: 0,
          maxTokens: 32,
          timeoutMs: 8_000,
          source: "webchat_health_probe",
        });
        if (res.text.trim()) {
          recordAiHealthSuccess(provider.provider);
          const ok: AiAvailabilityResult = { available: true, reason: "probe_ok" };
          aiProbeCache.set("global", ok, 180_000);
          return ok;
        }
        lastErr = new Error(`Resposta vazia no probe (${provider.provider}/${provider.model})`);
      } catch (err) {
        lastErr = err;
        console.warn(
          `[webchat/health] probe IA falhou (${provider.provider}/${provider.model}):`,
          err instanceof Error ? err.message : err,
        );
      }
    }

    recordAiHealthFailure(lastErr ?? new Error("Nenhum provedor de IA respondeu"), active.provider);
    const reason = classifyAiError(lastErr);
    const down: AiAvailabilityResult = { available: false, reason };
    aiProbeCache.set("global", down, 45_000);
    return down;
  })().finally(() => {
    inflightAiProbe = null;
  });

  return inflightAiProbe;
}

async function resolveWorkspaceOwnerEmail(workspaceId: string): Promise<string | null> {
  try {
    const db = admin();
    const { data: members } = await db
      .from("workspace_members")
      .select("user_id, role")
      .eq("workspace_id", workspaceId)
      .in("role", ["owner", "admin"])
      .limit(3);

    const owner = (members ?? []).find((m) => m.role === "owner") ?? members?.[0];
    if (!owner?.user_id) return null;

    const { data } = await db.auth.admin.getUserById(String(owner.user_id));
    const email = data?.user?.email?.trim();
    return email && email.includes("@") ? email : null;
  } catch {
    return null;
  }
}

/**
 * Resolve os dados de contato oficiais do shopping / empreendimento / workspace
 * (telefone, e-mail de atendimento geral, endereço e status verificado do WhatsApp).
 */
export async function resolveWebchatFallbackContacts(
  workspaceId: string,
  opts: {
    whatsappNumber?: string | null;
    whatsappBridgeEnabled?: boolean;
    empreendimentoId?: string | null;
    bypassWhatsappCache?: boolean;
  } = {},
): Promise<WebchatFallbackContact> {
  const db = admin();
  const wsSettings = await loadWorkspaceSettingsCached(workspaceId);
  const webchatRouting = resolveChannelRouting(null, wsSettings, "webchat");
  const targetEmpId = opts.empreendimentoId || webchatRouting.empreendimento_id || null;

  const [wsRes, sitesRes, empsRes, waHealth] = await Promise.all([
    db.from("workspaces").select("name").eq("id", workspaceId).maybeSingle(),
    db.from("cms_sites").select("name, empreendimento_id, settings").eq("workspace_id", workspaceId).limit(5),
    db
      .from("empreendimentos")
      .select("id, nome, contatos, ativo, ordem")
      .eq("workspace_id", workspaceId)
      .eq("ativo", true)
      .order("ordem", { ascending: true })
      .limit(10),
    opts.whatsappBridgeEnabled === false
      ? Promise.resolve<WhatsappHealthResult>({
          active: false,
          provider: null,
          phoneNumber: null,
          displayPhone: null,
          reason: "bridge_disabled",
        })
      : checkWorkspaceWhatsappHealth(workspaceId, opts.whatsappNumber, {
          bypassCache: opts.bypassWhatsappCache,
        }),
  ]);

  const sites = (sitesRes.data ?? []) as Array<{
    name?: string | null;
    empreendimento_id?: string | null;
    settings?: { telefone?: string | null; email?: string | null; endereco?: string | null } | null;
  }>;
  const emps = (empsRes.data ?? []) as Array<{
    id: string;
    nome?: string | null;
    contatos?: {
      telefone?: string | null;
      email?: string | null;
      endereco_completo?: string | null;
    } | null;
  }>;

  const matchedEmp =
    (targetEmpId ? emps.find((e) => e.id === targetEmpId) : null) ??
    (sites.find((s) => s.empreendimento_id)?.empreendimento_id
      ? emps.find((e) => e.id === sites.find((s) => s.empreendimento_id)?.empreendimento_id)
      : null) ??
    emps[0] ??
    null;

  const matchedSite =
    (matchedEmp ? sites.find((s) => s.empreendimento_id === matchedEmp.id) : null) ?? sites[0] ?? null;

  const unitName =
    matchedEmp?.nome?.trim() ||
    matchedSite?.name?.trim() ||
    (wsRes.data?.name as string | null)?.trim() ||
    "Atendimento";

  const phone =
    formatPhoneDisplay(matchedEmp?.contatos?.telefone) ||
    formatPhoneDisplay(matchedSite?.settings?.telefone) ||
    null;

  let email =
    matchedEmp?.contatos?.email?.trim() ||
    matchedSite?.settings?.email?.trim() ||
    getPlatformSupportEmail() ||
    null;

  if (!email) {
    email = await resolveWorkspaceOwnerEmail(workspaceId);
  }

  const address =
    matchedEmp?.contatos?.endereco_completo?.trim() ||
    matchedSite?.settings?.endereco?.trim() ||
    null;

  const whatsappActive = Boolean(
    opts.whatsappBridgeEnabled !== false && waHealth.active && waHealth.phoneNumber,
  );
  const whatsappNumber = whatsappActive ? waHealth.phoneNumber : null;
  const whatsappDisplay = whatsappActive ? waHealth.displayPhone : null;
  const whatsappUrl = whatsappActive && whatsappNumber ? `https://wa.me/${whatsappNumber}` : null;

  return {
    unitName,
    phone,
    email,
    address,
    whatsappActive,
    whatsappNumber,
    whatsappDisplay,
    whatsappUrl,
  };
}
