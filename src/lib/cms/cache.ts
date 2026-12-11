import { admin } from "../supabase/admin";
import type {
  DiretorioItemRow,
  EmpreendimentoRow,
  LpBannerRow,
  LpBlocoRow,
} from "./types";

export const EMPREENDIMENTO_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutos

export interface KnowledgeBaseMeta {
  id: string;
  workspace_id: string;
  name: string;
  category: string;
  escopo: string;
  empreendimento_id: string | null;
  max_documentos: number;
}

export interface EmpreendimentoCachedBundle {
  empreendimento: EmpreendimentoRow;
  banners: LpBannerRow[];
  blocos: LpBlocoRow[];
  diretorio: DiretorioItemRow[];
  knowledgeBases: KnowledgeBaseMeta[];
  cacheVersion: number;
  cachedAt: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const g = globalThis as unknown as {
  __nxCmsEmpCache?: Map<string, CacheEntry<EmpreendimentoCachedBundle>>;
  __nxCmsWsUnitsCache?: Map<string, CacheEntry<EmpreendimentoRow[]>>;
};

const empCache = (g.__nxCmsEmpCache ??= new Map());
const wsUnitsCache = (g.__nxCmsWsUnitsCache ??= new Map());

export function clearCmsMemoryCaches() {
  empCache.clear();
  wsUnitsCache.clear();
}

export async function getCachedWorkspaceUnits(workspaceId: string): Promise<EmpreendimentoRow[]> {
  const hit = wsUnitsCache.get(workspaceId);
  if (hit && Date.now() < hit.expiresAt) {
    return hit.value;
  }

  try {
    const { data, error } = await admin()
      .from("empreendimentos")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("ativo", true)
      .order("ordem", { ascending: true })
      .order("nome", { ascending: true });

    if (error) return [];
    const rows = (data ?? []) as EmpreendimentoRow[];
    wsUnitsCache.set(workspaceId, {
      value: rows,
      expiresAt: Date.now() + EMPREENDIMENTO_CACHE_TTL_MS,
    });
    return rows;
  } catch {
    return [];
  }
}

export async function getCachedEmpreendimentoBundle(
  empreendimentoId: string,
): Promise<{ bundle: EmpreendimentoCachedBundle | null; cacheHit: boolean }> {
  const db = admin();
  const hit = empCache.get(empreendimentoId);

  if (hit && Date.now() < hit.expiresAt) {
    // Validação ultra-rápida da versão cross-processo (app ↔ worker)
    const { data: verRow } = await db
      .from("empreendimentos")
      .select("cache_version, ativo")
      .eq("id", empreendimentoId)
      .maybeSingle();

    if (
      verRow &&
      verRow.ativo !== false &&
      Number(verRow.cache_version ?? 0) === hit.value.cacheVersion
    ) {
      return { bundle: hit.value, cacheHit: true };
    }
    empCache.delete(empreendimentoId);
  }

  const { data: emp, error: empErr } = await db
    .from("empreendimentos")
    .select("*")
    .eq("id", empreendimentoId)
    .maybeSingle();

  if (empErr || !emp || !emp.ativo) {
    return { bundle: null, cacheHit: false };
  }

  const empRow = emp as EmpreendimentoRow;
  const [bannersRes, blocosRes, dirRes, kbRes] = await Promise.all([
    db
      .from("lp_banners_carrossel")
      .select("*")
      .eq("empreendimento_id", empreendimentoId)
      .eq("ativo", true)
      .order("ordem", { ascending: true }),
    db
      .from("lp_blocos_conteudo")
      .select("*")
      .eq("empreendimento_id", empreendimentoId)
      .eq("ativo", true)
      .order("ordem", { ascending: true }),
    db
      .from("diretorio_itens")
      .select("*")
      .eq("empreendimento_id", empreendimentoId)
      .eq("ativo", true)
      .order("nome", { ascending: true }),
    db
      .from("knowledge_bases")
      .select("id, workspace_id, name, category, escopo, empreendimento_id, max_documentos")
      .eq("workspace_id", empRow.workspace_id),
  ]);

  const bundle: EmpreendimentoCachedBundle = {
    empreendimento: empRow,
    banners: (bannersRes.data ?? []) as LpBannerRow[],
    blocos: (blocosRes.data ?? []) as LpBlocoRow[],
    diretorio: (dirRes.data ?? []) as DiretorioItemRow[],
    knowledgeBases: (kbRes.data ?? []) as KnowledgeBaseMeta[],
    cacheVersion: Number(empRow.cache_version ?? 0),
    cachedAt: Date.now(),
  };

  empCache.set(empreendimentoId, {
    value: bundle,
    expiresAt: Date.now() + EMPREENDIMENTO_CACHE_TTL_MS,
  });

  return { bundle, cacheHit: false };
}

/**
 * Invalida imediatamente o cache em memória do empreendimento e incrementa `cache_version` no banco
 * para que outros processos (app ↔ worker) descartem suas cópias em cache.
 */
export async function invalidarCacheEmpreendimento(
  empreendimentoId: string,
  workspaceId?: string,
): Promise<void> {
  empCache.delete(empreendimentoId);
  if (workspaceId) {
    wsUnitsCache.delete(workspaceId);
  } else {
    wsUnitsCache.clear();
  }

  try {
    // O trigger trg_empreendimentos_touch incrementa cache_version automaticamente no UPDATE
    await admin()
      .from("empreendimentos")
      .update({ atualizado_em: new Date().toISOString() })
      .eq("id", empreendimentoId);
  } catch (err) {
    console.warn("[cms/cache] falha ao incrementar cache_version:", err);
  }
}
