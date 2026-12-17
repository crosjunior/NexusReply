import { describe, expect, it } from "vitest";
import {
  detectKnowledgeDivergences,
  parseDocumentLines,
  reconstructDocumentText,
} from "./divergence";

describe("knowledge divergence detector", () => {
  it("detecta divergência de data de inauguração com arquivo, página e linha exatos", () => {
    const docKickoff = {
      docId: "doc-1",
      docTitle: "Campanha_Kickoff.pdf",
      sourceType: "pdf",
      text: [
        "## Página 1",
        "Apresentação institucional do empreendimento.",
        "",
        "## Página 2",
        "Cronograma oficial:",
        "A previsão de inauguração do empreendimento é setembro/2027.",
      ].join("\n"),
    };

    const docMenu = {
      docId: "doc-2",
      docTitle: "Proposta_Arquitetura_Menu.md",
      sourceType: "md",
      text: [
        "# Visão Geral",
        "Estrutura do menu lateral.",
        "Inauguração prevista para o 2º semestre de 2028.",
      ].join("\n"),
    };

    const report = detectKnowledgeDivergences([docKickoff, docMenu]);
    expect(report.checkedDocsCount).toBe(2);
    const dateDiv = report.divergences.find((d) => d.id === "inauguration_date");
    expect(dateDiv).toBeDefined();
    expect(dateDiv?.severity).toBe("high");
    expect(dateDiv?.distinctValues).toEqual(
      expect.arrayContaining(["Setembro/2027", "2º semestre de 2028"]),
    );

    const occ1 = dateDiv?.occurrences.find((o) => o.docId === "doc-1");
    expect(occ1?.docTitle).toBe("Campanha_Kickoff.pdf");
    expect(occ1?.page).toBe(2);
    expect(occ1?.pageLabel).toBe("Página 2");
    expect(occ1?.line).toBe(6);

    const occ2 = dateDiv?.occurrences.find((o) => o.docId === "doc-2");
    expect(occ2?.docTitle).toBe("Proposta_Arquitetura_Menu.md");
    expect(occ2?.pageLabel).toBe("Página 1");
    expect(occ2?.line).toBe(3);
  });

  it("não gera falso positivo quando a data é equivalente ou apenas o mesmo ano", () => {
    const report = detectKnowledgeDivergences([
      {
        docId: "a",
        docTitle: "DocA.txt",
        sourceType: "txt",
        text: "Inauguração oficial: setembro de 2027.",
      },
      {
        docId: "b",
        docTitle: "DocB.txt",
        sourceType: "txt",
        text: "Previsão de inauguração: setembro/2027.\nEntrega das obras em 2027.",
      },
    ]);
    expect(report.divergences.find((d) => d.id === "inauguration_date")).toBeUndefined();
  });

  it("diferencia corretamente IGP-DI na Minuta de Locação (CO) de IGP-M com substituto IPC-FGV na Minuta de CDU", () => {
    const report = detectKnowledgeDivergences([
      {
        docId: "loc",
        docTitle: "Minuta_de_Locacao.pdf",
        sourceType: "pdf",
        text: [
          "## Página 4",
          "Cláusula 12: O reajuste anual do Custo de Ocupação (CO) utiliza o IGP-DI.",
        ].join("\n"),
      },
      {
        docId: "cdu",
        docTitle: "Minuta_de_CDU.pdf",
        sourceType: "pdf",
        text: [
          "## Página 2",
          "Cláusula 5: O reajuste mensal das parcelas de CDU utiliza o IGP-M (com IPC da FGV como substituto).",
        ].join("\n"),
      },
    ]);

    expect(report.divergences.filter((d) => d.category === "contract_index")).toHaveLength(0);
  });

  it("alerta quando dois documentos atribuem índices diferentes ao mesmo escopo contratual (CO/Locação)", () => {
    const report = detectKnowledgeDivergences([
      {
        docId: "loc1",
        docTitle: "Minuta_Locacao_Oficial.pdf",
        sourceType: "pdf",
        text: "## Página 4\nO reajuste anual do Custo de Ocupação (CO) será calculado pelo IGP-DI.",
      },
      {
        docId: "loc2",
        docTitle: "Resumo_Comercial.docx",
        sourceType: "docx",
        text: "Condições comerciais:\nO reajuste anual do Custo de Ocupação (CO) utiliza o IGP-M.",
      },
    ]);

    const idxDiv = report.divergences.find((d) => d.id === "contract_index:locacao_co");
    expect(idxDiv).toBeDefined();
    expect(idxDiv?.severity).toBe("high");
    expect(idxDiv?.distinctValues).toEqual(expect.arrayContaining(["IGP-DI", "IGP-M"]));
    expect(idxDiv?.occurrences[0].pageLabel).toBe("Página 4");
    expect(idxDiv?.occurrences[1].line).toBe(2);
  });

  it("detecta divergências em métricas (ABL, vagas) e rastreia abas de planilhas XLSX", () => {
    const report = detectKnowledgeDivergences([
      {
        docId: "sheet",
        docTitle: "Ficha_Tecnica.xlsx",
        sourceType: "xlsx",
        text: [
          "## Dados Gerais",
          "Descrição: Empreendimento com 42.000 m² de ABL e 1.900 vagas cobertas.",
        ].join("\n"),
      },
      {
        docId: "deck",
        docTitle: "Apresentacao.md",
        sourceType: "md",
        text: "O projeto terá 45.000 m² de ABL e 2.100 vagas no estacionamento.",
      },
    ]);

    const ablDiv = report.divergences.find((d) => d.id === "metric:abl");
    expect(ablDiv).toBeDefined();
    const sheetOcc = ablDiv?.occurrences.find((o) => o.docId === "sheet");
    expect(sheetOcc?.pageLabel).toBe("Aba: Dados Gerais");
    expect(sheetOcc?.line).toBe(2);

    const vagasDiv = report.divergences.find((d) => d.id === "metric:vagas");
    expect(vagasDiv).toBeDefined();
  });

  it("reconstrói texto preservando páginas de content_json e parseia quebras de página", () => {
    const text = reconstructDocumentText({
      sections: [
        { heading: "Página 1", content: "Linha A" },
        { heading: "Página 2", content: "Linha B" },
      ],
    });
    const parsed = parseDocumentLines(text, "pdf");
    expect(parsed.find((l) => l.text === "Linha A")?.page).toBe(1);
    expect(parsed.find((l) => l.text === "Linha B")?.page).toBe(2);
  });
});
