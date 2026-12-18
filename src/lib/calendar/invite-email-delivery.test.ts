import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
process.env.TOKEN_ENCRYPTION_KEY = process.env.TOKEN_ENCRYPTION_KEY || "a".repeat(64);
import { formatAppointmentConfirmationBlock, processScheduleTagsInReply } from "./invite";
import { sendAppointmentInviteEmail } from "./email";
import { buildIdentifiedLead, isRatingPromptReply } from "../runtime/site-agent-reply";

vi.mock("../supabase/admin", () => ({
  admin: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
            order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          }),
          maybeSingle: async () => ({ data: null, error: null }),
          order: () => ({ limit: async () => ({ data: [], error: null }) }),
        }),
      }),
      update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
    }),
  }),
}));

describe("calendar invite email delivery & honest fallback", () => {
  const baseAppointment = {
    id: "appt-test-1",
    workspace_id: "ws-1",
    calendar_connection_id: null,
    contact_id: "c-1",
    title: "Reunião Comercial com Carlos",
    description: "Interesse em loja",
    start_time: "2026-12-18T17:00:00.000Z",
    end_time: "2026-12-18T17:30:00.000Z",
    meeting_url: null,
    provider_event_id: null,
    status: "scheduled" as const,
    created_at: new Date().toISOString(),
  };

  it("exibe CTA de convite enviado somente quando o e-mail foi entregue com sucesso", async () => {
    const sendInviteMock = vi.fn().mockResolvedValue({
      sent: true,
      provider: "resend" as const,
      recipients: ["carlos@exemplo.com"],
    });

    const res = await processScheduleTagsInReply({
      reply: "Reunião agendada com sucesso!\n[[SCHEDULE:2026-12-18T17:00:00.000Z|Reunião Comercial com Carlos|carlos@exemplo.com]]",
      workspaceId: "ws-1",
      contactId: "c-1",
      contactName: "Carlos",
      contactEmail: "carlos@exemplo.com",
      channel: "webchat",
      userMessage: "Pode confirmar para carlos@exemplo.com",
      appUrl: "https://app.example.com",
      createAppointmentFn: vi.fn().mockResolvedValue(baseAppointment),
      hasRecentAppointmentFn: async () => null,
      sendInviteEmailFn: sendInviteMock,
    });

    expect(res.scheduled).toBe(true);
    expect(res.emailDelivered).toBe(true);
    expect(res.resolvedEmail).toBe("carlos@exemplo.com");
    expect(sendInviteMock).toHaveBeenCalledTimes(1);
    expect(res.reply).toContain("✉️ Convite enviado para: carlos@exemplo.com");
    expect(res.reply).toContain("[[CALENDAR_CTA:Confirmar convite na agenda|carlos@exemplo.com]]");
  });

  it("NÃO mente ao usuário quando o envio de e-mail falha e oferece link .ics direto", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sendInviteMock = vi.fn().mockResolvedValue({
      sent: false,
      provider: "none" as const,
      recipients: ["crosjunior@gmail.com"],
      error: "Provedor de e-mail não configurado.",
    });

    const res = await processScheduleTagsInReply({
      reply:
        "Enviamos o convite oficial da reunião para crosjunior@gmail.com!\n[[SCHEDULE:2026-12-18T17:00:00.000Z|Reunião Comercial com Carlos|crosjunior@gmail.com]]",
      workspaceId: "ws-1",
      contactId: "c-1",
      contactName: "Carlos",
      contactEmail: "crosjunior@gmail.com",
      channel: "webchat",
      userMessage: "Pode enviar para crosjunior@gmail.com",
      appUrl: "https://app.example.com",
      createAppointmentFn: vi.fn().mockResolvedValue(baseAppointment),
      hasRecentAppointmentFn: async () => null,
      sendInviteEmailFn: sendInviteMock,
    });

    expect(res.scheduled).toBe(true);
    expect(res.emailDelivered).toBe(false);
    expect(res.emailError).toContain("não configurado");
    expect(res.reply).not.toContain("Enviamos o convite oficial");
    expect(res.reply).not.toContain("✉️ Convite enviado para:");
    expect(res.reply).not.toContain("[[CALENDAR_CTA:");
    expect(res.reply).toContain("✉️ E-mail registrado: crosjunior@gmail.com");
    expect(res.reply).toContain("[Adicionar à agenda (.ics)](https://app.example.com/api/public/appointments/appt-test-1/ics?t=");
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it("formatAppointmentConfirmationBlock omite CALENDAR_CTA quando emailDelivered é false", () => {
    const block = formatAppointmentConfirmationBlock({
      startTime: "2026-12-18T17:00:00.000Z",
      organizerLabel: "Equipe Comercial",
      attendeeEmail: "lead@teste.com",
      icsUrl: "https://app.example.com/api/public/appointments/1/ics?t=abc",
      sentViaProvider: false,
      emailDelivered: false,
      channel: "webchat",
    });

    expect(block).not.toContain("[[CALENDAR_CTA:");
    expect(block).toContain("✉️ E-mail registrado: lead@teste.com");
    expect(block).toContain("Adicionar à agenda (.ics)");
  });

  it("sendAppointmentInviteEmail retorna erro claro e loga quando nenhum provedor está configurado", async () => {
    const prevResend = process.env.RESEND_API_KEY;
    const prevSmtp = process.env.SMTP_HOST;
    delete process.env.RESEND_API_KEY;
    delete process.env.SMTP_HOST;
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const result = await sendAppointmentInviteEmail({
        title: "Reunião Comercial",
        whenFormatted: "18/12/2026 às 14:00",
        organizerName: "Shopping",
        attendeeEmail: "lead@teste.com",
        icsContent: "BEGIN:VCALENDAR\r\nEND:VCALENDAR",
      });
      expect(result.sent).toBe(false);
      expect(result.provider).toBe("none");
      expect(result.error).toContain("RESEND_API_KEY");
      expect(errSpy).toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
      if (prevResend !== undefined) process.env.RESEND_API_KEY = prevResend;
      if (prevSmtp !== undefined) process.env.SMTP_HOST = prevSmtp;
    }
  });
});

describe("webchat metadata helpers (identifiedLead & isRatingPromptReply)", () => {
  it("buildIdentifiedLead retorna objeto somente quando nome válido e e-mail válido existem", () => {
    expect(buildIdentifiedLead("Carlos Junior", "CROSJUNIOR@gmail.com")).toEqual({
      name: "Carlos Junior",
      email: "crosjunior@gmail.com",
    });
    expect(buildIdentifiedLead("Visitante do Site", "carlos@gmail.com")).toBeNull();
    expect(buildIdentifiedLead("Carlos", "")).toBeNull();
    expect(buildIdentifiedLead("Carlos", "email-invalido")).toBeNull();
    expect(buildIdentifiedLead(null, "carlos@gmail.com")).toBeNull();
  });

  it("isRatingPromptReply identifica pedidos de avaliação 1–5 estrelas corretamente", () => {
    expect(
      isRatingPromptReply("Antes de encerrarmos, como você avalia este atendimento de 1 a 5 estrelas? ⭐"),
    ).toBe(true);
    expect(isRatingPromptReply("De 1 a 5, qual nota você dá para o nosso atendimento?")).toBe(true);
    expect(isRatingPromptReply("Obrigado pela sua avaliação! Tenha um ótimo dia.")).toBe(false);
    expect(isRatingPromptReply("O shopping funciona das 10h às 22h.")).toBe(false);
  });
});
