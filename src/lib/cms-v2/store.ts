"use client";

import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import { toTenantHref } from "@/lib/company/slug";
import { cmsApi } from "./api-client";
import type { Collection, Site } from "./types";

export interface CmsMetaState {
  collections: Collection[];
  sites: Site[];
  loaded: boolean;
  error: string | null;
  current: string;
  role: "owner" | "editor" | "viewer";
  isOwner: boolean;
  canWrite: boolean;
  email: string;
}

const KEY = "gm-cms-empreendimento";

const INITIAL_STATE: CmsMetaState = {
  collections: [],
  sites: [],
  loaded: false,
  error: null,
  current: "",
  role: "editor",
  isOwner: false,
  canWrite: true,
  email: "",
};

let state: CmsMetaState = { ...INITIAL_STATE };
let hydratedFromStorage = false;
const subs = new Set<() => void>();
const set = (p: Partial<CmsMetaState>) => {
  state = { ...state, ...p };
  subs.forEach((f) => f());
};

let loading: Promise<void> | null = null;

export const reloadMeta = () => {
  loading = cmsApi
    .meta()
    .then((m) =>
      set({
        collections: m.collections,
        sites: m.sites,
        role: m.role,
        isOwner: m.isOwner,
        canWrite: m.canWrite,
        email: m.email,
        loaded: true,
        error: null,
      }),
    )
    .catch((e) => set({ error: e instanceof Error ? e.message : String(e), loaded: true }));
  return loading;
};

/** Empreendimento escolhido no seletor do topo ("" = todos). */
export const setCurrent = (slug: string) => {
  try {
    localStorage.setItem(KEY, slug);
  } catch {
    // sem armazenamento
  }
  set({ current: slug });
};

/** Coleções usadas por uma página. Sem "modules" considera todas. */
export const siteModules = (site: Site | undefined, collections: Collection[]) =>
  site && site.modules && site.modules.length ? site.modules : collections.map((c) => c.key);

/** Páginas que usam a coleção (para escolher onde um item aparece). */
export const sitesFor = (sites: Site[], collection: string) =>
  sites.filter((s) => !s.modules || !s.modules.length || s.modules.includes(collection));

export function useMeta() {
  const s = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
    () => INITIAL_STATE,
  );
  useEffect(() => {
    if (!hydratedFromStorage) {
      hydratedFromStorage = true;
      try {
        const saved = localStorage.getItem(KEY) || "";
        if (saved && saved !== state.current) set({ current: saved });
      } catch {
        // noop
      }
    }
    if (!loading) reloadMeta();
  }, []);
  return s;
}

// Notificações (toasts)
type Toast = { id: number; text: string; kind: "ok" | "error" };
const EMPTY_TOASTS: Toast[] = [];
let toasts: Toast[] = [];
const tsubs = new Set<() => void>();

export const toast = (text: string, kind: Toast["kind"] = "ok") => {
  const t = { id: Date.now() + Math.random(), text, kind };
  toasts = [...toasts, t];
  tsubs.forEach((f) => f());
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    tsubs.forEach((f) => f());
  }, 4200);
};

export const useToasts = () =>
  useSyncExternalStore(
    (f) => {
      tsubs.add(f);
      return () => tsubs.delete(f);
    },
    () => toasts,
    () => EMPTY_TOASTS,
  );

// Contexto de roteamento tenant-aware (/app/cms/... vs /<slug>/cms/...)
const CmsTenantContext = createContext<string | null>(null);
export const CmsTenantProvider = CmsTenantContext.Provider;

export function useCmsTenantSlug(): string | null {
  return useContext(CmsTenantContext);
}

/** Constrói href completo dentro do CMS respeitando o prefixo de tenant (/<slug>/cms/...). */
export function useCmsHref() {
  const activeSlug = useCmsTenantSlug();
  return (subPath = "") => {
    const normalized = !subPath || subPath === "/" ? "" : subPath.startsWith("/") ? subPath : `/${subPath}`;
    return toTenantHref(`/app/cms${normalized}`, activeSlug);
  };
}
