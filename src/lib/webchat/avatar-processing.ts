export const AVATAR_MAX_DIMENSION = 1080;
export const PRODUCT_IMAGE_MAX_DIMENSION = 2000;
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const AVATAR_ALLOWED_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export type AvatarMimeType = (typeof AVATAR_ALLOWED_MIME_TYPES)[number];

export const AVATAR_ACCEPT_ATTR = "image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif";

/**
 * Detecta o MIME real da imagem pelos magic bytes (protege contra spoofing de extensão).
 */
export function detectImageMimeFromMagicBytes(bytes: Uint8Array): AvatarMimeType | null {
  if (bytes.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // GIF: GIF87a ou GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return "image/gif";
  }

  // WEBP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export function extensionForAvatarMime(mime: AvatarMimeType): string {
  switch (mime) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
  }
}

export interface AvatarCropDecision {
  required: boolean;
  reason: "exceeds_max_dimension" | "not_square" | "ok";
}

/**
 * Decide se a ferramenta de corte 1:1 deve abrir automaticamente:
 * - Sempre abre quando a imagem excede maxDimension×maxDimension px;
 * - Também abre quando a proporção não é 1:1 (tolerância de 2px).
 */
export function shouldOpenAvatarCropper(
  width: number,
  height: number,
  maxDimension = AVATAR_MAX_DIMENSION,
): AvatarCropDecision {
  if (width > maxDimension || height > maxDimension) {
    return { required: true, reason: "exceeds_max_dimension" };
  }
  if (Math.abs(width - height) > 2) {
    return { required: true, reason: "not_square" };
  }
  return { required: false, reason: "ok" };
}

export interface SquareCropGeometry {
  /** Coordenadas de desenho no canvas de destino (targetSize × targetSize) */
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
  /** Dimensão quadrada final (1:1), limitada a AVATAR_MAX_DIMENSION */
  targetSize: number;
}

/**
 * Calcula a geometria de recorte quadrado (1:1) a partir do box interativo,
 * zoom (>= 1) e deslocamento (offsetX/offsetY), garantindo saída 1:1 ≤ 1080px.
 */
export function computeSquareCropGeometry(opts: {
  naturalWidth: number;
  naturalHeight: number;
  boxSize: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
  maxOutputSize?: number;
}): SquareCropGeometry {
  const { naturalWidth, naturalHeight, boxSize, offsetX, offsetY } = opts;
  const maxOut = Math.min(opts.maxOutputSize ?? AVATAR_MAX_DIMENSION, AVATAR_MAX_DIMENSION);
  const safeZoom = Math.max(1, Math.min(opts.zoom, 6));

  // Escala base "cover": preenche todo o quadrado 1:1 sem bordas vazias
  const baseScale = Math.max(boxSize / naturalWidth, boxSize / naturalHeight);
  const displayW = naturalWidth * baseScale * safeZoom;
  const displayH = naturalHeight * baseScale * safeZoom;

  // Limita o deslocamento para que a imagem sempre cubra 100% da área 1:1
  const maxOffsetX = Math.max(0, (displayW - boxSize) / 2);
  const maxOffsetY = Math.max(0, (displayH - boxSize) / 2);
  const clampedX = Math.max(-maxOffsetX, Math.min(maxOffsetX, offsetX));
  const clampedY = Math.max(-maxOffsetY, Math.min(maxOffsetY, offsetY));

  const drawXInBox = (boxSize - displayW) / 2 + clampedX;
  const drawYInBox = (boxSize - displayH) / 2 + clampedY;

  // Quantos pixels reais da imagem original cabem no quadrado recortado
  const sourceCropPx = Math.round(boxSize / (baseScale * safeZoom));
  const targetSize = Math.max(128, Math.min(maxOut, sourceCropPx));
  const scaleToCanvas = targetSize / boxSize;

  return {
    drawX: drawXInBox * scaleToCanvas,
    drawY: drawYInBox * scaleToCanvas,
    drawW: displayW * scaleToCanvas,
    drawH: displayH * scaleToCanvas,
    targetSize,
  };
}

/**
 * Monta a URL pública de um objeto no Supabase Storage usando sempre a URL pública
 * (`NEXT_PUBLIC_SUPABASE_URL`), evitando vazar `SUPABASE_INTERNAL_URL` em Docker.
 */
export function buildPublicStorageUrl(
  supabasePublicUrl: string,
  bucket: string,
  objectPath: string,
): string {
  const base = supabasePublicUrl.replace(/\/+$/, "");
  const cleanBucket = encodeURIComponent(bucket.replace(/^\/+|\/+$/g, ""));
  const cleanPath = objectPath
    .replace(/^\/+/, "")
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `${base}/storage/v1/object/public/${cleanBucket}/${cleanPath}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
