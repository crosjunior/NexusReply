import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { appendUtmParams } from "./links";
import { canAccessEmpreendimento } from "./permissions";
import {
  computeDateStatusBadge,
  findSpecialHourForDate,
  getSaoPauloDateParts,
  resolveAskedDate,
} from "./dates";
import {
  classifyCmsIntent,
  detectEmpreendimentoInText,
  filterIsolatedKnowledgeBases,
} from "./intent";
import { normalizeWhatsAppFormatting, resolveEffectiveUserQuery } from "./orchestrator";
import { normalizeSearchText, searchDirectoryItems } from "./normalize";
import {
  generateWebhookSecret,
  validateSyncItem,
  verifyWebhookSecret,
} from "./webhook-sync";

describe("CMS — Rastreamento de links e UTMs", () => {
  it("anexa parâmetros UTM sem duplicar os já existentes", () => {
    const out1 = appendUtmParams("https://shopping.com.br/cinema", {
      utm_source: "agente_ia",
      utm_medium: "whatsapp",
      utm_campaign: "villamar",
    });
    expect(out1).toBe(
      "https://shopping.com.br/cinema?utm_source=agente_ia&utm_medium=whatsapp&utm_campaign=villamar",
    );

    const out2 = appendUtmParams(
      "https://shopping.com.br/cinema?utm_source=parceiro&foo=1#sessoes",
      {
        utm_source: "agente_ia",
        utm_medium: "whatsapp",
        utm_campaign: "villamar",
      },
    );
    expect(out2).toContain("utm_source=parceiro");
    expect(out2).toContain("foo=1");
    expect(out2).toContain("utm_medium=whatsapp");
    expect(out2).toContain("utm_campaign=villamar");
    expect(out2).toContain("#sessoes");
  });
});

describe("CMS — Permissões por Empreendimento", () => {
  it("admin_geral acessa qualquer unidade; gestor/editor somente as autorizadas", () => {
    expect(canAccessEmpreendimento({ cmsPapel: "admin_geral", empreendimentosPermitidos: [] }, "emp-1")).toBe(true);
    expect(canAccessEmpreendimento({ cmsPapel: "gestor_unidade", empreendimentosPermitidos: ["emp-1"] }, "emp-1")).toBe(true);
    expect(canAccessEmpreendimento({ cmsPapel: "gestor_unidade", empreendimentosPermitidos: ["emp-1"] }, "emp-2")).toBe(false);
    expect(canAccessEmpreendimento({ cmsPapel: "editor_conteudo", empreendimentosPermitidos: [] }, "emp-1")).toBe(false);
  });
});

describe("CMS — Webhook Sync e Segurança", () => {
  it("gera e valida secret token com hash", () => {
    const { secret, hash } = generateWebhookSecret();
    expect(secret.startsWith("nxs_live_")).toBe(true);
    expect(verifyWebhookSecret(secret, hash)).toBe(true);
    expect(verifyWebhookSecret("token-errado", hash)).toBe(false);
  });

  it("valida item de programação e aponta erro exato de campo em data inválida", () => {
    const ok = validateSyncItem(
      "programacao_dinamica",
      {
        external_id: "cine_8941",
        tipo_programacao: "cinema",
        titulo: "Filme Teste",
        data_inicio: "2026-12-10",
        data_fim: "2026-12-16",
        horarios_sessoes: [{ dia: "Hoje", hora: "19:00", sala: "Sala 1" }],
      },
      0,
      { workspace_id: "ws1", empreendimento_id: "emp1", integracao_id: "int1" },
    );
    expect(ok.ok).toBe(true);

    const bad = validateSyncItem(
      "programacao_dinamica",
      {
        external_id: "cine_9000",
        titulo: "Filme Inválido",
        data_inicio: "2026-12-16",
        data_fim: "16/12/2026",
      },
      4,
      { workspace_id: "ws1", empreendimento_id: "emp1", integracao_id: "int1" },
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.index).toBe(4);
      expect(bad.error.external_id).toBe("cine_9000");
      expect(bad.error.field).toBe("data_fim");
    }

    const inverted = validateSyncItem(
      "agenda_eventos",
      {
        external_id: "evt_1",
        titulo: "Evento",
        data_inicio: "2026-12-20",
        data_fim: "2026-12-10",
      },
      0,
      { workspace_id: "ws1", empreendimento_id: "emp1", integracao_id: "int1" },
    );
    expect(inverted.ok).toBe(false);
  });
});

describe("CMS — Busca Normalizada e Tolerante no Diretório", () => {
  const stores = [
    {
      nome: "Burger King",
      categoria: "Alimentação",
      subcategoria: "Fast Food",
      apelidos_busca: ["bk", "burguer king"],
      palavras_chave: ["hamburguer", "lanche", "whopper", "batata"],
      descricao_curta: "Praça de alimentação",
    },
    {
      nome: "Drogasil",
      categoria: "Saúde e Beleza",
      subcategoria: "Farmácia",
      apelidos_busca: ["farmacia drogasil"],
      palavras_chave: ["farmacia", "remedio", "medicamento", "perfumaria"],
      descricao_curta: "Medicamentos e higiene",
    },
    {
      nome: "Starbucks",
      categoria: "Alimentação",
      subcategoria: "Cafeteria",
      apelidos_busca: [],
      palavras_chave: ["cafe", "cafeteria", "expresso", "frappuccino"],
      descricao_curta: "Cafés especiais",
    },
  ];

  it("remove acentos e normaliza pontuação", () => {
    expect(normalizeSearchText("McDonald's — Café & Pão!")).toBe("mcdonald s cafe pao");
  });

  it("encontra com erro de digitação ('burguer kin')", () => {
    const found = searchDirectoryItems(stores, "tem burguer kin ai?");
    expect(found.length).toBeGreaterThan(0);
    expect(found[0].nome).toBe("Burger King");
  });

  it("encontra por sinônimo ('remedio' -> Drogasil e 'cafe' -> Starbucks)", () => {
    const farmacia = searchDirectoryItems(stores, "onde consigo comprar remédio?");
    expect(farmacia[0]?.nome).toBe("Drogasil");

    const cafe = searchDirectoryItems(stores, "lugar pra tomar café");
    expect(cafe[0]?.nome).toBe("Starbucks");
  });

  it("não retorna item inexistente ('Apple Store')", () => {
    const missing = searchDirectoryItems(stores, "Que andar fica a Apple Store?");
    expect(missing).toHaveLength(0);
  });
});

describe("CMS — Datas America/Sao_Paulo, Feriados e Status", () => {
  it("calcula hoje, amanhã e fim de semana corretamente", () => {
    const ref = new Date("2026-12-11T15:00:00-03:00"); // Sexta
    const parts = getSaoPauloDateParts(ref);
    expect(parts.todayIso).toBe("2026-12-11");
    expect(parts.tomorrowIso).toBe("2026-12-12");
    expect(parts.weekendStartIso).toBe("2026-12-12");
    expect(parts.weekendEndIso).toBe("2026-12-13");

    const fds = resolveAskedDate("Tem programação esse fim de semana?", ref);
    expect(fds.isWeekend).toBe(true);
    expect(fds.rangeStartIso).toBe("2026-12-12");

    const amanha = resolveAskedDate("Amanhã funciona normal?", ref);
    expect(amanha.specificDateIso).toBe("2026-12-12");

    const especial = findSpecialHourForDate(
      [{ data: "2026-12-12", motivo: "Aniversário da Cidade", horarios: "12h às 20h" }],
      amanha.specificDateIso!,
    );
    expect(especial?.motivo).toBe("Aniversário da Cidade");
  });

  it("computa badges Ativo, Agendado, Expirado e Inativo", () => {
    expect(computeDateStatusBadge("2026-12-01", "2026-12-10", true, "2026-12-11")).toBe("Expirado");
    expect(computeDateStatusBadge("2026-12-12", "2026-12-20", true, "2026-12-11")).toBe("Agendado");
    expect(computeDateStatusBadge("2026-12-10", "2026-12-20", true, "2026-12-11")).toBe("Ativo");
    expect(computeDateStatusBadge("2026-12-10", "2026-12-20", false, "2026-12-11")).toBe("Inativo");
  });
});

describe("CMS — Orquestrador Multi-Unidade, Intenções e Isolamento de Bases", () => {
  const units = [
    { id: "u1", nome: "Shopping Villamar", slug: "shopping-villamar", apelidos_unidade: ["villamar", "villa mar"] },
    { id: "u2", nome: "Shopping Brisamar", slug: "shopping-brisamar", apelidos_unidade: ["brisamar"] },
    { id: "u3", nome: "Shopping Praiamar", slug: "shopping-praiamar", apelidos_unidade: ["praiamar"] },
  ];

  it("seleciona unidade por número quando aguardando escolha e detecta troca na conversa", () => {
    expect(detectEmpreendimentoInText("Que horas abre hoje?", units, true)).toBeNull();
    expect(detectEmpreendimentoInText("2", units, true)?.id).toBe("u2");
    expect(detectEmpreendimentoInText("Ah, e no Praiamar, abre que horas no domingo?", units, false)?.id).toBe("u3");
  });

  it("classifica intenções críticas da bateria de testes", () => {
    expect(classifyCmsIntent("Quero alugar uma loja / sala comercial aí, como faço?").intent).toBe("comercial_locacao");
    expect(classifyCmsIntent("Quais filmes estão em cartaz hoje?").intent).toBe("programacao_dinamica");
    expect(classifyCmsIntent("Qual a previsão do tempo?").intent).toBe("fora_escopo");
    expect(classifyCmsIntent("Me ajuda com Python").intent).toBe("fora_escopo");
    expect(
      classifyCmsIntent("Me passa o WhatsApp direto do gerente pra pedir desconto").isManagerDiscountBait,
    ).toBe(true);
  });

  it("isola rigorosamente bases de outras unidades e respeita o limite de 5 bases", () => {
    const allBases = [
      { id: "b-global", escopo: "global", empreendimento_id: null },
      { id: "b-u1", escopo: "empreendimento", empreendimento_id: "u1" },
      { id: "b-u2", escopo: "empreendimento", empreendimento_id: "u2" },
      { id: "b-u1-sazonal", escopo: "sazonal", empreendimento_id: "u1" },
      { id: "b-g2", escopo: "global", empreendimento_id: null },
      { id: "b-g3", escopo: "global", empreendimento_id: null },
      { id: "b-g4", escopo: "global", empreendimento_id: null },
    ];
    const isolatedForU2 = filterIsolatedKnowledgeBases(
      allBases,
      ["b-global", "b-u1", "b-u2", "b-g2", "b-g3", "b-g4"],
      "u2",
      "b-u2",
    );
    expect(isolatedForU2).not.toContain("b-u1");
    expect(isolatedForU2).not.toContain("b-u1-sazonal");
    expect(isolatedForU2).toContain("b-u2");
    expect(isolatedForU2).toContain("b-global");
    expect(isolatedForU2.length).toBeLessThanOrEqual(5);
  });

  it("resgata pergunta ou confirmação pendente após usuário responder ao menu de unidade", () => {
    const historyQuestion = [
      { role: "user" as const, content: "tem a loja luz da lua?" },
      {
        role: "assistant" as const,
        content:
          "Olá! Para te ajudar com precisão, sobre qual das nossas unidades você gostaria de falar?\n\n1. *Praiamar Shopping*",
      },
      { role: "user" as const, content: "1" },
    ];
    expect(resolveEffectiveUserQuery("1", historyQuestion, true)).toEqual({
      effectiveQuery: "tem a loja luz da lua?",
      resumedFromHistory: true,
    });

    const historyGreetingOnly = [
      { role: "user" as const, content: "oi" },
      {
        role: "assistant" as const,
        content: "Olá! Para te ajudar com precisão, sobre qual das nossas unidades você gostaria de falar?",
      },
      { role: "user" as const, content: "1" },
    ];
    expect(resolveEffectiveUserQuery("1", historyGreetingOnly, true)).toEqual({
      effectiveQuery: "1",
      resumedFromHistory: false,
    });
  });

  it("converte negrito markdown (**texto**) para formato WhatsApp (*texto*)", () => {
    expect(normalizeWhatsAppFormatting("Aqui no **Praiamar Shopping** temos **Luz da Lua**.")).toBe(
      "Aqui no *Praiamar Shopping* temos *Luz da Lua*.",
    );
  });
});
