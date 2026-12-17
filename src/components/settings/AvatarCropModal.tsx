"use client";

import { useEffect, useRef, useState } from "react";
import { Crop, Loader2, RotateCcw, Sparkles, X, ZoomIn } from "lucide-react";
import {
  AVATAR_MAX_BYTES,
  AVATAR_MAX_DIMENSION,
  formatFileSize,
} from "@/lib/webchat/avatar-processing";
import {
  cropAndCompressAnimatedGif,
  cropAndCompressStaticImage,
  type ProcessedAvatarResult,
} from "@/lib/webchat/avatar-client";

const CROP_BOX_SIZE = 280;

export function AvatarCropModal({
  src,
  file,
  isGif,
  naturalSize,
  reason,
  maxDimension = AVATAR_MAX_DIMENSION,
  maxBytes = AVATAR_MAX_BYTES,
  defaultRoundPreview = true,
  title = "Recortar Avatar do Chatbot (1:1)",
  onCancel,
  onConfirm,
}: {
  src: string;
  file: File | null;
  isGif: boolean;
  naturalSize: { w: number; h: number };
  reason: "exceeds_max_dimension" | "not_square" | "manual";
  maxDimension?: number;
  maxBytes?: number;
  defaultRoundPreview?: boolean;
  title?: string;
  onCancel: () => void;
  onConfirm: (result: ProcessedAvatarResult) => Promise<void> | void;
}) {
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [roundPreview, setRoundPreview] = useState(defaultRoundPreview);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const baseScale = Math.max(CROP_BOX_SIZE / naturalSize.w, CROP_BOX_SIZE / naturalSize.h);
  const displayW = naturalSize.w * baseScale * zoom;
  const displayH = naturalSize.h * baseScale * zoom;
  const maxOffsetX = Math.max(0, (displayW - CROP_BOX_SIZE) / 2);
  const maxOffsetY = Math.max(0, (displayH - CROP_BOX_SIZE) / 2);

  function clampOffset(x: number, y: number, z = zoom) {
    const dw = naturalSize.w * baseScale * z;
    const dh = naturalSize.h * baseScale * z;
    const mx = Math.max(0, (dw - CROP_BOX_SIZE) / 2);
    const my = Math.max(0, (dh - CROP_BOX_SIZE) / 2);
    return {
      x: Math.max(-mx, Math.min(mx, x)),
      y: Math.max(-my, Math.min(my, y)),
    };
  }

  useEffect(() => {
    setOffset((cur) => clampOffset(cur.x, cur.y, zoom));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging || !dragStartRef.current) return;
    const nextX = dragStartRef.current.ox + (e.clientX - dragStartRef.current.x);
    const nextY = dragStartRef.current.oy + (e.clientY - dragStartRef.current.y);
    setOffset(clampOffset(nextX, nextY));
  }

  function handlePointerUp() {
    setDragging(false);
    dragStartRef.current = null;
  }

  async function handleApply() {
    setError(null);
    setProcessing(true);
    try {
      let result: ProcessedAvatarResult;
      if (isGif && file) {
        result = await cropAndCompressAnimatedGif(
          file,
          {
            boxSize: CROP_BOX_SIZE,
            zoom,
            offsetX: offset.x,
            offsetY: offset.y,
          },
          maxDimension,
          maxBytes,
        );
      } else {
        const img = imgRef.current;
        if (!img || !img.naturalWidth || !img.naturalHeight) {
          throw new Error("A imagem ainda não terminou de carregar.");
        }
        result = await cropAndCompressStaticImage(
          img,
          file?.name || "imagem-1x1.png",
          {
            boxSize: CROP_BOX_SIZE,
            zoom,
            offsetX: offset.x,
            offsetY: offset.y,
          },
          maxDimension,
          maxBytes,
        );
      }
      await onConfirm(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Não foi possível processar o corte da imagem.";
      setError(
        /tainted|cross-origin|security/i.test(msg)
          ? "Não foi possível recortar esta URL por restrição de CORS. Faça o upload do arquivo do seu computador."
          : msg,
      );
    } finally {
      setProcessing(false);
    }
  }

  const exceedsDim = naturalSize.w > maxDimension || naturalSize.h > maxDimension;
  const exceedsSize = Boolean(file && file.size > maxBytes);

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Crop className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-zinc-900">{title}</h3>
              <p className="text-[11px] text-zinc-500">
                Original: {naturalSize.w}×{naturalSize.h}px
                {file ? ` · ${formatFileSize(file.size)}` : ""}
                {isGif ? " · GIF animado preservado" : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={processing}
            onClick={onCancel}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {(reason === "exceeds_max_dimension" || exceedsDim || exceedsSize) && (
            <div className="flex items-start gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-900">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <span>
                {exceedsDim && (
                  <>
                    Imagem maior que <strong>{maxDimension}×{maxDimension}px</strong>: selecione o enquadramento 1:1 abaixo (a saída será ajustada para até {maxDimension}×{maxDimension}px).{" "}
                  </>
                )}
                {!exceedsDim && reason === "not_square" && (
                  <>Ajuste o enquadramento quadrado <strong>1:1</strong> para exibição perfeita no catálogo. </>
                )}
                {exceedsSize && (
                  <>
                    Arquivo acima de <strong>{Math.round(maxBytes / (1024 * 1024))} MB</strong>: será comprimido automaticamente ao aplicar.
                  </>
                )}
              </span>
            </div>
          )}

          {/* Área interativa de recorte 1:1 */}
          <div className="flex flex-col items-center justify-center rounded-xl bg-zinc-900/95 p-5">
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{ width: CROP_BOX_SIZE, height: CROP_BOX_SIZE }}
              className={`relative cursor-grab touch-none overflow-hidden border-2 border-dashed border-white/85 bg-zinc-800 active:cursor-grabbing ${
                roundPreview ? "rounded-full" : "rounded-2xl"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                ref={imgRef}
                src={src}
                alt="Pré-visualização do avatar"
                crossOrigin="anonymous"
                draggable={false}
                style={{
                  width: displayW,
                  height: displayH,
                  left: (CROP_BOX_SIZE - displayW) / 2 + offset.x,
                  top: (CROP_BOX_SIZE - displayH) / 2 + offset.y,
                }}
                className="pointer-events-none absolute max-w-none select-none"
              />
            </div>
            <p className="mt-2.5 text-[11px] text-zinc-300">
              Arraste para reposicionar ({maxOffsetX > 0 || maxOffsetY > 0 ? "enquadramento livre" : "use o zoom para ajustar"}) · Proporção fixa 1:1.
            </p>
          </div>

          {/* Controles de zoom e visualização */}
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex flex-1 items-center gap-2">
              <ZoomIn className="h-4 w-4 text-zinc-500" />
              <input
                type="range"
                min={1}
                max={4}
                step={0.05}
                value={zoom}
                disabled={processing}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="flex-1 accent-indigo-600"
              />
              <span className="w-10 text-right font-mono text-xs text-zinc-600">{zoom.toFixed(1)}x</span>
            </div>

            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-600">
              <input
                type="checkbox"
                checked={roundPreview}
                onChange={(e) => setRoundPreview(e.target.checked)}
                className="rounded border-zinc-300"
              />
              Preview circular
            </label>

            <button
              type="button"
              disabled={processing}
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              className="btn-ghost px-2 py-1 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Resetar
            </button>
          </div>

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50 px-5 py-3">
          <button type="button" disabled={processing} onClick={onCancel} className="btn-secondary text-xs">
            Cancelar
          </button>
          <button type="button" disabled={processing} onClick={handleApply} className="btn-primary text-xs">
            {processing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {isGif ? "Processando GIF animado..." : "Aplicando e otimizando..."}
              </>
            ) : (
              <>
                <Crop className="h-3.5 w-3.5" /> Aplicar corte 1:1 e enviar
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
