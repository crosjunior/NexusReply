import Link from "next/link";
import {
  Bot,
  Plus,
  Sparkles,
  BookOpen,
  Calendar,
  Trash2,
  Power,
  Edit3,
  History,
  Crown,
  Lock,
  Clock,
  Camera,
  Info,
  Radio,
} from "lucide-react";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { getCrmContext } from "@/lib/crm/context";
import { env } from "@/lib/env";
import { isGlobalModuleEnabled } from "@/lib/workspace/global-modules";
import { AREA_META, resolveChannelRouting } from "@/lib/crm/areas";
import {
  getVersionStatus,
  normalizeAgentAreas,
  type AgentGuardrails,
} from "@/lib/agents/types";
import { toggleAgentStatus, deleteAgent } from "./actions";
import { disconnectAccount } from "../actions";
import { listEvolutionConnections } from "../settings/evolution-actions";
import { AgentDashboardButton } from "@/components/agents/AgentDashboardButton";
import { AgentsHubTabs, type AgentsHubTabKey } from "@/components/agents/AgentsHubTabs";
import {
  ChannelsConfigPanel,
  type ChannelSubtabKey,
  type UnifiedChannelItem,
} from "@/components/agents/ChannelsConfigPanel";
import { ConfirmActionButton } from "@/components/ui/ConfirmActionButton";
import { EvolutionWhatsAppCard } from "@/components/settings/EvolutionWhatsAppCard";
import { WhatsAppCard } from "@/components/settings/WhatsAppCard";
import {
  CalendarConnectionsCard,
  type CalendarConnectionSummary,
} from "@/components/settings/CalendarConnectionsCard";
import { WorkspaceSmtpCard } from "@/components/settings/WorkspaceSmtpCard";
import {
  isGoogleCalendarConfigured,
  isMicrosoftCalendarConfigured,
} from "@/lib/calendar/providers";
import {
  WebchatConnectionCard,
  type ConnectedWhatsappNumberOption,
} from "@/components/settings/WebchatConnectionCard";
import {
  InstagramTestControls,
  type IgTestContact,
} from "@/components/settings/InstagramTestButton";
import type { RoutingAgentOption } from "@/components/settings/ChannelRoutingCard";
import type {
  ChannelFormTriggerRecord,
} from "@/lib/forms/types";
import type { FormOptionItem } from "@/components/forms/ChannelFormTriggerCard";
import { ensureDefaultMeetingForm } from "@/lib/forms/server";
import {
  ConnectionsTabs,
  type ConnectionTabId,
} from "@/components/settings/ConnectionsTabs";

export const dynamic = "force-dynamic";

const VALID_CONN_SUBTABS: readonly ConnectionTabId[] = [
  "whatsapp-evo",
  "whatsapp-meta",
  "instagram",
  "calendar",
];

const VALID_CHANNEL_SUBTABS: readonly ChannelSubtabKey[] = [
  "whatsapp",
  "instagram",
  "webchat",
];

export default async function AgentsPage({
  searchParams,
}: {
  searchParams?: Promise<{
    tab?: string;
    channel?: string;
    subtab?: string;
    connected?: string;
    error?: string;
  }>;
}) {
  const sp = (await searchParams) ?? {};
  const [{ supabase, workspaceId }, ctx] = await Promise.all([
    requireSession(),
    getCrmContext(),
  ]);
  const db = admin();

  const canViewAgents = ctx.can("agents", "R") || ctx.can("agents", "C");
  const canViewChannels = ctx.can("channels", "R") || ctx.can("channels", "C");

  const [
    agentsRes,
    igRes,
    evoConnections,
    cloudWaRes,
    allWaRes,
    igContactsRes,
    calRes,
    queuesRes,
    wsRes,
    empRes,
    webchatRes,
    formsRes,
    formTriggersRes,
  ] = await Promise.all([
    db
      .from("ai_agents")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("is_default_orchestrator", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("ig_accounts")
      .select("id, username, name, profile_picture_url, status, webhook_subscribed, token_expires_at")
      .eq("workspace_id", workspaceId)
      .neq("status", "disconnected"),
    listEvolutionConnections(),
    db
      .from("whatsapp_accounts")
      .select("id, phone_number_id, waba_id, display_phone_number, name, status")
      .eq("workspace_id", workspaceId)
      .eq("provider", "cloud")
      .not("phone_number_id", "like", "deleted:%")
      .order("created_at", { ascending: false }),
    db
      .from("whatsapp_accounts")
      .select("id, phone_number_id, display_phone_number, name, provider, status")
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .not("phone_number_id", "like", "deleted:%")
      .order("created_at", { ascending: false }),
    supabase
      .from("contacts")
      .select("id, igsid, username, name, window_expires_at")
      .eq("workspace_id", workspaceId)
      .not("igsid", "is", null)
      .order("last_interaction_at", { ascending: false, nullsFirst: false })
      .limit(20),
    db
      .from("calendar_connections")
      .select("id, provider, account_email, status, settings, access_token_enc")
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .order("updated_at", { ascending: false }),
    db.from("queues").select("id, name").eq("workspace_id", workspaceId).order("name"),
    db.from("workspaces").select("settings").eq("id", workspaceId).maybeSingle(),
    db
      .from("empreendimentos")
      .select("id, nome")
      .eq("workspace_id", workspaceId)
      .eq("ativo", true)
      .order("ordem", { ascending: true })
      .order("nome", { ascending: true }),
    db
      .from("webchat_configs")
      .select("is_enabled, show_on_landing_pages, landing_page_slugs")
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
    ensureDefaultMeetingForm(workspaceId)
      .catch(() => undefined)
      .then(() =>
        db
          .from("crm_forms")
          .select("id, title, slug, is_active")
          .eq("workspace_id", workspaceId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false }),
      ),
    db
      .from("channel_form_triggers")
      .select("*")
      .eq("workspace_id", workspaceId),
  ]);

  const list = agentsRes.data ?? [];
  const activeAgents = list.filter((a) => a.status === "active");
  const pausedAgents = list.filter((a) => a.status !== "active");

  const accounts = igRes.data ?? [];
  const cloudAccounts = cloudWaRes.data ?? [];
  const calendarConnections: CalendarConnectionSummary[] = (calRes.data ?? []).map((row) => ({
    id: String(row.id),
    provider: row.provider as "google" | "outlook",
    account_email: String(row.account_email),
    status: String(row.status),
    hasOAuth: Boolean((row as { access_token_enc?: string | null }).access_token_enc),
    settings: (row.settings as CalendarConnectionSummary["settings"]) ?? null,
  }));
  const googleOAuthConfigured = isGoogleCalendarConfigured();
  const microsoftOAuthConfigured = isMicrosoftCalendarConfigured();
  const igContacts = (igContactsRes.data ?? []).filter((c): c is IgTestContact => Boolean(c.igsid));
  const igWebhookUrl = `${env.appUrl}/api/webhooks/instagram`;
  const waWebhookUrl = `${env.appUrl}/api/webhooks/whatsapp`;
  const wsSettings = (wsRes.data?.settings as Record<string, unknown> | null) ?? null;

  const webchatEnabled = Boolean(webchatRes.data?.is_enabled);
  const webchatLpCount =
    webchatRes.data?.show_on_landing_pages && Array.isArray(webchatRes.data?.landing_page_slugs)
      ? webchatRes.data.landing_page_slugs.length
      : 0;

  const whatsappChannels: UnifiedChannelItem[] = (allWaRes.data ?? []).map((wa) => {
    const rule = resolveChannelRouting({ id: wa.id as string }, wsSettings, wa.id as string);
    const isEvo = wa.provider === "evolution";
    return {
      id: wa.id as string,
      channel: "whatsapp",
      label:
        (wa.name as string) ||
        (wa.display_phone_number as string) ||
        (wa.phone_number_id as string),
      subtitle:
        (wa.display_phone_number as string) || (isEvo ? "Evolution API" : "Meta Cloud API"),
      connectionLabel: isEvo ? "Evolution API · Conectada" : "Meta Cloud API · Conectada",
      connectionSubtab: isEvo ? "whatsapp-evo" : "whatsapp-meta",
      areas: rule.areas,
      queueId: rule.queue_id ?? null,
      agentId: rule.agent_id ?? null,
      empreendimentoId: rule.empreendimento_id ?? null,
    };
  });

  const instagramChannels: UnifiedChannelItem[] = accounts
    .filter((ig) => ig.status === "active")
    .map((ig) => {
      const rule = resolveChannelRouting({ id: ig.id as string }, wsSettings, ig.id as string);
      return {
        id: ig.id as string,
        channel: "instagram",
        label: `@${ig.username}`,
        subtitle: (ig.name as string) || "Instagram Direct",
        connectionLabel: "Instagram OAuth · Conectada",
        connectionSubtab: "instagram",
        areas: rule.areas,
        queueId: rule.queue_id ?? null,
        agentId: rule.agent_id ?? null,
        empreendimentoId: rule.empreendimento_id ?? null,
      };
    });

  const webchatRule = resolveChannelRouting(null, wsSettings, "webchat");
  const webchatChannel: UnifiedChannelItem = {
    id: "webchat",
    channel: "webchat",
    label: "Chatbot do Site & Landing Pages",
    subtitle:
      webchatEnabled && webchatLpCount > 0
        ? `Widget ativo · Publicado em ${webchatLpCount} Landing ${webchatLpCount === 1 ? "Page" : "Pages"}`
        : webchatEnabled
          ? "Widget ativo · Incorporável em sites externos e Landing Pages"
          : "Widget desativado · Ative abaixo para exibir no site ou Landing Pages",
    connectionLabel: webchatEnabled ? "Widget Ativo" : "Widget Inativo",
    areas: webchatRule.areas,
    queueId: webchatRule.queue_id ?? null,
    agentId: webchatRule.agent_id ?? null,
    empreendimentoId: webchatRule.empreendimento_id ?? null,
  };

  const seenWaDigits = new Set<string>();
  const connectedWhatsappNumbers: ConnectedWhatsappNumberOption[] = [];
  for (const wa of allWaRes.data ?? []) {
    const digits = String(wa.display_phone_number || "").replace(/\D/g, "");
    if (digits.length < 8 || seenWaDigits.has(digits)) continue;
    seenWaDigits.add(digits);
    connectedWhatsappNumbers.push({
      label: String(wa.name || wa.display_phone_number || digits),
      number: digits,
    });
  }

  const routingAgents: RoutingAgentOption[] = list.map((a) => {
    const guardrails = (a.guardrails || {}) as AgentGuardrails;
    return {
      id: String(a.id),
      name: String(a.name),
      status: String(a.status),
      areas: normalizeAgentAreas(a.areas, a.area, guardrails.area),
      channels: Array.isArray(a.channels) ? a.channels.map(String) : [],
      papel: a.papel ? String(a.papel) : null,
      is_default_orchestrator: Boolean(a.is_default_orchestrator),
    };
  });

  const evoActiveCount = evoConnections.filter((c) => c.status === "open").length;
  const metaActiveCount = cloudAccounts.filter((c) => c.status === "active").length;
  const igActiveCount = accounts.filter((a) => a.status === "active").length;
  const activeChannelsCount =
    whatsappChannels.length + instagramChannels.length + (webchatEnabled ? 1 : 0);
  const activeConnectionsCount =
    evoActiveCount + metaActiveCount + igActiveCount + calendarConnections.length;

  const isLegacyWebchatLink = sp.subtab === "webchat";
  const initialHubTab: AgentsHubTabKey = isLegacyWebchatLink
    ? "channels"
    : sp.tab === "channels" || sp.tab === "routing"
      ? "channels"
      : sp.tab === "connections"
        ? "connections"
        : sp.tab === "agents"
          ? "agents"
          : sp.connected || sp.error
            ? "connections"
            : "agents";

  const initialChannelSubtab: ChannelSubtabKey = isLegacyWebchatLink
    ? "webchat"
    : sp.channel && (VALID_CHANNEL_SUBTABS as readonly string[]).includes(sp.channel)
      ? (sp.channel as ChannelSubtabKey)
      : "whatsapp";

  const initialConnSubtab: ConnectionTabId =
    sp.subtab && (VALID_CONN_SUBTABS as readonly string[]).includes(sp.subtab)
      ? (sp.subtab as ConnectionTabId)
      : sp.connected?.toLowerCase().includes("instagram")
        ? "instagram"
        : sp.connected?.toLowerCase().includes("calendar") ||
            sp.connected?.toLowerCase().includes("google") ||
            sp.connected?.toLowerCase().includes("microsoft")
          ? "calendar"
          : "whatsapp-evo";

  const renderAgentCard = (agent: (typeof list)[number]) => {
    const guardrails = (agent.guardrails || {}) as AgentGuardrails;
    const versions = Array.isArray(guardrails.versions) ? guardrails.versions : [];
    const activeVer =
      guardrails.active_version ||
      versions.find((v) => v.is_active)?.version ||
      (versions.length > 0 ? versions[versions.length - 1].version : 1);
    const pendingVersionsCount = versions.filter((v) => getVersionStatus(v) === "pending").length;
    const isActive = agent.status === "active";
    const isDefaultOrch = Boolean(agent.is_default_orchestrator);
    const isOrch = agent.papel === "orquestrador";
    const agentAreas = normalizeAgentAreas(agent.areas, agent.area, guardrails.area);

    return (
      <div
        key={agent.id}
        className={`card p-5 flex flex-col justify-between space-y-4 transition ${
          isDefaultOrch
            ? "border-2 border-indigo-300 bg-gradient-to-br from-indigo-50/40 via-white to-white shadow-sm"
            : isActive
              ? "hover:border-zinc-300"
              : "bg-zinc-100 border-zinc-200"
        }`}
      >
        <div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  isActive ? "bg-blue-600 text-white" : "bg-zinc-400 text-white"
                }`}
              >
                ● {isActive ? "Ativo" : "Pausado"}
              </span>
              <span className="rounded-full bg-brand-50 border border-brand-200 px-2 py-0.2 text-[10px] font-bold text-brand-700">
                v{activeVer}
              </span>
              {isDefaultOrch ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                  <Crown className="h-2.5 w-2.5" /> Orquestrador Padrão
                </span>
              ) : isOrch ? (
                <span className="rounded-full bg-violet-50 border border-violet-200 px-2 py-0.5 text-[10px] font-semibold text-violet-700">
                  Orquestrador
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-1 text-xs shrink-0">
              {(agent.channels ?? []).map((ch: string) => (
                <span
                  key={ch}
                  className="rounded bg-zinc-100 px-1 py-0.5 text-[9px] font-bold uppercase text-zinc-600"
                >
                  {ch === "whatsapp" ? "WA" : ch === "instagram" ? "IG" : "CHAT"}
                </span>
              ))}
            </div>
          </div>

          <Link href={`/app/agents/${agent.id}`} className="group block">
            <h3 className="mt-3 text-base font-bold text-zinc-900 group-hover:text-brand-600 transition">
              {agent.name}
            </h3>
          </Link>
          {agent.role && <p className="text-xs text-zinc-500">{agent.role}</p>}

          {/* Áreas atendidas pelo agente */}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {agentAreas.map((ak) => (
              <span
                key={ak}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${AREA_META[ak].badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${AREA_META[ak].dotClass}`} />
                {AREA_META[ak].shortLabel}
              </span>
            ))}
          </div>

          {agent.objective_description && (
            <p className="mt-2.5 text-xs text-zinc-600 line-clamp-2">
              {agent.objective_description}
            </p>
          )}

          {pendingVersionsCount > 0 && (
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              {pendingVersionsCount}{" "}
              {pendingVersionsCount === 1
                ? "nova versão aguardando publicação"
                : "novas versões aguardando publicação"}
            </div>
          )}

          <div className="mt-4 pt-3 border-t border-zinc-100 space-y-1.5 text-xs text-zinc-500">
            <div className="flex items-center gap-1.5">
              <BookOpen className="h-3.5 w-3.5 text-brand-600" />
              <span>{(agent.knowledge_base_ids ?? []).length} bases de conhecimento</span>
            </div>
            {agent.calendar_connection_id && (
              <div className="flex items-center gap-1.5 text-emerald-600 font-medium">
                <Calendar className="h-3.5 w-3.5" />
                <span>Agendamento de reuniões ativo</span>
              </div>
            )}
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
              <History className="h-3 w-3" />
              <span>
                {versions.length || 1}{" "}
                {versions.length === 1 ? "versão gravada" : "versões gravadas"}
              </span>
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-zinc-100 flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/app/agents/${agent.id}`}
              className="btn-secondary text-[11px] py-1 px-2.5 flex items-center gap-1 font-semibold text-brand-700 bg-brand-50/70 hover:bg-brand-100 border-brand-200 transition"
            >
              <Edit3 className="h-3 w-3" />
              Editar
            </Link>

            <AgentDashboardButton agentId={agent.id} agentName={agent.name} />

            {isDefaultOrch ? (
              <span
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-semibold text-indigo-800"
                title="O Orquestrador Padrão é obrigatório e não pode ser pausado ou excluído."
              >
                <Lock className="h-3 w-3" />
                Obrigatório
              </span>
            ) : (
              <form
                action={toggleAgentStatus.bind(
                  null,
                  agent.id,
                  isActive ? "paused" : "active",
                )}
              >
                <button className="btn-secondary text-[11px] py-1 px-2.5 flex items-center gap-1">
                  <Power className="h-3 w-3" />
                  {isActive ? "Pausar" : "Ativar"}
                </button>
              </form>
            )}
          </div>

          {!isDefaultOrch && (
            <ConfirmActionButton
              action={deleteAgent.bind(null, agent.id)}
              title="Excluir agente de IA"
              description={`Tem certeza que deseja excluir permanentemente o agente "${agent.name}"? Todas as configurações e versões deste agente serão removidas.`}
              confirmLabel="Excluir agente"
              danger
              className="btn-ghost text-red-500 hover:text-red-700 text-xs p-1.5"
              buttonTitle="Excluir agente"
              ariaLabel={`Excluir agente ${agent.name}`}
            >
              <Trash2 className="h-4 w-4" />
            </ConfirmActionButton>
          )}
        </div>
      </div>
    );
  };

  const agentsPanel = (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-zinc-900">Agentes de Atendimento de IA</h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            O <strong>Orquestrador Padrão</strong> permanece sempre ativo para triagem multi-área e exige aprovação de um Administrador ao publicar novas versões.
          </p>
        </div>
        <Link href="/app/agents/new" className="btn-primary flex items-center gap-2 text-xs py-2 w-fit">
          <Plus className="h-4 w-4" /> Novo Agente de IA
        </Link>
      </div>

      {list.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-200 bg-white p-12 text-center">
          <Sparkles className="mx-auto h-12 w-12 text-zinc-300" />
          <h3 className="mt-4 text-base font-medium text-zinc-900">Nenhum agente criado ainda</h3>
          <p className="mt-1 text-sm text-zinc-500">
            Crie seu primeiro agente de atendimento no assistente passo a passo e conecte-o ao WhatsApp e Instagram.
          </p>
          <div className="mt-6">
            <Link href="/app/agents/new" className="btn-primary text-xs">
              + Iniciar Criação de Agente
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {[
            {
              key: "active",
              title: "Agentes Ativos",
              items: activeAgents,
              empty: "Nenhum agente ativo no momento.",
            },
            {
              key: "paused",
              title: "Agentes Pausados",
              items: pausedAgents,
              empty: "Nenhum agente pausado.",
            },
          ].map((group) => (
            <section key={group.key} className="space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    group.key === "active" ? "bg-blue-600" : "bg-zinc-400"
                  }`}
                />
                {group.title}
                <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-semibold text-zinc-600">
                  {group.items.length}
                </span>
              </h3>
              {group.items.length === 0 ? (
                <p className="rounded-xl border border-dashed border-zinc-200 p-4 text-xs text-zinc-400">
                  {group.empty}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {group.items.map(renderAgentCard)}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );

  const instagramPanel = (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-zinc-900 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 text-xs font-bold text-white shadow-xs">
            <Camera className="h-4 w-4" />
          </span>
          Conta do Instagram
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Conecte sua conta profissional do Instagram para automação de mensagens diretas e respostas a comentários.
        </p>
      </div>

      <div className="card divide-y divide-zinc-100">
        {accounts.map((a) => (
          <div key={a.id} className="p-4 space-y-3">
            <div className="flex items-center gap-3">
              {a.profile_picture_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={a.profile_picture_url}
                  alt=""
                  className="h-11 w-11 rounded-full object-cover shadow-xs"
                />
              ) : (
                <div className="h-11 w-11 rounded-full bg-gradient-to-tr from-pink-500 to-purple-600 flex items-center justify-center text-white text-xs font-bold">
                  {a.username.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-zinc-900">@{a.username}</span>
                  {a.status === "active" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                      <Radio className="h-2.5 w-2.5" />
                      Em uso no canal Instagram
                    </span>
                  )}
                </div>
                <div className="text-xs text-zinc-500">
                  {a.status === "active" ? (
                    <span className="text-emerald-600 font-medium">● Conectada e ativa</span>
                  ) : (
                    <span className="text-red-500 font-medium">● Token expirado — reconecte</span>
                  )}
                  {a.token_expires_at &&
                    ` · token até ${new Date(a.token_expires_at).toLocaleDateString("pt-BR")}`}
                </div>
              </div>
              <ConfirmActionButton
                action={disconnectAccount.bind(null, a.id)}
                title="Desconectar conta do Instagram"
                description={`Deseja desconectar a conta @${a.username}? Os fluxos vinculados a este perfil deixarão de responder até nova conexão.`}
                confirmLabel="Desconectar"
                danger
                className="btn-danger text-xs"
              >
                Desconectar
              </ConfirmActionButton>
            </div>

            {a.status === "active" && (
              <InstagramTestControls
                accountId={a.id}
                username={a.username}
                contacts={igContacts}
              />
            )}
          </div>
        ))}
        <div className="p-4">
          <a href="/api/instagram/connect" className="btn-primary">
            + Conectar nova conta do Instagram
          </a>
          <p className="mt-2 text-xs text-zinc-500">
            Você pode conectar múltiplas contas profissionais (Business ou Creator) do Instagram para rotear cada perfil para sua área ou equipe.
          </p>
        </div>
      </div>

      <div className="card space-y-3 p-5 text-sm">
        <h3 className="font-medium text-zinc-900">Configuração do Webhook do Instagram na Meta</h3>
        <p className="text-zinc-600 text-xs">No Meta App Dashboard → Instagram → Webhooks, use:</p>
        <div>
          <div className="label">Callback URL</div>
          <code className="block break-all rounded bg-zinc-100 px-2 py-1.5 text-xs text-zinc-800">
            {igWebhookUrl}
          </code>
        </div>
        <div>
          <div className="label">Verify token</div>
          <code className="block rounded bg-zinc-100 px-2 py-1.5 text-xs text-zinc-800">
            valor de INSTAGRAM_WEBHOOK_VERIFY_TOKEN
          </code>
        </div>
        <div>
          <div className="label">Redirect OAuth</div>
          <code className="block break-all rounded bg-zinc-100 px-2 py-1.5 text-xs text-zinc-800">
            {env.appUrl}/api/instagram/callback
          </code>
        </div>
        <p className="text-xs text-zinc-500">
          Campos a assinar: comments, messages, messaging_postbacks, messaging_seen, messaging_referral.
        </p>
      </div>
    </div>
  );

  const connectionsPanel = (
    <div className="space-y-5">
      <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 text-xs text-zinc-700 flex items-start gap-2.5">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
        <p>
          <strong>Infraestrutura de Conexões:</strong> pareie aqui seus números de WhatsApp (Evolution API ou Meta Oficial), contas do Instagram e agendas/e-mails. Depois, use a aba{" "}
          <strong>Canais de Atendimento</strong> para escolher quais áreas, fila padrão e agente IA atenderão cada conexão.
        </p>
      </div>

      <ConnectionsTabs
        initialTab={initialConnSubtab}
        urlParam="subtab"
        hideRoutingTab
        hideWebchatTab
        evoActiveCount={evoActiveCount}
        metaActiveCount={metaActiveCount}
        igActiveCount={igActiveCount}
        webchatEnabled={webchatEnabled}
        calendarActiveCount={calendarConnections.length}
        slots={{
          "whatsapp-evo": <EvolutionWhatsAppCard initialConnections={evoConnections} />,
          "whatsapp-meta": (
            <WhatsAppCard
              accounts={cloudAccounts}
              webhookUrl={waWebhookUrl}
              verifyToken={env.waVerifyToken || env.igVerifyToken}
            />
          ),
          instagram: instagramPanel,
          calendar: (
            <div className="space-y-6">
              <CalendarConnectionsCard
                connections={calendarConnections}
                googleOAuthConfigured={googleOAuthConfigured}
                microsoftOAuthConfigured={microsoftOAuthConfigured}
              />
              <WorkspaceSmtpCard compact />
            </div>
          ),
        }}
      />
    </div>
  );

  const relationshipEnabled = isGlobalModuleEnabled(ctx.settings, "relationship");
  const channelsPanel = (
    <ChannelsConfigPanel
      initialChannel={initialChannelSubtab}
      whatsappChannels={whatsappChannels}
      instagramChannels={instagramChannels}
      webchatChannel={webchatChannel}
      webchatEnabled={webchatEnabled}
      queues={relationshipEnabled ? ((queuesRes.data ?? []) as { id: string; name: string }[]) : []}
      agents={routingAgents}
      empreendimentos={(empRes.error ? [] : (empRes.data ?? [])) as { id: string; nome: string }[]}
      forms={((formsRes as { data?: FormOptionItem[] | null })?.data ?? [])}
      formTriggers={((formTriggersRes as { data?: ChannelFormTriggerRecord[] | null })?.data ?? [])}
      relationshipEnabled={relationshipEnabled}
      webchatConfigSlot={
        <WebchatConnectionCard
          appUrl={env.appUrl}
          connectedWhatsappNumbers={connectedWhatsappNumbers}
          compactHeader
        />
      }
    />
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900 flex items-center gap-2">
          <Bot className="h-6 w-6 text-brand-600" />
          Agentes, Canais &amp; Conexões
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Gerencie seus agentes de IA, configure o roteamento de cada canal de atendimento (WhatsApp, Instagram e Chatbot do Site) e pareie suas conexões técnicas.
        </p>
      </div>

      {sp.connected && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {sp.connected} ✓
        </p>
      )}
      {sp.error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{sp.error}</p>
      )}

      <AgentsHubTabs
        initialTab={initialHubTab}
        canViewAgents={canViewAgents}
        canViewChannels={canViewChannels}
        activeAgentsCount={activeAgents.length}
        activeChannelsCount={activeChannelsCount}
        activeConnectionsCount={activeConnectionsCount}
        agentsSlot={agentsPanel}
        channelsSlot={channelsPanel}
        connectionsSlot={connectionsPanel}
      />
    </div>
  );
}
