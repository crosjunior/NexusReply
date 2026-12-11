import { Wand2 } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page";
import { WizardClient, type WizardStepStatus } from "@/components/wizard/WizardClient";
import type { OnboardingState } from "@/app/app/wizard/actions";

export const dynamic = "force-dynamic";

export default async function WizardPage() {
  const ctx = await getCrmContext();
  const db = admin();

  const [
    wsRes,
    membersRes,
    teamsRes,
    contactsRes,
    pipesRes,
    queuesRes,
    slaRes,
    igRes,
    waRes,
    kbRes,
    agentsRes,
    importsRes,
  ] = await Promise.all([
    db
      .from("workspaces")
      .select("id, name, cnpj, segment, company_size, timezone, dpo_email, onboarding")
      .eq("id", ctx.workspaceId)
      .single(),
    db.from("workspace_members").select("user_id", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId),
    db.from("teams").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId),
    db.from("contacts").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId).is("deleted_at", null),
    db.from("pipelines").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId).eq("archived", false),
    db.from("queues").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId),
    db.from("sla_policies").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId),
    db.from("ig_accounts").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId).eq("status", "connected"),
    db.from("whatsapp_accounts").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId).eq("status", "connected"),
    db.from("knowledge_bases").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId).is("archived_at", null),
    db.from("ai_agents").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId),
    db.from("data_imports").select("id", { count: "exact", head: true }).eq("workspace_id", ctx.workspaceId),
  ]);

  const ws = wsRes.data!;
  const onboarding = ((ws.onboarding as OnboardingState) ?? {}) as OnboardingState;
  const doneSet = new Set<number>(onboarding.completed_steps ?? []);

  const igCount = igRes.count ?? 0;
  const waCount = waRes.count ?? 0;

  const steps: WizardStepStatus[] = [
    {
      step: 1,
      title: "Organização",
      subtitle: "Nome, CNPJ opcional, segmento, porte, fuso e logotipo.",
      autoDetectedDone: !!ws.name && (!!ws.cnpj || !!ws.segment),
      manualDone: doneSet.has(1),
      summary: ws.cnpj ? `CNPJ ${ws.cnpj} · ${ws.segment || "Segmento não definido"}` : `${ws.name} (complete CNPJ/segmento)`,
      href: "/app/company",
      hrefLabel: "Abrir Administração da Empresa",
    },
    {
      step: 2,
      title: "Objetivos",
      subtitle: "Vendas, suporte, sucesso do cliente, B2B/B2C e volume esperado.",
      autoDetectedDone: !!onboarding.objectives,
      manualDone: doneSet.has(2),
      summary: onboarding.objectives ? "Objetivos operacionais definidos" : "Defina os objetivos ao lado",
      href: "/app/company",
      hrefLabel: "Ver dados da empresa",
    },
    {
      step: 3,
      title: "Equipe e RBAC",
      subtitle: "Convidar usuários, definir perfis RBAC, equipes e capacidade.",
      autoDetectedDone: (teamsRes.count ?? 0) > 0 && (membersRes.count ?? 0) > 0,
      manualDone: doneSet.has(3),
      summary: `${membersRes.count ?? 0} usuário(s) · ${teamsRes.count ?? 0} equipe(s)`,
      href: "/app/company",
      hrefLabel: "Gerenciar Equipes e RBAC",
    },
    {
      step: 4,
      title: "CRM e Campos",
      subtitle: "Modelo de contatos, empresas B2B, produtos e campos customizados.",
      autoDetectedDone: (contactsRes.count ?? 0) > 0,
      manualDone: doneSet.has(4),
      summary: `${contactsRes.count ?? 0} contato(s) ativos no CRM`,
      href: "/app/crm",
      hrefLabel: "Abrir Central CRM",
    },
    {
      step: 5,
      title: "Funis Comerciais",
      subtitle: "Escolher template (Produto/Serviço/CS), etapas, probabilidades e aging.",
      autoDetectedDone: (pipesRes.count ?? 0) > 0,
      manualDone: doneSet.has(5),
      summary: `${pipesRes.count ?? 0} funil(is) configurado(s)`,
      href: "/app/deals/pipelines",
      hrefLabel: "Configurar Funis",
    },
    {
      step: 6,
      title: "Atendimento e SLA",
      subtitle: "Filas, horários comerciais, feriados e políticas de SLA.",
      autoDetectedDone: (queuesRes.count ?? 0) > 0 && (slaRes.count ?? 0) > 0,
      manualDone: doneSet.has(6),
      summary: `${queuesRes.count ?? 0} fila(s) · ${slaRes.count ?? 0} política(s) de SLA`,
      href: "/app/tickets",
      hrefLabel: "Ver Chamados e Filas",
    },
    {
      step: 7,
      title: "Canais Conectados",
      subtitle: "WhatsApp (Evolution API / Cloud API), Instagram e Portal de Chamados.",
      autoDetectedDone: igCount + waCount > 0,
      manualDone: doneSet.has(7),
      summary: `${waCount} WhatsApp · ${igCount} Instagram conectado(s)`,
      href: "/app/connections",
      hrefLabel: "Gerenciar Conexões",
    },
    {
      step: 8,
      title: "Base de Conhecimento",
      subtitle: "Enviar PDFs, URLs, FAQs, validade e imagens dos produtos.",
      autoDetectedDone: (kbRes.count ?? 0) > 0,
      manualDone: doneSet.has(8),
      summary: `${kbRes.count ?? 0} base(s) de conhecimento`,
      href: "/app/knowledge",
      hrefLabel: "Gerenciar Conhecimento",
    },
    {
      step: 9,
      title: "Agentes de IA & Fluxos",
      subtitle: "Identidade da IA (Sophia), ferramentas, agendamentos e transbordo humano.",
      autoDetectedDone: (agentsRes.count ?? 0) > 0,
      manualDone: doneSet.has(9),
      summary: `${agentsRes.count ?? 0} agente(s) de IA configurado(s)`,
      href: "/app/agents",
      hrefLabel: "Configurar Agentes IA",
    },
    {
      step: 10,
      title: "Importação Inicial",
      subtitle: "Importar planilha de contatos, empresas ou produtos com deduplicação.",
      autoDetectedDone: (importsRes.count ?? 0) > 0,
      manualDone: doneSet.has(10),
      summary: `${importsRes.count ?? 0} lote(s) importado(s)`,
      href: "/app/imports",
      hrefLabel: "Ir para Importação",
    },
    {
      step: 11,
      title: "Privacidade e LGPD",
      subtitle: "Definir DPO, URLs de privacidade e fluxo de solicitações de titulares.",
      autoDetectedDone: !!ws.dpo_email,
      manualDone: doneSet.has(11),
      summary: ws.dpo_email ? `DPO: ${ws.dpo_email}` : "Informe o e-mail do DPO em Administração",
      href: "/app/company",
      hrefLabel: "Configurar DPO e LGPD",
    },
    {
      step: 12,
      title: "Go-live",
      subtitle: "Checklist final de publicação e acompanhamento em produção.",
      autoDetectedDone: !!onboarding.go_live_approved,
      manualDone: doneSet.has(12),
      summary: onboarding.go_live_approved ? "Go-live aprovado para produção" : "Revise os itens e aprove o Go-live",
      href: "/app/reports",
      hrefLabel: "Abrir Relatórios",
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Wand2}
        title="Wizard de Implantação"
        description="Implantação guiada em 12 etapas conectada ao estado real da sua empresa no banco de dados."
        breadcrumb={[{ label: "Empresa e Governança" }, { label: "Wizard de Implantação" }]}
      />
      <WizardClient
        steps={steps}
        onboarding={onboarding}
        workspace={ws as { id: string; name: string; cnpj: string | null; segment: string | null; company_size: string | null; timezone: string; dpo_email: string | null }}
        canEdit={ctx.can("company_profile", "U")}
      />
    </div>
  );
}
