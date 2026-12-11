"use client";

import { useMemo, useState } from "react";
import { MapPin, Phone, Clock, ExternalLink, Search } from "lucide-react";
import type { DiretorioItemRow } from "@/lib/cms/types";

export function PublicLpDirectoryClient({ items }: { items: DiretorioItemRow[] }) {
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const i of items) {
      if (i.categoria?.trim()) set.add(i.categoria.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedCategory !== "all" && (item.categoria || "").trim() !== selectedCategory) return false;
      if (!q) return true;
      const hay = [
        item.nome,
        item.categoria,
        item.subcategoria,
        item.localizacao,
        ...(item.apelidos_busca ?? []),
        ...(item.palavras_chave ?? []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [items, query, selectedCategory]);

  if (items.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-zinc-200 bg-white p-6 text-center text-sm text-zinc-500">
        Nenhum item cadastrado no diretório desta unidade ainda.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar loja, serviço, categoria ou palavra-chave..."
            className="input w-full pl-9 text-sm"
          />
        </div>
        {categories.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCategory("all")}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                selectedCategory === "all"
                  ? "bg-zinc-900 text-white"
                  : "border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
              }`}
            >
              Todas ({items.length})
            </button>
            {categories.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => setSelectedCategory(c)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                  selectedCategory === c
                    ? "bg-zinc-900 text-white"
                    : "border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((item) => (
          <article key={item.id} className="rounded-xl border border-zinc-200 bg-white p-4 shadow-2xs transition hover:border-zinc-300">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate font-semibold text-zinc-900">{item.nome}</h3>
                {(item.categoria || item.subcategoria) && (
                  <p className="text-xs text-zinc-500">
                    {[item.categoria, item.subcategoria].filter(Boolean).join(" • ")}
                  </p>
                )}
              </div>
              {item.logo_url && (
                <img
                  src={item.logo_url}
                  alt={item.nome}
                  className="h-10 w-10 rounded-lg border border-zinc-100 object-contain"
                />
              )}
            </div>
            {item.descricao_curta && (
              <p className="mt-2 line-clamp-2 text-xs text-zinc-600">{item.descricao_curta}</p>
            )}
            <div className="mt-3 space-y-1 text-xs text-zinc-500">
              {item.localizacao && (
                <p className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  {item.localizacao}
                </p>
              )}
              {item.horario_especifico && (
                <p className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  {item.horario_especifico}
                </p>
              )}
              {item.telefone_whatsapp && (
                <p className="flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  {item.telefone_whatsapp}
                </p>
              )}
            </div>
            {item.site_ou_instagram && (
              <a
                href={item.site_ou_instagram}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"
              >
                Acessar página <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </article>
        ))}
      </div>

      {filtered.length === 0 && (
        <p className="py-6 text-center text-sm text-zinc-500">
          Nenhum item encontrado para &ldquo;{query}&rdquo;.
        </p>
      )}
    </div>
  );
}
