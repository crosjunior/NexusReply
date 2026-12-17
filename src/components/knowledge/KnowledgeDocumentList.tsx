"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  Loader2,
  Save,
  Trash2,
  X,
} from "lucide-react";
import {
  analyzeKnowledgeBaseDivergencesAction,
  deleteKnowledgeDocument,
  getKnowledgeDocumentContent,
  updateKnowledgeDocument,
} from "@/app/app/knowledge/actions";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  EDIT_KNOWLEDGE_DOC_EVENT,
  KnowledgeDivergenceModal,
} from "@/components/knowledge/KnowledgeDivergenceModal";
import type { KnowledgeDivergence } from "@/lib/knowledge/divergence";

export interface KnowledgeDocSummary {
  id: string;
  title: string;
  source_type: string;
  file_size: number | null;
  chunks_count: number;
  status: string;
  file_url: string | null;
  created_at: string;
  updated_at?: string;
}

export function KnowledgeDocumentList({
  baseId,
  documents,
}: {
  baseId: string;
  documents: KnowledgeDocSummary[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [modalMode, setModalMode] = useState<"view" | "edit" | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [activeDoc, setActiveDoc] = useState<{
    id: string;
    title: string;
    source_type: string;
    file_url: string | null;
    content: string;
    updated_at: string;
  } | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [focusLine, setFocusLine] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [docToDelete, setDocToDelete] = useState<KnowledgeDocSummary | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [divergenceModalOpen, setDivergenceModalOpen] = useState(false);
  const [checkedDocsCount, setCheckedDocsCount] = useState(0);
  const [divergences, setDivergences] = useState<KnowledgeDivergence[]>([]);

  async function openDocument(docId: string, mode: "view" | "edit", targetLine?: number | null) {
    setModalMode(mode);
    setLoadingDoc(true);
    setFeedback(null);
    setFocusLine(targetLine ?? null);
    const data = await getKnowledgeDocumentContent(docId);
    setLoadingDoc(false);
    if (data) {
      setActiveDoc(data);
      setEditTitle(data.title);
      setEditContent(data.content);
    } else {
      setModalMode(null);
    }
  }

  useEffect(() => {
    const handler = (ev: Event) => {
      const custom = ev as CustomEvent<{ docId?: string; line?: number }>;
      if (custom.detail?.docId) {
        void openDocument(custom.detail.docId, "edit", custom.detail.line ?? null);
      }
    };
    window.addEventListener(EDIT_KNOWLEDGE_DOC_EVENT, handler);
    return () => window.removeEventListener(EDIT_KNOWLEDGE_DOC_EVENT, handler);
  }, []);

  function handleSave() {
    if (!activeDoc) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await updateKnowledgeDocument({
        docId: activeDoc.id,
        baseId,
        title: editTitle,
        content: editContent,
      });
      if (res.ok) {
        setModalMode(null);
        setActiveDoc(null);
        setFocusLine(null);
        router.refresh();
        const divRes = await analyzeKnowledgeBaseDivergencesAction(baseId).catch(() => null);
        if (divRes?.ok && divRes.divergences.length > 0) {
          setCheckedDocsCount(divRes.checkedDocsCount);
          setDivergences(divRes.divergences);
          setDivergenceModalOpen(true);
        }
      } else {
        setFeedback(res.error || "Erro ao salvar alterações.");
      }
    });
  }

  function handleDelete() {
    if (!docToDelete) return;
    setDeleteError(null);
    startTransition(async () => {
      const res = await deleteKnowledgeDocument(docToDelete.id, baseId).catch(() => null);
      if (!res?.ok) {
        setDeleteError(res?.error ?? "Não foi possível excluir a fonte. Tente novamente.");
        return;
      }
      setDocToDelete(null);
      router.refresh();
    });
  }

  return (
    <>
      <div className="card divide-y divide-zinc-100 overflow-hidden shadow-sm">
        {documents.map((doc) => {
          const isImage = doc.source_type === "image";
          const displayDate = doc.updated_at || doc.created_at;
          return (
            <div
              key={doc.id}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-zinc-50/50 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                {isImage && doc.file_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={doc.file_url}
                    alt={doc.title}
                    className="h-11 w-11 shrink-0 rounded-xl object-cover border border-zinc-200"
                  />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 font-bold border border-brand-100 uppercase text-xs">
                    {isImage ? <ImageIcon className="h-4 w-4" /> : doc.source_type}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openDocument(doc.id, "view")}
                      className="font-semibold text-sm text-zinc-900 hover:text-brand-700 truncate text-left"
                    >
                      {doc.title}
                    </button>
                    {doc.file_url && (
                      <a
                        href={doc.file_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-brand-600 hover:text-brand-800 shrink-0"
                        title="Abrir link / imagem original"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 mt-0.5">
                    <span>{Math.round((doc.file_size || 0) / 1024)} KB</span>
                    <span>•</span>
                    <span>{doc.chunks_count} trechos indexados</span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {new Date(displayDate).toLocaleDateString("pt-BR")}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openDocument(doc.id, "view")}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
                  title="Visualizar conteúdo"
                >
                  <Eye className="h-3.5 w-3.5" /> Visualizar
                </button>
                <button
                  type="button"
                  onClick={() => openDocument(doc.id, "edit")}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-50 transition-colors"
                  title="Editar conteúdo"
                >
                  <Edit3 className="h-3.5 w-3.5" /> Editar
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setDeleteError(null);
                    setDocToDelete(doc);
                  }}
                  className="text-zinc-400 hover:text-red-600 p-1.5 transition-colors disabled:opacity-50"
                  title="Excluir documento"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={docToDelete !== null}
        title="Excluir fonte de conhecimento?"
        confirmLabel="Excluir fonte"
        danger
        pending={pending}
        error={deleteError}
        onConfirm={handleDelete}
        onClose={() => setDocToDelete(null)}
      >
        <p>
          A fonte <strong className="break-words text-zinc-900">{docToDelete?.title}</strong> será removida desta base e
          seus agentes de IA deixarão de consultá-la. Esta ação não pode ser desfeita.
        </p>
      </ConfirmDialog>

      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-xl border border-zinc-200 overflow-hidden flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100">
              <div className="flex items-center gap-2 min-w-0">
                <span className="rounded bg-brand-50 px-2 py-0.5 text-[11px] font-bold uppercase text-brand-700">
                  {activeDoc?.source_type || "DOC"}
                </span>
                <h3 className="font-semibold text-sm text-zinc-900 truncate">
                  {modalMode === "edit" ? "Editar Documento" : activeDoc?.title || "Visualizar Documento"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {loadingDoc ? (
                <div className="flex items-center justify-center py-12 text-zinc-500 text-sm gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Carregando conteúdo...
                </div>
              ) : activeDoc ? (
                <>
                  {activeDoc.source_type === "image" && activeDoc.file_url && (
                    <div className="rounded-xl overflow-hidden border border-zinc-200 bg-zinc-50 flex justify-center p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={activeDoc.file_url}
                        alt={activeDoc.title}
                        className="max-h-64 rounded-lg object-contain"
                      />
                    </div>
                  )}

                  {modalMode === "edit" ? (
                    <>
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-zinc-700">Título</label>
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="input w-full text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-xs font-medium text-zinc-700">
                            {activeDoc.source_type === "image"
                              ? "Descrição / Palavras-chave da foto (usada pela IA para encontrar e enviar a foto)"
                              : "Conteúdo indexado pela IA"}
                          </label>
                          {focusLine && (
                            <span className="rounded bg-amber-100 border border-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                              Divergência apontada na linha {focusLine}
                            </span>
                          )}
                        </div>
                        <textarea
                          rows={12}
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                          className="input w-full text-sm font-mono leading-relaxed"
                        />
                      </div>
                      {feedback && (
                        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{feedback}</p>
                      )}
                    </>
                  ) : (
                    <div className="space-y-3">
                      <div className="text-xs text-zinc-500">
                        Última atualização:{" "}
                        {new Date(activeDoc.updated_at).toLocaleString("pt-BR")}
                      </div>
                      <pre className="whitespace-pre-wrap rounded-xl bg-zinc-50 border border-zinc-200 p-4 text-xs text-zinc-800 font-sans leading-relaxed">
                        {activeDoc.content || "(Sem conteúdo textual)"}
                      </pre>
                    </div>
                  )}
                </>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-zinc-100 bg-zinc-50">
              {modalMode === "view" && activeDoc && (
                <button
                  type="button"
                  onClick={() => setModalMode("edit")}
                  className="btn-secondary text-xs flex items-center gap-1.5"
                >
                  <Edit3 className="h-3.5 w-3.5" /> Editar Documento
                </button>
              )}
              {modalMode === "edit" && (
                <button
                  type="button"
                  disabled={pending || !editTitle.trim() || !editContent.trim()}
                  onClick={handleSave}
                  className="btn-primary text-xs flex items-center gap-1.5 disabled:opacity-50"
                >
                  {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  Salvar e Reindexar
                </button>
              )}
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="btn-secondary text-xs"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
      <KnowledgeDivergenceModal
        open={divergenceModalOpen}
        checkedDocsCount={checkedDocsCount}
        divergences={divergences}
        onClose={() => setDivergenceModalOpen(false)}
        onEditDocument={(docId, line) => {
          void openDocument(docId, "edit", line);
        }}
      />
    </>
  );
}
