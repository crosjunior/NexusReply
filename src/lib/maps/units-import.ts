import { parseCsv } from "@/lib/crm/import";
import type {
  MapUnitStatus,
  UnitImportDiffItem,
  UnitImportPreview,
  UnitImportRow,
  UnitImportValidationError,
} from "./types";

const STATUS_SYNONYMS: Record<string, MapUnitStatus> = {
  available: "available",
  disponivel: "available",
  livre: "available",
  aberta: "available",
  aberto: "available",
  vaga: "available",
  reserved: "reserved",
  reservada: "reserved",
  reservado: "reserved",
  "em negociacao": "reserved",
  negociacao: "reserved",
  proposta: "reserved",
  leased: "leased",
  locada: "leased",
  locado: "leased",
  alugada: "leased",
  alugado: "leased",
  ocupada: "leased",
  ocupado: "leased",
  vendida: "leased",
  vendido: "leased",
};

function stripAccents(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/²/g, "2")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeUnitCode(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw).trim().toUpperCase();
}

export function normalizeUnitStatus(raw: unknown): MapUnitStatus | null {
  if (raw === null || raw === undefined) return null;
  const key = stripAccents(String(raw));
  if (!key) return null;
  return STATUS_SYNONYMS[key] ?? null;
}

/**
 * Converte área em m² aceitando formatos BR e US (ex.: "120,5", "120.5 m²", "1.250,40 m2").
 * Retorna `undefined` quando o campo está vazio (sem alteração), `null` quando inválido.
 */
export function parseAreaM2(raw: unknown): number | undefined | null {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Math.round(raw * 100) / 100;
  }
  const str = String(raw)
    .replace(/m\s*[²2]/gi, "")
    .replace(/\s+/g, "")
    .trim();
  if (!str) return undefined;

  let normalized = str;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(normalized)) {
    normalized = normalized.replace(/\./g, "").replace(",", ".");
  } else if (normalized.includes(",") && !normalized.includes(".")) {
    normalized = normalized.replace(",", ".");
  } else if (normalized.includes(",") && normalized.includes(".")) {
    normalized = normalized.replace(/,/g, "");
  }

  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

type ColumnKey = "code" | "status" | "area_m2" | "notes" | "suggested_segment";

function mapHeaderToColumn(header: string): ColumnKey | null {
  const h = stripAccents(header);
  if (
    h === "codigo" ||
    h === "cod" ||
    h === "code" ||
    h === "unidade" ||
    h === "loja" ||
    h === "codigo da unidade" ||
    h === "codigo unidade" ||
    h === "luc"
  ) {
    return "code";
  }
  if (h === "status" || h === "situacao" || h === "disponibilidade" || h === "estado") {
    return "status";
  }
  if (h === "area" || h === "area_m2" || h === "area m2" || h === "area (m2)" || h === "m2" || h === "metragem") {
    return "area_m2";
  }
  if (h === "observacoes" || h === "observacao" || h === "obs" || h === "notes" || h === "nota" || h === "notas") {
    return "notes";
  }
  if (h === "segmento" || h === "segmento sugerido" || h === "suggested_segment" || h === "categoria") {
    return "suggested_segment";
  }
  return null;
}

export interface ParsedUnitsResult {
  rows: UnitImportRow[];
  errors: UnitImportValidationError[];
}

export function parseUnitsFromSpreadsheetRows(rawRows: unknown[][]): ParsedUnitsResult {
  const nonEmpty = rawRows
    .map((r) => r.map((c) => (c === null || c === undefined ? "" : String(c).trim())))
    .filter((r) => r.some((c) => c.length > 0));

  if (nonEmpty.length < 2) {
    return {
      rows: [],
      errors: [{ rowNumber: 1, message: "A planilha precisa conter cabeçalho e ao menos uma linha de unidade." }],
    };
  }

  // Encontra a linha de cabeçalho (primeira linha com pelo menos "código" ou 2 colunas mapeáveis)
  let headerIdx = 0;
  let colMap: Partial<Record<ColumnKey, number>> = {};

  for (let i = 0; i < Math.min(5, nonEmpty.length); i++) {
    const candidate: Partial<Record<ColumnKey, number>> = {};
    nonEmpty[i].forEach((cell, idx) => {
      const key = mapHeaderToColumn(cell);
      if (key && candidate[key] === undefined) candidate[key] = idx;
    });
    if (candidate.code !== undefined) {
      headerIdx = i;
      colMap = candidate;
      break;
    }
  }

  if (colMap.code === undefined) {
    return {
      rows: [],
      errors: [
        {
          rowNumber: 1,
          message:
            'Coluna obrigatória "código" (ou "unidade"/"loja"/"code") não encontrada no cabeçalho da planilha.',
        },
      ],
    };
  }

  const rows: UnitImportRow[] = [];
  const errors: UnitImportValidationError[] = [];

  for (let i = headerIdx + 1; i < nonEmpty.length; i++) {
    const line = nonEmpty[i];
    const rowNumber = i + 1;
    const rawCode = line[colMap.code] ?? "";
    const code = normalizeUnitCode(rawCode);
    if (!code) {
      errors.push({ rowNumber, message: `Linha ${rowNumber}: código da unidade ausente.` });
      continue;
    }

    let status: MapUnitStatus | undefined;
    if (colMap.status !== undefined) {
      const rawStatus = line[colMap.status] ?? "";
      if (rawStatus.trim()) {
        const parsedStatus = normalizeUnitStatus(rawStatus);
        if (!parsedStatus) {
          errors.push({
            rowNumber,
            code,
            message: `Linha ${rowNumber} (${code}): status inválido "${rawStatus}". Use Disponível, Reservada ou Locada.`,
          });
          continue;
        }
        status = parsedStatus;
      }
    }

    let area_m2: number | undefined;
    if (colMap.area_m2 !== undefined) {
      const rawArea = line[colMap.area_m2] ?? "";
      const parsedArea = parseAreaM2(rawArea);
      if (parsedArea === null) {
        errors.push({
          rowNumber,
          code,
          message: `Linha ${rowNumber} (${code}): área inválida "${rawArea}".`,
        });
        continue;
      }
      area_m2 = parsedArea;
    }

    const notes =
      colMap.notes !== undefined && line[colMap.notes] !== undefined && line[colMap.notes].trim() !== ""
        ? line[colMap.notes].trim()
        : undefined;

    const suggested_segment =
      colMap.suggested_segment !== undefined && line[colMap.suggested_segment]?.trim()
        ? line[colMap.suggested_segment].trim()
        : undefined;

    rows.push({
      rowNumber,
      code,
      ...(status !== undefined ? { status } : {}),
      ...(area_m2 !== undefined ? { area_m2 } : {}),
      ...(notes !== undefined ? { notes } : {}),
      ...(suggested_segment !== undefined ? { suggested_segment } : {}),
    });
  }

  return { rows, errors };
}

export function parseUnitsFromCsvText(text: string): ParsedUnitsResult {
  const clean = text.replace(/^\uFEFF/, "").trim();
  if (!clean) {
    return {
      rows: [],
      errors: [{ rowNumber: 1, message: "O arquivo CSV está vazio." }],
    };
  }
  const parsed = parseCsv(clean);
  const allRows: string[][] = [];
  if (parsed.headers.length > 0) allRows.push(parsed.headers);
  for (const r of parsed.rows) allRows.push(r);
  return parseUnitsFromSpreadsheetRows(allRows);
}

/**
 * Faz o parsing do texto extraído de um PDF (via `extractPdfText` do P1) contendo
 * linhas de unidades nos formatos:
 * - Chave/valor: `Código: L101; Status: Reservada; Área: 80,5 m²; Observações: Esquina`
 * - Delimitado (`|`, `;`, `\t`): `L101 | Disponível | 45,5 m² | Próximo à entrada`
 * - Tabular por espaços: `L101   Reservada   68,0   Frente praça`
 */
export function parseUnitsFromExtractedPdfText(text: string): ParsedUnitsResult {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^##\s*P[áa]gina\s+\d+/i.test(l) && !/^[-=|+]{3,}$/.test(l));

  if (lines.length === 0) {
    return {
      rows: [],
      errors: [{ rowNumber: 1, message: "Nenhum dado de unidade encontrado no texto do PDF." }],
    };
  }

  // Se o texto já estiver em formato tabular delimitado com cabeçalho reconhecível
  const firstPipeOrSemi = lines.find((l) => l.includes("|") || l.includes(";") || l.includes("\t"));
  if (firstPipeOrSemi && !/c[óo]digo\s*:/i.test(firstPipeOrSemi)) {
    const delim = firstPipeOrSemi.includes("|") ? "|" : firstPipeOrSemi.includes(";") ? ";" : "\t";
    const splitLines = lines
      .filter((l) => l.includes(delim))
      .map((l) => l.replace(/^\|/, "").replace(/\|$/, "").split(delim).map((c) => c.trim()));
    if (splitLines.length >= 2) {
      const hasHeader = splitLines[0].some((c) => mapHeaderToColumn(c) === "code");
      if (hasHeader) {
        return parseUnitsFromSpreadsheetRows(splitLines);
      }
    }
  }

  const rows: UnitImportRow[] = [];
  const errors: UnitImportValidationError[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const rowNumber = idx + 1;

    // Pula linha de cabeçalho simples sem delimitador forte
    if (/^(c[óo]digo|unidade|loja)\s+(status|situa[çc][ãa]o)/i.test(line)) {
      continue;
    }

    // Formato 1: chave: valor (ex: "Código: L101; Status: Reservada; Área: 80; Observações: ...")
    if (/(?:c[óo]digo|unidade|loja)\s*:/i.test(line)) {
      const segments = line.split(/[;|]/).map((s) => s.trim()).filter(Boolean);
      const record: Partial<Record<ColumnKey, string>> = {};
      for (const seg of segments) {
        const colonIdx = seg.indexOf(":");
        if (colonIdx <= 0) continue;
        const k = mapHeaderToColumn(seg.slice(0, colonIdx));
        const v = seg.slice(colonIdx + 1).trim();
        if (k) record[k] = v;
      }

      const code = normalizeUnitCode(record.code);
      if (!code) {
        errors.push({ rowNumber, message: `Linha ${rowNumber}: código da unidade não identificado.` });
        continue;
      }

      let status: MapUnitStatus | undefined;
      if (record.status) {
        const st = normalizeUnitStatus(record.status);
        if (!st) {
          errors.push({ rowNumber, code, message: `Linha ${rowNumber} (${code}): status inválido "${record.status}".` });
          continue;
        }
        status = st;
      }

      let area_m2: number | undefined;
      if (record.area_m2 !== undefined && record.area_m2 !== "") {
        const parsedArea = parseAreaM2(record.area_m2);
        if (parsedArea === null) {
          errors.push({ rowNumber, code, message: `Linha ${rowNumber} (${code}): área inválida "${record.area_m2}".` });
          continue;
        }
        area_m2 = parsedArea;
      }

      rows.push({
        rowNumber,
        code,
        ...(status !== undefined ? { status } : {}),
        ...(area_m2 !== undefined ? { area_m2 } : {}),
        ...(record.notes ? { notes: record.notes } : {}),
        ...(record.suggested_segment ? { suggested_segment: record.suggested_segment } : {}),
      });
      continue;
    }

    // Formato 2: delimitador `|`, `;`, `\t` ou 2+ espaços sem cabeçalho
    let parts: string[] = [];
    if (line.includes("|")) {
      parts = line.replace(/^\|/, "").replace(/\|$/, "").split("|").map((s) => s.trim());
    } else if (line.includes(";")) {
      parts = line.split(";").map((s) => s.trim());
    } else if (line.includes("\t")) {
      parts = line.split("\t").map((s) => s.trim());
    } else if (/\s{2,}/.test(line)) {
      parts = line.split(/\s{2,}/).map((s) => s.trim());
    }

    if (parts.length >= 2) {
      const code = normalizeUnitCode(parts[0]);
      if (!code || !/^[A-Z0-9][A-Z0-9._-]{0,29}$/.test(code)) {
        continue; // ignora linhas de texto livre/título do PDF
      }
      const status = normalizeUnitStatus(parts[1]);
      if (!status) {
        errors.push({
          rowNumber,
          code,
          message: `Linha ${rowNumber} (${code}): status inválido "${parts[1]}". Use Disponível, Reservada ou Locada.`,
        });
        continue;
      }
      let area_m2: number | undefined;
      if (parts[2]) {
        const parsedArea = parseAreaM2(parts[2]);
        if (parsedArea === null) {
          errors.push({ rowNumber, code, message: `Linha ${rowNumber} (${code}): área inválida "${parts[2]}".` });
          continue;
        }
        area_m2 = parsedArea;
      }
      const notes = parts.slice(3).join(" ").trim() || undefined;
      rows.push({
        rowNumber,
        code,
        status,
        ...(area_m2 !== undefined ? { area_m2 } : {}),
        ...(notes !== undefined ? { notes } : {}),
      });
    }
  }

  if (rows.length === 0 && errors.length === 0) {
    errors.push({
      rowNumber: 1,
      message:
        "Não foi possível reconhecer linhas de unidades no PDF. Use colunas (Código, Status, Área, Observações) ou formato 'Código: X; Status: Y'.",
    });
  }

  return { rows, errors };
}

export interface ExistingUnitSnapshot {
  id: string;
  workspace_id: string;
  code: string;
  status: MapUnitStatus;
  area_m2: number | null;
  notes: string | null;
}

/**
 * Calcula pré-visualização com diff exato e validação tudo-ou-nada,
 * isolada estritamente ao `workspaceId` informado.
 */
export function computeUnitsImportPreview(
  workspaceId: string,
  existingUnits: ExistingUnitSnapshot[],
  parsedRows: UnitImportRow[],
  parseErrors: UnitImportValidationError[] = [],
): UnitImportPreview {
  const errors: UnitImportValidationError[] = [...parseErrors];
  const scopedByCode = new Map<string, ExistingUnitSnapshot>();

  for (const u of existingUnits) {
    if (u.workspace_id !== workspaceId) continue;
    scopedByCode.set(normalizeUnitCode(u.code), u);
  }

  if (parsedRows.length === 0 && errors.length === 0) {
    errors.push({ rowNumber: 1, message: "Nenhuma unidade encontrada para importação." });
  }

  const seenCodes = new Set<string>();
  const changes: UnitImportDiffItem[] = [];
  let unchangedCount = 0;

  for (const row of parsedRows) {
    const code = normalizeUnitCode(row.code);
    if (!code || !/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(code)) {
      errors.push({
        rowNumber: row.rowNumber,
        code: row.code,
        message: `Linha ${row.rowNumber}: código malformado "${row.code}".`,
      });
      continue;
    }

    if (seenCodes.has(code)) {
      errors.push({
        rowNumber: row.rowNumber,
        code,
        message: `Linha ${row.rowNumber}: código duplicado "${code}" no arquivo de importação.`,
      });
      continue;
    }
    seenCodes.add(code);

    const existing = scopedByCode.get(code);
    if (!existing) {
      errors.push({
        rowNumber: row.rowNumber,
        code,
        message: `Linha ${row.rowNumber}: código "${code}" não existe neste workspace.`,
      });
      continue;
    }

    const nextStatus = row.status ?? existing.status;
    const nextArea = row.area_m2 !== undefined ? row.area_m2 : existing.area_m2;
    const nextNotes = row.notes !== undefined ? row.notes : existing.notes;

    const changedFields: Array<"status" | "area_m2" | "notes"> = [];
    if (nextStatus !== existing.status) changedFields.push("status");
    const prevAreaNum = existing.area_m2 === null ? null : Number(existing.area_m2);
    const nextAreaNum = nextArea === null ? null : Number(nextArea);
    if (prevAreaNum !== nextAreaNum) changedFields.push("area_m2");
    if ((existing.notes ?? null) !== (nextNotes ?? null)) changedFields.push("notes");

    if (changedFields.length === 0) {
      unchangedCount++;
    } else {
      changes.push({
        unitId: existing.id,
        code: existing.code,
        previousStatus: existing.status,
        newStatus: nextStatus,
        previousArea: prevAreaNum,
        newArea: nextAreaNum,
        previousNotes: existing.notes ?? null,
        newNotes: nextNotes ?? null,
        changedFields,
      });
    }
  }

  const valid = errors.length === 0;
  return {
    workspaceId,
    valid,
    canApply: valid && changes.length > 0,
    totalParsed: parsedRows.length,
    changes,
    unchangedCount,
    errors,
  };
}

export interface MapUnitHistoryInsert {
  workspace_id: string;
  unit_id: string;
  previous_status: MapUnitStatus;
  new_status: MapUnitStatus;
  previous_area: number | null;
  new_area: number | null;
  changed_by: string | null;
  source: string;
  notes: string | null;
}

export function buildHistoryEntriesForImport(
  workspaceId: string,
  changes: UnitImportDiffItem[],
  opts: { changedBy?: string | null; source: string },
): MapUnitHistoryInsert[] {
  return changes.map((ch) => ({
    workspace_id: workspaceId,
    unit_id: ch.unitId,
    previous_status: ch.previousStatus,
    new_status: ch.newStatus,
    previous_area: ch.previousArea,
    new_area: ch.newArea,
    changed_by: opts.changedBy ?? null,
    source: opts.source,
    notes: ch.newNotes,
  }));
}

export interface UnitsImportRepository {
  listUnits(workspaceId: string): Promise<ExistingUnitSnapshot[]>;
  updateUnit(
    workspaceId: string,
    unitId: string,
    patch: { status: MapUnitStatus; area_m2: number | null; notes: string | null },
  ): Promise<void>;
  insertHistory(entries: MapUnitHistoryInsert[]): Promise<void>;
}

/**
 * Aplica importação com garantia tudo-ou-nada: se houver qualquer código desconhecido
 * ou linha malformada, nenhuma unidade é alterada e nenhum histórico é gravado.
 * Nunca apaga unidades existentes.
 */
export async function applyUnitsImportAtomic(
  repo: UnitsImportRepository,
  params: {
    workspaceId: string;
    rows: UnitImportRow[];
    parseErrors?: UnitImportValidationError[];
    changedBy?: string | null;
    source: string;
  },
): Promise<{
  ok: boolean;
  preview: UnitImportPreview;
  appliedCount: number;
  statusChangedUnits: Array<{ code: string; previousStatus: MapUnitStatus; newStatus: MapUnitStatus }>;
}> {
  const existing = await repo.listUnits(params.workspaceId);
  const preview = computeUnitsImportPreview(
    params.workspaceId,
    existing,
    params.rows,
    params.parseErrors ?? [],
  );

  if (!preview.valid) {
    return { ok: false, preview, appliedCount: 0, statusChangedUnits: [] };
  }

  if (preview.changes.length === 0) {
    return { ok: true, preview, appliedCount: 0, statusChangedUnits: [] };
  }

  for (const ch of preview.changes) {
    await repo.updateUnit(params.workspaceId, ch.unitId, {
      status: ch.newStatus,
      area_m2: ch.newArea,
      notes: ch.newNotes,
    });
  }

  const historyEntries = buildHistoryEntriesForImport(params.workspaceId, preview.changes, {
    changedBy: params.changedBy ?? null,
    source: params.source,
  });
  await repo.insertHistory(historyEntries);

  const statusChangedUnits = preview.changes
    .filter((ch) => ch.previousStatus !== ch.newStatus)
    .map((ch) => ({
      code: ch.code,
      previousStatus: ch.previousStatus,
      newStatus: ch.newStatus,
    }));

  return {
    ok: true,
    preview,
    appliedCount: preview.changes.length,
    statusChangedUnits,
  };
}
