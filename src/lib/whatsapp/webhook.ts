/**
 * Normaliza o payload de webhook da WhatsApp Cloud API da Meta em eventos internos.
 */

import type { WaReferralInfo } from "./lead-attribution";

export type NormalizedWaEvent =
  | {
      kind: "wa_message";
      phoneNumberId: string;
      wabaId?: string;
      from: string; // nmero de telefone de quem enviou (ex: "5511999999999")
      name?: string; // nome de exibio do perfil do usurio
      mid: string; // identificador da mensagem (wamid.xxx)
      timestamp: number;
      text: string;
      isButtonReply?: boolean;
      buttonPayload?: string; // payload codificado (ex: rf1|flowId|nodeId|handleId)
      buttonTitle?: string;
      /** "evolution" quando vem da Evolution API (Baileys); ausente = Cloud API */
      provider?: "cloud" | "evolution";
      /** JID para resposta (pode ser "...@lid") */
      jid?: string;
      /** remoteJid original da mensagem (usado para marcar como lida) */
      remoteJid?: string;
      /** Mensagem enviada pelo próprio número (celular/WhatsApp Web ou eco do bot) */
      fromMe?: boolean;
      /** Tipo de mídia quando houver (ex.: "audio", "image", "document") */
      mediaType?: string;
      /** MIME type do áudio recebido (ex.: "audio/ogg; codecs=opus") */
      audioMimeType?: string;
      /** Chave completa da Evolution API para download da mídia sob demanda */
      waMessageKey?: { id: string; remoteJid: string; fromMe: boolean };
      /** Metadados de anúncio Click-to-WhatsApp (Instagram / Meta Ads) quando presentes */
      referral?: WaReferralInfo;
    }
  | {
      kind: "ignored";
      phoneNumberId: string;
      reason: string;
      timestamp: number;
    };

interface RawWaEntry {
  id: string; // WABA ID
  changes?: Array<{
    field: string;
    value: {
      messaging_product: string;
      metadata: {
        display_phone_number?: string;
        phone_number_id: string;
      };
      contacts?: Array<{
        profile?: { name?: string };
        wa_id: string;
      }>;
      messages?: Array<{
        from: string;
        id: string;
        timestamp: string;
        type: string;
        text?: { body: string };
        interactive?: {
          type: "button_reply" | "list_reply";
          button_reply?: { id: string; title: string };
          list_reply?: { id: string; title: string; description?: string };
        };
        image?: { id: string; caption?: string; mime_type?: string };
        referral?: {
          source_url?: string;
          source_type?: string;
          source_id?: string;
          headline?: string;
          body?: string;
          ctwa_clid?: string;
        };
      }>;
      statuses?: Array<{
        id: string;
        status: string;
        timestamp: string;
        recipient_id: string;
      }>;
    };
  }>;
}

export function normalizeWaWebhook(body: { object?: string; entry?: RawWaEntry[] }): NormalizedWaEvent[] {
  const out: NormalizedWaEvent[] = [];
  if (body.object !== "whatsapp_business_account") return out;

  for (const entry of body.entry ?? []) {
    const wabaId = String(entry.id);

    for (const ch of entry.changes ?? []) {
      if (ch.field !== "messages") continue;
      const val = ch.value;
      if (!val || !val.metadata) continue;

      const phoneNumberId = val.metadata.phone_number_id;

      // Ignora atualizaes de status de envio/leitura
      if (val.statuses && (!val.messages || val.messages.length === 0)) {
        out.push({
          kind: "ignored",
          phoneNumberId,
          reason: "status_update",
          timestamp: Date.now(),
        });
        continue;
      }

      const contactsMap = new Map<string, string>();
      for (const c of val.contacts ?? []) {
        if (c.profile?.name) {
          contactsMap.set(c.wa_id, c.profile.name);
        }
      }

      for (const m of val.messages ?? []) {
        const timestamp = Number(m.timestamp) * 1000 || Date.now();
        const from = m.from;
        const name = contactsMap.get(from);
        const mid = m.id;
        const referral: WaReferralInfo | undefined = m.referral
          ? {
              sourceUrl: m.referral.source_url ?? null,
              sourceType: m.referral.source_type ?? null,
              sourceId: m.referral.source_id ?? null,
              headline: m.referral.headline ?? null,
              body: m.referral.body ?? null,
              ctwaClid: m.referral.ctwa_clid ?? null,
            }
          : undefined;

        if (m.type === "interactive" && m.interactive) {
          const btn = m.interactive.button_reply || m.interactive.list_reply;
          out.push({
            kind: "wa_message",
            phoneNumberId,
            wabaId,
            from,
            name,
            mid,
            timestamp,
            text: btn?.title ?? "",
            isButtonReply: true,
            buttonPayload: btn?.id,
            buttonTitle: btn?.title,
            ...(referral ? { referral } : {}),
          });
        } else if (m.type === "text" && m.text) {
          out.push({
            kind: "wa_message",
            phoneNumberId,
            wabaId,
            from,
            name,
            mid,
            timestamp,
            text: m.text.body,
            ...(referral ? { referral } : {}),
          });
        } else if (m.type === "image") {
          out.push({
            kind: "wa_message",
            phoneNumberId,
            wabaId,
            from,
            name,
            mid,
            timestamp,
            text: m.image?.caption ?? "[imagem]",
            ...(referral ? { referral } : {}),
          });
        } else {
          out.push({
            kind: "wa_message",
            phoneNumberId,
            wabaId,
            from,
            name,
            mid,
            timestamp,
            text: `[${m.type}]`,
            ...(m.type === "audio" ? { mediaType: "audio" } : {}),
            ...(referral ? { referral } : {}),
          });
        }
      }
    }
  }

  return out;
}

export function dedupeWaKey(e: NormalizedWaEvent): string {
  if (e.kind === "wa_message") {
    return `wa:msg:${e.mid}`;
  }
  return `wa:${e.phoneNumberId}:${e.timestamp}:${e.reason}`;
}
