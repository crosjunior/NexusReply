"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";

interface PreviewItem {
  rowNumber: number;
  operation: "INCLUSÃO" | "ATUALIZAÇÃO" | "EXCLUSÃO" | null;
  rawOperation: string;
  status: "create" | "update" | "delete" | "duplicate" | "error";
  name: string;
  description: string;
  sku: string;
  reason?: string;
}

interface PreviewSummary {
  totalRows: number;
  toCreate: number;
  toUpdate: number;
  toDelete: number;
  duplicates: number;
  errors: number;
}

interface ApplySummary {
  created: number;
  updated: number;
  deleted: number;
  inactivated: number;
  duplicatesBlocked: number;
  errors: number;
}

export function ProductImportModal({
  open,
  targetWorkspaceId,
  onClose,
  onImported,
}: {
  open: boolean;
  targetWorkspaceId?: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<PreviewSummary | null>(null);
  const [items, setItems] = useState<PreviewItem[]>([]);
  const [applied, setApplied] = useState<ApplySummary | null>(null);

  function resetState() {
    setFile(null);
    setError(null);
    setSummary(null);
    setItems([]);
    setApplied(null);
  }

  function handleClose() {
    if (loading || applying) return;
    resetState();
    onClose();
  }

  async function handleFileSelect(selected: File | null) {
    setError(null);
    setSummary(null);
    setItems([]);
    setApplied(null);
    setFile(selected);
    if (!selected) return;

    setLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", selected);
      fd.append("mode", "preview");
      if (targetWorkspaceId) fd.append("target_workspace_id", targetWorkspaceId);

      const res = await fetch("/api/crm/products/import", { method: "POST", body: fd });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        summary?: PreviewSummary;
        items?: PreviewItem[];
      };
      if (!res.ok || !data.ok || !data.summary) {
        throw new Error(data.error || "Não foi possível ler a planilha.");
      }
      setSummary(data.summary);
      setItems(data.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao validar planilha.");
    } finally {
      setLoading(false);
    }
  }

  async function handleApply() {
    if (!file || !summary) return;
    setError(null);
    setApplying(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", "apply");
      if (targetWorkspaceId) fd.append("target_workspace_id", targetWorkspaceId);

      const res = await fetch("/api/crm/products/import", { method: "POST", body: fd });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        applied?: ApplySummary;
        items?: PreviewItem[];
      };
      if (!res.ok || !data.ok || !data.applied) {
        throw new Error(data.error || "Não foi possível concluir a importação.");
      }
      setApplied(data.applied);
      if (data.items) setItems(data.items);
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao importar produtos e serviços.");
    } finally {
      setApplying(false);
    }
  }

  const validActionCount = summary ? summary.toCreate + summary.toUpdate + summary.toDelete : 0;

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Importar Produtos e Serviços (Excel / CSV)"
      subtitle="Validação automática por Nome + Descrição e controle por coluna operacao (INCLUSÃO, ATUALIZAÇÃO, EXCLUSÃO)"
      size="xl"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={handleClose} disabled={loading || applying}>
            {applied ? "Fechar" : "Cancelar"}
          </button>
          {!applied && (
            <button
              type="button"
              className="btn-primary"
              disabled={loading || applying || !file || validActionCount === 0}
              onClick={handleApply}
            >
              {applying ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Aplicando importação...
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" /> Confirmar importação ({validActionCount})
                </>
              )}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Templates e Regras */}
        <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-indigo-950">
                <FileSpreadsheet className="h-4 w-4 text-indigo-600" />
                Planilha modelo completa (com todos os campos e link de imagem)
              </div>
              <p className="text-[11px] text-indigo-900/80">
                Use a coluna <strong>operacao</strong> com <code>INCLUSÃO</code>, <code>ATUALIZAÇÃO</code> ou{" "}
                <code>EXCLUSÃO</code>. A plataforma valida duplicidade e correspondência pelo{" "}
                <strong>nome + descrição</strong>.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <a
                href="/api/crm/products/template?format=xlsx"
                download="modelo-importacao-produtos-servicos.xlsx"
                className="btn-secondary bg-white text-xs"
              >
                <Download className="h-3.5 w-3.5" /> Modelo Excel (.xlsx)
              </a>
              <a
                href="/api/crm/products/template?format=csv"
                download="modelo-importacao-produtos-servicos.csv"
                className="btn-secondary bg-white text-xs"
              >
                <Download className="h-3.5 w-3.5" /> Modelo CSV (.csv)
              </a>
            </div>
          </div>
        </div>

        {/* Upload de Arquivo */}
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-zinc-300 bg-zinc-50/60 px-4 py-6 text-center transition hover:border-brand-400 hover:bg-brand-50/20">
          {loading ? (
            <>
              <Loader2 className="h-6 w-6 animate-spin text-brand-600" />
              <span className="font-medium text-zinc-700">Lendo e validando planilha...</span>
            </>
          ) : (
            <>
              <Upload className="h-6 w-6 text-zinc-400" />
              <span className="font-medium text-zinc-800">
                {file ? `Arquivo selecionado: ${file.name}` : "Clique para selecionar uma planilha (.xlsx, .xls ou .csv)"}
              </span>
              <span className="text-[11px] text-zinc-500">
                Itens duplicados (mesmo nome e descrição) são bloqueados automaticamente na inclusão.
              </span>
            </>
          )}
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            disabled={loading || applying}
            onChange={(e) => {
              const selected = e.target.files?.[0] ?? null;
              void handleFileSelect(selected);
              e.currentTarget.value = "";
            }}
          />
        </label>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-red-800">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {applied && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div className="space-y-0.5">
              <div className="font-semibold">Importação concluída!</div>
              <div className="text-[11px]">
                {applied.created} incluído(s) · {applied.updated} atualizado(s) · {applied.deleted} excluído(s)
                {applied.inactivated > 0 ? ` · ${applied.inactivated} inativado(s) (com chamados)` : ""} ·{" "}
                {applied.duplicatesBlocked} duplicado(s) bloqueado(s) · {applied.errors} erro(s).
              </div>
            </div>
          </div>
        )}

        {summary && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-emerald-700">Inclusões</div>
                <div className="text-lg font-bold text-emerald-800">{summary.toCreate}</div>
              </div>
              <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-sky-700">Atualizações</div>
                <div className="text-lg font-bold text-sky-800">{summary.toUpdate}</div>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-amber-700">Exclusões</div>
                <div className="text-lg font-bold text-amber-800">{summary.toDelete}</div>
              </div>
              <div className="rounded-lg border border-orange-200 bg-orange-50/70 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-orange-700">Duplicados</div>
                <div className="text-lg font-bold text-orange-800">{summary.duplicates}</div>
              </div>
              <div className="rounded-lg border border-red-200 bg-red-50/70 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-red-700">Erros</div>
                <div className="text-lg font-bold text-red-800">{summary.errors}</div>
              </div>
            </div>

            {items.length > 0 && (
              <div className="max-h-72 overflow-auto rounded-xl border border-zinc-200">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="sticky top-0 bg-zinc-100 text-[10px] font-semibold uppercase text-zinc-600">
                    <tr>
                      <th className="px-3 py-2">Linha</th>
                      <th className="px-3 py-2">Operação</th>
                      <th className="px-3 py-2">Nome</th>
                      <th className="px-3 py-2">Status / Validação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 bg-white">
                    {items.map((item) => {
                      const badge =
                        item.status === "create"
                          ? { label: "Incluir", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" }
                          : item.status === "update"
                          ? { label: "Atualizar", cls: "bg-sky-50 text-sky-700 border-sky-200" }
                          : item.status === "delete"
                          ? { label: "Excluir", cls: "bg-amber-50 text-amber-700 border-amber-200" }
                          : item.status === "duplicate"
                          ? { label: "Duplicado", cls: "bg-orange-50 text-orange-700 border-orange-200" }
                          : { label: "Erro", cls: "bg-red-50 text-red-700 border-red-200" };

                      return (
                        <tr key={`${item.rowNumber}-${item.name}`} className="hover:bg-zinc-50/70">
                          <td className="px-3 py-2 font-mono text-zinc-500">#{item.rowNumber}</td>
                          <td className="px-3 py-2 font-medium text-zinc-700">
                            {item.operation ?? (item.rawOperation || "—")}
                          </td>
                          <td className="max-w-[220px] px-3 py-2">
                            <div className="truncate font-semibold text-zinc-900">{item.name || "—"}</div>
                            {item.description && (
                              <div className="truncate text-[10px] text-zinc-500">{item.description}</div>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-start gap-1.5">
                              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}>
                                {item.status === "delete" && <Trash2 className="h-2.5 w-2.5" />}
                                {(item.status === "duplicate" || item.status === "error") && (
                                  <AlertTriangle className="h-2.5 w-2.5" />
                                )}
                                {badge.label}
                              </span>
                              {item.reason && <span className="text-zinc-600">{item.reason}</span>}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
