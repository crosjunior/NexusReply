/**
 * Cálculo puro de horários livres em fuso explícito (padrão America/Sao_Paulo),
 * independente do fuso horário do servidor/container Docker (UTC).
 * Suporta grade semanal detalhada (com intervalos/almoço), janelas extras disponíveis
 * e consolidação de múltiplos bloqueios (agenda interna, importações e Google/Outlook).
 */
import type { AvailableSlot } from "./types";
import type { WeeklyHoursMap } from "./schedule-config";

export interface BusyRange {
  start: string; // ISO 8601
  end: string; // ISO 8601
}

export interface SlotBusinessHours {
  start?: string; // "09:00"
  end?: string; // "18:00"
  days?: number[]; // 0=Dom..6=Sáb (padrão [1,2,3,4,5])
}

export interface ComputeAvailableSlotsInput {
  busyRanges: BusyRange[];
  extraAvailableRanges?: BusyRange[];
  businessHours?: SlotBusinessHours | null;
  weeklyHours?: WeeklyHoursMap | null;
  durationMinutes?: number;
  bufferMinutes?: number;
  minNoticeHours?: number;
  now?: Date;
  timezone?: string;
  maxSlots?: number;
  daysAhead?: number;
}

function parseHm(raw: string | undefined, fallbackMin: number): number {
  if (!raw) return fallbackMin;
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallbackMin;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallbackMin;
  return h * 60 + min;
}

/** Retorna offset (UTC - local) em ms para `date` no fuso `timeZone`. */
function getTzOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? "0");
  const hour = get("hour") === 24 ? 0 : get("hour");
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), hour, get("minute"), get("second"));
  return asUtc - date.getTime();
}

/** Converte data/hora local (YYYY, M 1..12, D, hour, minute) no fuso `timeZone` para Date UTC exato. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  const offset1 = getTzOffsetMs(guess, timeZone);
  const adjusted = new Date(guess.getTime() - offset1);
  const offset2 = getTzOffsetMs(adjusted, timeZone);
  return offset2 === offset1 ? adjusted : new Date(guess.getTime() - offset2);
}

function getLocalDateParts(date: Date, timeZone: string): { year: number; month: number; day: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(date);
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(parts.find((p) => p.type === "year")?.value ?? "2026"),
    month: Number(parts.find((p) => p.type === "month")?.value ?? "1"),
    day: Number(parts.find((p) => p.type === "day")?.value ?? "1"),
    weekday: weekdayMap[parts.find((p) => p.type === "weekday")?.value ?? "Mon"] ?? 1,
  };
}

function formatSlotLabel(slotStart: Date, timezone: string): string {
  return `${slotStart.toLocaleDateString("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    timeZone: timezone,
  })} às ${slotStart.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  })}`;
}

/** Verifica se um intervalo [startIso, endIso] colide com qualquer bloqueio ocupado. */
export function hasSlotConflict(
  startIso: string,
  endIso: string,
  busyRanges: BusyRange[],
  bufferMinutes = 0,
): boolean {
  const s = Date.parse(startIso);
  const e = Date.parse(endIso);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return true;
  const bufMs = Math.max(0, bufferMinutes) * 60_000;
  return (busyRanges ?? []).some((b) => {
    const bs = Date.parse(b.start);
    const be = Date.parse(b.end);
    if (Number.isNaN(bs) || Number.isNaN(be) || be <= bs) return false;
    return s < be + bufMs && e > bs - bufMs;
  });
}

/**
 * Calcula até `maxSlots` horários livres reais respeitando `busyRanges`, `weeklyHours` (com pausas/almoço),
 * `extraAvailableRanges`, `businessHours`, `durationMinutes`, `bufferMinutes`, `minNoticeHours` e fuso explícito.
 */
export function computeAvailableSlots(input: ComputeAvailableSlotsInput): AvailableSlot[] {
  const timezone = input.timezone || "America/Sao_Paulo";
  const now = input.now ?? new Date();
  const durationMin = Math.max(15, Math.min(240, Math.round(input.durationMinutes ?? 30)));
  const bufferMin = Math.max(0, Math.min(120, Math.round(input.bufferMinutes ?? 15)));
  const minNoticeHours = Math.max(0, Math.min(168, Number(input.minNoticeHours ?? 2)));
  const maxSlots = Math.max(1, Math.min(30, Math.round(input.maxSlots ?? 3)));
  const daysAhead = Math.max(1, Math.min(60, Math.round(input.daysAhead ?? 7)));

  const earliestMs = now.getTime() + minNoticeHours * 3600_000;
  const bufferMs = bufferMin * 60_000;
  const durationMs = durationMin * 60_000;
  const stepMin = Math.max(15, durationMin + bufferMin);

  const normalizedBusy = (input.busyRanges ?? [])
    .map((b) => ({ s: Date.parse(b.start), e: Date.parse(b.end) }))
    .filter((b) => !Number.isNaN(b.s) && !Number.isNaN(b.e) && b.e > b.s);

  const allowedDaysFallback =
    Array.isArray(input.businessHours?.days) && input.businessHours.days.length > 0
      ? input.businessHours.days
      : [1, 2, 3, 4, 5];
  const startMinFallback = parseHm(input.businessHours?.start, 9 * 60);
  const endMinFallback = parseHm(input.businessHours?.end, 18 * 60);

  const candidateStarts = new Map<number, AvailableSlot>();
  const baseLocal = getLocalDateParts(now, timezone);

  const tryAddSlot = (slotStartMs: number) => {
    const slotEndMs = slotStartMs + durationMs;
    if (slotStartMs < earliestMs) return;
    if (candidateStarts.has(slotStartMs)) return;

    const hasConflict = normalizedBusy.some(
      (b) => slotStartMs < b.e + bufferMs && slotEndMs > b.s - bufferMs,
    );
    if (hasConflict) return;

    const slotStart = new Date(slotStartMs);
    const slotEnd = new Date(slotEndMs);
    candidateStarts.set(slotStartMs, {
      start: slotStart.toISOString(),
      end: slotEnd.toISOString(),
      label: formatSlotLabel(slotStart, timezone),
    });
  };

  // 1. Slots gerados pela grade semanal (weeklyHours ou businessHours legado)
  for (let d = 0; d <= daysAhead && candidateStarts.size < maxSlots * 3; d++) {
    const dayProbe = new Date(Date.UTC(baseLocal.year, baseLocal.month - 1, baseLocal.day + d, 12, 0, 0));
    const localDay = getLocalDateParts(dayProbe, timezone);

    let dayEnabled: boolean;
    let startMin: number;
    let endMin: number;
    let dayBreaks: Array<{ s: number; e: number }> = [];

    if (input.weeklyHours) {
      const cfg = input.weeklyHours[String(localDay.weekday)];
      dayEnabled = Boolean(cfg?.enabled);
      startMin = parseHm(cfg?.start, 9 * 60);
      endMin = parseHm(cfg?.end, 18 * 60);
      dayBreaks = (cfg?.breaks ?? [])
        .map((br) => ({ s: parseHm(br.start, -1), e: parseHm(br.end, -1) }))
        .filter((br) => br.s >= 0 && br.e > br.s);
    } else {
      dayEnabled = allowedDaysFallback.includes(localDay.weekday);
      startMin = startMinFallback;
      endMin = endMinFallback;
    }

    if (!dayEnabled || endMin <= startMin + durationMin - 1) continue;

    for (let m = startMin; m + durationMin <= endMin; m += stepMin) {
      const slotEndLocalMin = m + durationMin;
      const hitsBreak = dayBreaks.some((br) => m < br.e && slotEndLocalMin > br.s);
      if (hitsBreak) continue;

      const hour = Math.floor(m / 60);
      const minute = m % 60;
      const slotStart = zonedTimeToUtc(localDay.year, localDay.month, localDay.day, hour, minute, timezone);
      tryAddSlot(slotStart.getTime());
    }
  }

  // 2. Janelas extras liberadas (importadas com tipo="disponivel")
  const horizonEndMs = now.getTime() + (daysAhead + 1) * 86_400_000;
  for (const extra of input.extraAvailableRanges ?? []) {
    const es = Date.parse(extra.start);
    const ee = Date.parse(extra.end);
    if (Number.isNaN(es) || Number.isNaN(ee) || ee - es < durationMs) continue;
    if (es > horizonEndMs || ee < earliestMs) continue;
    for (let cur = es; cur + durationMs <= ee; cur += stepMin * 60_000) {
      tryAddSlot(cur);
    }
  }

  return Array.from(candidateStarts.entries())
    .sort((a, b) => a[0] - b[0])
    .slice(0, maxSlots)
    .map(([, slot]) => slot);
}
