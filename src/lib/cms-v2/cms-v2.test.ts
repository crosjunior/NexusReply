import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { TEMPLATES, TEMPLATE_URL, defaultSections, isTemplate } from "./layouts";
import { isItemScheduledActive, resolveCmsSiteSlug } from "./server";
import { siteModules, sitesFor } from "./store";
import { imgSrc, slugify, type Collection, type Site } from "./types";

describe("CMS v2 — Normalização de slugs", () => {
  it("normaliza espaços e caixa alta de slugs de landing pages", () => {
    expect(resolveCmsSiteSlug("  Shopping-Central  ")).toBe("shopping-central");
    expect(resolveCmsSiteSlug("NOVO-MALL")).toBe("novo-mall");
  });
});

describe("CMS v2 — Agendamento de publicação de itens", () => {
  const now = Date.parse("2026-06-15T12:00:00Z");

  it("considera ativos apenas itens published dentro da janela starts_at..ends_at", () => {
    expect(isItemScheduledActive({ status: "published", starts_at: null, ends_at: null }, now)).toBe(true);
    expect(isItemScheduledActive({ status: "draft", starts_at: null, ends_at: null }, now)).toBe(false);
    expect(isItemScheduledActive({ status: "archived", starts_at: null, ends_at: null }, now)).toBe(false);
    expect(
      isItemScheduledActive(
        { status: "published", starts_at: "2026-06-20T00:00:00Z", ends_at: null },
        now,
      ),
    ).toBe(false);
    expect(
      isItemScheduledActive(
        { status: "published", starts_at: "2026-06-01T00:00:00Z", ends_at: "2026-06-10T00:00:00Z" },
        now,
      ),
    ).toBe(false);
    expect(
      isItemScheduledActive(
        { status: "published", starts_at: "2026-06-01T00:00:00Z", ends_at: "2026-06-30T00:00:00Z" },
        now,
      ),
    ).toBe(true);
  });
});

describe("CMS v2 — Helpers de URL, slug, módulos e layouts", () => {
  it("normaliza slugs e caminhos de imagem locais/externos", () => {
    expect(slugify("Villamar Shopping — Praia Grande!")).toBe("villamar-shopping-praia-grande");
    expect(imgSrc("")).toBe("");
    expect(imgSrc("https://cdn.example.com/foto.webp")).toBe("https://cdn.example.com/foto.webp");
    expect(imgSrc("/grupomendes/villamar/img/vm_aerial.webp")).toBe("/grupomendes/villamar/img/vm_aerial.webp");
    expect(imgSrc("grupomendes/villamar/img/vm_aerial.webp")).toBe("/grupomendes/villamar/img/vm_aerial.webp");
  });

  it("filtra módulos e sites por coleção corretamente", () => {
    const cols: Collection[] = [
      { key: "lojas", name: "Lojas", singular: "Loja", icon: "🛍️", description: null, fields: [], sort: 1, system: true },
      { key: "filmes", name: "Cinema", singular: "Filme", icon: "🎬", description: null, fields: [], sort: 2, system: true },
      { key: "salas", name: "Salas", singular: "Sala", icon: "🏢", description: null, fields: [], sort: 3, system: true },
    ];
    const sites: Site[] = [
      { slug: "villamar", name: "Villamar", layout: "custom", url: "/lp/villamar", published: true, settings: {}, modules: ["lojas", "filmes"] },
      { slug: "corp", name: "Corporate", layout: "corporativo", url: "/lp/corp", published: true, settings: {}, modules: ["salas"] },
      { slug: "aberto", name: "Aberto", layout: "visitantes", url: "/lp/aberto", published: true, settings: {} },
    ];

    expect(siteModules(sites[0], cols)).toEqual(["lojas", "filmes"]);
    expect(siteModules(sites[2], cols)).toEqual(["lojas", "filmes", "salas"]);
    expect(sitesFor(sites, "filmes").map((s) => s.slug)).toEqual(["villamar", "aberto"]);
    expect(sitesFor(sites, "salas").map((s) => s.slug)).toEqual(["corp", "aberto"]);
  });

  it("gera URLs de template e seções iniciais para os 3 layouts", () => {
    expect(TEMPLATE_URL("novo-mall")).toBe("/lp/novo-mall");
    expect(Object.keys(TEMPLATES)).toEqual(["visitantes", "comercial", "corporativo"]);
    expect(isTemplate("visitantes")).toBe(true);
    expect(isTemplate("custom")).toBe(false);
    const secs = defaultSections("novo-mall", "Novo Mall", "visitantes");
    expect(secs.length).toBeGreaterThan(5);
    expect(secs[0].site).toBe("novo-mall");
    expect(secs[0].key).toBe("hero");
    expect(secs[0].sort).toBe(0);
    expect(secs[0].data.title).toContain("Novo Mall");
  });
});
