import { describe, expect, it } from "vitest";
import { normalizeEvolutionWebhook, resolveSender, extractContent } from "./evolution-webhook";

describe("evolution-webhook", () => {
  it("normalizes standard @s.whatsapp.net text message", () => {
    const events = normalizeEvolutionWebhook({
      event: "messages.upsert",
      instance: "NexusReplay",
      data: {
        key: { id: "MSG1", fromMe: false, remoteJid: "553191456970@s.whatsapp.net" },
        pushName: "Carlos",
        message: { conversation: "Qual o horário de funcionamento?" },
        messageTimestamp: 1796389062,
      },
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "wa_message",
      provider: "evolution",
      phoneNumberId: "evo:NexusReplay",
      from: "553191456970",
      jid: "553191456970@s.whatsapp.net",
      fromMe: false,
      name: "Carlos",
      mid: "MSG1",
      text: "Qual o horário de funcionamento?",
    });
  });

  it("resolves real phone from remoteJidAlt when WhatsApp uses LID addressing", () => {
    const sender = resolveSender({
      remoteJid: "183373762965667@lid",
      remoteJidAlt: "553191456970@s.whatsapp.net",
      addressingMode: "lid",
    });
    expect(sender).toEqual({
      phone: "553191456970",
      jid: "553191456970@s.whatsapp.net",
    });
  });

  it("keeps @lid when remoteJidAlt is absent", () => {
    const sender = resolveSender({ remoteJid: "183373762965667@lid" });
    expect(sender).toEqual({
      phone: "183373762965667",
      jid: "183373762965667@lid",
    });
  });

  it("ignores group and broadcast JIDs", () => {
    expect(resolveSender({ remoteJid: "1203630000000@g.us" })).toBeNull();
    expect(resolveSender({ remoteJid: "status@broadcast" })).toBeNull();
  });

  it("unwraps ephemeralMessage and ignores protocol/reaction messages", () => {
    expect(
      extractContent({ ephemeralMessage: { message: { extendedTextMessage: { text: "Oi!" } } } }),
    ).toEqual({ text: "Oi!" });
    expect(extractContent({ reactionMessage: { text: "👍" } })).toBeNull();
    expect(extractContent({ protocolMessage: { type: 0 } })).toBeNull();
  });

  it("preserves fromMe flag for phone echo messages", () => {
    const events = normalizeEvolutionWebhook({
      event: "MESSAGES_UPSERT",
      instance: "NexusReplay",
      data: {
        key: { id: "ECHO1", fromMe: true, remoteJid: "553191456970@s.whatsapp.net" },
        pushName: "Nexus",
        message: { conversation: "Resposta manual pelo celular" },
      },
    });
    expect(events[0]).toMatchObject({ kind: "wa_message", fromMe: true, name: undefined });
  });

  it("normalizes audioMessage preserving text='[áudio]'", () => {
    const events = normalizeEvolutionWebhook({
      event: "messages.upsert",
      instance: "NexusReplay",
      data: {
        key: { id: "AUD1", fromMe: false, remoteJid: "553191456970@s.whatsapp.net" },
        pushName: "Carlos",
        message: { audioMessage: { mimetype: "audio/ogg; codecs=opus", seconds: 6, ptt: true } },
      },
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "wa_message",
      mid: "AUD1",
      text: "[áudio]",
      mediaType: "audio",
      audioMimeType: "audio/ogg; codecs=opus",
      waMessageKey: {
        id: "AUD1",
        remoteJid: "553191456970@s.whatsapp.net",
        fromMe: false,
      },
    });
  });
});
