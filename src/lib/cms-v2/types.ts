export type FieldType =
  | "text"
  | "textarea"
  | "richtext"
  | "number"
  | "date"
  | "datetime"
  | "boolean"
  | "select"
  | "multiselect"
  | "url"
  | "color"
  | "emoji"
  | "image"
  | "gallery"
  | "relation"
  | "repeater"
  | "section_target";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  labels?: Record<string, string>;
  required?: boolean;
  help?: string;
  width?: "half" | "full";
  collection?: string;
  fields?: FieldDef[];
}

export interface Collection {
  key: string;
  name: string;
  singular: string | null;
  icon: string | null;
  description: string | null;
  fields: FieldDef[];
  sort: number;
  system: boolean;
}

export type Status = "draft" | "published" | "archived";

export interface Item {
  id: string;
  collection: string;
  title: string;
  data: Record<string, any>;
  categories: string[];
  sites: string[];
  status: Status;
  featured: boolean;
  sort: number;
  starts_at: string | null;
  ends_at: string | null;
  created_at?: string;
  updated_at?: string;
  updated_by?: string | null;
}

export interface Site {
  slug: string;
  name: string;
  layout: string;
  url: string | null;
  published: boolean;
  settings: Record<string, any>;
  modules?: string[];
  empreendimento_id?: string | null;
  workspace_id?: string | null;
  updated_at?: string;
}

export type SectionType =
  | "native"
  | "text_image"
  | "cards"
  | "banner"
  | "gallery"
  | "html"
  | "collection";

export interface Section {
  id: string;
  site: string;
  key: string;
  type: SectionType;
  label: string;
  visible: boolean;
  sort: number;
  data: Record<string, any>;
  source: { collection?: string; category?: string; featured?: boolean; limit?: number } | null;
  updated_at?: string;
}

export type CmsRole = "owner" | "editor";

export interface AppUser {
  id: string;
  email: string;
  name: string | null;
  role: CmsRole | null;
  created_at: string;
  last_sign_in_at: string | null;
  confirmed: boolean;
}

export interface MediaFile {
  name: string;
  id?: string;
  created_at?: string;
  updated_at?: string;
  metadata?: { size?: number; mimetype?: string } | null;
  url: string;
  path: string;
}

export const SECTION_TYPES: Record<SectionType, { label: string; desc: string; icon: string }> = {
  native: { label: "Seção do layout", desc: "Seção original da página (textos editáveis)", icon: "🧱" },
  text_image: { label: "Texto e imagem", desc: "Título, texto, imagem lateral e botão", icon: "🖼️" },
  cards: { label: "Cards", desc: "Grade de cards com imagem, título, texto e link", icon: "🗂️" },
  banner: { label: "Banner", desc: "Faixa com imagem de fundo, título e chamada", icon: "🏞️" },
  gallery: { label: "Galeria", desc: "Mosaico de fotos com legendas", icon: "🖼" },
  html: { label: "Texto livre", desc: "Texto com negrito, links e parágrafos", icon: "📝" },
  collection: {
    label: "Lista de coleção",
    desc: "Mostra itens de uma coleção (lojas, eventos…) com filtros",
    icon: "🔗",
  },
};

export const STATUS_LABEL: Record<Status, string> = {
  draft: "Rascunho",
  published: "Publicado",
  archived: "Arquivado",
};

export const slugify = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

import { rewriteInternalStorageUrl } from "@/lib/supabase/storage-url";

/** Resolve caminhos de imagem locais (/cms-sites/...) ou URLs externas (reescrevendo URLs internas de Docker). */
export const imgSrc = (u?: string | null) => {
  if (!u) return "";
  const clean = rewriteInternalStorageUrl(u);
  if (/^https?:|^data:|^blob:/.test(clean)) return clean;
  if (clean.startsWith("/")) return clean;
  return `/${clean.replace(/^\.?\//, "")}`;
};
