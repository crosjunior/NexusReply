import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  extractCsvText,
  extractDocumentBuffer,
  extractDocxText,
  extractPdfText,
  extractXlsxText,
  formatSpreadsheetSheetsToMarkdown,
  SCANNED_PDF_ERROR_MESSAGE,
} from "./extractors";
import { parseAndChunkContent } from "./parser";

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Cria um arquivo ZIP válido (STORE) em memória para montar buffers reais de DOCX e XLSX nos testes. */
function buildZip(entries: Record<string, string>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, "utf8");
    const dataBuf = Buffer.from(content, "utf8");
    const crc = crc32(dataBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, dataBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const entryCount = Object.keys(entries).length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entryCount, 8);
  end.writeUInt16LE(entryCount, 10);
  end.writeUInt32LE(centralDir.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, end]);
}

function buildMinimalXlsx(sheets: Array<{ name: string; rows: Array<Array<string | number>> }>): Buffer {
  const sheetXml = (rows: Array<Array<string | number>>) => {
    const rowXml = rows
      .map((r, rIdx) => {
        const cells = r
          .map((val, cIdx) => {
            const col = String.fromCharCode(65 + cIdx);
            const ref = `${col}${rIdx + 1}`;
            if (typeof val === "number") {
              return `<c r="${ref}"><v>${val}</v></c>`;
            }
            const esc = String(val)
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;");
            return `<c r="${ref}" t="inlineStr"><is><t>${esc}</t></is></c>`;
          })
          .join("");
        return `<row r="${rIdx + 1}">${cells}</row>`;
      })
      .join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
  };

  const entries: Record<string, string> = {
    "[Content_Types].xml":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join("") +
      `</Types>`,
    "_rels/.rels":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`,
    "xl/workbook.xml":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
      sheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") +
      `</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join("") +
      `</Relationships>`,
  };

  sheets.forEach((s, i) => {
    entries[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s.rows);
  });

  return buildZip(entries);
}

function buildMinimalDocx(paragraphs: string[]): Buffer {
  const body = paragraphs
    .map((p) => {
      const esc = p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return `<w:p><w:r><w:t>${esc}</w:t></w:r></w:p>`;
    })
    .join("");
  return buildZip({
    "[Content_Types].xml":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
      `</Types>`,
    "_rels/.rels":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
      `</Relationships>`,
    "word/document.xml":
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  });
}

function buildMinimalPdf(pageTexts: string[]): Buffer {
  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: Font
  const pageCount = pageTexts.length;
  const kids = Array.from({ length: pageCount }, (_, i) => `${4 + i * 2} 0 R`).join(" ");
  objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>\nendobj\n`);
  objects.push("3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n");

  for (let i = 0; i < pageCount; i++) {
    const pageObjId = 4 + i * 2;
    const contentObjId = 5 + i * 2;
    const txt = pageTexts[i].replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    const stream = txt ? `BT /F1 12 Tf 72 720 Td (${txt}) Tj ET` : "";
    objects.push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentObjId} 0 obj\n<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
  }

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

describe("extratores de conhecimento P1 (PDF, DOCX, XLSX, CSV)", () => {
  it("formata planilhas preservando abas, números, moedas e unidades", () => {
    const text = formatSpreadsheetSheetsToMarkdown([
      {
        name: "Tabela Unidades",
        rows: [
          ["Unidade", "Piso", "Area", "Aluguel"],
          ["101", 1, "45,5 m²", "R$ 8.500,00"],
          ["204", 2, 120.75, "R$ 18.200,50"],
        ],
      },
      {
        name: "Condicoes",
        rows: [
          ["Item", "Valor"],
          ["Fundo de Reserva", "40% do CO"],
        ],
      },
    ]);

    expect(text).toContain("## Tabela Unidades");
    expect(text).toContain("Unidade: 101; Piso: 1; Area: 45,5 m²; Aluguel: R$ 8.500,00");
    expect(text).toContain("Unidade: 204; Piso: 2; Area: 120.75; Aluguel: R$ 18.200,50");
    expect(text).toContain("## Condicoes");
    expect(text).toContain("Item: Fundo de Reserva; Valor: 40% do CO");
  });

  it("lê arquivo XLSX real com múltiplas abas via read-excel-file/node", async () => {
    const xlsxBuf = buildMinimalXlsx([
      {
        name: "Espacos",
        rows: [
          ["Codigo", "Piso", "Metragem", "Valor"],
          ["UC-12", "Piso 2", "68,5 m2", "R$ 12.400,00"],
        ],
      },
      {
        name: "Taxas",
        rows: [
          ["Taxa", "Regra"],
          ["Condominio", "R$ 95,00/m2"],
        ],
      },
    ]);

    const res = await extractXlsxText(xlsxBuf, "tabela-espacos.xlsx");
    expect(res.sheetsCount).toBe(2);
    expect(res.text).toContain("## Espacos");
    expect(res.text).toContain("Codigo: UC-12; Piso: Piso 2; Metragem: 68,5 m2; Valor: R$ 12.400,00");
    expect(res.text).toContain("## Taxas");
    expect(res.text).toContain("Taxa: Condominio; Regra: R$ 95,00/m2");

    const parsed = parseAndChunkContent("tabela-espacos.xlsx", "xlsx", res.text);
    expect(parsed.chunks.some((c) => c.content.includes("UC-12") && c.content.includes("R$ 12.400,00"))).toBe(true);
  });

  it("converte CSV tabular com ponto-e-vírgula preservando acentos (UTF-8 e Latin-1)", () => {
    const csvUtf8 = "Unidade;Área;Valor Mensal\nA-10;52 m²;R$ 4.900,00\n";
    const text = extractCsvText(csvUtf8, "Tabela");
    expect(text).toContain("## Tabela");
    expect(text).toContain("Unidade: A-10; Área: 52 m²; Valor Mensal: R$ 4.900,00");

    const latin1Buf = Buffer.from("Descrição;Preço\nLocação Sala;R$ 3.200,00\n", "latin1");
    const latinText = extractCsvText(latin1Buf, "Precos");
    expect(latinText).toContain("Descrição: Locação Sala; Preço: R$ 3.200,00");
  });

  it("lê DOCX real preservando títulos e parágrafos em linhas próprias", async () => {
    const docxBuf = buildMinimalDocx([
      "Manual de Horarios:",
      "Funcionamento de segunda a sabado das 10h as 22h.",
      "Regras de Entrega:",
      "Acesso pelo portao lateral mediante agendamento.",
    ]);
    const text = await extractDocxText(docxBuf, "manual.docx");
    expect(text).toContain("Manual de Horarios:\n\nFuncionamento de segunda a sabado das 10h as 22h.");
    expect(text).toContain("Regras de Entrega:\n\nAcesso pelo portao lateral mediante agendamento.");
  });

  it("lê PDF multipágina marcando Página N em ordem e chunkificando por página", async () => {
    const pdfBuf = buildMinimalPdf([
      "Regras gerais do regulamento interno.",
      "Horario de cargas e descargas das 06h as 09h.",
    ]);
    const res = await extractPdfText(pdfBuf);
    expect(res.pagesCount).toBe(2);
    const p1Idx = res.text.indexOf("## Página 1");
    const p2Idx = res.text.indexOf("## Página 2");
    expect(p1Idx).toBeGreaterThanOrEqual(0);
    expect(p2Idx).toBeGreaterThan(p1Idx);
    expect(res.text).toContain("Regras gerais do regulamento interno.");
    expect(res.text).toContain("Horario de cargas e descargas das 06h as 09h.");

    const parsed = parseAndChunkContent("regulamento.pdf", "pdf", res.text);
    expect(parsed.chunks.some((c) => c.content.includes("[Página 1]"))).toBe(true);
    expect(parsed.chunks.some((c) => c.content.includes("[Página 2]"))).toBe(true);
  });

  it("recusa PDF escaneado/vazio com a mensagem exata exigida pelo P1", async () => {
    const scannedPdfBuf = buildMinimalPdf([""]);
    await expect(extractPdfText(scannedPdfBuf)).rejects.toThrow(SCANNED_PDF_ERROR_MESSAGE);
    await expect(extractDocumentBuffer("planta-escaneada.pdf", scannedPdfBuf)).rejects.toThrow(
      "Este PDF é uma imagem; envie a versão com texto ou um XLSX/markdown",
    );
  });

  it("rejeita .doc e .xls legados com mensagem amigável", async () => {
    const ole2 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]);
    await expect(extractDocumentBuffer("antigo.doc", ole2)).rejects.toThrow(/\.docx ou \.pdf/);
    await expect(extractDocumentBuffer("antigo.xls", ole2)).rejects.toThrow(/\.xlsx ou \.csv/);
  });
});
