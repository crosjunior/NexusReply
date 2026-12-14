import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const insertedDispatches: Record<string, unknown>[] = [];

vi.mock("../supabase/admin", () => ({
  admin: () => ({
    rpc: async () => ({ data: true, error: null }),
    from: (table: string) => {
      if (table === "workspaces") {
        return {
          select: () => ({
            limit: async () => ({
              data: [
                {
                  id: "ws-a",
                  timezone: "America/Sao_Paulo",
                  settings: {
                    features: { proactive_agents: true },
                    feature_config: { proactive_dry_run: true, proactive_enforce_allowlist: true },
                  },
                },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === "proactive_rules") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                limit: async () => ({
                  data: [
                    {
                      id: "rule-1",
                      workspace_id: "ws-a",
                      agent_id: null,
                      rule_type: "follow_up",
                      name: "Follow-up 24h",
                      trigger_hours: 24,
                      max_attempts: 2,
                      objective: "Retomar conversa",
                      template_name: null,
                      is_active: true,
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "proactive_allowlist") {
        return {
          select: () => ({
            eq: async () => ({
              data: [{ contact_id: "c-1", phone_or_handle: "5511999990000" }],
              error: null,
            }),
          }),
        };
      }
      if (table === "conversations") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  lte: () => ({
                    order: () => ({
                      limit: async () => ({
                        data: [
                          {
                            id: "conv-1",
                            workspace_id: "ws-a",
                            contact_id: "c-1",
                            status: "bot",
                            channel: "whatsapp",
                            last_message_at: "2026-07-07T12:00:00.000Z",
                            bot_paused_until: null,
                          },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "contacts") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "c-1",
                    workspace_id: "ws-a",
                    name: "Lead Teste",
                    phone_number: "5511999990000",
                    opted_out_at: null,
                    last_interaction_at: "2026-07-07T12:00:00.000Z",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "proactive_dispatches") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                gte: async () => ({ count: 0, error: null }),
                in: async () => ({ count: 0, error: null }),
              }),
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
          insert: async (row: Record<string, unknown>) => {
            insertedDispatches.push(row);
            return { data: null, error: null };
          },
        };
      }
      return {
        select: () => ({
          eq: () => ({
            not: () => ({
              order: () => ({ limit: async () => ({ data: [], error: null }) }),
            }),
            order: () => ({ limit: async () => ({ data: [], error: null }) }),
          }),
        }),
      };
    },
  }),
}));

vi.mock("./ai", () => ({
  generateReply: vi.fn(async () => "Olá Lead Teste! Podemos retomar sua conversa?"),
}));

vi.mock("./effects", () => ({
  loadHistory: vi.fn(async () => []),
  recordOutbound: vi.fn(async () => {}),
}));

import {
  buildProactiveDedupeKey,
  isEligibleForProactive,
  isWithinAllowedHours,
  runProactiveAgents,
} from "./proactive";

describe("P9 agentes proativos — elegibilidade, salvaguardas e idempotência", () => {
  // Quarta-feira 14:00 BRT = 17:00 UTC (dentro do horário permitido 08:00..21:00)
  const allowedNow = new Date("2026-07-08T17:00:00.000Z");
  // Quarta-feira 22:30 BRT = 01:30 UTC do dia seguinte (dentro da janela de silêncio 21:00..08:00)
  const quietNow = new Date("2026-07-09T01:30:00.000Z");

  it("respeita horário permitido e janela de silêncio noturna em America/Sao_Paulo", () => {
    expect(isWithinAllowedHours(allowedNow, "21:00", "08:00", "America/Sao_Paulo")).toBe(true);
    expect(isWithinAllowedHours(quietNow, "21:00", "08:00", "America/Sao_Paulo")).toBe(false);
  });

  it("bloqueia opt-out LGPD, conversa em atendimento humano e bot pausado", () => {
    const base = {
      contact: { opted_out_at: null, last_interaction_at: "2026-07-07T12:00:00.000Z" },
      conversation: { status: "bot", bot_paused_until: null },
      attempts: 0,
      maxAttempts: 2,
      inAllowlist: true,
      enforceAllowlist: true,
      hourlyCount: 0,
      maxPerHour: 30,
      now: allowedNow,
    };

    expect(isEligibleForProactive(base).eligible).toBe(true);

    expect(
      isEligibleForProactive({ ...base, contact: { ...base.contact, opted_out_at: "2026-07-07T15:00:00.000Z" } }),
    ).toEqual({ eligible: false, reason: "opted_out" });

    expect(
      isEligibleForProactive({ ...base, conversation: { status: "human", bot_paused_until: null } }),
    ).toEqual({ eligible: false, reason: "conversation_not_bot" });

    expect(
      isEligibleForProactive({
        ...base,
        conversation: { status: "bot", bot_paused_until: new Date(allowedNow.getTime() + 3600_000).toISOString() },
      }),
    ).toEqual({ eligible: false, reason: "bot_paused" });
  });

  it("bloqueia contato fora da allowlist, acima do limite/hora, acima de maxAttempts ou que já respondeu", () => {
    const base = {
      contact: { opted_out_at: null, last_interaction_at: "2026-07-07T12:00:00.000Z" },
      conversation: { status: "bot", bot_paused_until: null },
      attempts: 0,
      maxAttempts: 2,
      inAllowlist: false,
      enforceAllowlist: true,
      hourlyCount: 0,
      maxPerHour: 30,
      now: allowedNow,
    };

    expect(isEligibleForProactive(base)).toEqual({ eligible: false, reason: "not_in_allowlist" });

    expect(isEligibleForProactive({ ...base, inAllowlist: true, hourlyCount: 30 })).toEqual({
      eligible: false,
      reason: "hourly_limit_reached",
    });

    expect(isEligibleForProactive({ ...base, inAllowlist: true, attempts: 2 })).toEqual({
      eligible: false,
      reason: "max_attempts_reached",
    });

    // Lead respondeu depois da elegibilidade -> cancela próximos disparos
    expect(
      isEligibleForProactive({
        ...base,
        inAllowlist: true,
        eligibleSince: "2026-07-07T10:00:00.000Z",
        contact: { opted_out_at: null, last_interaction_at: "2026-07-07T12:00:00.000Z" },
      }),
    ).toEqual({ eligible: false, reason: "contact_replied" });
  });

  it("gera dedupe_key determinístico e isolado por régua, contato e passo (ws-a vs ws-b)", () => {
    const k1 = buildProactiveDedupeKey("rule-ws-a", "contact-1", 1);
    const k1Dup = buildProactiveDedupeKey("rule-ws-a", "contact-1", 1);
    const k2 = buildProactiveDedupeKey("rule-ws-a", "contact-1", 2);
    const kWsB = buildProactiveDedupeKey("rule-ws-b", "contact-1", 1);

    expect(k1).toBe(k1Dup);
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(kWsB);
  });

  it("em modo simulação (dry_run=true padrão) grava relatório sem chamar envio real", async () => {
    insertedDispatches.length = 0;
    const sendSpy = vi.fn(async () => "mid-never-sent");

    const res = await runProactiveAgents({ now: allowedNow, sendTextFn: sendSpy });
    expect(res.dryRunCount).toBe(1);
    expect(res.sentCount).toBe(0);
    expect(sendSpy).not.toHaveBeenCalled();
    expect(insertedDispatches).toHaveLength(1);
    expect(insertedDispatches[0].status).toBe("dry_run");
  });
});
