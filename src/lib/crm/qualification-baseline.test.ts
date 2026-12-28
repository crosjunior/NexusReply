import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("../supabase/admin", () => ({
  admin: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            order: () => ({
              limit: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      }),
    }),
  }),
}));

vi.mock("../knowledge/search", () => ({
  searchKnowledge: vi.fn(async () => []),
  listKnowledgeImages: vi.fn(async () => []),
}));

vi.mock("../calendar/service", () => ({
  getConnectedCalendarInfo: vi.fn(async () => null),
  getNextAvailableSlots: vi.fn(async () => []),
}));

import { DEFAULT_RULES, DEFAULT_WEIGHTS, scoreLead, type LeadFeatures } from "./lead-scoring";
import { buildAgentPrompt, type AgentRow } from "../ai/agent-service";

describe("P7 caracterização pré-mudança", () => {
  it("mantém a fórmula e os resultados exatos de scoreLead() inalterados", () => {
    const sample: LeadFeatures = {
      channel: "whatsapp",
      lead_source: "Site",
      interest: "Locação comercial",
      tags: ["quente"],
      has_email: true,
      has_phone: true,
      has_company: true,
      open_deals: 1,
      max_deal_value: 15000,
      messages_in: 8,
      days_since_interaction: 1,
      open_tickets: 0,
    };

    const result = scoreLead(sample, DEFAULT_RULES, DEFAULT_WEIGHTS);
    expect(result.priority).toBe(100);
    expect(result.dimensions).toEqual({
      propensity: 100,
      value: 100,
      urgency: 100,
      fit: 100,
    });
    expect(result.confidence).toBe("alta");
    expect(result.missing).toEqual([]);
    expect(result.reasons.length).toBeGreaterThanOrEqual(8);
  });

  it("não altera o prompt de buildAgentPrompt quando qualification_v2 está desligada", async () => {
    const agent: AgentRow = {
      id: "agent-1",
      workspace_id: "ws-1",
      name: "Assistente Comercial",
      role: "Atendente Consultivo",
      target_audience: "Interessados",
      tone_of_voice: "Objetivo e cordial",
      primary_objective: "qualify",
      objective_description: "Entender a necessidade do contato.",
      instructions: "Responda com clareza.",
      knowledge_base_ids: [],
      channels: ["whatsapp"],
      calendar_connection_id: null,
      guardrails: {},
      status: "active",
      created_at: "2026-01-01T00:00:00Z",
    };

    const prompt = await buildAgentPrompt(agent, "Olá, quero informações", {
      contactName: "Maria",
      hasHistory: false,
    });

    expect(prompt).toContain("Você é Assistente Comercial");
    expect(prompt).not.toContain("[[QUALIFY:");
    expect(prompt).not.toContain("[QUALIFICAÇÃO ESTRUTURADA]");
  });
});
