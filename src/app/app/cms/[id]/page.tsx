import { notFound, redirect } from "next/navigation";
import { Building2 } from "lucide-react";
import { PageHeader } from "@/components/ui/page";
import { CmsUnitTabs } from "@/components/cms/CmsUnitTabs";
import type { CmsAgentOption, CmsKbOption } from "@/components/cms/tabs/CmsKnowledgeAgentsTab";
import { admin } from "@/lib/supabase/admin";
import { getSaoPauloDateParts } from "@/lib/cms/dates";
import { getTrackedLinksStats30d } from "@/lib/cms/links";
import { canAccessEmpreendimento, getCmsSessionContext } from "@/lib/cms/permissions";
import { env } from "@/lib/env";
import type {
  AgendaEventoRow,
  AgentePapel,
  AtendimentoLogRow,
  CampanhaOfertaRow,
  DiretorioItemRow,
  EmpreendimentoRow,
  IntegracaoSyncRow,
  KnowledgeEscopo,
  LpBannerRow,
  LpBlocoRow,
  ProgramacaoDinamicaRow,
} from "@/lib/cms/types";

export const dynamic = "force-dynamic";

export default async function CmsUnitDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await getCmsSessionContext();

  if (!canAccessEmpreendimento(ctx, id)) {
    redirect("/app/cms");
  }

  const db = admin();
  const { data: unitRow, error } = await db
    .from("empreendimentos")
    .select("*")
    .eq("id", id)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();

  if (error || !unitRow) {
    notFound();
  }

  const unit = unitRow as EmpreendimentoRow;
  const { todayIso } = getSaoPauloDateParts();

  const [
    bannersRes,
    blocosRes,
    dirRes,
    evtRes,
    campRes,
    progRes,
    integRes,
    kbRes,
    agentsRes,
    logsRes,
    linkStats,
  ] = await Promise.all([
    db.from("lp_banners_carrossel").select("*").eq("empreendimento_id", id).order("ordem", { ascending: true }),
    db.from("lp_blocos_conteudo").select("*").eq("empreendimento_id", id).order("ordem", { ascending: true }),
    db.from("diretorio_itens").select("*").eq("empreendimento_id", id).order("nome", { ascending: true }),
    db.from("agenda_eventos").select("*").eq("empreendimento_id", id).order("data_inicio", { ascending: false }),
    db.from("campanhas_ofertas").select("*").eq("empreendimento_id", id).order("data_inicio", { ascending: false }),
    db.from("programacao_dinamica").select("*").eq("empreendimento_id", id).order("data_inicio", { ascending: false }),
    db.from("integracoes_sync").select("*").eq("empreendimento_id", id).order("criado_em", { ascending: false }),
    db
      .from("knowledge_bases")
      .select("id, name, category, escopo, empreendimento_id, max_documentos, knowledge_documents(count)")
      .eq("workspace_id", ctx.workspaceId)
      .is("archived_at", null)
      .order("name", { ascending: true }),
    db
      .from("ai_agents")
      .select("id, name, status, papel, intencoes_atendidas, knowledge_base_ids, modelo_ia")
      .eq("workspace_id", ctx.workspaceId)
      .order("name", { ascending: true }),
    db
      .from("atendimento_logs")
      .select("*")
      .eq("empreendimento_id", id)
      .order("criado_em", { ascending: false })
      .limit(20),
    getTrackedLinksStats30d(ctx.workspaceId, id),
  ]);

  const banners = (bannersRes.data ?? []) as LpBannerRow[];
  const blocos = (blocosRes.data ?? []) as LpBlocoRow[];
  const diretorio = (dirRes.data ?? []) as DiretorioItemRow[];
  const eventos = (evtRes.data ?? []) as AgendaEventoRow[];
  const campanhas = (campRes.data ?? []) as CampanhaOfertaRow[];
  const programacao = (progRes.data ?? []) as ProgramacaoDinamicaRow[];
  const integracoes = (integRes.data ?? []) as IntegracaoSyncRow[];
  const logs = (logsRes.data ?? []) as AtendimentoLogRow[];

  const bases: CmsKbOption[] = (kbRes.data ?? []).map((b) => ({
    id: b.id as string,
    name: b.name as string,
    category: (b.category as string) || "Geral",
    escopo: ((b.escopo as KnowledgeEscopo | null) ?? "global"),
    empreendimento_id: (b.empreendimento_id as string | null) ?? null,
    max_documentos: Number(b.max_documentos ?? 30),
    docsCount: (b.knowledge_documents as unknown as Array<{ count: number }>)?.[0]?.count ?? 0,
  }));

  const agents: CmsAgentOption[] = (agentsRes.data ?? []).map((a) => ({
    id: a.id as string,
    name: a.name as string,
    status: a.status as string,
    papel: (a.papel as AgentePapel | null) ?? null,
    intencoes_atendidas: (a.intencoes_atendidas as string[]) ?? [],
    knowledge_base_ids: (a.knowledge_base_ids as string[]) ?? [],
    modelo_ia: (a.modelo_ia as string | null) ?? null,
  }));

  const counts = {
    banners: banners.filter((b) => b.ativo).length,
    blocos: blocos.filter((b) => b.ativo).length,
    diretorio: diretorio.filter((d) => d.ativo).length,
    eventosAtivos: eventos.filter((e) => e.ativo && e.data_fim >= todayIso).length,
    campanhasAtivas: campanhas.filter((c) => c.ativo && c.data_fim >= todayIso).length,
    programacaoAtiva: programacao.filter((p) => p.ativo && p.data_fim >= todayIso).length,
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Building2}
        title={unit.nome}
        description={`Painel unificado do empreendimento (${unit.tipo_negocio}) • Rota pública: /lp/${unit.slug}`}
        breadcrumb={[{ label: "CMS & Landing Pages", href: "/app/cms" }, { label: unit.nome }]}
      />
      <CmsUnitTabs
        unit={unit}
        appBaseUrl={env.appUrl}
        banners={banners}
        blocos={blocos}
        diretorio={diretorio}
        eventos={eventos}
        campanhas={campanhas}
        programacao={programacao}
        integracoes={integracoes}
        bases={bases}
        agents={agents}
        linkStats={linkStats}
        logs={logs}
        counts={counts}
      />
    </div>
  );
}
