"use client";

import { useEffect, useRef, useState } from "react";
import { Crop, RotateCcw, X, ZoomIn } from "lucide-react";

export type LogoFormat = "square" | "rect";

export function LogoCropModal({
  src,
  initialFormat,
  naturalSize,
  onCancel,
  onConfirm,
}: {
  src: string;
  initialFormat: LogoFormat;
  naturalSize?: { w: number; h: number } | null;
  onCancel: () => void;
  onConfirm: (dataUrl: string, format: LogoFormat) => void;
}) {
  const [format, setFormat] = useState<LogoFormat>(initialFormat);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [roundPreview, setRoundPreview] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const boxW = format === "square" ? 280 : 356;
  const boxH = format === "square" ? 280 : 200; // 16:9

  useEffect(() => {
    setOffset({ x: 0, y: 0 });
    setZoom(1);
  }, [format]);

  function handlePointerDown(e: React.PointerEvent) {
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!dragging || !dragStartRef.current) return;
    setOffset({
      x: dragStartRef.current.ox + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.oy + (e.clientY - dragStartRef.current.y),
    });
  }

  function handlePointerUp() {
    setDragging(false);
    dragStartRef.current = null;
  }

  function applyCrop() {
    const img = imgRef.current;
    if (!img || !img.naturalWidth || !img.naturalHeight) return;

    const targetW = format === "square" ? Math.min(500, Math.max(img.naturalWidth, 300)) : 889;
    const targetH = format === "square" ? targetW : 500;

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Escala base para cobrir o box de visualização mantendo proporção
    const baseScale = Math.max(boxW / img.naturalWidth, boxH / img.naturalHeight);
    const displayW = img.naturalWidth * baseScale * zoom;
    const displayH = img.naturalHeight * baseScale * zoom;

    const drawXInBox = (boxW - displayW) / 2 + offset.x;
    const drawYInBox = (boxH - displayH) / 2 + offset.y;

    const scaleToCanvas = targetW / boxW;
    ctx.clearRect(0, 0, targetW, targetH);
    try {
      ctx.drawImage(
        img,
        drawXInBox * scaleToCanvas,
        drawYInBox * scaleToCanvas,
        displayW * scaleToCanvas,
        displayH * scaleToCanvas,
      );
      let out = canvas.toDataURL("image/png");
      if (out.length > 180_000) {
        out = canvas.toDataURL("image/webp", 0.9);
      }
      onConfirm(out, format);
    } catch {
      setError("Não foi possível exportar a imagem por restrição de CORS do domínio de origem. Faça o upload do arquivo.");
    }
  }

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs" role="dialog" aria-modal="true">
      <div className="w-full max-w-xl rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <Crop className="h-4 w-4 text-brand-600" />
            <div>
              <h3 className="text-sm font-bold text-zinc-900">Ajustar e Cortar Logotipo</h3>
              {naturalSize && (
                <p className="text-[11px] text-zinc-500">
                  Original: {naturalSize.w}×{naturalSize.h}px · Formato sugerido:{" "}
                  {initialFormat === "square" ? "1:1 (Quadrado/Redondo)" : "16:9 (Retangular horizontal)"}
                </p>
              )}
            </div>
          </div>
          <button type="button" onClick={onCancel} className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Seletor de proporção */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setFormat("square")}
              className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                format === "square"
                  ? "border-brand-600 bg-brand-50 text-brand-900 font-semibold"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              <div>Quadrado / Redondo (1:1)</div>
              <div className="text-[10px] opacity-75">Máximo 500 × 500 px</div>
            </button>
            <button
              type="button"
              onClick={() => setFormat("rect")}
              className={`rounded-xl border px-3 py-2 text-left text-xs transition ${
                format === "rect"
                  ? "border-brand-600 bg-brand-50 text-brand-900 font-semibold"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              <div>Retangular Horizontal (16:9)</div>
              <div className="text-[10px] opacity-75">Altura máxima 500 px (889×500)</div>
            </button>
          </div>

          {/* Área interativa de corte */}
          <div className="flex flex-col items-center justify-center rounded-xl bg-zinc-900/95 p-4">
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
              style={{ width: boxW, height: boxH }}
              className={`relative cursor-grab overflow-hidden border-2 border-dashed border-white/80 bg-zinc-800 active:cursor-grabbing ${
                format === "square" && roundPreview ? "rounded-full" : "rounded-lg"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                ref={imgRef}
                src={src}
                alt="Preview do logotipo"
                crossOrigin="anonymous"
                draggable={false}
                style={{
                  transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
                  transformOrigin: "center center",
                }}
                className="h-full w-full select-none object-cover pointer-events-none"
              />
            </div>
            <p className="mt-2 text-[11px] text-zinc-300">Arraste a imagem para enquadrar e ajuste o zoom abaixo.</p>
          </div>

          {/* Controles de Zoom + Preview Redondo */}
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex flex-1 items-center gap-2">
              <ZoomIn className="h-4 w-4 text-zinc-500" />
              <input
                type="range"
                min={0.5}
                max={3}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="flex-1 accent-brand-600"
              />
              <span className="w-10 text-right text-xs font-mono text-zinc-600">{zoom.toFixed(1)}x</span>
            </div>

            {format === "square" && (
              <label className="flex items-center gap-1.5 text-xs text-zinc-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={roundPreview}
                  onChange={(e) => setRoundPreview(e.target.checked)}
                  className="rounded border-zinc-300"
                />
                Preview redondo
              </label>
            )}

            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              className="btn-ghost px-2 py-1 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Resetar
            </button>
          </div>

          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-100 bg-zinc-50 px-5 py-3">
          <button type="button" onClick={onCancel} className="btn-secondary text-xs">
            Cancelar
          </button>
          <button type="button" onClick={applyCrop} className="btn-primary text-xs">
            <Crop className="h-3.5 w-3.5" /> Aplicar corte
          </button>
        </div>
      </div>
    </div>
  );
}
