"use client";

import { useEffect, useId, useState } from "react";
import { AlertTriangle, ArrowUpDown, Clock, Eye } from "lucide-react";
import { fmtMoney } from "@/lib/crm/format";
import type { PipelineStageMetric } from "@/lib/dashboard/types";

export function attainmentBadgeStyle(pctValue: number): {
  bg: string;
  bar: string;
  label: string;
} {
  if (pctValue >= 80) {
    return {
      bg: "bg-success-50 text-success-600 dark:bg-success-500/15 dark:text-success-400",
      bar: "bg-success-500",
      label: "No ritmo",
    };
  }
  if (pctValue >= 50) {
    return {
      bg: "bg-warning-50 text-warning-600 dark:bg-warning-500/15 dark:text-warning-400",
      bar: "bg-warning-500",
      label: "Atenção",
    };
  }
  return {
    bg: "bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-error-400",
    bar: "bg-error-500",
    label: "Abaixo da meta",
  };
}

export function GoalProgressBar({
  planned,
  realized,
  attainmentPct,
  compact = false,
}: {
  planned: number;
  realized: number;
  attainmentPct: number;
  compact?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, attainmentPct));
  const style = attainmentBadgeStyle(attainmentPct);

  return (
    <div className={compact ? "space-y-1.5" : "space-y-2"}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-gray-500 dark:text-gray-400">
          Meta: <strong className="text-navy-900 dark:text-white">{fmtMoney(planned)}</strong>
        </span>
        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${style.bg}`}>
          {attainmentPct.toFixed(1).replace(".", ",")}%
        </span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
        <div
          className={`h-full rounded-full transition-all duration-500 ${style.bar}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
      {!compact && (
        <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
          <span>Realizado: {fmtMoney(realized)}</span>
          <span>{style.label}</span>
        </div>
      )}
    </div>
  );
}

export interface GroupedGoalBarItem {
  label: string;
  planned: number;
  realized: number;
}

/**
 * Gráfico de barras agrupadas (Planejado vs. Realizado) ultraleve em SVG puro.
 * Usado pela Diretoria (6 meses) e Gerente Comercial (por Executivo).
 */
export function GroupedGoalBarChart({
  data,
  height = 220,
  compact = false,
  emptyLabel = "Sem metas ou vendas registradas no período.",
}: {
  data: GroupedGoalBarItem[];
  height?: number;
  compact?: boolean;
  emptyLabel?: string;
}) {
  const gradId = useId();
  if (!data.length) {
    return (
      <div className={`flex items-center justify-center rounded-xl border border-dashed border-gray-200 text-xs text-gray-400 dark:border-gray-800 ${compact ? "h-28" : "h-44"}`}>
        {emptyLabel}
      </div>
    );
  }

  const maxVal = Math.max(1, ...data.flatMap((d) => [d.planned, d.realized]));
  const vbWidth = 580;
  const vbHeight = compact ? 132 : 215;
  const padTop = compact ? 18 : 24;
  const padBottom = compact ? 26 : 36;
  const padX = 18;
  const plotH = vbHeight - padTop - padBottom;
  const slotW = (vbWidth - padX * 2) / data.length;
  const barW = Math.min(24, Math.max(10, slotW * 0.28));
  const gap = 4;

  const shortMoney = (n: number) => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
    return String(Math.round(n));
  };

  return (
    <div className="w-full space-y-1.5" style={{ minHeight: compact ? 130 : height }}>
      <div className="flex items-center justify-end gap-4 text-[11px] text-gray-500 dark:text-gray-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-gray-300 dark:bg-white/25" />
          Planejado
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-t from-brand-500 to-cyan-electric" />
          Realizado
        </span>
      </div>
      <svg
        viewBox={`0 0 ${vbWidth} ${vbHeight}`}
        className="w-full overflow-visible"
        role="img"
        aria-label="Gráfico Planejado versus Realizado"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#00D4FF" />
            <stop offset="100%" stopColor="#3B82F6" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75, 1].map((t) => {
          const y = padTop + plotH * (1 - t);
          return (
            <line
              key={t}
              x1={padX}
              x2={vbWidth - padX}
              y1={y}
              y2={y}
              stroke="currentColor"
              strokeDasharray="3 4"
              className="text-gray-200 dark:text-gray-800"
            />
          );
        })}

        {data.map((d, i) => {
          const centerX = padX + i * slotW + slotW / 2;
          const hPlan = d.planned > 0 ? Math.max(4, (d.planned / maxVal) * plotH) : 2;
          const hReal = d.realized > 0 ? Math.max(4, (d.realized / maxVal) * plotH) : 2;
          const yPlan = padTop + (plotH - hPlan);
          const yReal = padTop + (plotH - hReal);

          return (
            <g key={`${d.label}-${i}`}>
              <rect
                x={centerX - barW - gap / 2}
                y={yPlan}
                width={barW}
                height={hPlan}
                rx={5}
                className="fill-gray-300 dark:fill-white/20"
              >
                <title>{`${d.label} · Planejado: ${fmtMoney(d.planned)}`}</title>
              </rect>
              <rect
                x={centerX + gap / 2}
                y={yReal}
                width={barW}
                height={hReal}
                rx={5}
                fill={`url(#${gradId})`}
                opacity={d.realized > 0 ? 1 : 0.25}
              >
                <title>{`${d.label} · Realizado: ${fmtMoney(d.realized)}`}</title>
              </rect>
              {d.realized > 0 && (
                <text
                  x={centerX + gap / 2 + barW / 2}
                  y={yReal - 5}
                  textAnchor="middle"
                  className="fill-navy-900 text-[10px] font-bold dark:fill-white"
                >
                  {shortMoney(d.realized)}
                </text>
              )}
              <text
                x={centerX}
                y={vbHeight - 10}
                textAnchor="middle"
                className="fill-gray-500 text-[10.5px] font-medium dark:fill-gray-400"
              >
                {d.label.length > 12 ? `${d.label.slice(0, 11)}…` : d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Saúde do Pipeline por Etapa (barras horizontais + badge de negócios parados acima do limite).
 */
export function PipelineHealthBars({
  stages,
  stalledTotal,
  compact = false,
  interactive = false,
  onSelectStage,
  onInspectStage,
}: {
  stages: PipelineStageMetric[];
  stalledTotal: number;
  compact?: boolean;
  interactive?: boolean;
  onSelectStage?: (stageId: string) => void;
  onInspectStage?: (stage: PipelineStageMetric) => void;
}) {
  const [sortBy, setSortBy] = useState<"position" | "count" | "value">("position");
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const toggleStageFilter = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSort = (next: "position" | "count" | "value") => {
    if (sortBy === next) {
      setSortAsc((v) => !v);
    } else {
      setSortBy(next);
      setSortAsc(next === "position");
    }
  };

  const filteredAndSorted = [...stages]
    .filter((s) => selectedIds.length === 0 || selectedIds.includes(s.id))
    .sort((a, b) => {
      let diff = 0;
      if (sortBy === "count") diff = a.deal_count - b.deal_count;
      else if (sortBy === "value") diff = a.total_value - b.total_value;
      else diff = (a.position ?? 0) - (b.position ?? 0);
      return sortAsc ? diff : -diff;
    });

  const maxCount = Math.max(1, ...filteredAndSorted.map((s) => s.deal_count));

  return (
    <div className="space-y-3">
      {stalledTotal > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-error-200 bg-error-50/70 px-3 py-2 text-xs font-semibold text-error-700 dark:border-error-500/30 dark:bg-error-500/10 dark:text-error-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {stalledTotal} negócio{stalledTotal === 1 ? "" : "s"} parado{stalledTotal === 1 ? "" : "s"} acima do limite da etapa
          </span>
        </div>
      )}

      {interactive && stages.length > 0 && (
        <div className="space-y-2 rounded-xl border border-gray-100 bg-gray-50/70 p-2.5 text-[11px] dark:border-gray-800 dark:bg-charcoal-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-gray-500">Ordenar:</span>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { key: "position", label: "Funil" },
                  { key: "count", label: "Qtd." },
                  { key: "value", label: "Valor" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSort(opt.key)}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition ${
                    sortBy === opt.key
                      ? "bg-navy-900 text-white"
                      : "bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-100 dark:bg-charcoal-800 dark:text-gray-300 dark:ring-gray-700"
                  }`}
                >
                  {opt.label}
                  {sortBy === opt.key && <ArrowUpDown className="h-2.5 w-2.5" />}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className={`rounded-full px-2 py-0.5 font-semibold transition ${
                selectedIds.length === 0
                  ? "bg-brand-600 text-white"
                  : "bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-100 dark:bg-charcoal-800 dark:text-gray-300 dark:ring-gray-700"
              }`}
            >
              Todas ({stages.length})
            </button>
            {stages.map((st) => {
              const active = selectedIds.includes(st.id);
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => toggleStageFilter(st.id)}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium transition ${
                    active
                      ? "bg-brand-600 text-white"
                      : "bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-100 dark:bg-charcoal-800 dark:text-gray-300 dark:ring-gray-700"
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: active ? "#ffffff" : st.color || "#3B82F6" }}
                  />
                  {st.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {filteredAndSorted.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-200 p-6 text-center text-xs text-gray-400 dark:border-gray-800">
          Nenhuma etapa ativa configurada no funil.
        </div>
      ) : (
        <ul className={compact ? "space-y-2.5" : "space-y-3"}>
          {filteredAndSorted.map((st) => {
            const widthPct = st.deal_count > 0 ? Math.max(8, Math.round((st.deal_count / maxCount) * 100)) : 0;
            const clickable = Boolean(onInspectStage || onSelectStage);
            return (
              <li
                key={st.id}
                onClick={
                  onInspectStage
                    ? () => onInspectStage(st)
                    : onSelectStage
                      ? () => onSelectStage(st.id)
                      : undefined
                }
                className={clickable ? "cursor-pointer rounded-xl border border-transparent p-2 -mx-2 transition hover:border-brand-200 hover:bg-brand-50/40 dark:hover:border-white/10 dark:hover:bg-white/[0.03]" : ""}
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: st.color || "#3B82F6" }}
                    />
                    <span className="truncate font-semibold text-navy-900 dark:text-gray-100">{st.name}</span>
                    {st.stalled_count > 0 && (
                      <span className="rounded-full bg-error-50 px-1.5 py-0.5 text-[10px] font-bold text-error-600 dark:bg-error-500/15 dark:text-error-400">
                        {st.stalled_count} &gt; {st.max_days}d
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-right tabular-nums">
                    <div>
                      <span className="font-bold text-navy-900 dark:text-white">{st.deal_count}</span>
                      <span className="ml-1 text-[11px] text-gray-500 dark:text-gray-400">
                        ({fmtMoney(st.total_value)})
                      </span>
                    </div>
                    {onInspectStage && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onInspectStage(st);
                        }}
                        title={`Ver detalhes de ${st.name}`}
                        className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-brand-700 hover:border-brand-300 hover:bg-brand-50 dark:border-gray-700 dark:bg-charcoal-800 dark:text-cyan-electric"
                      >
                        <Eye className="h-3 w-3" /> Detalhes
                      </button>
                    )}
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${widthPct}%`, backgroundColor: st.color || "#3B82F6" }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Contador ao vivo do SLA de 2 horas da Caixa de Distribuição (Seção 3.2.A).
 */
export function SlaCountdownBadge({
  slaDueIso,
  createdAtIso,
}: {
  slaDueIso: string | null;
  createdAtIso: string;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const dueMs = slaDueIso
    ? Date.parse(slaDueIso)
    : Date.parse(createdAtIso) + 2 * 60 * 60 * 1000;
  const diffMin = Math.floor((dueMs - nowMs) / 60_000);

  if (!Number.isFinite(diffMin) || diffMin <= 0) {
    return (
      <span className="inline-flex animate-pulse items-center gap-1 rounded-full bg-error-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
        <Clock className="h-3 w-3" />
        SLA Vencido
      </span>
    );
  }

  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  const isUrgent = diffMin <= 30;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
        isUrgent
          ? "bg-warning-100 text-warning-800 dark:bg-warning-500/20 dark:text-warning-300"
          : "bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-cyan-electric"
      }`}
    >
      <Clock className="h-3 w-3" />
      SLA {hours > 0 ? `${hours}h${String(mins).padStart(2, "0")}m` : `${mins}min`}
    </span>
  );
}
