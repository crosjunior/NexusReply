"use client";

import { Building2, FolderKanban, Lock } from "lucide-react";
import type { DomainOwnershipOptions, DomainVisibilityScope } from "@/lib/company/rules";

export interface CompanyOwnershipValue {
  workspaceId: string;
  visibilityScope: DomainVisibilityScope;
  sharedWorkspaceIds: string[];
  ownerGroupId: string | null;
}

export function CompanyOwnershipField({
  options,
  allowSharing = false,
  workspaceId,
  visibilityScope = "company",
  sharedWorkspaceIds = [],
  ownerGroupId = null,
  readOnly = false,
  onChange,
}: {
  options?: DomainOwnershipOptions | null;
  allowSharing?: boolean;
  workspaceId: string;
  visibilityScope?: DomainVisibilityScope;
  sharedWorkspaceIds?: string[];
  ownerGroupId?: string | null;
  readOnly?: boolean;
  onChange: (next: CompanyOwnershipValue) => void;
}) {
  if (!options) return null;

  const ownerName = options.companyNamesById[workspaceId] || options.activeCompanyName || "Empresa ativa";
  const otherWritableCompanies = options.writableCompanies.filter((c) => c.workspaceId !== workspaceId);
  const canShareWithCompanies = allowSharing && otherWritableCompanies.length > 0;
  const canShareWithWorkspace = allowSharing && options.managedGroups.length > 0;
  const showSharingControls = !readOnly && (canShareWithCompanies || canShareWithWorkspace);

  if (readOnly) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2.5 text-xs text-amber-900">
        <div className="flex items-center gap-2 font-semibold">
          <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span>Registro compartilhado · Empresa dona: {ownerName}</span>
        </div>
        <p className="mt-0.5 text-[11px] text-amber-700">
          Somente administradores com permissão de edição em {ownerName} podem alterar ou arquivar este item.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold text-zinc-700">
          <Building2 className="h-3.5 w-3.5 text-brand-600" />
          Domínio / Empresa responsável *
        </span>
        {options.writableCompanies.length <= 1 && (
          <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-zinc-800 border border-zinc-200">
            {ownerName}
          </span>
        )}
      </div>

      {options.writableCompanies.length > 1 && (
        <select
          className="input w-full bg-white text-xs"
          value={workspaceId}
          onChange={(e) => {
            const nextWs = e.target.value;
            onChange({
              workspaceId: nextWs,
              visibilityScope,
              sharedWorkspaceIds: sharedWorkspaceIds.filter((id) => id !== nextWs),
              ownerGroupId,
            });
          }}
        >
          {options.writableCompanies.map((c) => (
            <option key={c.workspaceId} value={c.workspaceId}>
              {c.name}
            </option>
          ))}
        </select>
      )}

      {showSharingControls && (
        <div className="space-y-2 border-t border-zinc-200/80 pt-2">
          <p className="text-[11px] font-medium text-zinc-600">Visibilidade deste cadastro:</p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() =>
                onChange({
                  workspaceId,
                  visibilityScope: "company",
                  sharedWorkspaceIds: [],
                  ownerGroupId: null,
                })
              }
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                visibilityScope === "company"
                  ? "border-brand-500 bg-brand-50 text-brand-800"
                  : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              Apenas esta empresa
            </button>

            {canShareWithCompanies && (
              <button
                type="button"
                onClick={() =>
                  onChange({
                    workspaceId,
                    visibilityScope: "selected_companies",
                    sharedWorkspaceIds,
                    ownerGroupId: null,
                  })
                }
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  visibilityScope === "selected_companies"
                    ? "border-brand-500 bg-brand-50 text-brand-800"
                    : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100"
                }`}
              >
                Selecionar empresas
              </button>
            )}

            {canShareWithWorkspace && (
              <button
                type="button"
                onClick={() =>
                  onChange({
                    workspaceId,
                    visibilityScope: "workspace_group",
                    sharedWorkspaceIds: [],
                    ownerGroupId: ownerGroupId || options.managedGroups[0]?.id || null,
                  })
                }
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  visibilityScope === "workspace_group"
                    ? "border-indigo-500 bg-indigo-50 text-indigo-800"
                    : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100"
                }`}
              >
                <FolderKanban className="h-3 w-3" />
                Todo o Workspace
              </button>
            )}
          </div>

          {visibilityScope === "selected_companies" && canShareWithCompanies && (
            <div className="space-y-1.5 rounded-lg border border-zinc-200 bg-white p-2.5">
              <p className="text-[11px] text-zinc-500">Compartilhar visualização também com:</p>
              <div className="flex flex-wrap gap-2">
                {otherWritableCompanies.map((c) => {
                  const checked = sharedWorkspaceIds.includes(c.workspaceId);
                  return (
                    <label
                      key={c.workspaceId}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const nextShared = e.target.checked
                            ? [...sharedWorkspaceIds, c.workspaceId]
                            : sharedWorkspaceIds.filter((id) => id !== c.workspaceId);
                          onChange({
                            workspaceId,
                            visibilityScope: "selected_companies",
                            sharedWorkspaceIds: nextShared,
                            ownerGroupId: null,
                          });
                        }}
                      />
                      <span>{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {visibilityScope === "workspace_group" && canShareWithWorkspace && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-2.5 py-2 text-[11px] text-indigo-900">
              {options.managedGroups.length > 1 ? (
                <div className="flex items-center gap-2">
                  <span>Workspace:</span>
                  <select
                    className="input bg-white text-xs py-1"
                    value={ownerGroupId || options.managedGroups[0]?.id || ""}
                    onChange={(e) =>
                      onChange({
                        workspaceId,
                        visibilityScope: "workspace_group",
                        sharedWorkspaceIds: [],
                        ownerGroupId: e.target.value,
                      })
                    }
                  >
                    {options.managedGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <span>
                  Disponível automaticamente para todas as empresas do Workspace{" "}
                  <strong>{options.managedGroups[0]?.name}</strong>.
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
