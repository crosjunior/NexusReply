"use client";

import { useState, useTransition } from "react";
import { Route, Check, Loader2 } from "lucide-react";
import { saveChannelRoutingAction } from "@/app/app/settings/routing-actions";
import { AREA_META, SERVICE_AREAS, type ServiceArea } from "@/lib/crm/areas";

export interface RoutingChannelItem {
  id: string;
  channel: "whatsapp" | "instagram";
  label: string;
  subtitle: string;
  area: ServiceArea;
  queueId: string | null;
  agentId: string | null;
}

export interface RoutingQueueOption {
  id: string;
  name: string;
  area?: string | null;
}

export interface RoutingAgentOption {
  id: string;
  name: string;
  status: string;
}

export function ChannelRoutingCard({
  channels,
  queues,
  agents,
}: {
  channels: RoutingChannelItem[];
  queues: RoutingQueueOption[];
  agents: RoutingAgentOption[];
}) {
  const [rows, setRows] = useState<RoutingChannelItem[]>(channels);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  if (rows.length === 0) return null;

  function updateRow(id: string, patch: Partial<RoutingChannelItem>) {
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function handleSave(row: RoutingChannelItem) {
    setSavingId(row.id);
    setSavedId(null);
    setError(null);
    start(async () => {
      const res = await saveChannelRoutingAction({
        channel: row.channel,
        accountId: row.id,
        area: row.area,
        queueId: row.queueId,
        agentId: row.agentId,
      });
      setSavingId(null);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSavedId(row.id);
      setTimeout(() => setSavedId((cur) => (cur === row.id ? null : cur)), 2500);
    });
  }

  return (
    <div className="space-y-4 pt-4 border-t border-zinc-200">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-100 text-brand-700">
            <Route className="h-4 w-4" />
          </span>
          Roteamento por Canal (Área, Fila e Agente de IA)
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Defina para qual módulo (Comercial, Relacionamento B2B ou Visitantes), fila operacional e agente de IA cada número de WhatsApp ou conta do Instagram deve direcionar novos atendimentos.
        </p>
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}

      <div className="card divide-y divide-zinc-100">
        {rows.map((row) => (
          <div key={row.id} className="grid gap-3 p-4 sm:grid-cols-[1.3fr_1fr_1fr_1fr_auto] sm:items-center">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                    row.channel === "whatsapp" ? "bg-emerald-100 text-emerald-800" : "bg-pink-100 text-pink-800"
                  }`}
                >
                  {row.channel === "whatsapp" ? "WhatsApp" : "Instagram"}
                </span>
                <span className="truncate text-sm font-semibold text-zinc-900">{row.label}</span>
              </div>
              <div className="mt-0.5 truncate text-xs text-zinc-500">{row.subtitle}</div>
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-semibold uppercase text-zinc-400">Área padrão</label>
              <select
                value={row.area}
                onChange={(e) => updateRow(row.id, { area: e.target.value as ServiceArea })}
                className="input py-1.5 text-xs"
              >
                {SERVICE_AREAS.map((ak) => (
                  <option key={ak} value={ak}>
                    {AREA_META[ak].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-semibold uppercase text-zinc-400">Fila padrão</label>
              <select
                value={row.queueId ?? ""}
                onChange={(e) => updateRow(row.id, { queueId: e.target.value || null })}
                className="input py-1.5 text-xs"
              >
                <option value="">Sem fila fixa</option>
                {queues.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-semibold uppercase text-zinc-400">Agente IA</label>
              <select
                value={row.agentId ?? ""}
                onChange={(e) => updateRow(row.id, { agentId: e.target.value || null })}
                className="input py-1.5 text-xs"
              >
                <option value="">Automático por canal</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} {a.status !== "active" ? "(pausado)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:pt-4">
              <button
                type="button"
                disabled={savingId === row.id}
                onClick={() => handleSave(row)}
                className="btn-primary w-full justify-center px-3 py-1.5 text-xs sm:w-auto"
              >
                {savingId === row.id ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : savedId === row.id ? (
                  <>
                    <Check className="h-3.5 w-3.5" /> Salvo
                  </>
                ) : (
                  "Salvar"
                )}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
