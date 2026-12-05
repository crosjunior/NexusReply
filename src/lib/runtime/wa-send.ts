import "server-only";
import { sendWaMessage, sendWaText } from "../whatsapp/api";
import { sendEvolutionImage, sendEvolutionText, type EvolutionConfig } from "../whatsapp/evolution";
import type { OutboundMessage } from "../engine/types";
import type { RunContext, WaAccountRow } from "./types";

/** Conta WhatsApp conectada pela Evolution API (Baileys) em vez da Cloud API da Meta. */
export function isEvolutionAccount(acc: Pick<WaAccountRow, "phone_number_id" | "provider">) {
  return acc.provider === "evolution" || acc.phone_number_id.startsWith("evo:");
}

function evoTarget(acc: WaAccountRow, token: string): { instance: string; cfg: EvolutionConfig } {
  return {
    instance: acc.instance_name || acc.phone_number_id.replace(/^evo:/, ""),
    cfg: { baseUrl: acc.api_url || undefined, apiKey: token },
  };
}

function evoRecipient(ctx: RunContext) {
  return ctx.contact.wa_jid || ctx.contact.phone_number || "";
}

/** Botões/quick replies não são confiáveis no Baileys: vira lista numerada no texto. */
export function messageToPlainText(message: OutboundMessage): string {
  const lines: string[] = [];
  if (message.text) lines.push(message.text);
  const options = [
    ...(message.buttons ?? []).map((b) => (b.type === "url" && b.url ? `${b.title}: ${b.url}` : b.title)),
    ...(message.quickReplies ?? []).map((q) => q.title),
  ].filter(Boolean);
  if (options.length) {
    lines.push("");
    options.forEach((o, i) => lines.push(`${i + 1}. ${o}`));
  }
  return lines.join("\n").trim();
}

/** Envia texto simples no WhatsApp (Cloud API ou Evolution). Retorna o id da mensagem. */
export async function waSendText(ctx: RunContext, text: string): Promise<string | undefined> {
  const acc = ctx.account as WaAccountRow;
  if (isEvolutionAccount(acc)) {
    const { instance, cfg } = evoTarget(acc, ctx.token);
    const sent = await sendEvolutionText(instance, evoRecipient(ctx), text, cfg);
    return sent.key?.id;
  }
  const sent = await sendWaText(ctx.token, acc.phone_number_id, ctx.contact.phone_number ?? "", text);
  return sent.messages?.[0]?.id;
}

/** Envia uma imagem no WhatsApp (Evolution API ou Cloud API). */
export async function waSendImage(
  ctx: RunContext,
  imageUrl: string,
  caption?: string,
): Promise<string | undefined> {
  const acc = ctx.account as WaAccountRow;
  if (isEvolutionAccount(acc)) {
    const { instance, cfg } = evoTarget(acc, ctx.token);
    const sent = await sendEvolutionImage(instance, evoRecipient(ctx), imageUrl, caption, cfg);
    return sent.key?.id;
  }
  const sent = await sendWaMessage(
    ctx.token,
    acc.phone_number_id,
    ctx.contact.phone_number ?? "",
    { text: caption, imageUrl },
    "agent",
    "image",
  );
  return sent.message_id;
}

/** Envia uma mensagem de fluxo (texto/imagem/botões) no WhatsApp. */
export async function waSendMessage(
  ctx: RunContext,
  message: OutboundMessage,
  flowId: string,
  nodeId: string,
): Promise<string | undefined> {
  const acc = ctx.account as WaAccountRow;
  if (isEvolutionAccount(acc)) {
    const { instance, cfg } = evoTarget(acc, ctx.token);
    const text = messageToPlainText(message);
    if (message.imageUrl) {
      const sent = await sendEvolutionImage(instance, evoRecipient(ctx), message.imageUrl, text || undefined, cfg);
      return sent.key?.id;
    }
    const sent = await sendEvolutionText(instance, evoRecipient(ctx), text || " ", cfg);
    return sent.key?.id;
  }
  const sent = await sendWaMessage(ctx.token, acc.phone_number_id, ctx.contact.phone_number ?? "", message, flowId, nodeId);
  return sent.message_id;
}
