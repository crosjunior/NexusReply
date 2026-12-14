import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const insertedAppointments: Record<string, unknown>[] = [];

vi.mock("../supabase/admin", () => ({
  admin: () => ({
    from: (table: string) => {
      if (table === "workspaces") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { settings: {} }, error: null }),
            }),
          }),
        };
      }
      if (table === "calendar_connections") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: "cal-1",
                        workspace_id: "ws-1",
                        provider: "google",
                        account_email: "agenda@empresa.com",
                        calendar_id: "primary",
                        status: "active",
                        settings: {
                          duration_minutes: 30,
                          create_meeting_link: true,
                          default_meeting_url: "https://meet.google.com/abc-defg-hij",
                          business_hours: { start: "09:00", end: "18:00" },
                        },
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "appointments") {
        return {
          insert: (row: Record<string, unknown>) => {
            insertedAppointments.push(row);
            return {
              select: () => ({
                single: async () => ({
                  data: { id: "appt-1", created_at: new Date().toISOString(), ...row },
                  error: null,
                }),
              }),
            };
          },
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    },
  }),
}));

import { createAppointment, getNextAvailableSlots } from "./service";

describe("P8 caracterização pré-mudança — calendar/service (calendar_integration=false)", () => {
  it("mantém o fallback de link estático de convite quando calendar_integration está desligada", async () => {
    insertedAppointments.length = 0;
    const appt = await createAppointment({
      workspaceId: "ws-1",
      contactId: "c-1",
      title: "Reunião Comercial",
      startTime: "2026-07-15T14:00:00.000Z",
    });

    expect(appt.meeting_url).toContain("https://calendar.google.com/calendar/render");
    expect(appt.meeting_url).toContain("Reuni%C3%A3o+Comercial");
    expect(appt.status).toBe("scheduled");
    expect(insertedAppointments.length).toBe(1);
  });

  it("retorna horários disponíveis no formato esperado com calendar_integration=false", async () => {
    const slots = await getNextAvailableSlots("ws-1", 5);
    expect(slots.length).toBeGreaterThan(0);
    for (const s of slots) {
      expect(s.start).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(s.end).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(s.label).toContain("às");
    }
  });
});
