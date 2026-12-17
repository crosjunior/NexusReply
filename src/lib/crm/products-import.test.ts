import { describe, expect, it } from "vitest";
import {
  PRODUCT_IMPORT_COLUMNS,
  buildProductIdentityKey,
  buildProductImportTemplateCsv,
  buildProductImportTemplateXlsx,
  parseProductOperation,
  parseSpreadsheetProductsBuffer,
  planProductImportBatch,
} from "./products-import";
import {
  PRODUCT_IMAGE_MAX_DIMENSION,
  shouldOpenAvatarCropper,
} from "@/lib/webchat/avatar-processing";

describe("Produtos e Serviços — Importação Excel/CSV, Template e Imagem 1:1", () => {
  it("gera template .xlsx válido com todas as colunas e lê de volta com read-excel-file", async () => {
    const buf = buildProductImportTemplateXlsx();
    expect(buf.length).toBeGreaterThan(500);

    const mod = await import("read-excel-file/node");
    const sheets = await mod.default(buf);
    expect(sheets.length).toBe(2);
    expect(sheets[0].sheet).toBe("Produtos e Servicos");
    expect(sheets[1].sheet).toBe("Instrucoes");

    const headers = sheets[0].data[0].map((c) => String(c));
    expect(headers).toEqual(PRODUCT_IMPORT_COLUMNS.map((c) => c.header));
    expect(headers).toContain("operacao");
    expect(headers).toContain("imagem_url");

    const parsed = await parseSpreadsheetProductsBuffer("modelo.xlsx", buf);
    expect(parsed.error).toBeUndefined();
    expect(parsed.rows.length).toBe(3);
    expect(parsed.rows[0].operation).toBe("INCLUSÃO");
    expect(parsed.rows[1].operation).toBe("ATUALIZAÇÃO");
    expect(parsed.rows[2].operation).toBe("EXCLUSÃO");
    expect(parsed.rows[0].image_url).toMatch(/^https:\/\//);
    expect(parsed.rows[0].attributes["Formato"]).toBe("Remoto");
  });

  it("gera e interpreta template .csv (UTF-8 BOM + ponto e vírgula)", async () => {
    const csv = buildProductImportTemplateCsv();
    const parsed = await parseSpreadsheetProductsBuffer("modelo.csv", Buffer.from(csv, "utf8"));
    expect(parsed.error).toBeUndefined();
    expect(parsed.rows.length).toBe(3);
    expect(parsed.rows[0].operation).toBe("INCLUSÃO");
    expect(parsed.rows[0].price).toBe(2500);
    expect(parsed.rows[1].operation).toBe("ATUALIZAÇÃO");
    expect(parsed.rows[2].operation).toBe("EXCLUSÃO");
  });

  it("normaliza operações INCLUSÃO, ATUALIZAÇÃO e EXCLUSÃO corretamente", () => {
    expect(parseProductOperation("INCLUSÃO")).toBe("INCLUSÃO");
    expect(parseProductOperation("inclusao")).toBe("INCLUSÃO");
    expect(parseProductOperation("ATUALIZAÇÃO")).toBe("ATUALIZAÇÃO");
    expect(parseProductOperation("atualizacao")).toBe("ATUALIZAÇÃO");
    expect(parseProductOperation("EXCLUSÃO")).toBe("EXCLUSÃO");
    expect(parseProductOperation("exclusao")).toBe("EXCLUSÃO");
    expect(parseProductOperation("desconhecida")).toBeNull();
  });

  it("valida unicidade por Nome + Descrição (bloqueia duplicados, permite atualização e exclusão)", async () => {
    const csv = [
      "operacao;nome;descricao;sku;tipo;preco;imagem_url",
      "INCLUSÃO;Consultoria Cloud;Implantação completa em nuvem;SKU-NEW-1;Serviço;3500,00;https://cdn.exemplo.com/a.png",
      "INCLUSÃO;Consultoria Cloud;Implantação completa em nuvem;SKU-NEW-2;Serviço;3500,00;https://cdn.exemplo.com/a.png",
      "INCLUSÃO;Plano Gold;Assinatura mensal corporativa;SKU-DUP-DB;Serviço;900,00;",
      "ATUALIZAÇÃO;Plano Silver;Assinatura mensal intermediária;SKU-SILVER;Serviço;1200,00;https://cdn.exemplo.com/silver.png",
      "ATUALIZAÇÃO;Item Inexistente;Descrição inexistente;SKU-404;Produto;100,00;",
      "EXCLUSÃO;Plano Legacy;Plano antigo descontinuado;;Serviço;0;",
    ].join("\n");

    const parsed = await parseSpreadsheetProductsBuffer("lote.csv", Buffer.from(csv, "utf8"));
    expect(parsed.error).toBeUndefined();

    const plan = planProductImportBatch(parsed.rows, [
      {
        id: "prod-gold",
        workspace_id: "ws-1",
        name: "Plano Gold",
        sku: "SKU-GOLD",
        description: "Status: Disponível\nModalidade: Assinatura\nAssinatura mensal corporativa",
        kind: "service",
        recurrence: "monthly",
        can_edit: true,
      },
      {
        id: "prod-silver",
        workspace_id: "ws-1",
        name: "Plano Silver",
        sku: "SKU-SILVER",
        description: "Status: Disponível\nModalidade: Assinatura\nAssinatura mensal intermediária",
        kind: "service",
        recurrence: "monthly",
        can_edit: true,
      },
      {
        id: "prod-legacy",
        workspace_id: "ws-1",
        name: "Plano Legacy",
        sku: null,
        description: "Plano antigo descontinuado",
        kind: "service",
        can_edit: true,
      },
    ]);

    expect(plan.summary).toEqual({
      totalRows: 6,
      toCreate: 1,
      toUpdate: 1,
      toDelete: 1,
      duplicates: 2,
      errors: 1,
    });

    expect(plan.items[0].status).toBe("create");
    expect(plan.items[1].status).toBe("duplicate"); // duplicado na mesma planilha
    expect(plan.items[2].status).toBe("duplicate"); // já existe no banco com mesmo nome + descrição
    expect(plan.items[3].status).toBe("update");
    expect(plan.items[3].existingId).toBe("prod-silver");
    expect(plan.items[4].status).toBe("error");
    expect(plan.items[5].status).toBe("delete");
    expect(plan.items[5].existingId).toBe("prod-legacy");
  });

  it("gera chave de identidade insensível a maiúsculas, acentos e espaços extras", () => {
    const k1 = buildProductIdentityKey("  Café  Expresso  ", "Descrição   Simples ");
    const k2 = buildProductIdentityKey("cafe expresso", "descricao simples");
    expect(k1).toBe(k2);
  });

  it("valida regra 1:1 e limite 2000x2000px para imagem de produto/serviço", () => {
    expect(shouldOpenAvatarCropper(2000, 2000, PRODUCT_IMAGE_MAX_DIMENSION)).toEqual({
      required: false,
      reason: "ok",
    });
    expect(shouldOpenAvatarCropper(2400, 2400, PRODUCT_IMAGE_MAX_DIMENSION)).toEqual({
      required: true,
      reason: "exceeds_max_dimension",
    });
    expect(shouldOpenAvatarCropper(1200, 800, PRODUCT_IMAGE_MAX_DIMENSION)).toEqual({
      required: true,
      reason: "not_square",
    });
  });
});
