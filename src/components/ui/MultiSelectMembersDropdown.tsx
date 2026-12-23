"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";

export interface MemberOptionItem {
  user_id: string;
  display_name: string | null;
  email: string | null;
  job_title?: string | null;
  subtitle?: string | null;
}

export function MultiSelectMembersDropdown({
  options,
  selectedIds,
  onChange,
  placeholder = "Selecionar profissionais...",
  searchPlaceholder = "Pesquisar profissional...",
  emptyText = "Nenhum profissional encontrado.",
  disabled = false,
}: {
  options: MemberOptionItem[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter((m) => {
      const hay = `${m.display_name ?? ""} ${m.email ?? ""} ${m.job_title ?? ""} ${m.subtitle ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, search]);

  const selectedItems = useMemo(
    () => options.filter((m) => selectedSet.has(m.user_id)),
    [options, selectedSet],
  );

  function toggle(userId: string) {
    if (selectedSet.has(userId)) {
      onChange(selectedIds.filter((id) => id !== userId));
    } else {
      onChange([...selectedIds, userId]);
    }
  }

  function remove(userId: string) {
    onChange(selectedIds.filter((id) => id !== userId));
  }

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`flex min-h-10 w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-left text-xs shadow-theme-xs transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-700 dark:bg-charcoal-900 ${
          open ? "border-brand-500 ring-2 ring-brand-500/15" : ""
        }`}
      >
        <div className="flex flex-1 flex-wrap items-center gap-1.5">
          {selectedItems.length === 0 ? (
            <span className="text-gray-400 dark:text-gray-500">{placeholder}</span>
          ) : (
            selectedItems.map((m) => (
              <span
                key={m.user_id}
                className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 dark:border-brand-800 dark:bg-brand-500/15 dark:text-brand-300"
              >
                <span className="max-w-[140px] truncate">
                  {m.display_name || m.email || m.user_id.slice(0, 8)}
                </span>
                {!disabled && (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={`Remover ${m.display_name || m.email || "profissional"}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      remove(m.user_id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.stopPropagation();
                        e.preventDefault();
                        remove(m.user_id);
                      }
                    }}
                    className="rounded hover:bg-brand-100 dark:hover:bg-brand-500/30"
                  >
                    <X className="h-3 w-3" />
                  </span>
                )}
              </span>
            ))
          )}
        </div>
        <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-theme-lg dark:border-gray-700 dark:bg-charcoal-900">
          <div className="border-b border-gray-100 p-2 dark:border-gray-800">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <input
                type="search"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-8 w-full rounded-lg border border-gray-200 bg-gray-50 pl-8 pr-2.5 text-xs text-gray-800 outline-none focus:border-brand-500 focus:bg-white dark:border-gray-700 dark:bg-charcoal-800 dark:text-white/90"
              />
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto p-1.5 custom-scrollbar">
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-gray-400">{emptyText}</div>
            ) : (
              filtered.map((m) => {
                const isSelected = selectedSet.has(m.user_id);
                const label = m.display_name || m.email || m.user_id.slice(0, 8);
                const initial = label.slice(0, 1).toUpperCase();
                return (
                  <button
                    key={m.user_id}
                    type="button"
                    onClick={() => toggle(m.user_id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                      isSelected
                        ? "bg-brand-50 text-brand-800 dark:bg-brand-500/15 dark:text-brand-200"
                        : "text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-white/5"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                        isSelected
                          ? "border-brand-500 bg-brand-500 text-white"
                          : "border-gray-300 bg-white dark:border-gray-600 dark:bg-charcoal-800"
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3" />}
                    </span>
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[10px] font-bold text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                      {initial}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{label}</div>
                      <div className="truncate text-[11px] text-gray-500 dark:text-gray-400">
                        {[m.email !== label ? m.email : null, m.job_title, m.subtitle]
                          .filter(Boolean)
                          .join(" · ") || "Profissional da empresa"}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between border-t border-gray-100 bg-gray-50/70 px-3 py-2 text-[11px] text-gray-500 dark:border-gray-800 dark:bg-white/[0.02] dark:text-gray-400">
            <span>
              {selectedIds.length} {selectedIds.length === 1 ? "selecionado" : "selecionados"}
            </span>
            <div className="flex items-center gap-2">
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="font-medium text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                >
                  Limpar
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
