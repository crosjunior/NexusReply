import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { evaluateNoReplyAlert, isWithinBusinessHours } from "./no-reply-radar";

describe("P7 radar de conversas sem resposta", () => {
  it("respeita horário comercial em America/Sao_Paulo", () => {
    // Quarta-feira 14:00 BRT = 17:00 UTC
    const wed14Brt = new Date("2026-07-08T17:00:00Z");
    expect(isWithinBusinessHours(wed14Brt, { start: "09:00", end: "18:00" }, "America/Sao_Paulo")).toBe(true);

    // Quarta-feira 21:00 BRT = 00:00 UTC do dia seguinte
    const wed21Brt = new Date("2026-07-09T00:00:00Z");
    expect(isWithinBusinessHours(wed21Brt, { start: "09:00", end: "18:00" }, "America/Sao_Paulo")).toBe(false);

    // Domingo 14:00 BRT
    const sun14Brt = new Date("2026-07-12T17:00:00Z");
    expect(isWithinBusinessHours(sun14Brt, { start: "09:00", end: "18:00" }, "America/Sao_Paulo")).toBe(false);
  });

  it("notifica executivo após o prazo e escala para o gestor no dobro do prazo", () => {
    const base = Date.parse("2026-07-08T14:00:00Z");

    // 20 min -> ainda no prazo
    const early = evaluateNoReplyAlert({
      nowMs: base + 20 * 60_000,
      lastInboundAt: new Date(base).toISOString(),
      lastHumanReplyAt: null,
      alertCount: 0,
      lastAlertAt: null,
      thresholdMinutes: 30,
      maxAlerts: 3,
    });
    expect(early.shouldAlert).toBe(false);

    // 35 min -> alerta executivo
    const exec = evaluateNoReplyAlert({
      nowMs: base + 35 * 60_000,
      lastInboundAt: new Date(base).toISOString(),
      lastHumanReplyAt: null,
      alertCount: 0,
      lastAlertAt: null,
      thresholdMinutes: 30,
      maxAlerts: 3,
    });
    expect(exec.shouldAlert).toBe(true);
    expect(exec.level).toBe("executive");
    expect(exec.nextAlertCount).toBe(1);

    // 70 min (com último alerta há 35 min) -> escala para gestor
    const mgr = evaluateNoReplyAlert({
      nowMs: base + 70 * 60_000,
      lastInboundAt: new Date(base).toISOString(),
      lastHumanReplyAt: null,
      alertCount: 1,
      lastAlertAt: new Date(base + 35 * 60_000).toISOString(),
      thresholdMinutes: 30,
      maxAlerts: 3,
    });
    expect(mgr.shouldAlert).toBe(true);
    expect(mgr.level).toBe("manager");
    expect(mgr.nextAlertCount).toBe(2);
  });

  it("nunca repete além do teto máximo nem quando já houve resposta humana", () => {
    const base = Date.parse("2026-07-08T14:00:00Z");

    const capped = evaluateNoReplyAlert({
      nowMs: base + 180 * 60_000,
      lastInboundAt: new Date(base).toISOString(),
      lastHumanReplyAt: null,
      alertCount: 3,
      lastAlertAt: new Date(base + 120 * 60_000).toISOString(),
      thresholdMinutes: 30,
      maxAlerts: 3,
    });
    expect(capped.shouldAlert).toBe(false);
    expect(capped.reason).toBe("max_alerts_reached");

    const replied = evaluateNoReplyAlert({
      nowMs: base + 60 * 60_000,
      lastInboundAt: new Date(base).toISOString(),
      lastHumanReplyAt: new Date(base + 10 * 60_000).toISOString(),
      alertCount: 0,
      lastAlertAt: null,
      thresholdMinutes: 30,
      maxAlerts: 3,
    });
    expect(replied.shouldAlert).toBe(false);
    expect(replied.reason).toBe("already_replied");
  });
});
