import { describe, expect, it } from "vitest";
import {
  applyUnitsImportAtomic,
  buildHistoryEntriesForImport,
  computeUnitsImportPreview,
  parseUnitsFromCsvText,
  parseUnitsFromExtractedPdfText,
  parseUnitsFromSpreadsheetRows,
  type ExistingUnitSnapshot,
  type MapUnitHistoryInsert,
  type UnitsImportRepository,
} from "./units-import";

function createInMemoryRepo(initial: ExistingUnitSnapshot[]): {
  repo: UnitsImportRepository;
  units: ExistingUnitSnapshot[];
  history: MapUnitHistoryInsert[];
} {
  const units = initial.map((u) => ({ ...u }));
  const history: MapUnitHistoryInsert[] = [];

  const repo: UnitsImportRepository = {
    async listUnits(workspaceId) {
      return units.filter((u) => u.workspace_id === workspaceId).map((u) => ({ ...u }));
    },
    async updateUnit(workspaceId, unitId, patch) {
      const target = units.find((u) => u.workspace_id === workspaceId && u.id === unitId);
      if (!target) throw new Error("Unidade não encontrada no workspace.");
      target.status = patch.status;
      target.area_m2 = patch.area_m2;
      target.notes = patch.notes;
    },
    async insertHistory(entries) {
      history.push(...entries);
    },
  };

  return { repo, units, history };
}

describe("P16 — Importação de unidades (planilha, PDF, diff, tudo-ou-nada, histórico e multiempresa)", () => {
  it("faz parsing de planilha CSV e XLSX (linhas) com status em pt-BR e área decimal", () => {
    const csv = [
      "Código;Status;Área (m²);Observações",
      "L101;Reservada;68,5 m²;Em negociação com franquia",
      "L102;Locada;120.0;Contrato assinado",
    ].join("\n");

    const fromCsv = parseUnitsFromCsvText(csv);
    expect(fromCsv.errors).toEqual([]);
    expect(fromCsv.rows).toHaveLength(2);
    expect(fromCsv.rows[0]).toMatchObject({
      code: "L101",
      status: "reserved",
      area_m2: 68.5,
      notes: "Em negociação com franquia",
    });
    expect(fromCsv.rows[1]).toMatchObject({
      code: "L102",
      status: "leased",
      area_m2: 120,
      notes: "Contrato assinado",
    });

    const fromXlsx = parseUnitsFromSpreadsheetRows([
      ["Relatório de Unidades"],
      ["Unidade", "Situação", "Metragem", "Obs"],
      ["L101", "Disponível", "70,25", "Liberada"],
    ]);
    expect(fromXlsx.errors).toEqual([]);
    expect(fromXlsx.rows).toEqual([
      {
        rowNumber: 3,
        code: "L101",
        status: "available",
        area_m2: 70.25,
        notes: "Liberada",
      },
    ]);
  });

  it("faz parsing de texto extraído de PDF (formato chave:valor e tabela delimitada)", () => {
    const pdfText = [
      "## Página 1",
      "Código: L101; Status: Reservada; Área: 82,5 m²; Observações: Esquina principal",
      "Código: L102; Status: Locada; Área: 54 m²; Observações: Contrato 5 anos",
    ].join("\n");

    const parsed = parseUnitsFromExtractedPdfText(pdfText);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({
      code: "L101",
      status: "reserved",
      area_m2: 82.5,
      notes: "Esquina principal",
    });

    const pdfPipe = [
      "## Página 1",
      "L101 | Disponível | 82,5 m² | Revisada",
      "L102 | Reservada | 54 | Proposta enviada",
    ].join("\n");
    const parsedPipe = parseUnitsFromExtractedPdfText(pdfPipe);
    expect(parsedPipe.errors).toEqual([]);
    expect(parsedPipe.rows).toHaveLength(2);
    expect(parsedPipe.rows[1]).toMatchObject({ code: "L102", status: "reserved", area_m2: 54 });
  });

  it("calcula diff exato de pré-visualização e gera entradas de histórico", () => {
    const existing: ExistingUnitSnapshot[] = [
      { id: "u-1", workspace_id: "ws-a", code: "L101", status: "available", area_m2: 60, notes: null },
      { id: "u-2", workspace_id: "ws-a", code: "L102", status: "leased", area_m2: 90, notes: "Ok" },
    ];

    const parsed = parseUnitsFromCsvText(
      "Código,Status,Área,Observações\nL101,Reservada,62.5,Proposta enviada\nL102,Locada,90,Ok",
    );

    const preview = computeUnitsImportPreview("ws-a", existing, parsed.rows, parsed.errors);
    expect(preview.valid).toBe(true);
    expect(preview.canApply).toBe(true);
    expect(preview.unchangedCount).toBe(1);
    expect(preview.changes).toHaveLength(1);
    expect(preview.changes[0]).toMatchObject({
      unitId: "u-1",
      code: "L101",
      previousStatus: "available",
      newStatus: "reserved",
      previousArea: 60,
      newArea: 62.5,
      changedFields: ["status", "area_m2", "notes"],
    });

    const history = buildHistoryEntriesForImport("ws-a", preview.changes, {
      changedBy: "user-1",
      source: "upload:csv",
    });
    expect(history).toEqual([
      {
        workspace_id: "ws-a",
        unit_id: "u-1",
        previous_status: "available",
        new_status: "reserved",
        previous_area: 60,
        new_area: 62.5,
        changed_by: "user-1",
        source: "upload:csv",
        notes: "Proposta enviada",
      },
    ]);
  });

  it("recusa tudo-ou-nada quando há código desconhecido e não altera nenhuma unidade nem grava histórico", async () => {
    const { repo, units, history } = createInMemoryRepo([
      { id: "u-1", workspace_id: "ws-a", code: "L101", status: "available", area_m2: 60, notes: null },
      { id: "u-2", workspace_id: "ws-a", code: "L102", status: "available", area_m2: 80, notes: null },
    ]);

    const parsed = parseUnitsFromCsvText(
      "Código;Status;Área\nL101;Locada;60\nL999_INEXISTENTE;Reservada;50",
    );

    const result = await applyUnitsImportAtomic(repo, {
      workspaceId: "ws-a",
      rows: parsed.rows,
      parseErrors: parsed.errors,
      changedBy: "user-1",
      source: "upload:csv",
    });

    expect(result.ok).toBe(false);
    expect(result.appliedCount).toBe(0);
    expect(result.preview.valid).toBe(false);
    expect(result.preview.errors.some((e) => e.code === "L999_INEXISTENTE")).toBe(true);
    // Garantia tudo-ou-nada: L101 permanece intacta e histórico vazio
    expect(units[0].status).toBe("available");
    expect(history).toHaveLength(0);
  });

  it("garante isolamento multiempresa (ws-a vs ws-b) na validação, aplicação e histórico", async () => {
    const { repo, units, history } = createInMemoryRepo([
      { id: "u-a1", workspace_id: "ws-a", code: "L101", status: "available", area_m2: 50, notes: null },
      { id: "u-b1", workspace_id: "ws-b", code: "B201", status: "available", area_m2: 75, notes: null },
    ]);

    // Tentar atualizar L101 (que pertence apenas ao ws-a) importando no ws-b deve falhar
    const crossAttempt = parseUnitsFromCsvText("Código,Status\nL101,Locada");
    const crossResult = await applyUnitsImportAtomic(repo, {
      workspaceId: "ws-b",
      rows: crossAttempt.rows,
      changedBy: "user-b",
      source: "webhook",
    });

    expect(crossResult.ok).toBe(false);
    expect(crossResult.preview.errors[0]?.message).toContain("L101");
    expect(units.find((u) => u.id === "u-a1")?.status).toBe("available");
    expect(history).toHaveLength(0);

    // Importação válida no ws-b altera apenas ws-b e preserva ws-a intacto
    const validB = parseUnitsFromCsvText("Código,Status,Área\nB201,Reservada,78");
    const okB = await applyUnitsImportAtomic(repo, {
      workspaceId: "ws-b",
      rows: validB.rows,
      changedBy: "user-b",
      source: "upload:xlsx",
    });

    expect(okB.ok).toBe(true);
    expect(okB.appliedCount).toBe(1);
    expect(units.find((u) => u.id === "u-b1")?.status).toBe("reserved");
    expect(units.find((u) => u.id === "u-b1")?.area_m2).toBe(78);
    expect(units.find((u) => u.id === "u-a1")?.status).toBe("available");
    expect(history).toHaveLength(1);
    expect(history[0].workspace_id).toBe("ws-b");
    expect(history[0].unit_id).toBe("u-b1");
  });
});
