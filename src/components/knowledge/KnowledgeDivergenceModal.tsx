"use client";

import { useState, useTransition } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FileWarning,
  Loader2,
  ShieldAlert,
  X,
} from "lucide-react";
import { analyzeKnowledgeBaseDivergencesAction } from "@/app/app/knowledge/actions";
import type { KnowledgeDivergence } from "@/lib/knowledge/divergence";

export const EDIT_KNOWLEDGE_DOC_EVENT = "nexus:edit-knowledge-doc";

export function dispatchEditKnowledgeDoc(docId: string, line?: number) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(EDIT_KNOWLEDGE_DOC_EVENT, {
      detail: { docId, line },
    }),
  );
}

interface KnowledgeDivergenceModalProps {
  open: boolean;
  checkedDocsCount: number;
  divergences: KnowledgeDivergence[];
  onClose: () => void;
  onEditDocument?: (docId: string, line: number) => void;
}

export function KnowledgeDivergenceModal({
  open,
  checkedDocsCount,
  divergences,
  onClose,
  onEditDocument,
}: KnowledgeDivergenceModalProps) {
  if (!open) return null;

  const highCount = divergences.filter((d) => d.severity === "high").length;

  function handleEdit(docId: string, line: number) {
    onClose();
    if (onEditDocument) {
      onEditDocument(docId, line);
    } else {
      dispatchEditKnowledgeDoc(docId, line);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kb-divergence-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-2xl">
        {/* Cabeçalho */}
        <div className="flex items-start justify-between gap-4 border-b border-amber-200 bg-amber-50/90 px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 border border-amber-200">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h3 id="kb-divergence-title" className="text-base font-bold text-zinc-900">
                Divergências encontradas na Base de Conhecimento
              </h3>
              <p className="mt-0.5 text-xs text-zinc-700 leading-relaxed">
                Seus documentos foram <strong>salvos normalmente</strong>, mas a verificação automática em{" "}
                <strong>{checkedDocsCount}</strong> {checkedDocsCount === 1 ? "documento" : "documentos"} detectou{" "}
                <strong className="text-amber-900">
                  {divergences.length} {divergences.length === 1 ? "divergência" : "divergências"}
                </strong>
                {highCount > 0 ? ` (${highCount} de alta prioridade)` : ""}. Revise e ajuste os documentos
                indicados abaixo para evitar respostas conflitantes do agente de IA.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar alerta de divergências"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-amber-100 hover:text-zinc-800 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Lista de Divergências */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {divergences.map((div, idx) => {
            const isHigh = div.severity === "high";
            return (
              <div
                key={div.id}
                className={`rounded-xl border ${
                  isHigh ? "border-red-200 bg-red-50/25" : "border-amber-200 bg-amber-50/25"
                } overflow-hidden`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-zinc-200/70 bg-white/80 px-4 py-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                          isHigh
                            ? "bg-red-100 text-red-800 border border-red-200"
                            : "bg-amber-100 text-amber-800 border border-amber-200"
                        }`}
                      >
                        <ShieldAlert className="h-3 w-3" />
                        {isHigh ? "Divergência Alta" : "Atenção"}
                      </span>
                      <span className="rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600">
                        {div.categoryLabel}
                      </span>
                      <span className="text-sm font-bold text-zinc-900">
                        {idx + 1}. {div.topic}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-700">{div.summary}</p>
                    <p className="text-[11px] text-zinc-600">
                      <strong className="text-zinc-800">Como resolver:</strong> {div.recommendation}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {div.distinctValues.map((v, vIdx) => (
                      <span
                        key={vIdx}
                        className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800"
                      >
                        {v}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Tabela de Ocorrências (Arquivo, Página, Linha e Trecho) */}
                <div className="divide-y divide-zinc-200/70 bg-white">
                  {div.occurrences.map((occ, oIdx) => (
                    <div
                      key={`${occ.docId}-${occ.line}-${oIdx}`}
                      className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between hover:bg-zinc-50/70 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-brand-700 border border-brand-100">
                            {occ.sourceType}
                          </span>
                          <span className="font-semibold text-zinc-900 break-all">{occ.docTitle}</span>
                          <span className="text-zinc-300">•</span>
                          <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] font-medium text-zinc-700">
                            {occ.pageLabel}
                          </span>
                          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 border border-amber-200">
                            Linha {occ.line}
                          </span>
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700">
                            Valor: {occ.value}
                          </span>
                        </div>
                        <p className="rounded-lg bg-zinc-50 border border-zinc-200/80 px-2.5 py-1.5 text-[11px] font-mono text-zinc-700 break-words leading-relaxed">
                          {occ.snippet}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleEdit(occ.docId, occ.line)}
                        className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-brand-200 bg-brand-50/70 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100 transition-colors"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Editar documento
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* Rodapé */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-zinc-50 px-6 py-3.5">
          <p className="text-xs text-zinc-500">
            Os arquivos já foram indexados. Clique em <strong>Editar documento</strong> para corrigir agora ou
            revise depois na lista de documentos.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="btn-primary text-xs px-4 py-2"
          >
            Entendi, vou revisar os documentos
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Botão manual para rodar a auditoria de divergências na base a qualquer momento.
 */
export function KnowledgeDivergenceCheckButton({ baseId }: { baseId: string }) {
  const [pending, startTransition] = useTransition();
  const [modalOpen, setModalOpen] = useState(false);
  const [checkedDocsCount, setCheckedDocsCount] = useState(0);
  const [divergences, setDivergences] = useState<KnowledgeDivergence[]>([]);
  const [cleanNotice, setCleanNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function handleCheck() {
    setCleanNotice(null);
    setErrorMsg(null);
    startTransition(async () => {
      const res = await analyzeKnowledgeBaseDivergencesAction(baseId);
      if (!res.ok) {
        setErrorMsg(res.error || "Falha ao verificar divergências.");
        return;
      }
      setCheckedDocsCount(res.checkedDocsCount);
      setDivergences(res.divergences);
      if (res.divergences.length > 0) {
        setModalOpen(true);
      } else {
        setCleanNotice(
          res.checkedDocsCount > 0
            ? `Nenhuma divergência detectada em ${res.checkedDocsCount} ${res.checkedDocsCount === 1 ? "documento analisado" : "documentos analisados"}.`
            : "Nenhum documento textual para analisar ainda.",
        );
      }
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCheck}
          disabled={pending}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors disabled:opacity-50"
        >
          {pending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <FileWarning className="h-3.5 w-3.5 text-amber-700" />
          )}
          Verificar divergências
        </button>

        {cleanNotice && (
          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            {cleanNotice}
          </span>
        )}
        {errorMsg && (
          <span className="text-xs font-medium text-red-600">{errorMsg}</span>
        )}
      </div>

      <KnowledgeDivergenceModal
        open={modalOpen}
        checkedDocsCount={checkedDocsCount}
        divergences={divergences}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}
