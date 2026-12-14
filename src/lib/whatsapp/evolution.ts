/**
 * Cliente da Evolution API v2 para integração com WhatsApp via QR Code / Baileys.
 * Conecta-se à instância gerenciada (ex: NexusReplay na https://evol.nexusia.work).
 */

export const DEFAULT_EVOLUTION_URL = (process.env.EVOLUTION_API_URL || "https://evol.nexusia.work").replace(/\/+$/, "");

export const DEFAULT_EVOLUTION_API_KEY =
  process.env.EVOLUTION_API_KEY || "1C49E1C072E4-4898-8306-2F3F35289F20";

export const DEFAULT_INSTANCE_NAME = process.env.EVOLUTION_INSTANCE_NAME || "NexusReplay";
export const DEFAULT_PHONE_NUMBER = process.env.EVOLUTION_PHONE_NUMBER || "5534953309898";
export const DEFAULT_MANAGER_URL =
  process.env.EVOLUTION_MANAGER_URL ||
  "https://evol.nexusia.work/manager/instance/1fe77663-64a4-412e-b088-06b84486a74c/dashboard";

/** URL pública que a Evolution API chama ao receber mensagens. */
export function evolutionWebhookUrl() {
  const base = (process.env.EVOLUTION_WEBHOOK_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://app.nexusia.work").replace(/\/+$/, "");
  // Em dev (localhost) a Evolution não alcança a máquina local: usa o domínio de produção.
  return base.includes("localhost") ? "https://app.nexusia.work/api/webhooks/evolution" : `${base}/api/webhooks/evolution`;
}

export interface EvolutionConfig {
  baseUrl?: string;
  apiKey?: string;
}

export interface EvolutionInstance {
  id: string;
  name: string;
  connectionStatus: "open" | "connecting" | "close" | "refused";
  ownerJid?: string;
  profileName?: string;
  profilePicUrl?: string;
  number?: string;
  token?: string;
  integration?: string;
  _count?: {
    Message?: number;
    Contact?: number;
    Chat?: number;
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface ConnectResponse {
  pairingCode?: string | null;
  code?: string;
  base64?: string;
  count?: number;
  instance?: { instanceName?: string; state?: string };
}

export type QrCodeResponse = ConnectResponse;
export type PairingCodeResponse = ConnectResponse;

export interface ConnectionStateResponse {
  instance?: {
    instanceName: string;
    state: "open" | "connecting" | "close" | "refused";
  };
}

export class EvolutionApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body: string,
  ) {
    super(message);
  }
}

async function evoFetch<T>(
  endpoint: string,
  options: RequestInit = {},
  cfg: EvolutionConfig = {},
  timeoutMs = 20_000,
): Promise<T> {
  const baseUrl = (cfg.baseUrl || DEFAULT_EVOLUTION_URL).replace(/\/+$/, "");
  const apiKey = cfg.apiKey || DEFAULT_EVOLUTION_API_KEY;
  const res = await fetch(`${baseUrl}${endpoint}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      apikey: apiKey,
      ...(options.headers || {}),
    },
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });

  const text = await res.text().catch(() => "");
  if (!res.ok) {
    throw new EvolutionApiError(`Evolution API HTTP ${res.status}: ${text.slice(0, 300)}`, res.status, text);
  }
  try {
    return (text ? JSON.parse(text) : {}) as T;
  } catch {
    return {} as T;
  }
}

/** Lista todas as instâncias existentes */
export async function getEvolutionInstances(): Promise<EvolutionInstance[]> {
  try {
    return await evoFetch<EvolutionInstance[]>("/instance/fetchInstances");
  } catch (err) {
    console.error("[Evolution] Falha ao listar instâncias:", err);
    return [];
  }
}

/** Dados de uma instância específica (número conectado, nome do perfil...) */
export async function getEvolutionInstance(instanceName = DEFAULT_INSTANCE_NAME): Promise<EvolutionInstance | null> {
  try {
    const list = await evoFetch<EvolutionInstance[]>(
      `/instance/fetchInstances?instanceName=${encodeURIComponent(instanceName)}`,
    );
    return list.find((i) => i.name === instanceName) ?? list[0] ?? null;
  } catch (err) {
    console.warn("[Evolution] Falha ao buscar instância:", err);
    return null;
  }
}

/** Obtém o estado de conexão atual de uma instância */
export async function getEvolutionConnectionState(
  instanceName = DEFAULT_INSTANCE_NAME,
): Promise<"open" | "connecting" | "close" | "refused" | "unknown"> {
  try {
    const res = await evoFetch<ConnectionStateResponse>(
      `/instance/connectionState/${encodeURIComponent(instanceName)}`,
    );
    return res.instance?.state ?? "close";
  } catch (err) {
    console.warn(`[Evolution] Estado não acessível para ${instanceName}:`, err);
    return "unknown";
  }
}

/** Cria uma nova instância no Evolution API */
export async function createEvolutionInstance(
  instanceName: string,
  token = DEFAULT_EVOLUTION_API_KEY,
): Promise<EvolutionInstance> {
  return await evoFetch<EvolutionInstance>("/instance/create", {
    method: "POST",
    body: JSON.stringify({
      instanceName: instanceName.trim(),
      token,
      qrcode: true,
      integration: "WHATSAPP-BAILEYS",
    }),
  });
}

/** Obtém o QR Code em base64 para pareamento */
export async function getEvolutionQrCode(instanceName = DEFAULT_INSTANCE_NAME): Promise<QrCodeResponse> {
  return await evoFetch<QrCodeResponse>(`/instance/connect/${encodeURIComponent(instanceName)}`);
}

/**
 * Solicita o código de pareamento de 8 caracteres ("Conectar com número de telefone").
 * Só funciona com a instância DESCONECTADA. Se a Evolution não devolver o código na primeira
 * tentativa (sessão de QR antiga em andamento), reinicia o socket e tenta mais uma vez.
 */
export async function getEvolutionPairingCode(
  instanceName = DEFAULT_INSTANCE_NAME,
  phoneNumber = DEFAULT_PHONE_NUMBER,
): Promise<PairingCodeResponse> {
  const cleanPhone = phoneNumber.replace(/\D/g, "");
  const path = `/instance/connect/${encodeURIComponent(instanceName)}?number=${cleanPhone}`;

  const first = await evoFetch<PairingCodeResponse>(path);
  if (first.pairingCode) return first;
  // Nunca derruba uma sessão que já está conectada
  if (first.instance?.state === "open" || (await getEvolutionConnectionState(instanceName)) === "open") return first;

  // Sessão anterior (QR) ainda ativa: encerra e pede novamente
  await logoutEvolutionInstance(instanceName);
  await new Promise((r) => setTimeout(r, 2500));
  return await evoFetch<PairingCodeResponse>(path);
}

/** Configura o Webhook da instância */
export async function setEvolutionWebhook(instanceName = DEFAULT_INSTANCE_NAME, webhookUrl = evolutionWebhookUrl()) {
  return await evoFetch(`/webhook/set/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: JSON.stringify({
      webhook: {
        enabled: true,
        url: webhookUrl,
        byEvents: false,
        base64: false,
        events: ["MESSAGES_UPSERT", "CONNECTION_UPDATE"],
      },
    }),
  });
}

/** Lê a configuração atual do webhook da instância */
export async function getEvolutionWebhook(instanceName = DEFAULT_INSTANCE_NAME) {
  try {
    return await evoFetch<{ url?: string; enabled?: boolean; events?: string[] } | null>(
      `/webhook/find/${encodeURIComponent(instanceName)}`,
    );
  } catch {
    return null;
  }
}

/** Desconecta / Realiza Logout da instância */
export async function logoutEvolutionInstance(instanceName = DEFAULT_INSTANCE_NAME): Promise<boolean> {
  try {
    await evoFetch(`/instance/logout/${encodeURIComponent(instanceName)}`, { method: "DELETE" });
    return true;
  } catch (err) {
    console.error("[Evolution] Falha ao deslogar instância:", err);
    return false;
  }
}

/** Reinicia a instância */
export async function restartEvolutionInstance(instanceName = DEFAULT_INSTANCE_NAME): Promise<boolean> {
  try {
    await evoFetch(`/instance/restart/${encodeURIComponent(instanceName)}`, { method: "POST" });
    return true;
  } catch {
    try {
      await evoFetch(`/instance/restart/${encodeURIComponent(instanceName)}`, { method: "PUT" });
      return true;
    } catch (err) {
      console.error("[Evolution] Falha ao reiniciar instância:", err);
      return false;
    }
  }
}

/** Deleta a instância */
export async function deleteEvolutionInstance(instanceName = DEFAULT_INSTANCE_NAME): Promise<boolean> {
  try {
    await evoFetch(`/instance/delete/${encodeURIComponent(instanceName)}`, { method: "DELETE" });
    return true;
  } catch (err) {
    console.error("[Evolution] Falha ao deletar instância:", err);
    return false;
  }
}

/**
 * Destino aceito pela Evolution: número (só dígitos) para JIDs "@s.whatsapp.net",
 * ou o JID completo para "@lid" (modo de endereçamento LID do WhatsApp).
 */
export function evolutionRecipient(to: string): string {
  const v = to.trim();
  if (v.includes("@")) {
    if (v.endsWith("@s.whatsapp.net")) return v.replace(/@.+$/, "").replace(/\D/g, "");
    return v;
  }
  return v.replace(/\D/g, "");
}

interface SendResult {
  key?: { id?: string; remoteJid?: string };
}

/** Envia mensagem de texto via Evolution API */
export async function sendEvolutionText(
  instanceName = DEFAULT_INSTANCE_NAME,
  to: string,
  text: string,
  cfg: EvolutionConfig = {},
): Promise<SendResult> {
  return await evoFetch<SendResult>(
    `/message/sendText/${encodeURIComponent(instanceName)}`,
    {
      method: "POST",
      body: JSON.stringify({
        number: evolutionRecipient(to),
        text,
        delay: 1200,
        linkPreview: true,
      }),
    },
    cfg,
  );
}

/** Envia imagem (por URL) com legenda via Evolution API */
export async function sendEvolutionImage(
  instanceName = DEFAULT_INSTANCE_NAME,
  to: string,
  imageUrl: string,
  caption: string | undefined,
  cfg: EvolutionConfig = {},
): Promise<SendResult> {
  return await evoFetch<SendResult>(
    `/message/sendMedia/${encodeURIComponent(instanceName)}`,
    {
      method: "POST",
      body: JSON.stringify({
        number: evolutionRecipient(to),
        mediatype: "image",
        media: imageUrl,
        caption: caption ?? "",
      }),
    },
    cfg,
  );
}

/** Envia documento (PDF/anexo por URL) com legenda via Evolution API */
export async function sendEvolutionDocument(
  instanceName = DEFAULT_INSTANCE_NAME,
  to: string,
  opts: { url: string; filename: string; caption?: string; mimetype?: string },
  cfg: EvolutionConfig = {},
): Promise<SendResult> {
  return await evoFetch<SendResult>(
    `/message/sendMedia/${encodeURIComponent(instanceName)}`,
    {
      method: "POST",
      body: JSON.stringify({
        number: evolutionRecipient(to),
        mediatype: "document",
        mimetype: opts.mimetype ?? "application/pdf",
        fileName: opts.filename,
        media: opts.url,
        caption: opts.caption ?? "",
      }),
    },
    cfg,
  );
}

/** Marca a mensagem recebida como lida (ticks azuis) */
export async function markEvolutionRead(
  instanceName: string,
  remoteJid: string,
  messageId: string,
  cfg: EvolutionConfig = {},
) {
  await evoFetch(
    `/chat/markMessageAsRead/${encodeURIComponent(instanceName)}`,
    {
      method: "POST",
      body: JSON.stringify({ readMessages: [{ remoteJid, fromMe: false, id: messageId }] }),
    },
    cfg,
  );
}

/** Busca a URL da foto de perfil de um contato do WhatsApp via Evolution API */
export async function fetchEvolutionProfilePic(
  instanceName: string,
  numberOrJid: string,
  cfg: EvolutionConfig = {},
): Promise<string | null> {
  try {
    const res = await evoFetch<{ profilePictureUrl?: string | null }>(
      `/chat/fetchProfilePictureUrl/${encodeURIComponent(instanceName)}`,
      {
        method: "POST",
        body: JSON.stringify({ number: evolutionRecipient(numberOrJid) }),
      },
      cfg,
    );
    return res.profilePictureUrl || null;
  } catch {
    return null;
  }
}

const MAX_EVOLUTION_AUDIO_BASE64_CHARS = 14_000_000; // ~10 MB em binário

/** Baixa o conteúdo em base64 de uma mensagem de mídia via Evolution API v2 (timeout 15s). */
export async function fetchEvolutionMediaBase64(
  instanceName: string,
  messageKey: { id: string; remoteJid: string; fromMe: boolean },
  cfg: EvolutionConfig = {},
): Promise<{ base64: string; mimetype?: string } | null> {
  try {
    const res = await evoFetch<{ base64?: string; mimetype?: string }>(
      `/chat/getBase64FromMediaMessage/${encodeURIComponent(instanceName)}`,
      {
        method: "POST",
        body: JSON.stringify({
          message: { key: messageKey },
          convertToMp4: false,
        }),
      },
      cfg,
      15_000,
    );
    const raw = typeof res.base64 === "string" ? res.base64.trim() : "";
    if (!raw) return null;
    const cleanBase64 = raw.replace(/^data:[^;]+;base64,/, "");
    if (!cleanBase64 || cleanBase64.length > MAX_EVOLUTION_AUDIO_BASE64_CHARS) {
      return null;
    }
    return { base64: cleanBase64, mimetype: res.mimetype };
  } catch (err) {
    console.warn("[Evolution] Falha ao baixar mídia base64:", err);
    return null;
  }
}
