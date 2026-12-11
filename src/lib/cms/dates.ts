import type { HorarioEspecialItem } from "./types";

const TZ = "America/Sao_Paulo";

export interface SaoPauloDateParts {
  todayIso: string;
  tomorrowIso: string;
  weekendStartIso: string;
  weekendEndIso: string;
  weekdayIndex: number; // 0 = Sun ... 6 = Sat
  weekdayLabelPtBr: string;
  formattedFullPtBr: string;
}

const WEEKDAY_NAMES_PT = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado",
];

function formatIsoInSaoPaulo(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value ?? "1970";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export function addDaysToIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function getWeekdayFromIso(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay();
}

export function getSaoPauloDateParts(refDate = new Date()): SaoPauloDateParts {
  const todayIso = formatIsoInSaoPaulo(refDate);
  const tomorrowIso = addDaysToIso(todayIso, 1);
  const weekdayIndex = getWeekdayFromIso(todayIso);

  // Próximo sábado e domingo (ou o próprio fim de semana se já for sáb/dom)
  let daysToSat = (6 - weekdayIndex + 7) % 7;
  if (weekdayIndex === 0) daysToSat = -1; // Domingo: sábado foi ontem
  const weekendStartIso = weekdayIndex === 0 ? todayIso : addDaysToIso(todayIso, daysToSat);
  const weekendEndIso = weekdayIndex === 0 ? todayIso : addDaysToIso(todayIso, daysToSat + 1);

  const formattedFullPtBr = new Intl.DateTimeFormat("pt-BR", {
    timeZone: TZ,
    dateStyle: "full",
    timeStyle: "short",
  }).format(refDate);

  return {
    todayIso,
    tomorrowIso,
    weekendStartIso,
    weekendEndIso,
    weekdayIndex,
    weekdayLabelPtBr: WEEKDAY_NAMES_PT[weekdayIndex] ?? "",
    formattedFullPtBr,
  };
}

export interface AskedDateResolution {
  specificDateIso: string | null;
  rangeStartIso: string;
  rangeEndIso: string;
  isTomorrow: boolean;
  isWeekend: boolean;
  label: string;
}

/**
 * Interpreta referências temporais ("hoje", "amanhã", "fim de semana", "DD/MM")
 * usando o fuso America/Sao_Paulo.
 */
export function resolveAskedDate(message: string, refDate = new Date()): AskedDateResolution {
  const parts = getSaoPauloDateParts(refDate);
  const lower = message
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  if (/\bamanha\b/.test(lower)) {
    return {
      specificDateIso: parts.tomorrowIso,
      rangeStartIso: parts.tomorrowIso,
      rangeEndIso: parts.tomorrowIso,
      isTomorrow: true,
      isWeekend: false,
      label: `amanhã (${parts.tomorrowIso})`,
    };
  }

  if (/\b(fim de semana|final de semana|fds|sabado e domingo)\b/.test(lower)) {
    return {
      specificDateIso: null,
      rangeStartIso: parts.weekendStartIso,
      rangeEndIso: parts.weekendEndIso,
      isTomorrow: false,
      isWeekend: true,
      label: `fim de semana (${parts.weekendStartIso} a ${parts.weekendEndIso})`,
    };
  }

  if (/\bsabado\b/.test(lower)) {
    const days = (6 - parts.weekdayIndex + 7) % 7;
    const satIso = addDaysToIso(parts.todayIso, days);
    return {
      specificDateIso: satIso,
      rangeStartIso: satIso,
      rangeEndIso: satIso,
      isTomorrow: satIso === parts.tomorrowIso,
      isWeekend: true,
      label: `sábado (${satIso})`,
    };
  }

  if (/\bdomingo\b/.test(lower)) {
    const days = (0 - parts.weekdayIndex + 7) % 7;
    const sunIso = addDaysToIso(parts.todayIso, days);
    return {
      specificDateIso: sunIso,
      rangeStartIso: sunIso,
      rangeEndIso: sunIso,
      isTomorrow: sunIso === parts.tomorrowIso,
      isWeekend: true,
      label: `domingo (${sunIso})`,
    };
  }

  const ddmmyy = lower.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (ddmmyy) {
    const dd = ddmmyy[1].padStart(2, "0");
    const mm = ddmmyy[2].padStart(2, "0");
    const curYear = parts.todayIso.slice(0, 4);
    const yyyy = ddmmyy[3]
      ? ddmmyy[3].length === 2
        ? `20${ddmmyy[3]}`
        : ddmmyy[3]
      : curYear;
    const iso = `${yyyy}-${mm}-${dd}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      return {
        specificDateIso: iso,
        rangeStartIso: iso,
        rangeEndIso: iso,
        isTomorrow: iso === parts.tomorrowIso,
        isWeekend: false,
        label: `${dd}/${mm}/${yyyy}`,
      };
    }
  }

  return {
    specificDateIso: parts.todayIso,
    rangeStartIso: parts.todayIso,
    rangeEndIso: parts.todayIso,
    isTomorrow: false,
    isWeekend: false,
    label: `hoje (${parts.todayIso})`,
  };
}

export function findSpecialHourForDate(
  horariosEspeciais: HorarioEspecialItem[] | undefined | null,
  targetIso: string,
): HorarioEspecialItem | null {
  if (!Array.isArray(horariosEspeciais) || !targetIso) return null;
  return horariosEspeciais.find((h) => h?.data === targetIso) ?? null;
}

export type DateStatusBadge = "Ativo" | "Agendado" | "Expirado" | "Inativo";

export function computeDateStatusBadge(
  dataInicio?: string | null,
  dataFim?: string | null,
  ativo = true,
  todayIso?: string,
): DateStatusBadge {
  if (!ativo) return "Inativo";
  const today = todayIso ?? getSaoPauloDateParts().todayIso;
  if (dataFim && dataFim < today) return "Expirado";
  if (dataInicio && dataInicio > today) return "Agendado";
  return "Ativo";
}
