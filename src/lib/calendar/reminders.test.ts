import { describe, expect, it } from "vitest";
import {
  buildReminderDedupeKey,
  DEFAULT_REMINDER_STEPS,
  isWithinReminderAllowedHours,
  pickDueReminderStep,
  renderReminderMessage,
  selectMatchingReminderRule,
  type ReminderRule,
} from "./reminder-config";

describe("Regras e salvaguardas de lembretes de agendamento", () => {
  it("dispara passo de 24h e passo de 2h nas janelas corretas e nunca repete passo já enviado", () => {
    const empty = new Set<string>();
    expect(pickDueReminderStep(DEFAULT_REMINDER_STEPS, 24.1, empty)?.key).toBe("24h");
    expect(pickDueReminderStep(DEFAULT_REMINDER_STEPS, 2.1, empty)?.key).toBe("2h");

    // Já enviou 24h -> não dispara novamente em 20h, mas dispara 2h em 2.0h
    const sent24 = new Set(["24h"]);
    expect(pickDueReminderStep(DEFAULT_REMINDER_STEPS, 20, sent24)).toBeNull();
    expect(pickDueReminderStep(DEFAULT_REMINDER_STEPS, 2.0, sent24)?.key).toBe("2h");

    // Já enviou 24h e 2h -> nunca mais dispara
    const sentBoth = new Set(["24h", "2h"]);
    expect(pickDueReminderStep(DEFAULT_REMINDER_STEPS, 1.5, sentBoth)).toBeNull();
  });

  it("não envia passo de 24h atrasado quando já está próximo da janela de 2h", () => {
    const empty = new Set<string>();
    // 2.1h antes: pula o passo 24h atrasado e vai direto para o passo 2h
    expect(pickDueReminderStep(DEFAULT_REMINDER_STEPS, 2.1, empty)?.key).toBe("2h");
  });

  it("respeita horário de silêncio em America/Sao_Paulo (bloqueia 22:24 BRT, libera 11:45 BRT)", () => {
    const cfg = {
      quiet_hours_enabled: true,
      quiet_start: "21:00",
      quiet_end: "08:00",
      timezone: "America/Sao_Paulo",
    };
    // 22:24 BRT = 01:24 UTC do dia seguinte
    expect(isWithinReminderAllowedHours(new Date("2026-12-16T01:24:00.000Z"), cfg)).toBe(false);
    // 11:45 BRT = 14:45 UTC
    expect(isWithinReminderAllowedHours(new Date("2026-12-16T14:45:00.000Z"), cfg)).toBe(true);
    // Com silêncio desligado, permite qualquer hora
    expect(isWithinReminderAllowedHours(new Date("2026-12-16T01:24:00.000Z"), { ...cfg, quiet_hours_enabled: false })).toBe(
      true,
    );
  });

  it("seleciona no máximo UMA regra (a mais específica) e bloqueia negócios ganhos/perdidos", () => {
    const base: Omit<ReminderRule, "id" | "name" | "scope_type"> = {
      workspace_id: "ws-1",
      is_active: true,
      priority: 100,
      pipeline_stage_ids: [],
      exclude_closed_deals: true,
      contact_tags: [],
      contact_lead_statuses: [],
      service_areas: [],
      steps: DEFAULT_REMINDER_STEPS,
      max_sends_per_appointment: 2,
      respect_optout: true,
      append_optout_footer: true,
    };

    const rules: ReminderRule[] = [
      { ...base, id: "r-all", name: "Geral", scope_type: "all", priority: 10 },
      { ...base, id: "r-vip", name: "VIP", scope_type: "contact_category", contact_tags: ["cliente-vip"], priority: 50 },
      { ...base, id: "r-stage", name: "Etapa Reunião", scope_type: "pipeline_stage", pipeline_stage_ids: ["st-2"], priority: 80 },
    ];

    // Etapa do funil vence categoria e geral
    expect(
      selectMatchingReminderRule(rules, { dealStageId: "st-2", contactTags: ["cliente-vip"] })?.id,
    ).toBe("r-stage");

    // Categoria vence geral quando não bate na etapa
    expect(
      selectMatchingReminderRule(rules, { dealStageId: "st-9", contactTags: ["CLIENTE-VIP"] })?.id,
    ).toBe("r-vip");

    // Cai no geral quando nenhuma específica bate
    expect(
      selectMatchingReminderRule(rules, { dealStageId: "st-9", contactTags: ["comum"] })?.id,
    ).toBe("r-all");

    // Negócio perdido/ganho é excluído quando exclude_closed_deals = true
    expect(
      selectMatchingReminderRule(rules, { dealStageId: "st-2", dealStatus: "lost", contactTags: ["cliente-vip"] }),
    ).toBeNull();
  });

  it("renderiza variáveis e anexa rodapé de opt-out sem duplicar", () => {
    const msg = renderReminderMessage(
      "Olá {{nome}}! Reunião *{{titulo}}* em {{data}} às {{hora}}.{{link_bloco}}",
      {
        contactName: "Carlos",
        title: "Apresentação Comercial",
        startTimeIso: "2026-12-16T15:00:00.000Z", // 12:00 BRT
        meetingUrl: "https://meet.google.com/abc-defg-hij",
        timezone: "America/Sao_Paulo",
      },
      { appendFooter: true, footerText: "Responda SAIR para cancelar lembretes." },
    );
    expect(msg).toContain("Olá Carlos!");
    expect(msg).toContain("16/12/2026 às 12:00");
    expect(msg).toContain("Link da sala: https://meet.google.com/abc-defg-hij");
    expect(msg).toContain("_Responda SAIR para cancelar lembretes._");
    expect(buildReminderDedupeKey("appt-1", "24h")).toBe("appt:appt-1:step:24h");
  });
});
