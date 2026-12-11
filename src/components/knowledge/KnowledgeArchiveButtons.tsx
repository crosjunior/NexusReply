"use client";

import { useState, useTransition } from "react";
import { Archive, ArchiveRestore, Loader2 } from "lucide-react";
import { archiveKnowledgeBase, restoreKnowledgeBase } from "@/app/app/knowledge/actions";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { KNOWLEDGE_RESTORE_DAYS } from "@/lib/knowledge/limits";

export function ArchiveKnowledgeBaseButton({ baseId, name }: { baseId: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function handleConfirm() {
    setError(null);
    start(async () => {
      // Em caso de sucesso a action redireciona para a aba de arquivadas
      const res = await archiveKnowledgeBase(baseId);
      if (res && !res.ok) setError(res.error);
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        className="btn-secondary text-xs flex items-center gap-1.5"
      >
        <Archive className="h-3.5 w-3.5" /> Arquivar Base
      </button>
      <ConfirmDialog
        open={open}
        title="Arquivar base de conhecimento?"
        confirmLabel="Arquivar base"
        pending={pending}
        error={error}
        onConfirm={handleConfirm}
        onClose={() => setOpen(false)}
      >
        <p>
          A base <strong className="text-zinc-900">{name}</strong> sairá da lista e seus agentes de IA deixarão de
          consultá-la.
        </p>
        <p>
          Você pode restaurá-la na aba <strong>Arquivadas</strong> em até {KNOWLEDGE_RESTORE_DAYS} dias. Depois desse
          prazo, ela e todas as suas fontes serão excluídas permanentemente.
        </p>
      </ConfirmDialog>
    </>
  );
}

export function RestoreKnowledgeBaseButton({ baseId }: { baseId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function handleRestore() {
    setError(null);
    start(async () => {
      const res = await restoreKnowledgeBase(baseId).catch(() => null);
      if (!res?.ok) setError(res?.error ?? "Não foi possível restaurar a base. Tente novamente.");
    });
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        disabled={pending}
        onClick={handleRestore}
        className="btn-secondary w-full text-xs flex items-center justify-center gap-1.5"
      >
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArchiveRestore className="h-3.5 w-3.5" />}
        Restaurar base
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
