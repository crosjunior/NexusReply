import { describe, expect, it } from "vitest";
import {
  buildWhatsAppHref,
  deduplicateStoreSlugs,
  MAX_OFFER_DESC_LEN,
  MAX_STORE_OFFERS,
  parseStoreLpActive,
  sanitizeExternalUrl,
  sanitizeSocialUrl,
  sanitizeStoreOffers,
  slugifyStoreName,
} from "../store-lp";
import {
  createMerchantSessionToken,
  hashMerchantPassword,
  verifyMerchantPassword,
  verifyMerchantSessionToken,
} from "../merchant-crypto";

describe("store-lp helpers", () => {
  it("slugifies store names stripping accents and punctuation", () => {
    expect(slugifyStoreName("Óticas Carol — Praia Grande!")).toBe("oticas-carol-praia-grande");
    expect(slugifyStoreName("C&A")).toBe("c-a");
    expect(slugifyStoreName("   ")).toBe("loja");
  });

  it("deduplicates colliding slugs deterministically", () => {
    const map = deduplicateStoreSlugs([
      { id: "1", title: "Kopenhagen" },
      { id: "2", title: "Kopenhagen" },
      { id: "3", title: "Kopenhagen", rawSlug: "kopenhagen-vip" },
    ]);
    expect(map.get("1")).toBe("kopenhagen");
    expect(map.get("2")).toBe("kopenhagen-2");
    expect(map.get("3")).toBe("kopenhagen-vip");
  });

  it("defaults lp_ativa to false unless explicitly enabled", () => {
    expect(parseStoreLpActive(undefined)).toBe(false);
    expect(parseStoreLpActive({})).toBe(false);
    expect(parseStoreLpActive({ lp_ativa: false })).toBe(false);
    expect(parseStoreLpActive({ lp_ativa: "false" })).toBe(false);
    expect(parseStoreLpActive({ lp_ativa: true })).toBe(true);
    expect(parseStoreLpActive({ lp_ativa: "true" })).toBe(true);
  });

  it("clamps offers to 8 cards, truncates descriptions to 400 chars, and sanitizes links", () => {
    const longDesc = "A".repeat(600);
    const raw = Array.from({ length: 12 }, (_, i) => ({
      titulo: `Oferta ${i + 1}`,
      descricao: longDesc,
      imagem: `/img/offer-${i + 1}.webp`,
      link: i === 0 ? "javascript:alert(1)" : "https://loja.com.br/cupom",
      badge: "20% OFF",
    }));

    const out = sanitizeStoreOffers(raw);
    expect(out).toHaveLength(MAX_STORE_OFFERS);
    expect(out[0].descricao.length).toBe(MAX_OFFER_DESC_LEN);
    expect(out[0].link).toBe("");
    expect(out[1].link).toBe("https://loja.com.br/cupom");
  });

  it("sanitizes external URLs, social handles, and WhatsApp links", () => {
    expect(sanitizeExternalUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeExternalUrl("minhaloja.com.br")).toBe("https://minhaloja.com.br");
    expect(sanitizeSocialUrl("@villamar", "instagram")).toBe("https://instagram.com/villamar");
    expect(sanitizeSocialUrl("@villamar", "tiktok")).toBe("https://tiktok.com/@villamar");
    expect(buildWhatsAppHref("(13) 99999-8888", "Renner")).toContain("https://wa.me/5513999998888?text=");
    expect(buildWhatsAppHref("123")).toBeNull();
  });
});

describe("merchant-crypto", () => {
  it("hashes and verifies merchant passwords with scrypt", () => {
    const hash = hashMerchantPassword("SenhaForte#2026");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(verifyMerchantPassword("SenhaForte#2026", hash)).toBe(true);
    expect(verifyMerchantPassword("SenhaErrada", hash)).toBe(false);
  });

  it("creates and validates signed merchant session tokens", () => {
    const token = createMerchantSessionToken({
      merchantId: "m-1",
      storeItemId: "store-1",
      siteSlug: "villamar",
      email: "gerente@loja.com.br",
      name: "Gerente",
    });

    const parsed = verifyMerchantSessionToken(token);
    expect(parsed).not.toBeNull();
    expect(parsed?.storeItemId).toBe("store-1");
    expect(parsed?.email).toBe("gerente@loja.com.br");

    // Tampered token must fail
    const tampered = token.slice(0, -4) + "AAAA";
    expect(verifyMerchantSessionToken(tampered)).toBeNull();

    // Expired token must fail
    const expired = createMerchantSessionToken(
      {
        merchantId: "m-1",
        storeItemId: "store-1",
        siteSlug: "villamar",
        email: "gerente@loja.com.br",
        name: null,
      },
      -10,
    );
    expect(verifyMerchantSessionToken(expired)).toBeNull();
  });
});
