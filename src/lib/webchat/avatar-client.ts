"use client";

import { GIFEncoder, applyPalette, quantize } from "gifenc";
import { GifReader } from "omggif";
import {
  AVATAR_MAX_BYTES,
  AVATAR_MAX_DIMENSION,
  computeSquareCropGeometry,
} from "./avatar-processing";

export interface ProcessedAvatarResult {
  file: File;
  width: number;
  height: number;
  wasReduced: boolean;
  isAnimatedGif: boolean;
}

export interface CropParams {
  boxSize: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Não foi possível carregar a imagem selecionada."));
    img.src = src;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

function replaceExtension(name: string, ext: string): string {
  const base = name.replace(/\.[^.]+$/, "") || "avatar";
  return `${base}.${ext}`;
}

/**
 * Reduz uma imagem estática (canvas 1:1) para caber em <= 5 MB (AVATAR_MAX_BYTES),
 * preservando transparência via WebP quando disponível e reduzindo qualidade/dimensão se necessário.
 */
export async function compressStaticCanvasToFile(
  sourceCanvas: HTMLCanvasElement,
  originalName: string,
  maxBytes = AVATAR_MAX_BYTES,
  maxDimension = AVATAR_MAX_DIMENSION,
): Promise<{ file: File; width: number; height: number; wasReduced: boolean }> {
  const initialSize = Math.min(sourceCanvas.width, maxDimension);
  const candidateSizes = [initialSize, 1600, 1280, 1080, 960, 800, 640, 512, 384]
    .filter((s, idx, arr) => s <= initialSize && arr.indexOf(s) === idx);
  const qualities = [0.92, 0.85, 0.78, 0.7, 0.6, 0.5];

  // Tenta primeiro PNG sem perda se couber confortavelmente dentro de maxBytes
  if (initialSize <= maxDimension) {
    const pngBlob = await canvasToBlob(sourceCanvas, "image/png");
    if (pngBlob && pngBlob.size <= maxBytes && pngBlob.size <= 1.8 * 1024 * 1024) {
      return {
        file: new File([pngBlob], replaceExtension(originalName, "png"), { type: "image/png" }),
        width: sourceCanvas.width,
        height: sourceCanvas.height,
        wasReduced: false,
      };
    }
  }

  let bestBlob: Blob | null = null;
  let bestSize = initialSize;
  let bestExt = "webp";

  for (const targetSize of candidateSizes) {
    let workCanvas = sourceCanvas;
    if (targetSize !== sourceCanvas.width || targetSize !== sourceCanvas.height) {
      workCanvas = document.createElement("canvas");
      workCanvas.width = targetSize;
      workCanvas.height = targetSize;
      const ctx = workCanvas.getContext("2d");
      if (!ctx) continue;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(sourceCanvas, 0, 0, targetSize, targetSize);
    }

    for (const mime of ["image/webp", "image/jpeg"] as const) {
      for (const q of qualities) {
        const blob = await canvasToBlob(workCanvas, mime, q);
        if (!blob) continue;
        // Alguns navegadores sem suporte a WebP devolvem image/png no fallback
        const actualMime = blob.type || mime;
        const ext = actualMime === "image/webp" ? "webp" : actualMime === "image/jpeg" ? "jpg" : "png";
        bestBlob = blob;
        bestSize = targetSize;
        bestExt = ext;
        if (blob.size <= maxBytes) {
          return {
            file: new File([blob], replaceExtension(originalName, ext), { type: actualMime }),
            width: targetSize,
            height: targetSize,
            wasReduced: true,
          };
        }
      }
    }
  }

  if (!bestBlob) {
    throw new Error("Não foi possível exportar a imagem recortada.");
  }
  return {
    file: new File([bestBlob], replaceExtension(originalName, bestExt), {
      type: bestBlob.type || "image/jpeg",
    }),
    width: bestSize,
    height: bestSize,
    wasReduced: true,
  };
}

/**
 * Recorta (1:1, máx maxDimension×maxDimension) e comprime (<= maxBytes) uma imagem estática.
 */
export async function cropAndCompressStaticImage(
  img: HTMLImageElement,
  originalName: string,
  crop: CropParams,
  maxDimension = AVATAR_MAX_DIMENSION,
  maxBytes = AVATAR_MAX_BYTES,
): Promise<ProcessedAvatarResult> {
  const geom = computeSquareCropGeometry({
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
    boxSize: crop.boxSize,
    zoom: crop.zoom,
    offsetX: crop.offsetX,
    offsetY: crop.offsetY,
    maxOutputSize: maxDimension,
  });

  const canvas = document.createElement("canvas");
  canvas.width = geom.targetSize;
  canvas.height = geom.targetSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Contexto gráfico indisponível no navegador.");

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, geom.targetSize, geom.targetSize);
  ctx.drawImage(img, geom.drawX, geom.drawY, geom.drawW, geom.drawH);

  const compressed = await compressStaticCanvasToFile(canvas, originalName, maxBytes, maxDimension);
  return {
    ...compressed,
    isAnimatedGif: false,
  };
}

/**
 * Reduz automaticamente uma imagem estática 1:1 já dentro de maxDimension×maxDimension caso exceda maxBytes.
 */
export async function reduceStaticFileIfNeeded(
  file: File,
  img: HTMLImageElement,
  maxDimension = AVATAR_MAX_DIMENSION,
  maxBytes = AVATAR_MAX_BYTES,
): Promise<ProcessedAvatarResult> {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (file.size <= maxBytes && w <= maxDimension && h <= maxDimension) {
    return {
      file,
      width: w,
      height: h,
      wasReduced: false,
      isAnimatedGif: false,
    };
  }

  const target = Math.min(maxDimension, Math.min(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = target;
  canvas.height = target;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Contexto gráfico indisponível no navegador.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, target, target);

  const compressed = await compressStaticCanvasToFile(canvas, file.name, maxBytes, maxDimension);
  return {
    ...compressed,
    isAnimatedGif: false,
  };
}

interface DecodedGifFrame {
  rgba: Uint8ClampedArray;
  delayMs: number;
}

function decodeGifFrames(bytes: Uint8Array): {
  width: number;
  height: number;
  frames: DecodedGifFrame[];
} {
  const reader = new GifReader(bytes);
  const width = reader.width;
  const height = reader.height;
  const frameCount = reader.numFrames();

  const compCanvas = document.createElement("canvas");
  compCanvas.width = width;
  compCanvas.height = height;
  const compCtx = compCanvas.getContext("2d", { willReadFrequently: true });
  if (!compCtx) throw new Error("Contexto gráfico indisponível para processar GIF.");

  const patchCanvas = document.createElement("canvas");
  patchCanvas.width = width;
  patchCanvas.height = height;
  const patchCtx = patchCanvas.getContext("2d");
  if (!patchCtx) throw new Error("Contexto gráfico indisponível para processar GIF.");

  const frames: DecodedGifFrame[] = [];
  let prevSnapshot: ImageData | null = null;
  let lastDisposal = 0;
  let lastRect = { x: 0, y: 0, w: width, h: height };

  for (let i = 0; i < frameCount; i++) {
    const info = reader.frameInfo(i);

    if (i > 0) {
      if (lastDisposal === 2) {
        compCtx.clearRect(lastRect.x, lastRect.y, lastRect.w, lastRect.h);
      } else if (lastDisposal === 3 && prevSnapshot) {
        compCtx.putImageData(prevSnapshot, 0, 0);
      }
    }

    if (info.disposal === 3) {
      prevSnapshot = compCtx.getImageData(0, 0, width, height);
    } else {
      prevSnapshot = null;
    }

    const framePixels = new Uint8ClampedArray(width * height * 4);
    reader.decodeAndBlitFrameRGBA(i, framePixels);

    // Só copia pixels do retângulo do frame que não são totalmente transparentes
    const patchData = new ImageData(framePixels, width, height);
    patchCtx.clearRect(0, 0, width, height);
    patchCtx.putImageData(patchData, 0, 0);
    compCtx.drawImage(
      patchCanvas,
      info.x,
      info.y,
      info.width,
      info.height,
      info.x,
      info.y,
      info.width,
      info.height,
    );

    const fullFrame = compCtx.getImageData(0, 0, width, height);
    const delayMs = Math.max(20, (info.delay || 10) * 10);
    frames.push({
      rgba: new Uint8ClampedArray(fullFrame.data),
      delayMs,
    });

    lastDisposal = info.disposal;
    lastRect = { x: info.x, y: info.y, w: info.width, h: info.height };
  }

  return { width, height, frames };
}

function encodeCroppedGifPass(opts: {
  sourceWidth: number;
  sourceHeight: number;
  frames: DecodedGifFrame[];
  crop: CropParams;
  maxOutputSize: number;
  maxColors: number;
  frameStep: number;
}): { bytes: Uint8Array; size: number } {
  const { sourceWidth, sourceHeight, frames, crop, maxOutputSize, maxColors, frameStep } = opts;
  const geom = computeSquareCropGeometry({
    naturalWidth: sourceWidth,
    naturalHeight: sourceHeight,
    boxSize: crop.boxSize,
    zoom: crop.zoom,
    offsetX: crop.offsetX,
    offsetY: crop.offsetY,
    maxOutputSize,
  });

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = sourceWidth;
  srcCanvas.height = sourceHeight;
  const srcCtx = srcCanvas.getContext("2d");
  if (!srcCtx) throw new Error("Contexto gráfico indisponível.");

  const outCanvas = document.createElement("canvas");
  outCanvas.width = geom.targetSize;
  outCanvas.height = geom.targetSize;
  const outCtx = outCanvas.getContext("2d", { willReadFrequently: true });
  if (!outCtx) throw new Error("Contexto gráfico indisponível.");
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = "high";

  const encoder = GIFEncoder();

  for (let i = 0; i < frames.length; i += frameStep) {
    const frame = frames[i];
    let delayMs = frame.delayMs;
    for (let k = 1; k < frameStep && i + k < frames.length; k++) {
      delayMs += frames[i + k].delayMs;
    }

    srcCtx.putImageData(
      new ImageData(new Uint8ClampedArray(frame.rgba), sourceWidth, sourceHeight),
      0,
      0,
    );
    outCtx.clearRect(0, 0, geom.targetSize, geom.targetSize);
    outCtx.drawImage(srcCanvas, geom.drawX, geom.drawY, geom.drawW, geom.drawH);

    const outImg = outCtx.getImageData(0, 0, geom.targetSize, geom.targetSize);
    const data = outImg.data;
    let hasTransparency = false;
    for (let p = 3; p < data.length; p += 4) {
      if (data[p] < 128) {
        hasTransparency = true;
        break;
      }
    }

    const format = hasTransparency ? "rgba4444" : "rgb565";
    const palette = quantize(data, maxColors, {
      format,
      oneBitAlpha: hasTransparency,
    });
    const index = applyPalette(data, palette, format);

    let transparentIndex = 0;
    if (hasTransparency) {
      const idx = palette.findIndex((c) => c.length >= 4 && c[3] === 0);
      if (idx >= 0) transparentIndex = idx;
      else hasTransparency = false;
    }

    encoder.writeFrame(index, geom.targetSize, geom.targetSize, {
      palette,
      delay: delayMs,
      repeat: 0,
      transparent: hasTransparency,
      transparentIndex,
      dispose: hasTransparency ? 2 : 1,
    });
  }

  encoder.finish();
  return { bytes: encoder.bytes(), size: geom.targetSize };
}

/**
 * Recorta (1:1, máx maxDimension×maxDimension) e reduz (<= maxBytes) um GIF animado preservando todos os frames e delays.
 */
export async function cropAndCompressAnimatedGif(
  file: File,
  crop: CropParams,
  maxDimension = AVATAR_MAX_DIMENSION,
  maxBytes = AVATAR_MAX_BYTES,
): Promise<ProcessedAvatarResult> {
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const decoded = decodeGifFrames(rawBytes);

  if (decoded.frames.length === 0) {
    throw new Error("GIF inválido ou sem frames legíveis.");
  }

  const initialMax =
    decoded.frames.length > 45 || rawBytes.length > maxBytes
      ? Math.min(maxDimension, 512)
      : maxDimension;

  const passes = [
    { maxOutputSize: initialMax, maxColors: 256, frameStep: 1 },
    { maxOutputSize: 512, maxColors: 128, frameStep: 1 },
    { maxOutputSize: 384, maxColors: 96, frameStep: 1 },
    { maxOutputSize: 320, maxColors: 64, frameStep: 2 },
    { maxOutputSize: 256, maxColors: 64, frameStep: 2 },
    { maxOutputSize: 200, maxColors: 48, frameStep: 3 },
  ];

  let lastResult: { bytes: Uint8Array; size: number } | null = null;
  for (const pass of passes) {
    const res = encodeCroppedGifPass({
      sourceWidth: decoded.width,
      sourceHeight: decoded.height,
      frames: decoded.frames,
      crop,
      ...pass,
    });
    lastResult = res;
    if (res.bytes.length <= AVATAR_MAX_BYTES) {
      const outBuffer = new Uint8Array(res.bytes).buffer;
      return {
        file: new File([outBuffer], replaceExtension(file.name, "gif"), { type: "image/gif" }),
        width: res.size,
        height: res.size,
        wasReduced: res.bytes.length < rawBytes.length || res.size < Math.max(decoded.width, decoded.height),
        isAnimatedGif: decoded.frames.length > 1,
      };
    }
  }

  if (!lastResult || lastResult.bytes.length > AVATAR_MAX_BYTES) {
    throw new Error(
      "Este GIF animado possui muitos quadros e ainda ultrapassa 5 MB mesmo após a redução. Tente um GIF mais curto.",
    );
  }

  const outBuffer = new Uint8Array(lastResult.bytes).buffer;
  return {
    file: new File([outBuffer], replaceExtension(file.name, "gif"), { type: "image/gif" }),
    width: lastResult.size,
    height: lastResult.size,
    wasReduced: true,
    isAnimatedGif: decoded.frames.length > 1,
  };
}
