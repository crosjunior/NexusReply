import { admin } from "../supabase/admin";
import type { KnowledgeSearchResult } from "./types";

/** Mantém apenas bases não arquivadas (todas as do workspace quando `baseIds` vem vazio). */
export async function activeKnowledgeBaseIds(workspaceId: string, baseIds?: string[]): Promise<string[]> {
  let q = admin().from("knowledge_bases").select("id").eq("workspace_id", workspaceId).is("archived_at", null);
  if (baseIds && baseIds.length > 0) q = q.in("id", baseIds);
  const { data, error } = await q;
  if (error) {
    console.warn("[knowledge] falha ao filtrar bases arquivadas:", error.message);
    return baseIds ?? [];
  }
  return (data ?? []).map((b) => b.id as string);
}

/**
 * Busca híbrida nas bases de conhecimento com priorização por recência dos documentos
 * e suporte a busca por título e imagens anexadas.
 */
export async function searchKnowledge(
  workspaceId: string,
  query: string,
  requestedBaseIds?: string[],
  limit = 6,
): Promise<KnowledgeSearchResult[]> {
  const clean = query.trim();
  if (!clean) return [];

  const baseIds = await activeKnowledgeBaseIds(workspaceId, requestedBaseIds);
  if (baseIds.length === 0) return [];

  const db = admin();
  const collected = new Map<string, KnowledgeSearchResult>();

  // 1. Busca textual via RPC (tsvector em português)
  try {
    const { data, error } = await db.rpc("search_knowledge", {
      p_workspace_id: workspaceId,
      p_query: clean,
      p_base_ids: baseIds,
      p_limit: Math.max(limit * 2, 10),
    });

    if (!error && Array.isArray(data)) {
      for (const row of data as KnowledgeSearchResult[]) {
        collected.set(row.chunk_id, row);
      }
    }
  } catch (err) {
    console.warn("[searchKnowledge] RPC search_knowledge falhou, usando fallback ilike:", err);
  }

  // 2. Complementa com ilike por palavras-chave (inclusive quando RPC retorna poucos resultados)
  const words = clean
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((w) => w.length >= 3)
    .slice(0, 5);

  if (collected.size < limit) {
    let q = db
      .from("knowledge_chunks")
      .select("id, document_id, knowledge_base_id, content, metadata")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(Math.max(limit * 2, 10));

    if (words.length > 0) {
      q = q.or(words.map((w) => `content.ilike.%${w}%`).join(","));
    } else {
      q = q.ilike("content", `%${clean}%`);
    }
    q = q.in("knowledge_base_id", baseIds);

    const { data: fallback } = await q;
    for (const row of fallback ?? []) {
      if (!collected.has(row.id)) {
        collected.set(row.id, {
          chunk_id: row.id,
          document_id: row.document_id,
          knowledge_base_id: row.knowledge_base_id,
          content: row.content,
          metadata: (row.metadata ?? {}) as Record<string, unknown>,
          rank: 0.5,
        });
      }
    }
  }

  // 3. Inclui documentos atualizados recentemente (ex.: notas/correções recentes) e imagens se o usuário pedir fotos
  const asksPhoto = /\b(foto|fotos|imagem|imagens|plantas?|fachada|perspectiva|mostrar|ver)\b/i.test(clean);
  {
    let recentDocsQ = db
      .from("knowledge_documents")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("status", "ready")
      .order("updated_at", { ascending: false })
      .limit(asksPhoto ? 8 : 3);
    recentDocsQ = recentDocsQ.in("knowledge_base_id", baseIds);
    if (asksPhoto) recentDocsQ = recentDocsQ.eq("source_type", "image");

    const { data: recentDocs } = await recentDocsQ;
    const recentDocIds = (recentDocs ?? []).map((d) => d.id);
    if (recentDocIds.length > 0) {
      const { data: recentChunks } = await db
        .from("knowledge_chunks")
        .select("id, document_id, knowledge_base_id, content, metadata")
        .in("document_id", recentDocIds)
        .limit(asksPhoto ? 8 : 4);

      for (const row of recentChunks ?? []) {
        if (!collected.has(row.id)) {
          collected.set(row.id, {
            chunk_id: row.id,
            document_id: row.document_id,
            knowledge_base_id: row.knowledge_base_id,
            content: row.content,
            metadata: (row.metadata ?? {}) as Record<string, unknown>,
            rank: asksPhoto ? 1.2 : 0.4,
          });
        }
      }
    }
  }

  const results = Array.from(collected.values());
  if (results.length === 0) return [];

  // 4. Enriquece com updated_at, source_type e file_url do documento para priorizar informações mais recentes
  const docIds = Array.from(new Set(results.map((r) => r.document_id)));
  const { data: docsMeta } = await db
    .from("knowledge_documents")
    .select("id, title, source_type, file_url, updated_at")
    .in("id", docIds);

  const metaMap = new Map(
    (docsMeta ?? []).map((d) => [
      d.id,
      {
        title: d.title as string,
        source_type: d.source_type as string,
        file_url: d.file_url as string | null,
        updated_at: d.updated_at as string,
      },
    ]),
  );

  for (const r of results) {
    const m = metaMap.get(r.document_id);
    if (m) {
      r.doc_updated_at = m.updated_at;
      r.source_type = m.source_type;
      r.file_url = m.file_url;
      if (!r.metadata?.title) r.metadata = { ...r.metadata, title: m.title };
    }
  }

  // Ordena priorizando documentos mais recentes + relevância
  results.sort((a, b) => {
    const ta = a.doc_updated_at ? new Date(a.doc_updated_at).getTime() : 0;
    const tb = b.doc_updated_at ? new Date(b.doc_updated_at).getTime() : 0;
    const dayDiff = (tb - ta) / 86_400_000;
    if (Math.abs(dayDiff) >= 1) return tb - ta;
    return (b.rank ?? 0) - (a.rank ?? 0);
  });

  return results.slice(0, limit);
}

/** Busca todas as imagens disponíveis nas bases de conhecimento do agente. */
export async function listKnowledgeImages(
  workspaceId: string,
  requestedBaseIds?: string[],
  limit = 6,
): Promise<Array<{ id: string; title: string; url: string; description: string }>> {
  const baseIds = await activeKnowledgeBaseIds(workspaceId, requestedBaseIds);
  if (baseIds.length === 0) return [];

  const { data } = await admin()
    .from("knowledge_documents")
    .select("id, title, file_url, content_json")
    .eq("workspace_id", workspaceId)
    .eq("source_type", "image")
    .eq("status", "ready")
    .in("knowledge_base_id", baseIds)
    .not("file_url", "is", null)
    .order("updated_at", { ascending: false })
    .limit(limit);

  return (data ?? []).map((d) => {
    const cj = (d.content_json ?? {}) as { fullText?: string; sections?: Array<{ content?: string }> };
    const desc = cj.fullText || cj.sections?.[0]?.content || d.title;
    return {
      id: d.id as string,
      title: d.title as string,
      url: d.file_url as string,
      description: String(desc).slice(0, 300),
    };
  });
}
