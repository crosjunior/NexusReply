import { describe, expect, it } from "vitest";
import { computeAvailableSlots } from "./slots";

describe("P8 cálculo de horários livres em America/Sao_Paulo", () => {
  it("gera horários corretos em BRT (-03:00) independente do fuso UTC do servidor", () => {
    // Quarta-feira 2026-07-08 às 08:00 BRT = 11:00 UTC
    const now = new Date("2026-07-08T11:00:00.000Z");
    const slots = computeAvailableSlots({
      busyRanges: [],
      businessHours: { start: "09:00", end: "18:00", days: [1, 2, 3, 4, 5] },
      durationMinutes: 30,
      bufferMinutes: 15,
      minNoticeHours: 2, // earliest = 10:00 BRT (13:00 UTC)
      now,
      timezone: "America/Sao_Paulo",
      maxSlots: 3,
    });

    expect(slots).toHaveLength(3);
    // Grade 09:00 (+45m -> 09:45 < 10:00, pula), próximo = 10:30 BRT = 13:30 UTC
    expect(slots[0].start).toBe("2026-07-08T13:30:00.000Z");
    expect(slots[0].end).toBe("2026-07-08T14:00:00.000Z");
    expect(slots[0].label).toContain("10:30");
  });

  it("descarta horários em conflito com eventos ocupados respeitando o intervalo (buffer)", () => {
    const now = new Date("2026-07-08T10:00:00.000Z"); // 07:00 BRT
    const slots = computeAvailableSlots({
      busyRanges: [
        // Evento ocupado das 09:00 às 10:00 BRT (12:00..13:00 UTC)
        { start: "2026-07-08T12:00:00.000Z", end: "2026-07-08T13:00:00.000Z" },
      ],
      businessHours: { start: "09:00", end: "18:00", days: [1, 2, 3, 4, 5] },
      durationMinutes: 30,
      bufferMinutes: 15,
      minNoticeHours: 1,
      now,
      timezone: "America/Sao_Paulo",
      maxSlots: 2,
    });

    expect(slots).toHaveLength(2);
    // 09:00 e 09:45 conflitam com 09:00..10:00 + 15m buffer -> primeiro livre = 10:30 BRT (13:30 UTC)
    expect(slots[0].start).toBe("2026-07-08T13:30:00.000Z");
    expect(slots[1].start).toBe("2026-07-08T14:15:00.000Z");
  });

  it("pula fins de semana e avança para segunda-feira", () => {
    // Sexta-feira 2026-07-10 às 17:30 BRT = 20:30 UTC
    const now = new Date("2026-07-10T20:30:00.000Z");
    const slots = computeAvailableSlots({
      busyRanges: [],
      businessHours: { start: "09:00", end: "18:00", days: [1, 2, 3, 4, 5] },
      durationMinutes: 30,
      bufferMinutes: 15,
      minNoticeHours: 2,
      now,
      timezone: "America/Sao_Paulo",
      maxSlots: 1,
    });

    expect(slots).toHaveLength(1);
    // Segunda 2026-07-13 às 09:00 BRT = 12:00 UTC
    expect(slots[0].start).toBe("2026-07-13T12:00:00.000Z");
    expect(slots[0].label).toContain("09:00");
  });
});
