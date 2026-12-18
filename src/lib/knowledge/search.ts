import { admin } from "../supabase/admin";
import { getSaoPauloDateParts } from "../cms/dates";
import type { KnowledgeSearchResult } from "./types";

/**
 * Verifica se uma base ou documento está vigente na data de referência (`America/Sao_Paulo`).
 * Ignora registros sazonais ou datados cuja `data_fim_vigencia < todayIso` ou `data_inicio_vigencia > todayIso`.
 */
export function isWithinVigencia(
  item: {
    data_inicio_vigencia?: string | null;
    data_fim_vigencia?: string | null;
  },
  todayIso?: string,
): boolean {
  const today = todayIso ?? getSaoPauloDateParts().todayIso;
  const start = item.data_inicio_vigencia ? String(item.data_inicio_vigencia).slice(0, 10) : null;
  const end = item.data_fim_vigencia ? String(item.data_fim_vigencia).slice(0, 10) : null;
  if (end && end < today) return false;
  if (start && start > today) return false;
  return true;
}

/** Mantém apenas bases não arquivadas e dentro da vigência (todas as do workspace quando `baseIds` vem vazio). */
export async function activeKnowledgeBaseIds(
  workspaceId: string,
  baseIds?: string[],
  todayIso?: string,
): Promise<string[]> {
  let q = admin()
    .from("knowledge_bases")
    .select("id, tipo_base, escopo, data_inicio_vigencia, data_fim_vigencia")
    .eq("workspace_id", workspaceId)
    .is("archived_at", null);
  if (baseIds && baseIds.length > 0) q = q.in("id", baseIds);
  const { data, error } = await q;
  if (error) {
    console.warn("[knowledge] falha ao filtrar bases arquivadas/vigentes:", error.message);
    return baseIds ?? [];
  }
  const today = todayIso ?? getSaoPauloDateParts().todayIso;
  return (data ?? [])
    .filter((b) =>
      isWithinVigencia(
        {
          data_inicio_vigencia: (b as { data_inicio_vigencia?: string | null }).data_inicio_vigencia,
          data_fim_vigencia: (b as { data_fim_vigencia?: string | null }).data_fim_vigencia,
        },
        today,
      ),
    )
    .map((b) => b.id as string);
}

const QUERY_STOPWORDS = new Set([
  "a", "as", "o", "os", "um", "uma", "uns", "umas", "de", "da", "do", "das", "dos",
  "em", "no", "na", "nos", "nas", "ao", "aos", "a", "as", "por", "para", "pra", "pro",
  "com", "sem", "e", "ou", "que", "qual", "quais", "onde", "como", "quando", "quanto",
  "fica", "tem", "ter", "tinha", "existe", "existem", "possui", "possuem", "há", "ha",
  "aqui", "ai", "voce", "voces", "vcs", "vc", "meu", "minha", "seus", "suas", "nosso",
  "nossa", "nossos", "nossas", "sobre", "gostaria", "saber", "quero", "preciso",
  "favor", "por", "loja", "lojas", "shopping", "unidade", "unidades", "algum", "alguma",
  "alguem", "ola", "oi", "bom", "dia", "boa", "tarde", "noite", "tudo", "bem",
]);

function normalizeForKnowledge(input: string): string {
  return (input || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildStopwordSet(extraStopwords?: Iterable<string>): Set<string> {
  if (!extraStopwords) return QUERY_STOPWORDS;
  const merged = new Set(QUERY_STOPWORDS);
  for (const raw of extraStopwords) {
    const norm = normalizeForKnowledge(raw);
    if (norm) {
      for (const token of norm.split(" ")) {
        if (token) merged.add(token);
      }
    }
  }
  return merged;
}

/**
 * Carrega stopwords extras opcionais configuradas em `workspaces.settings.knowledge_stopwords`.
 */
async function loadWorkspaceExtraStopwords(workspaceId: string): Promise<string[]> {
  try {
    const { data } = await admin()
      .from("workspaces")
      .select("settings")
      .eq("id", workspaceId)
      .maybeSingle();
    const settings = (data?.settings ?? null) as { knowledge_stopwords?: unknown } | null;
    if (Array.isArray(settings?.knowledge_stopwords)) {
      return settings.knowledge_stopwords.filter((s): s is string => typeof s === "string" && s.trim().length > 0);
    }
  } catch {
    // Fallback silencioso: usa apenas stopwords padrão
  }
  return [];
}

/**
 * Extrai a frase limpa (sem stopwords nas extremidades, preservando conectivos internos
 * como "luz da lua") e os termos relevantes (>= 3 caracteres) para busca lexical.
 * Aceita stopwords extras opcionais por workspace.
 */
export function extractKnowledgeSearchTerms(
  query: string,
  extraStopwords?: Iterable<string>,
): { phrase: string; terms: string[] } {
  const norm = normalizeForKnowledge(query);
  if (!norm) return { phrase: "", terms: [] };

  const stopwords = buildStopwordSet(extraStopwords);
  const rawTokens = norm.split(" ").filter(Boolean);
  let start = 0;
  let end = rawTokens.length - 1;
  while (start <= end && stopwords.has(rawTokens[start])) start++;
  while (end >= start && stopwords.has(rawTokens[end])) end--;

  const phraseTokens = start <= end ? rawTokens.slice(start, end + 1) : [];
  const phrase = phraseTokens.join(" ");

  const terms = Array.from(
    new Set(
      rawTokens.filter((t) => t.length >= 3 && !stopwords.has(t)),
    ),
  ).slice(0, 6);

  return { phrase, terms };
}

/**
 * Calcula pontuação lexical combinando o rank original com correspondência exata de frase
 * e cobertura de termos distintos no chunk.
 */
export function rankKnowledgeChunk(
  content: string,
  query: string,
  baseRank = 0,
  extraStopwords?: Iterable<string>,
): number {
  const normContent = normalizeForKnowledge(content);
  if (!normContent) return baseRank;

  const { phrase, terms } = extractKnowledgeSearchTerms(query, extraStopwords);
  let score = baseRank;

  if (phrase.length >= 4 && normContent.includes(phrase)) {
    score += 10;
  }

  let matchedTerms = 0;
  for (const t of terms) {
    if (normContent.includes(t)) {
      matchedTerms++;
      score += 3;
    }
  }

  if (terms.length >= 2 && matchedTerms === terms.length) {
    score += 4;
  }

  return score;
}

/**
 * Busca híbrida nas bases de conhecimento com priorização por relevância (frase exata +
 * cobertura de termos) e recência em empates.
 */
export async function searchKnowledge(
  workspaceId: string,
  query: string,
  requestedBaseIds?: string[],
  limit = 6,
  extraStopwords?: Iterable<string>,
): Promise<KnowledgeSearchResult[]> {
  const clean = query.trim();
  if (!clean) return [];

  const baseIds = await activeKnowledgeBaseIds(workspaceId, requestedBaseIds);
  if (baseIds.length === 0) return [];

  const db = admin();
  const collected = new Map<string, KnowledgeSearchResult>();
  const resolvedExtraStopwords = extraStopwords ?? (await loadWorkspaceExtraStopwords(workspaceId));
  const { phrase, terms } = extractKnowledgeSearchTerms(clean, resolvedExtraStopwords);

  // 1. Busca textual via RPC (tsvector em português)
  try {
    const rpcQuery = phrase.length >= 4 ? phrase : clean;
    const { data, error } = await db.rpc("search_knowledge", {
      p_workspace_id: workspaceId,
      p_query: rpcQuery,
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

  // 2A. Busca prioritária por frase limpa (ex.: "luz da lua")
  if (phrase.length >= 4) {
    const { data: phraseRows } = await db
      .from("knowledge_chunks")
      .select("id, document_id, knowledge_base_id, content, metadata")
      .eq("workspace_id", workspaceId)
      .in("knowledge_base_id", baseIds)
      .ilike("content", `%${phrase}%`)
      .limit(Math.max(limit, 8));

    for (const row of phraseRows ?? []) {
      const existing = collected.get(row.id);
      if (!existing) {
        collected.set(row.id, {
          chunk_id: row.id,
          document_id: row.document_id,
          knowledge_base_id: row.knowledge_base_id,
          content: row.content,
          metadata: (row.metadata ?? {}) as Record<string, unknown>,
          rank: 5,
        });
      } else {
        existing.rank = Math.max(existing.rank ?? 0, 5);
      }
    }
  }

  // 2B. Complementa com ilike por termos relevantes (sem stopwords)
  if (collected.size < limit * 2) {
    let q = db
      .from("knowledge_chunks")
      .select("id, document_id, knowledge_base_id, content, metadata")
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: false })
      .limit(Math.max(limit * 2, 12));

    if (terms.length > 0) {
      q = q.or(terms.map((w) => `content.ilike.%${w}%`).join(","));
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
  const todayIso = getSaoPauloDateParts().todayIso;
  const asksPhoto = /\b(foto|fotos|imagem|imagens|plantas?|fachada|perspectiva|mostrar|ver)\b/i.test(clean);
  {
    let recentDocsQ = db
      .from("knowledge_documents")
      .select("id, data_inicio_vigencia, data_fim_vigencia")
      .eq("workspace_id", workspaceId)
      .eq("status", "ready")
      .order("updated_at", { ascending: false })
      .limit(asksPhoto ? 8 : 3);
    recentDocsQ = recentDocsQ.in("knowledge_base_id", baseIds);
    if (asksPhoto) recentDocsQ = recentDocsQ.eq("source_type", "image");

    const { data: recentDocs } = await recentDocsQ;
    const recentDocIds = (recentDocs ?? [])
      .filter((d) =>
        isWithinVigencia(
          {
            data_inicio_vigencia: (d as { data_inicio_vigencia?: string | null }).data_inicio_vigencia,
            data_fim_vigencia: (d as { data_fim_vigencia?: string | null }).data_fim_vigencia,
          },
          todayIso,
        ),
      )
      .map((d) => d.id);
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

  let results = Array.from(collected.values());
  if (results.length === 0) return [];

  // 4. Enriquece com updated_at, source_type e file_url do documento e aplica filtro de vigência
  const docIds = Array.from(new Set(results.map((r) => r.document_id)));
  const { data: docsMeta } = await db
    .from("knowledge_documents")
    .select("id, title, source_type, file_url, updated_at, data_inicio_vigencia, data_fim_vigencia")
    .in("id", docIds);

  const expiredDocIds = new Set<string>();
  const metaMap = new Map(
    (docsMeta ?? []).map((d) => {
      if (
        !isWithinVigencia(
          {
            data_inicio_vigencia: (d as { data_inicio_vigencia?: string | null }).data_inicio_vigencia,
            data_fim_vigencia: (d as { data_fim_vigencia?: string | null }).data_fim_vigencia,
          },
          todayIso,
        )
      ) {
        expiredDocIds.add(d.id as string);
      }
      return [
        d.id,
        {
          title: d.title as string,
          source_type: d.source_type as string,
          file_url: d.file_url as string | null,
          updated_at: d.updated_at as string,
        },
      ] as const;
    }),
  );

  if (expiredDocIds.size > 0) {
    results = results.filter((r) => !expiredDocIds.has(r.document_id));
    if (results.length === 0) return [];
  }

  for (const r of results) {
    const m = metaMap.get(r.document_id);
    if (m) {
      r.doc_updated_at = m.updated_at;
      r.source_type = m.source_type;
      r.file_url = m.file_url;
      if (!r.metadata?.title) r.metadata = { ...r.metadata, title: m.title };
    }
  }

  // Ordena priorizando relevância lexical/frase e desempatando por recência
  results.sort((a, b) => {
    const scoreA = rankKnowledgeChunk(a.content, clean, a.rank ?? 0, resolvedExtraStopwords);
    const scoreB = rankKnowledgeChunk(b.content, clean, b.rank ?? 0, resolvedExtraStopwords);
    if (Math.abs(scoreB - scoreA) >= 1) return scoreB - scoreA;
    const ta = a.doc_updated_at ? new Date(a.doc_updated_at).getTime() : 0;
    const tb = b.doc_updated_at ? new Date(b.doc_updated_at).getTime() : 0;
    return tb - ta;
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

  const todayIso = getSaoPauloDateParts().todayIso;
  const { data } = await admin()
    .from("knowledge_documents")
    .select("id, title, file_url, content_json, data_inicio_vigencia, data_fim_vigencia")
    .eq("workspace_id", workspaceId)
    .eq("source_type", "image")
    .eq("status", "ready")
    .in("knowledge_base_id", baseIds)
    .not("file_url", "is", null)
    .order("updated_at", { ascending: false })
    .limit(limit);

  return (data ?? [])
    .filter((d) =>
      isWithinVigencia(
        {
          data_inicio_vigencia: (d as { data_inicio_vigencia?: string | null }).data_inicio_vigencia,
          data_fim_vigencia: (d as { data_fim_vigencia?: string | null }).data_fim_vigencia,
        },
        todayIso,
      ),
    )
    .map((d) => {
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
