import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/supabase/admin", () => ({
  admin: () => ({}),
}));

import { isWithinVigencia } from "../src/lib/knowledge/search";
import { filterIsolatedKnowledgeBases } from "../src/lib/cms/intent";
import { MAX_AGENT_LINKED_CHANNELS, validateLinkedChannels } from "../src/lib/agents/types";
import { buildWebchatQuickActions, formatMessageForChannel } from "../src/lib/cms/channel-format";

describe("Governança: Vigência sazonal e isolamento de bases", () => {
  const today = "2026-05-15";

  it("isWithinVigencia exclui bases/documentos expirados ou ainda não iniciados e mantém vigentes", () => {
    expect(isWithinVigencia({ data_inicio_vigencia: null, data_fim_vigencia: null }, today)).toBe(true);
    expect(
      isWithinVigencia({ data_inicio_vigencia: "2026-05-01", data_fim_vigencia: "2026-05-31" }, today),
    ).toBe(true);
    expect(
      isWithinVigencia({ data_inicio_vigencia: "2026-05-15", data_fim_vigencia: "2026-05-15" }, today),
    ).toBe(true);
    // Expirada
    expect(
      isWithinVigencia({ data_inicio_vigencia: "2026-04-01", data_fim_vigencia: "2026-05-14" }, today),
    ).toBe(false);
    // Ainda não vigente (futura)
    expect(
      isWithinVigencia({ data_inicio_vigencia: "2026-05-16", data_fim_vigencia: "2026-06-30" }, today),
    ).toBe(false);
  });

  it("filterIsolatedKnowledgeBases filtra sazonais expiradas/futuras e preserva isolamento [global, unidade_ativa, sazonal_vigente_unidade]", () => {
    const bases = [
      { id: "kb-global", tipo_base: "global", escopo: "global", empreendimento_id: null },
      { id: "kb-praiamar", tipo_base: "empresa_assunto", escopo: "empreendimento", empreendimento_id: "emp-praiamar" },
      { id: "kb-brisamar", tipo_base: "empresa_assunto", escopo: "empreendimento", empreendimento_id: "emp-brisamar" },
      {
        id: "kb-sazonal-ativa",
        tipo_base: "sazonal",
        escopo: "sazonal",
        empreendimento_id: "emp-praiamar",
        data_inicio_vigencia: "2026-05-01",
        data_fim_vigencia: "2026-05-31",
      },
      {
        id: "kb-sazonal-expirada",
        tipo_base: "sazonal",
        escopo: "sazonal",
        empreendimento_id: "emp-praiamar",
        data_inicio_vigencia: "2026-03-01",
        data_fim_vigencia: "2026-04-30",
      },
      {
        id: "kb-sazonal-futura",
        tipo_base: "sazonal",
        escopo: "sazonal",
        empreendimento_id: "emp-praiamar",
        data_inicio_vigencia: "2026-06-01",
        data_fim_vigencia: "2026-06-30",
      },
      {
        id: "kb-sazonal-outra-unidade",
        tipo_base: "sazonal",
        escopo: "sazonal",
        empreendimento_id: "emp-brisamar",
        data_inicio_vigencia: "2026-05-01",
        data_fim_vigencia: "2026-05-31",
      },
    ];

    const allowed = filterIsolatedKnowledgeBases(
      bases,
      ["kb-global", "kb-praiamar", "kb-brisamar", "kb-sazonal-ativa", "kb-sazonal-expirada"],
      "emp-praiamar",
      "kb-praiamar",
      today,
    );

    expect(allowed).toContain("kb-global");
    expect(allowed).toContain("kb-praiamar");
    expect(allowed).toContain("kb-sazonal-ativa");
    expect(allowed).not.toContain("kb-brisamar");
    expect(allowed).not.toContain("kb-sazonal-expirada");
    expect(allowed).not.toContain("kb-sazonal-futura");
    expect(allowed).not.toContain("kb-sazonal-outra-unidade");
  });
});

describe("Governança: Limite de 5 canais vinculados por agente", () => {
  it("aceita até 5 canais e deduplica repetidos", () => {
    expect(MAX_AGENT_LINKED_CHANNELS).toBe(5);
    const res = validateLinkedChannels(["wa-1", "ig-1", "web-1", "wa-2", "ig-2", "wa-1"]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.channels).toHaveLength(5);
    }
  });

  it("rejeita mais de 5 canais vinculados", () => {
    const res = validateLinkedChannels(["c1", "c2", "c3", "c4", "c5", "c6"]);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("5");
    }
  });
});

describe("Formatação por canal (WhatsApp, Instagram, Webchat)", () => {
  const sample =
    "**Horário de Funcionamento**\n\nConfira no [Site Oficial](https://praiamarshopping.com.br) as opções:\n\n1. Lojas: 10h às 22h\n2. Alimentação: 11h às 22h";

  it("WhatsApp remove links markdown para 'texto: url', converte **bold** para *bold* e mantém lista numerada", () => {
    const out = formatMessageForChannel("whatsapp", sample);
    expect(out).toContain("*Horário de Funcionamento*");
    expect(out).toContain("Site Oficial: https://praiamarshopping.com.br");
    expect(out).not.toContain("[Site Oficial](");
    expect(out).not.toContain("**");
    expect(out).toContain("1. Lojas: 10h às 22h");
    expect(out).toContain("2. Alimentação: 11h às 22h");
  });

  it("Instagram remove links markdown e marcações de negrito mantendo lista numerada", () => {
    const out = formatMessageForChannel("instagram", sample);
    expect(out).toContain("Horário de Funcionamento");
    expect(out).toContain("Site Oficial: https://praiamarshopping.com.br");
    expect(out).not.toContain("[Site Oficial](");
    expect(out).not.toContain("*");
    expect(out).toContain("1. Lojas: 10h às 22h");
    expect(out).toContain("2. Alimentação: 11h às 22h");
  });

  it("Webchat preserva links markdown clicáveis e URLs limpas", () => {
    const out = formatMessageForChannel("webchat", sample);
    expect(out).toContain("[Site Oficial](https://praiamarshopping.com.br)");
    expect(out).toContain("**Horário de Funcionamento**");
  });

  it("buildWebchatQuickActions higieniza e deduplica ações rápidas", () => {
    const actions = buildWebchatQuickActions([
      { label: "  Ver lojas ", payload: "lojas" },
      { label: "", payload: "invalido" },
      { label: "Ver lojas", payload: "lojas" },
      { label: "Falar com comercial", payload: "comercial" },
    ]);
    expect(actions).toEqual([
      { label: "Ver lojas", payload: "lojas" },
      { label: "Falar com comercial", payload: "comercial" },
    ]);
  });
});
