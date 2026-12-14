import {
  DEFAULT_PROPOSAL_TEMPLATE,
  calculateProposalTotals,
  formatBrl,
  sanitizePdfText,
  type ProposalPdfInput,
} from "./proposals";

function wrapTextLines(
  text: string,
  maxWidth: number,
  fontSize: number,
  measure: (s: string, size: number) => number,
): string[] {
  const out: string[] = [];
  const paragraphs = sanitizePdfText(text).split("\n");

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      out.push("");
      continue;
    }
    const words = trimmed.split(/\s+/);
    let line = "";
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate, fontSize) <= maxWidth) {
        line = candidate;
      } else {
        if (line) out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

/**
 * Gera o PDF da proposta comercial 100% em JavaScript puro usando `pdf-lib`
 * (carregado dinamicamente apenas no servidor para manter `.next/static` intacto).
 */
export async function generateProposalPdfBytes(input: ProposalPdfInput): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(sanitizePdfText(`Proposta ${input.number} v${input.version} - ${input.dealTitle}`));
  pdfDoc.setAuthor(sanitizePdfText(input.companyName));
  pdfDoc.setCreator("NexusReply");

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const marginX = 44;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = 64;

  const brandColor = rgb(0.11, 0.24, 0.45);
  const textDark = rgb(0.12, 0.14, 0.18);
  const textMuted = rgb(0.42, 0.45, 0.5);
  const borderLight = rgb(0.86, 0.88, 0.91);
  const bgSoft = rgb(0.96, 0.97, 0.99);

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - 44;

  const measureRegular = (s: string, size: number) => fontRegular.widthOfTextAtSize(s, size);
  const ensureSpace = (needed: number) => {
    if (y - needed < bottomLimit) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - 50;
    }
  };

  // Cabeçalho
  page.drawRectangle({
    x: 0,
    y: pageHeight - 92,
    width: pageWidth,
    height: 92,
    color: brandColor,
  });

  page.drawText(sanitizePdfText(input.companyName || "Proposta Comercial"), {
    x: marginX,
    y: pageHeight - 40,
    size: 16,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  const subHeader = [input.companyDocument, input.companyContact].filter(Boolean).join("  |  ");
  if (subHeader) {
    page.drawText(sanitizePdfText(subHeader), {
      x: marginX,
      y: pageHeight - 58,
      size: 9,
      font: fontRegular,
      color: rgb(0.86, 0.91, 0.98),
    });
  }

  const headerTitle = sanitizePdfText(input.headerText || DEFAULT_PROPOSAL_TEMPLATE.header_text);
  page.drawText(headerTitle, {
    x: marginX,
    y: pageHeight - 76,
    size: 10,
    font: fontBold,
    color: rgb(0.9, 0.94, 1),
  });

  const codeLabel = sanitizePdfText(`${input.number}  (v${input.version})`);
  const codeWidth = fontBold.widthOfTextAtSize(codeLabel, 12);
  page.drawText(codeLabel, {
    x: pageWidth - marginX - codeWidth,
    y: pageHeight - 40,
    size: 12,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  const datesLabel = sanitizePdfText(`Emissao: ${input.issueDate}  |  Validade: ${input.validityDate}`);
  const datesWidth = fontRegular.widthOfTextAtSize(datesLabel, 8.5);
  page.drawText(datesLabel, {
    x: pageWidth - marginX - datesWidth,
    y: pageHeight - 58,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.86, 0.91, 0.98),
  });

  y = pageHeight - 116;

  // Bloco de identificação do destinatário e negócio
  page.drawRectangle({
    x: marginX,
    y: y - 58,
    width: contentWidth,
    height: 62,
    color: bgSoft,
    borderColor: borderLight,
    borderWidth: 1,
  });

  page.drawText(sanitizePdfText(`Negocio: ${input.dealTitle}`), {
    x: marginX + 12,
    y: y - 16,
    size: 11,
    font: fontBold,
    color: textDark,
  });

  const clientLine = [
    input.contactName ? `Contato: ${input.contactName}` : null,
    input.contactCompany ? `Empresa: ${input.contactCompany}` : null,
  ]
    .filter(Boolean)
    .join("   |   ");
  if (clientLine) {
    page.drawText(sanitizePdfText(clientLine), {
      x: marginX + 12,
      y: y - 34,
      size: 9.5,
      font: fontRegular,
      color: textDark,
    });
  }

  const contactMeta = [
    input.contactEmail ? `E-mail: ${input.contactEmail}` : null,
    input.contactPhone ? `Telefone: ${input.contactPhone}` : null,
  ]
    .filter(Boolean)
    .join("   |   ");
  if (contactMeta) {
    page.drawText(sanitizePdfText(contactMeta), {
      x: marginX + 12,
      y: y - 48,
      size: 8.5,
      font: fontRegular,
      color: textMuted,
    });
  }

  y -= 78;

  // Texto introdutório
  if (input.bodyText?.trim()) {
    const lines = wrapTextLines(input.bodyText, contentWidth, 10, measureRegular);
    for (const line of lines) {
      ensureSpace(16);
      if (line) {
        page.drawText(line, {
          x: marginX,
          y,
          size: 10,
          font: fontRegular,
          color: textDark,
        });
      }
      y -= 14;
    }
    y -= 8;
  }

  // Tabela de itens
  const totals = calculateProposalTotals(input.items);

  ensureSpace(44);
  page.drawText("ITENS DA PROPOSTA", {
    x: marginX,
    y,
    size: 10.5,
    font: fontBold,
    color: brandColor,
  });
  y -= 14;

  // Cabeçalho da tabela
  page.drawRectangle({
    x: marginX,
    y: y - 18,
    width: contentWidth,
    height: 20,
    color: bgSoft,
    borderColor: borderLight,
    borderWidth: 0.8,
  });

  page.drawText("Item / Detalhes", { x: marginX + 8, y: y - 12, size: 8.5, font: fontBold, color: textDark });
  page.drawText("Qtd", { x: marginX + 286, y: y - 12, size: 8.5, font: fontBold, color: textDark });
  page.drawText("Valor unit.", { x: marginX + 322, y: y - 12, size: 8.5, font: fontBold, color: textDark });
  page.drawText("Subtotal", { x: marginX + 414, y: y - 12, size: 8.5, font: fontBold, color: textDark });
  y -= 24;

  for (const item of totals.normalizedItems) {
    const metaParts: string[] = [];
    if (item.sku) metaParts.push(`Ref: ${item.sku}`);
    if (item.category) metaParts.push(item.category);
    if (item.location) metaParts.push(`Local: ${item.location}`);
    if (item.attributes) {
      for (const [k, v] of Object.entries(item.attributes).slice(0, 6)) {
        metaParts.push(`${k}: ${v}`);
      }
    }
    if (item.recurring_price > 0) {
      metaParts.push(`Recorrente: ${formatBrl(item.recurring_subtotal)}/mes`);
    }

    const detailLines = metaParts.length
      ? wrapTextLines(metaParts.join("  |  "), 268, 8, measureRegular)
      : [];
    const rowHeight = Math.max(24, 16 + detailLines.length * 11 + 6);
    ensureSpace(rowHeight + 6);

    page.drawText(sanitizePdfText(item.name).slice(0, 52), {
      x: marginX + 8,
      y: y - 11,
      size: 9.5,
      font: fontBold,
      color: textDark,
    });

    page.drawText(String(item.quantity), {
      x: marginX + 288,
      y: y - 11,
      size: 9,
      font: fontRegular,
      color: textDark,
    });

    page.drawText(formatBrl(item.unit_price), {
      x: marginX + 322,
      y: y - 11,
      size: 9,
      font: fontRegular,
      color: textDark,
    });

    page.drawText(formatBrl(item.subtotal), {
      x: marginX + 414,
      y: y - 11,
      size: 9,
      font: fontBold,
      color: textDark,
    });

    let detailY = y - 23;
    for (const dLine of detailLines) {
      page.drawText(dLine, {
        x: marginX + 8,
        y: detailY,
        size: 8,
        font: fontRegular,
        color: textMuted,
      });
      detailY -= 11;
    }

    page.drawLine({
      start: { x: marginX, y: y - rowHeight + 2 },
      end: { x: pageWidth - marginX, y: y - rowHeight + 2 },
      thickness: 0.6,
      color: borderLight,
    });

    y -= rowHeight;
  }

  // Resumo financeiro
  y -= 10;
  const summaryHeight = totals.recurringAmount > 0 ? 54 : 36;
  ensureSpace(summaryHeight + 16);

  page.drawRectangle({
    x: marginX + 240,
    y: y - summaryHeight + 12,
    width: contentWidth - 240,
    height: summaryHeight,
    color: bgSoft,
    borderColor: brandColor,
    borderWidth: 1,
  });

  page.drawText("TOTAL DA PROPOSTA:", {
    x: marginX + 252,
    y: y - 6,
    size: 9.5,
    font: fontBold,
    color: brandColor,
  });
  const totalStr = formatBrl(totals.totalAmount);
  const totalW = fontBold.widthOfTextAtSize(totalStr, 11);
  page.drawText(totalStr, {
    x: pageWidth - marginX - 12 - totalW,
    y: y - 7,
    size: 11,
    font: fontBold,
    color: brandColor,
  });

  if (totals.recurringAmount > 0) {
    page.drawText("Valor recorrente mensal:", {
      x: marginX + 252,
      y: y - 26,
      size: 8.5,
      font: fontRegular,
      color: textMuted,
    });
    const recStr = `${formatBrl(totals.recurringAmount)}/mes`;
    const recW = fontBold.widthOfTextAtSize(recStr, 9.5);
    page.drawText(recStr, {
      x: pageWidth - marginX - 12 - recW,
      y: y - 26,
      size: 9.5,
      font: fontBold,
      color: textDark,
    });
  }

  y -= summaryHeight + 18;

  // Observações extras
  if (input.notes?.trim()) {
    ensureSpace(36);
    page.drawText("OBSERVACOES", {
      x: marginX,
      y,
      size: 10,
      font: fontBold,
      color: brandColor,
    });
    y -= 14;
    for (const line of wrapTextLines(input.notes, contentWidth, 9, measureRegular)) {
      ensureSpace(14);
      if (line) {
        page.drawText(line, { x: marginX, y, size: 9, font: fontRegular, color: textDark });
      }
      y -= 13;
    }
    y -= 8;
  }

  // Condições comerciais
  if (input.termsText?.trim()) {
    ensureSpace(36);
    page.drawText("CONDICOES COMERCIAIS", {
      x: marginX,
      y,
      size: 10,
      font: fontBold,
      color: brandColor,
    });
    y -= 14;
    for (const line of wrapTextLines(input.termsText, contentWidth, 8.8, measureRegular)) {
      ensureSpace(14);
      if (line) {
        page.drawText(line, { x: marginX, y, size: 8.8, font: fontRegular, color: textMuted });
      }
      y -= 12.5;
    }
  }

  // Rodapé com numeração de páginas
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: marginX, y: 40 },
      end: { x: pageWidth - marginX, y: 40 },
      thickness: 0.5,
      color: borderLight,
    });
    const leftFooter = sanitizePdfText(`${input.companyName}  -  ${input.number} v${input.version}`);
    p.drawText(leftFooter, {
      x: marginX,
      y: 26,
      size: 8,
      font: fontRegular,
      color: textMuted,
    });
    const rightFooter = `Pagina ${idx + 1} de ${pages.length}`;
    const rw = fontRegular.widthOfTextAtSize(rightFooter, 8);
    p.drawText(rightFooter, {
      x: pageWidth - marginX - rw,
      y: 26,
      size: 8,
      font: fontRegular,
      color: textMuted,
    });
  });

  return pdfDoc.save();
}
