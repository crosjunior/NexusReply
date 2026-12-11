"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
import { parseAndChunkContent } from "@/lib/knowledge/parser";
import { crawlWebsiteRecursive } from "@/lib/knowledge/web-crawler";
import type { DocumentSourceType } from "@/lib/knowledge/types";
import {
  assertKnowledgeBaseCapacity,
  insertKnowledgeChunksOptimized,
  loadExistingChunkHashesForDocument,
} from "@/lib/cms/embeddings";
import type { KnowledgeEscopo } from "@/lib/cms/types";

export async function createKnowledgeBase(formData: FormData): Promise<void> {
  const { workspaceId } = await requireSession();
  const name = String(formData.get("name") ?? "").trim();
  const category = String(formData.get("category") ?? "Geral").trim() || "Geral";
  const description = String(formData.get("description") ?? "").trim() || null;
  const objective = String(formData.get("objective") ?? "").trim() || null;

  if (!name) return;

  const db = admin();
  const { data, error } = await db
    .from("knowledge_bases")
    .insert({
      workspace_id: workspaceId,
      name,
      category,
      description,
      objective,
    })
    .select("id")
    .single();

  if (error) {
    console.error("Erro ao criar base:", error.message);
    return;
  }
  revalidatePath("/app/knowledge");
  if (data?.id) {
    redirect(`/app/knowledge/${data.id}`);
  }
}

export async function addDocumentToKnowledgeBase(formData: FormData): Promise<void> {
  const { workspaceId } = await requireSession();
  const baseId = String(formData.get("baseId") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const sourceType = (String(formData.get("sourceType") ?? "txt").trim()) as DocumentSourceType;
  const content = String(formData.get("content") ?? "").trim();
  const url = String(formData.get("url") ?? "").trim() || null;

  if (!baseId || !title) return;

  let textToParse = content;

  // Se for URL de site ou documento web, tenta buscar o conteúdo HTML / texto
  if (sourceType === "url" && url) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "NexusReply-Crawler/1.0" }, signal: AbortSignal.timeout(8000) });
      const html = await res.text();
      // Remove tags HTML simples e scripts
      textToParse = html
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
        .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    } catch (err) {
      console.error("Falha ao acessar URL:", err);
      return;
    }
  }

  if (!textToParse) return;

  // Converte em JSON estruturado e fragmenta em chunks
  const parsed = parseAndChunkContent(title, sourceType, textToParse, { url });
  const db = admin();

  const cap = await assertKnowledgeBaseCapacity(workspaceId, baseId, 1);
  if (!cap.ok) {
    console.warn("[knowledge]", cap.error);
    return;
  }

  // 1. Grava o documento com JSON estruturado
  const { data: doc, error: docErr } = await db
    .from("knowledge_documents")
    .insert({
      workspace_id: workspaceId,
      knowledge_base_id: baseId,
      title,
      source_type: sourceType,
      file_url: url,
      file_size: textToParse.length,
      content_json: parsed.contentJson,
      chunks_count: parsed.chunks.length,
      status: "ready",
    })
    .select("id")
    .single();

  if (docErr || !doc) {
    console.error("Erro ao gravar documento:", docErr?.message);
    return;
  }

  // 2. Grava os chunks com geração de embedding somente para hashes inéditos
  await insertKnowledgeChunksOptimized({
    workspaceId,
    baseId,
    documentId: doc.id,
    chunks: parsed.chunks,
  });

  revalidatePath(`/app/knowledge/${baseId}`);
  revalidatePath("/app/knowledge");
}

export async function addBatchDocumentsAction(data: {
  baseId: string;
  items: Array<{
    title: string;
    sourceType: DocumentSourceType;
    content?: string;
    url?: string;
    fileSize?: number;
  }>;
}): Promise<{ ok: boolean; count: number; error?: string }> {
  const { workspaceId } = await requireSession();
  const db = admin();
  const cap = await assertKnowledgeBaseCapacity(workspaceId, data.baseId, 1);
  if (!cap.ok) {
    return { ok: false, count: 0, error: cap.error };
  }
  let successCount = 0;

  for (const item of data.items) {
    try {
      let textToParse = (item.content ?? "").trim();

      // Se for URL, faz varredura recursiva rápida no site e subpáginas (lojas, cinema, eventos, horários)
      if (item.sourceType === "url" && item.url) {
        const crawledPages = await crawlWebsiteRecursive(item.url, { maxPages: 20, concurrency: 6 });
        if (crawledPages.length > 0) {
          for (const page of crawledPages) {
            const outcome = await upsertCrawledPage(db, workspaceId, data.baseId, page);
            if (outcome !== "skipped" || page.text.length > 0) {
              successCount++;
            }
          }
          continue;
        }

        if (!textToParse) {
          textToParse = `Link: ${item.url}\n(Conteúdo não pôde ser raspado automaticamente mas o link foi indexado como referência)`;
        }
      }

      if (!textToParse) continue;

      const parsed = parseAndChunkContent(
        item.title,
        item.sourceType,
        textToParse,
        item.url ? { url: item.url } : {}
      );

      const { data: doc, error: docErr } = await db
        .from("knowledge_documents")
        .insert({
          workspace_id: workspaceId,
          knowledge_base_id: data.baseId,
          title: item.title,
          source_type: item.sourceType,
          file_url: item.url ?? null,
          file_size: item.fileSize || textToParse.length,
          content_json: parsed.contentJson,
          chunks_count: parsed.chunks.length,
          status: "ready",
        })
        .select("id")
        .single();

      if (doc && parsed.chunks.length > 0) {
        await insertKnowledgeChunksOptimized({
          workspaceId,
          baseId: data.baseId,
          documentId: doc.id,
          chunks: parsed.chunks,
        });
        successCount++;
      }
    } catch (err) {
      console.error("Erro ao indexar item:", item.title, err);
    }
  }

  revalidatePath(`/app/knowledge/${data.baseId}`);
  revalidatePath("/app/knowledge");
  return { ok: true, count: successCount };
}

type CrawledPageInput = Awaited<ReturnType<typeof crawlWebsiteRecursive>>[number];

async function upsertCrawledPage(
  db: ReturnType<typeof admin>,
  workspaceId: string,
  baseId: string,
  page: CrawledPageInput,
  existingLookup?: Map<string, { id: string; contentHash?: string }>,
): Promise<"updated" | "created" | "skipped"> {
  const parsed = parseAndChunkContent(page.title, "url", page.text, {
    url: page.url,
    rootUrl: page.rootUrl,
    contentHash: page.contentHash,
  });
  const contentJson = {
    ...(parsed.contentJson as Record<string, unknown>),
    rootUrl: page.rootUrl,
    contentHash: page.contentHash,
  };

  let existingId: string | null = null;
  let prevHash: unknown;

  if (existingLookup) {
    const found = existingLookup.get(page.url);
    if (found) {
      existingId = found.id;
      prevHash = found.contentHash;
    }
  } else {
    const { data: existingDoc } = await db
      .from("knowledge_documents")
      .select("id, content_json")
      .eq("workspace_id", workspaceId)
      .eq("knowledge_base_id", baseId)
      .eq("file_url", page.url)
      .maybeSingle();
    if (existingDoc) {
      existingId = existingDoc.id;
      prevHash = (existingDoc.content_json as Record<string, unknown> | null)?.contentHash;
    }
  }

  if (existingId) {
    if (prevHash === page.contentHash) {
      return "skipped";
    }
    const existingHashMap = await loadExistingChunkHashesForDocument(existingId);
    await db
      .from("knowledge_documents")
      .update({
        title: page.title,
        file_size: page.text.length,
        content_json: contentJson,
        chunks_count: parsed.chunks.length,
        status: "ready",
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingId);

    await db.from("knowledge_chunks").delete().eq("document_id", existingId);
    if (parsed.chunks.length > 0) {
      await insertKnowledgeChunksOptimized({
        workspaceId,
        baseId,
        documentId: existingId,
        chunks: parsed.chunks,
        existingHashEmbeddings: existingHashMap,
      });
    }
    return "updated";
  }

  const capCheck = await assertKnowledgeBaseCapacity(workspaceId, baseId, 1);
  if (!capCheck.ok) {
    return "skipped";
  }

  const { data: doc } = await db
    .from("knowledge_documents")
    .insert({
      workspace_id: workspaceId,
      knowledge_base_id: baseId,
      title: page.title,
      source_type: "url",
      file_url: page.url,
      file_size: page.text.length,
      content_json: contentJson,
      chunks_count: parsed.chunks.length,
      status: "ready",
    })
    .select("id")
    .single();

  if (doc && parsed.chunks.length > 0) {
    await db.from("knowledge_chunks").insert(
      parsed.chunks.map((c) => ({
        workspace_id: workspaceId,
        knowledge_base_id: baseId,
        document_id: doc.id,
        content: c.content,
        metadata: c.metadata,
      })),
    );
  }
  return "created";
}

export async function refreshOnlineKnowledgeSourcesAction(
  baseId: string,
): Promise<{ ok: boolean; updated: number; created: number; skipped: number; error?: string }> {
  try {
    const { workspaceId } = await requireSession();
    const db = admin();

    const { data: urlDocs, error: fetchErr } = await db
      .from("knowledge_documents")
      .select("id, file_url, content_json")
      .eq("workspace_id", workspaceId)
      .eq("knowledge_base_id", baseId)
      .eq("source_type", "url")
      .not("file_url", "is", null);

    if (fetchErr) {
      return { ok: false, updated: 0, created: 0, skipped: 0, error: fetchErr.message };
    }

    if (!urlDocs || urlDocs.length === 0) {
      return { ok: true, updated: 0, created: 0, skipped: 0 };
    }

    const seedUrls = new Set<string>();
    const existingLookup = new Map<string, { id: string; contentHash?: string }>();

    for (const doc of urlDocs) {
      if (!doc.file_url) continue;
      const cj = doc.content_json as Record<string, unknown> | null;
      const contentHash = typeof cj?.contentHash === "string" ? cj.contentHash : undefined;
      existingLookup.set(doc.file_url, { id: doc.id, contentHash });

      const rootUrl = typeof cj?.rootUrl === "string" && cj.rootUrl.startsWith("http")
        ? cj.rootUrl
        : doc.file_url;
      seedUrls.add(rootUrl);
    }

    const crawledBatches = await Promise.all(
      Array.from(seedUrls).map((seed) =>
        crawlWebsiteRecursive(seed, { maxPages: 20, concurrency: 6 }).catch(() => []),
      ),
    );

    const uniquePages = new Map<string, CrawledPageInput>();
    for (const batch of crawledBatches) {
      for (const page of batch) {
        if (!uniquePages.has(page.url)) {
          uniquePages.set(page.url, page);
        }
      }
    }

    let updated = 0;
    let created = 0;
    let skipped = 0;

    for (const page of uniquePages.values()) {
      const outcome = await upsertCrawledPage(db, workspaceId, baseId, page, existingLookup);
      if (outcome === "updated") updated++;
      else if (outcome === "created") created++;
      else skipped++;
    }

    revalidatePath(`/app/knowledge/${baseId}`);
    revalidatePath("/app/knowledge");

    return { ok: true, updated, created, skipped };
  } catch (err) {
    return {
      ok: false,
      updated: 0,
      created: 0,
      skipped: 0,
      error: err instanceof Error ? err.message : "Erro ao atualizar fontes online",
    };
  }
}

export async function deleteKnowledgeBase(id: string) {
  const { workspaceId } = await requireSession();
  const db = admin();
  await db.from("knowledge_bases").delete().eq("id", id).eq("workspace_id", workspaceId);
  revalidatePath("/app/knowledge");
}

export async function deleteKnowledgeDocument(docId: string, baseId: string) {
  const { workspaceId } = await requireSession();
  const db = admin();
  await db.from("knowledge_documents").delete().eq("id", docId).eq("workspace_id", workspaceId);
  revalidatePath(`/app/knowledge/${baseId}`);
}

export async function getKnowledgeDocumentContent(docId: string): Promise<{
  id: string;
  title: string;
  source_type: string;
  file_url: string | null;
  content: string;
  updated_at: string;
} | null> {
  const { workspaceId } = await requireSession();
  const db = admin();

  const { data: doc } = await db
    .from("knowledge_documents")
    .select("id, title, source_type, file_url, content_json, updated_at")
    .eq("id", docId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  if (!doc) return null;

  const { data: chunks } = await db
    .from("knowledge_chunks")
    .select("content")
    .eq("document_id", docId)
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: true });

  const cj = (doc.content_json ?? {}) as { fullText?: string; sections?: Array<{ content?: string }> };
  const fromJson = cj.fullText || cj.sections?.map((s) => s.content).filter(Boolean).join("\n\n") || "";
  const fromChunks = (chunks ?? []).map((c) => c.content).join("\n\n");

  return {
    id: doc.id as string,
    title: doc.title as string,
    source_type: doc.source_type as string,
    file_url: (doc.file_url as string | null) ?? null,
    content: fromJson || fromChunks,
    updated_at: doc.updated_at as string,
  };
}

export async function updateKnowledgeDocument(input: {
  docId: string;
  baseId: string;
  title: string;
  content: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { workspaceId } = await requireSession();
  const title = input.title.trim();
  const content = input.content.trim();
  if (!title || !content) return { ok: false, error: "Título e conteúdo são obrigatórios." };

  const db = admin();
  const { data: existing } = await db
    .from("knowledge_documents")
    .select("id, source_type, file_url")
    .eq("id", input.docId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  if (!existing) return { ok: false, error: "Documento não encontrado." };

  const existingHashMap = await loadExistingChunkHashesForDocument(input.docId);
  const sourceType = (existing.source_type as DocumentSourceType) || "txt";
  const parsed = parseAndChunkContent(title, sourceType, content, {
    url: (existing.file_url as string | null) ?? undefined,
  });

  const { error: updErr } = await db
    .from("knowledge_documents")
    .update({
      title,
      file_size: content.length,
      content_json: parsed.contentJson,
      chunks_count: parsed.chunks.length,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.docId)
    .eq("workspace_id", workspaceId);

  if (updErr) return { ok: false, error: updErr.message };

  await db.from("knowledge_chunks").delete().eq("document_id", input.docId).eq("workspace_id", workspaceId);

  if (parsed.chunks.length > 0) {
    await insertKnowledgeChunksOptimized({
      workspaceId,
      baseId: input.baseId,
      documentId: input.docId,
      chunks: parsed.chunks.map((c) => ({
        content: c.content,
        metadata: {
          ...c.metadata,
          ...(existing.file_url ? { image_url: existing.file_url } : {}),
        },
      })),
      existingHashEmbeddings: existingHashMap,
    });
  }

  revalidatePath(`/app/knowledge/${input.baseId}`);
  revalidatePath("/app/knowledge");
  return { ok: true };
}

export async function uploadKnowledgeImageAction(formData: FormData): Promise<{
  ok: boolean;
  error?: string;
}> {
  const { workspaceId } = await requireSession();
  const baseId = String(formData.get("baseId") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const imageUrlInput = String(formData.get("imageUrl") ?? "").trim();
  const file = formData.get("file") as File | null;

  if (!baseId) return { ok: false, error: "Base inválida." };

  const cap = await assertKnowledgeBaseCapacity(workspaceId, baseId, 1);
  if (!cap.ok) return { ok: false, error: cap.error };

  const db = admin();
  let publicUrl = imageUrlInput;
  let fileSize = 0;
  let finalTitle = title;

  if (file && file.size > 0) {
    if (file.size > 8 * 1024 * 1024) {
      return { ok: false, error: "Imagem muito grande (máx. 8 MB)." };
    }
    const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
    const safeExt = ["jpg", "jpeg", "png", "webp", "gif"].includes(ext) ? ext : "jpg";
    const path = `${workspaceId}/${baseId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${safeExt}`;
    const bytes = new Uint8Array(await file.arrayBuffer());

    const { error: upErr } = await db.storage
      .from("knowledge-media")
      .upload(path, bytes, { contentType: file.type || `image/${safeExt}`, upsert: false });

    if (upErr) {
      return { ok: false, error: `Falha ao enviar imagem: ${upErr.message}` };
    }

    const { data: pub } = db.storage.from("knowledge-media").getPublicUrl(path);
    publicUrl = pub.publicUrl;
    fileSize = file.size;
    if (!finalTitle) finalTitle = file.name.replace(/\.[^.]+$/, "");
  }

  if (!publicUrl) return { ok: false, error: "Selecione uma imagem ou informe uma URL." };
  if (!finalTitle) finalTitle = "Foto da Base de Conhecimento";

  const fullText = description || `Foto/Imagem: ${finalTitle}`;
  const parsed = parseAndChunkContent(finalTitle, "image", fullText, { url: publicUrl });

  const { data: doc, error: docErr } = await db
    .from("knowledge_documents")
    .insert({
      workspace_id: workspaceId,
      knowledge_base_id: baseId,
      title: finalTitle,
      source_type: "image",
      file_url: publicUrl,
      file_size: fileSize || fullText.length,
      content_json: parsed.contentJson,
      chunks_count: parsed.chunks.length,
      status: "ready",
    })
    .select("id")
    .single();

  if (docErr || !doc) {
    return { ok: false, error: docErr?.message || "Falha ao salvar foto na base." };
  }

  await db.from("knowledge_chunks").insert(
    parsed.chunks.map((c) => ({
      workspace_id: workspaceId,
      knowledge_base_id: baseId,
      document_id: doc.id,
      content: c.content,
      metadata: { ...c.metadata, image_url: publicUrl },
    })),
  );

  revalidatePath(`/app/knowledge/${baseId}`);
  revalidatePath("/app/knowledge");
  return { ok: true };
}

export async function updateKnowledgeBaseScopeAction(input: {
  baseId: string;
  escopo: KnowledgeEscopo;
  empreendimentoId: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const { workspaceId } = await requireSession();
  const { error } = await admin()
    .from("knowledge_bases")
    .update({
      escopo: input.escopo,
      empreendimento_id: input.escopo === "global" ? null : input.empreendimentoId || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.baseId)
    .eq("workspace_id", workspaceId);

  if (error) return { ok: false, error: error.message };
  revalidatePath("/app/knowledge");
  revalidatePath(`/app/knowledge/${input.baseId}`);
  return { ok: true };
}
