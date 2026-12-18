import QRCode from "qrcode";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export async function generateQrDataUrl(url: string, size = 512): Promise<string> {
  return QRCode.toDataURL(url, {
    width: size,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });
}

export async function downloadQrPng(url: string, filename: string): Promise<void> {
  const dataUrl = await generateQrDataUrl(url, 1024);
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename.endsWith(".png") ? filename : `${filename}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [0.12, 0.18, 0.4];
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function stripNonWinAnsi(text: string): string {
  return text.replace(/[^\x20-\xFF]/g, "");
}

/** Gera placa A5 pronta para impressão em PDF com QR Code de localização do shopping. */
export async function downloadQrPdfPoster(params: {
  url: string;
  enterpriseName: string;
  pointLabel: string;
  floorName?: string;
  qrSlug: string;
  primaryColor?: string;
  filename: string;
}): Promise<void> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([420, 595]); // A5 vertical
  const { width, height } = page.getSize();

  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);

  const [r, g, b] = hexToRgbTuple(params.primaryColor || "#202e65");

  // Cabeçalho colorido com a identidade do empreendimento
  page.drawRectangle({
    x: 0,
    y: height - 110,
    width,
    height: 110,
    color: rgb(r, g, b),
  });

  const safeEnterprise = stripNonWinAnsi(params.enterpriseName || "Shopping");
  const safeLabel = stripNonWinAnsi(params.pointLabel || "Ponto de Localização");
  const safeFloor = stripNonWinAnsi(params.floorName || "");

  page.drawText(safeEnterprise.toUpperCase(), {
    x: 32,
    y: height - 48,
    size: 15,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  page.drawText("MAPA INTERATIVO & ROTAS DE LOJAS", {
    x: 32,
    y: height - 70,
    size: 10,
    font: fontRegular,
    color: rgb(0.88, 0.92, 0.98),
  });

  page.drawText("Escaneie com a camera do celular para tracar sua rota", {
    x: 32,
    y: height - 92,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.95, 0.97, 1),
  });

  // Moldura central do QR Code
  const qrDataUrl = await generateQrDataUrl(params.url, 900);
  const base64 = qrDataUrl.split(",")[1];
  const pngBytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const qrImage = await pdf.embedPng(pngBytes);

  const qrSize = 240;
  const qrX = (width - qrSize) / 2;
  const qrY = height - 150 - qrSize;

  page.drawRectangle({
    x: qrX - 16,
    y: qrY - 16,
    width: qrSize + 32,
    height: qrSize + 32,
    borderColor: rgb(r, g, b),
    borderWidth: 2,
    color: rgb(1, 1, 1),
  });

  page.drawImage(qrImage, {
    x: qrX,
    y: qrY,
    width: qrSize,
    height: qrSize,
  });

  // Rótulo do ponto físico
  const titleWidth = fontBold.widthOfTextAtSize(safeLabel, 16);
  page.drawText(safeLabel, {
    x: Math.max(24, (width - titleWidth) / 2),
    y: qrY - 52,
    size: 16,
    font: fontBold,
    color: rgb(0.08, 0.11, 0.18),
  });

  if (safeFloor) {
    const subText = `${safeFloor}  •  Codigo: ${stripNonWinAnsi(params.qrSlug)}`;
    const subWidth = fontRegular.widthOfTextAtSize(subText, 11);
    page.drawText(subText, {
      x: Math.max(24, (width - subWidth) / 2),
      y: qrY - 74,
      size: 11,
      font: fontRegular,
      color: rgb(0.35, 0.4, 0.48),
    });
  }

  // Rodapé com URL
  const safeUrl = stripNonWinAnsi(params.url);
  page.drawText(safeUrl.length > 68 ? `${safeUrl.slice(0, 65)}...` : safeUrl, {
    x: 32,
    y: 32,
    size: 8,
    font: fontRegular,
    color: rgb(0.5, 0.55, 0.62),
  });

  const pdfBytes = await pdf.save();
  const blob = new Blob([new Uint8Array(pdfBytes)], { type: "application/pdf" });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = params.filename.endsWith(".pdf") ? params.filename : `${params.filename}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
}
