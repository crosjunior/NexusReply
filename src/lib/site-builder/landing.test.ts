import { describe, expect, it } from "vitest";
import {
  assertLandingWorkspaceIsolation,
  buildAssistantLeadPayload,
  createDefaultLandingConfig,
  mergeCollectionIntoSections,
  parseCollectionImportText,
} from "./landing";

describe("P14 — Landing Page Institucional Multiempresa & Importação de Coleções", () => {
  it("gera defaults 100% marcados com [PREENCHER] sem dados reais inventados", () => {
    const cfg = createDefaultLandingConfig();
    expect(cfg.seo.title).toContain("[PREENCHER]");
    expect(cfg.seo.description).toContain("[PREENCHER]");
    expect(cfg.sections.hero.slides[0].title).toContain("[PREENCHER]");
    expect(cfg.sections.hero.stats.every((s) => s.value.includes("[PREENCHER]"))).toBe(true);
    expect(cfg.sections.featured.title).toContain("[PREENCHER]");
    expect(cfg.sections.properties.items[0].title).toContain("[PREENCHER]");
    expect(cfg.sections.history.narrative).toContain("[PREENCHER]");
  });

  it("faz parsing de coleções (properties, portfolio e stats) via planilha CSV e texto extraído de PDF", () => {
    const csvProps = [
      "Título;Tipo;Área (m²);Localização;Status;Resumo",
      "Loja Esquina 101;Loja;95 m²;Piso Térreo;Disponível;Vitrine dupla",
      "Conjunto 402;Sala;140 m²;Torre Sul;Reservado;Pronto para uso",
    ].join("\n");

    const parsedProps = parseCollectionImportText(csvProps, "properties");
    expect(parsedProps.errors).toEqual([]);
    expect(parsedProps.items).toHaveLength(2);
    expect(parsedProps.items[0]).toMatchObject({
      title: "Loja Esquina 101",
      type: "Loja",
      area_m2: "95 m²",
      location: "Piso Térreo",
      status: "Disponível",
    });

    const pdfPortfolio = [
      "## Página 1",
      "Nome: Centro Empresarial Norte; Categoria: Corporativo; Status: Entregue; Localização: São Paulo/SP",
      "Nome: Parque Comercial Sul; Categoria: Mall; Status: Em obras; Localização: Campinas/SP",
    ].join("\n");

    const parsedPort = parseCollectionImportText(pdfPortfolio, "portfolio");
    expect(parsedPort.errors).toEqual([]);
    expect(parsedPort.items).toHaveLength(2);
    expect(parsedPort.items[1]).toMatchObject({
      name: "Parque Comercial Sul",
      category: "Mall",
      status: "Em obras",
    });

    const statsText = "Valor;Rótulo\n+25;Anos de história\n120 mil m²;ABL administrada";
    const parsedStats = parseCollectionImportText(statsText, "stats");
    expect(parsedStats.errors).toEqual([]);
    expect(parsedStats.items).toEqual([
      { value: "+25", label: "Anos de história" },
      { value: "120 mil m²", label: "ABL administrada" },
    ]);

    const defaults = createDefaultLandingConfig("Empresa Teste");
    const merged = mergeCollectionIntoSections(defaults.sections, "stats", parsedStats.items, "replace");
    expect(merged.hero.stats).toHaveLength(2);
  });

  it("valida payload do assistente em 3 etapas para POST /api/public/leads com source='landing' e LGPD obrigatório", () => {
    const valid = buildAssistantLeadPayload({
      publicKey: "pub_1234567890",
      name: "Ana Souza",
      phone: "(11) 98888-7777",
      email: "ana@empresa.com.br",
      segment: "Gastronomia",
      desiredArea: "81 m² a 150 m²",
      lgpdConsent: true,
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.payload.source).toBe("landing");
      expect(valid.payload.lgpdConsent).toBe(true);
      expect(valid.payload.interest).toContain("Gastronomia");
      expect(valid.payload.interest).toContain("81 m² a 150 m²");
    }

    const noConsent = buildAssistantLeadPayload({
      name: "Ana Souza",
      phone: "(11) 98888-7777",
      segment: "Gastronomia",
      desiredArea: "81 m² a 150 m²",
      lgpdConsent: false,
    });
    expect(noConsent.ok).toBe(false);
  });

  it("garante isolamento multiempresa (ws-a vs ws-b)", () => {
    expect(assertLandingWorkspaceIsolation("ws-a", "ws-a")).toBe(true);
    expect(assertLandingWorkspaceIsolation("ws-a", "ws-b")).toBe(false);
    expect(assertLandingWorkspaceIsolation("", "ws-a")).toBe(false);
  });
});
