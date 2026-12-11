"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  Calendar,
  Clock,
  Film,
  FlaskConical,
  LayoutDashboard,
  Palette,
  Store,
} from "lucide-react";
import type { TrackedLinkStats30d } from "@/lib/cms/links";
import type {
  AgendaEventoRow,
  AtendimentoLogRow,
  CampanhaOfertaRow,
  DiretorioItemRow,
  EmpreendimentoRow,
  IntegracaoSyncRow,
  LpBannerRow,
  LpBlocoRow,
  ProgramacaoDinamicaRow,
} from "@/lib/cms/types";
import { CmsDashboardTab } from "./tabs/CmsDashboardTab";
import { CmsVisualLpTab } from "./tabs/CmsVisualLpTab";
import { CmsInfoHoursTab } from "./tabs/CmsInfoHoursTab";
import { CmsDirectoryTab } from "./tabs/CmsDirectoryTab";
import { CmsEventsCampaignsTab } from "./tabs/CmsEventsCampaignsTab";
import { CmsProgrammingWebhooksTab } from "./tabs/CmsProgrammingWebhooksTab";
import { CmsKnowledgeAgentsTab, type CmsAgentOption, type CmsKbOption } from "./tabs/CmsKnowledgeAgentsTab";
import { CmsImportAndTestTab } from "./tabs/CmsImportAndTestTab";

type TabKey =
  | "dashboard"
  | "visual"
  | "info"
  | "diretorio"
  | "eventos"
  | "programacao"
  | "conhecimento"
  | "teste";

const TABS: Array<{ key: TabKey; label: string; icon: typeof LayoutDashboard }> = [
  { key: "dashboard", label: "Dashboard & Cliques", icon: BarChart3 },
  { key: "visual", label: "Página & Visual (LP)", icon: Palette },
  { key: "info", label: "Informações & Horários", icon: Clock },
  { key: "diretorio", label: "Diretório", icon: Store },
  { key: "eventos", label: "Eventos & Campanhas", icon: Calendar },
  { key: "programacao", label: "Programação & Webhooks", icon: Film },
  { key: "conhecimento", label: "Bases & Agentes", icon: BookOpen },
  { key: "teste", label: "Importador JSON & Testar Agente", icon: FlaskConical },
];

export function CmsUnitTabs(props: {
  unit: EmpreendimentoRow;
  appBaseUrl: string;
  banners: LpBannerRow[];
  blocos: LpBlocoRow[];
  diretorio: DiretorioItemRow[];
  eventos: AgendaEventoRow[];
  campanhas: CampanhaOfertaRow[];
  programacao: ProgramacaoDinamicaRow[];
  integracoes: IntegracaoSyncRow[];
  bases: CmsKbOption[];
  agents: CmsAgentOption[];
  linkStats: TrackedLinkStats30d;
  logs: AtendimentoLogRow[];
  counts: {
    banners: number;
    blocos: number;
    diretorio: number;
    eventosAtivos: number;
    campanhasAtivas: number;
    programacaoAtiva: number;
  };
}) {
  const [activeTab, setActiveTab] = useState<TabKey>("dashboard");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/app/cms" className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-800">
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Empreendimentos
        </Link>
        <button
          type="button"
          onClick={() => setActiveTab("teste")}
          className="btn-secondary text-xs"
        >
          <FlaskConical className="h-3.5 w-3.5 text-brand-600" /> Testar Agente desta Unidade
        </button>
      </div>

      {/* Barra de abas */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-zinc-200 bg-white p-1.5">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                active
                  ? "bg-brand-600 text-white shadow-xs"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {activeTab === "dashboard" && (
        <CmsDashboardTab unit={props.unit} counts={props.counts} linkStats={props.linkStats} logs={props.logs} />
      )}
      {activeTab === "visual" && (
        <CmsVisualLpTab unit={props.unit} banners={props.banners} blocos={props.blocos} />
      )}
      {activeTab === "info" && <CmsInfoHoursTab unit={props.unit} />}
      {activeTab === "diretorio" && (
        <CmsDirectoryTab empreendimentoId={props.unit.id} items={props.diretorio} />
      )}
      {activeTab === "eventos" && (
        <CmsEventsCampaignsTab
          empreendimentoId={props.unit.id}
          eventos={props.eventos}
          campanhas={props.campanhas}
        />
      )}
      {activeTab === "programacao" && (
        <CmsProgrammingWebhooksTab
          empreendimentoId={props.unit.id}
          appBaseUrl={props.appBaseUrl}
          programacao={props.programacao}
          integracoes={props.integracoes}
        />
      )}
      {activeTab === "conhecimento" && (
        <CmsKnowledgeAgentsTab unit={props.unit} bases={props.bases} agents={props.agents} />
      )}
      {activeTab === "teste" && (
        <CmsImportAndTestTab empreendimentoId={props.unit.id} unitName={props.unit.nome} />
      )}
    </div>
  );
}
