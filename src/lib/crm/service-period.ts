export type WeekdayKey = "seg" | "ter" | "qua" | "qui" | "sex" | "sab" | "dom";

export const WEEKDAYS: ReadonlyArray<{ key: WeekdayKey; short: string; label: string }> = [
  { key: "seg", short: "Seg", label: "Segunda-feira" },
  { key: "ter", short: "Ter", label: "Terça-feira" },
  { key: "qua", short: "Qua", label: "Quarta-feira" },
  { key: "qui", short: "Qui", label: "Quinta-feira" },
  { key: "sex", short: "Sex", label: "Sexta-feira" },
  { key: "sab", short: "Sáb", label: "Sábado" },
  { key: "dom", short: "Dom", label: "Domingo" },
];

export const ALL_WEEKDAYS: WeekdayKey[] = ["seg", "ter", "qua", "qui", "sex", "sab", "dom"];
export const BUSINESS_WEEKDAYS: WeekdayKey[] = ["seg", "ter", "qua", "qui", "sex"];

export interface ServicePeriodValue {
  days: WeekdayKey[];
  is24h: boolean;
  startTime: string;
  endTime: string;
}

export const DEFAULT_SERVICE_PERIOD: ServicePeriodValue = {
  days: [...BUSINESS_WEEKDAYS],
  is24h: false,
  startTime: "08:00",
  endTime: "18:00",
};

const ORDER_INDEX = new Map<WeekdayKey, number>(WEEKDAYS.map((w, i) => [w.key, i]));
const SHORT_BY_KEY = new Map<WeekdayKey, string>(WEEKDAYS.map((w) => [w.key, w.short]));

function normalizeToken(raw: string): WeekdayKey | null {
  const s = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (s.startsWith("seg")) return "seg";
  if (s.startsWith("ter")) return "ter";
  if (s.startsWith("qua")) return "qua";
  if (s.startsWith("qui")) return "qui";
  if (s.startsWith("sex")) return "sex";
  if (s.startsWith("sab")) return "sab";
  if (s.startsWith("dom")) return "dom";
  return null;
}

export function formatWeekdays(days: WeekdayKey[]): string {
  const unique = Array.from(new Set(days)).sort(
    (a, b) => (ORDER_INDEX.get(a) ?? 99) - (ORDER_INDEX.get(b) ?? 99),
  );
  if (unique.length === 0) return "";
  if (unique.length === 7) return "Seg–Dom";

  // Agrupa sequencias contiguas (ex.: Seg-Sex, Sab-Dom)
  const ranges: string[] = [];
  let i = 0;
  while (i < unique.length) {
    const startIdx = ORDER_INDEX.get(unique[i]) ?? 0;
    let endPos = i;
    while (
      endPos + 1 < unique.length &&
      (ORDER_INDEX.get(unique[endPos + 1]) ?? -1) === (ORDER_INDEX.get(unique[endPos]) ?? -2) + 1
    ) {
      endPos++;
    }
    const len = endPos - i + 1;
    const firstLabel = SHORT_BY_KEY.get(unique[i]) ?? unique[i];
    const lastLabel = SHORT_BY_KEY.get(unique[endPos]) ?? unique[endPos];
    if (len >= 3) {
      ranges.push(`${firstLabel}–${lastLabel}`);
    } else if (len === 2) {
      ranges.push(firstLabel, lastLabel);
    } else {
      ranges.push(firstLabel);
    }
    void startIdx;
    i = endPos + 1;
  }
  return ranges.join(", ");
}

export function formatServicePeriod(value: ServicePeriodValue): string {
  const daysStr = formatWeekdays(value.days);
  if (!daysStr) {
    return value.is24h ? "24h" : `${value.startTime || "08:00"}–${value.endTime || "18:00"}`;
  }
  if (value.is24h) {
    return `${daysStr} · 24h`;
  }
  const start = value.startTime?.trim() || "08:00";
  const end = value.endTime?.trim() || "18:00";
  return `${daysStr} · ${start}–${end}`;
}

export function parseServicePeriod(raw?: string | null): ServicePeriodValue {
  const text = (raw ?? "").trim();
  if (!text) return { ...DEFAULT_SERVICE_PERIOD, days: [...DEFAULT_SERVICE_PERIOD.days] };

  const is24h = /\b24\s*h/i.test(text);
  const timeMatch = text.match(/(\d{1,2}:\d{2})\s*(?:[-–—a]|às)\s*(\d{1,2}:\d{2})/i);
  const padTime = (t: string) => {
    const [h, m] = t.split(":");
    return `${String(Number(h) || 0).padStart(2, "0")}:${String(Number(m) || 0).padStart(2, "0")}`;
  };
  const startTime = timeMatch ? padTime(timeMatch[1]) : "08:00";
  const endTime = timeMatch ? padTime(timeMatch[2]) : "18:00";

  const norm = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  let days: WeekdayKey[] = [];
  if (norm.includes("todos os dias") || norm.includes("diariamente")) {
    days = [...ALL_WEEKDAYS];
  } else {
    const picked = new Set<WeekdayKey>();
    // Detecta intervalos como "seg-sex" ou "seg a sab"
    const rangeRegex = /(seg(?:unda)?|ter(?:ca)?|qua(?:rta)?|qui(?:nta)?|sex(?:ta)?|sab(?:ado)?|dom(?:ingo)?)\s*(?:[-–—]|a|ate)\s*(seg(?:unda)?|ter(?:ca)?|qua(?:rta)?|qui(?:nta)?|sex(?:ta)?|sab(?:ado)?|dom(?:ingo)?)/gi;
    let m: RegExpExecArray | null;
    while ((m = rangeRegex.exec(norm)) !== null) {
      const a = normalizeToken(m[1]);
      const b = normalizeToken(m[2]);
      if (a && b) {
        const ia = ORDER_INDEX.get(a) ?? 0;
        const ib = ORDER_INDEX.get(b) ?? 0;
        if (ia <= ib) {
          for (let idx = ia; idx <= ib; idx++) picked.add(WEEKDAYS[idx].key);
        } else {
          for (let idx = ia; idx < WEEKDAYS.length; idx++) picked.add(WEEKDAYS[idx].key);
          for (let idx = 0; idx <= ib; idx++) picked.add(WEEKDAYS[idx].key);
        }
      }
    }
    // Detecta dias individuais
    const singleRegex = /\b(seg(?:unda)?|ter(?:ca)?|qua(?:rta)?|qui(?:nta)?|sex(?:ta)?|sab(?:ado)?|dom(?:ingo)?)\b/gi;
    while ((m = singleRegex.exec(norm)) !== null) {
      const k = normalizeToken(m[1]);
      if (k) picked.add(k);
    }
    days = Array.from(picked).sort((a, b) => (ORDER_INDEX.get(a) ?? 99) - (ORDER_INDEX.get(b) ?? 99));
  }

  if (days.length === 0) {
    days = is24h ? [...ALL_WEEKDAYS] : [...BUSINESS_WEEKDAYS];
  }

  return { days, is24h, startTime, endTime };
}
