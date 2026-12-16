import { describe, expect, it } from "vitest";
import { detectWhatsAppLeadAttribution } from "./lead-attribution";
import { normalizeWaWebhook } from "./webhook";
import { normalizeEvolutionWebhook } from "./evolution-webhook";

describe("detectWhatsAppLeadAttribution", () => {
  it("identifies Instagram Click-to-WhatsApp Ads from Cloud API referral URL", () => {
    const attr = detectWhatsAppLeadAttribution({
      referral: {
        sourceUrl: "https://www.instagram.com/p/C9abc123/",
        sourceType: "ad",
        sourceId: "12020123456",
        headline: "Alugue sua loja no Shopping Alpha",
        ctwaClid: "ctwa_xyz",
      },
      text: "Olá, gostaria de saber mais",
    });
    expect(attr.leadSource).toBe("Anúncio Instagram (Meta Ads)");
    expect(attr.isAd).toBe(true);
    expect(attr.tags).toEqual(["instagram-ads"]);
    expect(attr.adReferral?.ctwa_clid).toBe("ctwa_xyz");
  });

  it("identifies generic Meta Ads CTWA when referral is non-Instagram ad", () => {
    const attr = detectWhatsAppLeadAttribution({
      referral: {
        sourceUrl: "https://fb.me/12345",
        sourceType: "ad",
        ctwaClid: "ctwa_fb_1",
      },
      text: "Oi!",
    });
    expect(attr.leadSource).toBe("Anúncio (Meta Ads)");
    expect(attr.isAd).toBe(true);
    expect(attr.tags).toEqual(["meta-ads"]);
  });

  it("identifies Instagram Ads from wa.me prefilled first message text", () => {
    const attr = detectWhatsAppLeadAttribution({
      text: "Olá! Vi o anúncio no Instagram sobre locação de lojas e quero informações.",
    });
    expect(attr.leadSource).toBe("Anúncio Instagram (Meta Ads)");
    expect(attr.isAd).toBe(true);
    expect(attr.tags).toEqual(["instagram-ads"]);
  });

  it("defaults to WhatsApp for regular organic messages", () => {
    const attr = detectWhatsAppLeadAttribution({ text: "Boa tarde, qual o horário de funcionamento?" });
    expect(attr.leadSource).toBe("WhatsApp");
    expect(attr.isAd).toBe(false);
    expect(attr.tags).toEqual([]);
  });
});

describe("WhatsApp webhook referral extraction", () => {
  it("extracts referral from Meta WhatsApp Cloud API payload", () => {
    const events = normalizeWaWebhook({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "waba-1",
          changes: [
            {
              field: "messages",
              value: {
                messaging_product: "whatsapp",
                metadata: { phone_number_id: "pn-1" },
                contacts: [{ wa_id: "5513999991111", profile: { name: "Marina" } }],
                messages: [
                  {
                    from: "5513999991111",
                    id: "wamid.1",
                    timestamp: "1734360000",
                    type: "text",
                    text: { body: "Quero saber sobre lojas" },
                    referral: {
                      source_url: "https://www.instagram.com/reel/abc/",
                      source_type: "ad",
                      source_id: "ad-99",
                      headline: "Lojas Disponíveis",
                      ctwa_clid: "clid-99",
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(events).toHaveLength(1);
    const ev = events[0];
    expect(ev.kind).toBe("wa_message");
    if (ev.kind === "wa_message") {
      expect(ev.referral?.sourceUrl).toBe("https://www.instagram.com/reel/abc/");
      expect(ev.referral?.ctwaClid).toBe("clid-99");
    }
  });

  it("extracts externalAdReply referral from Evolution API payload", () => {
    const events = normalizeEvolutionWebhook({
      event: "messages.upsert",
      instance: "comercial",
      data: {
        key: { id: "evo-1", remoteJid: "5513999992222@s.whatsapp.net", fromMe: false },
        pushName: "João",
        messageTimestamp: 1734360000,
        message: {
          extendedTextMessage: {
            text: "Tenho interesse em abrir uma loja",
            contextInfo: {
              externalAdReply: {
                title: "Campanha Lojas",
                sourceType: "ad",
                sourceUrl: "https://instagram.com/p/xyz",
                sourceApp: "instagram",
                ctwaClid: "evo-clid-1",
              },
            },
          },
        },
      },
    });
    expect(events).toHaveLength(1);
    const ev = events[0];
    expect(ev.kind).toBe("wa_message");
    if (ev.kind === "wa_message") {
      expect(ev.referral?.sourceApp).toBe("instagram");
      expect(ev.referral?.sourceUrl).toBe("https://instagram.com/p/xyz");
      const attr = detectWhatsAppLeadAttribution(ev);
      expect(attr.leadSource).toBe("Anúncio Instagram (Meta Ads)");
    }
  });
});
