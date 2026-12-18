"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Route, Check, Loader2, Info, Bot, Lock, Crown } from "lucide-react";
import { saveChannelRoutingAction } from "@/app/app/settings/routing-actions";
import { AREA_META, SERVICE_AREAS, type ServiceArea } from "@/lib/crm/areas";
import { agentSupportsChannel } from "@/lib/agents/types";

export interface RoutingChannelItem {
  id: string;
  channel: "whatsapp" | "instagram";
  label: string;
  subtitle: string;
  areas: ServiceArea[];
  queueId: string | null;
  agentId: string | null;
  empreendimentoId?: string | null;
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
  areas?: ServiceArea[];
  channels?: string[];
  papel?: string | null;
  is_default_orchestrator?: boolean;
}

export interface RoutingEmpreendimentoOption {
  id: string;
  nome: string;
}

export function ChannelRoutingCard({
  channels,
  queues,
  agents,
  empreendimentos = [],
}: {
  channels: RoutingChannelItem[];
  queues: RoutingQueueOption[];
  agents: RoutingAgentOption[];
  empreendimentos?: RoutingEmpreendimentoOption[];
}) {
  const [rows, setRows] = useState<RoutingChannelItem[]>(channels);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  const defaultOrchestrator =
    agents.find((a) => a.is_default_orchestrator) ??
    agents.find((a) => a.papel === "orquestrador" && a.status === "active") ??
    agents.find((a) => a.papel === "orquestrador") ??
    null;

  if (rows.length === 0) {
    return (
      <div className="card p-8 text-center space-y-2">
        <Route className="mx-auto h-9 w-9 text-zinc-300" />
        <h3 className="text-sm font-bold text-zinc-900">Nenhum canal conectado para roteamento</h3>
        <p className="text-xs text-zinc-500">
          Conecte uma conta de WhatsApp ou Instagram na aba <strong>Conexões</strong> para configurar as áreas de atendimento, fila padrão e agente responsável.
        </p>
      </div>
    );
  }

  function updateRow(id: string, patch: Partial<RoutingChannelItem>) {
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function toggleArea(row: RoutingChannelItem, area: ServiceArea) {
    const has = row.areas.includes(area);
    if (has && row.areas.length === 1) return; // mantém ao menos 1 área selecionada
    const next = has ? row.areas.filter((a) => a !== area) : [...row.areas, area];
    // Quando passa a atender mais de 1 área, trava automaticamente no Orquestrador Padrão (Automático por canal)
    updateRow(row.id, {
      areas: next,
      ...(next.length > 1 ? { agentId: null } : {}),
    });
  }

  function handleSave(row: RoutingChannelItem) {
    setSavingId(row.id);
    setSavedId(null);
    setError(null);
    const effectiveAgentId = row.areas.length > 1 ? null : row.agentId;
    start(async () => {
      const res = await saveChannelRoutingAction({
        channel: row.channel,
        accountId: row.id,
        areas: row.areas,
        queueId: row.queueId,
        agentId: effectiveAgentId,
        empreendimentoId: row.empreendimentoId ?? null,
      });
      setSavingId(null);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (row.areas.length > 1 && row.agentId !== null) {
        updateRow(row.id, { agentId: null });
      }
      setSavedId(row.id);
      setTimeout(() => setSavedId((cur) => (cur === row.id ? null : cur)), 2500);
    });
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-100 text-brand-700">
            <Route className="h-4 w-4" />
          </span>
          Roteamento por Canal (Áreas, Fila Padrão e Agente Orquestrador)
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Configure cada número de WhatsApp ou conta do Instagram para atender uma única área ou operar em <strong>modo multi-atendimento</strong>.
        </p>
      </div>

      {/* Explicação clara de Fila Padrão e Orquestrador */}
      <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 text-xs text-sky-950 space-y-1.5">
        <div className="flex items-center gap-1.5 font-bold">
          <Info className="h-4 w-4 shrink-0 text-sky-600" />
          Como funciona a Fila Padrão e o Multi-atendimento?
        </div>
        <ul className="space-y-1 pl-5 list-disc text-sky-900">
          <li>
            <strong>Fila Padrão:</strong> é o departamento/equipe inicial que recebe as novas conversas daquele canal (ex.: <em>Comercial &amp; Locação</em> ou <em>Visitantes</em>). Se deixar <em>&quot;Sem fila fixa (Triagem automática)&quot;</em>, o atendimento entra sem fila definida até o agente ou equipe direcionar.{" "}
            <Link href="/app/queues" className="font-semibold underline hover:text-sky-700">
              Gerenciar filas →
            </Link>
          </li>
          <li>
            <strong>Mais de 1 Área selecionada:</strong> o campo de agente fica automaticamente travado no <strong>Agente Orquestrador Padrão (Automático por canal)</strong>, que identifica a intenção do usuário e busca automaticamente todos os agentes ativos configurados para atender aquelas áreas.
          </li>
        </ul>
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}

      <div className="card divide-y divide-zinc-100">
        {rows.map((row) => {
          const isMultiArea = row.areas.length > 1;
          const channelCompatibleAgents = agents.filter((a) =>
            agentSupportsChannel(a.channels, row.channel),
          );
          const selectedIncompatibleAgent =
            row.agentId && !channelCompatibleAgents.some((a) => a.id === row.agentId)
              ? agents.find((a) => a.id === row.agentId) ?? null
              : null;
          const matchingSpecialists = channelCompatibleAgents.filter((a) => {
            if (a.status !== "active") return false;
            if (a.is_default_orchestrator || a.papel === "orquestrador") return false;
            const agentAreas = a.areas && a.areas.length > 0 ? a.areas : [];
            return agentAreas.some((area) => row.areas.includes(area));
          });

          return (
            <div key={row.id} className="space-y-3 p-4">
              <div className="grid gap-3 sm:grid-cols-[1.2fr_1.3fr_1fr_1.2fr_auto] sm:items-start">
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
                  <label className="mb-1 block text-[10px] font-semibold uppercase text-zinc-400">
                    Áreas de atendimento ({row.areas.length})
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {SERVICE_AREAS.map((ak) => {
                      const active = row.areas.includes(ak);
                      const meta = AREA_META[ak];
                      return (
                        <button
                          key={ak}
                          type="button"
                          onClick={() => toggleArea(row, ak)}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                            active
                              ? meta.badgeClass
                              : "border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50"
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                          {meta.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[10px] font-semibold uppercase text-zinc-400">Fila padrão</label>
                  <select
                    value={row.queueId ?? ""}
                    onChange={(e) => updateRow(row.id, { queueId: e.target.value || null })}
                    className="input w-full py-1.5 text-xs"
                  >
                    <option value="">Sem fila fixa (Triagem)</option>
                    {queues.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase text-zinc-400">
                    {isMultiArea ? (
                      <>
                        <Lock className="h-3 w-3 text-indigo-600" />
                        Orquestrador Padrão (Fixo)
                      </>
                    ) : (
                      "Agente IA"
                    )}
                  </label>
                  {isMultiArea ? (
                    <div
                      className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 py-1.5 text-xs font-semibold text-indigo-900"
                      title="Canais com mais de 1 área usam obrigatoriamente o Agente Orquestrador Padrão em modo Automático por canal."
                    >
                      <Crown className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                      <span className="truncate">
                        {defaultOrchestrator
                          ? `${defaultOrchestrator.name} · Automático por canal`
                          : "Orquestrador Padrão · Automático por canal"}
                      </span>
                    </div>
                  ) : (
                    <select
                      value={row.agentId ?? ""}
                      onChange={(e) => updateRow(row.id, { agentId: e.target.value || null })}
                      className="input w-full py-1.5 text-xs"
                    >
                      <option value="">Automático por canal</option>
                      {selectedIncompatibleAgent && (
                        <option value={selectedIncompatibleAgent.id} disabled>
                          {selectedIncompatibleAgent.name} (não habilitado para este canal)
                        </option>
                      )}
                      {channelCompatibleAgents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                          {a.is_default_orchestrator ? " (Orquestrador Padrão)" : ""}
                          {a.status !== "active" ? " (pausado)" : ""}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="sm:pt-5">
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

              {empreendimentos.length > 0 && (
                <div className="sm:max-w-sm">
                  <label className="mb-1 block text-[10px] font-semibold uppercase text-zinc-400">
                    Unidade / Empreendimento do Canal
                  </label>
                  <select
                    value={row.empreendimentoId ?? ""}
                    onChange={(e) => updateRow(row.id, { empreendimentoId: e.target.value || null })}
                    className="input w-full py-1.5 text-xs"
                  >
                    <option value="">Todas as unidades (Triagem automática)</option>
                    {empreendimentos.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.nome}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {isMultiArea && (
                <div className="flex items-start gap-2 rounded-lg border border-indigo-200 bg-indigo-50/50 px-3 py-2.5 text-[11px] text-indigo-950">
                  <Bot className="mt-0.5 h-4 w-4 shrink-0 text-indigo-700" />
                  <div className="space-y-1">
                    <p>
                      <strong>Modo Multi-atendimento ativo (Automático por canal):</strong> como você selecionou{" "}
                      <strong>{row.areas.length} áreas</strong> neste canal, o{" "}
                      <strong>
                        Orquestrador Padrão
                        {defaultOrchestrator ? ` (${defaultOrchestrator.name})` : ""}
                      </strong>{" "}
                      é definido automaticamente e não pode ser alterado. Ele consulta todos os agentes ativos configurados para atender essas áreas.
                    </p>
                    <p className="text-indigo-800">
                      <strong>Agentes ativos compatíveis com estas áreas ({matchingSpecialists.length}):</strong>{" "}
                      {matchingSpecialists.length > 0
                        ? matchingSpecialists.map((a) => a.name).join(", ")
                        : "Nenhum agente especialista ativo encontrado para estas áreas — o Orquestrador Padrão responderá diretamente."}
                    </p>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
