"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge, Btn, Spinner } from "@/components/cms-v2/ui";
import { toast, useCmsHref } from "@/lib/cms-v2/store";
import { PendingAccessRequestsCard } from "./PendingAccessRequestsCard";
import type {
  CostConfigItem,
  DashboardPeriod,
  RecurrenceDashboardData,
  TipoAtendimentoCusto,
} from "@/lib/cms/recurrence-dashboard";

interface DashboardApiResponse extends RecurrenceDashboardData {
  canWrite?: boolean;
}

const PERIOD_OPTIONS: Array<{ value: DashboardPeriod; label: string }> = [
  { value: "7d", label: "7 dias" },
  { value: "30d", label: "30 dias" },
  { value: "mes_anterior", label: "Mês anterior" },
  { value: "personalizado", label: "Personalizado" },
];

function formatBrl(v: number): string {
  return v.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function RecurrenceDashboard() {
  const cmsHref = useCmsHref();

  const [empreendimentoId, setEmpreendimentoId] = useState<string>("todos");
  const [period, setPeriod] = useState<DashboardPeriod>("30d");
  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date(Date.now() - 29 * 86_400_000);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => new Date().toISOString().slice(0, 10));

  const [data, setData] = useState<DashboardApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Modal: Resolver Demanda (KPI 4)
  const [resolveModal, setResolveModal] = useState<{
    id: string;
    question: string;
    empreendimentoId: string;
    target: "faq" | "diretorio";
    title: string;
    answerOrKeywords: string;
  } | null>(null);
  const [resolving, setResolving] = useState(false);

  // Modal: Configurar custos/hora (KPI 5)
  const [costsModalOpen, setCostsModalOpen] = useState(false);
  const [editableCosts, setEditableCosts] = useState<
    Array<{
      tipo_atendimento: TipoAtendimentoCusto;
      cargo: string;
      custo_hora: string;
      minutos_poupados: string;
    }>
  >([]);
  const [savingCosts, setSavingCosts] = useState(false);

  const buildQueryString = useCallback(() => {
    const qs = new URLSearchParams();
    qs.set("empreendimentoId", empreendimentoId);
    qs.set("period", period);
    if (period === "personalizado") {
      if (customStart) qs.set("startDate", customStart);
      if (customEnd) qs.set("endDate", customEnd);
    }
    return qs.toString();
  }, [empreendimentoId, period, customStart, customEnd]);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/cms/dashboard?${buildQueryString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha ao carregar dashboard de recorrência.");
      setData(json as DashboardApiResponse);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao carregar indicadores.", "error");
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const openCostsModal = () => {
    const source: CostConfigItem[] = data?.custosConfig ?? [];
    setEditableCosts(
      source.map((c) => ({
        tipo_atendimento: c.tipo_atendimento,
        cargo: c.cargo,
        custo_hora: String(c.custo_hora),
        minutos_poupados: String(c.minutos_poupados),
      })),
    );
    setCostsModalOpen(true);
  };

  const handleSaveCosts = async () => {
    setSavingCosts(true);
    try {
      const items = editableCosts.map((c) => ({
        tipo_atendimento: c.tipo_atendimento,
        cargo: c.cargo,
        custo_hora: Number(c.custo_hora.replace(",", ".")),
        minutos_poupados: Number(c.minutos_poupados.replace(",", ".")),
      }));
      const res = await fetch("/api/cms/dashboard/costs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empreendimentoId, items }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha ao salvar custos.");
      toast("Custos atualizados! Economia de Atendimento recalculada.", "ok");
      setCostsModalOpen(false);
      await loadDashboard();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao salvar custos.", "error");
    } finally {
      setSavingCosts(false);
    }
  };

  const handleResolveDemand = async () => {
    if (!resolveModal) return;
    setResolving(true);
    try {
      const res = await fetch("/api/cms/dashboard/resolve-demand", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          demandId: resolveModal.id,
          target: resolveModal.target,
          empreendimentoId: resolveModal.empreendimentoId || null,
          title: resolveModal.title,
          answerOrKeywords: resolveModal.answerOrKeywords,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha ao resolver demanda.");
      toast(
        resolveModal.target === "faq"
          ? "FAQ publicada e demanda marcada como resolvida!"
          : "Diretório atualizado e demanda marcada como resolvida!",
        "ok",
      );
      setResolveModal(null);
      await loadDashboard();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao resolver demanda.", "error");
    } finally {
      setResolving(false);
    }
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const res = await fetch(`/api/cms/dashboard/report-pdf?${buildQueryString()}`);
      if (!res.ok) throw new Error("Não foi possível gerar o PDF executivo.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `relatorio-executivo-${data?.range.startDate ?? "periodo"}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast("Relatório Executivo (PDF) exportado.", "ok");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao exportar PDF.", "error");
    } finally {
      setExportingPdf(false);
    }
  };

  const canWrite = data?.canWrite !== false;
  const maxCatCount = Math.max(
    1,
    ...(data?.kpi2Chamados.byCategory.map((c) => c.count) ?? [1]),
  );

  return (
    <section className="mb-8">
      {/* Barra fixa superior de filtros do Dashboard de Recorrência */}
      <div className="sticky top-16 z-10 mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white/95 p-4 shadow-xs backdrop-blur dark:border-gray-800 dark:bg-gray-900/95">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={empreendimentoId}
            onChange={(e) => setEmpreendimentoId(e.target.value)}
            aria-label="Filtrar empreendimento no dashboard"
            className="h-10 min-w-52 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-800 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
          >
            <option value="todos">Todos do Grupo</option>
            {(data?.empreendimentos ?? []).map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.nome}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-gray-700 dark:bg-gray-800/80">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPeriod(opt.value)}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  period === opt.value
                    ? "bg-white text-brand-600 shadow-xs dark:bg-gray-900 dark:text-brand-400"
                    : "text-gray-600 hover:text-gray-900 dark:text-gray-300"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {period === "personalizado" && (
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Data inicial"
                className="h-9 rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
              />
              <span className="text-gray-400">a</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="Data final"
                className="h-9 rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={cmsHref("/contatos-autorizados")}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
          >
            🔐 Contatos CSV
          </Link>
          <Btn onClick={handleExportPdf} disabled={exportingPdf || loading}>
            {exportingPdf ? "Gerando PDF..." : "Exportar Relatório Executivo (PDF)"}
          </Btn>
        </div>
      </div>

      {/* Card em destaque: Solicitações de Acesso Aguardando Liberação (só aparece quando > 0) */}
      <PendingAccessRequestsCard
        empreendimentoId={empreendimentoId}
        canWrite={canWrite}
        onChanged={loadDashboard}
      />

      {loading && !data ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-10 dark:border-gray-800 dark:bg-white/[0.03]">
          <Spinner />
        </div>
      ) : data ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
          {/* KPI 1 — Cliques Rastreados */}
          <div className="flex flex-col justify-between rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
                  Cliques Rastreados
                </span>
                <Badge color="brand">CTR {data.kpi1Cliques.ctrPercent}%</Badge>
              </div>
              <p className="text-3xl font-bold text-gray-900 dark:text-white">
                {data.kpi1Cliques.totalCliques.toLocaleString("pt-BR")}
              </p>
              <p className="mt-0.5 text-xs text-gray-500">
                {data.kpi1Cliques.totalEnvios.toLocaleString("pt-BR")} envios no período
              </p>

              <div className="mt-4 border-t border-gray-100 pt-3 dark:border-gray-800">
                <p className="mb-1.5 text-[11px] font-semibold text-gray-400 uppercase">
                  Top 3 Links
                </p>
                {data.kpi1Cliques.topLinks.length === 0 ? (
                  <p className="text-xs text-gray-400">Sem cliques no período.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {data.kpi1Cliques.topLinks.slice(0, 3).map((l) => (
                      <li key={l.id} className="flex items-center justify-between gap-2">
                        <span
                          className="truncate text-gray-700 dark:text-gray-300"
                          title={l.url_destino_original}
                        >
                          /r/{l.codigo_curto} · {l.origem_tipo}
                        </span>
                        <span className="shrink-0 font-semibold text-gray-900 dark:text-white">
                          {l.total_cliques}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          {/* KPI 2 — Chamados Abertos via IA */}
          <div className="flex flex-col justify-between rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
                  Chamados via IA
                </span>
                <Badge color={data.kpi2Chamados.dentroSlaPercent >= 85 ? "success" : "warning"}>
                  SLA {data.kpi2Chamados.dentroSlaPercent}%
                </Badge>
              </div>
              <p className="text-3xl font-bold text-gray-900 dark:text-white">
                {data.kpi2Chamados.total.toLocaleString("pt-BR")}
              </p>
              <p className="mt-0.5 text-xs text-gray-500">Dentro do prazo SLA por unidade</p>

              {/* Mini gráfico de barras por categoria */}
              <div className="mt-4 border-t border-gray-100 pt-3 dark:border-gray-800">
                <p className="mb-2 text-[11px] font-semibold text-gray-400 uppercase">
                  Por categoria
                </p>
                {data.kpi2Chamados.byCategory.length === 0 ? (
                  <p className="text-xs text-gray-400">Nenhum chamado aberto via IA.</p>
                ) : (
                  <div className="space-y-2">
                    {data.kpi2Chamados.byCategory.slice(0, 4).map((cat) => {
                      const pct = Math.max(8, Math.round((cat.count / maxCatCount) * 100));
                      return (
                        <div key={cat.category}>
                          <div className="mb-0.5 flex items-center justify-between text-[11px]">
                            <span className="truncate text-gray-600 dark:text-gray-300">
                              {cat.category}
                            </span>
                            <span className="ms-2 font-semibold text-gray-800 dark:text-white">
                              {cat.count}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                            <div
                              className="h-full rounded-full bg-brand-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* KPI 3 — Reuniões Agendadas */}
          <div className="flex flex-col justify-between rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
                  Reuniões Agendadas
                </span>
                <Badge color="success">{data.kpi3Reunioes.conversaoPercent}% conv.</Badge>
              </div>
              <p className="text-3xl font-bold text-gray-900 dark:text-white">
                {data.kpi3Reunioes.totalReunioes.toLocaleString("pt-BR")}
              </p>
              <p className="mt-0.5 text-xs text-gray-500">
                {data.kpi3Reunioes.reunioesConfirmadas} confirmadas ·{" "}
                {data.kpi3Reunioes.reunioesSolicitadas} solicitadas
              </p>

              <div className="mt-4 border-t border-gray-100 pt-3 dark:border-gray-800">
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="text-gray-500">Leads capturados</span>
                  <span className="font-semibold text-gray-900 dark:text-white">
                    {data.kpi3Reunioes.totalLeads}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.min(100, data.kpi3Reunioes.conversaoPercent)}%` }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-gray-400">
                  Funil LP (#LD-XXXX) + Chat Comercial
                </p>
              </div>
            </div>
          </div>

          {/* KPI 4 — Perguntas Sem Resposta (Radar de Demandas) */}
          <div className="flex flex-col justify-between rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
                  Radar de Demandas
                </span>
                <Badge color={data.kpi4RadarDemandas.totalFallbacks > 0 ? "warning" : "success"}>
                  {data.kpi4RadarDemandas.openQuestionsCount} abertas
                </Badge>
              </div>
              <p className="text-3xl font-bold text-gray-900 dark:text-white">
                {data.kpi4RadarDemandas.totalFallbacks.toLocaleString("pt-BR")}
              </p>
              <p className="mt-0.5 text-xs text-gray-500">Perguntas sem resposta na base</p>

              <div className="mt-4 border-t border-gray-100 pt-3 dark:border-gray-800">
                <p className="mb-1.5 text-[11px] font-semibold text-gray-400 uppercase">
                  Top 5 Lacunas
                </p>
                {data.kpi4RadarDemandas.topDemands.length === 0 ? (
                  <p className="text-xs text-emerald-600 dark:text-emerald-400">
                    Nenhuma lacuna aberta no período!
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {data.kpi4RadarDemandas.topDemands.map((d) => (
                      <li key={d.id} className="flex items-start justify-between gap-2">
                        <span
                          className="line-clamp-2 text-gray-700 dark:text-gray-300"
                          title={d.question}
                        >
                          <b className="text-amber-600 dark:text-amber-400">{d.occurrences}x</b>{" "}
                          {d.question}
                        </span>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() =>
                              setResolveModal({
                                id: d.id,
                                question: d.question,
                                empreendimentoId:
                                  d.empreendimento_id ??
                                  (empreendimentoId !== "todos"
                                    ? empreendimentoId
                                    : data.empreendimentos[0]?.id ?? ""),
                                target: "faq",
                                title: d.question,
                                answerOrKeywords: "",
                              })
                            }
                            className="shrink-0 cursor-pointer rounded bg-brand-50 px-1.5 py-0.5 text-[11px] font-medium text-brand-600 hover:bg-brand-100 dark:bg-brand-500/15 dark:text-brand-400"
                          >
                            Resolver
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          {/* KPI 5 — Economia de Atendimento */}
          <div className="flex flex-col justify-between rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 dark:border-emerald-900/60 dark:bg-emerald-950/20">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-emerald-700 uppercase dark:text-emerald-400">
                  Economia de Atendimento
                </span>
                <Badge color="success">{data.kpi5Economia.horasPoupadas}h</Badge>
              </div>
              <p className="text-2xl font-bold text-emerald-800 dark:text-emerald-300">
                {formatBrl(data.kpi5Economia.valorEconomizadoBrl)}
              </p>
              <p className="mt-0.5 text-xs text-emerald-700/80 dark:text-emerald-300/75">
                {data.kpi5Economia.totalAtendimentosIa} atendimentos 100% IA
              </p>

              <div className="mt-3 space-y-1 border-t border-emerald-200/70 pt-2.5 text-[11px] dark:border-emerald-900/50">
                {data.kpi5Economia.breakdown.map((b) => (
                  <div key={b.tipo_atendimento} className="flex items-center justify-between gap-1">
                    <span className="truncate text-gray-600 dark:text-gray-300">
                      {b.cargo.split("/")[0].trim()} ({b.atendimentos})
                    </span>
                    <span className="shrink-0 font-semibold text-emerald-800 dark:text-emerald-300">
                      {formatBrl(b.valor_economizado)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {canWrite && (
              <div className="mt-4">
                <Btn
                  variant="outline"
                  size="sm"
                  onClick={openCostsModal}
                  className="w-full text-xs"
                >
                  ⚙️ Configurar custos/hora
                </Btn>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Modal: Resolver Demanda (KPI 4) */}
      {resolveModal && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
          onClick={() => setResolveModal(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-6 shadow-xl dark:border-gray-800 dark:bg-gray-900"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
              Resolver Demanda Agora
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              Pergunta registrada: &quot;{resolveModal.question}&quot;
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">
                  Destino do conteúdo
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setResolveModal({ ...resolveModal, target: "faq" })}
                    className={`cursor-pointer rounded-lg border px-3 py-2 text-sm font-medium ${
                      resolveModal.target === "faq"
                        ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                        : "border-gray-200 text-gray-600 dark:border-gray-700 dark:text-gray-300"
                    }`}
                  >
                    Nova FAQ (CMS)
                  </button>
                  <button
                    type="button"
                    onClick={() => setResolveModal({ ...resolveModal, target: "diretorio" })}
                    className={`cursor-pointer rounded-lg border px-3 py-2 text-sm font-medium ${
                      resolveModal.target === "diretorio"
                        ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                        : "border-gray-200 text-gray-600 dark:border-gray-700 dark:text-gray-300"
                    }`}
                  >
                    Diretório / Palavra-chave
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">
                  Empreendimento
                </label>
                <select
                  value={resolveModal.empreendimentoId}
                  onChange={(e) =>
                    setResolveModal({ ...resolveModal, empreendimentoId: e.target.value })
                  }
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                >
                  {(data?.empreendimentos ?? []).map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.nome}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">
                  {resolveModal.target === "faq" ? "Pergunta / Título da FAQ" : "Nome da Loja / Item no Diretório"}
                </label>
                <input
                  type="text"
                  value={resolveModal.title}
                  onChange={(e) => setResolveModal({ ...resolveModal, title: e.target.value })}
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">
                  {resolveModal.target === "faq"
                    ? "Resposta oficial para o Agente IA"
                    : "Palavras-chave (separadas por vírgula)"}
                </label>
                <textarea
                  rows={4}
                  value={resolveModal.answerOrKeywords}
                  onChange={(e) =>
                    setResolveModal({ ...resolveModal, answerOrKeywords: e.target.value })
                  }
                  placeholder={
                    resolveModal.target === "faq"
                      ? "Digite a resposta completa que a IA deve fornecer..."
                      : "Ex.: estacionamento, valet, desconto cinema"
                  }
                  className="w-full rounded-lg border border-gray-300 bg-white p-3 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <Btn variant="outline" onClick={() => setResolveModal(null)}>
                Cancelar
              </Btn>
              <Btn
                onClick={handleResolveDemand}
                disabled={
                  resolving ||
                  !resolveModal.title.trim() ||
                  !resolveModal.answerOrKeywords.trim()
                }
              >
                {resolving ? "Salvando..." : "Publicar e Resolver"}
              </Btn>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Configurar custos/hora (KPI 5) */}
      {costsModalOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
          onClick={() => setCostsModalOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-gray-200 bg-white p-6 shadow-xl dark:border-gray-800 dark:bg-gray-900"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
              Configurar Custos de Atendimento (R$/hora)
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              Escopo:{" "}
              <b>
                {empreendimentoId === "todos"
                  ? "Todos os Empreendimentos permitidos"
                  : data?.empreendimentoNome}
              </b>
              . Ao salvar, a Economia de Atendimento é recalculada imediatamente.
            </p>

            <div className="mt-4 space-y-3">
              {editableCosts.map((item, idx) => (
                <div
                  key={item.tipo_atendimento}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-gray-200 p-3 sm:grid-cols-12 dark:border-gray-800"
                >
                  <div className="sm:col-span-6">
                    <label className="mb-1 block text-[11px] font-medium text-gray-500">
                      Cargo / Equipe
                    </label>
                    <input
                      type="text"
                      value={item.cargo}
                      onChange={(e) =>
                        setEditableCosts((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, cargo: e.target.value } : row,
                          ),
                        )
                      }
                      className="h-9 w-full rounded-lg border border-gray-300 bg-white px-2.5 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] font-medium text-gray-500">
                      Custo/hora (R$)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={item.custo_hora}
                      onChange={(e) =>
                        setEditableCosts((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, custo_hora: e.target.value } : row,
                          ),
                        )
                      }
                      className="h-9 w-full rounded-lg border border-gray-300 bg-white px-2.5 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] font-medium text-gray-500">
                      Min. poupados
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="1"
                      value={item.minutos_poupados}
                      onChange={(e) =>
                        setEditableCosts((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, minutos_poupados: e.target.value } : row,
                          ),
                        )
                      }
                      className="h-9 w-full rounded-lg border border-gray-300 bg-white px-2.5 text-sm dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <Btn variant="outline" onClick={() => setCostsModalOpen(false)}>
                Cancelar
              </Btn>
              <Btn onClick={handleSaveCosts} disabled={savingCosts}>
                {savingCosts ? "Salvando..." : "Salvar e Recalcular"}
              </Btn>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
