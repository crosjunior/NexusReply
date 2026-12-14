"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Search } from "lucide-react";
import { importKnowledgeItemAction, searchKnowledgeBaseTextAction } from "@/app/app/knowledge/actions";

type SearchResponse = Awaited<ReturnType<typeof searchKnowledgeBaseTextAction>>;

export function KnowledgeSearchPanel({ baseId, limitReached }: { baseId: string; limitReached: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [searchedQuery, setSearchedQuery] = useState("");
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [searching, startSearch] = useTransition();
  const [saving, startSave] = useTransition();
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSaveMessage(null);
    startSearch(async () => {
      const res = await searchKnowledgeBaseTextAction({ baseId, query: q }).catch(() => ({
        ok: false,
        error: "Não foi possível pesquisar. Tente novamente.",
        results: [],
      }));
      setResponse(res);
      setSearchedQuery(q);
      if (res.ok && res.results.length === 0) {
        setNewTitle(q);
        setNewContent("");
      }
    });
  }

  function handleSave() {
    if (!newContent.trim()) return;
    setSaveMessage(null);
    startSave(async () => {
      const res = await importKnowledgeItemAction({
        baseId,
        item: { title: newTitle.trim() || searchedQuery, sourceType: "txt", content: newContent.trim() },
      }).catch(() => ({ ok: false, count: 0, error: "Não foi possível salvar. Tente novamente." }));
      if (!res.ok) {
        setSaveMessage({ ok: false, text: res.error || "Não foi possível salvar. Tente novamente." });
        return;
      }
      setSaveMessage({ ok: true, text: "Conteúdo adicionado à base." });
      setNewContent("");
      setResponse(null);
      router.refresh();
    });
  }

  const totalMatches = response?.results.reduce((n, r) => n + r.matches.length, 0) ?? 0;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-bold text-zinc-900 flex items-center gap-2">
          <Search className="h-4 w-4 text-brand-600" />
          Pesquisar na Base
        </h2>
        <span className="text-xs text-zinc-400">
          Confira se a base tem a informação que você procura, com o arquivo e a linha onde ela aparece
        </span>
      </div>

      <form onSubmit={handleSearch} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Digite uma palavra ou frase"
          className="input w-full text-sm bg-white"
        />
        <button type="submit" disabled={searching || !query.trim()} className="btn-primary shrink-0">
          {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          Pesquisar
        </button>
      </form>

      {response && !response.ok && (
        <div role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-800 border border-red-200">
          {response.error}
        </div>
      )}

      {response?.ok && response.results.length > 0 && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-500">
            {totalMatches} {totalMatches === 1 ? "ocorrência" : "ocorrências"} de “{searchedQuery}” em{" "}
            {response.results.length} {response.results.length === 1 ? "fonte" : "fontes"}
            {response.truncated && " (mostrando as primeiras 100)"}
          </p>
          {response.results.map((r) => (
            <div key={r.docId} className="card overflow-hidden shadow-sm">
              <div className="flex items-center gap-2 border-b border-zinc-100 bg-zinc-50 px-4 py-2">
                <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-brand-700">
                  {r.source_type}
                </span>
                <span className="truncate text-sm font-semibold text-zinc-900">{r.title}</span>
              </div>
              <ul className="divide-y divide-zinc-100">
                {r.matches.map((m, i) => (
                  <li key={i} className="flex gap-3 px-4 py-2 text-xs">
                    <span className="shrink-0 font-mono text-zinc-400">Linha {m.line}</span>
                    <span className="min-w-0 break-words text-zinc-700">
                      {m.snippet.slice(0, m.matchStart)}
                      <mark className="rounded bg-amber-200 px-0.5 text-zinc-900">
                        {m.snippet.slice(m.matchStart, m.matchEnd)}
                      </mark>
                      {m.snippet.slice(m.matchEnd)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {response?.ok && response.results.length === 0 && (
        <div className="card p-4 space-y-3 border-dashed border-zinc-200">
          <p className="text-sm text-zinc-700">
            Nenhuma fonte desta base menciona “{searchedQuery}”.
          </p>
          {limitReached ? (
            <p className="text-xs text-amber-800">
              A base atingiu o limite de fontes. Exclua uma fonte para adicionar este conteúdo.
            </p>
          ) : (
            <>
              <p className="text-xs text-zinc-500">Adicione a informação agora e ela passa a fazer parte da base.</p>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Título"
                className="input w-full text-xs bg-white"
              />
              <textarea
                rows={4}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="Escreva o conteúdo que deve constar na base..."
                className="input w-full text-xs bg-white"
              />
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !newContent.trim()}
                className="btn-primary"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Adicionar e salvar na base
              </button>
            </>
          )}
        </div>
      )}

      {saveMessage && (
        <div
          role="status"
          className={`rounded-xl p-3 text-xs border ${
            saveMessage.ok ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-red-50 text-red-800 border-red-200"
          }`}
        >
          {saveMessage.text}
        </div>
      )}
    </div>
  );
}
