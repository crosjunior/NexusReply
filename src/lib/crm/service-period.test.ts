import { describe, expect, it } from "vitest";
import {
  ALL_WEEKDAYS,
  BUSINESS_WEEKDAYS,
  formatServicePeriod,
  formatWeekdays,
  parseServicePeriod,
} from "./service-period";
import {
  formatPriorityLabel,
  PRIORITY_LABELS,
  STATUS_LABELS,
  STATUS_META,
  type Priority,
  type TicketStatus,
} from "./sla";

describe("service-period", () => {
  it("formata sequencias contiguas e dias avulsos corretamente", () => {
    expect(formatWeekdays(BUSINESS_WEEKDAYS)).toBe("Seg–Sex");
    expect(formatWeekdays(ALL_WEEKDAYS)).toBe("Seg–Dom");
    expect(formatWeekdays(["seg", "qua", "sex"])).toBe("Seg, Qua, Sex");
    expect(formatWeekdays(["sab", "dom"])).toBe("Sáb, Dom");
    expect(formatWeekdays(["seg", "ter", "qua", "sab"])).toBe("Seg–Qua, Sáb");
  });

  it("formata periodo com horario e modo 24 horas", () => {
    expect(
      formatServicePeriod({
        days: BUSINESS_WEEKDAYS,
        is24h: false,
        startTime: "08:00",
        endTime: "18:00",
      }),
    ).toBe("Seg–Sex · 08:00–18:00");

    expect(
      formatServicePeriod({
        days: ALL_WEEKDAYS,
        is24h: true,
        startTime: "08:00",
        endTime: "18:00",
      }),
    ).toBe("Seg–Dom · 24h");
  });

  it("interpreta strings legadas e mantem roundtrip estavel", () => {
    const parsedLegacy = parseServicePeriod("Seg–Sex 09:00-17:30");
    expect(parsedLegacy).toEqual({
      days: ["seg", "ter", "qua", "qui", "sex"],
      is24h: false,
      startTime: "09:00",
      endTime: "17:30",
    });

    const parsed24h = parseServicePeriod("24h");
    expect(parsed24h.is24h).toBe(true);
    expect(parsed24h.days).toEqual(ALL_WEEKDAYS);

    const formatted = formatServicePeriod({
      days: ["seg", "qua", "sex"],
      is24h: false,
      startTime: "08:30",
      endTime: "19:00",
    });
    expect(parseServicePeriod(formatted)).toEqual({
      days: ["seg", "qua", "sex"],
      is24h: false,
      startTime: "08:30",
      endTime: "19:00",
    });
  });
});

describe("sla priority & status metadata", () => {
  it("formata prioridade com identificador e descricao (P1..P4)", () => {
    const priorities: Priority[] = ["P1", "P2", "P3", "P4"];
    for (const p of priorities) {
      expect(formatPriorityLabel(p)).toBe(`${p} - ${PRIORITY_LABELS[p]}`);
    }
    expect(formatPriorityLabel("P4")).toBe("P4 - Baixo");
  });

  it("fornece descricao e proximo passo para todos os 10 status de chamado", () => {
    const statuses = Object.keys(STATUS_LABELS) as TicketStatus[];
    expect(statuses).toHaveLength(10);
    for (const st of statuses) {
      const meta = STATUS_META[st];
      expect(meta).toBeDefined();
      expect(meta.label).toBe(STATUS_LABELS[st]);
      expect(meta.description.trim().length).toBeGreaterThan(10);
      expect(meta.nextStep.trim().length).toBeGreaterThan(10);
    }
  });
});
