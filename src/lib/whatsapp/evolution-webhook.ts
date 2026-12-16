/**
 * Normaliza o payload de webhook da Evolution API v2 (Baileys) em eventos internos
 * no mesmo formato usado pela WhatsApp Cloud API (NormalizedWaEvent).
 */
import type { NormalizedWaEvent } from "./webhook";
import type { WaReferralInfo } from "./lead-attribution";

export interface EvolutionMessageKey {
  remoteJid?: string;
  remoteJidAlt?: string;
  senderPn?: string;
  participant?: string;
  fromMe?: boolean;
  id?: string;
  addressingMode?: string;
}

export interface EvolutionMessageData {
  key?: EvolutionMessageKey;
  pushName?: string;
  message?: Record<string, unknown> | null;
  contextInfo?: Record<string, unknown> | null;
  messageType?: string;
  messageTimestamp?: number | string;
  status?: string;
}

export interface EvolutionWebhookBody {
  event?: string;
  instance?: string;
  apikey?: string;
  sender?: string;
  data?: EvolutionMessageData | EvolutionMessageData[] | { state?: string; statusReason?: number };
}

/** Identificador interno (whatsapp_accounts.phone_number_id) de uma instância Evolution. */
export function evolutionAccountId(instanceName: string) {
  return `evo:${instanceName}`;
}

export function normalizeEventName(event?: string) {
  return (event ?? "").toLowerCase().replace(/_/g, ".");
}

const IGNORED_JID = /@(g\.us|broadcast|newsletter)$/;

function digits(jid?: string) {
  return (jid ?? "").replace(/@.+$/, "").replace(/:\d+$/, "").replace(/\D/g, "");
}

/** Resolve o número real (E.164 sem +) e o JID para resposta, inclusive no modo LID. */
export function resolveSender(key: EvolutionMessageKey): { phone: string; jid: string } | null {
  const remoteJid = key.remoteJid ?? "";
  if (!remoteJid || IGNORED_JID.test(remoteJid)) return null;

  if (remoteJid.endsWith("@s.whatsapp.net")) return { phone: digits(remoteJid), jid: remoteJid };

  // Modo LID: o número real vem em remoteJidAlt / senderPn
  const alt = [key.remoteJidAlt, key.senderPn].find((j) => j && j.endsWith("@s.whatsapp.net"));
  if (alt) return { phone: digits(alt), jid: alt };

  return { phone: digits(remoteJid), jid: remoteJid };
}

type Msg = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function unwrap(message: Msg | null | undefined): Msg | null {
  if (!message) return null;
  const inner =
    message.ephemeralMessage?.message ??
    message.viewOnceMessage?.message ??
    message.viewOnceMessageV2?.message ??
    message.documentWithCaptionMessage?.message ??
    message.editedMessage?.message;
  return inner ? unwrap(inner) : message;
}

/** Extrai texto (ou um rótulo) do conteúdo da mensagem. Retorna null para mensagens a ignorar. */
export function extractContent(
  raw: Msg | null | undefined,
): {
  text: string;
  isButtonReply?: boolean;
  buttonPayload?: string;
  buttonTitle?: string;
  media?: string;
  audioMimeType?: string;
} | null {
  const m = unwrap(raw);
  if (!m) return null;
  if (m.reactionMessage || m.protocolMessage || m.pollUpdateMessage) return null;

  if (typeof m.conversation === "string" && m.conversation.trim()) return { text: m.conversation };
  if (m.extendedTextMessage?.text) return { text: String(m.extendedTextMessage.text) };

  if (m.buttonsResponseMessage) {
    const title = m.buttonsResponseMessage.selectedDisplayText ?? "";
    return { text: title, isButtonReply: true, buttonPayload: m.buttonsResponseMessage.selectedButtonId, buttonTitle: title };
  }
  if (m.templateButtonReplyMessage) {
    const title = m.templateButtonReplyMessage.selectedDisplayText ?? "";
    return { text: title, isButtonReply: true, buttonPayload: m.templateButtonReplyMessage.selectedId, buttonTitle: title };
  }
  if (m.listResponseMessage) {
    const title = m.listResponseMessage.title ?? "";
    return {
      text: title,
      isButtonReply: true,
      buttonPayload: m.listResponseMessage.singleSelectReply?.selectedRowId,
      buttonTitle: title,
    };
  }

  if (m.imageMessage) return { text: m.imageMessage.caption || "[imagem]", media: "image" };
  if (m.videoMessage) return { text: m.videoMessage.caption || "[vídeo]", media: "video" };
  if (m.documentMessage) return { text: m.documentMessage.caption || `[documento] ${m.documentMessage.fileName ?? ""}`.trim(), media: "document" };
  if (m.audioMessage) {
    const mime = typeof m.audioMessage.mimetype === "string" ? m.audioMessage.mimetype : undefined;
    return { text: "[áudio]", media: "audio", ...(mime ? { audioMimeType: mime } : {}) };
  }
  if (m.stickerMessage) return { text: "[figurinha]", media: "sticker" };
  if (m.locationMessage) return { text: "[localização]", media: "location" };
  if (m.contactMessage || m.contactsArrayMessage) return { text: "[contato]", media: "contact" };

  return null;
}

function extractEvolutionReferral(data: EvolutionMessageData): WaReferralInfo | undefined {
  const m = unwrap(data.message as Msg);
  const ctx =
    (m?.extendedTextMessage?.contextInfo as Msg | undefined) ??
    (m?.imageMessage?.contextInfo as Msg | undefined) ??
    (m?.videoMessage?.contextInfo as Msg | undefined) ??
    (data.contextInfo as Msg | undefined);
  const ad = (ctx?.externalAdReply as Msg | undefined) ?? (ctx?.ctwaContext as Msg | undefined);
  if (!ad || typeof ad !== "object") return undefined;

  const sourceUrl = typeof ad.sourceUrl === "string" ? ad.sourceUrl : typeof ad.source_url === "string" ? ad.source_url : null;
  const sourceType = typeof ad.sourceType === "string" ? ad.sourceType : typeof ad.source_type === "string" ? ad.source_type : null;
  const sourceId = typeof ad.sourceId === "string" ? ad.sourceId : typeof ad.source_id === "string" ? ad.source_id : null;
  const sourceApp = typeof ad.sourceApp === "string" ? ad.sourceApp : typeof ad.source_app === "string" ? ad.source_app : null;
  const headline = typeof ad.title === "string" ? ad.title : typeof ad.headline === "string" ? ad.headline : null;
  const body = typeof ad.body === "string" ? ad.body : null;
  const ctwaClid = typeof ad.ctwaClid === "string" ? ad.ctwaClid : typeof ad.ctwa_clid === "string" ? ad.ctwa_clid : null;

  if (!sourceUrl && !sourceType && !sourceId && !sourceApp && !headline && !ctwaClid) {
    return undefined;
  }
  return { sourceUrl, sourceType, sourceId, sourceApp, headline, body, ctwaClid };
}

/** Converte um webhook da Evolution em eventos de mensagem normalizados. */
export function normalizeEvolutionWebhook(body: EvolutionWebhookBody): NormalizedWaEvent[] {
  const out: NormalizedWaEvent[] = [];
  if (normalizeEventName(body.event) !== "messages.upsert") return out;

  const instance = body.instance || "";
  const items = (Array.isArray(body.data) ? body.data : [body.data]) as EvolutionMessageData[];

  for (const d of items) {
    if (!d?.key?.id) continue;
    const sender = resolveSender(d.key);
    if (!sender) continue;
    const content = extractContent(d.message as Msg);
    if (!content) continue;
    const referral = d.key.fromMe ? undefined : extractEvolutionReferral(d);

    const ts = Number(d.messageTimestamp);
    out.push({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: evolutionAccountId(instance),
      from: sender.phone,
      jid: sender.jid,
      remoteJid: d.key.remoteJid,
      fromMe: Boolean(d.key.fromMe),
      name: d.key.fromMe ? undefined : d.pushName || undefined,
      mid: d.key.id,
      timestamp: ts ? ts * 1000 : Date.now(),
      text: content.text,
      isButtonReply: content.isButtonReply,
      buttonPayload: content.buttonPayload,
      buttonTitle: content.buttonTitle,
      ...(referral ? { referral } : {}),
      ...(content.media ? { mediaType: content.media } : {}),
      ...(content.audioMimeType ? { audioMimeType: content.audioMimeType } : {}),
      ...(content.media && d.key.remoteJid
        ? {
            waMessageKey: {
              id: d.key.id,
              remoteJid: d.key.remoteJid,
              fromMe: Boolean(d.key.fromMe),
            },
          }
        : {}),
    });
  }
  return out;
}
