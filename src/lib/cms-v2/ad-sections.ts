import type { ImageUploadSpec } from "@/components/cms-v2/ImageCropCompressModal";
import { DEFAULT_MAX_AD_BYTES } from "@/components/cms-v2/ImageCropCompressModal";

export type AdSectionFormat =
  | "ad_banner"
  | "ad_banner_carousel"
  | "ad_vertical_grid"
  | "ad_horizontal_carousel"
  | "ad_fullpage_modal";

export type AdSectionPlacement = "top" | "after_hero" | "after_section" | "before_footer" | "opening_modal";

export interface AdSectionItem {
  id: string;
  image: string;
  title?: string;
  subtitle?: string;
  advertiser?: string;
  link?: string;
  cta_label?: string;
  active?: boolean;
}

export interface AdSectionConfig {
  format: AdSectionFormat;
  placement: AdSectionPlacement;
  after_section?: string;
  columns?: 1 | 2;
  autoplay_seconds?: number;
  dismiss_mode?: "session" | "always";
  show_sponsored_badge?: boolean;
  items: AdSectionItem[];
}

export interface AdFormatMeta {
  format: AdSectionFormat;
  icon: string;
  name: string;
  shortDesc: string;
  dimensionsLabel: string;
  ratioLabel: string;
  minItems: number;
  maxItems: number;
  defaultColumns?: 1 | 2;
  defaultAutoplay?: number;
  isFullpage?: boolean;
  imageSpec: ImageUploadSpec;
}

export const AD_SECTION_FORMATS: Record<AdSectionFormat, AdFormatMeta> = {
  ad_banner: {
    format: "ad_banner",
    icon: "🖼️",
    name: "Banner simples",
    shortDesc: "Faixa publicitária larga em destaque na seção escolhida da landing page.",
    dimensionsLabel: "1920 × 540 px",
    ratioLabel: "32:9",
    minItems: 1,
    maxItems: 1,
    imageSpec: {
      aspectRatio: 1920 / 540,
      maxWidth: 1920,
      maxHeight: 540,
      maxBytes: DEFAULT_MAX_AD_BYTES,
      label: "Banner 1920×540 px (32:9) · máx. 5 MB",
    },
  },
  ad_banner_carousel: {
    format: "ad_banner_carousel",
    icon: "🎞️",
    name: "Banner como carrossel",
    shortDesc: "Sequência rotativa de banners largos (32:9) com navegação e troca automática.",
    dimensionsLabel: "1920 × 540 px",
    ratioLabel: "32:9",
    minItems: 1,
    maxItems: 10,
    defaultAutoplay: 6,
    imageSpec: {
      aspectRatio: 1920 / 540,
      maxWidth: 1920,
      maxHeight: 540,
      maxBytes: DEFAULT_MAX_AD_BYTES,
      label: "Banner Carrossel 1920×540 px (32:9) · máx. 5 MB",
    },
  },
  ad_vertical_grid: {
    format: "ad_vertical_grid",
    icon: "🧱",
    name: "Coluna vertical (1 ou 2 colunas)",
    shortDesc: "Bloco vertical com 1 ou 2 colunas exibindo de 1 a 5 anúncios quadrados (1:1).",
    dimensionsLabel: "Até 2000 × 2000 px",
    ratioLabel: "1:1",
    minItems: 1,
    maxItems: 5,
    defaultColumns: 2,
    imageSpec: {
      aspectRatio: 1,
      maxWidth: 2000,
      maxHeight: 2000,
      maxBytes: DEFAULT_MAX_AD_BYTES,
      label: "Quadrado 1:1 · máx. 2000×2000 px · 5 MB",
    },
  },
  ad_horizontal_carousel: {
    format: "ad_horizontal_carousel",
    icon: "🎠",
    name: "Carrossel horizontal (4 anúncios 3:4)",
    shortDesc: "Vitrine horizontal rotativa exibindo 4 anúncios verticais (3:4) lado a lado.",
    dimensionsLabel: "Até 1500 × 2000 px",
    ratioLabel: "3:4",
    minItems: 1,
    maxItems: 16,
    defaultAutoplay: 5,
    imageSpec: {
      aspectRatio: 3 / 4,
      maxWidth: 1500,
      maxHeight: 2000,
      maxBytes: DEFAULT_MAX_AD_BYTES,
      label: "Retrato 3:4 · máx. 1500×2000 px · 5 MB",
    },
  },
  ad_fullpage_modal: {
    format: "ad_fullpage_modal",
    icon: "🪟",
    name: "Anúncio Fullpage (Modal de abertura)",
    shortDesc: "Exibido em tela cheia ao abrir o site, com botão de fechar e link para detalhes.",
    dimensionsLabel: "Tela cheia (até 1920 × 1080 px)",
    ratioLabel: "Fullpage",
    minItems: 1,
    maxItems: 1,
    isFullpage: true,
    imageSpec: {
      aspectRatio: null,
      maxWidth: 1920,
      maxHeight: 1920,
      maxBytes: DEFAULT_MAX_AD_BYTES,
      label: "Fullpage · máx. 1920 px · 5 MB",
    },
  },
};

export const AD_FORMAT_LIST: AdFormatMeta[] = [
  AD_SECTION_FORMATS.ad_banner,
  AD_SECTION_FORMATS.ad_banner_carousel,
  AD_SECTION_FORMATS.ad_vertical_grid,
  AD_SECTION_FORMATS.ad_horizontal_carousel,
  AD_SECTION_FORMATS.ad_fullpage_modal,
];

export function isAdSection(sec: { data?: Record<string, any> | null }): boolean {
  return Boolean(sec?.data?._ad_section && typeof sec.data._ad_section === "object");
}

export function getAdSectionConfig(sec: { data?: Record<string, any> | null }): AdSectionConfig | null {
  const cfg = sec?.data?._ad_section;
  if (!cfg || typeof cfg !== "object") return null;
  return cfg as AdSectionConfig;
}
