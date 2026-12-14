"use client";

import { useState, useTransition } from "react";
import { Lock, Save, Sparkles } from "lucide-react";
import { saveWorkspaceFeaturesAction } from "@/app/app/company/features-actions";
import {
  WORKSPACE_FEATURES,
  isFeatureEnabled,
  type WorkspaceFeatureKey,
} from "@/lib/workspace/feature-keys";
import { Badge } from "@/components/ui/page";
import { Feedback } from "@/components/ui/Modal";

export function WorkspaceFeaturesTab({
  initialSettings,
  canEdit,
  isAdmin,
}: {
  initialSettings: Record<string, unknown> | null | undefined;
  canEdit: boolean;
  isAdmin: boolean;
}) {
  const [features, setFeatures] = useState<Record<WorkspaceFeatureKey, boolean>>(() =>
    Object.fromEntries(
      WORKSPACE_FEATURES.map((f) => [f.key, isFeatureEnabled(initialSettings, f.key)]),
    ) as Record<WorkspaceFeatureKey, boolean>,
  );
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const hasAnyAvailable = WORKSPACE_FEATURES.some((f) => f.available);

  function toggleFeature(key: WorkspaceFeatureKey, available: boolean, adminOnly: boolean) {
    if (!available || !canEdit || (adminOnly && !isAdmin)) return;
    setFeatures((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function handleSave() {
    setFeedback(null);
    const availablePayload = Object.fromEntries(
      WORKSPACE_FEATURES.filter((f) => f.available && (!f.adminOnly || isAdmin)).map((f) => [
        f.key,
        Boolean(features[f.key]),
      ]),
    ) as Partial<Record<WorkspaceFeatureKey, boolean>>;

    startTransition(async () => {
      const res = await saveWorkspaceFeaturesAction({ features: availablePayload });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setFeedback({ ok: true, text: "Configurações de recursos da empresa salvas com sucesso." });
    });
  }

  return (
    <div className="space-y-4">
      <div className="card space-y-4 p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-zinc-900">
              <Sparkles className="h-4 w-4 text-brand-600" />
              Recursos e IA por Empresa
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Cada módulo nasce desligado por padrão e só afeta esta empresa quando ativado.
            </p>
          </div>
          {canEdit && hasAnyAvailable && (
            <button
              type="button"
              disabled={pending}
              onClick={handleSave}
              className="btn-primary text-xs"
            >
              <Save className="h-4 w-4" />
              {pending ? "Salvando..." : "Salvar recursos"}
            </button>
          )}
        </div>

        <Feedback message={feedback} onClose={() => setFeedback(null)} />

        {!canEdit && (
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
            Visualização somente leitura. Apenas usuários com permissão de administração da empresa podem alterar estes recursos.
          </div>
        )}

        <div className="divide-y divide-zinc-100">
          {WORKSPACE_FEATURES.map((f) => {
            const enabled = Boolean(features[f.key]);
            const lockedByRole = f.adminOnly && !isAdmin;
            const disabled = pending || !f.available || !canEdit || lockedByRole;

            return (
              <div
                key={f.key}
                className="flex flex-col gap-3 py-4 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-900">{f.label}</span>
                    <Badge className="bg-zinc-100 text-zinc-600">{f.package}</Badge>
                    {!f.available ? (
                      <Badge className="bg-amber-50 text-amber-700">Em breve</Badge>
                    ) : enabled ? (
                      <Badge className="bg-emerald-50 text-emerald-700">Ativo</Badge>
                    ) : (
                      <Badge className="bg-zinc-100 text-zinc-500">Desligado</Badge>
                    )}
                    {f.adminOnly && (
                      <Badge className="bg-brand-50 text-brand-700">
                        <Lock className="h-3 w-3" /> Administrador
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-zinc-500">{f.description}</p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={f.label}
                    disabled={disabled}
                    onClick={() => toggleFeature(f.key, f.available, f.adminOnly)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-50 ${
                      enabled
                        ? "border-brand-600 bg-brand-600"
                        : "border-zinc-300 bg-zinc-200"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition ${
                        enabled ? "translate-x-5" : "translate-x-1"
                      }`}
                    />
                  </button>
                  <span className="w-16 text-xs font-medium text-zinc-600">
                    {!f.available ? "Em breve" : enabled ? "Ligado" : "Desligado"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
