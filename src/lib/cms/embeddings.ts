import { createHash } from "crypto";
import { resolveActiveAiProvider } from "../ai/global-config";
import { admin } from "../supabase/admin";
import { knowledgeLimitMessage } from "../knowledge/limits";

export const MAX_DOCS_PER_KNOWLEDGE_BASE = 30;
export const MAX_BASES_PER_AGENT = 5;
const EMBEDDING_CONCURRENCY = 5;
const MAX_SYNC_EMBEDDINGS_PER_BATCH = 30;
const SYNC_EMBEDDING_BUDGET_MS = 4000;
const DB_INSERT_BATCH_SIZE = 100;

export function computeContentHash(text: string): string {
  return createHash("sha256").update(text.trim()).digest("hex");
}

/**
 * Gera vetor de 768 dimensões para busca híbrida quando Gemini ou OpenAI estiver configurado.
 * Retorna `null` silenciosamente caso não haja chave ou ocorra falha de rede (nunca bloqueia ingestão).
 */
export async function generateEmbedding768(text: string): Promise<number[] | null> {
  const clean = text.trim().slice(0, 6000);
  if (!clean) return null;

  try {
    const active = await resolveActiveAiProvider();
    const geminiKey =
      active?.provider === "gemini"
        ? active.apiKey
        : process.env.GEMINI_API_KEY?.trim();

    if (geminiKey) {
      const base =
        active?.provider === "gemini" && active.baseUrl
          ? active.baseUrl.replace(/\/+$/, "")
          : "https://generativelanguage.googleapis.com/v1beta";
      const res = await fetch(
        `${base}/models/text-embedding-004:embedContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "models/text-embedding-004",
            content: { parts: [{ text: clean }] },
            outputDimensionality: 768,
          }),
          signal: AbortSignal.timeout(6000),
        },
      );
      if (res.ok) {
        const json = (await res.json()) as { embedding?: { values?: number[] } };
        const vals = json?.embedding?.values;
        if (Array.isArray(vals) && vals.length === 768) return vals;
      }
    }

    const openaiKey =
      active?.provider === "openai"
        ? active.apiKey
        : process.env.OPENAI_API_KEY?.trim();

    if (openaiKey) {
      const base =
        active?.provider === "openai" && active.baseUrl
          ? active.baseUrl.replace(/\/+$/, "")
          : "https://api.openai.com/v1";
      const res = await fetch(`${base}/embeddings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: "text-embedding-3-small",
          input: clean,
          dimensions: 768,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
        const vals = json?.data?.[0]?.embedding;
        if (Array.isArray(vals) && vals.length === 768) return vals;
      }
    }
  } catch {
    // Fallback silencioso para busca lexical (tsvector + ilike)
  }

  return null;
}

export async function assertKnowledgeBaseCapacity(
  workspaceId: string,
  baseId: string,
  incomingDocs = 1,
): Promise<{ ok: true; current: number; max: number } | { ok: false; error: string }> {
  const db = admin();
  const [baseRes, countRes] = await Promise.all([
    db
      .from("knowledge_bases")
      .select("max_documentos, archived_at")
      .eq("id", baseId)
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
    db
      .from("knowledge_documents")
      .select("id", { count: "exact", head: true })
      .eq("knowledge_base_id", baseId)
      .eq("workspace_id", workspaceId),
  ]);

  if (!baseRes.data) {
    return { ok: false, error: "Base de conhecimento não encontrada." };
  }
  if (baseRes.data.archived_at) {
    return { ok: false, error: "Esta base está arquivada. Restaure-a para adicionar fontes." };
  }

  const max = Math.min(
    MAX_DOCS_PER_KNOWLEDGE_BASE,
    Math.max(1, Number((baseRes.data as { max_documentos?: number } | null)?.max_documentos ?? MAX_DOCS_PER_KNOWLEDGE_BASE)),
  );
  const current = countRes.count ?? 0;

  if (current + incomingDocs > max) {
    return {
      ok: false,
      error: knowledgeLimitMessage(current, max),
    };
  }
  return { ok: true, current, max };
}

/**
 * Grava chunks na base calculando embeddings somente quando `hash_conteudo` mudar,
 * com fallback gracioso caso a migration 0017 ainda não tenha sido aplicada.
 */
export async function insertKnowledgeChunksOptimized(opts: {
  workspaceId: string;
  baseId: string;
  documentId: string;
  chunks: Array<{ content: string; metadata: Record<string, unknown> }>;
  existingHashEmbeddings?: Map<string, string | null>;
  perguntasTipicas?: string[];
  tags?: string[];
  skipEmbeddings?: boolean;
}): Promise<void> {
  if (opts.chunks.length === 0) return;
  const db = admin();

  const shouldGenerateEmbeds =
    !opts.skipEmbeddings && opts.chunks.length <= MAX_SYNC_EMBEDDINGS_PER_BATCH * 4;
  const deadline = Date.now() + SYNC_EMBEDDING_BUDGET_MS;
  let embedsGenerated = 0;

  const rowsWithEmbeds: Array<Record<string, unknown>> = new Array(opts.chunks.length);
  let cursor = 0;

  const workerCount = Math.min(EMBEDDING_CONCURRENCY, opts.chunks.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < opts.chunks.length) {
        const idx = cursor++;
        const c = opts.chunks[idx];
        const hash = computeContentHash(c.content);
        let embeddingStr: string | null = opts.existingHashEmbeddings?.get(hash) ?? null;

        if (
          embeddingStr === null &&
          shouldGenerateEmbeds &&
          !opts.existingHashEmbeddings?.has(hash) &&
          embedsGenerated < MAX_SYNC_EMBEDDINGS_PER_BATCH &&
          Date.now() < deadline
        ) {
          embedsGenerated++;
          const vec = await generateEmbedding768(c.content);
          if (vec) embeddingStr = `[${vec.join(",")}]`;
        }

        rowsWithEmbeds[idx] = {
          workspace_id: opts.workspaceId,
          knowledge_base_id: opts.baseId,
          document_id: opts.documentId,
          content: c.content,
          metadata: c.metadata,
          hash_conteudo: hash,
          perguntas_tipicas: opts.perguntasTipicas ?? [],
          tags: opts.tags ?? [],
          ...(embeddingStr ? { embedding: embeddingStr } : {}),
        };
      }
    }),
  );

  let fallbackFrom = -1;
  for (let i = 0; i < rowsWithEmbeds.length; i += DB_INSERT_BATCH_SIZE) {
    const batch = rowsWithEmbeds.slice(i, i + DB_INSERT_BATCH_SIZE);
    const { error } = await db.from("knowledge_chunks").insert(batch);
    if (error) {
      fallbackFrom = i;
      break;
    }
  }

  if (fallbackFrom >= 0) {
    // Fallback compatível caso as colunas da migration 0017 ainda não existam
    for (let i = fallbackFrom; i < opts.chunks.length; i += DB_INSERT_BATCH_SIZE) {
      const fallbackBatch = opts.chunks.slice(i, i + DB_INSERT_BATCH_SIZE).map((c) => ({
        workspace_id: opts.workspaceId,
        knowledge_base_id: opts.baseId,
        document_id: opts.documentId,
        content: c.content,
        metadata: c.metadata,
      }));
      const { error } = await db.from("knowledge_chunks").insert(fallbackBatch);
      if (error) throw new Error(`Falha ao gravar trechos da base: ${error.message}`);
    }
  }
}

export async function loadExistingChunkHashesForDocument(
  documentId: string,
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  try {
    const { data, error } = await admin()
      .from("knowledge_chunks")
      .select("hash_conteudo, embedding")
      .eq("document_id", documentId);
    if (error || !data) return map;
    for (const row of data) {
      if (row.hash_conteudo) {
        map.set(String(row.hash_conteudo), (row.embedding as string | null) ?? null);
      }
    }
  } catch {
    // coluna ainda não existe
  }
  return map;
}
