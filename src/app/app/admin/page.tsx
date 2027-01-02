import Link from "next/link";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { ShieldCheck, ShieldAlert, Users, Workflow, MessageSquare, Sparkles, Clock, AlertTriangle, ClipboardList, Blocks } from "lucide-react";
import { AdminUsersManager, type AdminUserRow } from "@/components/admin/AdminUsersManager";
import { AdminAiProviders } from "@/components/admin/AdminAiProviders";
import { AdminGlobalTokensCard } from "@/components/admin/AdminGlobalTokensCard";
import { PlatformBrandCard } from "@/components/admin/PlatformBrandCard";
import {
  AdminOkrWebhookCard,
  type OkrWebhookWorkspaceOption,
} from "@/components/admin/AdminOkrWebhookCard";
import type { ActiveModelFilterOption } from "@/components/admin/AiTokenUsageModal";
import { getGlobalAiUsageSummary } from "@/lib/ai/usage";
import { getPlatformBrandConfig } from "@/lib/platform/brand";
import { getOkrWebhookConfig } from "@/lib/platform/okr-webhook";
import { isPlatformSuperAdmin } from "@/lib/platform/super-admin";
import { listAiProviderConfigs } from "./ai-actions";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const { user, workspace } = await requireSession();

  // Acesso exclusivo ao Administrador Global (configurado via SUPER_ADMIN_EMAILS)
  if (!workspace.isSuperAdmin || !isPlatformSuperAdmin(user.email)) {
    redirect("/app");
  }

  const db = admin();

  // Carrega workspaces, provedores de IA, resumo leve de tokens e estatísticas globais
  const [
    wsRes,
    authUsersRes,
    flowsRes,
    igRes,
    contactsRes,
    messagesRes,
    aiConfig,
    tokenSummary,
    platformBrand,
    okrWebhookConfig,
    groupsRes,
    groupCompaniesRes,
  ] = await Promise.all([
    db.from("workspaces").select("*").order("created_at", { ascending: false }),
    db.auth.admin.listUsers({ perPage: 1000 }),
    db.from("flows").select("workspace_id, id"),
    db.from("ig_accounts").select("workspace_id, id"),
    db.from("contacts").select("workspace_id, id"),
    db.from("messages").select("workspace_id, id"),
    listAiProviderConfigs(),
    getGlobalAiUsageSummary(),
    getPlatformBrandConfig(),
    getOkrWebhookConfig(),
    db
      .from("workspace_groups")
      .select("id, name")
      .then((res) => (res.error ? { data: [] as Array<{ id: string; name: string }> } : res)),
    db
      .from("workspace_group_companies")
      .select("group_id, workspace_id, status")
      .eq("status", "accepted")
      .then((res) =>
        res.error ? { data: [] as Array<{ group_id: string; workspace_id: string; status: string }> } : res,
      ),
  ]);

  const workspaces = wsRes.data ?? [];
  const authUsers = authUsersRes.data?.users ?? [];
  const flows = flowsRes.data ?? [];
  const igAccounts = igRes.data ?? [];
  const contacts = contactsRes.data ?? [];
  const messages = messagesRes.data ?? [];

  // Mapeia e-mail do auth.users pelo ID
  const emailMap = new Map<string, string>();
  for (const u of authUsers) {
    if (u.id && u.email) emailMap.set(u.id, u.email);
  }

  // Mapeia grupos (agrupadores lógicos) vinculados a cada workspace/empresa
  const groupNameById = new Map<string, string>();
  for (const g of groupsRes.data ?? []) {
    if (g.id && g.name) groupNameById.set(String(g.id), String(g.name));
  }
  const groupNamesByWorkspaceId = new Map<string, string[]>();
  for (const link of groupCompaniesRes.data ?? []) {
    const wsId = String(link.workspace_id);
    const groupName = groupNameById.get(String(link.group_id));
    if (!groupName) continue;
    const list = groupNamesByWorkspaceId.get(wsId) ?? [];
    if (!list.includes(groupName)) list.push(groupName);
    groupNamesByWorkspaceId.set(wsId, list);
  }

  const webhookWorkspaceOptions: OkrWebhookWorkspaceOption[] = workspaces
    .map((w) => ({
      id: String(w.id),
      name: String(w.trade_name || w.name || "Empresa"),
      slug: w.slug ? String(w.slug) : null,
      groupNames: groupNamesByWorkspaceId.get(String(w.id)) ?? [],
      ownerEmail: emailMap.get(String(w.owner_id)) || "sem-email@nexusia.work",
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  // Agrega contadores por workspace
  const flowsCountMap = new Map<string, number>();
  for (const f of flows) flowsCountMap.set(f.workspace_id, (flowsCountMap.get(f.workspace_id) ?? 0) + 1);

  const igCountMap = new Map<string, number>();
  for (const ig of igAccounts) igCountMap.set(ig.workspace_id, (igCountMap.get(ig.workspace_id) ?? 0) + 1);

  const contactsCountMap = new Map<string, number>();
  for (const c of contacts) contactsCountMap.set(c.workspace_id, (contactsCountMap.get(c.workspace_id) ?? 0) + 1);

  const messagesCountMap = new Map<string, number>();
  for (const m of messages) messagesCountMap.set(m.workspace_id, (messagesCountMap.get(m.workspace_id) ?? 0) + 1);

  const userRows: AdminUserRow[] = workspaces.map((w) => {
    const email = emailMap.get(w.owner_id) || "sem-email@nexusia.work";
    const isSuperAdminRow = isPlatformSuperAdmin(email);
    const isUnlimited = isSuperAdminRow || Boolean(w.is_unlimited);
    const isBlocked = !isSuperAdminRow && Boolean(w.is_blocked);
    const createdAt = w.created_at || new Date().toISOString();
    const defaultTrialEnd = new Date(new Date(createdAt).getTime() + 20 * 86400000).toISOString();
    const trialEndsAt = w.trial_ends_at || defaultTrialEnd;
    const daysLeft = Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / 86400000));

    return {
      workspaceId: w.id,
      workspaceName: w.name || "Workspace",
      ownerId: w.owner_id,
      email,
      createdAt,
      trialEndsAt,
      daysLeft,
      isBlocked,
      isUnlimited,
      isSuperAdmin: isSuperAdminRow,
      flowsLimit: isUnlimited ? 999999 : (Number(w.flows_limit) || 1),
      igAccountsLimit: isUnlimited ? 999999 : (Number(w.ig_accounts_limit) || 1),
      whatsappEnabled: isUnlimited || Boolean(w.whatsapp_enabled),
      subscriptionStatus: isBlocked ? "blocked" : isUnlimited ? "unlimited" : daysLeft <= 0 ? "expired" : "trial",
      flowsCount: flowsCountMap.get(w.id) ?? 0,
      igAccountsCount: igCountMap.get(w.id) ?? 0,
      contactsCount: contactsCountMap.get(w.id) ?? 0,
      messagesCount: messagesCountMap.get(w.id) ?? 0,
    };
  });

  // Métricas de topo
  const totalUsers = userRows.length;
  const trialUsers = userRows.filter((u) => !u.isUnlimited && !u.isBlocked && u.daysLeft > 0).length;
  const unlimitedUsers = userRows.filter((u) => u.isUnlimited).length;
  const totalFlows = flows.length;
  const totalMessages = messages.length;

  // Lista de modelos ativos disponíveis + modelos já consumidos para filtro no modal
  const activeModelsMap = new Map<string, ActiveModelFilterOption>();
  for (const p of aiConfig.providers) {
    if (p.isEnabled || p.isDefault || p.hasKey) {
      activeModelsMap.set(`${p.provider}:${p.model}`, {
        provider: p.provider,
        providerName: p.displayName,
        model: p.model,
      });
    }
    const usageModels = tokenSummary.byProvider[p.provider]?.models ?? [];
    for (const m of usageModels) {
      activeModelsMap.set(`${p.provider}:${m}`, {
        provider: p.provider,
        providerName: p.displayName,
        model: m,
      });
    }
  }
  const activeModels = [...activeModelsMap.values()];

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-4 sm:p-8">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h1 className="text-2xl font-bold text-zinc-900">Painel Master de Administração</h1>
          </div>
          <p className="mt-1 text-sm text-zinc-500">
            Acesso exclusivo para <span className="font-semibold text-zinc-800">{user.email}</span>. Gerencie todos os usuários, controle períodos de teste, libere planos ilimitados e monitore o uso da plataforma.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link href="/app/admin/errors" className="btn-secondary text-xs border-rose-200 text-rose-700 hover:bg-rose-50">
            <ShieldAlert className="h-4 w-4 text-rose-600" /> Gestão de Erros
          </Link>
          <Link href="/app/admin/modules" className="btn-primary text-xs">
            <Blocks className="h-4 w-4" /> Módulos por Empresa
          </Link>
          <Link href="/app/admin/kickoff" className="btn-secondary text-xs">
            <ClipboardList className="h-4 w-4 text-brand-600" /> Respostas de Kickoff
          </Link>
        </div>
      </div>

      {/* Identidade Global da Aplicação */}
      <PlatformBrandCard
        initialAppName={platformBrand.appName}
        initialLogoUrl={platformBrand.logoUrl}
      />

      {/* Webhook de Entrada — Diagnóstico de OKRs (Workspace Padrão) */}
      <AdminOkrWebhookCard
        initialDefaultWorkspaceId={okrWebhookConfig.defaultWorkspaceId}
        workspaces={webhookWorkspaceOptions}
        envFallbackWorkspaceId={process.env.NEXUSCRM_OKR_WORKSPACE_ID?.trim() || null}
        webhookSecretConfigured={Boolean(process.env.NEXUSCRM_WEBHOOK_SECRET?.trim())}
      />

      {/* Cards de Métricas Globais */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <div className="card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-500">
            <Users className="h-4 w-4 text-brand-600" /> Total de Usuários
          </div>
          <div className="mt-2 text-2xl font-bold text-zinc-900">{totalUsers}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">Cadastros registrados</div>
        </div>

        <div className="card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600">
            <Clock className="h-4 w-4" /> Em Teste (20 dias)
          </div>
          <div className="mt-2 text-2xl font-bold text-zinc-900">{trialUsers}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">Usuários ativos</div>
        </div>

        <div className="card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600">
            <Sparkles className="h-4 w-4" /> Assinantes VIP
          </div>
          <div className="mt-2 text-2xl font-bold text-zinc-900">{unlimitedUsers}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">Acesso ilimitado</div>
        </div>

        <div className="card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-purple-600">
            <Workflow className="h-4 w-4" /> Total de Fluxos
          </div>
          <div className="mt-2 text-2xl font-bold text-zinc-900">{totalFlows}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">Criados no sistema</div>
        </div>

        <div className="card p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-600">
            <MessageSquare className="h-4 w-4" /> Mensagens
          </div>
          <div className="mt-2 text-2xl font-bold text-zinc-900">{totalMessages}</div>
          <div className="text-[11px] text-zinc-400 mt-0.5">Enviadas e recebidas</div>
        </div>

        <AdminGlobalTokensCard
          totalInputTokens={tokenSummary.totalInputTokens}
          totalOutputTokens={tokenSummary.totalOutputTokens}
          totalEstimatedUsd={tokenSummary.totalEstimatedUsd}
          totalCalls={tokenSummary.totalCalls}
          activeModels={activeModels}
          currentMonth={tokenSummary.currentMonth}
        />
      </div>

      {/* Provedores e Modelos de IA (Admin Global) */}
      <AdminAiProviders
        initialProviders={aiConfig.providers}
        migrationPending={aiConfig.migrationPending}
        usageByProvider={tokenSummary.byProvider}
        activeModels={activeModels}
        currentMonth={tokenSummary.currentMonth}
      />

      {/* Gestor e Tabela de Usuários */}
      <AdminUsersManager initialUsers={userRows} />
    </div>
  );
}

