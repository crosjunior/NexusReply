"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { buildPublicStorageUrl } from "@/lib/supabase/storage-url";
import { assertCan, getCrmContext } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { redirect } from "next/navigation";
import {
  parseAndChunkContent,
  detectDocumentSourceType,
} from "@/lib/knowledge/parser";
import { crawlWebsiteRecursive } from "@/lib/knowledge/web-crawler";
import { knowledgeArchiveCutoff, knowledgeLimitMessage, KNOWLEDGE_RESTORE_DAYS } from "@/lib/knowledge/limits";
import type { DocumentSourceType, KnowledgeBaseTipo } from "@/lib/knowledge/types";
import { findTextMatches, type TextMatch } from "@/lib/knowledge/text-search";
import {
  detectKnowledgeDivergences,
  reconstructDocumentText,
  type KnowledgeDivergence,
} from "@/lib/knowledge/divergence";
import {
  assertKnowledgeBaseCapacity,
  insertKnowledgeChunksOptimized,
  loadExistingChunkHashesForDocument,
} from "@/lib/cms/embeddings";
import type { KnowledgeEscopo } from "@/lib/cms/types";

export async function createKnowledgeBase(formData: FormData): Promise<void> {
  const ctx = await getCrmContext();
  assertCan(ctx, "knowledge", "C");
  const { workspaceId } = await requireSession();
  const name = String(formData.get("name") ?? "").trim();
  const category = String(formData.get("category") ?? "Geral").trim() || "Geral";
  const description = String(formData.get("description") ?? "").trim() || null;
  const objective = String(formData.get("objective") ?? "").trim() || null;
  const rawTipoBase = String(formData.get("tipo_base") ?? "").trim();
  const tipoBase: KnowledgeBaseTipo =
    rawTipoBase === "empresa_assunto" || rawTipoBase === "sazonal" ? rawTipoBase : "global";
  const dataInicioVigencia = String(formData.get("data_inicio_vigencia") ?? "").trim() || null;
  const dataFimVigencia = String(formData.get("data_fim_vigencia") ?? "").trim() || null;
  const empreendimentoId = String(formData.get("empreendimento_id") ?? "").trim() || null;
  const escopo: KnowledgeEscopo =
    tipoBase === "sazonal" ? "sazonal" : tipoBase === "empresa_assunto" ? "empreendimento" : "global";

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
      tipo_base: tipoBase,
      escopo,
      empreendimento_id: tipoBase === "global" ? null : empreendimentoId,
      data_inicio_vigencia: dataInicioVigencia,
      data_fim_vigencia: dataFimVigencia,
    })
    .select("id")
    .single();

  if (error) {
    console.error("Erro ao criar base:", error.message);
    return;
  }
  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "create",
    entity: "knowledge_base",
    entityId: data?.id ?? null,
    summary: `Base de conhecimento "${name}" criada`,
  });
  revalidatePath("/app/knowledge");
  if (data?.id) {
    redirect(`/app/knowledge/${data.id}`);
  }
}

export async function addDocumentToKnowledgeBase(formData: FormData): Promise<void> {
  const ctx = await getCrmContext();
  assertCan(ctx, "knowledge", "C");
  const { workspaceId } = await requireSession();
  const baseId = String(formData.get("baseId") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const sourceType = (String(formData.get("sourceType") ?? "txt").trim()) as DocumentSourceType;
  const content = String(formData.get("content") ?? "").trim();
  const url = String(formData.get("url") ?? "").trim() || null;
  const dataInicioVigencia = String(formData.get("data_inicio_vigencia") ?? "").trim() || null;
  const dataFimVigencia = String(formData.get("data_fim_vigencia") ?? "").trim() || null;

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
      data_inicio_vigencia: dataInicioVigencia,
      data_fim_vigencia: dataFimVigencia,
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

  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "create",
    entity: "knowledge_document",
    entityId: doc.id,
    summary: `Fonte "${title}" (${sourceType}) adicionada à base ${baseId}`,
  });

  revalidatePath(`/app/knowledge/${baseId}`);
  revalidatePath("/app/knowledge");
}

/** Importa uma fonte por chamada, para que um arquivo com falha não derrube os demais. */
export async function importKnowledgeItemAction(data: {
  baseId: string;
  item: {
    title: string;
    sourceType: DocumentSourceType;
    content?: string;
    url?: string;
    fileSize?: number;
    dataInicioVigencia?: string | null;
    dataFimVigencia?: string | null;
  };
}): Promise<{ ok: boolean; count: number; error?: string; limitReached?: boolean }> {
  const ctx = await getCrmContext();
  if (!ctx.can("knowledge", "C")) {
    return { ok: false, count: 0, error: "Seu perfil de acesso não permite adicionar fontes de conhecimento." };
  }
  const { workspaceId } = await requireSession();
  const db = admin();
  const { baseId, item } = data;

  const cap = await assertKnowledgeBaseCapacity(workspaceId, baseId, 1);
  if (!cap.ok) return { ok: false, count: 0, error: cap.error, limitReached: true };

  try {
    let textToParse = (item.content ?? "").trim();

    // Se for URL, faz varredura recursiva rápida no site e subpáginas (lojas, cinema, eventos, horários)
    if (item.sourceType === "url" && item.url) {
      const crawledPages = await crawlWebsiteRecursive(item.url, { maxPages: 20, concurrency: 6 });
      if (crawledPages.length > 0) {
        let count = 0;
        let limitReached = false;
        for (const page of crawledPages) {
          const outcome = await upsertCrawledPage(db, workspaceId, baseId, page);
          if (outcome === "limit") limitReached = true;
          else count++;
        }
        revalidatePath(`/app/knowledge/${baseId}`);
        revalidatePath("/app/knowledge");
        return {
          ok: count > 0,
          count,
          limitReached,
          error: limitReached
            ? `O limite de ${cap.max} fontes foi atingido: ${count} de ${crawledPages.length} páginas do site foram importadas.`
            : undefined,
        };
      }

      if (!textToParse) {
        textToParse = `Link: ${item.url}\n(Conteúdo não pôde ser raspado automaticamente mas o link foi indexado como referência)`;
      }
    }

    if (!textToParse) return { ok: false, count: 0, error: "O arquivo está vazio." };

    const parsed = parseAndChunkContent(
      item.title,
      item.sourceType,
      textToParse,
      item.url ? { url: item.url } : {},
    );

    const { data: doc, error: docErr } = await db
      .from("knowledge_documents")
      .insert({
        workspace_id: workspaceId,
        knowledge_base_id: baseId,
        title: item.title,
        source_type: item.sourceType,
        file_url: item.url ?? null,
        file_size: item.fileSize || textToParse.length,
        content_json: parsed.contentJson,
        chunks_count: parsed.chunks.length,
        status: "ready",
        ...(item.dataInicioVigencia !== undefined ? { data_inicio_vigencia: item.dataInicioVigencia || null } : {}),
        ...(item.dataFimVigencia !== undefined ? { data_fim_vigencia: item.dataFimVigencia || null } : {}),
      })
      .select("id")
      .single();

    if (docErr || !doc) {
      // P0001: trava de limite do banco (trg_knowledge_documents_limit)
      if (docErr?.code === "P0001") {
        return { ok: false, count: 0, error: knowledgeLimitMessage(cap.max, cap.max), limitReached: true };
      }
      throw new Error(docErr?.message);
    }

    try {
      await insertKnowledgeChunksOptimized({
        workspaceId,
        baseId,
        documentId: doc.id,
        chunks: parsed.chunks,
      });
    } catch (err) {
      // Não deixa uma fonte incompleta ocupando uma vaga da base
      await db.from("knowledge_documents").delete().eq("id", doc.id).eq("workspace_id", workspaceId);
      throw err;
    }
    await logAudit(workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "create",
      entity: "knowledge_document",
      entityId: doc.id,
      summary: `Fonte "${item.title}" (${item.sourceType}) importada`,
    });
    revalidatePath(`/app/knowledge/${baseId}`);
    revalidatePath("/app/knowledge");
    return { ok: true, count: 1 };
  } catch (err) {
    console.error("Erro ao indexar item:", item.title, err);
    return { ok: false, count: 0, error: "Não foi possível processar esta fonte. Tente novamente." };
  }
}

/**
 * Ingestão fatiada para arquivos grandes (.md / .txt > 240 KB):
 * mantém cada requisição HTTP bem abaixo de 1 MB (Next.js e proxy Nginx),
 * evitando erro HTTP 413 e React error #441 no navegador.
 */
export async function uploadKnowledgeDocumentPartAction(input: {
  baseId: string;
  documentId?: string;
  title: string;
  sourceType?: DocumentSourceType;
  partContent: string;
  partIndex: number;
  partsTotal: number;
  fileSize?: number;
}): Promise<{ ok: boolean; documentId?: string; count?: number; error?: string; limitReached?: boolean }> {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("knowledge", "C")) {
      return { ok: false, error: "Seu perfil de acesso não permite importar fontes de conhecimento." };
    }
    const { workspaceId } = await requireSession();
    const db = admin();
    const title = input.title.trim();
    const textSlice = input.partContent.trim();
    const sourceType = input.sourceType || detectDocumentSourceType(title);

    if (!title || !textSlice) {
      return { ok: false, error: "Título ou conteúdo da parte está vazio." };
    }

    const parsed = parseAndChunkContent(title, sourceType, textSlice, {
      part_index: input.partIndex,
      parts_total: input.partsTotal,
    });

    const isFirst = input.partIndex === 0;
    const isLast = input.partIndex >= input.partsTotal - 1;
    let docId = input.documentId;

    if (isFirst) {
      const cap = await assertKnowledgeBaseCapacity(workspaceId, input.baseId, 1);
      if (!cap.ok) {
        return { ok: false, count: 0, error: cap.error, limitReached: true };
      }

      const summaryJson = {
        title,
        source_type: sourceType,
        imported_at: new Date().toISOString(),
        total_characters: input.fileSize || textSlice.length,
        parts_total: input.partsTotal,
        chunked_upload: input.partsTotal > 1,
        sections: (
          (parsed.contentJson.sections as Array<{ index: number; heading?: string; word_count: number }>) ?? []
        ).map((s) => ({
          index: s.index,
          heading: s.heading,
          word_count: s.word_count,
        })),
      };

      const { data: created, error: createErr } = await db
        .from("knowledge_documents")
        .insert({
          workspace_id: workspaceId,
          knowledge_base_id: input.baseId,
          title,
          source_type: sourceType,
          file_size: input.fileSize || textSlice.length,
          content_json: summaryJson,
          chunks_count: parsed.chunks.length,
          status: isLast ? "ready" : "processing",
        })
        .select("id")
        .single();

      if (createErr || !created) {
        if (createErr?.code === "P0001") {
          return { ok: false, count: 0, error: knowledgeLimitMessage(cap.max, cap.max), limitReached: true };
        }
        return { ok: false, error: createErr?.message || "Falha ao criar documento na base." };
      }
      docId = created.id;
    }

    if (!docId) {
      return { ok: false, error: "Identificador do documento ausente para parte subsequente." };
    }

    if (parsed.chunks.length > 0) {
      try {
        await insertKnowledgeChunksOptimized({
          workspaceId,
          baseId: input.baseId,
          documentId: docId,
          chunks: parsed.chunks,
          skipEmbeddings: input.partsTotal > 1,
        });
      } catch (chunkErr) {
        if (isFirst) {
          await db.from("knowledge_documents").delete().eq("id", docId).eq("workspace_id", workspaceId);
        }
        throw chunkErr;
      }
    }

    if (!isFirst) {
      const { count } = await db
        .from("knowledge_chunks")
        .select("id", { count: "exact", head: true })
        .eq("document_id", docId)
        .eq("workspace_id", workspaceId);

      await db
        .from("knowledge_documents")
        .update({
          chunks_count: count ?? parsed.chunks.length,
          ...(isLast ? { status: "ready" } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", docId)
        .eq("workspace_id", workspaceId);
    }

    if (isLast) {
      revalidatePath(`/app/knowledge/${input.baseId}`);
      revalidatePath("/app/knowledge");
    }

    return { ok: true, documentId: docId, count: isLast ? 1 : 0 };
  } catch (err) {
    console.error("Erro em uploadKnowledgeDocumentPartAction:", err);
    return {
      ok: false,
      count: 0,
      error: err instanceof Error ? err.message : "Falha ao processar parte do arquivo.",
    };
  }
}

type CrawledPageInput = Awaited<ReturnType<typeof crawlWebsiteRecursive>>[number];

async function upsertCrawledPage(
  db: ReturnType<typeof admin>,
  workspaceId: string,
  baseId: string,
  page: CrawledPageInput,
  existingLookup?: Map<string, { id: string; contentHash?: string }>,
): Promise<"updated" | "created" | "skipped" | "limit"> {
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
    return "limit";
  }

  const { data: doc, error: docErr } = await db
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

  if (docErr?.code === "P0001") return "limit";
  if (docErr) throw new Error(docErr.message);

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
    const ctx = await getCrmContext();
    if (!ctx.can("knowledge", "U")) {
      return { ok: false, updated: 0, created: 0, skipped: 0, error: "Seu perfil de acesso não permite atualizar fontes." };
    }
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

/** Bases nunca são excluídas pelo usuário: ficam arquivadas e o worker as remove após o prazo. */
export async function archiveKnowledgeBase(id: string): Promise<{ ok: false; error: string }> {
  const ctx = await getCrmContext();
  assertCan(ctx, "knowledge", "U");
  const { workspaceId } = await requireSession();
  const { error } = await admin()
    .from("knowledge_bases")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .is("archived_at", null);

  if (error) {
    console.error("Erro ao arquivar base:", error.message);
    return { ok: false, error: "Não foi possível arquivar a base. Tente novamente." };
  }
  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "archive",
    entity: "knowledge_base",
    entityId: id,
    summary: "Base de conhecimento arquivada",
    severity: "warning",
  });
  revalidatePath("/app/knowledge");
  redirect("/app/knowledge?aba=arquivadas");
}

export async function restoreKnowledgeBase(id: string): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getCrmContext();
  if (!ctx.can("knowledge", "U")) {
    return { ok: false, error: "Seu perfil de acesso não permite restaurar bases de conhecimento." };
  }
  const { workspaceId } = await requireSession();
  const { data, error } = await admin()
    .from("knowledge_bases")
    .update({ archived_at: null })
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .gte("archived_at", knowledgeArchiveCutoff())
    .select("id");

  if (error) {
    console.error("Erro ao restaurar base:", error.message);
    return { ok: false, error: "Não foi possível restaurar a base. Tente novamente." };
  }
  if (!data?.length) {
    return { ok: false, error: `O prazo de ${KNOWLEDGE_RESTORE_DAYS} dias para restaurar esta base terminou.` };
  }
  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "restore",
    entity: "knowledge_base",
    entityId: id,
    summary: "Base de conhecimento restaurada",
  });
  revalidatePath("/app/knowledge");
  return { ok: true };
}

export async function deleteKnowledgeDocument(
  docId: string,
  baseId: string,
): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getCrmContext();
  if (!ctx.can("knowledge", "D")) {
    return { ok: false, error: "Apenas Administradores podem excluir fontes de conhecimento." };
  }
  const { workspaceId } = await requireSession();
  const { error } = await admin()
    .from("knowledge_documents")
    .delete()
    .eq("id", docId)
    .eq("workspace_id", workspaceId);

  if (error) {
    console.error("Erro ao excluir fonte:", error.message);
    return { ok: false, error: "Não foi possível excluir a fonte. Tente novamente." };
  }
  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "delete",
    entity: "knowledge_document",
    entityId: docId,
    summary: `Fonte excluída da base ${baseId}`,
    severity: "warning",
  });
  revalidatePath(`/app/knowledge/${baseId}`);
  revalidatePath("/app/knowledge");
  return { ok: true };
}

export async function getKnowledgeDocumentContent(docId: string): Promise<{
  id: string;
  title: string;
  source_type: string;
  file_url: string | null;
  content: string;
  updated_at: string;
} | null> {
  const ctx = await getCrmContext();
  if (!ctx.can("knowledge", "R")) return null;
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

/** Pesquisa literal em todas as fontes de uma base: devolve arquivo, linha e trecho. */
export async function searchKnowledgeBaseTextAction(input: {
  baseId: string;
  query: string;
}): Promise<{
  ok: boolean;
  error?: string;
  truncated?: boolean;
  results: Array<{ docId: string; title: string; source_type: string; matches: TextMatch[] }>;
}> {
  const ctx = await getCrmContext();
  if (!ctx.can("knowledge", "R")) {
    return { ok: false, error: "Seu perfil de acesso não permite consultar a base de conhecimento.", results: [] };
  }
  const query = input.query.trim();
  if (query.length < 2) return { ok: false, error: "Digite ao menos 2 caracteres.", results: [] };

  const { workspaceId } = await requireSession();
  const db = admin();

  // Mesmo texto exibido em "Visualizar": content_json.fullText ou, na falta dele, os chunks.
  const { data: docs } = await db
    .from("knowledge_documents")
    .select("id, title, source_type, fullText:content_json->>fullText")
    .eq("knowledge_base_id", input.baseId)
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });

  const texts = new Map<string, string>();
  for (const d of docs ?? []) {
    if (d.fullText) texts.set(d.id as string, d.fullText as string);
  }
  const withoutText = (docs ?? []).filter((d) => !d.fullText).map((d) => d.id as string);
  if (withoutText.length > 0) {
    const { data: chunks } = await db
      .from("knowledge_chunks")
      .select("document_id, content")
      .in("document_id", withoutText)
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: true });
    for (const c of chunks ?? []) {
      const prev = texts.get(c.document_id as string);
      texts.set(c.document_id as string, prev ? `${prev}\n\n${c.content}` : (c.content as string));
    }
  }

  const MAX_TOTAL = 100;
  let total = 0;
  let truncated = false;
  const results: Array<{ docId: string; title: string; source_type: string; matches: TextMatch[] }> = [];
  for (const d of docs ?? []) {
    if (total >= MAX_TOTAL) {
      truncated = true;
      break;
    }
    const matches = findTextMatches(texts.get(d.id as string) ?? "", query, Math.min(20, MAX_TOTAL - total));
    if (matches.length === 0) continue;
    total += matches.length;
    results.push({ docId: d.id as string, title: d.title as string, source_type: d.source_type as string, matches });
  }
  return { ok: true, truncated, results };
}

export async function updateKnowledgeDocument(input: {
  docId: string;
  baseId: string;
  title: string;
  content: string;
  dataInicioVigencia?: string | null;
  dataFimVigencia?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getCrmContext();
  if (!ctx.can("knowledge", "U")) {
    return { ok: false, error: "Seu perfil de acesso não permite editar fontes de conhecimento." };
  }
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
      ...(input.dataInicioVigencia !== undefined ? { data_inicio_vigencia: input.dataInicioVigencia || null } : {}),
      ...(input.dataFimVigencia !== undefined ? { data_fim_vigencia: input.dataFimVigencia || null } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.docId)
    .eq("workspace_id", workspaceId);

  if (updErr) return { ok: false, error: updErr.message };

  await db.from("knowledge_chunks").delete().eq("document_id", input.docId).eq("workspace_id", workspaceId);

  try {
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
  } catch (err) {
    console.error("Erro ao reindexar documento:", input.docId, err);
    return { ok: false, error: "Não foi possível reindexar o conteúdo. Salve novamente." };
  }

  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "update",
    entity: "knowledge_document",
    entityId: input.docId,
    summary: `Fonte "${title}" atualizada na base ${input.baseId}`,
  });

  revalidatePath(`/app/knowledge/${input.baseId}`);
  revalidatePath("/app/knowledge");
  return { ok: true };
}

export async function uploadKnowledgeImageAction(formData: FormData): Promise<{
  ok: boolean;
  error?: string;
}> {
  const ctx = await getCrmContext();
  if (!ctx.can("knowledge", "C")) {
    return { ok: false, error: "Seu perfil de acesso não permite adicionar imagens à base." };
  }
  const { workspaceId } = await requireSession();
  const baseId = String(formData.get("baseId") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const imageUrlInput = String(formData.get("imageUrl") ?? "").trim();
  const dataInicioVigencia = String(formData.get("data_inicio_vigencia") ?? "").trim() || null;
  const dataFimVigencia = String(formData.get("data_fim_vigencia") ?? "").trim() || null;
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

    publicUrl = buildPublicStorageUrl("knowledge-media", path);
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
      data_inicio_vigencia: dataInicioVigencia,
      data_fim_vigencia: dataFimVigencia,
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

  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "create",
    entity: "knowledge_image",
    entityId: doc.id,
    summary: `Imagem "${finalTitle}" adicionada à base ${baseId}`,
  });

  revalidatePath(`/app/knowledge/${baseId}`);
  revalidatePath("/app/knowledge");
  return { ok: true };
}

export async function updateKnowledgeBaseScopeAction(input: {
  baseId: string;
  escopo: KnowledgeEscopo;
  empreendimentoId: string | null;
  tipoBase?: KnowledgeBaseTipo;
  dataInicioVigencia?: string | null;
  dataFimVigencia?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const ctx = await getCrmContext();
  if (!ctx.can("knowledge", "U")) {
    return { ok: false, error: "Seu perfil de acesso não permite alterar o escopo da base." };
  }
  const { workspaceId } = await requireSession();
  const resolvedTipoBase: KnowledgeBaseTipo =
    input.tipoBase ??
    (input.escopo === "sazonal"
      ? "sazonal"
      : input.escopo === "empreendimento"
        ? "empresa_assunto"
        : "global");

  const { error } = await admin()
    .from("knowledge_bases")
    .update({
      escopo: input.escopo,
      tipo_base: resolvedTipoBase,
      empreendimento_id: input.escopo === "global" ? null : input.empreendimentoId || null,
      ...(input.dataInicioVigencia !== undefined ? { data_inicio_vigencia: input.dataInicioVigencia || null } : {}),
      ...(input.dataFimVigencia !== undefined ? { data_fim_vigencia: input.dataFimVigencia || null } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.baseId)
    .eq("workspace_id", workspaceId);

  if (error) return { ok: false, error: error.message };
  revalidatePath("/app/knowledge");
  revalidatePath(`/app/knowledge/${input.baseId}`);
  return { ok: true };
}

/**
 * Avalia divergências factuais entre todos os documentos textuais de uma Base de Conhecimento,
 * devolvendo arquivo, página/aba e linha exata de cada ocorrência divergente.
 * Nunca bloqueia o salvamento — serve como alerta estruturado ao administrador.
 */
export async function analyzeKnowledgeBaseDivergencesAction(baseId: string): Promise<{
  ok: boolean;
  checkedDocsCount: number;
  divergences: KnowledgeDivergence[];
  error?: string;
}> {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("knowledge", "R")) {
      return {
        ok: false,
        checkedDocsCount: 0,
        divergences: [],
        error: "Seu perfil de acesso não permite consultar esta base de conhecimento.",
      };
    }
    const { workspaceId } = await requireSession();
    const db = admin();

    const { data: docs, error: docsErr } = await db
      .from("knowledge_documents")
      .select("id, title, source_type, content_json")
      .eq("knowledge_base_id", baseId)
      .eq("workspace_id", workspaceId)
      .eq("status", "ready")
      .neq("source_type", "image")
      .order("updated_at", { ascending: false })
      .limit(100);

    if (docsErr) {
      return { ok: false, checkedDocsCount: 0, divergences: [], error: docsErr.message };
    }

    const docRows = docs ?? [];
    if (docRows.length === 0) {
      return { ok: true, checkedDocsCount: 0, divergences: [] };
    }

    // Identifica documentos sem texto inline no content_json (ex.: arquivos > 150 KB ou legados)
    const docTexts = new Map<string, string>();
    const missingTextIds: string[] = [];

    for (const d of docRows) {
      const cj = (d.content_json ?? null) as Record<string, unknown> | null;
      const reconstructed = reconstructDocumentText(cj);
      if (reconstructed.trim()) {
        docTexts.set(d.id as string, reconstructed);
      } else {
        missingTextIds.push(d.id as string);
      }
    }

    if (missingTextIds.length > 0) {
      const { data: chunks } = await db
        .from("knowledge_chunks")
        .select("document_id, content, metadata")
        .in("document_id", missingTextIds)
        .eq("workspace_id", workspaceId)
        .order("created_at", { ascending: true });

      const byDoc = new Map<string, Array<{ content: string; metadata?: Record<string, unknown> | null }>>();
      for (const c of chunks ?? []) {
        const docId = c.document_id as string;
        const arr = byDoc.get(docId) ?? [];
        arr.push({
          content: (c.content as string) ?? "",
          metadata: (c.metadata as Record<string, unknown> | null) ?? null,
        });
        byDoc.set(docId, arr);
      }

      for (const docId of missingTextIds) {
        docTexts.set(docId, reconstructDocumentText(null, byDoc.get(docId) ?? []));
      }
    }

    const report = detectKnowledgeDivergences(
      docRows.map((d) => ({
        docId: d.id as string,
        docTitle: (d.title as string) || "Documento sem título",
        sourceType: (d.source_type as string) || "txt",
        text: docTexts.get(d.id as string) ?? "",
      })),
    );

    return {
      ok: true,
      checkedDocsCount: report.checkedDocsCount,
      divergences: report.divergences,
    };
  } catch (err) {
    console.error("[knowledge/divergence] falha ao avaliar divergências:", err);
    return {
      ok: false,
      checkedDocsCount: 0,
      divergences: [],
      error: "Não foi possível concluir a verificação de divergências.",
    };
  }
}
