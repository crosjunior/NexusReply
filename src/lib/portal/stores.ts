import "server-only";
import { loadPublicCmsBundle } from "@/lib/cms-v2/server";
import { rewriteInternalStorageUrl } from "@/lib/supabase/storage-url";
import type { EnterpriseBrandTheme } from "@/lib/wayfinding/types";
import {
  deduplicateStoreSlugs,
  parseStoreLpActive,
  sanitizeExternalUrl,
  sanitizeSocialUrl,
  sanitizeStoreOffers,
  sanitizeStoreOtherUnits,
  slugifyStoreName,
  type StoreOfferCard,
  type StoreOtherUnit,
  type StoreSocialLinks,
} from "./store-lp";
import fallbackCatalog from "./fallback-stores.json";

export interface PortalStoreEntry {
  id: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  kind: "L" | "Q" | "E";
  category: string;
  segment: string;
  floor: string;
  unit: string;
  phone: string;
  whatsapp: string;
  email: string;
  website: string;
  description: string;
  openingHours: string;
  socials: StoreSocialLinks;
  otherUnits: StoreOtherUnit[];
  offers: StoreOfferCard[];
  lpActive: boolean;
  sponsored: boolean;
}

export interface PortalDirectoryTheme {
  mode: "light" | "dark";
  pageBg: string;
  heroBg: string;
  surfaceBg: string;
  cardBg: string;
  border: string;
  ink: string;
  muted: string;
  primary: string;
  accent: string;
  accentText: string;
  pillBg: string;
  pillActiveBg: string;
  pillActiveText: string;
}

export interface PortalStoresPayload {
  portalSlug: string;
  siteSlug: string;
  brand: EnterpriseBrandTheme;
  theme: PortalDirectoryTheme;
  kicker: string;
  headingPrefix: string;
  headingHighlight: string;
  headingSuffix: string;
  lead: string;
  searchPlaceholder: string;
  itemLabelSingular: string;
  itemLabelPlural: string;
  stores: PortalStoreEntry[];
  floors: string[];
  categories: string[];
}

type FallbackData = {
  praiamar: [string, string, string, string, string, string, string, string][];
  brisamar: [string, [string, string, string?][]][];
  corporate: [string, [string, string][]][];
};

const FALLBACK = fallbackCatalog as unknown as FallbackData;

const EMPTY_SOCIALS: StoreSocialLinks = {
  instagram: "",
  facebook: "",
  tiktok: "",
  youtube: "",
};

function resolveStoreImage(rawImg: unknown, siteSlug: string): string | null {
  if (typeof rawImg !== "string") return null;
  const trimmed = rewriteInternalStorageUrl(rawImg).trim();
  if (!trimmed) return null;
  if (/^(https?:|\/|data:)/i.test(trimmed)) return trimmed;
  if (siteSlug.toLowerCase().includes("praiamar") && !siteSlug.toLowerCase().includes("corporate")) {
    return `/cms-sites/praiamarshopping/img/lojas/${trimmed.replace(/\.webp$/i, "")}.webp`;
  }
  return `/${trimmed.replace(/^\.?\//, "")}`;
}

function getEnterpriseMeta(slug: string, siteName?: string, enterpriseId?: string | null): {
  brand: EnterpriseBrandTheme;
  theme: PortalDirectoryTheme;
  kicker: string;
  headingPrefix: string;
  headingHighlight: string;
  headingSuffix: string;
  lead: string;
  searchPlaceholder: string;
  itemLabelSingular: string;
  itemLabelPlural: string;
  defaultSponsor: string | null;
} {
  const low = slug.toLowerCase();

  if (low.includes("brisamar")) {
    return {
      brand: {
        enterpriseId: enterpriseId || slug,
        name: siteName || "Brisamar Shopping",
        slug,
        primaryColor: "#071A4D",
        accentColor: "#F7931E",
        logoUrl: "/cms-sites/brisamar/img/logo-brisamar-branco.webp",
        whatsapp: null,
        openingHours: "Seg. a sáb. 10h às 22h · Dom. 12h às 22h",
        address: "Rua Frei Gaspar, 365 — Centro, São Vicente (SP)",
      },
      theme: {
        mode: "light",
        pageBg: "#f5f7fc",
        heroBg: "linear-gradient(135deg,#071A4D 0%,#0E2E7A 65%,#1446B8 100%)",
        surfaceBg: "#ffffff",
        cardBg: "#ffffff",
        border: "#dce4f4",
        ink: "#091736",
        muted: "#516080",
        primary: "#1446B8",
        accent: "#F7931E",
        accentText: "#1b1100",
        pillBg: "#ffffff",
        pillActiveBg: "#1446B8",
        pillActiveText: "#ffffff",
      },
      kicker: "Lojas e serviços",
      headingPrefix: "Mix de lojas e serviços, ",
      headingHighlight: "piso a piso",
      headingSuffix: ".",
      lead: "Magazines, moda, beleza, tecnologia, serviços públicos, gastronomia e lazer reunidos no primeiro e único shopping de São Vicente.",
      searchPlaceholder: "Buscar loja, quiosque ou serviço…",
      itemLabelSingular: "loja",
      itemLabelPlural: "lojas e serviços",
      defaultSponsor: null,
    };
  }

  if (low.includes("corporate")) {
    return {
      brand: {
        enterpriseId: enterpriseId || slug,
        name: siteName || "Praiamar Corporate",
        slug,
        primaryColor: "#0b0a08",
        accentColor: "#d4af6a",
        logoUrl: "/cms-sites/praiamarcorporate/img/logo-praiamar-corporate.png",
        whatsapp: null,
        openingHours: "Aberto 24 horas",
        address: "Alameda Armenio Mendes, 66 — Aparecida, Santos (SP)",
      },
      theme: {
        mode: "dark",
        pageBg: "#0b0a08",
        heroBg: "linear-gradient(135deg,#0b0a08 0%,#1a1610 60%,#261f14 100%)",
        surfaceBg: "#14120e",
        cardBg: "#171410",
        border: "rgba(212,175,106,0.22)",
        ink: "#f5efe2",
        muted: "#b5aa96",
        primary: "#e6c989",
        accent: "#d4af6a",
        accentText: "#14110b",
        pillBg: "rgba(255,255,255,0.04)",
        pillActiveBg: "linear-gradient(135deg,#c9a255,#ebd08a)",
        pillActiveText: "#14110b",
      },
      kicker: "Ecossistema de empresas",
      headingPrefix: "Mais de 150 empresas em ",
      headingHighlight: "um polo de negócios",
      headingSuffix: ".",
      lead: "Operadores de logística marítima, comércio exterior, clínicas, escritórios de advocacia, incorporadoras e consultorias no mesmo endereço.",
      searchPlaceholder: "Buscar empresa, segmento ou sala…",
      itemLabelSingular: "empresa",
      itemLabelPlural: "empresas",
      defaultSponsor: null,
    };
  }

  if (low.includes("villamar")) {
    return {
      brand: {
        enterpriseId: enterpriseId || slug,
        name: siteName || "Villamar Shopping",
        slug,
        primaryColor: "#202e65",
        accentColor: "#00aeef",
        logoUrl: "/cms-sites/villamar/assets/logos/villamar-branco.png",
        whatsapp: null,
        openingHours: "Em comercialização",
        address: "Av. Presidente Kennedy — Mirim, Praia Grande (SP)",
      },
      theme: {
        mode: "light",
        pageBg: "#f3f7fc",
        heroBg: "linear-gradient(135deg,#13204d 0%,#202e65 60%,#0077b6 100%)",
        surfaceBg: "#ffffff",
        cardBg: "#ffffff",
        border: "#d5e2f2",
        ink: "#102042",
        muted: "#536585",
        primary: "#202e65",
        accent: "#00aeef",
        accentText: "#061529",
        pillBg: "#ffffff",
        pillActiveBg: "#202e65",
        pillActiveText: "#ffffff",
      },
      kicker: "Lojas e marcas",
      headingPrefix: "Marcas e operações no ",
      headingHighlight: "Villamar Shopping",
      headingSuffix: ".",
      lead: "Conheça as lojas, âncoras, gastronomia e operações planejadas para o novo centro de negócios e lazer de Praia Grande.",
      searchPlaceholder: "Buscar loja, marca ou categoria…",
      itemLabelSingular: "loja",
      itemLabelPlural: "lojas e operações",
      defaultSponsor: null,
    };
  }

  return {
    brand: {
      enterpriseId: enterpriseId || slug,
      name: siteName || "Praiamar Shopping",
      slug,
      primaryColor: "#04213b",
      accentColor: "#c9a24a",
      logoUrl: "/cms-sites/praiamarshopping/img/logo-praiamar-shopping.webp",
      whatsapp: null,
      openingHours: "Seg. a sáb. 10h às 22h · Dom. 15h às 21h",
      address: "Rua Alexandre Martins, 80 — Aparecida, Santos (SP)",
    },
    theme: {
      mode: "light",
      pageBg: "#f6f3ec",
      heroBg: "linear-gradient(145deg,#04213b 0%,#0a4169 65%,#04213b 100%)",
      surfaceBg: "#ffffff",
      cardBg: "#ffffff",
      border: "#e3ded2",
      ink: "#0f1f33",
      muted: "#55657a",
      primary: "#0a4169",
      accent: "#c9a24a",
      accentText: "#1d1404",
      pillBg: "#ffffff",
      pillActiveBg: "#0a4169",
      pillActiveText: "#ffffff",
    },
    kicker: "Lojas e quiosques",
    headingPrefix: "Grandes marcas, ",
    headingHighlight: "três pisos",
    headingSuffix: " e muitas descobertas.",
    lead: "Sephora, Dengo Chocolates, Reserva, Vivara, Le Lis Blanc, L’Occitane, Kopenhagen, Renner, Riachuelo e muito mais. Busque pelo nome, pelo piso ou pelo que você precisa.",
    searchPlaceholder: "Digite o nome da loja ou o que procura (ex.: tênis, óculos, chocolate)",
    itemLabelSingular: "loja",
    itemLabelPlural: "lojas e quiosques",
    defaultSponsor: "SEPHORA",
  };
}

function buildFallbackStores(slug: string, sponsorName: string | null): PortalStoreEntry[] {
  const low = slug.toLowerCase();

  if (low.includes("brisamar")) {
    const out: PortalStoreEntry[] = [];
    for (const [floorName, rows] of FALLBACK.brisamar) {
      const isKiosk = /quiosque/i.test(floorName);
      for (let idx = 0; idx < rows.length; idx++) {
        const [name, unit, phone] = rows[idx];
        out.push({
          id: `brisamar-${floorName}-${idx}`,
          slug: slugifyStoreName(name),
          name,
          imageUrl: null,
          logoUrl: null,
          bannerUrl: null,
          kind: isKiosk ? "Q" : "L",
          category: isKiosk ? "Quiosques" : "Lojas e Serviços",
          segment: isKiosk ? "Quiosque" : "Loja",
          floor: floorName,
          unit: unit || "",
          phone: phone || "",
          whatsapp: "",
          email: "",
          website: "",
          description: "",
          openingHours: "",
          socials: { ...EMPTY_SOCIALS },
          otherUnits: [],
          offers: [],
          lpActive: false,
          sponsored: Boolean(sponsorName && name.toUpperCase() === sponsorName.toUpperCase()),
        });
      }
    }
    return out;
  }

  if (low.includes("corporate")) {
    const seen = new Set<string>();
    const out: PortalStoreEntry[] = [];
    for (const [segName, rows] of FALLBACK.corporate) {
      for (let idx = 0; idx < rows.length; idx++) {
        const [name, room] = rows[idx];
        const key = `${name.toLowerCase()}::${room.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          id: `corp-${segName}-${idx}`,
          slug: slugifyStoreName(name),
          name,
          imageUrl: null,
          logoUrl: null,
          bannerUrl: null,
          kind: "E",
          category: segName,
          segment: segName,
          floor: "",
          unit: room || "",
          phone: "",
          whatsapp: "",
          email: "",
          website: "",
          description: "",
          openingHours: "",
          socials: { ...EMPTY_SOCIALS },
          otherUnits: [],
          offers: [],
          lpActive: false,
          sponsored: Boolean(sponsorName && name.toUpperCase() === sponsorName.toUpperCase()),
        });
      }
    }
    return out;
  }

  if (low.includes("praiamar")) {
    return FALLBACK.praiamar.map((row, idx) => {
      const [name, imgSlug, kind, cat, seg, floor, unit, phone] = row;
      return {
        id: `praiamar-${idx}`,
        slug: slugifyStoreName(name),
        name,
        imageUrl: imgSlug ? resolveStoreImage(imgSlug, "praiamarshopping") : null,
        logoUrl: null,
        bannerUrl: null,
        kind: kind === "Q" ? "Q" : "L",
        category: cat || "Outros",
        segment: seg || cat || "",
        floor: floor || "",
        unit: unit || "",
        phone: phone || "",
        whatsapp: "",
        email: "",
        website: "",
        description: "",
        openingHours: "",
        socials: { ...EMPTY_SOCIALS },
        otherUnits: [],
        offers: [],
        lpActive: false,
        sponsored: Boolean(sponsorName && name.toUpperCase() === sponsorName.toUpperCase()),
      };
    });
  }

  return [];
}

function sortFloors(floors: string[]): string[] {
  const rank = (f: string): number => {
    const low = f.toLowerCase();
    if (low.includes("subsolo")) return 0;
    if (low.includes("térreo") || low.includes("terreo")) return 1;
    const num = /(\d+)/.exec(low);
    if (num) return 10 + Number(num[1]);
    if (low.includes("quiosque")) return 90;
    return 50;
  };
  return [...floors].sort((a, b) => {
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : a.localeCompare(b, "pt");
  });
}

function hasFallbackStoresForSlug(rawSlug: string): boolean {
  const low = rawSlug.trim().toLowerCase();
  if (!low) return false;
  return Object.keys(FALLBACK).some((key) => low.includes(key.toLowerCase()));
}

export async function loadPortalStoresPayload(
  rawSlug: string,
  opts?: { preview?: boolean },
): Promise<PortalStoresPayload | null> {
  const bundle = await loadPublicCmsBundle(rawSlug, opts);
  const siteSlug = bundle?.site.slug || rawSlug.trim().toLowerCase();
  const isKnownPortal = hasFallbackStoresForSlug(siteSlug);
  if (!bundle && !isKnownPortal) return null;

  const meta = getEnterpriseMeta(siteSlug, bundle?.site.name, bundle?.site.empreendimento_id ?? null);
  const items = bundle?.items ?? [];

  const catMap = new Map<string, string>();
  for (const it of items) {
    if (it.collection === "categorias") {
      catMap.set(it.id, it.title);
    }
  }

  const dirSponsor = items.find(
    (it) => it.collection === "anuncios" && String(it.data?.posicao || "") === "directory_first",
  );
  const sponsorName = dirSponsor
    ? String(dirSponsor.data?.anunciante_nome || dirSponsor.title || "").trim() || meta.defaultSponsor
    : meta.defaultSponsor;

  const cmsStores = items.filter((it) => it.collection === "lojas");
  let stores: PortalStoreEntry[];

  if (cmsStores.length > 0) {
    const isCorporate = siteSlug.toLowerCase().includes("corporate");
    const slugMap = deduplicateStoreSlugs(
      cmsStores.map((it) => ({
        id: it.id,
        title: it.title,
        rawSlug: typeof it.data?.slug === "string" ? it.data.slug : null,
      })),
    );
    stores = cmsStores.map((it) => {
      const d = it.data || {};
      const resolvedCats = (Array.isArray(it.categories) ? it.categories : [])
        .map((cid) => catMap.get(cid))
        .filter((v): v is string => Boolean(v));
      const primaryCat = resolvedCats[0] || String(d.categoria || d.segmento || "Outros").trim() || "Outros";
      const segment = String(d.segmento || resolvedCats[0] || primaryCat).trim();
      const kind: "L" | "Q" | "E" = isCorporate
        ? "E"
        : /quiosque/i.test(String(d.tipo || ""))
          ? "Q"
          : "L";
      const logoUrl = resolveStoreImage(d.logo || "", siteSlug);
      const bannerUrl = resolveStoreImage(d.banner || "", siteSlug);
      const imageUrl = resolveStoreImage(d.imagem || d.logo || "", siteSlug);

      return {
        id: it.id,
        slug: slugMap.get(it.id) || slugifyStoreName(it.title),
        name: it.title,
        imageUrl,
        logoUrl,
        bannerUrl,
        kind,
        category: primaryCat,
        segment,
        floor: String(d.piso || "").trim(),
        unit: String(d.numero || "").trim(),
        phone: String(d.telefone || "").trim(),
        whatsapp: String(d.whatsapp || "").trim(),
        email: String(d.email || "").trim(),
        website: sanitizeExternalUrl(d.site || d.website || d.link || ""),
        description: String(d.descricao || d.texto || "").trim(),
        openingHours: String(d.horario || d.horario_funcionamento || "").trim(),
        socials: {
          instagram: sanitizeSocialUrl(d.instagram || "", "instagram"),
          facebook: sanitizeSocialUrl(d.facebook || "", "facebook"),
          tiktok: sanitizeSocialUrl(d.tiktok || "", "tiktok"),
          youtube: sanitizeSocialUrl(d.youtube || "", "youtube"),
        },
        otherUnits: sanitizeStoreOtherUnits(d.outras_unidades),
        offers: sanitizeStoreOffers(d.ofertas, (u) => resolveStoreImage(u, siteSlug)),
        lpActive: parseStoreLpActive(d),
        sponsored: Boolean(
          sponsorName && it.title.trim().toUpperCase() === sponsorName.trim().toUpperCase(),
        ),
      };
    });
  } else {
    stores = buildFallbackStores(siteSlug, sponsorName);
  }

  // Fallback genérico usando coleção `marcas` caso não haja `lojas` cadastradas ainda
  if (stores.length === 0 && items.some((it) => it.collection === "marcas")) {
    const brandItems = items.filter((it) => it.collection === "marcas");
    const slugMap = deduplicateStoreSlugs(
      brandItems.map((it) => ({
        id: it.id,
        title: it.title,
        rawSlug: typeof it.data?.slug === "string" ? it.data.slug : null,
      })),
    );
    stores = brandItems.map((it) => {
      const d = it.data || {};
      const resolvedCats = (Array.isArray(it.categories) ? it.categories : [])
        .map((cid) => catMap.get(cid))
        .filter((v): v is string => Boolean(v));
      const logoUrl = resolveStoreImage(d.logo || "", siteSlug);
      return {
        id: it.id,
        slug: slugMap.get(it.id) || slugifyStoreName(it.title),
        name: it.title,
        imageUrl: resolveStoreImage(d.logo || d.imagem || "", siteSlug),
        logoUrl,
        bannerUrl: resolveStoreImage(d.banner || "", siteSlug),
        kind: "L" as const,
        category: resolvedCats[0] || String(d.segmento || "Marcas confirmadas"),
        segment: String(d.segmento || "Marca confirmada"),
        floor: String(d.piso || ""),
        unit: String(d.numero || ""),
        phone: String(d.telefone || ""),
        whatsapp: String(d.whatsapp || ""),
        email: String(d.email || ""),
        website: sanitizeExternalUrl(d.site || d.website || ""),
        description: String(d.descricao || "").trim(),
        openingHours: String(d.horario || "").trim(),
        socials: { ...EMPTY_SOCIALS },
        otherUnits: [],
        offers: [],
        lpActive: false,
        sponsored: Boolean(it.featured),
      };
    });
  }

  const floorSet = new Set<string>();
  const categorySet = new Set<string>();
  for (const st of stores) {
    if (st.floor) floorSet.add(st.floor);
    if (st.category) categorySet.add(st.category);
  }

  return {
    portalSlug: rawSlug.trim() || siteSlug,
    siteSlug,
    brand: meta.brand,
    theme: meta.theme,
    kicker: meta.kicker,
    headingPrefix: meta.headingPrefix,
    headingHighlight: meta.headingHighlight,
    headingSuffix: meta.headingSuffix,
    lead: meta.lead,
    searchPlaceholder: meta.searchPlaceholder,
    itemLabelSingular: meta.itemLabelSingular,
    itemLabelPlural: meta.itemLabelPlural,
    stores,
    floors: sortFloors(Array.from(floorSet)),
    categories: Array.from(categorySet).sort((a, b) => a.localeCompare(b, "pt")),
  };
}

export async function loadPortalStoreDetail(
  rawPortalSlug: string,
  rawStoreSlug: string,
  opts?: { allowInactivePreview?: boolean },
): Promise<{ payload: PortalStoresPayload; store: PortalStoreEntry; isPreview: boolean } | null> {
  const allowPreview = Boolean(opts?.allowInactivePreview);
  const payload = await loadPortalStoresPayload(rawPortalSlug, { preview: allowPreview });
  if (!payload) return null;

  const target = rawStoreSlug.trim().toLowerCase();
  if (!target) return null;

  const store = payload.stores.find((s) => s.slug.toLowerCase() === target);
  if (!store) return null;

  if (!store.lpActive && !allowPreview) {
    return null;
  }

  return {
    payload,
    store,
    isPreview: allowPreview && !store.lpActive,
  };
}
