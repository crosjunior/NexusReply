"use client";

import type { AppUser, CmsRole, Collection, Item, MediaFile, Section, Site } from "./types";

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    throw new Error(json?.error || `Erro HTTP ${res.status}`);
  }
  return json as T;
}

export interface MetaResponse {
  collections: Collection[];
  sites: Site[];
  role: "owner" | "editor" | "viewer";
  isOwner: boolean;
  canWrite: boolean;
  email: string;
}

export interface AdminsResponse {
  admins: Array<{ email: string; name: string | null; role: CmsRole }>;
  users: AppUser[];
  isOwner: boolean;
  me: string;
}

export const cmsApi = {
  meta: () => req<MetaResponse>("/api/cms/meta"),

  collections: () => req<Collection[]>("/api/cms/collections"),
  saveCollection: (c: Partial<Collection> & { key: string }) =>
    req<Collection>("/api/cms/collections", { method: "POST", body: JSON.stringify(c) }),
  deleteCollection: (key: string) =>
    req<{ ok: boolean }>(`/api/cms/collections/${encodeURIComponent(key)}`, { method: "DELETE" }),

  sites: () => req<Site[]>("/api/cms/sites"),
  saveSite: (s: Partial<Site> & { slug: string }) =>
    req<Site>("/api/cms/sites", { method: "POST", body: JSON.stringify(s) }),
  deleteSite: (slug: string) =>
    req<{ ok: boolean }>(`/api/cms/sites/${encodeURIComponent(slug)}`, { method: "DELETE" }),

  sections: (site: string) => req<Section[]>(`/api/cms/sections?site=${encodeURIComponent(site)}`),
  saveSection: (s: Partial<Section>) =>
    req<Section>("/api/cms/sections", { method: "POST", body: JSON.stringify(s) }),
  addSections: (rows: Partial<Section>[]) =>
    req<Section[]>("/api/cms/sections", { method: "POST", body: JSON.stringify(rows) }),
  deleteSection: (id: string) =>
    req<{ ok: boolean }>(`/api/cms/sections/${encodeURIComponent(id)}`, { method: "DELETE" }),
  reorderSections: (rows: { id: string; sort: number }[], site?: string) =>
    req<{ ok: boolean }>("/api/cms/sections", { method: "PATCH", body: JSON.stringify({ rows, site }) }),

  items: (collection: string) => req<Item[]>(`/api/cms/items?collection=${encodeURIComponent(collection)}`),
  item: (id: string) => req<Item>(`/api/cms/items/${encodeURIComponent(id)}`),
  saveItem: (i: Partial<Item>) =>
    req<Item>("/api/cms/items", { method: "POST", body: JSON.stringify(i) }),
  updateItems: (ids: string[], patch: Partial<Item>) =>
    req<{ ok: boolean }>("/api/cms/items", { method: "PATCH", body: JSON.stringify({ ids, patch }) }),
  deleteItems: (ids: string[]) =>
    req<{ ok: boolean }>("/api/cms/items", { method: "DELETE", body: JSON.stringify({ ids }) }),
  counts: () =>
    req<Array<{ id: string; collection: string; status: string; sites: string[] }>>(
      "/api/cms/items?counts=1",
    ),

  audit: (limit = 100) => req<any[]>(`/api/cms/audit?limit=${limit}`),
  adStats: () => req<any[]>("/api/cms/ads/stats"),

  adminsData: () => req<AdminsResponse>("/api/cms/admins"),
  setRole: (email: string, role: CmsRole | null, name?: string) =>
    req<{ ok: boolean }>("/api/cms/admins", {
      method: "POST",
      body: JSON.stringify({ email, role, name: name ?? null }),
    }),

  media: (prefix = "uploads") =>
    req<MediaFile[]>(`/api/cms/media?prefix=${encodeURIComponent(prefix)}`),
  upload: async (file: File, folder = "uploads") => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("folder", folder);
    const res = await req<{ url: string; path: string }>("/api/cms/media", {
      method: "POST",
      body: fd,
    });
    return res.url;
  },
  removeMedia: (paths: string[]) =>
    req<{ ok: boolean }>("/api/cms/media", { method: "DELETE", body: JSON.stringify({ paths }) }),
};
