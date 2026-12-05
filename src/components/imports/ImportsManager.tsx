"use client";

import { useMemo, useState, useTransition } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  RotateCcw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { executeImport, exportObjectsCsv, rollbackImport } from "@/app/app/imports/actions";
import {
  OBJECT_FIELDS,
  autoMap,
  mapRows,
  parseTabular,
  type ImportObject,
} from "@/lib/crm/import";
import { fmtDateTime } from "@/lib/crm/format";
import { Badge, EmptyState, StatCard } from "@/components/ui/page";
import { Feedback, Field } from "@/components/ui/Modal";

export interface ImportHistoryRow {
  id: string;
  object: string;
  file_name: string | null;
  status: string;
  dedupe_strategy: string;
  total_rows: number;
  created_rows: number;
  updated_rows: number;
  skipped_rows: number;
  error_rows: number;
  errors: { row: number; message: string }[];
  created_ids: string[];
  created_at: string;
}

export interface QualityMetrics {
  totalContacts: number;
  missingEmail: number;
  missingPhone: number;
  duplicateEmails: number;
  duplicatePhones: number;
  totalCompanies: number;
  missingCnpj: number;
}

const OBJECT_LABELS: Record<ImportObject, string> = {
  contacts: "Contatos",
  companies: "Empresas",
  products: "Produtos e Serviços",
  deals: "Negócios",
};

const SAMPLE_CSV: Record<ImportObject, string> = {
  contacts: "Nome;Email;Telefone;Empresa;Cargo;Origem;Tags\nMariana Costa;mariana@acme.com.br;11999990001;Acme Tech;Diretora;indicacao;vip;b2b",
  companies: "Razao Social;Nome Fantasia;CNPJ;Segmento;Porte;Email\nAcme Tecnologia Ltda;Acme;11222333000181;Software;Medio;contato@acme.com.br",
  products: "Nome;SKU;Tipo;Categoria;Preco;Recorrencia\nPlano Enterprise;ENT-01;service;SaaS;2490,00;monthly",
  deals: "Titulo;Valor;Email do contato;Origem\nImplantacao Nexus;18500,00;mariana@acme.com.br;inbound",
};

export function ImportsManager({
  history,
  quality,
  canImport,
  canRollback,
}: {
  history: ImportHistoryRow[];
  quality: QualityMetrics;
  canImport: boolean;
  canRollback: boolean;
}) {
  const [object, setObject] = useState<ImportObject>("contacts");
  const [fileName, setFileName] = useState("contatos.csv");
  const [rawText, setRawText] = useState("");
  const [mapping, setMapping] = useState<Record<number, string>>({});
  const [dedupe, setDedupe] = useState<"skip" | "update" | "create">("skip");
  const [pending, start] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [rowErrors, setRowErrors] = useState<{ row: number; message: string }[]>([]);

  const parsed = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseTabular(rawText, fileName);
  }, [rawText, fileName]);

  const preview = useMemo(() => {
    if (!parsed || "error" in parsed) return [];
    return mapRows(parsed, mapping, object).slice(0, 8);
  }, [parsed, mapping, object]);

  const previewErrors = useMemo(() => {
    if (!parsed || "error" in parsed) return 0;
    return mapRows(parsed, mapping, object).filter((r) => r.errors.length > 0).length;
  }, [parsed, mapping, object]);

  function loadText(text: string, name: string, targetObj: ImportObject = object) {
    setRawText(text);
    setFileName(name);
    setRowErrors([]);
    const p = parseTabular(text, name);
    if (!("error" in p)) {
      setMapping(autoMap(p.headers, targetObj));
    }
  }

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => loadText(String(reader.result ?? ""), file.name);
    reader.readAsText(file, "UTF-8");
  }

  function handleObjectChange(next: ImportObject) {
    setObject(next);
    if (parsed && !("error" in parsed)) {
      setMapping(autoMap(parsed.headers, next));
    }
  }

  function handleExecute() {
    if (!rawText.trim()) return;
    setFeedback(null);
    setRowErrors([]);
    start(async () => {
      const res = await executeImport({
        object,
        fileName,
        text: rawText,
        mapping,
        dedupeStrategy: dedupe,
      });
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      const d = res.data!;
      setRowErrors(d.errors);
      setFeedback({
        ok: d.created + d.updated > 0 || d.errors.length === 0,
        text: `Importação concluída: ${d.created} criados, ${d.updated} atualizados, ${d.skipped} ignorados, ${d.errors.length} com erro.`,
      });
    });
  }

  function handleRollback(importId: string) {
    setFeedback(null);
    start(async () => {
      const res = await rollbackImport(importId);
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      setFeedback({ ok: true, text: `Rollback concluído: ${res.data?.reverted ?? 0} registros criados foram revertidos.` });
    });
  }

  function handleExport(target: ImportObject) {
    setFeedback(null);
    start(async () => {
      const res = await exportObjectsCsv(target);
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      const d = res.data!;
      const blob = new Blob(["\uFEFF" + d.csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = d.fileName;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({ ok: true, text: `Exportados ${d.count} registros para ${d.fileName} (protegido contra CSV injection).` });
    });
  }

  const fields = OBJECT_FIELDS[object];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard
          icon={ShieldCheck}
          label="Contatos cadastrados"
          value={quality.totalContacts}
          hint={`${quality.missingEmail} sem e-mail · ${quality.missingPhone} sem telefone`}
          tone="brand"
        />
        <StatCard
          icon={AlertTriangle}
          label="Possíveis duplicidades"
          value={quality.duplicateEmails + quality.duplicatePhones}
          hint={`${quality.duplicateEmails} e-mails · ${quality.duplicatePhones} telefones`}
          tone={quality.duplicateEmails + quality.duplicatePhones > 0 ? "amber" : "emerald"}
        />
        <StatCard
          icon={FileSpreadsheet}
          label="Empresas B2B"
          value={quality.totalCompanies}
          hint={`${quality.missingCnpj} sem CNPJ informado`}
          tone="sky"
        />
        <StatCard
          icon={History}
          label="Lotes importados"
          value={history.length}
          hint="Com histórico e rollback"
          tone="zinc"
        />
      </div>

      <Feedback message={feedback} onClose={() => setFeedback(null)} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card space-y-4 p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-zinc-900">Importar arquivo estruturado (CSV, TXT ou Markdown tabular)</h2>
              <p className="text-xs text-zinc-500">
                Mapeamento automático de cabeçalhos, validação por campo, deduplicação e normalização E.164/CNPJ.
              </p>
            </div>
            <button
              type="button"
              onClick={() => loadText(SAMPLE_CSV[object], `modelo-${object}.csv`, object)}
              className="btn-secondary text-xs"
            >
              Carregar exemplo ({OBJECT_LABELS[object]})
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Objeto de destino">
              <select className="input text-sm" value={object} onChange={(e) => handleObjectChange(e.target.value as ImportObject)}>
                {(Object.keys(OBJECT_LABELS) as ImportObject[]).map((k) => (
                  <option key={k} value={k}>
                    {OBJECT_LABELS[k]}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Se já existir (deduplicação)">
              <select className="input text-sm" value={dedupe} onChange={(e) => setDedupe(e.target.value as "skip" | "update" | "create")}>
                <option value="skip">Ignorar duplicado (recomendado)</option>
                <option value="update">Atualizar existente</option>
                <option value="create">Criar mesmo assim</option>
              </select>
            </Field>

            <Field label="Selecionar arquivo (.csv, .txt, .md)">
              <input type="file" accept=".csv,.txt,.md,.tsv" onChange={handleFile} className="input py-1.5 text-xs" />
            </Field>
          </div>

          <Field label="Ou cole os dados aqui (separados por vírgula, ponto-e-vírgula ou tabela Markdown)">
            <textarea
              rows={5}
              className="input font-mono text-xs"
              value={rawText}
              onChange={(e) => loadText(e.target.value, fileName || "colado.csv", object)}
              placeholder={SAMPLE_CSV[object]}
            />
          </Field>

          {parsed && "error" in parsed && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">{parsed.error}</div>
          )}

          {parsed && !("error" in parsed) && (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                <div className="mb-2 flex items-center justify-between text-xs font-bold text-zinc-700">
                  <span>Mapeamento de colunas ({parsed.headers.length} colunas · {parsed.rows.length} linhas detectadas)</span>
                  {previewErrors > 0 ? (
                    <span className="text-amber-700">{previewErrors} linha(s) com alerta de validação</span>
                  ) : (
                    <span className="text-emerald-700">Todas as linhas válidas</span>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {parsed.headers.map((h, idx) => (
                    <div key={idx} className="rounded-lg bg-white p-2 text-xs">
                      <div className="truncate font-semibold text-zinc-700" title={h}>
                        Coluna: {h || `#${idx + 1}`}
                      </div>
                      <select
                        className="input mt-1 text-xs"
                        value={mapping[idx] ?? ""}
                        onChange={(e) => setMapping((m) => ({ ...m, [idx]: e.target.value }))}
                      >
                        <option value="">(Ignorar coluna)</option>
                        {fields.map((f) => (
                          <option key={f.key} value={f.key}>
                            {f.label}
                            {f.required ? " *" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {preview.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-zinc-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-zinc-50 text-zinc-500">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        {fields.slice(0, 5).map((f) => (
                          <th key={f.key} className="px-3 py-2">
                            {f.label}
                          </th>
                        ))}
                        <th className="px-3 py-2">Validação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {preview.map((r) => (
                        <tr key={r.index}>
                          <td className="px-3 py-2 text-zinc-400">{r.index + 2}</td>
                          {fields.slice(0, 5).map((f) => (
                            <td key={f.key} className="max-w-36 truncate px-3 py-2 text-zinc-700">
                              {r.data[f.key] || "—"}
                            </td>
                          ))}
                          <td className="px-3 py-2">
                            {r.errors.length === 0 ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" /> OK
                              </span>
                            ) : (
                              <span className="text-red-600">{r.errors.join(", ")}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {canImport && (
                <button onClick={handleExecute} disabled={pending} className="btn-primary text-xs">
                  <Upload className="h-4 w-4" /> Executar importação ({parsed.rows.length} linhas)
                </button>
              )}
            </div>
          )}

          {rowErrors.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <div className="font-bold">Linhas com erro no último processamento:</div>
              <ul className="mt-1 list-disc pl-4">
                {rowErrors.slice(0, 10).map((e, i) => (
                  <li key={i}>
                    Linha {e.row}: {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="card space-y-3 p-5">
            <h3 className="text-sm font-bold text-zinc-900">Exportação segura (CSV)</h3>
            <p className="text-xs text-zinc-500">
              Todas as exportações aplicam proteção contra CSV injection e ficam registradas na trilha de auditoria.
            </p>
            <div className="grid gap-2">
              {(Object.keys(OBJECT_LABELS) as ImportObject[]).map((obj) => (
                <button
                  key={obj}
                  type="button"
                  disabled={pending}
                  onClick={() => handleExport(obj)}
                  className="btn-secondary justify-between text-xs"
                >
                  <span>Exportar {OBJECT_LABELS[obj]}</span>
                  <Download className="h-3.5 w-3.5" />
                </button>
              ))}
            </div>
          </div>

          <div className="card space-y-3 p-5">
            <h3 className="text-sm font-bold text-zinc-900">Histórico de importações</h3>
            {history.length === 0 ? (
              <EmptyState title="Nenhuma importação executada ainda" />
            ) : (
              <div className="space-y-2.5">
                {history.map((h) => (
                  <div key={h.id} className="rounded-xl border border-zinc-200 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-zinc-800">{h.file_name || OBJECT_LABELS[h.object as ImportObject] || h.object}</span>
                      <Badge
                        className={
                          h.status === "rolled_back"
                            ? "bg-zinc-100 text-zinc-600"
                            : h.error_rows > 0
                              ? "bg-amber-50 text-amber-700"
                              : "bg-emerald-50 text-emerald-700"
                        }
                      >
                        {h.status === "rolled_back" ? "Revertida" : h.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-zinc-500">
                      {OBJECT_LABELS[h.object as ImportObject] ?? h.object} · {h.created_rows} criados · {h.updated_rows} atualizados ·{" "}
                      {h.skipped_rows} ignorados · {h.error_rows} erros
                    </p>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-zinc-400">
                      <span>{fmtDateTime(h.created_at)}</span>
                      {canRollback && h.status !== "rolled_back" && (h.created_ids?.length ?? 0) > 0 && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => handleRollback(h.id)}
                          className="inline-flex items-center gap-1 font-semibold text-red-600 hover:underline"
                        >
                          <RotateCcw className="h-3 w-3" /> Rollback ({h.created_ids.length})
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
