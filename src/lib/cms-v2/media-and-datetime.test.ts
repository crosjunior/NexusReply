import { describe, expect, it } from "vitest";
import {
  buildPublicStorageUrl,
  rewriteInternalStorageUrl,
  sanitizeStorageUrlsDeep,
} from "@/lib/supabase/storage-url";
import { fromLocalDateTimeInput, toLocalDateTimeInput } from "@/lib/cms-v2/datetime";

describe("storage-url public normalization", () => {
  const PUBLIC_BASE = "https://supabase.nexusia.work";

  it("builds public storage URLs using the public base instead of internal Docker host", () => {
    const url = buildPublicStorageUrl("cms-media", "uploads/abc-banner.webp", PUBLIC_BASE);
    expect(url).toBe("https://supabase.nexusia.work/storage/v1/object/public/cms-media/uploads/abc-banner.webp");
  });

  it("rewrites internal nr-supabase-kong URLs to public Supabase URL", () => {
    const broken = "http://nr-supabase-kong:8000/storage/v1/object/public/cms-media/uploads/slide1.jpg";
    expect(rewriteInternalStorageUrl(broken, PUBLIC_BASE)).toBe(
      "https://supabase.nexusia.work/storage/v1/object/public/cms-media/uploads/slide1.jpg",
    );
  });

  it("sanitizes nested carousel slides and preserves external/relative URLs", () => {
    const data = {
      posicao: "praiamarshopping:destaques",
      slides: [
        {
          image: "http://nr-supabase-kong:8000/storage/v1/object/public/cms-media/uploads/anunciante.png",
          title: "PraiaMar Shopping",
          link: "https://example.com/promo",
        },
        {
          image: "/cms-sites/praiamarshopping/img/natal-kv1.webp",
          title: "Local asset",
        },
      ],
    };

    const sanitized = sanitizeStorageUrlsDeep(data, PUBLIC_BASE);
    expect(sanitized.slides[0].image).toBe(
      "https://supabase.nexusia.work/storage/v1/object/public/cms-media/uploads/anunciante.png",
    );
    expect(sanitized.slides[0].link).toBe("https://example.com/promo");
    expect(sanitized.slides[1].image).toBe("/cms-sites/praiamarshopping/img/natal-kv1.webp");
  });
});

describe("cms datetime-local conversion", () => {
  it("round-trips local datetime selection without shifting hours by timezone offset", () => {
    const selectedLocal = "2026-12-18T14:03";
    const storedIso = fromLocalDateTimeInput(selectedLocal);
    expect(storedIso).toBeTruthy();
    expect(storedIso!.endsWith("Z")).toBe(true);
    // Converting back for <input type="datetime-local"> must match the exact local hour selected
    expect(toLocalDateTimeInput(storedIso)).toBe(selectedLocal);
  });

  it("handles null, empty, and already-local strings gracefully", () => {
    expect(toLocalDateTimeInput(null)).toBe("");
    expect(toLocalDateTimeInput("")).toBe("");
    expect(fromLocalDateTimeInput("")).toBeNull();
    expect(toLocalDateTimeInput("2026-12-18T14:03")).toBe("2026-12-18T14:03");
  });
});
