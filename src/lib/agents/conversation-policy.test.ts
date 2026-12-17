import { describe, expect, it } from "vitest";
import {
  buildConversationPolicyPromptSection,
  DEFAULT_CONVERSATION_POLICY,
  detectClosingIntent,
  enforceCharacterBudget,
  evaluateTurnPolicy,
  extractLeadDetailsFromUserMessage,
  extractLeadInfoTag,
  isGenericLeadName,
  resolveAgentConversationPolicy,
} from "./conversation-policy";
import { parseChatMessageBlocks } from "@/components/chat/format-chat-parser";

describe("Política de Conversação do Agente", () => {
  it("carrega padrões recomendados quando guardrails não tem conversation_policy", () => {
    const policy = resolveAgentConversationPolicy(null);
    expect(policy.defaultMaxChars).toBe(600);
    expect(policy.detailedMaxChars).toBe(1200);
    expect(policy.conciseMaxChars).toBe(400);
    expect(policy.requireNameOnFirstTurn).toBe(true);
    expect(policy.requireCompanySegmentAndEmail).toBe(true);
    expect(policy.alwaysEndWithQuestion).toBe(true);
    expect(policy.requestRatingOnClose).toBe(true);
    expect(policy.suggestMeetingOnFinancial).toBe(true);
  });

  it("permite sobrescrever limites e palavras-chave via guardrails do agente", () => {
    const policy = resolveAgentConversationPolicy({
      conversation_policy: {
        defaultMaxChars: 500,
        detailedMaxChars: 1100,
        conciseMaxChars: 300,
        financialKeywords: ["tabela vip", "proposta exclusiva"],
        highlightKeywords: ["estacionamento", "inauguração"],
      },
    });
    expect(policy.defaultMaxChars).toBe(500);
    expect(policy.detailedMaxChars).toBe(1100);
    expect(policy.conciseMaxChars).toBe(300);
    expect(policy.financialKeywords).toEqual(["tabela vip", "proposta exclusiva"]);
    expect(policy.highlightKeywords).toEqual(["estacionamento", "inauguração"]);
  });

  it("exige nome na 1ª interação e empresa/segmento + e-mail antes de detalhar lojas", () => {
    const policy = DEFAULT_CONVERSATION_POLICY;

    const turn1 = evaluateTurnPolicy({
      policy,
      userMessage: "Gostaria de saber sobre as lojas disponíveis",
      lead: { name: "Visitante do Site", companyOrSegment: null, email: null },
    });
    expect(turn1.needsName).toBe(true);
    expect(turn1.touchesGatedTopic).toBe(true);
    expect(turn1.needsCompanyOrEmail).toBe(true);
    expect(turn1.maxChars).toBe(600);

    const turn2 = evaluateTurnPolicy({
      policy,
      userMessage: "Quero saber das lojas",
      lead: { name: "Carlos", companyOrSegment: null, email: null },
    });
    expect(turn2.needsName).toBe(false);
    expect(turn2.needsCompanyOrEmail).toBe(true);
    expect(turn2.missingFields).toEqual(["empresa ou segmento", "e-mail"]);

    const turn3 = evaluateTurnPolicy({
      policy,
      userMessage: "Quero saber das lojas",
      lead: { name: "Carlos", companyOrSegment: "Moda Praia", email: "carlos@modapraia.com.br" },
    });
    expect(turn3.needsName).toBe(false);
    expect(turn3.needsCompanyOrEmail).toBe(false);
    expect(turn3.missingFields).toEqual([]);
  });

  it("ajusta o teto de caracteres conforme pedido detalhado (1200) ou sucinto (400)", () => {
    const policy = DEFAULT_CONVERSATION_POLICY;
    const lead = { name: "Ana", companyOrSegment: "Café", email: "ana@cafe.com" };

    const detailed = evaluateTurnPolicy({
      policy,
      userMessage: "Me dê mais detalhes sobre os espaços comerciais",
      lead,
    });
    expect(detailed.lengthMode).toBe("detailed");
    expect(detailed.maxChars).toBe(1200);

    const concise = evaluateTurnPolicy({
      policy,
      userMessage: "Seja sucinto, por favor",
      lead,
    });
    expect(concise.lengthMode).toBe("concise");
    expect(concise.maxChars).toBe(400);
  });

  it("identifica encerramento sem falso positivo quando o cliente ainda faz pergunta", () => {
    const policy = DEFAULT_CONVERSATION_POLICY;
    expect(detectClosingIntent("Ok, era somente isso, obrigado!", policy)).toBe(true);
    expect(detectClosingIntent("Tudo certo, valeu", policy)).toBe(true);
    expect(detectClosingIntent("Ok, mas qual o valor do aluguel?", policy)).toBe(false);

    const finTurn = evaluateTurnPolicy({
      policy,
      userMessage: "Ok, mas qual o valor do aluguel e condições de negociação?",
      lead: { name: "Ana", companyOrSegment: "Café", email: "ana@cafe.com" },
    });
    expect(finTurn.isClosing).toBe(false);
    expect(finTurn.isFinancial).toBe(true);
  });

  it("extrai nome, empresa/segmento e e-mail do usuário e da tag oculta [[LEAD_INFO:...]]", () => {
    expect(isGenericLeadName("Visitante do Site")).toBe(true);
    expect(isGenericLeadName("Carlos")).toBe(false);

    const fromNameReply = extractLeadDetailsFromUserMessage({
      userMessage: "Carlos Silva",
      lastAssistantMessage: "Olá! Boa tarde. Como posso te chamar?",
      currentLead: { name: "Visitante do Site", companyOrSegment: null, email: null },
    });
    expect(fromNameReply.name).toBe("Carlos Silva");

    const fromDetailsReply = extractLeadDetailsFromUserMessage({
      userMessage: "Minha empresa é Moda Sul e meu e-mail é contato@modasul.com.br",
      currentLead: { name: "Carlos Silva", companyOrSegment: null, email: null },
    });
    expect(fromDetailsReply.companyOrSegment).toBe("Moda Sul");
    expect(fromDetailsReply.email).toBe("contato@modasul.com.br");

    const tagParsed = extractLeadInfoTag(
      "Perfeito, **Carlos**! Anotei seus dados. [[LEAD_INFO:Carlos Silva|Moda Sul|contato@modasul.com.br]]",
    );
    expect(tagParsed.cleanText).toBe("Perfeito, **Carlos**! Anotei seus dados.");
    expect(tagParsed.extracted).toEqual({
      name: "Carlos Silva",
      companyOrSegment: "Moda Sul",
      email: "contato@modasul.com.br",
    });
  });

  it("respeita limite de caracteres preservando a pergunta final e sem asteriscos quebrados", () => {
    const longBody =
      "Temos **excelentes espaços comerciais** distribuídos em três pavimentos modernos com alto fluxo de visitantes. ".repeat(
        8,
      ) + "\n\nQual segmento você pretende operar?";
    const trimmed = enforceCharacterBudget(longBody, 300);
    expect(trimmed.length).toBeLessThanOrEqual(300);
    expect(trimmed.endsWith("Qual segmento você pretende operar?")).toBe(true);
    expect((trimmed.match(/\*\*/g) ?? []).length % 2).toBe(0);
  });

  it("gera prompt com avaliação no encerramento e sugestão de reunião no financeiro", () => {
    const policy = DEFAULT_CONVERSATION_POLICY;
    const lead = { name: "Beatriz", companyOrSegment: "Ótica", email: "bia@otica.com" };

    const closingEval = evaluateTurnPolicy({ policy, userMessage: "Era somente isso, obrigada!", lead });
    const closingPrompt = buildConversationPolicyPromptSection({
      policy,
      evaluation: closingEval,
      lead,
      channel: "webchat",
      isFirstTurn: false,
    });
    expect(closingPrompt).toContain("ENCERRAMENTO CORDIAL + AVALIAÇÃO");
    expect(closingPrompt).toContain("**Beatriz**");

    const finEval = evaluateTurnPolicy({ policy, userMessage: "Quais são os preços e condições?", lead });
    const finPrompt = buildConversationPolicyPromptSection({
      policy,
      evaluation: finEval,
      lead,
      channel: "webchat",
      isFirstTurn: false,
    });
    expect(finPrompt).toContain("ASSUNTO FINANCEIRO");
    expect(finPrompt).toContain("reunião");
  });
});

describe("Formatador Rico de Chat (sem asteriscos crus)", () => {
  it("converte tópicos com asteriscos, destaca palavras-chave em azul e negrita o nome do lead", () => {
    const raw =
      "Olá **Carlos**, veja os principais destaques do **Centro Comercial**:\n* **Âncoras:** Grandes marcas nacionais.\n* **Alimentação:** Cafeterias e restaurantes.\n\nQual dessas opções faz mais sentido para você, Carlos?";
    const blocks = parseChatMessageBlocks(raw, { contactName: "Carlos" });

    expect(blocks.length).toBe(3);
    expect(blocks[0].type).toBe("paragraph");
    expect(blocks[1].type).toBe("bullet_list");
    expect(blocks[2].type).toBe("paragraph");

    if (blocks[0].type === "paragraph") {
      expect(blocks[0].tokens.some((t) => t.type === "lead_name" && t.value === "Carlos")).toBe(true);
      expect(blocks[0].tokens.some((t) => t.type === "keyword" && t.value === "Centro Comercial")).toBe(true);
    }

    if (blocks[1].type === "bullet_list") {
      expect(blocks[1].items.length).toBe(2);
      expect(blocks[1].items[0].some((t) => t.type === "keyword" && t.value === "Âncoras:")).toBe(true);
    }

    if (blocks[2].type === "paragraph") {
      expect(blocks[2].tokens.some((t) => t.type === "lead_name" && t.value === "Carlos")).toBe(true);
    }

    // Garante que nenhum token devolva asteriscos crus
    const allText = JSON.stringify(blocks);
    expect(allText).not.toContain("*");
  });

  it("converte [[CALENDAR_CTA:...]] e links .ics legados em bloco de botão azul sem URL crua", () => {
    const raw =
      "Convite enviado!\n\n📅 Data e horário: sexta-feira, 18/12/2026, 10:00 (horário de Brasília)\n[[CALENDAR_CTA:Confirmar convite na agenda|mariana@exemplo.com]]";
    const blocks = parseChatMessageBlocks(raw, { contactName: "Mariana" });
    const cta = blocks.find((b) => b.type === "calendar_cta");
    expect(cta).toEqual({
      type: "calendar_cta",
      label: "Confirmar convite na agenda",
      email: "mariana@exemplo.com",
    });

    const legacy =
      "📎 Adicionar à agenda (.ics): https://app.nexusia.work/api/public/appointments/abc/ics?t=xyz";
    const legacyBlocks = parseChatMessageBlocks(legacy);
    expect(legacyBlocks).toEqual([
      { type: "calendar_cta", label: "Confirmar convite na agenda" },
    ]);
  });
});
