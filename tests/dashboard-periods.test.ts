import { describe, expect, it } from "vitest";
import {
  DASHBOARD_PERIODS,
  getDashboardPeriodRange,
  normalizeDashboardPeriod,
  type DashboardPeriod,
} from "@/lib/dashboard/period";

describe("dashboard periods", () => {
  it("normalizes unknown, empty, or missing values to monthly", () => {
    expect(normalizeDashboardPeriod()).toBe("monthly");
    expect(normalizeDashboardPeriod(null)).toBe("monthly");
    expect(normalizeDashboardPeriod("")).toBe("monthly");
    expect(normalizeDashboardPeriod("   ")).toBe("monthly");
    expect(normalizeDashboardPeriod("invalid")).toBe("monthly");
  });

  it("normalizes valid English keys and PT-BR aliases", () => {
    expect(normalizeDashboardPeriod("daily")).toBe("daily");
    expect(normalizeDashboardPeriod("  WEEKLY ")).toBe("weekly");
    expect(normalizeDashboardPeriod("monthly")).toBe("monthly");
    expect(normalizeDashboardPeriod("quarterly")).toBe("quarterly");
    expect(normalizeDashboardPeriod("semiannual")).toBe("semiannual");
    expect(normalizeDashboardPeriod("annual")).toBe("annual");

    expect(normalizeDashboardPeriod("diario")).toBe("daily");
    expect(normalizeDashboardPeriod("Diário")).toBe("daily");
    expect(normalizeDashboardPeriod("semanal")).toBe("weekly");
    expect(normalizeDashboardPeriod("mensal")).toBe("monthly");
    expect(normalizeDashboardPeriod("trimestral")).toBe("quarterly");
    expect(normalizeDashboardPeriod("semestral")).toBe("semiannual");
    expect(normalizeDashboardPeriod("anual")).toBe("annual");
  });

  it("exposes all 6 periods in order with labels", () => {
    expect(DASHBOARD_PERIODS.map((p) => p.value)).toEqual([
      "daily",
      "weekly",
      "monthly",
      "quarterly",
      "semiannual",
      "annual",
    ]);
    expect(DASHBOARD_PERIODS.map((p) => p.label)).toEqual([
      "Diário",
      "Semanal",
      "Mensal",
      "Trimestral",
      "Semestral",
      "Anual",
    ]);
  });

  it("computes chronological America/Sao_Paulo ISO ranges for all 6 periods", () => {
    // 2026-04-01T01:30:00Z == 2026-03-31 22:30 in America/Sao_Paulo (UTC-03:00)
    const ref = new Date("2026-04-01T01:30:00.000Z");

    const allPeriods: DashboardPeriod[] = [
      "daily",
      "weekly",
      "monthly",
      "quarterly",
      "semiannual",
      "annual",
    ];

    const ranges = Object.fromEntries(
      allPeriods.map((p) => [p, getDashboardPeriodRange(p, ref)]),
    ) as Record<DashboardPeriod, ReturnType<typeof getDashboardPeriodRange>>;

    for (const p of allPeriods) {
      const r = ranges[p];
      expect(r.period).toBe(p);
      expect(r.monthRef).toBe("2026-03");
      expect(new Date(r.startIso).getTime()).toBeLessThan(new Date(r.endIso).getTime());
    }

    // Daily: 2026-03-31 00:00:00-03:00 .. 23:59:59.999-03:00
    expect(ranges.daily.startIso).toBe("2026-03-31T03:00:00.000Z");
    expect(ranges.daily.endIso).toBe("2026-04-01T02:59:59.999Z");
    expect(ranges.daily.recurrencePeriod).toBe("7d");
    expect(ranges.daily.label).toBe("Diário · Hoje");

    // Weekly: 2026-03-25 .. 2026-03-31 (7 days inclusive)
    expect(ranges.weekly.startIso).toBe("2026-03-25T03:00:00.000Z");
    expect(ranges.weekly.endIso).toBe("2026-04-01T02:59:59.999Z");
    expect(ranges.weekly.recurrencePeriod).toBe("7d");

    // Monthly: 2026-03-01 .. 2026-03-31
    expect(ranges.monthly.startIso).toBe("2026-03-01T03:00:00.000Z");
    expect(ranges.monthly.endIso).toBe("2026-04-01T02:59:59.999Z");
    expect(ranges.monthly.recurrencePeriod).toBe("30d");

    // Quarterly: 2026-01-01 .. 2026-03-31
    expect(ranges.quarterly.startIso).toBe("2026-01-01T03:00:00.000Z");
    expect(ranges.quarterly.endIso).toBe("2026-04-01T02:59:59.999Z");
    expect(ranges.quarterly.recurrencePeriod).toBe("personalizado");

    // Semiannual: 2025-10-01 .. 2026-03-31
    expect(ranges.semiannual.startIso).toBe("2025-10-01T03:00:00.000Z");
    expect(ranges.semiannual.endIso).toBe("2026-04-01T02:59:59.999Z");
    expect(ranges.semiannual.recurrencePeriod).toBe("personalizado");

    // Annual: 2025-04-01 .. 2026-03-31
    expect(ranges.annual.startIso).toBe("2025-04-01T03:00:00.000Z");
    expect(ranges.annual.endIso).toBe("2026-04-01T02:59:59.999Z");
    expect(ranges.annual.recurrencePeriod).toBe("personalizado");

    // Monotonic widening
    expect(new Date(ranges.annual.startIso).getTime()).toBeLessThan(
      new Date(ranges.semiannual.startIso).getTime(),
    );
    expect(new Date(ranges.semiannual.startIso).getTime()).toBeLessThan(
      new Date(ranges.quarterly.startIso).getTime(),
    );
    expect(new Date(ranges.quarterly.startIso).getTime()).toBeLessThan(
      new Date(ranges.monthly.startIso).getTime(),
    );
    expect(new Date(ranges.monthly.startIso).getTime()).toBeLessThan(
      new Date(ranges.weekly.startIso).getTime(),
    );
    expect(new Date(ranges.weekly.startIso).getTime()).toBeLessThan(
      new Date(ranges.daily.startIso).getTime(),
    );
  });
});
