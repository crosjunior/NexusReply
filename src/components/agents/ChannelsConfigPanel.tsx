"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import {
  ArrowRight,
  Bot,
  Camera,
  Check,
  Crown,
  Globe,
  Info,
  Loader2,
  Lock,
  MessageCircle,
  Plug,
  Radio,
} from "lucide-react";
import { saveChannelRoutingAction } from "@/app/app/settings/routing-actions";
import { AREA_META, SERVICE_AREAS, type ServiceArea } from "@/lib/crm/areas";
import { agentSupportsChannel } from "@/lib/agents/types";
import type {
  RoutingAgentOption,
  RoutingEmpreendimentoOption,
  RoutingQueueOption,
} from "@/components/settings/ChannelRoutingCard";
import {
  ChannelFormTriggerCard,
  type FormOptionItem,
} from "@/components/forms/ChannelFormTriggerCard";
import type { ChannelFormTriggerRecord } from "@/lib/forms/types";

export type ChannelSubtabKey = "whatsapp" | "instagram" | "webchat";

export interface UnifiedChannelItem {
  id: string;
  channel: "whatsapp" | "instagram" | "webchat";
  label: string;
  subtitle: string;
  connectionLabel: string;
  connectionSubtab?: "whatsapp-evo" | "whatsapp-meta" | "instagram";
  areas: ServiceArea[];
  queueId: string | null;
  agentId: string | null;
  empreendimentoId?: string | null;
}

function navigateHub(tab: "agents" | "channels" | "connections", subtab?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("nexus:agents-hub-nav", { detail: { tab, subtab } }));
}

function SingleChannelRoutingCard({
  initialRow,
  queues,
  agents,
  empreendimentos,
  defaultOrchestrator,
  forms,
  formTriggers,
  relationshipEnabled = true,
}: {
  initialRow: UnifiedChannelItem;
  queues: RoutingQueueOption[];
  agents: RoutingAgentOption[];
  empreendimentos: RoutingEmpreendimentoOption[];
  defaultOrchestrator: RoutingAgentOption | null;
  forms: FormOptionItem[];
  formTriggers: ChannelFormTriggerRecord[];
  relationshipEnabled?: boolean;
}) {
  const availableAreas: readonly ServiceArea[] = relationshipEnabled ? SERVICE_AREAS : ["commercial"];
  const [row, setRow] = useState<UnifiedChannelItem>(initialRow);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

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

  function toggleArea(area: ServiceArea) {
    const has = row.areas.includes(area);
    if (has && row.areas.length === 1) return;
    const next = has ? row.areas.filter((a) => a !== area) : [...row.areas, area];
    setRow((cur) => ({
      ...cur,
      areas: next,
      ...(next.length > 1 ? { agentId: null } : {}),
    }));
  }

  function handleSave() {
    setError(null);
    setSaved(false);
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
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (row.areas.length > 1 && row.agentId !== null) {
        setRow((cur) => ({ ...cur, agentId: null }));
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    });
  }

  const badgeStyle =
    row.channel === "whatsapp"
      ? "bg-emerald-100 text-emerald-800"
      : row.channel === "instagram"
        ? "bg-pink-100 text-pink-800"
        : "bg-indigo-100 text-indigo-800";

  const badgeLabel =
    row.channel === "whatsapp"
      ? "WhatsApp"
      : row.channel === "instagram"
        ? "Instagram"
        : "Chatbot do Site";

  return (
    <div className="card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${badgeStyle}`}>
              {badgeLabel}
            </span>
            <h3 className="text-sm font-bold text-zinc-900 truncate">{row.label}</h3>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
              <Plug className="h-3 w-3" />
              {row.connectionLabel}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-zinc-500">{row.subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          {row.connectionSubtab && (
            <button
              type="button"
              onClick={() => navigateHub("connections", row.connectionSubtab)}
              className="btn-secondary text-[11px] py-1.5 px-2.5"
            >
              Gerenciar conexão
              <ArrowRight className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={handleSave}
            className="btn-primary text-xs py-1.5 px-3.5"
          >
            {pending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : saved ? (
              <>
                <Check className="h-3.5 w-3.5" /> Salvo
              </>
            ) : (
              "Salvar roteamento"
            )}
          </button>
        </div>
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="mb-1.5 block text-[10px] font-semibold uppercase text-zinc-400">
            Áreas de atendimento ({row.areas.length})
          </label>
          <div className="flex flex-wrap gap-1.5">
            {availableAreas.map((ak) => {
              const active = row.areas.includes(ak);
              const meta = AREA_META[ak];
              return (
                <button
                  key={ak}
                  type="button"
                  onClick={() => toggleArea(ak)}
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
          <p className="mt-1.5 text-[11px] text-zinc-400">
            Selecione 1 área para atendimento focado ou 2+ áreas para triagem pelo Orquestrador Padrão.
          </p>
        </div>

        <div>
          <label className="mb-1.5 flex items-center gap-1 text-[10px] font-semibold uppercase text-zinc-400">
            {isMultiArea ? (
              <>
                <Lock className="h-3 w-3 text-indigo-600" />
                Orquestrador Padrão (Fixo)
              </>
            ) : (
              "Agente IA do canal"
            )}
          </label>
          {isMultiArea ? (
            <div
              className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-semibold text-indigo-900"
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
            <>
              <select
                value={row.agentId ?? ""}
                onChange={(e) => setRow((cur) => ({ ...cur, agentId: e.target.value || null }))}
                className="input w-full py-2 text-xs"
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
              {selectedIncompatibleAgent ? (
                <p className="mt-1 text-[11px] font-medium text-amber-700">
                  O agente &ldquo;{selectedIncompatibleAgent.name}&rdquo; não está habilitado para {badgeLabel}. Selecione outro agente ou ative este canal no cadastro do agente.
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-zinc-400">
                  Exibindo apenas agentes habilitados para {badgeLabel}.
                </p>
              )}
            </>
          )}
        </div>

        {relationshipEnabled && (
          <div>
            <label className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase text-zinc-400">
              <span>Fila padrão</span>
              <Link href="/app/queues" className="text-[10px] font-semibold text-brand-600 hover:underline normal-case">
                Gerenciar filas →
              </Link>
            </label>
            <select
              value={row.queueId ?? ""}
              onChange={(e) => setRow((cur) => ({ ...cur, queueId: e.target.value || null }))}
              className="input w-full py-2 text-xs"
            >
              <option value="">Sem fila fixa (Triagem automática)</option>
              {queues.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {empreendimentos.length > 0 && (
        <div className="sm:max-w-md">
          <label className="mb-1.5 block text-[10px] font-semibold uppercase text-zinc-400">
            Unidade / Empreendimento do Canal
          </label>
          <select
            value={row.empreendimentoId ?? ""}
            onChange={(e) => setRow((cur) => ({ ...cur, empreendimentoId: e.target.value || null }))}
            className="input w-full py-2 text-xs"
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
        <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-[11px] text-indigo-950 space-y-1">
          <div className="flex items-start gap-2">
            <Bot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
            <span>
              <strong>Modo Multi-atendimento ({row.areas.length} áreas):</strong> o{" "}
              <strong>{defaultOrchestrator?.name ?? "Agente Orquestrador Padrão"}</strong> foi fixado automaticamente
              em modo <em>Automático por canal</em> e consulta todos os agentes ativos compatíveis com as áreas
              selecionadas.
            </span>
          </div>
          <div className="pl-5 text-indigo-800">
            {matchingSpecialists.length > 0 ? (
              <span>
                <strong>Agentes especialistas disponíveis para roteamento ({matchingSpecialists.length}):</strong>{" "}
                {matchingSpecialists.map((a) => a.name).join(" · ")}
              </span>
            ) : (
              <span>
                Nenhum agente especialista ativo específico para estas áreas — o Orquestrador Padrão conduzirá o
                atendimento diretamente.
              </span>
            )}
          </div>
        </div>
      )}

      <ChannelFormTriggerCard
        channel={row.channel}
        accountId={row.id}
        forms={forms}
        initialTriggers={formTriggers}
      />
    </div>
  );
}

export function ChannelsConfigPanel({
  initialChannel = "whatsapp",
  whatsappChannels,
  instagramChannels,
  webchatChannel,
  webchatEnabled,
  queues,
  agents,
  empreendimentos,
  forms = [],
  formTriggers = [],
  webchatConfigSlot,
  relationshipEnabled = true,
}: {
  initialChannel?: ChannelSubtabKey;
  whatsappChannels: UnifiedChannelItem[];
  instagramChannels: UnifiedChannelItem[];
  webchatChannel: UnifiedChannelItem;
  webchatEnabled: boolean;
  queues: RoutingQueueOption[];
  agents: RoutingAgentOption[];
  empreendimentos: RoutingEmpreendimentoOption[];
  forms?: FormOptionItem[];
  formTriggers?: ChannelFormTriggerRecord[];
  webchatConfigSlot: ReactNode;
  relationshipEnabled?: boolean;
}) {
  const [activeChannel, setActiveChannel] = useState<ChannelSubtabKey>(initialChannel);

  const defaultOrchestrator =
    agents.find((a) => a.is_default_orchestrator) ??
    agents.find((a) => a.papel === "orquestrador" && a.status === "active") ??
    agents.find((a) => a.papel === "orquestrador") ??
    null;

  function selectChannel(next: ChannelSubtabKey) {
    setActiveChannel(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", "channels");
      url.searchParams.set("channel", next);
      window.history.replaceState(null, "", url.toString());
    }
  }

  const tabs: Array<{
    id: ChannelSubtabKey;
    label: string;
    icon: typeof MessageCircle;
    badge: string | number | null;
    activeDot?: boolean;
    accentClass: string;
  }> = [
    {
      id: "whatsapp",
      label: "WhatsApp",
      icon: MessageCircle,
      badge: whatsappChannels.length > 0 ? whatsappChannels.length : null,
      activeDot: whatsappChannels.length > 0,
      accentClass: "text-emerald-600",
    },
    {
      id: "instagram",
      label: "Instagram",
      icon: Camera,
      badge: instagramChannels.length > 0 ? instagramChannels.length : null,
      activeDot: instagramChannels.length > 0,
      accentClass: "text-pink-600",
    },
    {
      id: "webchat",
      label: "Chatbot do Site",
      icon: Globe,
      badge: webchatEnabled ? "Ativo" : null,
      activeDot: webchatEnabled,
      accentClass: "text-indigo-600",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
            <Radio className="h-5 w-5 text-brand-600" />
            Canais de Atendimento
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Defina em cada canal (WhatsApp, Instagram e Chatbot do Site) qual conexão está vinculada, quais áreas ele atende, qual agente responde e a fila padrão.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigateHub("connections")}
          className="btn-secondary text-xs py-2 w-fit"
        >
          <Plug className="h-3.5 w-3.5" />
          Gerenciar conexões técnicas
        </button>
      </div>

      {/* Sub-abas dos 3 Canais */}
      <div
        role="tablist"
        aria-label="Canais de atendimento"
        className="flex flex-wrap gap-2 rounded-2xl border border-zinc-200 bg-zinc-50/90 p-1.5"
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const selected = activeChannel === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => selectChannel(t.id)}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition ${
                selected
                  ? "bg-navy-900 text-white shadow-sm ring-2 ring-brand-500/30"
                  : "text-zinc-600 hover:bg-white hover:text-zinc-900"
              }`}
            >
              <Icon className={`h-4 w-4 ${selected ? "text-cyan-electric" : t.accentClass}`} />
              <span>{t.label}</span>
              {t.badge !== null && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                    selected
                      ? "bg-white/15 text-cyan-electric"
                      : t.activeDot
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-zinc-200 text-zinc-700"
                  }`}
                >
                  {t.activeDot && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Dica rápida sobre o funcionamento dos canais */}
      <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 text-xs text-sky-950 flex items-start gap-2.5">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
        <p className="text-sky-900">
          <strong>Conexão vs. Canal:</strong> os números de WhatsApp e contas do Instagram são pareados na aba{" "}
          <button
            type="button"
            onClick={() => navigateHub("connections")}
            className="font-semibold underline hover:text-sky-700"
          >
            Conexões
          </button>
          . Aqui em <strong>Canais de Atendimento</strong> você define quem atende cada conexão (Áreas, Agente IA / Orquestrador Padrão e Fila padrão).
        </p>
      </div>

      {/* Conteúdo: WhatsApp */}
      <div className={activeChannel === "whatsapp" ? "space-y-4" : "hidden"}>
        {whatsappChannels.length === 0 ? (
          <div className="card p-8 text-center space-y-3">
            <MessageCircle className="mx-auto h-10 w-10 text-emerald-300" />
            <h3 className="text-sm font-bold text-zinc-900">Nenhuma conexão de WhatsApp ativa</h3>
            <p className="mx-auto max-w-md text-xs text-zinc-500">
              Conecte primeiro um número via WhatsApp (Evolution API) ou WhatsApp Oficial (Meta) na aba{" "}
              <strong>Conexões</strong> para configurar áreas, fila padrão e agente de atendimento.
            </p>
            <div>
              <button
                type="button"
                onClick={() => navigateHub("connections", "whatsapp-evo")}
                className="btn-primary text-xs"
              >
                <Plug className="h-3.5 w-3.5" />
                Conectar WhatsApp em Conexões →
              </button>
            </div>
          </div>
        ) : (
          whatsappChannels.map((ch) => (
            <SingleChannelRoutingCard
              key={ch.id}
              initialRow={ch}
              queues={queues}
              agents={agents}
              empreendimentos={empreendimentos}
              defaultOrchestrator={defaultOrchestrator}
              forms={forms}
              formTriggers={formTriggers}
              relationshipEnabled={relationshipEnabled}
            />
          ))
        )}
      </div>

      {/* Conteúdo: Instagram */}
      <div className={activeChannel === "instagram" ? "space-y-4" : "hidden"}>
        {instagramChannels.length === 0 ? (
          <div className="card p-8 text-center space-y-3">
            <Camera className="mx-auto h-10 w-10 text-pink-300" />
            <h3 className="text-sm font-bold text-zinc-900">Nenhuma conta do Instagram conectada</h3>
            <p className="mx-auto max-w-md text-xs text-zinc-500">
              Conecte sua conta profissional do Instagram na aba <strong>Conexões</strong> para configurar as áreas, fila padrão e agente IA que responderão DMs e interações.
            </p>
            <div>
              <button
                type="button"
                onClick={() => navigateHub("connections", "instagram")}
                className="btn-primary text-xs"
              >
                <Plug className="h-3.5 w-3.5" />
                Conectar Instagram em Conexões →
              </button>
            </div>
          </div>
        ) : (
          instagramChannels.map((ch) => (
            <SingleChannelRoutingCard
              key={ch.id}
              initialRow={ch}
              queues={queues}
              agents={agents}
              empreendimentos={empreendimentos}
              defaultOrchestrator={defaultOrchestrator}
              forms={forms}
              formTriggers={formTriggers}
              relationshipEnabled={relationshipEnabled}
            />
          ))
        )}
      </div>

      {/* Conteúdo: Chatbot do Site */}
      <div className={activeChannel === "webchat" ? "space-y-6" : "hidden"}>
        <SingleChannelRoutingCard
          initialRow={webchatChannel}
          queues={queues}
          agents={agents}
          empreendimentos={empreendimentos}
          defaultOrchestrator={defaultOrchestrator}
          forms={forms}
          formTriggers={formTriggers}
          relationshipEnabled={relationshipEnabled}
        />
        {webchatConfigSlot}
      </div>
    </div>
  );
}
