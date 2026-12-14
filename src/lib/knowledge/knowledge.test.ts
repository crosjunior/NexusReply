import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { daysLeftToRestore, knowledgeArchiveCutoff, KNOWLEDGE_RESTORE_DAYS, MAX_KNOWLEDGE_FILE_BYTES } from "./limits";
import { detectDocumentSourceType, parseAndChunkContent, splitTextIntoUploadParts } from "./parser";
import { extractKnowledgeSearchTerms, rankKnowledgeChunk } from "./search";

const chunkText = (md: string) =>
  parseAndChunkContent("doc.md", "md", md).chunks.map((c) => c.content).join("\n");

describe("importação de markdown", () => {
  it("mantém o texto logo abaixo do título, sem linha em branco", () => {
    const text = chunkText("# Horários\nAberto das 10h às 22h\n\n## Contato\nLigue 13 3333-0000");
    expect(text).toContain("Aberto das 10h às 22h");
    expect(text).toContain("Ligue 13 3333-0000");
  });

  it("fragmenta rápido tabelas longas sem pontuação, em trechos limitados", () => {
    const table = Array.from({ length: 20_000 }, (_, i) => `| loja ${i} | piso ${i} |`).join("\n");
    const started = Date.now();
    const { chunks } = parseAndChunkContent("doc.md", "md", table);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(Math.max(...chunks.map((c) => c.content.length))).toBeLessThanOrEqual(1400);
    expect(chunks.at(-1)!.content).toContain("loja 19999");
  });

  it("não corrompe URLs e valores e remove caractere nulo", () => {
    const text = chunkText(
      `${"Frase de preenchimento. ".repeat(50)}Veja https://www.site.com.br por R$ 1.500,00\u0000`,
    );
    expect(text).toContain("https://www.site.com.br por R$ 1.500,00");
    expect(text).not.toContain("\u0000");
  });

  it("detecta extensão .md e fatia textos > 240 KB em partes seguras", () => {
    expect(detectDocumentSourceType("base-conhecimento-brisamar-shopping.md")).toBe("md");
    const bigMd = Array.from(
      { length: 2500 },
      (_, i) => `## Loja ${i}\nLocalizada no piso L${(i % 3) + 1}, horário das 10h às 22h.`,
    ).join("\n\n");
    const parts = splitTextIntoUploadParts(bigMd, 50_000);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(50_000);
    }
    expect(parts.join("\n\n")).toContain("Loja 2499");
  });
});

describe("prazo de restauração", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  it("conta 30 dias a partir do arquivamento", () => {
    expect(daysLeftToRestore("2026-12-31T12:00:00Z", now)).toBe(30);
    expect(daysLeftToRestore("2026-12-02T12:00:00Z", now)).toBe(1);
    expect(daysLeftToRestore("2026-11-01T12:00:00Z", now)).toBe(0);
    expect(knowledgeArchiveCutoff(now)).toBe("2026-12-01T12:00:00.000Z");
  });
});

describe("busca lexical e ranqueamento da base de conhecimento", () => {
  it("remove stopwords de perguntas preservando a frase da loja ('luz da lua')", () => {
    const parsed = extractKnowledgeSearchTerms("tem a loja luz da lua?");
    expect(parsed.phrase).toBe("luz da lua");
    expect(parsed.terms).toEqual(["luz", "lua"]);
  });

  it("ranqueia o chunk com a loja exata acima de chunks genéricos", () => {
    const storeChunk = "LIZ LINGERIE\nLOUNGERIE\nLUPO\nLUZ DA LUA\nMAHOGANY";
    const genericChunk = "Todas as lojas do shopping tem horário padrão de funcionamento das 10h às 22h.";

    const scoreStore = rankKnowledgeChunk(storeChunk, "tem a loja luz da lua?", 0.5);
    const scoreGeneric = rankKnowledgeChunk(genericChunk, "tem a loja luz da lua?", 0.5);
    expect(scoreStore).toBeGreaterThan(scoreGeneric + 10);
  });

  it("suporta stopwords extras configuradas por workspace", () => {
    const parsed = extractKnowledgeSearchTerms("tem clínica dermatologia centro?", ["clínica"]);
    expect(parsed.phrase).toBe("dermatologia centro");
    expect(parsed.terms).toEqual(["dermatologia", "centro"]);
  });
});

describe("caracterização P1 — tipos, chunking, limites e ranqueamento", () => {
  it("detecta todos os tipos de extensão suportados", () => {
    expect(detectDocumentSourceType("catalogo.PDF")).toBe("pdf");
    expect(detectDocumentSourceType("manual.docx")).toBe("docx");
    expect(detectDocumentSourceType("contrato.doc")).toBe("docx");
    expect(detectDocumentSourceType("tabela.xlsx")).toBe("xlsx");
    expect(detectDocumentSourceType("planilha.xls")).toBe("xlsx");
    expect(detectDocumentSourceType("dados.csv")).toBe("csv");
    expect(detectDocumentSourceType("guia.markdown")).toBe("md");
    expect(detectDocumentSourceType("notas.txt")).toBe("txt");
    expect(detectDocumentSourceType("sem-extensao")).toBe("txt");
  });

  it("gera contentJson e chunks consistentes para md, txt e url", () => {
    const mdRes = parseAndChunkContent("Guia Geral", "md", "# Regras\nTexto inicial.\n\n# Prazos\nAté 10 dias.");
    expect(mdRes.sourceType).toBe("md");
    expect(mdRes.contentJson.total_sections).toBe(2);
    expect(mdRes.chunks).toHaveLength(2);
    expect(mdRes.chunks[0].content).toBe("[Regras]\nTexto inicial.");
    expect(mdRes.chunks[1].metadata.section).toBe("Prazos");

    const txtRes = parseAndChunkContent("FAQ", "txt", "Atendimento:\n\nSegunda a sexta das 9h às 18h.");
    expect(txtRes.sourceType).toBe("txt");
    expect(txtRes.chunks[0].content).toBe("[Atendimento]\nSegunda a sexta das 9h às 18h.");

    const urlRes = parseAndChunkContent("Site Oficial", "url", "Bem-vindo à página institucional.", {
      url: "https://exemplo.com.br/sobre",
    });
    expect(urlRes.sourceType).toBe("url");
    expect(urlRes.contentJson.metadata).toEqual({ url: "https://exemplo.com.br/sobre" });
    expect(urlRes.chunks[0].metadata.url).toBe("https://exemplo.com.br/sobre");
  });

  it("preserva splitTextIntoUploadParts vazio e pequeno", () => {
    expect(splitTextIntoUploadParts("   ")).toEqual([]);
    expect(splitTextIntoUploadParts("texto curto", 100)).toEqual(["texto curto"]);
  });

  it("trava constantes de limite de arquivo e prazo de restauração", () => {
    expect(MAX_KNOWLEDGE_FILE_BYTES).toBe(5 * 1024 * 1024);
    expect(KNOWLEDGE_RESTORE_DAYS).toBe(30);
  });

  it("mantém ranqueamento consistente em 3 cenários de busca", () => {
    // 1) Cobertura completa de termos supera correspondência parcial
    const fullChunk = "Horário de funcionamento aos domingos: das 12h às 20h.";
    const partialChunk = "Horário de entrega de fornecedores na doca.";
    expect(rankKnowledgeChunk(fullChunk, "horário funcionamento domingo", 0.5)).toBeGreaterThan(
      rankKnowledgeChunk(partialChunk, "horário funcionamento domingo", 0.5),
    );

    // 2) Frase exata supera termos soltos separados
    const exactChunk = "Tabela de valores do Piso 2 Comercial disponível no anexo.";
    const scatteredChunk = "Área comercial com tabela atualizada no piso térreo.";
    expect(rankKnowledgeChunk(exactChunk, "piso 2 comercial", 1)).toBeGreaterThan(
      rankKnowledgeChunk(scatteredChunk, "piso 2 comercial", 1),
    );

    // 3) Consulta vazia ou sem correspondência preserva baseRank
    expect(rankKnowledgeChunk("Conteúdo qualquer", "", 2.5)).toBe(2.5);
    expect(rankKnowledgeChunk("Conteúdo qualquer", "xyzabc999", 2.5)).toBe(2.5);
  });
});
