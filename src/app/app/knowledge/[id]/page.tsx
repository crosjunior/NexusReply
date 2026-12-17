import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Database,
} from "lucide-react";
import { ArchiveKnowledgeBaseButton } from "@/components/knowledge/KnowledgeArchiveButtons";
import { MAX_DOCS_PER_KNOWLEDGE_BASE } from "@/lib/cms/embeddings";
import { UniversalKnowledgeUploader } from "@/components/knowledge/UniversalKnowledgeUploader";
import { KnowledgeImageUploader } from "@/components/knowledge/KnowledgeImageUploader";
import { KnowledgeDocumentList } from "@/components/knowledge/KnowledgeDocumentList";
import { KnowledgeRefreshButton } from "@/components/knowledge/KnowledgeRefreshButton";
import { KnowledgeSearchPanel } from "@/components/knowledge/KnowledgeSearchPanel";
import { KnowledgeDivergenceCheckButton } from "@/components/knowledge/KnowledgeDivergenceModal";

export default async function KnowledgeBaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { workspaceId } = await requireSession();
  const db = admin();

  const { data: base } = await db
    .from("knowledge_bases")
    .select("id, name, category, description, objective, created_at, archived_at, max_documentos")
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .single();

  if (!base) notFound();
  if (base.archived_at) redirect("/app/knowledge?aba=arquivadas");

  // Query ultrarrápida: não seleciona o campo pesado content_json na listagem
  const { data: docs } = await db
    .from("knowledge_documents")
    .select("id, title, source_type, file_size, chunks_count, status, file_url, created_at, updated_at")
    .eq("knowledge_base_id", id)
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });

  const documents = docs ?? [];
  const maxSources = Math.min(Number(base.max_documentos ?? MAX_DOCS_PER_KNOWLEDGE_BASE), MAX_DOCS_PER_KNOWLEDGE_BASE);
  const hasOnlineSources = documents.some((d) => d.source_type === "url" && Boolean(d.file_url));

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-4 sm:p-8">
      <div>
        <Link
          href="/app/knowledge"
          className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-800 mb-2 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Bases de Conhecimento
        </Link>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700">
                {base.category}
              </span>
              <h1 className="text-2xl font-bold text-zinc-900">{base.name}</h1>
            </div>
            {base.objective && (
              <p className="mt-1 text-sm text-zinc-600">
                <span className="font-medium text-zinc-900">Objetivo:</span> {base.objective}
              </p>
            )}
          </div>
          <ArchiveKnowledgeBaseButton baseId={base.id} name={base.name} />
        </div>
      </div>

      {/* Upload Universal: Múltiplos Arquivos e Múltiplos Links sem necessidade de escolher tipo */}
      <UniversalKnowledgeUploader baseId={base.id} currentSources={documents.length} maxSources={maxSources} />

      {/* Upload de Fotos/Imagens para envio no WhatsApp */}
      <KnowledgeImageUploader baseId={base.id} limitReached={documents.length >= maxSources} />

      {/* Pesquisa literal nas fontes da base */}
      <KnowledgeSearchPanel baseId={base.id} limitReached={documents.length >= maxSources} />

      {/* Lista de Documentos Indexados */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-zinc-900 flex items-center gap-2">
              <Database className="h-4 w-4 text-brand-600" />
              Documentos Indexados · {documents.length}/{maxSources} fontes usadas
            </h2>
            <span className="text-xs text-zinc-400">
              Clique em Visualizar ou Editar para atualizar informações
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {documents.length > 0 && <KnowledgeDivergenceCheckButton baseId={base.id} />}
            {hasOnlineSources && <KnowledgeRefreshButton baseId={base.id} />}
          </div>
        </div>

        {documents.length === 0 ? (
          <div className="card p-8 text-center space-y-2 border-dashed border-zinc-200">
            <p className="text-sm text-zinc-500 font-medium">Nenhum documento adicionado a esta base ainda.</p>
            <p className="text-xs text-zinc-400">
              Envie arquivos PDF, DOCX, planilhas, fotos ou cole links no formulário acima para compor a base.
            </p>
          </div>
        ) : (
          <KnowledgeDocumentList baseId={base.id} documents={documents} />
        )}
      </div>
    </div>
  );
}
