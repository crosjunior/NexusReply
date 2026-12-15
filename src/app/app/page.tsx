import Link from "next/link";
import {
  CheckCircle2,
  Circle,
  Camera,
  MessageSquare,
  MessageCircle,
  Users,
  Workflow,
  Sparkles,
  TrendingUp,
  ArrowUpRight,
  Kanban,
  Ticket,
  CalendarCheck,
  Wand2,
  LayoutDashboard,
  Building2,
} from "lucide-react";
import { requireSession } from "@/lib/supabase/server";
import { getCrmContext } from "@/lib/crm/context";
import { loadWorkspaceCompaniesStats } from "@/lib/company/multi-company";
import { admin } from "@/lib/supabase/admin";
import { fmtMoney } from "@/lib/crm/format";
import { toTenantHref } from "@/lib/company/slug";
import { Badge, ComponentCard, PageHeader, StatCard } from "@/components/ui/page";
import { RadialTargetCard, TailAdminBarChart } from "@/components/ui/charts";

export default async function Dashboard() {
  const [{ activeSlug }, ctx] = await Promise.all([requireSession(), getCrmContext()]);
  const { workspaceId, viewMode, selectedWorkspaceIds, companyNameById, workspaceGroupName } = ctx;
  const scopeIds = selectedWorkspaceIds.length > 0 ? selectedWorkspaceIds : [workspaceId];
  const isWorkspaceMode = viewMode === "workspace";
  const tHref = (href: string) => toTenantHref(href, activeSlug);
  const db = admin();
  const since = new Date(Date.now() - 7 * 86400_000).toISOString();

  const [
    contacts,
    newContacts,
    flows,
    published,
    sessions,
    openConvs,
    totalMsgsRes,
    recentMsgsRes,
    waTotalRes,
    waRecentRes,
    dealsRes,
    ticketsRes,
    pendingActivitiesRes,
    companiesCountRes,
    companyStatsById,
  ] = await Promise.all([
    db.from("contacts").select("id", { count: "exact", head: true }).in("workspace_id", scopeIds),
    db
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .in("workspace_id", scopeIds)
      .gte("created_at", since),
    db.from("flows").select("id", { count: "exact", head: true }).in("workspace_id", scopeIds),
    db
      .from("flows")
      .select("id", { count: "exact", head: true })
      .in("workspace_id", scopeIds)
      .eq("status", "published"),
    db
      .from("flow_sessions")
      .select("id", { count: "exact", head: true })
      .in("workspace_id", scopeIds)
      .gte("created_at", since),
    db
      .from("conversations")
      .select("id", { count: "exact", head: true })
      .in("workspace_id", scopeIds)
      .eq("status", "human"),
    db.from("messages").select("id", { count: "exact", head: true }).in("workspace_id", scopeIds),
    db.from("messages").select("id", { count: "exact", head: true }).in("workspace_id", scopeIds).gte("created_at", since),
    db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .in("workspace_id", scopeIds)
      .filter("payload->>channel", "eq", "whatsapp"),
    db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .in("workspace_id", scopeIds)
      .filter("payload->>channel", "eq", "whatsapp")
      .gte("created_at", since),
    db.from("deals").select("id, value, status, workspace_id").in("workspace_id", scopeIds).eq("status", "open").is("deleted_at", null).limit(500),
    db
      .from("tickets")
      .select("id, status, sla_breached")
      .in("workspace_id", scopeIds)
      .not("status", "in", "(resolved,closed,cancelled)")
      .is("deleted_at", null)
      .limit(500),
    db.from("activities").select("id", { count: "exact", head: true }).in("workspace_id", scopeIds).is("completed_at", null),
    db.from("companies").select("id", { count: "exact", head: true }).in("workspace_id", scopeIds).is("deleted_at", null),
    isWorkspaceMode ? loadWorkspaceCompaniesStats(scopeIds) : Promise.resolve({} as Record<string, { workspaceId: string; contacts: number; openTickets: number; agents: number; knowledgeBases: number }>),
  ]);

  const totalMsgs = totalMsgsRes.count ?? 0;
  const recentMsgs = recentMsgsRes.count ?? 0;
  const waTotal = waTotalRes.count ?? 0;
  const waRecent = waRecentRes.count ?? 0;
  const igTotal = Math.max(0, totalMsgs - waTotal);
  const igRecent = Math.max(0, recentMsgs - waRecent);

  const openDeals = dealsRes.data ?? [];
  const openDealsValue = openDeals.reduce((s, d) => s + (Number(d.value) || 0), 0);
  const openPipelineByWs: Record<string, { count: number; value: number }> = {};
  for (const d of openDeals) {
    const wsId = (d as { workspace_id?: string | null }).workspace_id;
    if (!wsId) continue;
    const prev = openPipelineByWs[wsId] ?? { count: 0, value: 0 };
    openPipelineByWs[wsId] = { count: prev.count + 1, value: prev.value + (Number(d.value) || 0) };
  }
  const openTickets = ticketsRes.data ?? [];
  const slaBreached = openTickets.filter((t) => !!t.sla_breached).length;

  const steps = [
    { done: (flows.count ?? 0) > 0, label: "Criar o primeiro fluxo", href: tHref("/app/flows") },
    { done: (published.count ?? 0) > 0, label: "Publicar um fluxo", href: tHref("/app/flows") },
    { done: (contacts.count ?? 0) > 0, label: "Receber o primeiro contato", href: tHref("/app/contacts") },
  ];
  const completedSteps = steps.filter((s) => s.done).length;
  const setupProgressPct = Math.round((completedSteps / steps.length) * 100);

  const channelChartData = [
    { label: "Instagram", value: igTotal, hint: `+${igRecent} em 7d` },
    { label: "WhatsApp", value: waTotal, hint: `+${waRecent} em 7d` },
    { label: "Contatos", value: contacts.count ?? 0, hint: `+${newContacts.count ?? 0} em 7d` },
    { label: "Execuções", value: sessions.count ?? 0, hint: "últimos 7 dias" },
    { label: "Negócios", value: openDeals.length, hint: "em aberto" },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <PageHeader
        icon={LayoutDashboard}
        title="Visão Geral"
        description={
          isWorkspaceMode
            ? `Visão consolidada do ${workspaceGroupName || "Workspace"} (${scopeIds.length} ${scopeIds.length === 1 ? "empresa" : "empresas"} selecionada${scopeIds.length === 1 ? "" : "s"}).`
            : "Acompanhe o desempenho de mensagens, CRM, chamados e automações em tempo real."
        }
        breadcrumb={[{ label: "Plataforma" }, { label: "Início" }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isWorkspaceMode && (
              <Badge color="cyan" variant="light">
                <Building2 className="h-3.5 w-3.5" />
                Modo Workspace · {scopeIds.length} {scopeIds.length === 1 ? "empresa" : "empresas"}
              </Badge>
            )}
            <Link href={tHref("/app/reports")} className="btn-secondary text-xs">
              Ver Relatórios
            </Link>
            <Link href={tHref("/app/flows/new")} className="btn-navy text-xs">
              <Sparkles className="h-4 w-4 text-cyan-electric" />
              Criar Novo Fluxo
            </Link>
          </div>
        }
      />

      {/* Grid de Métricas Omnichannel (Padrão TailAdmin EcommerceMetrics) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 md:gap-5">
        <StatCard
          icon={Camera}
          tone="brand"
          label="Mensagens Instagram"
          value={igTotal.toLocaleString("pt-BR")}
          hint={
            <span className="inline-flex items-center gap-1 font-medium text-success-600 dark:text-success-400">
              <TrendingUp className="h-3.5 w-3.5" />+{igRecent} nos últimos 7 dias
            </span>
          }
        />
        <StatCard
          icon={MessageCircle}
          tone="cyan"
          highlight
          label="Mensagens WhatsApp"
          value={waTotal.toLocaleString("pt-BR")}
          hint={waRecent > 0 ? `+${waRecent} nos últimos 7 dias` : "Canal WhatsApp conectado"}
        />
        <StatCard
          icon={Users}
          tone="sky"
          label="Total de Contatos"
          value={(contacts.count ?? 0).toLocaleString("pt-BR")}
          hint={`+${newContacts.count ?? 0} novos em 7 dias`}
          href={tHref("/app/contacts")}
        />
        <StatCard
          icon={Workflow}
          tone="navy"
          label="Execuções de Fluxo"
          value={(sessions.count ?? 0).toLocaleString("pt-BR")}
          hint="últimos 7 dias · automação ativa"
          href={tHref("/app/flows")}
        />
      </div>

      {/* Painel Gráfico TailAdmin: Volume Omnichannel + Alvo de Implantação */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <ComponentCard
          title="Volume Omnichannel & Conversões"
          desc="Consolidado de mensagens recebidas, base de leads, fluxos executados e negócios ativos."
          className="lg:col-span-8"
          actions={
            <Badge color="cyan" variant="light">
              7 dias em destaque
            </Badge>
          }
        >
          <TailAdminBarChart data={channelChartData} height={210} />
        </ComponentCard>

        <ComponentCard
          title="Prontidão da Operação"
          desc="Etapas essenciais de ativação do workspace."
          className="lg:col-span-4"
          highlight={setupProgressPct === 100}
        >
          <RadialTargetCard
            percent={setupProgressPct}
            title="Ativação"
            subtitle={`${completedSteps} de ${steps.length} marcos concluídos`}
            footer={
              <ul className="space-y-2.5">
                {steps.map((s) => (
                  <li key={s.label}>
                    <Link
                      href={s.href}
                      className="group flex items-center gap-2.5 text-xs transition hover:text-brand-500 dark:hover:text-cyan-electric"
                    >
                      {s.done ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-success-500" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-gray-300 group-hover:text-brand-400 dark:text-gray-600" />
                      )}
                      <span
                        className={
                          s.done
                            ? "text-gray-400 line-through dark:text-gray-500"
                            : "font-medium text-navy-900 group-hover:text-brand-600 dark:text-gray-200 dark:group-hover:text-cyan-electric"
                        }
                      >
                        {s.label}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            }
          />
        </ComponentCard>
      </div>

      {/* Status Operacional Rápido */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="card flex items-center justify-between p-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-cyan-electric">
              <Workflow className="h-5 w-5" />
            </div>
            <div>
              <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Fluxos Ativos</span>
              <div className="text-lg font-bold text-navy-900 dark:text-white">
                {published.count ?? 0}{" "}
                <span className="text-xs font-normal text-gray-400">de {flows.count ?? 0} configurados</span>
              </div>
            </div>
          </div>
          <Link
            href={tHref("/app/flows")}
            className="text-xs font-semibold text-brand-500 hover:text-brand-700 dark:text-cyan-electric"
          >
            Ver fluxos →
          </Link>
        </div>

        <div className="card flex items-center justify-between p-5">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-warning-50 text-warning-600 dark:bg-warning-500/15 dark:text-warning-400">
              <MessageSquare className="h-5 w-5" />
            </div>
            <div>
              <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Aguardando Humano</span>
              <div className="text-lg font-bold text-navy-900 dark:text-white">
                {openConvs.count ?? 0} <span className="text-xs font-normal text-gray-400">no inbox</span>
              </div>
            </div>
          </div>
          <Link
            href={tHref("/app/inbox")}
            className="text-xs font-semibold text-brand-500 hover:text-brand-700 dark:text-cyan-electric"
          >
            Abrir inbox →
          </Link>
        </div>
      </div>

      {/* CRM, Funis e Suporte Omnichannel */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            CRM, Funis e Suporte Omnichannel
          </h2>
          <Link href={tHref("/app/wizard")} className="btn-secondary text-xs">
            <Wand2 className="h-3.5 w-3.5 text-brand-500 dark:text-cyan-electric" /> Wizard de Implantação (12 etapas)
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            icon={Kanban}
            tone="cyan"
            highlight
            label="Pipeline Comercial"
            value={fmtMoney(openDealsValue)}
            hint={`${openDeals.length} negócio(s) aberto(s)`}
            href={tHref("/app/deals")}
          />
          <StatCard
            icon={Ticket}
            tone={slaBreached > 0 ? "red" : "sky"}
            label="Chamados & SLA"
            value={openTickets.length}
            hint={
              slaBreached > 0 ? (
                <span className="font-semibold text-error-600 dark:text-error-400">{slaBreached} SLA vencido(s)</span>
              ) : (
                "Todos dentro do SLA"
              )
            }
            href={tHref("/app/tickets")}
          />
          <StatCard
            icon={CalendarCheck}
            tone="emerald"
            label="Atividades Pendentes"
            value={pendingActivitiesRes.count ?? 0}
            hint="Tarefas, follow-ups e reuniões"
            href={tHref("/app/crm/activities")}
          />
          <StatCard
            icon={Users}
            tone="navy"
            label="Clientes B2B"
            value={companiesCountRes.count ?? 0}
            hint="Contas corporativas vinculadas"
            href={tHref("/app/crm/companies")}
          />
        </div>
      </div>

      {isWorkspaceMode && (
        <ComponentCard
          title="Desempenho por Empresa Selecionada"
          desc="Comparativo operacional em tempo real das empresas incluídas no filtro do Workspace."
          actions={
            <Badge color="info" variant="light">
              {scopeIds.length} {scopeIds.length === 1 ? "empresa" : "empresas"}
            </Badge>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:border-white/10 dark:text-gray-400">
                  <th className="py-2.5 pr-3">Empresa</th>
                  <th className="px-3 py-2.5 text-right">Contatos</th>
                  <th className="px-3 py-2.5 text-right">Chamados abertos</th>
                  <th className="px-3 py-2.5 text-right">Pipeline aberto</th>
                  <th className="px-3 py-2.5 text-right">Agentes IA</th>
                  <th className="pl-3 py-2.5 text-right">Bases</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                {scopeIds.map((id) => {
                  const st = companyStatsById[id];
                  const pipe = openPipelineByWs[id] ?? { count: 0, value: 0 };
                  return (
                    <tr key={id} className="hover:bg-gray-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-2.5 pr-3 font-semibold text-navy-900 dark:text-white">
                        <span className="inline-flex items-center gap-2">
                          <Building2 className="h-3.5 w-3.5 text-brand-500 dark:text-cyan-electric" />
                          {companyNameById[id] || "Empresa"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-700 dark:text-gray-200">
                        {(st?.contacts ?? 0).toLocaleString("pt-BR")}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-700 dark:text-gray-200">
                        {(st?.openTickets ?? 0).toLocaleString("pt-BR")}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-medium text-navy-900 dark:text-cyan-electric">
                        {fmtMoney(pipe.value)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-gray-700 dark:text-gray-200">
                        {(st?.agents ?? 0).toLocaleString("pt-BR")}
                      </td>
                      <td className="pl-3 py-2.5 text-right tabular-nums text-gray-700 dark:text-gray-200">
                        {(st?.knowledgeBases ?? 0).toLocaleString("pt-BR")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </ComponentCard>
      )}

      {/* Atalhos Rápidos */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          {
            title: "Canais & Conexões",
            desc: "Conecte WhatsApp, Instagram, Webchat e calendários.",
            href: tHref("/app/settings"),
          },
          {
            title: "Base de Conhecimento",
            desc: "Documentos, regras e imagens para os agentes de IA.",
            href: tHref("/app/knowledge"),
          },
          {
            title: "Lead Intelligence",
            desc: "Priorização automática explicável e scoring por canal.",
            href: tHref("/app/lead-intelligence"),
          },
        ].map((item) => (
          <Link
            key={item.title}
            href={item.href}
            className="card group flex items-center justify-between gap-3 p-4 transition hover:border-brand-300 dark:hover:border-cyan-electric/40"
          >
            <div>
              <div className="text-sm font-semibold text-navy-900 group-hover:text-brand-600 dark:text-white dark:group-hover:text-cyan-electric">
                {item.title}
              </div>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{item.desc}</p>
            </div>
            <ArrowUpRight className="h-4 w-4 shrink-0 text-gray-400 transition group-hover:text-brand-500 dark:group-hover:text-cyan-electric" />
          </Link>
        ))}
      </div>
    </div>
  );
}
