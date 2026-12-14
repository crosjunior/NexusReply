import "server-only";
import { parseCsv } from "@/lib/crm/import";
import type { DocumentSourceType } from "./types";

export const SCANNED_PDF_ERROR_MESSAGE =
  "Este PDF é uma imagem; envie a versão com texto ou um XLSX/markdown";

export class KnowledgeExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KnowledgeExtractionError";
  }
}

export interface ExtractedDocumentText {
  sourceType: DocumentSourceType;
  text: string;
  pagesCount?: number;
  sheetsCount?: number;
}

export type SpreadsheetCell = string | number | boolean | Date | null | undefined;

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function hasOle2Header(buffer: Buffer): boolean {
  if (buffer.length < OLE2_MAGIC.length) return false;
  return OLE2_MAGIC.every((b, idx) => buffer[idx] === b);
}

function decodeTextBuffer(buffer: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("latin1").decode(buffer);
  }
}

function formatCellValue(value: SpreadsheetCell): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    const iso = value.toISOString();
    const [yyyy, mm, dd] = iso.slice(0, 10).split("-");
    if (iso.slice(11, 19) === "00:00:00") {
      return `${dd}/${mm}/${yyyy}`;
    }
    return `${dd}/${mm}/${yyyy} ${iso.slice(11, 16)}`;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") {
    return value ? "Sim" : "Não";
  }
  return String(value).replace(/\s+/g, " ").trim();
}

/**
 * Converte linhas tabulares em linhas legíveis `"Coluna: valor; Coluna: valor"`,
 * preservando números, moedas e unidades para busca lexical e semântica.
 */
export function formatTableRowsToLines(rawRows: SpreadsheetCell[][]): string[] {
  const nonEmptyRows = rawRows
    .map((row) => row.map(formatCellValue))
    .filter((row) => row.some((cell) => cell.length > 0));

  if (nonEmptyRows.length === 0) return [];

  const lines: string[] = [];
  let headerIdx = 0;

  // Se a primeira linha for apenas um título de 1 célula acima de um cabeçalho real multi-coluna
  const firstNonEmptyCells = nonEmptyRows[0].filter((c) => c.length > 0);
  if (nonEmptyRows.length >= 2) {
    const secondNonEmptyCells = nonEmptyRows[1].filter((c) => c.length > 0);
    if (firstNonEmptyCells.length === 1 && secondNonEmptyCells.length >= 2) {
      lines.push(firstNonEmptyCells[0]);
      headerIdx = 1;
    }
  }

  const headerRow = nonEmptyRows[headerIdx];
  const dataRows = nonEmptyRows.slice(headerIdx + 1);

  if (dataRows.length === 0) {
    lines.push(headerRow.filter(Boolean).join("; "));
    return lines.filter(Boolean);
  }

  const colCount = Math.max(headerRow.length, ...dataRows.map((r) => r.length));
  const headers = Array.from({ length: colCount }, (_, i) => headerRow[i]?.trim() || `Coluna ${i + 1}`);

  for (const row of dataRows) {
    const pairs: string[] = [];
    for (let i = 0; i < colCount; i++) {
      const val = row[i]?.trim() ?? "";
      if (!val) continue;
      pairs.push(`${headers[i]}: ${val}`);
    }
    if (pairs.length > 0) {
      lines.push(pairs.join("; "));
    }
  }

  return lines;
}

export function formatSpreadsheetSheetsToMarkdown(
  sheets: Array<{ name: string; rows: SpreadsheetCell[][] }>,
): string {
  const sections: string[] = [];

  for (const sheet of sheets) {
    const lines = formatTableRowsToLines(sheet.rows);
    if (lines.length === 0) continue;
    const sheetName = sheet.name.trim() || "Planilha";
    sections.push(`## ${sheetName}\n\n${lines.join("\n")}`);
  }

  return sections.join("\n\n").trim();
}

export function formatPdfPagesToText(pages: string[]): string {
  const parts: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    const cleanPage = (pages[i] ?? "")
      .replace(/\u0000/g, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (!cleanPage) continue;
    parts.push(`## Página ${i + 1}\n\n${cleanPage}`);
  }
  return parts.join("\n\n").trim();
}

export async function extractPdfText(buffer: Buffer): Promise<{ text: string; pagesCount: number }> {
  let pages: string[] = [];
  try {
    const { extractText } = await import("unpdf");
    const result = await extractText(new Uint8Array(buffer), { mergePages: false });
    pages = Array.isArray(result.text) ? result.text : [String(result.text ?? "")];
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new KnowledgeExtractionError(
      `Não foi possível ler este PDF (${detail.slice(0, 120)}). Verifique se o arquivo não está corrompido ou protegido por senha.`,
    );
  }

  const formatted = formatPdfPagesToText(pages);
  const nonEmptyChars = pages.join("").replace(/\s+/g, "").length;
  if (!formatted || nonEmptyChars === 0) {
    throw new KnowledgeExtractionError(SCANNED_PDF_ERROR_MESSAGE);
  }

  return { text: formatted, pagesCount: pages.length };
}

export async function extractDocxText(buffer: Buffer, fileName = ""): Promise<string> {
  const ext = fileName.split(".").pop()?.toLowerCase();
  if (ext === "doc" || hasOle2Header(buffer)) {
    throw new KnowledgeExtractionError(
      "Arquivos .doc antigos não são suportados. Salve como .docx ou .pdf e envie novamente.",
    );
  }

  let raw = "";
  try {
    const mammoth = await import("mammoth");
    const extractor = mammoth.extractRawText ?? mammoth.default?.extractRawText;
    if (!extractor) {
      throw new Error("Extrator de DOCX indisponível.");
    }
    const result = await extractor({ buffer });
    raw = result.value ?? "";
  } catch (err) {
    if (err instanceof KnowledgeExtractionError) throw err;
    const detail = err instanceof Error ? err.message : String(err);
    throw new KnowledgeExtractionError(
      `Não foi possível ler este arquivo Word (.docx): ${detail.slice(0, 120)}`,
    );
  }

  const clean = raw
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!clean) {
    throw new KnowledgeExtractionError("O arquivo DOCX não possui texto extraível.");
  }
  return clean;
}

export async function extractXlsxText(
  buffer: Buffer,
  fileName = "",
): Promise<{ text: string; sheetsCount: number }> {
  const ext = fileName.split(".").pop()?.toLowerCase();
  if (ext === "xls" || hasOle2Header(buffer)) {
    throw new KnowledgeExtractionError(
      "Arquivos .xls antigos não são suportados. Salve como .xlsx ou .csv e envie novamente.",
    );
  }

  let sheets: Array<{ sheet: string; data: SpreadsheetCell[][] }> = [];
  try {
    const mod = await import("read-excel-file/node");
    const readXlsxFile = mod.default;
    sheets = await readXlsxFile(buffer);
  } catch (err) {
    if (err instanceof KnowledgeExtractionError) throw err;
    const detail = err instanceof Error ? err.message : String(err);
    throw new KnowledgeExtractionError(
      `Não foi possível ler esta planilha (.xlsx): ${detail.slice(0, 120)}`,
    );
  }

  const formatted = formatSpreadsheetSheetsToMarkdown(
    sheets.map((s) => ({ name: s.sheet, rows: s.data })),
  );
  if (!formatted) {
    throw new KnowledgeExtractionError("A planilha está vazia ou não possui células com texto.");
  }

  return { text: formatted, sheetsCount: sheets.length };
}

export function extractCsvText(bufferOrText: Buffer | string, sheetName = "Dados"): string {
  const raw = typeof bufferOrText === "string" ? bufferOrText : decodeTextBuffer(bufferOrText);
  const parsed = parseCsv(raw);
  const rows: SpreadsheetCell[][] = [];
  if (parsed.headers.length > 0) rows.push(parsed.headers);
  for (const r of parsed.rows) rows.push(r);

  const formatted = formatSpreadsheetSheetsToMarkdown([{ name: sheetName, rows }]);
  if (!formatted) {
    throw new KnowledgeExtractionError("O arquivo CSV está vazio.");
  }
  return formatted;
}

/**
 * Extrai texto indexável de arquivos enviados como binário no servidor
 * (PDF, DOCX, XLSX e CSV), mantendo inalterado o caminho de texto puro/MD.
 */
export async function extractDocumentBuffer(
  fileName: string,
  buffer: Buffer,
): Promise<ExtractedDocumentText> {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";

  if (ext === "pdf") {
    const { text, pagesCount } = await extractPdfText(buffer);
    return { sourceType: "pdf", text, pagesCount };
  }

  if (ext === "docx" || ext === "doc") {
    const text = await extractDocxText(buffer, fileName);
    return { sourceType: "docx", text };
  }

  if (ext === "xlsx" || ext === "xls") {
    const { text, sheetsCount } = await extractXlsxText(buffer, fileName);
    return { sourceType: "xlsx", text, sheetsCount };
  }

  if (ext === "csv") {
    const titleWithoutExt = fileName.replace(/\.[^.]+$/, "").trim() || "Dados";
    const text = extractCsvText(buffer, titleWithoutExt);
    return { sourceType: "csv", text, sheetsCount: 1 };
  }

  if (ext === "md" || ext === "markdown") {
    const text = decodeTextBuffer(buffer).replace(/\u0000/g, "").trim();
    if (!text) throw new KnowledgeExtractionError("O arquivo Markdown está vazio.");
    return { sourceType: "md", text };
  }

  const text = decodeTextBuffer(buffer).replace(/\u0000/g, "").trim();
  if (!text) throw new KnowledgeExtractionError("O arquivo está vazio.");
  return { sourceType: "txt", text };
}
