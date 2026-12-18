"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Clock,
  ExternalLink,
  Layers,
  MousePointerClick,
  RefreshCw,
  Search,
  Timer,
  Users,
} from "lucide-react";
import { Badge, Card, Empty, fmtDateTime, Spinner } from "@/components/cms-v2/ui";
import { setCurrent, useMeta } from "@/lib/cms-v2/store";
import type {
  LpAnalyticsGranularity,
  LpAnalyticsPeriod,
  LpAnalyticsReport,
} from "@/lib/cms/lp-analytics";

const GRANULARITY_TABS: Array<{
  value: LpAnalyticsGranularity;
  label: string;
  defaultPeriod: LpAnalyticsPeriod;
}> = [
  { value: "hour", label: "Hora", defaultPeriod: "24h" },
  { value: "day", label: "Dia", defaultPeriod: "30d" },
  { value: "week", label: "Semana", defaultPeriod: "90d" },
  { value: "month", label: "Mês", defaultPeriod: "365d" },
  { value: "year", label: "Ano", defaultPeriod: "365d" },
];

const PERIOD_OPTIONS: Array<{ value: LpAnalyticsPeriod; label: string }> = [
  { value: "24h", label: "24h" },
  { value: "7d", label: "7 dias" },
  { value: "30d", label: "30 dias" },
  { value: "90d", label: "90 dias" },
  { value: "365d", label: "12 meses" },
];

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
}

export function CmsLpAnalyticsDashboard() {
  const { current, sites, loaded } = useMeta();

  const activeSite = useMemo(
    () => (current ? sites.find((s) => s.slug === current) ?? null : null),
    [current, sites],
  );
  const effectiveSlug = activeSite?.slug || current || "";

  const [granularity, setGranularity] = useState<LpAnalyticsGranularity>("day");
  const [period, setPeriod] = useState<LpAnalyticsPeriod>("30d");
  const [report, setReport] = useState<LpAnalyticsReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    if (!effectiveSlug) {
      setReport(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        site: effectiveSlug,
        granularity,
        period,
      });
      const res = await fetch(`/api/cms/lp-analytics?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Falha ao carregar analytics da Landing Page.");
      }
      setReport(json as LpAnalyticsReport);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar analytics.");
    } finally {
      setLoading(false);
    }
  }, [effectiveSlug, granularity, period]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleGranularityChange = (next: LpAnalyticsGranularity, defaultPeriod: LpAnalyticsPeriod) => {
    setGranularity(next);
    setPeriod(defaultPeriod);
  };

  if (!loaded) {
    return (
      <section className="mb-8 rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
        <Spinner label="Carregando empreendimentos do CMS…" />
      </section>
    );
  }

  if (!effectiveSlug) {
    return (
      <section className="mb-8 rounded-2xl border border-gray-200 bg-white p-6 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900 dark:text-white">
              <BarChart3 className="h-5 w-5 text-brand-500" />
              Analytics da Landing Page
            </h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Selecione um empreendimento no seletor superior (ou abaixo) para visualizar acessos,
              permanência, cliques e buscas exclusivas daquela Landing Page.
            </p>
          </div>
        </div>
        {sites.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {sites.map((s) => (
              <button
                key={s.slug}
                type="button"
                onClick={() => setCurrent(s.slug)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2 text-sm font-medium text-gray-800 transition hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700 dark:border-gray-700 dark:bg-gray-800/70 dark:text-gray-200 dark:hover:border-brand-500"
              >
                <span
                  className={`h-2 w-2 rounded-full ${s.published ? "bg-emerald-500" : "bg-gray-400"}`}
                />
                {s.name}
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-4">
            <Empty icon="🌐">Nenhuma Landing Page disponível para o seu perfil.</Empty>
          </div>
        )}
      </section>
    );
  }

  const maxVisits = Math.max(1, ...(report?.accessSeries.map((b) => b.visits) ?? [1]));
  const maxLinkClicks = Math.max(1, ...(report?.clicksByLink.map((l) => l.clicks) ?? [1]));
  const maxSectionClicks = Math.max(1, ...(report?.clicksBySection.map((s) => s.clicks) ?? [1]));

  const mergedPages = useMemo(() => {
    if (!report) return [];
    const map = new Map<
      string,
      { pagePath: string; visits: number; clicks: number; avgDwellSeconds: number; totalDwellSeconds: number }
    >();
    for (const p of report.timeByPage) {
      map.set(p.pagePath, {
        pagePath: p.pagePath,
        visits: p.visits,
        clicks: 0,
        avgDwellSeconds: p.avgDwellSeconds,
        totalDwellSeconds: p.totalDwellSeconds,
      });
    }
    for (const c of report.clicksByPage) {
      const existing = map.get(c.pagePath);
      if (existing) {
        existing.clicks = c.clicks;
        if (!existing.avgDwellSeconds && c.avgDwellSeconds) {
          existing.avgDwellSeconds = c.avgDwellSeconds;
        }
      } else {
        map.set(c.pagePath, {
          pagePath: c.pagePath,
          visits: 0,
          clicks: c.clicks,
          avgDwellSeconds: c.avgDwellSeconds,
          totalDwellSeconds: 0,
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.visits - a.visits || b.clicks - a.clicks || b.avgDwellSeconds - a.avgDwellSeconds,
    );
  }, [report]);

  return (
    <section className="mb-8 space-y-5">
      {/* Header + Granularity Tabs + Period Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-gray-900 dark:text-white">
                Analytics da Landing Page
              </h2>
              <Badge color="brand">{activeSite?.name ?? report?.siteName ?? effectiveSlug}</Badge>
              {report && (
                <Badge color={report.summary.onlineStatus === "online" ? "success" : "gray"}>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      report.summary.onlineStatus === "online" ? "bg-emerald-500" : "bg-gray-400"
                    }`}
                  />
                  {report.summary.onlineStatus === "online"
                    ? `Online · ${report.summary.uptimePercent}%`
                    : "Offline"}
                </Badge>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Métricas exclusivas da LP selecionada: acessos, permanência, cliques e buscas.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Granularity Tabs */}
          <div
            className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-gray-700 dark:bg-gray-800/80"
            role="tablist"
            aria-label="Granularidade de acessos"
          >
            {GRANULARITY_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={granularity === tab.value}
                onClick={() => handleGranularityChange(tab.value, tab.defaultPeriod)}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  granularity === tab.value
                    ? "bg-white text-brand-600 shadow-xs dark:bg-gray-900 dark:text-brand-400"
                    : "text-gray-600 hover:text-gray-900 dark:text-gray-300"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Period Select */}
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as LpAnalyticsPeriod)}
            aria-label="Período de análise da LP"
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
          >
            {PERIOD_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                Últimos {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadAnalytics()}
            disabled={loading}
            title="Atualizar métricas"
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-error-200 bg-error-50 px-4 py-3 text-sm text-error-700 dark:border-error-900/60 dark:bg-error-950/30 dark:text-error-300">
          {error}
        </div>
      )}

      {loading && !report ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-10 dark:border-gray-800 dark:bg-white/[0.03]">
          <Spinner label="Calculando métricas da Landing Page…" />
        </div>
      ) : report ? (
        <>
          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
                  Tempo de Atividade
                </span>
                <Activity className="h-4 w-4 text-emerald-500" />
              </div>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">
                {formatDuration(report.summary.totalActiveSeconds)}
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {report.summary.activeSessionsNow > 0
                  ? `${report.summary.activeSessionsNow} sessão(ões) ativa(s) agora`
                  : report.summary.lastActivityAt
                    ? `Última atividade: ${fmtDateTime(report.summary.lastActivityAt)}`
                    : "Aguardando eventos da LP"}
              </p>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
                  Permanência Média
                </span>
                <Clock className="h-4 w-4 text-brand-500" />
              </div>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">
                {formatDuration(report.summary.avgDwellSeconds)}
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Tempo médio ativo por sessão na LP
              </p>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
                  Acessos no Período
                </span>
                <Users className="h-4 w-4 text-blue-500" />
              </div>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">
                {report.summary.totalVisits.toLocaleString("pt-BR")}
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {report.summary.uniqueSessions.toLocaleString("pt-BR")} sessões únicas
              </p>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold tracking-wide text-gray-500 uppercase dark:text-gray-400">
                  Cliques & Pesquisas
                </span>
                <MousePointerClick className="h-4 w-4 text-amber-500" />
              </div>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">
                {report.summary.totalClicks.toLocaleString("pt-BR")}
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {report.summary.totalSearches.toLocaleString("pt-BR")} buscas realizadas na barra da LP
              </p>
            </div>
          </div>

          {/* Access Chart by Granularity */}
          <Card
            title={
              <span className="inline-flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-brand-500" />
                Acessos por{" "}
                {GRANULARITY_TABS.find((t) => t.value === granularity)?.label.toLowerCase()}
              </span>
            }
            actions={
              <Badge color="blue">
                {report.accessSeries.length} período(s) com tráfego
              </Badge>
            }
          >
            {report.accessSeries.length === 0 ? (
              <Empty icon="📈">
                Ainda não há acessos registrados para esta Landing Page neste período.
              </Empty>
            ) : (
              <div className="overflow-x-auto pb-2">
                <div className="flex min-w-[420px] items-end gap-2 pt-6" style={{ height: 210 }}>
                  {report.accessSeries.map((b) => {
                    const heightPct = Math.max(8, Math.round((b.visits / maxVisits) * 100));
                    return (
                      <div
                        key={b.bucket}
                        className="group flex h-full min-w-[36px] flex-1 flex-col items-center justify-end gap-1.5"
                        title={`${b.label}: ${b.visits} acesso(s) · ${b.uniqueSessions} sessão(ões) única(s)`}
                      >
                        <span className="text-[11px] font-semibold text-gray-700 dark:text-gray-300">
                          {b.visits}
                        </span>
                        <div className="relative flex w-full max-w-[44px] flex-1 items-end">
                          <div
                            className="w-full rounded-t-lg bg-brand-500/85 transition-all group-hover:bg-brand-600 dark:bg-brand-400/85"
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span className="w-full truncate text-center text-[10px] text-gray-500 dark:text-gray-400">
                          {b.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>

          {/* Cliques & Tempo por Página + Cliques por Seção / Link */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <Card
              title={
                <span className="inline-flex items-center gap-2">
                  <Timer className="h-4 w-4 text-brand-500" />
                  Cliques & Tempo Médio por Página
                </span>
              }
              className="xl:col-span-6"
            >
              {mergedPages.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Sem dados de navegação por página neste período.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-100 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
                        <th className="py-2 text-start font-medium">Página</th>
                        <th className="px-2 py-2 text-end font-medium">Acessos</th>
                        <th className="px-2 py-2 text-end font-medium">Cliques</th>
                        <th className="py-2 text-end font-medium">Tempo médio</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mergedPages.slice(0, 12).map((p) => (
                        <tr
                          key={p.pagePath}
                          className="border-t border-gray-100 dark:border-gray-800"
                        >
                          <td className="py-2.5 font-mono text-xs text-gray-800 dark:text-gray-200">
                            {p.pagePath}
                          </td>
                          <td className="px-2 py-2.5 text-end tabular-nums text-gray-700 dark:text-gray-300">
                            {p.visits.toLocaleString("pt-BR")}
                          </td>
                          <td className="px-2 py-2.5 text-end tabular-nums font-medium text-gray-900 dark:text-white">
                            {p.clicks.toLocaleString("pt-BR")}
                          </td>
                          <td className="py-2.5 text-end tabular-nums text-brand-600 dark:text-brand-400">
                            {formatDuration(p.avgDwellSeconds)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card
              title={
                <span className="inline-flex items-center gap-2">
                  <ExternalLink className="h-4 w-4 text-brand-500" />
                  Cliques por Link
                </span>
              }
              className="xl:col-span-3"
            >
              {report.clicksByLink.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Nenhum clique em link registrado.
                </p>
              ) : (
                <ul className="space-y-3 text-xs">
                  {report.clicksByLink.slice(0, 10).map((item, i) => {
                    const pct = Math.max(8, Math.round((item.clicks / maxLinkClicks) * 100));
                    return (
                      <li key={`${item.linkUrl}-${item.linkLabel}-${i}`}>
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span
                            className="truncate font-medium text-gray-800 dark:text-gray-200"
                            title={item.linkUrl || item.linkLabel}
                          >
                            {item.linkLabel}
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums text-gray-900 dark:text-white">
                            {item.clicks}
                          </span>
                        </div>
                        {item.linkUrl && (
                          <p className="mb-1 truncate text-[11px] text-gray-400">{item.linkUrl}</p>
                        )}
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                          <div
                            className="h-full rounded-full bg-brand-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <Card
              title={
                <span className="inline-flex items-center gap-2">
                  <Layers className="h-4 w-4 text-brand-500" />
                  Cliques por Seção
                </span>
              }
              className="xl:col-span-3"
            >
              {report.clicksBySection.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Nenhum clique em seção registrado.
                </p>
              ) : (
                <ul className="space-y-3 text-xs">
                  {report.clicksBySection.slice(0, 10).map((sec) => {
                    const pct = Math.max(8, Math.round((sec.clicks / maxSectionClicks) * 100));
                    return (
                      <li key={sec.sectionKey}>
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-gray-800 dark:text-gray-200">
                            {sec.sectionKey}
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums text-gray-900 dark:text-white">
                            {sec.clicks}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          {/* Palavras Pesquisadas na Barra de Pesquisa da LP */}
          <Card
            title={
              <span className="inline-flex items-center gap-2">
                <Search className="h-4 w-4 text-brand-500" />
                Palavras Pesquisadas na Barra de Pesquisa da LP
              </span>
            }
            actions={
              <Badge color="gray">{report.searches.length} termo(s) único(s)</Badge>
            }
          >
            {report.searches.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Nenhuma pesquisa realizada na barra de busca desta Landing Page no período.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
                      <th className="py-2 text-start font-medium">Termo pesquisado</th>
                      <th className="px-2 py-2 text-end font-medium">Buscas</th>
                      <th className="px-2 py-2 text-end font-medium">Média de itens encontrados</th>
                      <th className="px-2 py-2 text-end font-medium">Total de itens encontrados</th>
                      <th className="py-2 text-end font-medium">Última busca</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.searches.slice(0, 25).map((s) => (
                      <tr
                        key={s.query.toLowerCase()}
                        className="border-t border-gray-100 dark:border-gray-800"
                      >
                        <td className="py-2.5 font-medium text-gray-900 dark:text-white">
                          {s.query}
                        </td>
                        <td className="px-2 py-2.5 text-end tabular-nums font-semibold text-gray-800 dark:text-gray-200">
                          {s.searchCount.toLocaleString("pt-BR")}
                        </td>
                        <td className="px-2 py-2.5 text-end tabular-nums">
                          <Badge color={s.avgResultsFound === 0 ? "warning" : "success"}>
                            {s.avgResultsFound.toLocaleString("pt-BR")}
                          </Badge>
                        </td>
                        <td className="px-2 py-2.5 text-end tabular-nums text-gray-700 dark:text-gray-300">
                          {s.totalResultsFound.toLocaleString("pt-BR")}
                        </td>
                        <td className="py-2.5 text-end text-xs text-gray-500 dark:text-gray-400">
                          {fmtDateTime(s.lastSearchedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}
    </section>
  );
}
