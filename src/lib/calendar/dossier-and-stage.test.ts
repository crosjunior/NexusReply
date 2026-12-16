import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { buildAppointmentDossierDescription } from "./invite";
import { pickMeetingTargetStage, type PipelineStageLike } from "./service";

describe("buildAppointmentDossierDescription", () => {
  it("includes lead profile, qualification details, CRM link and cleaned conversation transcript", () => {
    const desc = buildAppointmentDossierDescription({
      title: "Reunião Comercial — Locação de Loja",
      contactName: "Marina Silva",
      contactPhone: "+5513999998888",
      contactEmail: "marina@lojaexemplo.com.br",
      leadSource: "Anúncio Instagram (Meta Ads)",
      interest: "Locação de Loja",
      channel: "whatsapp",
      qualificationScore: 88,
      qualificationAnswers: {
        Segmento: "Moda Feminina",
        Metragem: "60 a 80 m²",
        LojaEscolhida: "Loja 204 — Piso L2",
      },
      transcript: [
        { role: "user", content: "Olá, vi o anúncio no Instagram e quero alugar uma loja." },
        {
          role: "assistant",
          content: "Olá Marina! Veja a fachada [[SEND_IMAGE:https://cdn.example.com/foto.jpg|Fachada]] [[ROUTE:commercial]]",
        },
        { role: "user", content: "Gostei da Loja 204! Pode agendar amanhã às 14h? Meu e-mail é marina@lojaexemplo.com.br" },
        {
          role: "assistant",
          content: "Perfeito! [[SCHEDULE:2026-12-17T14:00:00-03:00|Reunião|marina@lojaexemplo.com.br]]",
        },
      ],
      crmLink: "https://app.example.com/app/contacts/c-123",
    });

    expect(desc).toContain("Marina Silva");
    expect(desc).toContain("+5513999998888");
    expect(desc).toContain("marina@lojaexemplo.com.br");
    expect(desc).toContain("Anúncio Instagram (Meta Ads)");
    expect(desc).toContain("88/100");
    expect(desc).toContain("Segmento: Moda Feminina");
    expect(desc).toContain("Loja 204 — Piso L2");
    expect(desc).toContain("CONVERSA REALIZADA COM O AGENTE IA");
    expect(desc).toContain("Lead: Olá, vi o anúncio no Instagram e quero alugar uma loja.");
    expect(desc).toContain("[imagem enviada]");
    expect(desc).not.toContain("[[ROUTE:");
    expect(desc).not.toContain("[[SCHEDULE:");
    expect(desc).toContain("https://app.example.com/app/contacts/c-123");
  });

  it("truncates long transcripts safely within calendar provider limits", () => {
    const longHistory = Array.from({ length: 40 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `Mensagem #${i + 1} `.repeat(35),
    }));
    const desc = buildAppointmentDossierDescription({
      title: "Reunião Comercial",
      contactName: "Carlos Teste",
      transcript: longHistory,
    });
    expect(desc.length).toBeLessThanOrEqual(6500);
    expect(desc).toContain("Mensagem #40");
  });
});

describe("pickMeetingTargetStage", () => {
  const defaultStages: PipelineStageLike[] = [
    { id: "s0", name: "Novo lead", position: 0, is_won: false, is_lost: false },
    { id: "s1", name: "Contato iniciado", position: 1, is_won: false, is_lost: false },
    { id: "s2", name: "Qualificação", position: 2, is_won: false, is_lost: false },
    { id: "s3", name: "Descoberta/demonstração", position: 3, is_won: false, is_lost: false },
    { id: "s4", name: "Proposta", position: 4, is_won: false, is_lost: false },
    { id: "s5", name: "Fechado ganho", position: 5, is_won: true, is_lost: false },
  ];

  it("moves to explicit Reunião / Agendada / Visita stage when present", () => {
    const stagesWithMeeting: PipelineStageLike[] = [
      ...defaultStages.slice(0, 3),
      { id: "s-meet", name: "Lead Interessado / Reunião Agendada", position: 3, is_won: false, is_lost: false },
      { id: "s4", name: "Proposta", position: 4, is_won: false, is_lost: false },
    ];
    expect(pickMeetingTargetStage(stagesWithMeeting, "s0")?.id).toBe("s-meet");
  });

  it("falls back to Descoberta/demonstração on default pipelines without an explicit Reunião stage", () => {
    expect(pickMeetingTargetStage(defaultStages, "s0")?.id).toBe("s3");
    expect(pickMeetingTargetStage(defaultStages, "s2")?.id).toBe("s3");
  });

  it("never moves a deal backward if already past the target stage", () => {
    expect(pickMeetingTargetStage(defaultStages, "s3")).toBeNull();
    expect(pickMeetingTargetStage(defaultStages, "s4")).toBeNull();
  });
});
