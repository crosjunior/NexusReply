import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { formatTrackedLinkDisplay } from "./link-display";
import {
  filterEmpreendimentosByActiveCompanies,
  matchEmpreendimentoToCompany,
} from "./recurrence-dashboard";

describe("formatTrackedLinkDisplay (Top 3 Links amigáveis)", () => {
  it("converte link fallback com código curto em título e categoria amigáveis", () => {
    const disp = formatTrackedLinkDisplay({
      codigo_curto: "QEj3tFT",
      url_destino_original: "https://www.alphashopping.com.br/",
      origem_tipo: "fallback",
      total_envios: 7,
      total_cliques: 0,
    });

    expect(disp.title).toBe("Site oficial (alphashopping.com.br)");
    expect(disp.categoryLabel).toBe("Link oficial");
    expect(disp.displayUrl).toBe("alphashopping.com.br");
    expect(disp.title).not.toContain("/r/");
    expect(disp.title.toLowerCase()).not.toContain("fallback");
    expect(disp.tooltip).toContain("alphashopping.com.br");
  });

  it("prioriza título explícito da entidade CMS e reconhece prefixos de origem_id", () => {
    const withExplicit = formatTrackedLinkDisplay({
      codigo_curto: "abc1234",
      url_destino_original: "https://alphashopping.com.br/lojas/renner",
      origem_tipo: "diretorio",
      friendly_label: "Lojas Renner",
    });
    expect(withExplicit.title).toBe("Lojas Renner");
    expect(withExplicit.categoryLabel).toBe("Loja / Diretório");

    const cinema = formatTrackedLinkDisplay({
      codigo_curto: "cin9999",
      url_destino_original: "https://www.ingresso.com/cinema/alpha",
      origem_tipo: "fallback",
      origem_id: "cinema_emp1",
    });
    expect(cinema.title).toBe("Programação / Cinema");
    expect(cinema.categoryLabel).toBe("Link oficial");
  });

  it("identifica redes sociais e caminhos legíveis da URL", () => {
    const insta = formatTrackedLinkDisplay({
      codigo_curto: "ig12345",
      url_destino_original: "https://www.instagram.com/alphashopping/",
      origem_tipo: "fallback",
    });
    expect(insta.title).toBe("Instagram (@alphashopping)");

    const page = formatTrackedLinkDisplay({
      codigo_curto: "pg12345",
      url_destino_original: "https://alphashopping.com.br/horarios-funcionamento",
      origem_tipo: "fallback",
    });
    expect(page.title).toBe("Horarios Funcionamento");
  });
});

describe("Escopo de empreendimentos (Empresa Individual vs Modo Workspace)", () => {
  const allEmps = [
    { id: "e1", slug: "gamma-shopping", nome: "Gamma Shopping", ativo: true },
    { id: "e2", slug: "beta-corporate", nome: "Beta Corporate", ativo: true },
    { id: "e3", slug: "beta-shopping", nome: "Beta Shopping", ativo: true },
    { id: "e4", slug: "shopping-alpha", nome: "Shopping Alpha", ativo: true },
  ];

  it("vincula corretamente cada empresa ao seu empreendimento correspondente (inclusive inversões e sufixos Corporate)", () => {
    expect(
      matchEmpreendimentoToCompany(allEmps, {
        slug: "alphashopping",
        name: "Alpha Shopping",
      })?.id,
    ).toBe("e4");

    expect(
      matchEmpreendimentoToCompany(allEmps, {
        slug: "alphashopping",
      })?.id,
    ).toBe("e4");

    expect(
      matchEmpreendimentoToCompany(allEmps, {
        slug: "betashopping",
        name: "Beta Shopping",
      })?.id,
    ).toBe("e3");

    expect(
      matchEmpreendimentoToCompany(allEmps, {
        slug: "betacorporate",
        name: "Beta Corporate",
      })?.id,
    ).toBe("e2");

    expect(
      matchEmpreendimentoToCompany(allEmps, {
        slug: "gammashopping",
        name: "Gamma Shopping",
      })?.id,
    ).toBe("e1");
  });

  it("filtra no Modo Workspace apenas as empresas ativas dentro do workspace", () => {
    const filtered = filterEmpreendimentosByActiveCompanies(allEmps, [
      { slug: "alphashopping", name: "Alpha Shopping", isActive: true },
      { slug: "betashopping", name: "Beta Shopping", isActive: false },
      { slug: "gammashopping", name: "Gamma Shopping", isActive: true },
    ]);

    expect(filtered.map((e) => e.id)).toEqual(["e1", "e4"]);
  });
});
