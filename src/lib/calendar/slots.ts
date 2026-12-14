/**
 * Cálculo puro de horários livres em fuso explícito (padrão America/Sao_Paulo),
 * independente do fuso horário do servidor/container Docker (UTC).
 */
import type { AvailableSlot } from "./types";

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
  businessHours?: SlotBusinessHours | null;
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

/**
 * Calcula até `maxSlots` horários livres reais respeitando `busyRanges`, `businessHours`,
 * `durationMinutes`, `bufferMinutes`, `minNoticeHours` e fuso explícito (`America/Sao_Paulo`).
 */
export function computeAvailableSlots(input: ComputeAvailableSlotsInput): AvailableSlot[] {
  const timezone = input.timezone || "America/Sao_Paulo";
  const now = input.now ?? new Date();
  const durationMin = Math.max(15, Math.min(240, Math.round(input.durationMinutes ?? 30)));
  const bufferMin = Math.max(0, Math.min(120, Math.round(input.bufferMinutes ?? 15)));
  const minNoticeHours = Math.max(0, Math.min(168, Number(input.minNoticeHours ?? 2)));
  const maxSlots = Math.max(1, Math.min(20, Math.round(input.maxSlots ?? 3)));
  const daysAhead = Math.max(1, Math.min(21, Math.round(input.daysAhead ?? 7)));

  const allowedDays =
    Array.isArray(input.businessHours?.days) && input.businessHours.days.length > 0
      ? input.businessHours.days
      : [1, 2, 3, 4, 5];
  const startMin = parseHm(input.businessHours?.start, 9 * 60);
  const endMin = parseHm(input.businessHours?.end, 18 * 60);
  if (endMin <= startMin + durationMin - 1) return [];

  const earliestMs = now.getTime() + minNoticeHours * 3600_000;
  const bufferMs = bufferMin * 60_000;
  const durationMs = durationMin * 60_000;
  const stepMin = Math.max(15, durationMin + bufferMin);

  const normalizedBusy = (input.busyRanges ?? [])
    .map((b) => ({ s: Date.parse(b.start), e: Date.parse(b.end) }))
    .filter((b) => !Number.isNaN(b.s) && !Number.isNaN(b.e) && b.e > b.s);

  const slots: AvailableSlot[] = [];
  const baseLocal = getLocalDateParts(now, timezone);

  for (let d = 0; d <= daysAhead && slots.length < maxSlots; d++) {
    // Avança dia calendário usando UTC meio-dia para evitar qualquer drift
    const dayProbe = new Date(Date.UTC(baseLocal.year, baseLocal.month - 1, baseLocal.day + d, 12, 0, 0));
    const localDay = getLocalDateParts(dayProbe, timezone);
    if (!allowedDays.includes(localDay.weekday)) continue;

    for (let m = startMin; m + durationMin <= endMin && slots.length < maxSlots; m += stepMin) {
      const hour = Math.floor(m / 60);
      const minute = m % 60;
      const slotStart = zonedTimeToUtc(localDay.year, localDay.month, localDay.day, hour, minute, timezone);
      const slotStartMs = slotStart.getTime();
      const slotEndMs = slotStartMs + durationMs;

      if (slotStartMs < earliestMs) continue;

      const hasConflict = normalizedBusy.some(
        (b) => slotStartMs < b.e + bufferMs && slotEndMs > b.s - bufferMs,
      );
      if (hasConflict) continue;

      const slotEnd = new Date(slotEndMs);
      const label = `${slotStart.toLocaleDateString("pt-BR", {
        weekday: "short",
        day: "2-digit",
        month: "2-digit",
        timeZone: timezone,
      })} às ${slotStart.toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: timezone,
      })}`;

      slots.push({
        start: slotStart.toISOString(),
        end: slotEnd.toISOString(),
        label,
      });
    }
  }

  return slots;
}
