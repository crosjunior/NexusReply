import { describe, expect, it } from "vitest";
import {
  buildQualificationPromptSection,
  computeQualificationScore,
  DEFAULT_EXAMPLE_QUALIFICATION_CONFIG,
  extractQualifyTags,
  isCriticalHandoffMessage,
  type QualificationCriterion,
} from "./qualification";

describe("P7 qualificação v2 — extração de [[QUALIFY]] e nota adicional", () => {
  it("extrai JSON válido de [[QUALIFY:{...}]] e remove a tag do texto", () => {
    const raw =
      'Perfeito, anotei! Vamos ver as melhores opções. [[QUALIFY:{"segmento":"Alimentação","prazo":"30 dias"}]]';
    const res = extractQualifyTags(raw);
    expect(res.hadTag).toBe(true);
    expect(res.malformedCount).toBe(0);
    expect(res.answers).toEqual({ segmento: "Alimentação", prazo: "30 dias" });
    expect(res.cleanText).toBe("Perfeito, anotei! Vamos ver as melhores opções.");
    expect(res.cleanText).not.toContain("QUALIFY");
  });

  it("remove [[QUALIFY]] mesmo com JSON malformado, aspas simples ou tag truncada sem fechamento", () => {
    const malformed1 = "Obrigado! [[QUALIFY:{segmento:'Varejo', prazo: 'imediato'}]]";
    const r1 = extractQualifyTags(malformed1);
    expect(r1.cleanText).toBe("Obrigado!");
    expect(r1.answers.segmento).toBe("Varejo");
    expect(r1.answers.prazo).toBe("imediato");

    const malformed2 = 'Entendido! [[QUALIFY:{"segmento": "Moda"';
    const r2 = extractQualifyTags(malformed2);
    expect(r2.cleanText).toBe("Entendido!");
    expect(r2.cleanText).not.toContain("[[QUALIFY");
    expect(r2.answers.segmento).toBe("Moda");

    const malformed3 = "Certo! [[QUALIFY: lixo_total_sem_json ]] Até logo.";
    const r3 = extractQualifyTags(malformed3);
    expect(r3.cleanText).toBe("Certo! Até logo.");
    expect(r3.malformedCount).toBe(1);
    expect(r3.answers).toEqual({});
  });

  it("calcula a nota adicional corretamente respeitando pesos e valores esperados", () => {
    const criteria: QualificationCriterion[] = [
      { key: "segmento", label: "Segmento", question: "Qual segmento?", weight: 40, expectedValues: ["alimentação", "moda"] },
      { key: "prazo", label: "Prazo", question: "Qual prazo?", weight: 60 },
    ];

    const partial = computeQualificationScore({ segmento: "Alimentação" }, criteria);
    expect(partial.score).toBe(40);
    expect(partial.missingKeys).toEqual(["prazo"]);

    const full = computeQualificationScore({ segmento: "Alimentação", prazo: "60 dias" }, criteria);
    expect(full.score).toBe(100);
    expect(full.missingKeys).toEqual([]);

    // Resposta fora dos valores esperados recebe 50% do peso daquele critério
    const offTarget = computeQualificationScore({ segmento: "Serviços", prazo: "60 dias" }, criteria);
    expect(offTarget.score).toBe(80);
  });

  it("gera prompt estruturado com critérios de exemplo sem vazar termos de cliente", () => {
    const section = buildQualificationPromptSection(DEFAULT_EXAMPLE_QUALIFICATION_CONFIG, {
      segmento: "Cafeteria",
    });
    expect(section).toContain("[QUALIFICAÇÃO ESTRUTURADA]");
    expect(section).toContain("[[QUALIFY:");
    expect(section).toContain('(já respondido: "Cafeteria")');
    expect(section).toContain("(pendente)");
  });

  it("identifica mensagens críticas para roteamento dedicado", () => {
    expect(isCriticalHandoffMessage("Vou abrir reclamação no Procon e acionar meu advogado")).toBe(true);
    expect(isCriticalHandoffMessage("Quero saber os valores de locação")).toBe(false);
  });
});
