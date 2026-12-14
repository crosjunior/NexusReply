export type ContactOrigin = "manual" | "import" | "whatsapp" | "instagram" | "site";

export interface ContactOriginMeta {
  key: ContactOrigin;
  label: string;
  shortLabel: string;
  badgeClass: string;
  iconName: "user" | "upload" | "whatsapp" | "instagram" | "globe";
}

export const CONTACT_ORIGIN_META: Record<ContactOrigin, ContactOriginMeta> = {
  whatsapp: {
    key: "whatsapp",
    label: "WhatsApp",
    shortLabel: "WhatsApp",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
    iconName: "whatsapp",
  },
  instagram: {
    key: "instagram",
    label: "Instagram",
    shortLabel: "Instagram",
    badgeClass: "border-pink-200 bg-pink-50 text-pink-700",
    iconName: "instagram",
  },
  manual: {
    key: "manual",
    label: "Cadastro manual",
    shortLabel: "Manual",
    badgeClass: "border-zinc-200 bg-zinc-100 text-zinc-700",
    iconName: "user",
  },
  import: {
    key: "import",
    label: "Importado",
    shortLabel: "Importado",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-700",
    iconName: "upload",
  },
  site: {
    key: "site",
    label: "Site",
    shortLabel: "Site",
    badgeClass: "border-violet-200 bg-violet-50 text-violet-700",
    iconName: "globe",
  },
};

export function normalizeContactOrigin(raw?: string | null): ContactOrigin | null {
  const v = (raw ?? "").trim().toLowerCase();
  if (!v) return null;
  if (v === "whatsapp" || v === "wa") return "whatsapp";
  if (v === "instagram" || v === "ig") return "instagram";
  if (v === "import" || v === "importado" || v === "csv") return "import";
  if (v === "site" || v === "web" || v === "webchat" || v === "lp") return "site";
  if (v === "manual") return "manual";
  return null;
}

/**
 * Resolve a origem padronizada do contato a partir de `origin ?? channel`.
 * Contatos legados com `origin` nulo derivam automaticamente de `channel`.
 */
export function resolveContactOrigin(input: {
  origin?: string | null;
  channel?: string | null;
  igsid?: string | null;
  phone_number?: string | null;
}): ContactOrigin {
  const fromOrigin = normalizeContactOrigin(input.origin);
  if (fromOrigin) return fromOrigin;

  const fromChannel = normalizeContactOrigin(input.channel);
  if (fromChannel) return fromChannel;

  if (input.igsid) return "instagram";
  if (input.phone_number) return "whatsapp";
  return "manual";
}

export function getContactOriginMeta(input: {
  origin?: string | null;
  channel?: string | null;
  igsid?: string | null;
  phone_number?: string | null;
}): ContactOriginMeta {
  return CONTACT_ORIGIN_META[resolveContactOrigin(input)];
}
