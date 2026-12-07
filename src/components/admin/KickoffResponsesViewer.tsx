"use client";

import { useState } from "react";
import { Download, FileText, Mail, Phone, Search, User, ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { formatKickoffMarkdown, type KickoffResponseRow } from "@/lib/kickoff/villamar-questions";

export function KickoffResponsesViewer({
  responses,
  publicUrl,
}: {
  responses: KickoffResponseRow[];
  publicUrl: string;
}) {
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(responses[0]?.id ?? null);

  const filtered = responses.filter((r) => {
    if (!search.trim()) return true;
    const s = search.trim().toLowerCase();
    return [r.name, r.email, r.role, r.phone].some((v) => v.toLowerCase().includes(s));
  });

  function downloadMarkdown(rows: KickoffResponseRow[], filename: string) {
    const md = formatKickoffMarkdown(rows);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por nome, cargo, e-mail ou telefone..."
            className="input w-full pl-9 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={publicUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary text-xs"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Abrir formulário público
          </a>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => downloadMarkdown(filtered, "kickoff-villamar-respostas.md")}
            className="btn-primary text-xs disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" /> Exportar tudo (.md)
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card p-10 text-center text-sm text-zinc-500">
          Nenhuma resposta de kickoff registrada ainda. Compartilhe o link público{" "}
          <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs">/kickoff</code> com os profissionais do projeto.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((r) => {
            const open = expandedId === r.id;
            return (
              <div key={r.id} className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-zinc-50/70">
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : r.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
                      <User className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-zinc-900">{r.name}</span>
                        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-semibold text-zinc-700">
                          {r.role}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500">
                        <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> {r.email}</span>
                        <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {r.phone}</span>
                        <span>
                          Enviado em {new Date(r.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        downloadMarkdown([r], `kickoff-villamar-${r.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`)
                      }
                      className="btn-secondary text-xs"
                    >
                      <FileText className="h-3.5 w-3.5" /> Exportar .md
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(open ? null : r.id)}
                      className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100"
                    >
                      {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {open && (
                  <div className="border-t border-zinc-200 bg-zinc-50/50 p-5 space-y-4">
                    {(Array.isArray(r.answers) ? r.answers : []).map((item, idx) => {
                      const prevSec = idx > 0 ? r.answers[idx - 1]?.section : "";
                      return (
                        <div key={item.id} className="space-y-1.5">
                          {item.section !== prevSec && (
                            <div className="mt-2 rounded-md border-l-4 border-brand-600 bg-white px-3 py-1.5 text-xs font-bold uppercase text-zinc-800 shadow-2xs">
                              {item.section}
                            </div>
                          )}
                          <div className="rounded-lg border border-zinc-200 bg-white p-3 text-xs">
                            <div className="font-bold text-zinc-900">{item.question}</div>
                            <div className="mt-1 whitespace-pre-wrap text-zinc-600">{item.answer}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
