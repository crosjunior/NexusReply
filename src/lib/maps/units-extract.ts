import "server-only";
import { extractPdfText, KnowledgeExtractionError } from "@/lib/knowledge/extractors";
import {
  parseUnitsFromCsvText,
  parseUnitsFromExtractedPdfText,
  parseUnitsFromSpreadsheetRows,
  type ParsedUnitsResult,
} from "./units-import";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

function decodeBuffer(buffer: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("latin1").decode(buffer);
  }
}

/**
 * Extrai linhas de unidades a partir de upload XLSX, CSV ou PDF
 * reaproveitando o módulo de extração do P1 (`src/lib/knowledge/extractors.ts`).
 */
export async function extractUnitsFromUploadedFile(
  fileName: string,
  buffer: Buffer,
): Promise<ParsedUnitsResult & { sourceFormat: "xlsx" | "csv" | "pdf" }> {
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    return {
      sourceFormat: "csv",
      rows: [],
      errors: [{ rowNumber: 1, message: "Arquivo excede o limite máximo de 10 MB." }],
    };
  }

  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";

  if (ext === "pdf") {
    try {
      const { text } = await extractPdfText(buffer);
      const parsed = parseUnitsFromExtractedPdfText(text);
      return { ...parsed, sourceFormat: "pdf" };
    } catch (err) {
      const msg =
        err instanceof KnowledgeExtractionError
          ? err.message
          : "Não foi possível extrair texto do PDF enviado.";
      return {
        sourceFormat: "pdf",
        rows: [],
        errors: [{ rowNumber: 1, message: msg }],
      };
    }
  }

  if (ext === "xlsx") {
    try {
      const mod = await import("read-excel-file/node");
      const readXlsxFile = mod.default;
      const sheets = await readXlsxFile(buffer);
      if (!Array.isArray(sheets) || sheets.length === 0) {
        return {
          sourceFormat: "xlsx",
          rows: [],
          errors: [{ rowNumber: 1, message: "A planilha XLSX está vazia." }],
        };
      }
      // Usa a primeira aba com dados válidos
      const firstSheet = sheets.find((s) => Array.isArray(s.data) && s.data.length > 0) ?? sheets[0];
      const parsed = parseUnitsFromSpreadsheetRows(firstSheet.data as unknown[][]);
      return { ...parsed, sourceFormat: "xlsx" };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        sourceFormat: "xlsx",
        rows: [],
        errors: [{ rowNumber: 1, message: `Falha ao ler planilha XLSX: ${detail.slice(0, 140)}` }],
      };
    }
  }

  if (ext === "csv" || ext === "txt") {
    const text = decodeBuffer(buffer);
    const parsed = parseUnitsFromCsvText(text);
    return { ...parsed, sourceFormat: "csv" };
  }

  return {
    sourceFormat: "csv",
    rows: [],
    errors: [
      {
        rowNumber: 1,
        message: "Formato não suportado. Envie uma planilha .xlsx, .csv ou documento .pdf com texto.",
      },
    ],
  };
}

/**
 * Baixa e faz parsing de uma planilha publicada por URL (CSV/XLSX/Google Sheets publicado).
 */
export async function extractUnitsFromPublishedUrl(
  rawUrl: string,
): Promise<ParsedUnitsResult & { sourceFormat: "xlsx" | "csv" | "pdf" }> {
  const trimmed = rawUrl.trim();
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    return {
      sourceFormat: "csv",
      rows: [],
      errors: [{ rowNumber: 1, message: "URL inválida. Informe um endereço https:// válido." }],
    };
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    return {
      sourceFormat: "csv",
      rows: [],
      errors: [{ rowNumber: 1, message: "Apenas URLs http:// ou https:// são permitidas." }],
    };
  }

  const host = parsedUrl.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host.endsWith(".internal") ||
    host.startsWith("169.254.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.")
  ) {
    return {
      sourceFormat: "csv",
      rows: [],
      errors: [{ rowNumber: 1, message: "Endereço interno/privado não é permitido para importação por URL." }],
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(parsedUrl.toString(), {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        sourceFormat: "csv",
        rows: [],
        errors: [{ rowNumber: 1, message: `Não foi possível baixar a URL (HTTP ${res.status}).` }],
      };
    }

    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_UPLOAD_BYTES) {
      return {
        sourceFormat: "csv",
        rows: [],
        errors: [{ rowNumber: 1, message: "O arquivo da URL excede o limite de 10 MB." }],
      };
    }

    const buffer = Buffer.from(arrayBuffer);
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    const pathname = parsedUrl.pathname.toLowerCase();

    if (contentType.includes("pdf") || pathname.endsWith(".pdf")) {
      return extractUnitsFromUploadedFile("remote.pdf", buffer);
    }
    if (
      contentType.includes("spreadsheetml") ||
      contentType.includes("excel") ||
      pathname.endsWith(".xlsx")
    ) {
      return extractUnitsFromUploadedFile("remote.xlsx", buffer);
    }
    return extractUnitsFromUploadedFile("remote.csv", buffer);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      sourceFormat: "csv",
      rows: [],
      errors: [{ rowNumber: 1, message: `Erro ao consultar URL da planilha: ${msg.slice(0, 140)}` }],
    };
  }
}
