import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { disconnectAccount } from "../actions";
import { ConfirmActionButton } from "@/components/ui/ConfirmActionButton";
import { env } from "@/lib/env";
import { EvolutionWhatsAppCard } from "@/components/settings/EvolutionWhatsAppCard";
import { WhatsAppCard } from "@/components/settings/WhatsAppCard";
import { CalendarConnectionsCard, type CalendarConnectionSummary } from "@/components/settings/CalendarConnectionsCard";
import { WebchatConnectionCard } from "@/components/settings/WebchatConnectionCard";
import { InstagramTestControls, type IgTestContact } from "@/components/settings/InstagramTestButton";
import { ChannelRoutingCard, type RoutingChannelItem } from "@/components/settings/ChannelRoutingCard";
import { resolveChannelRouting } from "@/lib/crm/areas";
import { listEvolutionConnections } from "./evolution-actions";
import { ConnectionsTabs, type ConnectionTabId } from "@/components/settings/ConnectionsTabs";
import { Camera } from "lucide-react";

export const dynamic = "force-dynamic";

const VALID_TABS: readonly ConnectionTabId[] = [
  "whatsapp-evo",
  "whatsapp-meta",
  "instagram",
  "webchat",
  "calendar",
  "routing",
];

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string; tab?: string }>;
}) {
  const { connected, error, tab } = await searchParams;
  const { supabase, workspaceId } = await requireSession();
  const db = admin();

  const [igRes, evoConnections, cloudWaRes, allWaRes, igContactsRes, calRes, queuesRes, agentsRes, wsRes, empRes, webchatRes] =
    await Promise.all([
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
        .select("id, provider, account_email, status, settings")
        .eq("workspace_id", workspaceId)
        .eq("status", "active")
        .order("updated_at", { ascending: false }),
      db.from("queues").select("id, name").eq("workspace_id", workspaceId).order("name"),
      db.from("ai_agents").select("id, name, status").eq("workspace_id", workspaceId).order("name"),
      db.from("workspaces").select("settings").eq("id", workspaceId).maybeSingle(),
      db
        .from("empreendimentos")
        .select("id, nome")
        .eq("workspace_id", workspaceId)
        .eq("ativo", true)
        .order("ordem", { ascending: true })
        .order("nome", { ascending: true }),
      db.from("webchat_configs").select("is_enabled").eq("workspace_id", workspaceId).maybeSingle(),
    ]);

  const accounts = igRes.data ?? [];
  const cloudAccounts = cloudWaRes.data ?? [];
  const calendarConnections = (calRes.data ?? []) as CalendarConnectionSummary[];
  const igContacts = (igContactsRes.data ?? []).filter((c): c is IgTestContact => Boolean(c.igsid));
  const igWebhookUrl = `${env.appUrl}/api/webhooks/instagram`;
  const waWebhookUrl = `${env.appUrl}/api/webhooks/whatsapp`;
  const wsSettings = (wsRes.data?.settings as Record<string, unknown> | null) ?? null;

  const routingChannels: RoutingChannelItem[] = [
    ...(allWaRes.data ?? []).map((wa) => {
      const rule = resolveChannelRouting({ id: wa.id as string }, wsSettings, wa.id as string);
      return {
        id: wa.id as string,
        channel: "whatsapp" as const,
        label: (wa.name as string) || (wa.display_phone_number as string) || (wa.phone_number_id as string),
        subtitle: (wa.display_phone_number as string) || (wa.provider === "evolution" ? "Evolution API" : "Meta Cloud API"),
        areas: rule.areas,
        queueId: rule.queue_id ?? null,
        agentId: rule.agent_id ?? null,
        empreendimentoId: rule.empreendimento_id ?? null,
      };
    }),
    ...accounts
      .filter((ig) => ig.status === "active")
      .map((ig) => {
        const rule = resolveChannelRouting({ id: ig.id as string }, wsSettings, ig.id as string);
        return {
          id: ig.id as string,
          channel: "instagram" as const,
          label: `@${ig.username}`,
          subtitle: (ig.name as string) || "Instagram Direct",
          areas: rule.areas,
          queueId: rule.queue_id ?? null,
          agentId: rule.agent_id ?? null,
          empreendimentoId: rule.empreendimento_id ?? null,
        };
      }),
  ];

  const webchatEnabled = Boolean(webchatRes.data?.is_enabled);
  const evoActiveCount = evoConnections.filter((c) => c.status === "open").length;
  const metaActiveCount = cloudAccounts.filter((c) => c.status === "active").length;
  const igActiveCount = accounts.filter((a) => a.status === "active").length;

  const initialTab: ConnectionTabId =
    tab && (VALID_TABS as readonly string[]).includes(tab)
      ? (tab as ConnectionTabId)
      : connected?.toLowerCase().includes("instagram")
        ? "instagram"
        : connected?.toLowerCase().includes("calendar") || connected?.toLowerCase().includes("google") || connected?.toLowerCase().includes("microsoft")
          ? "calendar"
          : "whatsapp-evo";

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
                <img src={a.profile_picture_url} alt="" className="h-11 w-11 rounded-full object-cover shadow-xs" />
              ) : (
                <div className="h-11 w-11 rounded-full bg-gradient-to-tr from-pink-500 to-purple-600 flex items-center justify-center text-white text-xs font-bold">
                  {a.username.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-sm text-zinc-900">@{a.username}</div>
                <div className="text-xs text-zinc-500">
                  {a.status === "active" ? (
                    <span className="text-emerald-600 font-medium">● Conectada e ativa</span>
                  ) : (
                    <span className="text-red-500 font-medium">● Token expirado — reconecte</span>
                  )}
                  {a.token_expires_at && ` · token até ${new Date(a.token_expires_at).toLocaleDateString("pt-BR")}`}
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
              <InstagramTestControls accountId={a.id} username={a.username} contacts={igContacts} />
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
          <code className="block break-all rounded bg-zinc-100 px-2 py-1.5 text-xs text-zinc-800">{igWebhookUrl}</code>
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

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900">Canais de Conexão</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Gerencie suas conexões de atendimento para WhatsApp (Evolution API e API Oficial da Meta), Instagram Direct, Chatbot do Site, Agenda e Roteamento.
        </p>
      </div>

      {connected && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{connected} ✓</p>}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      <ConnectionsTabs
        initialTab={initialTab}
        evoActiveCount={evoActiveCount}
        metaActiveCount={metaActiveCount}
        igActiveCount={igActiveCount}
        webchatEnabled={webchatEnabled}
        calendarActiveCount={calendarConnections.length}
        routingCount={routingChannels.length}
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
          webchat: <WebchatConnectionCard appUrl={env.appUrl} />,
          calendar: <CalendarConnectionsCard connections={calendarConnections} />,
          routing: (
            <ChannelRoutingCard
              channels={routingChannels}
              queues={(queuesRes.data ?? []) as { id: string; name: string }[]}
              agents={(agentsRes.data ?? []) as { id: string; name: string; status: string }[]}
              empreendimentos={(empRes.error ? [] : (empRes.data ?? [])) as { id: string; nome: string }[]}
            />
          ),
        }}
      />
    </div>
  );
}
