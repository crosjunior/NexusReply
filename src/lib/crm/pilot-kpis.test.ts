import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildWeeklyEvolution,
  clampPilotRange,
  computeFirstResponseStats,
  computeMeetingStats,
  computeQualificationRate,
  loadPilotKpis,
  percentile,
  type PilotMessageSample,
} from "./pilot-kpis";

const rpcMock = vi.fn();

vi.mock("../supabase/admin", () => ({
  admin: () => ({
    rpc: rpcMock,
  }),
}));

describe("P10 — KPIs do Piloto (funções puras e isolamento multiempresa)", () => {
  beforeEach(() => {
    rpcMock.mockReset();
  });

  it("calcula mediana e p90 de primeira resposta separando bot e humano", () => {
    const messages: PilotMessageSample[] = [
      // Conversa 1: in 10:00:00, bot 10:00:04 (4s), humano 10:05:00 (300s)
      { conversation_id: "c1", direction: "in", source: "user", created_at: "2026-12-01T10:00:00Z" },
      { conversation_id: "c1", direction: "out", source: "bot", created_at: "2026-12-01T10:00:04Z" },
      { conversation_id: "c1", direction: "out", source: "bot", created_at: "2026-12-01T10:00:20Z" },
      { conversation_id: "c1", direction: "out", source: "agent", created_at: "2026-12-01T10:05:00Z" },
      // Conversa 2: in 11:00:00, bot 11:00:10 (10s), humano 11:10:00 (600s)
      { conversation_id: "c2", direction: "in", source: "user", created_at: "2026-12-01T11:00:00Z" },
      { conversation_id: "c2", direction: "out", source: "bot", created_at: "2026-12-01T11:00:10Z" },
      { conversation_id: "c2", direction: "out", source: "agent", created_at: "2026-12-01T11:10:00Z" },
      // Conversa 3: in 12:00:00, bot 12:00:20 (20s), sem humano
      { conversation_id: "c3", direction: "in", source: "user", created_at: "2026-12-01T12:00:00Z" },
      { conversation_id: "c3", direction: "out", source: "bot", created_at: "2026-12-01T12:00:20Z" },
      // Conversa 4: mensagem de sistema antes do inbound deve ser ignorada
      { conversation_id: "c4", direction: "out", source: "bot", created_at: "2026-12-01T12:59:00Z" },
      { conversation_id: "c4", direction: "in", source: "user", created_at: "2026-12-01T13:00:00Z" },
      { conversation_id: "c4", direction: "out", source: "bot", created_at: "2026-12-01T13:00:40Z" },
      { conversation_id: "c4", direction: "out", source: "agent", created_at: "2026-12-01T13:30:00Z" },
    ];

    const stats = computeFirstResponseStats(messages);

    // Bot diffs: [4, 10, 20, 40] -> mediana = 15.0, p90 = 34.0
    expect(stats.bot_samples).toBe(4);
    expect(stats.bot_median_sec).toBe(15);
    expect(stats.bot_p90_sec).toBe(34);

    // Human diffs: [300, 600, 1800] -> mediana = 600, p90 = 1560
    expect(stats.human_samples).toBe(3);
    expect(stats.human_median_sec).toBe(600);
    expect(stats.human_p90_sec).toBe(1560);
  });

  it("retorna null em percentil quando não há amostras", () => {
    expect(percentile([], 0.5)).toBeNull();
    const empty = computeFirstResponseStats([]);
    expect(empty.bot_median_sec).toBeNull();
    expect(empty.human_p90_sec).toBeNull();
  });

  it("calcula taxa de qualificação com segurança contra divisão por zero e limite superior", () => {
    expect(computeQualificationRate(0, 0)).toEqual({
      new_leads: 0,
      qualified_leads: 0,
      qualification_rate_pct: 0,
    });
    expect(computeQualificationRate(40, 14)).toEqual({
      new_leads: 40,
      qualified_leads: 14,
      qualification_rate_pct: 35,
    });
    expect(computeQualificationRate(10, 15)).toEqual({
      new_leads: 10,
      qualified_leads: 10,
      qualification_rate_pct: 100,
    });
  });

  it("calcula reuniões marcadas, realizadas, no-show e canceladas", () => {
    const stats = computeMeetingStats([
      { status: "scheduled", attendance_status: "completed" },
      { status: "scheduled", attendance_status: "completed" },
      { status: "scheduled", attendance_status: "no_show" },
      { status: "rescheduled", attendance_status: null },
      { status: "cancelled", attendance_status: null },
    ]);

    expect(stats).toEqual({
      scheduled: 4,
      completed: 2,
      no_show: 1,
      cancelled: 1,
      completion_rate_pct: 50,
      no_show_rate_pct: 25,
    });
  });

  it("agrega evolução semanal cobrindo semanas vazias do intervalo", () => {
    const weekly = buildWeeklyEvolution({
      startIso: "2026-11-30T00:00:00.000Z", // segunda
      endIso: "2026-12-16T23:59:59.000Z", // quarta (3 semanas)
      leads: [
        { created_at: "2026-12-01T12:00:00Z", qualified: true },
        { created_at: "2026-12-02T12:00:00Z", qualified: false },
        { created_at: "2026-12-15T12:00:00Z", qualified: true },
      ],
      meetings: [
        { start_time: "2026-12-03T15:00:00Z", status: "scheduled" },
        { start_time: "2026-12-04T15:00:00Z", status: "cancelled" },
      ],
      wonDeals: [{ closed_at: "2026-12-16T10:00:00Z" }],
    });

    expect(weekly).toEqual([
      { week_start: "2026-11-30", new_leads: 2, qualified_leads: 1, meetings_scheduled: 1, deals_won: 0 },
      { week_start: "2026-12-07", new_leads: 0, qualified_leads: 0, meetings_scheduled: 0, deals_won: 0 },
      { week_start: "2026-12-14", new_leads: 1, qualified_leads: 1, meetings_scheduled: 0, deals_won: 1 },
    ]);
  });

  it("limita o período máximo de consulta a 90 dias", () => {
    const clamped = clampPilotRange("2026-01-01T00:00:00.000Z", "2026-12-14T00:00:00.000Z");
    const diffDays = (Date.parse(clamped.endIso) - Date.parse(clamped.startIso)) / 86_400_000;
    expect(diffDays).toBe(90);
  });

  it("isola estritamente ws-a vs ws-b na chamada RPC get_pilot_kpis", async () => {
    rpcMock.mockImplementation(async (_fn: string, params: Record<string, unknown>) => {
      if (params.p_workspace_id === "ws-a") {
        return {
          data: {
            period_start: params.p_start,
            period_end: params.p_end,
            first_response: { bot_median_sec: 5, bot_p90_sec: 10, bot_samples: 8, human_median_sec: 120, human_p90_sec: 300, human_samples: 4 },
            leads: { new_leads: 20, qualified_leads: 10, qualification_rate_pct: 50 },
            meetings: { scheduled: 6, completed: 5, no_show: 1, cancelled: 0, completion_rate_pct: 83.3, no_show_rate_pct: 16.7 },
            funnel: { total_deals: 12, open_count: 8, won_count: 3, lost_count: 1, won_value: 90000, conversion_rate_pct: 25, by_stage: [] },
            agents_performance: [],
            ai_activity: { bot_messages: 40, handoffs: 5, proactive_sent: 2, token_cost_usd: 0.42 },
            weekly_evolution: [],
          },
          error: null,
        };
      }
      return {
        data: {
          period_start: params.p_start,
          period_end: params.p_end,
          first_response: { bot_median_sec: null, bot_p90_sec: null, bot_samples: 0, human_median_sec: null, human_p90_sec: null, human_samples: 0 },
          leads: { new_leads: 0, qualified_leads: 0, qualification_rate_pct: 0 },
          meetings: { scheduled: 0, completed: 0, no_show: 0, cancelled: 0, completion_rate_pct: 0, no_show_rate_pct: 0 },
          funnel: { total_deals: 0, open_count: 0, won_count: 0, lost_count: 0, won_value: 0, conversion_rate_pct: 0, by_stage: [] },
          agents_performance: [],
          ai_activity: { bot_messages: 0, handoffs: 0, proactive_sent: 0, token_cost_usd: 0 },
          weekly_evolution: [],
        },
        error: null,
      };
    });

    const [resA, resB] = await Promise.all([
      loadPilotKpis({
        workspaceId: "ws-a",
        startIso: "2026-11-14T00:00:00.000Z",
        endIso: "2026-12-14T00:00:00.000Z",
        channel: "whatsapp",
      }),
      loadPilotKpis({
        workspaceId: "ws-b",
        startIso: "2026-11-14T00:00:00.000Z",
        endIso: "2026-12-14T00:00:00.000Z",
        channel: "whatsapp",
      }),
    ]);

    expect(resA.source).toBe("rpc");
    expect(resA.kpis.leads.new_leads).toBe(20);
    expect(resB.kpis.leads.new_leads).toBe(0);
    expect(rpcMock).toHaveBeenCalledWith(
      "get_pilot_kpis",
      expect.objectContaining({ p_workspace_id: "ws-a", p_channel: "whatsapp" }),
    );
    expect(rpcMock).toHaveBeenCalledWith(
      "get_pilot_kpis",
      expect.objectContaining({ p_workspace_id: "ws-b", p_channel: "whatsapp" }),
    );
  });
});
