import { describe, expect, it } from "vitest";
import { parseIcsCalendar, parseSpreadsheetCalendarRows } from "./importers";
import { computeAvailableSlots, hasSlotConflict } from "./slots";
import { DEFAULT_WEEKLY_HOURS } from "./schedule-config";

describe("Importação de agenda (.ics, CSV/Excel) e cálculo híbrido de slots", () => {
  it("importa eventos .ics do Google/Outlook ignorando cancelados e livres (TRANSPARENT)", () => {
    const sampleIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:ev-1@google.com",
      "DTSTART;TZID=America/Sao_Paulo:20261217T100000",
      "DTEND;TZID=America/Sao_Paulo:20261217T110000",
      "SUMMARY:Reunião de Diretoria",
      "DESCRIPTION:Alinhamento semanal",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:ev-2@outlook.com",
      "DTSTART;TZID=E. South America Standard Time:20261217T140000",
      "DTEND;TZID=E. South America Standard Time:20261217T150000",
      "SUMMARY:Visita ao cliente",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:ev-cancel@google.com",
      "STATUS:CANCELLED",
      "DTSTART:20261217T160000Z",
      "DTEND:20261217T170000Z",
      "SUMMARY:Cancelado",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:ev-free@google.com",
      "TRANSP:TRANSPARENT",
      "DTSTART:20261217T180000Z",
      "DTEND:20261217T190000Z",
      "SUMMARY:Lembrete livre",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const res = parseIcsCalendar(sampleIcs);
    expect(res.entries).toHaveLength(2);
    expect(res.entries[0].title).toBe("Reunião de Diretoria");
    expect(res.entries[0].start_time).toBe("2026-12-17T13:00:00.000Z"); // 10:00 BRT
    expect(res.entries[1].title).toBe("Visita ao cliente");
    expect(res.entries[1].start_time).toBe("2026-12-17T17:00:00.000Z"); // 14:00 BRT
    expect(res.entries[0].external_uid).toContain("ev-1@google.com");
  });

  it("importa linhas de planilha Excel/CSV com datas brasileiras e classificação ocupado/disponível", () => {
    const rows = [
      ["Data", "Início", "Fim", "Título", "Tipo", "Observações"],
      ["20/12/2026", "09:00", "10:30", "Treinamento comercial", "ocupado", "Sala 2"],
      ["20/12/2026", "14:00", "16:00", "Plantão extra", "disponivel", "Atendimento estendido"],
      ["data-invalida", "10:00", "11:00", "Linha ruim", "ocupado", ""],
    ];

    const res = parseSpreadsheetCalendarRows(rows, { source: "xlsx_import" });
    expect(res.entries).toHaveLength(2);
    expect(res.warnings).toHaveLength(1);
    expect(res.entries[0].kind).toBe("busy");
    expect(res.entries[0].start_time).toBe("2026-12-20T12:00:00.000Z"); // 09:00 BRT
    expect(res.entries[0].end_time).toBe("2026-12-20T13:30:00.000Z");
    expect(res.entries[1].kind).toBe("available");
    expect(res.entries[1].title).toBe("Plantão extra");
  });

  it("respeita pausa de almoço em weeklyHours, janelas extras disponíveis e detecta conflitos", () => {
    // Quarta 2026-07-08 às 10:30 BRT = 13:30 UTC
    const now = new Date("2026-07-08T13:30:00.000Z");
    const slots = computeAvailableSlots({
      busyRanges: [],
      weeklyHours: DEFAULT_WEEKLY_HOURS, // 09:00-18:00 com almoço 12:00-13:00
      durationMinutes: 60,
      bufferMinutes: 0,
      minNoticeHours: 1, // earliest = 11:30 BRT
      now,
      timezone: "America/Sao_Paulo",
      maxSlots: 3,
      daysAhead: 2,
    });

    // 11:00 < 11:30 (pula), 12:00 bate no almoço (pula), primeiro livre = 13:00 BRT (16:00 UTC)
    expect(slots[0].start).toBe("2026-07-08T16:00:00.000Z");
    expect(slots[0].label).toContain("13:00");

    expect(
      hasSlotConflict(
        "2026-07-08T16:00:00.000Z",
        "2026-07-08T16:30:00.000Z",
        [{ start: "2026-07-08T16:15:00.000Z", end: "2026-07-08T17:00:00.000Z" }],
      ),
    ).toBe(true);
  });
});
