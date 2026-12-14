"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, ForbiddenError, getCrmContext } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import {
  assertKnowledgeBaseCapacity,
  insertKnowledgeChunksOptimized,
} from "@/lib/cms/embeddings";
import { extractDocumentBuffer, KnowledgeExtractionError } from "@/lib/knowledge/extractors";
import { knowledgeLimitMessage, MAX_KNOWLEDGE_FILE_BYTES } from "@/lib/knowledge/limits";
import { parseAndChunkContent } from "@/lib/knowledge/parser";

export interface ImportKnowledgeFileResult {
  ok: boolean;
  count: number;
  error?: string;
  limitReached?: boolean;
}

/**
 * Importa arquivo binário ou tabular (PDF, DOCX, XLSX, CSV) extraindo o texto
 * no servidor, sem gravar o binário original no Storage.
 */
export async function importKnowledgeFileAction(
  formData: FormData,
): Promise<ImportKnowledgeFileResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "knowledge", "C");

    const baseId = String(formData.get("baseId") ?? "").trim();
    const rawFile = formData.get("file");

    if (!baseId) {
      return { ok: false, count: 0, error: "Base de conhecimento inválida." };
    }
    if (!(rawFile instanceof File) || rawFile.size <= 0) {
      return { ok: false, count: 0, error: "Selecione um arquivo válido para importar." };
    }
    if (rawFile.size > MAX_KNOWLEDGE_FILE_BYTES) {
      const maxMb = Math.round(MAX_KNOWLEDGE_FILE_BYTES / 1024 / 1024);
      return {
        ok: false,
        count: 0,
        error: `Arquivo acima do limite de ${maxMb} MB (${rawFile.name}).`,
      };
    }

    const cap = await assertKnowledgeBaseCapacity(ctx.workspaceId, baseId, 1);
    if (!cap.ok) {
      return { ok: false, count: 0, error: cap.error, limitReached: true };
    }

    const buffer = Buffer.from(await rawFile.arrayBuffer());
    const extracted = await extractDocumentBuffer(rawFile.name, buffer);

    const title = rawFile.name.trim() || "Documento";
    const parsed = parseAndChunkContent(title, extracted.sourceType, extracted.text, {
      ...(extracted.pagesCount ? { pages_count: extracted.pagesCount } : {}),
      ...(extracted.sheetsCount ? { sheets_count: extracted.sheetsCount } : {}),
    });

    if (parsed.chunks.length === 0) {
      return {
        ok: false,
        count: 0,
        error: "Não foi possível extrair trechos indexáveis deste arquivo.",
      };
    }

    const db = admin();
    const { data: doc, error: docErr } = await db
      .from("knowledge_documents")
      .insert({
        workspace_id: ctx.workspaceId,
        knowledge_base_id: baseId,
        title,
        source_type: extracted.sourceType,
        file_url: null,
        file_size: rawFile.size,
        content_json: parsed.contentJson,
        chunks_count: parsed.chunks.length,
        status: "ready",
      })
      .select("id")
      .single();

    if (docErr || !doc) {
      if (docErr?.code === "P0001") {
        return {
          ok: false,
          count: 0,
          error: knowledgeLimitMessage(cap.max, cap.max),
          limitReached: true,
        };
      }
      throw new Error(docErr?.message || "Falha ao gravar documento na base.");
    }

    try {
      await insertKnowledgeChunksOptimized({
        workspaceId: ctx.workspaceId,
        baseId,
        documentId: doc.id,
        chunks: parsed.chunks,
      });
    } catch (chunkErr) {
      await db
        .from("knowledge_documents")
        .delete()
        .eq("id", doc.id)
        .eq("workspace_id", ctx.workspaceId);
      throw chunkErr;
    }

    try {
      await logAudit(ctx.workspaceId, {
        actorUserId: ctx.userId,
        actorEmail: ctx.userEmail,
        action: "create",
        entity: "knowledge_document",
        entityId: doc.id,
        summary: `Fonte "${title}" (${extracted.sourceType}) importada (${parsed.chunks.length} trechos)`,
      });
    } catch {
      // Auditoria nunca interrompe importação
    }

    revalidatePath(`/app/knowledge/${baseId}`);
    revalidatePath("/app/knowledge");

    return { ok: true, count: 1 };
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return { ok: false, count: 0, error: err.message };
    }
    if (err instanceof KnowledgeExtractionError) {
      return { ok: false, count: 0, error: err.message };
    }
    console.error("Erro em importKnowledgeFileAction:", err);
    return {
      ok: false,
      count: 0,
      error: "Não foi possível processar este arquivo. Tente novamente.",
    };
  }
}
