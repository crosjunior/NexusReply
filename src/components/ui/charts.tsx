import { useId } from "react";

export interface BarChartDatum {
  label: string;
  value: number;
  hint?: string;
}

/**
 * Gráfico de barras verticais leve em SVG (estilo TailAdmin MonthlySalesChart),
 * com gradiente Dynamic Blue (#3B82F6) → Electric Cyan (#00D4FF).
 */
export function TailAdminBarChart({
  data,
  height = 200,
  emptyLabel = "Sem dados para exibir",
}: {
  data: BarChartDatum[];
  height?: number;
  emptyLabel?: string;
}) {
  const gradId = useId();
  if (!data.length) {
    return (
      <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-gray-200 text-xs text-gray-400 dark:border-gray-800">
        {emptyLabel}
      </div>
    );
  }

  const maxVal = Math.max(1, ...data.map((d) => d.value));
  const vbWidth = 560;
  const vbHeight = 200;
  const padTop = 22;
  const padBottom = 34;
  const padX = 20;
  const plotH = vbHeight - padTop - padBottom;
  const slotW = (vbWidth - padX * 2) / data.length;
  const barW = Math.min(44, Math.max(18, slotW * 0.48));

  return (
    <div className="w-full" style={{ minHeight: height }}>
      <svg
        viewBox={`0 0 ${vbWidth} ${vbHeight}`}
        className="w-full overflow-visible"
        role="img"
        aria-label="Gráfico de barras comparativo"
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
          const h = Math.max(4, (d.value / maxVal) * plotH);
          const x = padX + i * slotW + (slotW - barW) / 2;
          const y = padTop + (plotH - h);
          return (
            <g key={d.label}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={h}
                rx={7}
                fill={`url(#${gradId})`}
                opacity={d.value > 0 ? 1 : 0.25}
              >
                <title>{`${d.label}: ${d.value}${d.hint ? ` (${d.hint})` : ""}`}</title>
              </rect>
              <text
                x={x + barW / 2}
                y={y - 6}
                textAnchor="middle"
                className="fill-navy-900 text-[11px] font-bold dark:fill-white"
              >
                {d.value}
              </text>
              <text
                x={x + barW / 2}
                y={vbHeight - 10}
                textAnchor="middle"
                className="fill-gray-500 text-[11px] font-medium dark:fill-gray-400"
              >
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Indicador semicircular radial leve em SVG (estilo TailAdmin MonthlyTarget).
 */
export function RadialTargetCard({
  percent,
  title,
  subtitle,
  footer,
}: {
  percent: number;
  title: string;
  subtitle?: string;
  footer?: React.ReactNode;
}) {
  const gradId = useId();
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 74;
  const cx = 100;
  const cy = 96;
  const arcLen = Math.PI * r;
  const dashOffset = arcLen * (1 - clamped / 100);

  return (
    <div className="flex flex-col items-center justify-between gap-4">
      <div className="relative flex flex-col items-center">
        <svg viewBox="0 0 200 116" className="h-36 w-56" role="img" aria-label={`${title}: ${clamped}%`}>
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#3B82F6" />
              <stop offset="100%" stopColor="#00D4FF" />
            </linearGradient>
          </defs>
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="14"
            strokeLinecap="round"
            className="text-gray-100 dark:text-gray-800"
          />
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={arcLen}
            strokeDashoffset={dashOffset}
          />
          <text
            x={cx}
            y={cy - 18}
            textAnchor="middle"
            className="fill-navy-900 text-2xl font-extrabold dark:fill-white"
          >
            {clamped}%
          </text>
          <text
            x={cx}
            y={cy + 2}
            textAnchor="middle"
            className="fill-gray-500 text-[10px] font-medium uppercase tracking-wider dark:fill-gray-400"
          >
            {title}
          </text>
        </svg>
        {subtitle && <p className="mt-1 text-center text-xs text-gray-500 dark:text-gray-400">{subtitle}</p>}
      </div>
      {footer && <div className="w-full border-t border-gray-100 pt-3 dark:border-gray-800">{footer}</div>}
    </div>
  );
}
