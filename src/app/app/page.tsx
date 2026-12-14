import Link from "next/link";
import {
  CheckCircle2,
  Circle,
  Camera,
  MessageSquare,
  MessageCircle,
  Users,
  Workflow,
  Radio,
  Sparkles,
  TrendingUp,
  Clock,
  ArrowUpRight,
  Kanban,
  Ticket,
  CalendarCheck,
  Wand2,
} from "lucide-react";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { fmtMoney } from "@/lib/crm/format";
import { toTenantHref } from "@/lib/company/slug";

export default async function Dashboard() {
  const { supabase, workspaceId, activeSlug } = await requireSession();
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
  ] = await Promise.all([
    supabase.from("contacts").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .gte("created_at", since),
    supabase.from("flows").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
    supabase
      .from("flows")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("status", "published"),
    supabase
      .from("flow_sessions")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .gte("created_at", since),
    supabase
      .from("conversations")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("status", "human"),
    db.from("messages").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
    db.from("messages").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).gte("created_at", since),
    db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .filter("payload->>channel", "eq", "whatsapp"),
    db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .filter("payload->>channel", "eq", "whatsapp")
      .gte("created_at", since),
    db.from("deals").select("id, value, status").eq("workspace_id", workspaceId).eq("status", "open").is("deleted_at", null).limit(200),
    db
      .from("tickets")
      .select("id, status, sla_breached")
      .eq("workspace_id", workspaceId)
      .not("status", "in", "(resolved,closed,cancelled)")
      .is("deleted_at", null)
      .limit(200),
    db.from("activities").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).is("completed_at", null),
    db.from("companies").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).is("deleted_at", null),
  ]);

  const totalMsgs = totalMsgsRes.count ?? 0;
  const recentMsgs = recentMsgsRes.count ?? 0;
  const waTotal = waTotalRes.count ?? 0;
  const waRecent = waRecentRes.count ?? 0;
  const igTotal = Math.max(0, totalMsgs - waTotal);
  const igRecent = Math.max(0, recentMsgs - waRecent);

  const openConvsRes = openConvs;
  void openConvsRes;
  const openDeals = dealsRes.data ?? [];
  const openDealsValue = openDeals.reduce((s, d) => s + (Number(d.value) || 0), 0);
  const openTickets = ticketsRes.data ?? [];
  const slaBreached = openTickets.filter((t) => !!t.sla_breached).length;

  const steps = [
    { done: (flows.count ?? 0) > 0, label: "Criar o primeiro fluxo", href: tHref("/app/flows") },
    { done: (published.count ?? 0) > 0, label: "Publicar um fluxo", href: tHref("/app/flows") },
    { done: (contacts.count ?? 0) > 0, label: "Receber o primeiro contato", href: tHref("/app/contacts") },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-4 sm:p-8">
      {/* Título & Boas-vindas */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Visão Geral</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Acompanhe o desempenho de mensagens, CRM, chamados e automações em tempo real.
          </p>
        </div>

        <Link
          href={tHref("/app/flows/new")}
          className="btn-primary self-start sm:self-auto flex items-center gap-1.5 shadow-sm"
        >
          <Sparkles className="h-4 w-4" />
          Criar Novo Fluxo
        </Link>
      </div>

      {/* 2. INDICADORES DE MENSAGENS (Instagram vs WhatsApp) */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-500">
          Indicadores de Mensagens & Atendimento
        </h2>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {/* MENSAGENS INSTAGRAM */}
          <div className="card p-5 relative overflow-hidden">
            <div className="flex items-center justify-between text-zinc-500 text-xs font-medium">
              <span className="flex items-center gap-1.5">
                <Camera className="h-4 w-4 text-pink-500" />
                Mensagens Instagram
              </span>
              <span className="rounded bg-pink-50 px-1.5 py-0.5 text-[10px] font-bold text-pink-700">
                IG
              </span>
            </div>
            <div className="mt-2 text-3xl font-extrabold text-zinc-900">
              {igTotal}
            </div>
            <div className="mt-1 flex items-center gap-1 text-xs text-emerald-600 font-medium">
              <TrendingUp className="h-3 w-3" />
              <span>+{igRecent} nos últimos 7 dias</span>
            </div>
          </div>

          {/* MENSAGENS WHATSAPP */}
          <div className="card p-5 relative overflow-hidden">
            <div className="flex items-center justify-between text-zinc-500 text-xs font-medium">
              <span className="flex items-center gap-1.5">
                <MessageCircle className="h-4 w-4 text-emerald-500" />
                Mensagens WhatsApp
              </span>
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                WA
              </span>
            </div>
            <div className="mt-2 text-3xl font-extrabold text-zinc-900">
              {waTotal}
            </div>
            <div className="mt-1 text-xs text-zinc-400">
              {waRecent > 0 ? `+${waRecent} recentes` : "Instância NexusReplay pronta"}
            </div>
          </div>

          {/* CONTATOS */}
          <div className="card p-5">
            <div className="flex items-center justify-between text-zinc-500 text-xs font-medium">
              <span className="flex items-center gap-1.5">
                <Users className="h-4 w-4 text-blue-500" />
                Total de Contatos
              </span>
            </div>
            <div className="mt-2 text-3xl font-extrabold text-zinc-900">
              {contacts.count ?? 0}
            </div>
            <div className="mt-1 text-xs text-zinc-400">
              +{newContacts.count ?? 0} em 7 dias
            </div>
          </div>

          {/* EXECUÇÕES DE FLUXOS */}
          <div className="card p-5">
            <div className="flex items-center justify-between text-zinc-500 text-xs font-medium">
              <span className="flex items-center gap-1.5">
                <Workflow className="h-4 w-4 text-purple-500" />
                Execuções de Fluxo
              </span>
            </div>
            <div className="mt-2 text-3xl font-extrabold text-zinc-900">
              {sessions.count ?? 0}
            </div>
            <div className="mt-1 text-xs text-zinc-400">
              últimos 7 dias • 100% automação
            </div>
          </div>
        </div>

        {/* Linha secundária de status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div className="rounded-xl border border-zinc-200 bg-white p-4 flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                <Workflow className="h-5 w-5" />
              </div>
              <div>
                <span className="text-xs text-zinc-500 font-medium">Fluxos Ativos</span>
                <div className="text-base font-bold text-zinc-900">
                  {published.count ?? 0} <span className="text-xs font-normal text-zinc-400">de {flows.count ?? 0} configurados</span>
                </div>
              </div>
            </div>
            <Link
              href={tHref("/app/flows")}
              className="text-xs font-semibold text-brand-600 hover:text-brand-700"
            >
              Ver fluxos →
            </Link>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-4 flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                <MessageSquare className="h-5 w-5" />
              </div>
              <div>
                <span className="text-xs text-zinc-500 font-medium">Aguardando Humano</span>
                <div className="text-base font-bold text-zinc-900">
                  {openConvs.count ?? 0} <span className="text-xs font-normal text-zinc-400">no inbox</span>
                </div>
              </div>
            </div>
            <Link
              href={tHref("/app/inbox")}
              className="text-xs font-semibold text-brand-600 hover:text-brand-700"
            >
              Abrir inbox →
            </Link>
          </div>
        </div>
      </div>

      {/* 3. VISÃO CRM OMNICHANNEL (NEGÓCIOS, CHAMADOS & ATIVIDADES) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-500">
            CRM, Funis e Suporte Omnichannel
          </h2>
          <div className="flex flex-wrap gap-2">
            <Link href={tHref("/app/wizard")} className="btn-secondary text-xs">
              <Wand2 className="h-3.5 w-3.5 text-brand-600" /> Wizard de Implantação (12 etapas)
            </Link>
            <Link href={tHref("/app/reports")} className="btn-secondary text-xs">
              Ver Relatórios →
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Link href={tHref("/app/deals")} className="card p-4 transition hover:border-brand-300">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
              <span>Pipeline Comercial</span>
              <Kanban className="h-4 w-4 text-brand-600" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-zinc-900">{fmtMoney(openDealsValue)}</div>
            <div className="mt-1 text-xs text-zinc-500">{openDeals.length} negócio(s) aberto(s)</div>
          </Link>

          <Link href={tHref("/app/tickets")} className="card p-4 transition hover:border-brand-300">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
              <span>Chamados & SLA</span>
              <Ticket className="h-4 w-4 text-sky-600" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-zinc-900">{openTickets.length}</div>
            <div className="mt-1 text-xs text-zinc-500">
              {slaBreached > 0 ? <span className="font-semibold text-red-600">{slaBreached} SLA vencido(s)</span> : "Todos dentro do SLA"}
            </div>
          </Link>

          <Link href={tHref("/app/crm/activities")} className="card p-4 transition hover:border-brand-300">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
              <span>Atividades Pendentes</span>
              <CalendarCheck className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-zinc-900">{pendingActivitiesRes.count ?? 0}</div>
            <div className="mt-1 text-xs text-zinc-500">Tarefas, follow-ups e reuniões</div>
          </Link>

          <Link href={tHref("/app/crm/companies")} className="card p-4 transition hover:border-brand-300">
            <div className="flex items-center justify-between text-xs font-medium text-zinc-500">
              <span>Clientes B2B</span>
              <Users className="h-4 w-4 text-purple-600" />
            </div>
            <div className="mt-2 text-2xl font-extrabold text-zinc-900">{companiesCountRes.count ?? 0}</div>
            <div className="mt-1 text-xs text-zinc-500">Contas corporativas vinculadas</div>
          </Link>
        </div>
      </div>

      {/* 4. PRIMEIROS PASSOS */}
      <div className="card p-6 space-y-4">
        <h2 className="font-bold text-zinc-900 text-sm">Checklist de Configuração</h2>
        <ul className="space-y-3">
          {steps.map((s) => (
            <li key={s.label}>
              <Link
                href={s.href}
                className="flex items-center gap-3 text-sm hover:text-brand-700 group transition"
              >
                {s.done ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" />
                ) : (
                  <Circle className="h-5 w-5 text-zinc-300 group-hover:text-zinc-400 shrink-0" />
                )}
                <span
                  className={
                    s.done
                      ? "text-zinc-400 line-through"
                      : "text-zinc-700 font-medium group-hover:text-zinc-900"
                  }
                >
                  {s.label}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
