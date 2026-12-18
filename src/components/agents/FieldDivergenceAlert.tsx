"use client";

import { AlertTriangle, Check, GitMerge, Loader2, FileText } from "lucide-react";
import type {
  AgentDivergence,
  DivergenceResolutionChoice,
} from "@/lib/agents/consistency";

interface FieldDivergenceAlertProps {
  divergence?: AgentDivergence;
  resolvingKey: string | null;
  onResolve: (divergence: AgentDivergence, choice: DivergenceResolutionChoice) => void;
}

export function FieldDivergenceAlert({
  divergence,
  resolvingKey,
  onResolve,
}: FieldDivergenceAlertProps) {
  if (!divergence) return null;

  const isResolvingThis = resolvingKey?.startsWith(`${divergence.fieldKey}:`) ?? false;

  return (
    <div
      id={`divergence-${divergence.fieldKey}`}
      className="mt-2 rounded-xl border border-amber-300 bg-amber-50/90 p-3 text-xs text-amber-950 shadow-xs space-y-2.5"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="font-bold text-amber-950">
            Divergência detectada entre o campo e as instruções
          </p>
          <p className="text-[11px] text-amber-900/90 mt-0.5 leading-relaxed">
            {divergence.reason}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
        <div className="rounded-lg border border-amber-200 bg-white/80 p-2">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-zinc-500">
            Valor no campo
          </span>
          <span className="mt-0.5 block font-semibold text-zinc-900 break-words">
            {divergence.fieldValueDisplay}
          </span>
        </div>
        <div className="rounded-lg border border-amber-200 bg-white/80 p-2">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-zinc-500">
            Nas instruções (Prompt)
          </span>
          <span className="mt-0.5 block font-semibold text-zinc-900 break-words">
            {divergence.promptValueDisplay}
          </span>
          {divergence.promptExcerpt &&
            divergence.promptExcerpt !== divergence.promptValueDisplay && (
              <span className="mt-1 block text-[10px] italic text-zinc-500 line-clamp-2">
                &ldquo;{divergence.promptExcerpt}&rdquo;
              </span>
            )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <button
          type="button"
          disabled={Boolean(resolvingKey)}
          onClick={() => onResolve(divergence, "keep_field")}
          className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-50 transition"
          title="Atualiza o texto das instruções para refletir o valor configurado neste campo"
        >
          {resolvingKey === `${divergence.fieldKey}:keep_field` ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Check className="h-3 w-3" />
          )}
          Manter o do campo
        </button>

        {divergence.canUsePrompt && (
          <button
            type="button"
            disabled={Boolean(resolvingKey)}
            onClick={() => onResolve(divergence, "use_prompt")}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50 transition"
            title="Atualiza este campo do formulário para corresponder ao que está nas instruções"
          >
            {resolvingKey === `${divergence.fieldKey}:use_prompt` ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <FileText className="h-3 w-3" />
            )}
            Usar o das instruções
          </button>
        )}

        {divergence.canMerge && (
          <button
            type="button"
            disabled={Boolean(resolvingKey)}
            onClick={() => onResolve(divergence, "merge")}
            className="inline-flex items-center gap-1 rounded-lg border border-brand-300 bg-brand-50 px-2.5 py-1.5 text-[11px] font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-50 transition"
            title="Combina as duas informações de forma coerente atualizando o campo e as instruções"
          >
            {resolvingKey === `${divergence.fieldKey}:merge` ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <GitMerge className="h-3 w-3" />
            )}
            Juntar os dois
          </button>
        )}

        {isResolvingThis && (
          <span className="text-[11px] text-amber-800 font-medium ml-1">
            Sincronizando...
          </span>
        )}
      </div>
    </div>
  );
}
