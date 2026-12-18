"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, FileText, Layers, RefreshCw, Upload } from "lucide-react";
import { Badge, Btn, inputCls, Label, Modal } from "@/components/cms-v2/ui";
import { toast } from "@/lib/cms-v2/store";
import type { WayfindingFloor } from "@/lib/wayfinding/types";

interface FloorPlanUploaderModalProps {
  open: boolean;
  siteSlug: string;
  floors: WayfindingFloor[];
  initialReplaceFloorId?: string | null;
  onClose: () => void;
  onImported: () => Promise<void> | void;
}

interface ParsedPdfPageItem {
  pageNumber: number;
  selected: boolean;
  previewDataUrl: string;
  widthPx: number;
  heightPx: number;
  replaceFloorId: string; // "" => criar novo piso
  name: string;
  levelOrder: number;
  metersPerPx: number;
}

type UploadMode = "single" | "multi_pdf";

async function parseSvgDimensions(file: File): Promise<{ width: number; height: number }> {
  try {
    const text = await file.text();
    const vbMatch = text.match(/viewBox\s*=\s*["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
    if (vbMatch) {
      return {
        width: Math.max(100, Math.round(Number(vbMatch[1]))),
        height: Math.max(100, Math.round(Number(vbMatch[2]))),
      };
    }
    const wMatch = text.match(/\bwidth\s*=\s*["']([\d.]+)/i);
    const hMatch = text.match(/\bheight\s*=\s*["']([\d.]+)/i);
    if (wMatch && hMatch) {
      return {
        width: Math.max(100, Math.round(Number(wMatch[1]))),
        height: Math.max(100, Math.round(Number(hMatch[2]))),
      };
    }
  } catch {
    // fallback
  }
  return { width: 1200, height: 800 };
}

async function parseRasterDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || 1200;
      const h = img.naturalHeight || 800;
      URL.revokeObjectURL(url);
      resolve({ width: w, height: h });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ width: 1200, height: 800 });
    };
    img.src = url;
  });
}

async function renderPdfPageToCanvas(
  pdfDoc: { getPage: (n: number) => Promise<unknown> },
  pageNumber: number,
  scale: number,
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const page = (await pdfDoc.getPage(pageNumber)) as any;
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(100, Math.round(viewport.width));
  canvas.height = Math.max(100, Math.round(viewport.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D indisponível neste navegador.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return { canvas, width: canvas.width, height: canvas.height };
}

function canvasToBlob(canvas: HTMLCanvasElement, mime = "image/png"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Falha ao converter página do PDF em imagem."));
    }, mime);
  });
}

async function uploadToCmsMedia(file: File | Blob, filename: string): Promise<string> {
  const fd = new FormData();
  const payloadFile = file instanceof File ? file : new File([file], filename, { type: file.type || "image/png" });
  fd.append("file", payloadFile);
  fd.append("folder", "plantas");
  const res = await fetch("/api/cms/media", { method: "POST", body: fd });
  const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    throw new Error(data.error || `Falha no upload de ${filename} (HTTP ${res.status})`);
  }
  return data.url;
}

export function FloorPlanUploaderModal({
  open,
  siteSlug,
  floors,
  initialReplaceFloorId,
  onClose,
  onImported,
}: FloorPlanUploaderModalProps) {
  const [mode, setMode] = useState<UploadMode>("single");

  // Single-floor state (SVG / PDF / PNG)
  const [singleFile, setSingleFile] = useState<File | null>(null);
  const [singleFileType, setSingleFileType] = useState<"svg" | "pdf" | "image">("svg");
  const [singlePreviewUrl, setSinglePreviewUrl] = useState<string>("");
  const [singlePdfPages, setSinglePdfPages] = useState<number>(0);
  const [singlePdfSelectedPage, setSinglePdfSelectedPage] = useState<number>(1);
  const [singleWidth, setSingleWidth] = useState<number>(1200);
  const [singleHeight, setSingleHeight] = useState<number>(800);
  const [singleReplaceId, setSingleReplaceId] = useState<string>(initialReplaceFloorId ?? "");
  const [singleName, setSingleName] = useState<string>("");
  const [singleLevelOrder, setSingleLevelOrder] = useState<number>(floors.length + 1);
  const [singleMetersPerPx, setSingleMetersPerPx] = useState<number>(0.08);

  // Multi-page PDF state (todos os pisos)
  const [multiPdfFile, setMultiPdfFile] = useState<File | null>(null);
  const [multiPages, setMultiPages] = useState<ParsedPdfPageItem[]>([]);
  const [parsingPdf, setParsingPdf] = useState(false);

  // Submission progress
  const [submitting, setSubmitting] = useState(false);
  const [progressMsg, setProgressMsg] = useState("");

  useEffect(() => {
    if (!open) return;
    setMode(initialReplaceFloorId ? "single" : "single");
    setSingleFile(null);
    setSinglePreviewUrl("");
    setSinglePdfPages(0);
    setSinglePdfSelectedPage(1);
    setMultiPdfFile(null);
    setMultiPages([]);
    setProgressMsg("");

    if (initialReplaceFloorId) {
      const target = floors.find((f) => f.id === initialReplaceFloorId);
      setSingleReplaceId(initialReplaceFloorId);
      setSingleName(target?.name ?? `Piso ${floors.length + 1}`);
      setSingleLevelOrder(target?.level_order ?? floors.length + 1);
      setSingleMetersPerPx(target?.meters_per_px ?? 0.08);
    } else {
      setSingleReplaceId("");
      setSingleName(`Piso ${floors.length + 1}`);
      setSingleLevelOrder(floors.length + 1);
      setSingleMetersPerPx(0.08);
    }
  }, [open, initialReplaceFloorId, floors]);

  const loadPdfDocument = async (file: File) => {
    const pdfjsLib = await import("pdfjs-dist");
    pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: buffer });
    return await loadingTask.promise;
  };

  const handleSingleFileSelected = async (file: File | null) => {
    if (!file) return;
    setSingleFile(file);
    const lower = file.name.toLowerCase();

    if (lower.endsWith(".pdf") || file.type === "application/pdf") {
      setSingleFileType("pdf");
      setParsingPdf(true);
      try {
        const pdfDoc = await loadPdfDocument(file);
        setSinglePdfPages(pdfDoc.numPages);
        setSinglePdfSelectedPage(1);
        const rendered = await renderPdfPageToCanvas(pdfDoc, 1, 1.0);
        setSinglePreviewUrl(rendered.canvas.toDataURL("image/png"));
        // Dimensões finais no scale 2
        setSingleWidth(rendered.width * 2);
        setSingleHeight(rendered.height * 2);
        if (pdfDoc.numPages > 1 && !singleReplaceId) {
          toast(`Este PDF possui ${pdfDoc.numPages} páginas. Você também pode usar a aba "PDF Completo (Todos os Pisos)"!`);
        }
      } catch (e) {
        toast(e instanceof Error ? e.message : "Erro ao ler PDF da planta.", "error");
      } finally {
        setParsingPdf(false);
      }
      return;
    }

    if (lower.endsWith(".svg") || file.type === "image/svg+xml") {
      setSingleFileType("svg");
      setSinglePdfPages(0);
      const dims = await parseSvgDimensions(file);
      setSingleWidth(dims.width);
      setSingleHeight(dims.height);
      const reader = new FileReader();
      reader.onload = () => setSinglePreviewUrl(String(reader.result || ""));
      reader.readAsDataURL(file);
      return;
    }

    // PNG / JPG / WEBP
    setSingleFileType("image");
    setSinglePdfPages(0);
    const dims = await parseRasterDimensions(file);
    setSingleWidth(dims.width);
    setSingleHeight(dims.height);
    const reader = new FileReader();
    reader.onload = () => setSinglePreviewUrl(String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  const handleSinglePdfPageChange = async (pageNum: number) => {
    setSinglePdfSelectedPage(pageNum);
    if (!singleFile) return;
    setParsingPdf(true);
    try {
      const pdfDoc = await loadPdfDocument(singleFile);
      const rendered = await renderPdfPageToCanvas(pdfDoc, pageNum, 1.0);
      setSinglePreviewUrl(rendered.canvas.toDataURL("image/png"));
      setSingleWidth(rendered.width * 2);
      setSingleHeight(rendered.height * 2);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao renderizar página do PDF.", "error");
    } finally {
      setParsingPdf(false);
    }
  };

  const handleMultiPdfSelected = async (file: File | null) => {
    if (!file) return;
    setMultiPdfFile(file);
    setMultiPages([]);
    setParsingPdf(true);
    try {
      const pdfDoc = await loadPdfDocument(file);
      const total = Math.min(pdfDoc.numPages, 25);
      const sortedFloors = [...floors].sort((a, b) => a.level_order - b.level_order);
      const items: ParsedPdfPageItem[] = [];

      for (let p = 1; p <= total; p++) {
        const rendered = await renderPdfPageToCanvas(pdfDoc, p, 0.75);
        const existingFloor = sortedFloors[p - 1];
        const defaultName =
          existingFloor?.name ??
          (p === 1 ? "Térreo" : `${p - 1}º Piso`);
        items.push({
          pageNumber: p,
          selected: true,
          previewDataUrl: rendered.canvas.toDataURL("image/png"),
          widthPx: Math.round((rendered.width / 0.75) * 2),
          heightPx: Math.round((rendered.height / 0.75) * 2),
          replaceFloorId: existingFloor?.id ?? "",
          name: defaultName,
          levelOrder: existingFloor?.level_order ?? p,
          metersPerPx: existingFloor?.meters_per_px ?? 0.08,
        });
      }
      setMultiPages(items);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao processar PDF multipágina.", "error");
    } finally {
      setParsingPdf(false);
    }
  };

  const submitSingle = async () => {
    if (!singleFile) {
      toast("Selecione um arquivo SVG, PDF ou imagem da planta.", "error");
      return;
    }
    if (!singleName.trim()) {
      toast("Informe o nome do piso.", "error");
      return;
    }

    setSubmitting(true);
    try {
      let svgUrl = "";
      let sourceFileUrl = "";
      let widthPx = singleWidth;
      let heightPx = singleHeight;

      if (singleFileType === "pdf") {
        setProgressMsg("Enviando PDF original...");
        sourceFileUrl = await uploadToCmsMedia(singleFile, singleFile.name);

        setProgressMsg(`Renderizando página ${singlePdfSelectedPage} em alta resolução...`);
        const pdfDoc = await loadPdfDocument(singleFile);
        const rendered = await renderPdfPageToCanvas(pdfDoc, singlePdfSelectedPage, 2.0);
        widthPx = rendered.width;
        heightPx = rendered.height;
        const blob = await canvasToBlob(rendered.canvas, "image/png");
        const safeBase = singleFile.name.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-");
        setProgressMsg("Enviando imagem renderizada da planta...");
        svgUrl = await uploadToCmsMedia(blob, `${safeBase}-p${singlePdfSelectedPage}.png`);
      } else {
        setProgressMsg("Enviando arquivo da planta...");
        svgUrl = await uploadToCmsMedia(singleFile, singleFile.name);
        sourceFileUrl = svgUrl;
      }

      setProgressMsg("Salvando piso no mapa do empreendimento...");
      const res = await fetch("/api/cms/wayfinding/floors/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site: siteSlug,
          floors: [
            {
              replace_floor_id: singleReplaceId || null,
              name: singleName.trim(),
              level_order: singleLevelOrder,
              svg_url: svgUrl,
              width_px: widthPx,
              height_px: heightPx,
              meters_per_px: singleMetersPerPx,
              source_file_url: sourceFileUrl,
              source_file_type: singleFileType,
              source_page_number: singleFileType === "pdf" ? singlePdfSelectedPage : null,
            },
          ],
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || `Erro HTTP ${res.status}`);

      toast(singleReplaceId ? `Planta de "${singleName}" substituída com sucesso!` : `Piso "${singleName}" importado com sucesso!`);
      await onImported();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao importar planta.", "error");
    } finally {
      setSubmitting(false);
      setProgressMsg("");
    }
  };

  const submitMultiPdf = async () => {
    if (!multiPdfFile) {
      toast("Selecione um arquivo PDF com os pisos.", "error");
      return;
    }
    const selected = multiPages.filter((p) => p.selected);
    if (selected.length === 0) {
      toast("Marque ao menos uma página do PDF para importar.", "error");
      return;
    }

    setSubmitting(true);
    try {
      setProgressMsg("Enviando PDF original com todos os pisos...");
      const sourcePdfUrl = await uploadToCmsMedia(multiPdfFile, multiPdfFile.name);
      const pdfDoc = await loadPdfDocument(multiPdfFile);
      const safeBase = multiPdfFile.name.replace(/\.pdf$/i, "").replace(/[^a-z0-9-_]+/gi, "-");

      const floorsPayload = [];
      for (let i = 0; i < selected.length; i++) {
        const item = selected[i];
        setProgressMsg(`Renderizando e enviando piso ${i + 1}/${selected.length} (Página ${item.pageNumber})...`);
        const rendered = await renderPdfPageToCanvas(pdfDoc, item.pageNumber, 2.0);
        const blob = await canvasToBlob(rendered.canvas, "image/png");
        const renderedUrl = await uploadToCmsMedia(blob, `${safeBase}-piso-${item.pageNumber}.png`);
        floorsPayload.push({
          replace_floor_id: item.replaceFloorId || null,
          name: item.name.trim() || `Piso ${item.pageNumber}`,
          level_order: item.levelOrder,
          svg_url: renderedUrl,
          width_px: rendered.width,
          height_px: rendered.height,
          meters_per_px: item.metersPerPx,
          source_file_url: sourcePdfUrl,
          source_file_type: "pdf" as const,
          source_page_number: item.pageNumber,
        });
      }

      setProgressMsg("Aplicando todos os pisos no mapa do empreendimento...");
      const res = await fetch("/api/cms/wayfinding/floors/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ site: siteSlug, floors: floorsPayload }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        replacedCount?: number;
        createdCount?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || `Erro HTTP ${res.status}`);

      toast(
        `Importação concluída: ${data.replacedCount ?? 0} piso(s) substituído(s) e ${data.createdCount ?? 0} criado(s)!`,
      );
      await onImported();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Erro ao importar PDF multipágina.", "error");
    } finally {
      setSubmitting(false);
      setProgressMsg("");
    }
  };

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      title="Importar ou Substituir Planta Baixa (SVG / PDF)"
      wide
    >
      <div className="space-y-5">
        {/* Seletor de Modo */}
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-gray-100 p-1 dark:bg-gray-800">
          <button
            type="button"
            disabled={submitting}
            onClick={() => setMode("single")}
            className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition ${
              mode === "single"
                ? "bg-white text-brand-700 shadow-xs dark:bg-gray-900 dark:text-brand-300"
                : "text-gray-600 hover:text-gray-900 dark:text-gray-400"
            }`}
          >
            <Upload className="h-4 w-4" />
            Piso por Piso (SVG ou PDF)
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => setMode("multi_pdf")}
            className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition ${
              mode === "multi_pdf"
                ? "bg-white text-brand-700 shadow-xs dark:bg-gray-900 dark:text-brand-300"
                : "text-gray-600 hover:text-gray-900 dark:text-gray-400"
            }`}
          >
            <Layers className="h-4 w-4" />
            PDF Completo (Todos os Pisos)
          </button>
        </div>

        {/* MODO 1: PISO POR PISO */}
        {mode === "single" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4 text-center dark:border-gray-700 dark:bg-gray-900/50">
              <FileText className="mx-auto mb-2 h-8 w-8 text-brand-500" />
              <p className="text-sm font-medium text-gray-800 dark:text-gray-200">
                Envie uma planta baixa em <strong>.SVG</strong>, <strong>.PDF</strong> ou <strong>PNG/JPG</strong>
              </p>
              <p className="mt-1 text-xs text-gray-500">
                Você pode substituir a planta de um piso existente (mantendo lojas e corredores) ou criar um novo piso.
              </p>
              <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600">
                <Upload className="h-4 w-4" />
                {singleFile ? singleFile.name : "Escolher arquivo SVG ou PDF"}
                <input
                  type="file"
                  accept=".svg,.pdf,.png,.jpg,.jpeg,.webp,image/svg+xml,application/pdf,image/*"
                  className="hidden"
                  onChange={(e) => handleSingleFileSelected(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            {parsingPdf && (
              <div className="flex items-center gap-2 text-sm text-brand-600">
                <RefreshCw className="h-4 w-4 animate-spin" />
                Processando PDF da planta...
              </div>
            )}

            {singlePreviewUrl && (
              <div className="overflow-hidden rounded-xl border border-gray-200 bg-slate-50 p-2 dark:border-gray-800">
                <img
                  src={singlePreviewUrl}
                  alt="Prévia da planta"
                  className="max-h-56 w-full object-contain"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-gray-500">
                  <span>
                    Tipo: <strong className="uppercase">{singleFileType}</strong> · Resolução:{" "}
                    <strong>{singleWidth}×{singleHeight}px</strong>
                  </span>
                  {singlePdfPages > 1 && (
                    <div className="flex items-center gap-2">
                      <span>Página do PDF:</span>
                      <select
                        className="rounded border border-gray-300 bg-white px-2 py-0.5 text-xs text-gray-800"
                        value={singlePdfSelectedPage}
                        onChange={(e) => handleSinglePdfPageChange(Number(e.target.value))}
                      >
                        {Array.from({ length: singlePdfPages }, (_, idx) => idx + 1).map((p) => (
                          <option key={p} value={p}>
                            Página {p} de {singlePdfPages}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="grid gap-3 md:grid-cols-2">
              <div className="md:col-span-2">
                <Label>Ação no Mapa</Label>
                <select
                  className={inputCls}
                  value={singleReplaceId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSingleReplaceId(id);
                    const found = floors.find((f) => f.id === id);
                    if (found) {
                      setSingleName(found.name);
                      setSingleLevelOrder(found.level_order);
                      setSingleMetersPerPx(found.meters_per_px);
                    } else {
                      setSingleName(`Piso ${floors.length + 1}`);
                      setSingleLevelOrder(floors.length + 1);
                    }
                  }}
                >
                  <option value="">+ Criar novo piso no empreendimento</option>
                  {floors.map((fl) => (
                    <option key={fl.id} value={fl.id}>
                      ↻ Substituir planta existente: {fl.name} (Ordem {fl.level_order})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Nome do Piso</Label>
                <input
                  className={inputCls}
                  value={singleName}
                  onChange={(e) => setSingleName(e.target.value)}
                  placeholder="Ex: Térreo, 1º Piso, 2º Piso"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label>Ordem</Label>
                  <input
                    type="number"
                    className={inputCls}
                    value={singleLevelOrder}
                    onChange={(e) => setSingleLevelOrder(Number(e.target.value) || 1)}
                  />
                </div>
                <div>
                  <Label>Escala (m/px)</Label>
                  <input
                    type="number"
                    step="0.005"
                    className={inputCls}
                    value={singleMetersPerPx}
                    onChange={(e) => setSingleMetersPerPx(Number(e.target.value) || 0.08)}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODO 2: PDF COMPLETO COM TODOS OS PISOS */}
        {mode === "multi_pdf" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4 text-center dark:border-gray-700 dark:bg-gray-900/50">
              <Layers className="mx-auto mb-2 h-8 w-8 text-brand-500" />
              <p className="text-sm font-medium text-gray-800 dark:text-gray-200">
                Envie um único <strong>.PDF</strong> contendo todos os pisos do empreendimento
              </p>
              <p className="mt-1 text-xs text-gray-500">
                Cada página do PDF será separada automaticamente para você vincular a um piso existente (substituição) ou criar novos pisos.
              </p>
              <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600">
                <Upload className="h-4 w-4" />
                {multiPdfFile ? `${multiPdfFile.name} (${multiPages.length} pág.)` : "Selecionar PDF com Todos os Pisos"}
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={(e) => handleMultiPdfSelected(e.target.files?.[0] ?? null)}
                />
              </label>
            </div>

            {parsingPdf && (
              <div className="flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">
                <RefreshCw className="h-4 w-4 animate-spin" />
                Extraindo páginas do PDF para pré-visualização...
              </div>
            )}

            {multiPages.length > 0 && (
              <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                {multiPages.map((pg, idx) => (
                  <div
                    key={pg.pageNumber}
                    className={`flex flex-col gap-3 rounded-xl border p-3 sm:flex-row ${
                      pg.selected
                        ? "border-brand-300 bg-brand-50/30 dark:border-brand-700 dark:bg-brand-950/20"
                        : "border-gray-200 bg-gray-50 opacity-60 dark:border-gray-800 dark:bg-gray-900"
                    }`}
                  >
                    <div className="flex flex-col items-center gap-2 sm:w-36 shrink-0">
                      <img
                        src={pg.previewDataUrl}
                        alt={`Página ${pg.pageNumber}`}
                        className="h-24 w-full rounded-lg border border-gray-200 bg-white object-contain"
                      />
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
                        <input
                          type="checkbox"
                          checked={pg.selected}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setMultiPages((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, selected: checked } : item)),
                            );
                          }}
                        />
                        Página {pg.pageNumber}
                      </label>
                    </div>

                    <div className="grid flex-1 gap-2 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <Label>Destino desta página</Label>
                        <select
                          className={inputCls}
                          value={pg.replaceFloorId}
                          onChange={(e) => {
                            const id = e.target.value;
                            const found = floors.find((f) => f.id === id);
                            setMultiPages((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      replaceFloorId: id,
                                      name: found ? found.name : item.name,
                                      levelOrder: found ? found.level_order : item.levelOrder,
                                    }
                                  : item,
                              ),
                            );
                          }}
                        >
                          <option value="">+ Criar novo piso</option>
                          {floors.map((fl) => (
                            <option key={fl.id} value={fl.id}>
                              ↻ Substituir: {fl.name} (Ordem {fl.level_order})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <Label>Nome do Piso</Label>
                        <input
                          className={inputCls}
                          value={pg.name}
                          onChange={(e) => {
                            const name = e.target.value;
                            setMultiPages((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, name } : item)),
                            );
                          }}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <Label>Ordem</Label>
                          <input
                            type="number"
                            className={inputCls}
                            value={pg.levelOrder}
                            onChange={(e) => {
                              const levelOrder = Number(e.target.value) || 1;
                              setMultiPages((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, levelOrder } : item)),
                              );
                            }}
                          />
                        </div>
                        <div>
                          <Label>m/px</Label>
                          <input
                            type="number"
                            step="0.005"
                            className={inputCls}
                            value={pg.metersPerPx}
                            onChange={(e) => {
                              const metersPerPx = Number(e.target.value) || 0.08;
                              setMultiPages((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, metersPerPx } : item)),
                              );
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {progressMsg && (
          <div className="flex items-center gap-2 rounded-xl bg-sky-50 px-3 py-2 text-xs font-medium text-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
            <RefreshCw className="h-4 w-4 animate-spin shrink-0" />
            <span>{progressMsg}</span>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-gray-200 pt-4 dark:border-gray-800">
          <Badge color="blue">
            {mode === "single"
              ? singleReplaceId
                ? "Substituição de piso"
                : "Novo piso"
              : `${multiPages.filter((p) => p.selected).length} página(s) selecionada(s)`}
          </Badge>
          <div className="flex gap-2">
            <Btn variant="outline" disabled={submitting} onClick={onClose}>
              Cancelar
            </Btn>
            <Btn
              disabled={submitting || parsingPdf}
              onClick={mode === "single" ? submitSingle : submitMultiPdf}
            >
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "Importando..." : "Aplicar Planta(s)"}
            </Btn>
          </div>
        </div>
      </div>
    </Modal>
  );
}
