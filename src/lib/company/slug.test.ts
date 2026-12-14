import { describe, expect, it } from "vitest";
import {
  MAX_COMPANY_SLUG_LENGTH,
  extractTenantSlugFromPath,
  isReservedSlug,
  isValidCompanySlug,
  normalizeCompanySlug,
  stripTenantPrefix,
  toTenantHref,
} from "./slug";

describe("company slug helpers", () => {
  it("normaliza nomes juntando palavras, em minúsculo, sem acentos/especiais e até 25 chars", () => {
    expect(normalizeCompanySlug("Villamar Shopping")).toBe("villamarshopping");
    expect(normalizeCompanySlug("Grupo Mendes")).toBe("grupomendes");
    expect(normalizeCompanySlug("São João & Cia Ltda. - EPP!")).toBe("saojoaocialtdaepp");
    const longSlug = normalizeCompanySlug("Empresa Muito Grande De Tecnologia E Serviços Digitais");
    expect(longSlug.length).toBe(MAX_COMPANY_SLUG_LENGTH);
    expect(longSlug).toBe("empresamuitograndedetecno");
  });

  it("valida slugs e bloqueia rotas reservadas", () => {
    expect(isValidCompanySlug("villamar")).toBe(true);
    expect(isValidCompanySlug("grupomendes")).toBe(true);
    expect(isValidCompanySlug("a")).toBe(false);
    expect(isValidCompanySlug("app")).toBe(false);
    expect(isValidCompanySlug("login")).toBe(false);
    expect(isReservedSlug("api")).toBe(true);
    expect(isValidCompanySlug("villa-mar")).toBe(false);
  });

  it("reescreve links internos /app para /<slug>", () => {
    expect(toTenantHref("/app", "villamar")).toBe("/villamar");
    expect(toTenantHref("/app/inbox?area=commercial", "villamar")).toBe("/villamar/inbox?area=commercial");
    expect(toTenantHref("/app/company", "villamar")).toBe("/villamar/company");
    expect(toTenantHref("/app/inbox", null)).toBe("/app/inbox");
    expect(toTenantHref("/login", "villamar")).toBe("/login");
  });

  it("remove prefixo do tenant para comparação de rotas ativas", () => {
    expect(stripTenantPrefix("/villamar", "villamar")).toBe("/app");
    expect(stripTenantPrefix("/villamar/inbox", "villamar")).toBe("/app/inbox");
    expect(stripTenantPrefix("/app/deals", "villamar")).toBe("/app/deals");
  });

  it("extrai slug candidato do pathname ignorando rotas reservadas", () => {
    expect(extractTenantSlugFromPath("/villamar")).toBe("villamar");
    expect(extractTenantSlugFromPath("/grupomendes/inbox")).toBe("grupomendes");
    expect(extractTenantSlugFromPath("/app/inbox")).toBeNull();
    expect(extractTenantSlugFromPath("/login")).toBeNull();
    expect(extractTenantSlugFromPath("/api/health")).toBeNull();
  });
});
