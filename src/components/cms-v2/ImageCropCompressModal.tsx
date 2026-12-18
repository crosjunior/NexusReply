"use client";

import { useEffect, useRef, useState } from "react";
import { Btn, Modal } from "./ui";

export interface ImageUploadSpec {
  /** Required aspect ratio (width / height), e.g. 1920/540 (32:9), 1 (1:1), 3/4 (0.75). Null = free. */
  aspectRatio?: number | null;
  /** Maximum output width in px (e.g. 1920 or 2000). */
  maxWidth: number;
  /** Maximum output height in px (e.g. 540 or 2000). */
  maxHeight: number;
  /** Maximum output file size in bytes (default 5 MB). */
  maxBytes?: number;
  /** Friendly format label displayed to the admin. */
  label?: string;
}

export const DEFAULT_MAX_AD_BYTES = 5 * 1024 * 1024; // 5 MB

export function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function loadImageFromFile(file: File): Promise<{ img: HTMLImageElement; objectUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, objectUrl });
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Não foi possível ler a imagem selecionada."));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, quality));
}

/**
 * Compresses and optionally scales a canvas/image until its byte size is <= maxBytes.
 * Keeps output <= maxWidth x maxHeight and <= maxBytes (default 5 MB).
 */
export async function exportCanvasWithinLimit(
  sourceCanvas: HTMLCanvasElement,
  originalName: string,
  maxBytes = DEFAULT_MAX_AD_BYTES,
): Promise<{ file: File; width: number; height: number; compressed: boolean }> {
  const baseName = originalName.replace(/\.[^.]+$/, "") || "anuncio";
  let curCanvas = sourceCanvas;
  let compressed = false;

  // Try WebP first (best quality/size), fallback to JPEG if browser lacks WebP encode
  for (let scalePass = 0; scalePass < 4; scalePass++) {
    for (const mime of ["image/webp", "image/jpeg"]) {
      const qualities = [0.92, 0.84, 0.75, 0.65, 0.55, 0.45];
      for (const q of qualities) {
        const blob = await canvasToBlob(curCanvas, mime, q);
        if (!blob) continue;
        if (blob.size <= maxBytes) {
          const ext = mime === "image/webp" ? "webp" : "jpg";
          const file = new File([blob], `${baseName}.${ext}`, { type: mime });
          return {
            file,
            width: curCanvas.width,
            height: curCanvas.height,
            compressed: compressed || q < 0.92,
          };
        }
        compressed = true;
      }
    }
    // Downscale by 20% and retry if still > maxBytes
    const nextW = Math.max(320, Math.round(curCanvas.width * 0.8));
    const nextH = Math.max(200, Math.round(curCanvas.height * 0.8));
    const scaled = document.createElement("canvas");
    scaled.width = nextW;
    scaled.height = nextH;
    const ctx = scaled.getContext("2d");
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(curCanvas, 0, 0, nextW, nextH);
      curCanvas = scaled;
    }
    compressed = true;
  }

  // Final fallback
  const fallbackBlob = (await canvasToBlob(curCanvas, "image/jpeg", 0.5))!;
  return {
    file: new File([fallbackBlob], `${baseName}.jpg`, { type: "image/jpeg" }),
    width: curCanvas.width,
    height: curCanvas.height,
    compressed: true,
  };
}

/**
 * Checks whether a file needs the interactive cropper (exceeds maxWidth/maxHeight
 * or deviates from the required aspect ratio by > 4%) or only needs compression (> maxBytes).
 */
export async function inspectImageAgainstSpec(
  file: File,
  spec: ImageUploadSpec,
): Promise<{
  width: number;
  height: number;
  needsCrop: boolean;
  needsCompress: boolean;
  reason: string;
}> {
  const maxBytes = spec.maxBytes ?? DEFAULT_MAX_AD_BYTES;
  const { img, objectUrl } = await loadImageFromFile(file);
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  URL.revokeObjectURL(objectUrl);

  const exceedsDim = width > spec.maxWidth || height > spec.maxHeight;
  let ratioMismatch = false;
  if (spec.aspectRatio && height > 0) {
    const actualRatio = width / height;
    const diff = Math.abs(actualRatio - spec.aspectRatio) / spec.aspectRatio;
    ratioMismatch = diff > 0.04;
  }
  const needsCompress = file.size > maxBytes;
  const needsCrop = exceedsDim || ratioMismatch;

  const reasons: string[] = [];
  if (exceedsDim) {
    reasons.push(`dimensão atual (${width}×${height} px) excede o máximo (${spec.maxWidth}×${spec.maxHeight} px)`);
  }
  if (ratioMismatch && spec.aspectRatio) {
    reasons.push(`proporção diferente do formato exigido (${spec.label || "anúncio"})`);
  }
  if (needsCompress) {
    reasons.push(`arquivo (${fmtBytes(file.size)}) acima do limite de ${fmtBytes(maxBytes)} — será comprimido automaticamente`);
  }

  return {
    width,
    height,
    needsCrop,
    needsCompress,
    reason: reasons.join(" · "),
  };
}

/**
 * Compresses a File without cropping when dimensions & ratio are already valid,
 * ensuring file size <= maxBytes.
 */
export async function compressImageFile(
  file: File,
  spec: ImageUploadSpec,
): Promise<{ file: File; width: number; height: number; compressed: boolean }> {
  const { img, objectUrl } = await loadImageFromFile(file);
  try {
    const w = Math.min(img.naturalWidth || img.width, spec.maxWidth);
    const h = Math.min(img.naturalHeight || img.height, spec.maxHeight);
    const ratio = Math.min(w / (img.naturalWidth || 1), h / (img.naturalHeight || 1), 1);
    const outW = Math.max(1, Math.round((img.naturalWidth || w) * ratio));
    const outH = Math.max(1, Math.round((img.naturalHeight || h) * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, outW, outH);
    return await exportCanvasWithinLimit(canvas, file.name, spec.maxBytes ?? DEFAULT_MAX_AD_BYTES);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function ImageCropCompressModal({
  open,
  file,
  spec,
  reason,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  file: File | null;
  spec: ImageUploadSpec;
  reason?: string;
  onCancel: () => void;
  onConfirm: (result: { file: File; width: number; height: number; compressed: boolean }) => void;
}) {
  const [imgUrl, setImgUrl] = useState<string>("");
  const [natural, setNatural] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  const dragStartRef = useRef<{ mx: number; my: number; ox: number; oy: number }>({
    mx: 0,
    my: 0,
    ox: 0,
    oy: 0,
  });
  const imgRef = useRef<HTMLImageElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !file) {
      setImgUrl("");
      return;
    }
    const u = URL.createObjectURL(file);
    setImgUrl(u);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    const probe = new Image();
    probe.onload = () => {
      setNatural({ w: probe.naturalWidth || probe.width, h: probe.naturalHeight || probe.height });
    };
    probe.src = u;
    return () => {
      URL.revokeObjectURL(u);
    };
  }, [open, file]);

  const effectiveRatio =
    spec.aspectRatio && spec.aspectRatio > 0
      ? spec.aspectRatio
      : natural.w > 0 && natural.h > 0
        ? natural.w / natural.h
        : 16 / 9;

  // Frame preview dimensions in CSS pixels (max 560w x 340h)
  const previewMaxW = 560;
  const previewMaxH = 340;
  let frameW = previewMaxW;
  let frameH = frameW / effectiveRatio;
  if (frameH > previewMaxH) {
    frameH = previewMaxH;
    frameW = frameH * effectiveRatio;
  }
  frameW = Math.round(frameW);
  frameH = Math.round(frameH);

  // Base cover scale so image completely fills crop frame at zoom = 1
  const baseScale =
    natural.w > 0 && natural.h > 0 ? Math.max(frameW / natural.w, frameH / natural.h) : 1;
  const displayW = natural.w * baseScale * zoom;
  const displayH = natural.h * baseScale * zoom;

  const clampOffset = (nx: number, ny: number, z = zoom) => {
    const dw = natural.w * baseScale * z;
    const dh = natural.h * baseScale * z;
    const maxX = Math.max(0, (dw - frameW) / 2);
    const maxY = Math.max(0, (dh - frameH) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = { mx: e.clientX, my: e.clientY, ox: offset.x, oy: offset.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const dx = e.clientX - dragStartRef.current.mx;
    const dy = e.clientY - dragStartRef.current.my;
    setOffset(clampOffset(dragStartRef.current.ox + dx, dragStartRef.current.oy + dy));
  };

  const handlePointerUp = () => setDragging(false);

  const computeOutputDimensions = () => {
    if (spec.aspectRatio && spec.aspectRatio > 0) {
      let outW = Math.min(spec.maxWidth, Math.round(spec.maxHeight * spec.aspectRatio));
      let outH = Math.round(outW / spec.aspectRatio);
      if (outH > spec.maxHeight) {
        outH = spec.maxHeight;
        outW = Math.round(outH * spec.aspectRatio);
      }
      return { outW, outH };
    }
    const scale = Math.min(spec.maxWidth / (natural.w || 1), spec.maxHeight / (natural.h || 1), 1);
    return {
      outW: Math.max(1, Math.round((natural.w || spec.maxWidth) * scale)),
      outH: Math.max(1, Math.round((natural.h || spec.maxHeight) * scale)),
    };
  };

  const { outW, outH } = computeOutputDimensions();

  const handleConfirm = async () => {
    if (!file || !imgRef.current || !natural.w || !natural.h) return;
    setBusy(true);
    try {
      const scaleTotal = baseScale * zoom;
      const clamped = clampOffset(offset.x, offset.y, zoom);
      // Top-left of displayed image relative to frame top-left:
      const imgLeft = (frameW - displayW) / 2 + clamped.x;
      const imgTop = (frameH - displayH) / 2 + clamped.y;

      // Crop rectangle in natural image coordinates:
      const sx = Math.max(0, -imgLeft / scaleTotal);
      const sy = Math.max(0, -imgTop / scaleTotal);
      const sw = Math.min(natural.w - sx, frameW / scaleTotal);
      const sh = Math.min(natural.h - sy, frameH / scaleTotal);

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outW, outH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(imgRef.current, sx, sy, sw, sh, 0, 0, outW, outH);

      const result = await exportCanvasWithinLimit(
        canvas,
        file.name,
        spec.maxBytes ?? DEFAULT_MAX_AD_BYTES,
      );
      onConfirm(result);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onCancel} title={`✂️ Recortar e otimizar imagem${spec.label ? ` — ${spec.label}` : ""}`} wide>
      <div className="space-y-4">
        {reason && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
            <strong>Ajuste automático necessário:</strong> {reason}. Arraste a imagem para enquadrar e ajuste o zoom.
          </div>
        )}

        <div className="flex flex-col items-center justify-center rounded-2xl bg-slate-900/95 p-5">
          <div
            ref={frameRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ width: frameW, height: frameH }}
            className={`relative overflow-hidden rounded-xl border-2 border-white/90 bg-black shadow-2xl select-none touch-none ${
              dragging ? "cursor-grabbing" : "cursor-grab"
            }`}
          >
            {imgUrl && (
              <img
                ref={imgRef}
                src={imgUrl}
                alt="Pré-visualização do corte"
                draggable={false}
                style={{
                  width: displayW || "100%",
                  height: displayH || "100%",
                  left: `calc(50% + ${offset.x}px)`,
                  top: `calc(50% + ${offset.y}px)`,
                  transform: "translate(-50%, -50%)",
                }}
                className="pointer-events-none absolute max-w-none"
              />
            )}
            {/* Grade de enquadramento (regra dos terços) */}
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div key={idx} className="border border-white/15" />
              ))}
            </div>
          </div>
          <p className="mt-3 text-xs text-slate-300">
            Arraste para posicionar · Original: {natural.w}×{natural.h} px ({file ? fmtBytes(file.size) : "—"}) → Saída:{" "}
            <strong className="text-white">
              {outW}×{outH} px
            </strong>{" "}
            (máx. {fmtBytes(spec.maxBytes ?? DEFAULT_MAX_AD_BYTES)})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="flex flex-1 items-center gap-3 text-xs font-medium text-gray-600 dark:text-gray-300">
            <span>Zoom</span>
            <input
              type="range"
              min={1}
              max={3}
              step={0.02}
              value={zoom}
              onChange={(e) => {
                const nextZoom = Number(e.target.value);
                setZoom(nextZoom);
                setOffset((prev) => clampOffset(prev.x, prev.y, nextZoom));
              }}
              className="flex-1 accent-brand-500"
            />
            <span className="w-12 text-right font-mono">{Math.round(zoom * 100)}%</span>
          </label>
          <Btn
            size="sm"
            variant="ghost"
            onClick={() => {
              setZoom(1);
              setOffset({ x: 0, y: 0 });
            }}
          >
            Centralizar
          </Btn>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-800">
          <Btn variant="outline" onClick={onCancel} disabled={busy}>
            Cancelar
          </Btn>
          <Btn onClick={handleConfirm} disabled={busy || !natural.w}>
            {busy ? "Processando e enviando…" : "Aplicar corte e enviar"}
          </Btn>
        </div>
      </div>
    </Modal>
  );
}
