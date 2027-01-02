"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Save,
  Webhook,
} from "lucide-react";
import { saveOkrWebhookConfigAction } from "@/app/app/admin/actions";

export interface OkrWebhookWorkspaceOption {
  id: string;
  name: string;
  slug: string | null;
  groupNames: string[];
  ownerEmail: string;
}

export function AdminOkrWebhookCard({
  initialDefaultWorkspaceId,
  workspaces,
  envFallbackWorkspaceId,
  webhookSecretConfigured,
}: {
  initialDefaultWorkspaceId: string | null;
  workspaces: OkrWebhookWorkspaceOption[];
  envFallbackWorkspaceId: string | null;
  webhookSecretConfigured: boolean;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(initialDefaultWorkspaceId ?? "");
  const [copiedId, setCopiedId] = useState(false);
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const selectedWorkspace = workspaces.find((w) => w.id === selectedId) ?? null;

  function handleSave() {
    setMsg(null);
    startTransition(async () => {
      const res = await saveOkrWebhookConfigAction({
        defaultWorkspaceId: selectedId.trim() || null,
      });
      if (!res.ok) {
        setMsg({ ok: false, text: res.error });
        return;
      }
      setSelectedId(res.defaultWorkspaceId ?? "");
      setMsg({
        ok: true,
        text: res.defaultWorkspaceId
          ? "Workspace padrão do webhook de OKRs atualizado."
          : "Workspace padrão removido. As requisições deverão informar workspace_id.",
      });
      router.refresh();
    });
  }

  async function handleCopyId() {
    if (!selectedId) return;
    try {
      await navigator.clipboard.writeText(selectedId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // ignora erro de clipboard em ambientes restritos
    }
  }

  return (
    <div className="card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
            <Webhook className="h-4 w-4 text-brand-600" />
            Webhook de Entrada — Diagnóstico de OKRs (Admin Global)
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            A plataforma suporta múltiplos workspaces (cada requisição pode enviar{" "}
            <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[11px] text-zinc-700">
              workspace_id
            </code>{" "}
            no JSON ou{" "}
            <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[11px] text-zinc-700">
              x-workspace-id
            </code>{" "}
            no header). Quando não informado, o sistema usa o padrão definido abaixo.
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
            webhookSecretConfigured
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-amber-200 bg-amber-50 text-amber-700"
          }`}
        >
          {webhookSecretConfigured ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" />
              NEXUSCRM_WEBHOOK_SECRET configurado
            </>
          ) : (
            <>
              <AlertTriangle className="h-3.5 w-3.5" />
              NEXUSCRM_WEBHOOK_SECRET pendente
            </>
          )}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="okr-default-workspace" className="label">
            Workspace / Empresa padrão
          </label>
          <select
            id="okr-default-workspace"
            className="input text-sm"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            <option value="">
              Nenhum padrão definido (exigir workspace_id na requisição)
            </option>
            {workspaces.map((ws) => {
              const details = [
                ws.groupNames.length > 0 ? `Grupo: ${ws.groupNames.join(", ")}` : null,
                ws.slug ? `/${ws.slug}` : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <option key={ws.id} value={ws.id}>
                  {ws.name}
                  {details ? ` (${details})` : ""}
                </option>
              );
            })}
          </select>
        </div>

        <div>
          <label className="label">Endpoint do webhook</label>
          <div className="flex h-10 items-center rounded-lg border border-zinc-200 bg-zinc-50 px-3 font-mono text-xs text-zinc-700">
            POST /api/webhooks/leads/okr-diagnostico
          </div>
        </div>
      </div>

      {selectedWorkspace && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
          <div className="min-w-0 truncate">
            <span className="font-semibold text-zinc-800">{selectedWorkspace.name}</span>
            <span className="mx-1.5 text-zinc-400">·</span>
            <span className="font-mono text-[11px] text-zinc-500">{selectedWorkspace.id}</span>
          </div>
          <button
            type="button"
            onClick={handleCopyId}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
          >
            {copiedId ? (
              <>
                <Check className="h-3 w-3 text-emerald-600" /> Copiado
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" /> Copiar UUID
              </>
            )}
          </button>
        </div>
      )}

      {!selectedId && envFallbackWorkspaceId && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
          Fallback de ambiente ativo: <code className="font-mono">{envFallbackWorkspaceId}</code>{" "}
          (via <code className="font-mono">NEXUSCRM_OKR_WORKSPACE_ID</code>). Ao salvar um padrão
          aqui, ele terá prioridade sobre a variável de ambiente.
        </div>
      )}

      {msg && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs font-medium ${
            msg.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {msg.text}
        </div>
      )}

      <button type="button" onClick={handleSave} disabled={pending} className="btn-primary text-xs">
        <Save className="h-3.5 w-3.5" /> Salvar Workspace Padrão
      </button>
    </div>
  );
}
