import { createHash } from "crypto";
import { resolveActiveAiProvider } from "../ai/global-config";
import { admin } from "../supabase/admin";

export const MAX_DOCS_PER_KNOWLEDGE_BASE = 30;
export const MAX_BASES_PER_AGENT = 5;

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
      .select("max_documentos")
      .eq("id", baseId)
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
    db
      .from("knowledge_documents")
      .select("id", { count: "exact", head: true })
      .eq("knowledge_base_id", baseId)
      .eq("workspace_id", workspaceId),
  ]);

  const max = Math.min(
    MAX_DOCS_PER_KNOWLEDGE_BASE,
    Math.max(1, Number((baseRes.data as { max_documentos?: number } | null)?.max_documentos ?? MAX_DOCS_PER_KNOWLEDGE_BASE)),
  );
  const current = countRes.count ?? 0;

  if (current + incomingDocs > max) {
    return {
      ok: false,
      error: `Limite de governança atingido: esta base já possui ${current}/${max} documentos. Crie outra base ou remova documentos antigos.`,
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
}): Promise<void> {
  if (opts.chunks.length === 0) return;
  const db = admin();

  const rowsWithEmbeds = await Promise.all(
    opts.chunks.map(async (c) => {
      const hash = computeContentHash(c.content);
      let embeddingStr: string | null = opts.existingHashEmbeddings?.get(hash) ?? null;

      if (embeddingStr === undefined || embeddingStr === null) {
        if (!opts.existingHashEmbeddings?.has(hash)) {
          const vec = await generateEmbedding768(c.content);
          if (vec) embeddingStr = `[${vec.join(",")}]`;
        }
      }

      return {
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
    }),
  );

  const { error } = await db.from("knowledge_chunks").insert(rowsWithEmbeds);
  if (error) {
    // Fallback compatível caso as colunas da migration 0017 ainda não existam
    await db.from("knowledge_chunks").insert(
      opts.chunks.map((c) => ({
        workspace_id: opts.workspaceId,
        knowledge_base_id: opts.baseId,
        document_id: opts.documentId,
        content: c.content,
        metadata: c.metadata,
      })),
    );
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
