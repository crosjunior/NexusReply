"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ChevronsUpDown, ChevronUp, ChevronDown, Search } from "lucide-react";

export type DataTableSortDirection = "asc" | "desc";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  sortable?: boolean;
  sortValue?: (row: T) => string | number | boolean | null | undefined;
  headerClassName?: string;
  cellClassName?: string;
  align?: "left" | "center" | "right";
  render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  defaultPageSize?: number;
  pageSizeOptions?: number[];
  defaultSortKey?: string;
  defaultSortDir?: DataTableSortDirection;
  emptyTitle?: string;
  emptyDescription?: string;
  headerTitle?: string;
  headerSubtitle?: string;
  headerActions?: ReactNode;
  toolbarExtra?: ReactNode;
  compact?: boolean;
  className?: string;
  rowClassName?: (row: T) => string;
}

export function DataTable<T>({
  data,
  columns,
  rowKey,
  searchPlaceholder = "Pesquisar...",
  searchFilter,
  defaultPageSize = 10,
  pageSizeOptions = [5, 10, 20, 50],
  defaultSortKey,
  defaultSortDir = "asc",
  emptyTitle = "Nenhum registro encontrado",
  emptyDescription,
  headerTitle,
  headerSubtitle,
  headerActions,
  toolbarExtra,
  compact = false,
  className = "",
  rowClassName,
}: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<string | null>(defaultSortKey ?? null);
  const [sortDir, setSortDir] = useState<DataTableSortDirection>(defaultSortDir);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !searchFilter) return data;
    return data.filter((row) => searchFilter(row, q));
  }, [data, query, searchFilter]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find((c) => c.key === sortKey);
    if (!col || !col.sortValue) return filtered;
    const getVal = col.sortValue;
    return [...filtered].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      let cmp = 0;
      if (typeof va === "number" && typeof vb === "number") {
        cmp = va - vb;
      } else {
        cmp = String(va).localeCompare(String(vb), "pt-BR", { sensitivity: "base", numeric: true });
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [filtered, sortKey, sortDir, columns]);

  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginated = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sorted.slice(start, start + pageSize);
  }, [sorted, safePage, pageSize]);

  const from = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const to = Math.min(total, safePage * pageSize);

  function toggleSort(key: string) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
    setPage(1);
  }

  const pageNumbers = useMemo(() => {
    const pages: (number | "...")[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (safePage > 3) pages.push("...");
      const start = Math.max(2, safePage - 1);
      const end = Math.min(totalPages - 1, safePage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (safePage < totalPages - 2) pages.push("...");
      pages.push(totalPages);
    }
    return pages;
  }, [safePage, totalPages]);

  const cellPad = compact ? "px-3.5 py-2.5" : "px-4 py-3";
  const headPad = compact ? "px-3.5 py-2.5" : "px-4 py-3";

  return (
    <div
      className={`overflow-hidden rounded-xl border border-gray-200 bg-white shadow-theme-xs dark:border-gray-800 dark:bg-charcoal-900 ${className}`}
    >
      {(headerTitle || headerActions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-gray-800">
          <div>
            {headerTitle && (
              <h2 className="text-sm font-semibold text-gray-900 dark:text-white/90">{headerTitle}</h2>
            )}
            {headerSubtitle && (
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{headerSubtitle}</p>
            )}
          </div>
          {headerActions && <div className="flex flex-wrap items-center gap-2">{headerActions}</div>}
        </div>
      )}

      {/* TailAdmin DataTable Toolbar */}
      <div className="flex flex-col gap-3 border-b border-gray-100 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-gray-800">
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <span>Mostrar</span>
          <div className="relative">
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              aria-label="Registros por página"
              className="h-9 appearance-none rounded-lg border border-gray-300 bg-white pl-3 pr-7 text-xs font-medium text-gray-800 shadow-theme-xs outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 dark:border-gray-700 dark:bg-charcoal-900 dark:text-white/90"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
          </div>
          <span>registros</span>
          {toolbarExtra}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={searchPlaceholder}
            className="h-9 w-full rounded-lg border border-gray-300 bg-white pl-9 pr-3 text-xs text-gray-800 shadow-theme-xs outline-none transition placeholder:text-gray-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 dark:border-gray-700 dark:bg-charcoal-900 dark:text-white/90 dark:placeholder:text-gray-500"
          />
        </div>
      </div>

      {/* Table Content */}
      <div className="max-w-full overflow-x-auto custom-scrollbar">
        <table className="w-full min-w-full border-collapse">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50/40 dark:border-gray-800 dark:bg-white/[0.02]">
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                const alignCls =
                  col.align === "center"
                    ? "text-center"
                    : col.align === "right"
                      ? "text-right"
                      : "text-left";
                const flexJustify =
                  col.align === "center"
                    ? "justify-center"
                    : col.align === "right"
                      ? "justify-end"
                      : "justify-between";
                return (
                  <th
                    key={col.key}
                    className={`border-r border-gray-100 last:border-r-0 ${headPad} ${alignCls} text-xs font-medium normal-case tracking-normal text-gray-600 dark:border-gray-800 dark:text-gray-400 ${col.headerClassName ?? ""}`}
                  >
                    {col.sortable && col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={`flex w-full items-center gap-1.5 ${flexJustify} transition hover:text-gray-900 dark:hover:text-white`}
                      >
                        <span className="font-medium">{col.header}</span>
                        <span className="shrink-0 text-gray-300 dark:text-gray-600">
                          {isSorted ? (
                            sortDir === "asc" ? (
                              <ChevronUp className="h-3.5 w-3.5 text-brand-500" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-brand-500" />
                            )
                          ) : (
                            <ChevronsUpDown className="h-3.5 w-3.5" />
                          )}
                        </span>
                      </button>
                    ) : (
                      <span className="font-medium">{col.header}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {paginated.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-4 py-10 text-center text-xs text-gray-500 dark:text-gray-400"
                >
                  <div className="font-medium text-gray-700 dark:text-gray-300">{emptyTitle}</div>
                  {emptyDescription && <p className="mt-1 text-gray-400">{emptyDescription}</p>}
                </td>
              </tr>
            ) : (
              paginated.map((row) => (
                <tr
                  key={rowKey(row)}
                  className={`transition-colors hover:bg-gray-50/80 dark:hover:bg-white/[0.02] ${rowClassName?.(row) ?? ""}`}
                >
                  {columns.map((col) => {
                    const alignCls =
                      col.align === "center"
                        ? "text-center"
                        : col.align === "right"
                          ? "text-right"
                          : "text-left";
                    return (
                      <td
                        key={col.key}
                        className={`border-b border-r border-gray-100 last:border-r-0 ${cellPad} ${alignCls} text-xs text-gray-700 dark:border-gray-800 dark:text-gray-300 ${col.cellClassName ?? ""}`}
                      >
                        {col.render(row)}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* TailAdmin DataTable Pagination Footer */}
      <div className="flex flex-col items-center justify-between gap-3 border-t border-gray-100 px-4 py-3.5 sm:flex-row dark:border-gray-800">
        <div className="text-xs text-gray-500 dark:text-gray-400">
          Mostrando <span className="font-medium text-gray-700 dark:text-gray-200">{from}</span> a{" "}
          <span className="font-medium text-gray-700 dark:text-gray-200">{to}</span> de{" "}
          <span className="font-medium text-gray-700 dark:text-gray-200">{total}</span> registros
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            aria-label="Página anterior"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 shadow-theme-xs transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:bg-charcoal-900 dark:text-gray-300 dark:hover:bg-white/5"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          {pageNumbers.map((item, idx) =>
            item === "..." ? (
              <span
                key={`ellipsis-${idx}`}
                className="flex h-8 w-8 items-center justify-center text-xs text-gray-400"
              >
                ...
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => setPage(item)}
                className={`flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-medium transition ${
                  safePage === item
                    ? "border-brand-500 bg-brand-500 text-white shadow-theme-xs"
                    : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-charcoal-900 dark:text-gray-300 dark:hover:bg-white/5"
                }`}
              >
                {item}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            aria-label="Próxima página"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 shadow-theme-xs transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700 dark:bg-charcoal-900 dark:text-gray-300 dark:hover:bg-white/5"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
