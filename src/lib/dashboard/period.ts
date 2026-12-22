export type DashboardPeriod =
  | "daily"
  | "weekly"
  | "monthly"
  | "quarterly"
  | "semiannual"
  | "annual";

export interface DashboardPeriodMeta {
  value: DashboardPeriod;
  label: string;
  shortDescription: string;
  badgeLabel: string;
  recurrencePeriod: "7d" | "30d" | "personalizado";
}

export const DASHBOARD_PERIODS: readonly DashboardPeriodMeta[] = [
  {
    value: "daily",
    label: "Diário",
    shortDescription: "Hoje",
    badgeLabel: "Diário · Hoje",
    recurrencePeriod: "7d",
  },
  {
    value: "weekly",
    label: "Semanal",
    shortDescription: "Últimos 7 dias",
    badgeLabel: "Semanal · Últimos 7 dias",
    recurrencePeriod: "7d",
  },
  {
    value: "monthly",
    label: "Mensal",
    shortDescription: "Mês atual",
    badgeLabel: "Mensal · Mês atual",
    recurrencePeriod: "30d",
  },
  {
    value: "quarterly",
    label: "Trimestral",
    shortDescription: "Últimos 3 meses",
    badgeLabel: "Trimestral · Últimos 3 meses",
    recurrencePeriod: "personalizado",
  },
  {
    value: "semiannual",
    label: "Semestral",
    shortDescription: "Últimos 6 meses",
    badgeLabel: "Semestral · Últimos 6 meses",
    recurrencePeriod: "personalizado",
  },
  {
    value: "annual",
    label: "Anual",
    shortDescription: "Últimos 12 meses",
    badgeLabel: "Anual · Últimos 12 meses",
    recurrencePeriod: "personalizado",
  },
] as const;

export const DEFAULT_DASHBOARD_PERIOD: DashboardPeriod = "monthly";

const PERIOD_META_MAP: Record<DashboardPeriod, DashboardPeriodMeta> = DASHBOARD_PERIODS.reduce(
  (acc, item) => {
    acc[item.value] = item;
    return acc;
  },
  {} as Record<DashboardPeriod, DashboardPeriodMeta>,
);

const PERIOD_ALIASES: Record<string, DashboardPeriod> = {
  daily: "daily",
  diario: "daily",
  "diário": "daily",
  hoje: "daily",
  "1d": "daily",
  weekly: "weekly",
  semanal: "weekly",
  semana: "weekly",
  "7d": "weekly",
  monthly: "monthly",
  mensal: "monthly",
  mes: "monthly",
  "mês": "monthly",
  "30d": "monthly",
  quarterly: "quarterly",
  trimestral: "quarterly",
  trimestre: "quarterly",
  "90d": "quarterly",
  "3m": "quarterly",
  semiannual: "semiannual",
  semestral: "semiannual",
  semestre: "semiannual",
  "180d": "semiannual",
  "6m": "semiannual",
  annual: "annual",
  anual: "annual",
  ano: "annual",
  "365d": "annual",
  "12m": "annual",
};

const SAO_PAULO_TZ = "America/Sao_Paulo";
const SAO_PAULO_OFFSET = "-03:00";

const SP_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: SAO_PAULO_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function getSaoPauloParts(date: Date): { year: number; month: number; day: number } {
  const parts = SP_DATE_FORMATTER.formatToParts(date);
  let year = date.getUTCFullYear();
  let month = date.getUTCMonth() + 1;
  let day = date.getUTCDate();
  for (const part of parts) {
    if (part.type === "year") year = Number(part.value);
    else if (part.type === "month") month = Number(part.value);
    else if (part.type === "day") day = Number(part.value);
  }
  return { year, month, day };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function shiftMonth(year: number, month: number, deltaMonths: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + deltaMonths;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

function spStartOfDayIso(year: number, month: number, day: number): string {
  return new Date(`${year}-${pad2(month)}-${pad2(day)}T00:00:00.000${SAO_PAULO_OFFSET}`).toISOString();
}

function spEndOfDayIso(year: number, month: number, day: number): string {
  return new Date(`${year}-${pad2(month)}-${pad2(day)}T23:59:59.999${SAO_PAULO_OFFSET}`).toISOString();
}

export function normalizeDashboardPeriod(raw?: string | null): DashboardPeriod {
  if (!raw) return DEFAULT_DASHBOARD_PERIOD;
  const key = raw.trim().toLowerCase();
  if (!key) return DEFAULT_DASHBOARD_PERIOD;
  return PERIOD_ALIASES[key] ?? DEFAULT_DASHBOARD_PERIOD;
}

export interface DashboardPeriodRange {
  period: DashboardPeriod;
  label: string;
  startIso: string;
  endIso: string;
  monthRef: string;
  recurrencePeriod: "7d" | "30d" | "personalizado";
}

export function getDashboardPeriodRange(
  period: DashboardPeriod,
  now: Date = new Date(),
): DashboardPeriodRange {
  const normalized = normalizeDashboardPeriod(period);
  const meta = PERIOD_META_MAP[normalized];
  const { year, month, day } = getSaoPauloParts(now);
  const monthRef = `${year}-${pad2(month)}`;

  let startIso: string;
  let endIso: string;

  switch (normalized) {
    case "daily": {
      startIso = spStartOfDayIso(year, month, day);
      endIso = spEndOfDayIso(year, month, day);
      break;
    }
    case "weekly": {
      const startRef = new Date(Date.UTC(year, month - 1, day - 6));
      startIso = spStartOfDayIso(
        startRef.getUTCFullYear(),
        startRef.getUTCMonth() + 1,
        startRef.getUTCDate(),
      );
      endIso = spEndOfDayIso(year, month, day);
      break;
    }
    case "monthly": {
      startIso = spStartOfDayIso(year, month, 1);
      endIso = spEndOfDayIso(year, month, daysInMonth(year, month));
      break;
    }
    case "quarterly": {
      const startYm = shiftMonth(year, month, -2);
      startIso = spStartOfDayIso(startYm.year, startYm.month, 1);
      endIso = spEndOfDayIso(year, month, daysInMonth(year, month));
      break;
    }
    case "semiannual": {
      const startYm = shiftMonth(year, month, -5);
      startIso = spStartOfDayIso(startYm.year, startYm.month, 1);
      endIso = spEndOfDayIso(year, month, daysInMonth(year, month));
      break;
    }
    case "annual": {
      const startYm = shiftMonth(year, month, -11);
      startIso = spStartOfDayIso(startYm.year, startYm.month, 1);
      endIso = spEndOfDayIso(year, month, daysInMonth(year, month));
      break;
    }
  }

  return {
    period: normalized,
    label: meta.badgeLabel,
    startIso,
    endIso,
    monthRef,
    recurrencePeriod: meta.recurrencePeriod,
  };
}
