import { describe, expect, it } from "vitest";
import {
  CONTACT_ORIGIN_META,
  getContactOriginMeta,
  normalizeContactOrigin,
  resolveContactOrigin,
} from "./contact-origin";

describe("contact-origin", () => {
  it("prioriza origin quando presente e suporta sinônimos", () => {
    expect(resolveContactOrigin({ origin: "import", channel: "manual" })).toBe("import");
    expect(resolveContactOrigin({ origin: "importado", channel: "whatsapp" })).toBe("import");
    expect(resolveContactOrigin({ origin: "site", channel: "manual" })).toBe("site");
    expect(resolveContactOrigin({ origin: "manual", channel: "whatsapp" })).toBe("manual");
    expect(normalizeContactOrigin("IG")).toBe("instagram");
    expect(normalizeContactOrigin("WA")).toBe("whatsapp");
  });

  it("deriva do channel quando origin é nulo (legado)", () => {
    expect(resolveContactOrigin({ origin: null, channel: "whatsapp" })).toBe("whatsapp");
    expect(resolveContactOrigin({ origin: undefined, channel: "instagram" })).toBe("instagram");
    expect(resolveContactOrigin({ origin: null, channel: "manual" })).toBe("manual");
    expect(resolveContactOrigin({ origin: null, channel: null, igsid: "123" })).toBe("instagram");
    expect(resolveContactOrigin({ origin: null, channel: null, phone_number: "5511999" })).toBe("whatsapp");
    expect(resolveContactOrigin({ origin: null, channel: null })).toBe("manual");
  });

  it("retorna rótulo pt-BR e ícone/cor padronizados", () => {
    expect(getContactOriginMeta({ origin: "import" })).toEqual(CONTACT_ORIGIN_META.import);
    expect(getContactOriginMeta({ origin: "manual" }).label).toBe("Cadastro manual");
    expect(getContactOriginMeta({ channel: "whatsapp" }).iconName).toBe("whatsapp");
    expect(getContactOriginMeta({ channel: "instagram" }).iconName).toBe("instagram");
    expect(getContactOriginMeta({ origin: "site" }).label).toBe("Site");
  });
});
