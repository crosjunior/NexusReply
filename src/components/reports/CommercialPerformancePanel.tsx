"use client";

import { useMemo, useState } from "react";
import {
  Trophy,
  Download,
  AlertTriangle,
  ArrowUpDown,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { MetricTooltip } from "@/components/ui/MetricTooltip";
import { fmtMoney } from "@/lib/crm/format";

export interface ExecutiveRankingRow {
  user_id: string;
  name: string;
  avatar_url: string | null;
  job_title: string | null;
  signed_contracts: number;
  prospecting_count: number;
  open_deals: number;
  lost_deals: number;
  won_value: number;
  open_value: number;
  avg_cycle_days: number;
  conversion_pct: number;
}

export interface FunnelStageEvolutionRow {
  stage_id: string;
  name: string;
  color: string;
  position: number;
  is_won: boolean;
  is_lost: boolean;
  entered_count: number;
  current_count: number;
  current_value: number;
  avg_days: number;
  median_days: number;
  conversion_to_next_pct: number | null;
  is_bottleneck: boolean;
}

export interface CommercialPerformanceData {
  scope_mode: "self" | "team" | "all";
  ranking: ExecutiveRankingRow[];
  status_breakdown: {
    open_count: number;
    open_value: number;
    won_count: number;
    won_value: number;
    lost_count: number;
    lost_value: number;
    total_count: number;
  };
  funnel_evolution: FunnelStageEvolutionRow[];
}

type SortKey =
  | "signed_contracts"
  | "prospecting_count"
  | "conversion_pct"
  | "won_value"
  | "avg_cycle_days";

const SCOPE_LABELS: Record<CommercialPerformanceData["scope_mode"], string> = {
  self: "Escopo: Somente sua carteira",
  team: "Escopo: Sua equipe gerenciada",
  all: "Escopo: Toda a equipe",
};

export function CommercialPerformancePanel({ data }: { data: CommercialPerformanceData }) {
  const [sortKey, setSortKey] = useState<SortKey>("signed_contracts");
  const [sortAsc, setSortAsc] = useState(false);

  const sortedRanking = useMemo(() => {
    const copy = [...data.ranking];
    copy.sort((a, b) => {
      const diff = Number(a[sortKey] ?? 0) - Number(b[sortKey] ?? 0);
      return sortAsc ? diff : -diff;
    });
    return copy;
  }, [data.ranking, sortKey, sortAsc]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === "avg_cycle_days");
    }
  }

  function exportCsv() {
    const header = [
      "Posicao",
      "Executivo",
      "Cargo",
      "Contratos_Assinados",
      "Prospeccoes",
      "Abertos",
      "Perdidos",
      "Conversao_%",
      "Valor_Fechado",
      "Ciclo_Medio_Dias",
    ];
    const rows = sortedRanking.map((r, i) => [
      i + 1,
      `"${r.name.replace(/"/g, '""')}"`,
      `"${(r.job_title ?? "").replace(/"/g, '""')}"`,
      r.signed_contracts,
      r.prospecting_count,
      r.open_deals,
      r.lost_deals,
      r.conversion_pct,
      r.won_value,
      r.avg_cycle_days,
    ]);
    const csv = [header.join(";"), ...rows.map((r) => r.join(";"))].join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ranking-executivos-nexuscrm.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const maxEntered = Math.max(1, ...data.funnel_evolution.map((s) => s.entered_count));
  const showPodium = data.scope_mode !== "self" && sortedRanking.length >= 2;

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-navy-900 dark:text-white">
            <Trophy className="h-5 w-5 text-amber-500" />
            Performance Comercial, Ranking & Evolução do Funil
          </h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-gray-500">
            <ShieldCheck className="h-3.5 w-3.5 text-brand-600" />
            <span>{SCOPE_LABELS[data.scope_mode]}</span>
          </p>
        </div>
        {data.ranking.length > 0 && (
          <button
            type="button"
            onClick={exportCsv}
            className="btn-secondary inline-flex items-center gap-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" /> Exportar CSV
          </button>
        )}
      </div>

      {/* Distribuição por Status */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="card p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase text-gray-500">
            Negócios em andamento
            <MetricTooltip
              label="Em andamento"
              description="Negociações abertas no período selecionado."
            />
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-navy-900 dark:text-white">
              {data.status_breakdown.open_count}
            </span>
            <span className="text-xs font-medium text-gray-500">
              {fmtMoney(data.status_breakdown.open_value)}
            </span>
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase text-emerald-700">
            Contratos assinados (Ganhos)
            <MetricTooltip
              label="Contratos assinados"
              description="Negócios marcados como ganhos (won) no período selecionado."
            />
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-emerald-700">
              {data.status_breakdown.won_count}
            </span>
            <span className="text-xs font-medium text-emerald-700/80">
              {fmtMoney(data.status_breakdown.won_value)}
            </span>
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase text-gray-500">
            Perdidos
            <MetricTooltip
              label="Perdidos"
              description="Negociações encerradas como perdidas no período."
            />
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-gray-700 dark:text-gray-200">
              {data.status_breakdown.lost_count}
            </span>
            <span className="text-xs font-medium text-gray-500">
              {fmtMoney(data.status_breakdown.lost_value)}
            </span>
          </div>
        </div>
      </div>

      {/* Pódio Top 3 (somente Gerente/Diretor/Admin) */}
      {showPodium && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {sortedRanking.slice(0, 3).map((ex, idx) => (
            <div
              key={ex.user_id}
              className={`card flex items-center gap-3 p-4 ${
                idx === 0 ? "border-amber-300 bg-amber-50/40" : ""
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                  idx === 0
                    ? "bg-amber-400 text-amber-950"
                    : idx === 1
                      ? "bg-gray-300 text-gray-900"
                      : "bg-orange-200 text-orange-950"
                }`}
              >
                {idx + 1}º
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-navy-900 dark:text-white">
                  {ex.name}
                </div>
                <div className="text-[11px] text-gray-600">
                  <strong>{ex.signed_contracts}</strong> contrato(s) ·{" "}
                  <strong>{ex.prospecting_count}</strong> prospecção(ões) ·{" "}
                  <strong>{ex.conversion_pct}%</strong>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tabela de Ranking por Executivo */}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[780px] text-left text-xs">
          <thead className="border-b border-gray-200 bg-gray-50 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            <tr>
              {data.scope_mode !== "self" && <th className="px-4 py-3">#</th>}
              <th className="px-4 py-3">Executivo</th>
              <th className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => toggleSort("signed_contracts")}
                  className="inline-flex items-center gap-1 hover:text-navy-900"
                >
                  Contratos <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => toggleSort("prospecting_count")}
                  className="inline-flex items-center gap-1 hover:text-navy-900"
                >
                  Prospecções <ArrowUpDown className="h-3 w-3" />
                </button>
                <MetricTooltip
                  label="Prospecções"
                  description="Total de atividades comerciais registradas (ligações, reuniões, mensagens e e-mails) no período."
                />
              </th>
              <th className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => toggleSort("conversion_pct")}
                  className="inline-flex items-center gap-1 hover:text-navy-900"
                >
                  Conversão <ArrowUpDown className="h-3 w-3" />
                </button>
                <MetricTooltip
                  label="Taxa de Conversão"
                  description="Proporção de negócios que viraram contrato assinado."
                  formula="ganhos / total_de_negocios × 100"
                />
              </th>
              <th className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => toggleSort("won_value")}
                  className="inline-flex items-center gap-1 hover:text-navy-900"
                >
                  Valor Fechado <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button
                  type="button"
                  onClick={() => toggleSort("avg_cycle_days")}
                  className="inline-flex items-center gap-1 hover:text-navy-900"
                >
                  Ciclo Médio <ArrowUpDown className="h-3 w-3" />
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {sortedRanking.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-gray-500">
                  Nenhum registro comercial encontrado no período selecionado.
                </td>
              </tr>
            ) : (
              sortedRanking.map((r, idx) => (
                <tr key={r.user_id} className="hover:bg-gray-50/70">
                  {data.scope_mode !== "self" && (
                    <td className="px-4 py-3 font-bold text-gray-500 tabular-nums">{idx + 1}</td>
                  )}
                  <td className="px-4 py-3">
                    <div className="font-semibold text-navy-900 dark:text-white">{r.name}</div>
                    {r.job_title && <div className="text-[11px] text-gray-500">{r.job_title}</div>}
                  </td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums text-emerald-700">
                    {r.signed_contracts}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {r.prospecting_count}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <span className="rounded-full bg-brand-50 px-2 py-0.5 font-semibold text-brand-700">
                      {r.conversion_pct}%
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{fmtMoney(r.won_value)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-gray-600">
                    {r.avg_cycle_days} dias
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Evolução do Funil (tempo médio, mediano e conversão etapa -> etapa) */}
      <div className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-navy-900 dark:text-white">
            <TrendingUp className="h-4 w-4 text-brand-600" />
            Evolução do Funil — Tempo entre Etapas e Conversão
            <MetricTooltip
              label="Tempo médio e mediano"
              description="Calculado pelo histórico de transições de etapa (deal_stage_history). A mediana evita distorção causada por negociações paradas há muitos meses."
            />
          </h3>
        </div>

        {data.funnel_evolution.length === 0 ? (
          <p className="py-6 text-center text-xs text-gray-500">
            Sem etapas de funil com movimentação no período.
          </p>
        ) : (
          <div className="space-y-3">
            {data.funnel_evolution.map((st) => {
              const widthPct = Math.max(4, Math.round((st.entered_count / maxEntered) * 100));
              return (
                <div
                  key={st.stage_id}
                  className={`rounded-xl border p-3 ${
                    st.is_bottleneck
                      ? "border-amber-300 bg-amber-50/50"
                      : "border-gray-100 bg-gray-50/50 dark:border-gray-800 dark:bg-charcoal-950"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: st.color }}
                      />
                      <span className="font-bold text-navy-900 dark:text-white">{st.name}</span>
                      {st.is_bottleneck && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                          <AlertTriangle className="h-3 w-3" /> Gargalo
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-600 tabular-nums">
                      <span>
                        <strong>{st.entered_count}</strong> no período ({st.current_count} agora)
                      </span>
                      <span>
                        Média: <strong>{st.avg_days}d</strong> · Mediana:{" "}
                        <strong>{st.median_days}d</strong>
                      </span>
                      {st.conversion_to_next_pct !== null && (
                        <span className="font-semibold text-brand-700">
                          → {st.conversion_to_next_pct}% avançam
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-charcoal-800">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${widthPct}%`, backgroundColor: st.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
