"use client";

import { useState, useTransition } from "react";
import { Blocks, Building2, CheckCircle2, Search, ShieldCheck, XCircle } from "lucide-react";
import {
  toggleEmpreendimentoRelationshipAction,
  toggleWorkspaceModuleAction,
} from "@/app/app/admin/actions";
import { GLOBAL_ADMIN_MODULES, type GlobalModuleKey } from "@/lib/workspace/global-modules";

export interface AdminModuleWorkspaceRow {
  workspaceId: string;
  workspaceName: string;
  slug: string | null;
  ownerEmail: string;
  isActive?: boolean;
  modules: Record<GlobalModuleKey, boolean>;
}

export interface AdminModuleEmpreendimentoRow {
  id: string;
  nome: string;
  slug: string;
  workspaceName: string;
  ativo: boolean;
  relationshipEnabled: boolean;
}

export function AdminModulesManager({
  initialWorkspaces,
  initialEmpreendimentos = [],
}: {
  initialWorkspaces: AdminModuleWorkspaceRow[];
  initialEmpreendimentos?: AdminModuleEmpreendimentoRow[];
}) {
  const [rows, setRows] = useState<AdminModuleWorkspaceRow[]>(initialWorkspaces);
  const [empRows, setEmpRows] = useState<AdminModuleEmpreendimentoRow[]>(initialEmpreendimentos);
  const [query, setQuery] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [, startTransition] = useTransition();

  const filtered = rows.filter((r) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      r.workspaceName.toLowerCase().includes(q) ||
      (r.slug ?? "").toLowerCase().includes(q) ||
      r.ownerEmail.toLowerCase().includes(q)
    );
  });

  function handleToggle(workspaceId: string, moduleKey: GlobalModuleKey, nextEnabled: boolean) {
    const token = `${workspaceId}:${moduleKey}`;
    setBusyKey(token);
    setFeedback(null);

    startTransition(async () => {
      const res = await toggleWorkspaceModuleAction({
        workspaceId,
        moduleKey,
        enabled: nextEnabled,
      });
      setBusyKey(null);

      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }

      setRows((prev) =>
        prev.map((row) =>
          row.workspaceId === workspaceId
            ? { ...row, modules: { ...row.modules, [moduleKey]: res.enabled } }
            : row,
        ),
      );

      const wsName = rows.find((r) => r.workspaceId === workspaceId)?.workspaceName ?? "Empresa";
      const modLabel = GLOBAL_ADMIN_MODULES.find((m) => m.key === moduleKey)?.label ?? moduleKey;
      setFeedback({
        ok: true,
        text: `${modLabel} ${res.enabled ? "ativado" : "desativado"} para ${wsName}.`,
      });
    });
  }

  function handleToggleEmpreendimento(empId: string, nextEnabled: boolean) {
    const token = `emp:${empId}`;
    setBusyKey(token);
    setFeedback(null);

    startTransition(async () => {
      const res = await toggleEmpreendimentoRelationshipAction({
        empreendimentoId: empId,
        enabled: nextEnabled,
      });
      setBusyKey(null);

      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }

      setEmpRows((prev) =>
        prev.map((emp) =>
          emp.id === empId ? { ...emp, relationshipEnabled: res.enabled } : emp,
        ),
      );

      const empName = empRows.find((e) => e.id === empId)?.nome ?? "Empreendimento";
      setFeedback({
        ok: true,
        text: `Módulo Relacionamento ${res.enabled ? "ativado" : "desativado"} para ${empName}.`,
      });
    });
  }

  return (
    <div className="space-y-6">
      {/* Resumo dos módulos gerenciados */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {GLOBAL_ADMIN_MODULES.map((mod) => {
          const activeCount = rows.filter((r) => r.modules[mod.key]).length;
          return (
            <div key={mod.key} className="card p-5 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                    <Blocks className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-zinc-900">{mod.label}</div>
                    <div className="text-[11px] text-zinc-500">{mod.category}</div>
                  </div>
                </div>
                <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-700">
                  {activeCount} / {rows.length} ativas
                </span>
              </div>
              <p className="text-xs text-zinc-600 leading-relaxed">{mod.description}</p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {mod.affectedRoutes.map((route) => (
                  <code
                    key={route}
                    className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600"
                  >
                    {route}
                  </code>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Feedback */}
      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <XCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Filtro + Tabela por empresa */}
      <div className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-zinc-900 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-amber-600" />
              Ativação de Módulos por Empresa
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Quando desativado, o módulo fica oculto no menu lateral e sem processamento interno, público ou por webhook.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar empresa, slug ou e-mail..."
              className="input w-full pl-8 text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-4 py-3">Empresa / Workspace</th>
                {GLOBAL_ADMIN_MODULES.map((mod) => (
                  <th key={mod.key} className="px-4 py-3 text-center">
                    {mod.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={1 + GLOBAL_ADMIN_MODULES.length}
                    className="px-4 py-8 text-center text-zinc-400"
                  >
                    Nenhuma empresa encontrada para o filtro informado.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => (
                  <tr key={row.workspaceId} className="hover:bg-zinc-50/50 transition-colors">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600">
                          <Building2 className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-zinc-900 truncate flex items-center gap-1.5">
                            <span>{row.workspaceName}</span>
                            {row.isActive === false && (
                              <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500">
                                Inativa
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-500 truncate">
                            {row.slug ? `/${row.slug}` : row.workspaceId.slice(0, 8)} · {row.ownerEmail}
                          </div>
                        </div>
                      </div>
                    </td>
                    {GLOBAL_ADMIN_MODULES.map((mod) => {
                      const enabled = Boolean(row.modules[mod.key]);
                      const isBusy = busyKey === `${row.workspaceId}:${mod.key}`;
                      return (
                        <td key={mod.key} className="px-4 py-3.5 text-center">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            disabled={isBusy}
                            onClick={() => handleToggle(row.workspaceId, mod.key, !enabled)}
                            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                              enabled
                                ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                                : "border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-100"
                            } disabled:opacity-50`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${
                                enabled ? "bg-emerald-500" : "bg-zinc-300"
                              }`}
                            />
                            {isBusy ? "Salvando..." : enabled ? "Ativado" : "Desativado"}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Controle por Empreendimento (CMS / Unidades do Grupo) */}
      {empRows.length > 0 && (
        <div className="card overflow-hidden">
          <div className="border-b border-zinc-100 p-4">
            <h2 className="text-sm font-bold text-zinc-900 flex items-center gap-2">
              <Building2 className="h-4 w-4 text-brand-600" />
              Módulo de Relacionamento por Empreendimento (CMS)
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Controla a exibição dos cards de Chamados via IA, Radar de Melhorias, Economia de Atendimento e Chamados &amp; SLA para cada empreendimento.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-100 bg-zinc-50/70 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Empreendimento</th>
                  <th className="px-4 py-3">Workspace Vinculado</th>
                  <th className="px-4 py-3 text-center">Módulo Relacionamento</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {empRows.map((emp) => {
                  const isBusy = busyKey === `emp:${emp.id}`;
                  return (
                    <tr key={emp.id} className="hover:bg-zinc-50/50 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-zinc-900">{emp.nome}</div>
                        <div className="text-[11px] text-zinc-500">/{emp.slug}</div>
                      </td>
                      <td className="px-4 py-3 text-zinc-600">{emp.workspaceName}</td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={emp.relationshipEnabled}
                          disabled={isBusy}
                          onClick={() => handleToggleEmpreendimento(emp.id, !emp.relationshipEnabled)}
                          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                            emp.relationshipEnabled
                              ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                              : "border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-100"
                          } disabled:opacity-50`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              emp.relationshipEnabled ? "bg-emerald-500" : "bg-zinc-300"
                            }`}
                          />
                          {isBusy ? "Salvando..." : emp.relationshipEnabled ? "Ativado" : "Desativado"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
