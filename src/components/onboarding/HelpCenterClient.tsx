"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Search,
  CheckSquare,
  Square,
  PlayCircle,
  Printer,
  Compass,
  FileText,
  ExternalLink,
} from "lucide-react";
import { toTenantHref } from "@/lib/company/slug";
import { isRouteAllowedForProfile, type CanonicalProfileKey } from "@/lib/crm/profile-access";
import { CATEGORY_LABELS, searchHelpGlossary } from "@/lib/help/knowledge-glossary";

type GuideProfileKey = "executivo" | "gerente" | "diretor" | "analista";

const ROLE_GUIDES: Record<
  GuideProfileKey,
  { title: string; subtitle: string; dailySteps: string[]; keyTips: string[] }
> = {
  executivo: {
    title: "Cartilha do Executivo Comercial",
    subtitle: "Guia rápido de 1 página para gestão diária da carteira e agendamentos.",
    dailySteps: [
      "Revise seu Perfil Profissional em /app/profile (foto, cargo, WhatsApp corporativo e aceite LGPD para aparecer no card de confirmação de reuniões).",
      "Acesse Contatos e Leads e use o filtro 'Em andamento (sem contrato)' para priorizar negociações ativas.",
      "Registre todas as ligações, mensagens e reuniões em Atividades para manter seu histórico e indicadores atualizados.",
      "Confirme a disponibilidade física das lojas no sistema externo antes de formalizar propostas comerciais.",
      "Acompanhe sua própria performance e tempo de funil em Relatórios.",
    ],
    keyTips: [
      "Seu painel exibe exclusivamente sua carteira.",
      "Sempre preencha o motivo ao cancelar ou remarcar uma reunião.",
      "Dúvidas sobre transferência de carteira devem ser solicitadas ao Gerente Comercial.",
    ],
  },
  gerente: {
    title: "Cartilha do Gerente Comercial",
    subtitle: "Governança da equipe, transferências auditadas e acompanhamento de funil.",
    dailySteps: [
      "Monitore a Caixa de Distribuição e as reuniões pendentes de atribuição (SLA de 2h).",
      "Para redistribuir um lead, use o ícone de Transferir em Contatos ou na ficha 360° — preencha a justificativa obrigatória; conversas, negócios abertos e tarefas pendentes vão juntos automaticamente.",
      "Acompanhe o Ranking da sua equipe e o gargalo do funil (tempo mediano entre etapas) em Relatórios.",
      "Mantenha o cadastro de Empreendimentos e Lojas atualizado em Produtos e serviços, rodando a conciliação de ABL sempre que houver revisão da planta.",
    ],
    keyTips: [
      "Toda transferência gera registro permanente com quem transferiu, de quem para quem, data/hora e justificativa.",
      "Use o filtro por período e exporte CSV sempre que precisar compartilhar números em reunião semanal.",
    ],
  },
  diretor: {
    title: "Cartilha da Diretoria",
    subtitle: "Visão consolidada do grupo, ranking completo e indicadores estratégicos.",
    dailySteps: [
      "Use o seletor no topo para alternar entre um shopping específico ou a visão consolidada do grupo.",
      "Em Relatórios, acompanhe o Ranking completo de executivos (contratos assinados, prospecções, conversão e ciclo médio) e identifique gargalos de etapa.",
      "Acompanhe o Mix por Segmento × Piso dentro de cada Empreendimento em Produtos e serviços.",
      "Caso necessário, realize transferências estratégicas diretamente pela ficha do contato com registro auditável.",
    ],
    keyTips: [
      "As definições de métricas estão disponíveis no ícone '?' ao lado de cada indicador.",
      "Os formulários versionados preservam o histórico intacto mesmo após alterações de perguntas.",
    ],
  },
  analista: {
    title: "Cartilha do Analista Comercial",
    subtitle: "Qualificação de leads, formulários personalizados e manutenção cadastral.",
    dailySteps: [
      "Cadastre e atualize formulários personalizados em Formulários — use o template pronto de Franquia & Expansão para qualificação comercial.",
      "Analise a distribuição percentual de respostas por pergunta e exporte CSV quando necessário.",
      "Organize atividades manuais e cadências de follow-up apoiando a equipe executiva.",
      "Apoie a conciliação de ABL (m²) subindo a tabela oficial de referência dentro do Empreendimento.",
    ],
    keyTips: [
      "Ao editar perguntas de um formulário, uma nova versão é criada automaticamente sem afetar respostas antigas.",
      "Mantenha segmentos e pisos padronizados para preservar a qualidade da matriz de Mix.",
    ],
  },
};

const MICRO_VIDEOS = [
  { id: "v1", title: "Primeiros passos e aceite LGPD", duration: "1:15", topic: "Perfil & Acesso", requiredHref: "/app/profile", desc: "Como aceitar os termos no 1º login e completar seu card profissional para reuniões." },
  { id: "v2", title: "Como transferir leads com histórico", duration: "1:40", topic: "Governança", requiredHref: "/app/contacts", desc: "Passo a passo do modal de transferência para Admin, Diretor e Gerente." },
  { id: "v3", title: "Empreendimentos, Lojas e Conciliação de ABL", duration: "2:00", topic: "Catálogo", requiredHref: "/app/crm/products", desc: "Como cadastrar lojas vinculadas ao shopping, ver o Mix e validar metragens (m²)." },
  { id: "v4", title: "Ranking de Executivos e Tempo de Funil", duration: "1:35", topic: "Relatórios", requiredHref: "/app/reports", desc: "Como interpretar contratos assinados, conversão e gargalos por etapa." },
  { id: "v5", title: "Formulários Personalizados & Resultados", duration: "1:50", topic: "Captação", requiredHref: "/app/forms", desc: "Como criar perguntas condicionais, usar o template Franquia & Expansão e ler gráficos." },
];

const INITIAL_CHECKLIST = [
  { id: "chk_profile", label: "Completar foto, cargo e WhatsApp em Meu Perfil", href: "/app/profile" },
  { id: "chk_contacts", label: "Explorar o filtro 'Em andamento (sem contrato)' em Contatos", href: "/app/contacts" },
  { id: "chk_products", label: "Conhecer o cadastro de Empreendimentos e Lojas", href: "/app/crm/products" },
  { id: "chk_reports", label: "Acessar Relatórios e conferir o Ranking e Funil", href: "/app/reports" },
  { id: "chk_forms", label: "Revisar os Formulários personalizados e resultados", href: "/app/forms" },
];

export function HelpCenterClient({
  activeSlug,
  profileCompleted,
  allowedRoutes = ["*"],
  isSuperAdmin = false,
  profileKey = "administrador",
}: {
  activeSlug?: string | null;
  profileCompleted?: boolean;
  allowedRoutes?: string[];
  isSuperAdmin?: boolean;
  profileKey?: CanonicalProfileKey;
}) {
  const allowedGuides = useMemo<GuideProfileKey[]>(() => {
    if (isSuperAdmin || profileKey === "administrador") {
      return ["executivo", "gerente", "diretor", "analista"];
    }
    if (profileKey === "diretor") return ["diretor", "gerente", "executivo"];
    if (profileKey === "commercial_manager") return ["gerente", "executivo"];
    if (profileKey === "commercial_analyst") return ["analista"];
    return ["executivo"];
  }, [isSuperAdmin, profileKey]);

  const [search, setSearch] = useState("");
  const [activeGuide, setActiveGuide] = useState<GuideProfileKey>(allowedGuides[0] ?? "executivo");
  const [checked, setChecked] = useState<Record<string, boolean>>(() =>
    profileCompleted ? { chk_profile: true } : ({} as Record<string, boolean>),
  );

  const visibleChecklist = useMemo(
    () =>
      INITIAL_CHECKLIST.filter(
        (c) => c.href === "/app/profile" || isRouteAllowedForProfile(c.href, allowedRoutes, isSuperAdmin),
      ),
    [allowedRoutes, isSuperAdmin],
  );

  const filteredVideos = useMemo(() => {
    const permitted = MICRO_VIDEOS.filter(
      (v) =>
        v.requiredHref === "/app/profile" ||
        isRouteAllowedForProfile(v.requiredHref, allowedRoutes, isSuperAdmin),
    );
    const q = search.trim().toLowerCase();
    if (!q) return permitted;
    return permitted.filter((v) =>
      `${v.title} ${v.topic} ${v.desc}`.toLowerCase().includes(q),
    );
  }, [search, allowedRoutes, isSuperAdmin]);

  const glossaryResults = useMemo(
    () => searchHelpGlossary(search, allowedRoutes, isSuperAdmin, 8),
    [search, allowedRoutes, isSuperAdmin],
  );

  const guide = ROLE_GUIDES[allowedGuides.includes(activeGuide) ? activeGuide : allowedGuides[0]];
  const doneCount = visibleChecklist.filter((c) => checked[c.id]).length;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-navy-900 text-cyan-electric">
            <BookOpen className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-bold text-navy-900 dark:text-white">
              Central de Ajuda e Cartilha de Navegação
            </h1>
            <p className="text-xs text-gray-500">
              Cartilhas por perfil (PDF), checklist de primeiros passos, micro-vídeos e tour guiado.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={toTenantHref("/app?tour=1", activeSlug)}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs"
          >
            <Compass className="h-3.5 w-3.5" /> Refazer tour guiado
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="btn-primary inline-flex items-center gap-1.5 text-xs"
          >
            <Printer className="h-3.5 w-3.5" /> Imprimir / Salvar Cartilha (PDF)
          </button>
        </div>
      </div>

      <div className="relative max-w-md print:hidden">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Pergunte sobre um campo, tela ou dúvida..."
          className="input w-full pl-9 text-xs"
        />
      </div>

      {glossaryResults.length > 0 && (
        <div className="card space-y-2 p-4 print:hidden">
          <h2 className="text-xs font-bold uppercase tracking-wider text-brand-600">
            Respostas rápidas para &ldquo;{search.trim()}&rdquo;
          </h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {glossaryResults.map((entry) => (
              <Link
                key={entry.id}
                href={toTenantHref(entry.href, activeSlug)}
                className="rounded-xl border border-gray-100 bg-gray-50/70 p-3 transition hover:border-brand-300 hover:bg-brand-50/30"
              >
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-navy-900">
                  <span>{entry.title}</span>
                  <span className="rounded bg-white px-1.5 py-0.5 text-[9px] uppercase text-gray-500 ring-1 ring-gray-200">
                    {CATEGORY_LABELS[entry.category]}
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-gray-600">{entry.summary}</p>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Cartilha por Perfil (imprimível em PDF) */}
        <div className="card p-6 lg:col-span-2 print:border-0 print:shadow-none">
          <div className="flex flex-wrap gap-1.5 border-b border-gray-100 pb-4 print:hidden">
            {(
              [
                { key: "executivo", label: "Executivo" },
                { key: "gerente", label: "Gerente Comercial" },
                { key: "diretor", label: "Diretor" },
                { key: "analista", label: "Analista" },
              ] as const
            )
              .filter((t) => allowedGuides.includes(t.key))
              .map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveGuide(t.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeGuide === t.key
                    ? "bg-navy-900 text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="mt-4 space-y-4">
            <div className="flex items-start gap-3">
              <FileText className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" />
              <div>
                <h2 className="text-lg font-bold text-navy-900 dark:text-white">{guide.title}</h2>
                <p className="text-xs text-gray-500">{guide.subtitle}</p>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                Passo a passo no dia a dia
              </h3>
              <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-gray-700 dark:text-gray-200">
                {guide.dailySteps.map((s, i) => (
                  <li key={i} className="leading-relaxed">{s}</li>
                ))}
              </ol>
            </div>

            <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-4 text-xs text-navy-900">
              <div className="font-bold">Dicas importantes</div>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-gray-700">
                {guide.keyTips.map((tip, i) => (
                  <li key={i}>{tip}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* Checklist de primeiros passos */}
        <div className="card space-y-3 p-5 print:hidden">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-navy-900 dark:text-white">
              Checklist de primeiros passos
            </h2>
            <span className="text-xs font-semibold text-brand-600">
              {doneCount}/{visibleChecklist.length}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${visibleChecklist.length > 0 ? Math.round((doneCount / visibleChecklist.length) * 100) : 0}%` }}
            />
          </div>
          <ul className="space-y-2 text-xs">
            {visibleChecklist.map((item) => {
              const isDone = Boolean(checked[item.id]);
              return (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-gray-100 p-2.5"
                >
                  <button
                    type="button"
                    onClick={() => setChecked((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                    className="flex items-start gap-2 text-left"
                  >
                    {isDone ? (
                      <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <Square className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                    )}
                    <span className={isDone ? "line-through text-gray-400" : "text-gray-700"}>
                      {item.label}
                    </span>
                  </button>
                  <Link
                    href={toTenantHref(item.href, activeSlug)}
                    className="shrink-0 text-brand-600 hover:text-brand-800"
                    title="Abrir"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* Micro-vídeos */}
      <section className="space-y-3 print:hidden">
        <h2 className="text-sm font-bold text-navy-900 dark:text-white">
          Micro-vídeos de treinamento (1–2 min)
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredVideos.map((v) => (
            <div key={v.id} className="card flex flex-col gap-2 p-4">
              <div className="flex items-center justify-between text-[11px]">
                <span className="rounded-full bg-brand-50 px-2 py-0.5 font-semibold text-brand-700">
                  {v.topic}
                </span>
                <span className="tabular-nums text-gray-500">{v.duration}</span>
              </div>
              <div className="flex items-start gap-2">
                <PlayCircle className="mt-0.5 h-5 w-5 shrink-0 text-navy-900" />
                <div>
                  <div className="text-sm font-bold text-navy-900 dark:text-white">{v.title}</div>
                  <p className="mt-1 text-xs text-gray-500">{v.desc}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
