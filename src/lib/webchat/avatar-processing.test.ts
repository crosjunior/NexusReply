import { describe, expect, it } from "vitest";
import { GIFEncoder, applyPalette, quantize } from "gifenc";
import { GifReader } from "omggif";
import {
  AVATAR_MAX_BYTES,
  AVATAR_MAX_DIMENSION,
  buildPublicStorageUrl,
  computeSquareCropGeometry,
  detectImageMimeFromMagicBytes,
  extensionForAvatarMime,
  formatFileSize,
  shouldOpenAvatarCropper,
} from "./avatar-processing";

describe("webchat avatar processing (1:1, >1080px crop, >5MB limit, GIF animado)", () => {
  it("detecta corretamente PNG, JPEG, WebP e GIF (87a/89a) pelos magic bytes", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const gif89 = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]);
    const gif87 = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x37, 0x61, 0, 0, 0, 0, 0, 0]);
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    const svgText = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");

    expect(detectImageMimeFromMagicBytes(png)).toBe("image/png");
    expect(detectImageMimeFromMagicBytes(jpg)).toBe("image/jpeg");
    expect(detectImageMimeFromMagicBytes(gif89)).toBe("image/gif");
    expect(detectImageMimeFromMagicBytes(gif87)).toBe("image/gif");
    expect(detectImageMimeFromMagicBytes(webp)).toBe("image/webp");
    expect(detectImageMimeFromMagicBytes(svgText)).toBeNull();
    expect(extensionForAvatarMime("image/gif")).toBe("gif");
    expect(AVATAR_MAX_BYTES).toBe(5 * 1024 * 1024);
    expect(AVATAR_MAX_DIMENSION).toBe(1080);
  });

  it("abre ferramenta de corte quando imagem > 1080x1080 ou fora da proporção 1:1", () => {
    expect(shouldOpenAvatarCropper(512, 512)).toEqual({ required: false, reason: "ok" });
    expect(shouldOpenAvatarCropper(1080, 1080)).toEqual({ required: false, reason: "ok" });
    expect(shouldOpenAvatarCropper(1081, 1081)).toEqual({
      required: true,
      reason: "exceeds_max_dimension",
    });
    expect(shouldOpenAvatarCropper(1920, 1080)).toEqual({
      required: true,
      reason: "exceeds_max_dimension",
    });
    expect(shouldOpenAvatarCropper(800, 600)).toEqual({
      required: true,
      reason: "not_square",
    });
  });

  it("calcula geometria de corte 1:1 limitada a 1080px e sem bordas vazias", () => {
    const geom = computeSquareCropGeometry({
      naturalWidth: 2400,
      naturalHeight: 1600,
      boxSize: 280,
      zoom: 1,
      offsetX: 9999, // deve ser limitado para não expor borda vazia
      offsetY: -9999,
    });

    expect(geom.targetSize).toBe(1080);
    expect(geom.drawX).toBeLessThanOrEqual(0);
    expect(geom.drawY).toBeLessThanOrEqual(0);
    expect(geom.drawX + geom.drawW).toBeGreaterThanOrEqual(geom.targetSize - 1);
    expect(geom.drawY + geom.drawH).toBeGreaterThanOrEqual(geom.targetSize - 1);
  });

  it("gera URL pública de storage com domínio público e formata tamanho de arquivo", () => {
    expect(
      buildPublicStorageUrl("https://db.nexusia.work/", "knowledge-media", "webchat-avatars/ws-1/avatar.gif"),
    ).toBe("https://db.nexusia.work/storage/v1/object/public/knowledge-media/webchat-avatars/ws-1/avatar.gif");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(6 * 1024 * 1024)).toBe("6.00 MB");
  });

  it("codifica e decodifica GIF animado multi-frame preservando quadros e magic bytes", () => {
    const size = 16;
    const frame1 = new Uint8ClampedArray(size * size * 4);
    const frame2 = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < frame1.length; i += 4) {
      frame1[i] = 79;
      frame1[i + 1] = 70;
      frame1[i + 2] = 229;
      frame1[i + 3] = 255;

      frame2[i] = 16;
      frame2[i + 1] = 185;
      frame2[i + 2] = 129;
      frame2[i + 3] = 255;
    }

    const enc = GIFEncoder();
    for (const rgba of [frame1, frame2]) {
      const palette = quantize(rgba, 32, { format: "rgb565" });
      const idx = applyPalette(rgba, palette, "rgb565");
      enc.writeFrame(idx, size, size, { palette, delay: 120, repeat: 0 });
    }
    enc.finish();
    const bytes = enc.bytes();

    expect(detectImageMimeFromMagicBytes(bytes)).toBe("image/gif");
    const reader = new GifReader(bytes);
    expect(reader.width).toBe(size);
    expect(reader.height).toBe(size);
    expect(reader.numFrames()).toBe(2);
    expect(reader.frameInfo(0).delay).toBe(12);
  });
});
