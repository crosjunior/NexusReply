import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockFrom = vi.fn();
const mockEnsureLeadScoringModel = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: (...args: unknown[]) => mockFrom(...args),
  }),
}));

vi.mock("./defaults", () => ({
  ensureLeadScoringModel: (...args: unknown[]) => mockEnsureLeadScoringModel(...args),
}));

import { DEFAULT_RULES, DEFAULT_WEIGHTS } from "./lead-scoring";
import { clearActiveScoringModelCache, refreshContactLeadScore } from "./lead-scoring-realtime";

interface MockOpts {
  latestScoreRow?: { id: string; scored_at: string } | null;
  throwOnContact?: boolean;
}

function setupSupabaseMock(opts: MockOpts = {}) {
  const queries: { table: string; op: string; eqs: [string, unknown][] }[] = [];
  const contactUpdates: unknown[] = [];
  const leadScoreInserts: unknown[] = [];
  const leadScoreUpdates: unknown[] = [];

  mockFrom.mockImplementation((table: string) => {
    const eqs: [string, unknown][] = [];
    const entry = { table, op: "select", eqs };
    queries.push(entry);

    let isHeadCount = false;
    let isUpdate = false;
    let updatePayload: unknown = null;

    const builder: Record<string, unknown> = {
      select: (_cols?: string, selOpts?: { count?: string; head?: boolean }) => {
        if (selOpts?.head) isHeadCount = true;
        return builder;
      },
      eq: (col: string, val: unknown) => {
        eqs.push([col, val]);
        return builder;
      },
      is: () => builder,
      in: () => builder,
      order: () => builder,
      limit: () => {
        if (table === "lead_scores") {
          return Promise.resolve({
            data: opts.latestScoreRow ? [opts.latestScoreRow] : [],
            error: null,
          });
        }
        return builder;
      },
      maybeSingle: () => {
        if (table === "lead_scoring_models") {
          return Promise.resolve({
            data: {
              id: "model-1",
              version: 2,
              rules: DEFAULT_RULES,
              weights: DEFAULT_WEIGHTS,
              prohibited_fields: [],
            },
            error: null,
          });
        }
        if (table === "contacts") {
          if (opts.throwOnContact) {
            return Promise.reject(new Error("db failure"));
          }
          return Promise.resolve({
            data: {
              id: "contact-1",
              name: "Carlos Lead",
              username: null,
              phone_number: "5511999998888",
              email: "carlos@exemplo.com",
              channel: "whatsapp",
              lead_source: "whatsapp",
              interest: "Locação quiosque",
              tags: [],
              company_id: "comp-1",
              job_title: "Diretor",
              lifecycle_stage: "lead",
              consent_marketing: true,
              last_interaction_at: new Date().toISOString(),
              created_at: new Date().toISOString(),
              score_details: null,
            },
            error: null,
          });
        }
        if (table === "companies") {
          return Promise.resolve({
            data: { segment: "Varejo", size: "media" },
            error: null,
          });
        }
        return Promise.resolve({ data: null, error: null });
      },
      update: (payload: unknown) => {
        entry.op = "update";
        isUpdate = true;
        updatePayload = payload;
        if (table === "contacts") contactUpdates.push(payload);
        if (table === "lead_scores") leadScoreUpdates.push(payload);
        return builder;
      },
      insert: (payload: unknown) => {
        entry.op = "insert";
        if (table === "lead_scores") leadScoreInserts.push(payload);
        return Promise.resolve({ data: null, error: null });
      },
      then: (resolve: (val: unknown) => unknown) => {
        if (isUpdate) {
          return Promise.resolve({ data: null, error: null }).then(resolve);
        }
        if (table === "deals") {
          return Promise.resolve({
            data: [{ value: 15000, status: "open" }],
            error: null,
          }).then(resolve);
        }
        if (table === "tickets") {
          return Promise.resolve({ data: [], error: null }).then(resolve);
        }
        if (table === "conversations") {
          return Promise.resolve({ data: [{ id: "conv-1" }], error: null }).then(resolve);
        }
        if (table === "messages" && isHeadCount) {
          return Promise.resolve({ count: 7, error: null }).then(resolve);
        }
        return Promise.resolve({ data: [], error: null, payload: updatePayload }).then(resolve);
      },
    };
    return builder;
  });

  return { queries, contactUpdates, leadScoreInserts, leadScoreUpdates };
}

describe("refreshContactLeadScore (realtime multi-empresa)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearActiveScoringModelCache();
  });

  it("calcula score > 0 para contato WhatsApp com negócio aberto, atualiza contacts e insere em lead_scores com workspace_id", async () => {
    const { queries, contactUpdates, leadScoreInserts, leadScoreUpdates } = setupSupabaseMock();

    const res = await refreshContactLeadScore("ws-alpha", "contact-1");

    expect(res.scored).toBe(true);
    expect(res.priority).toBeGreaterThan(0);

    expect(contactUpdates).toHaveLength(1);
    expect(contactUpdates[0]).toMatchObject({
      score: res.priority,
      score_details: expect.objectContaining({
        model_version: 2,
      }),
    });

    expect(leadScoreInserts).toHaveLength(1);
    expect(leadScoreInserts[0]).toMatchObject({
      workspace_id: "ws-alpha",
      contact_id: "contact-1",
      model_id: "model-1",
      priority_score: res.priority,
      rank: null,
    });
    expect(leadScoreUpdates).toHaveLength(0);

    for (const q of queries) {
      if (q.table !== "messages" && q.op !== "insert") {
        expect(q.eqs.some(([col, val]) => col === "workspace_id" && val === "ws-alpha")).toBe(true);
      }
    }
  });

  it("reaproveita registro recente (< 10 min) fazendo update em vez de insert em lead_scores", async () => {
    const recentIso = new Date(Date.now() - 2 * 60_000).toISOString();
    const { leadScoreInserts, leadScoreUpdates } = setupSupabaseMock({
      latestScoreRow: { id: "ls-recent-1", scored_at: recentIso },
    });

    const res = await refreshContactLeadScore("ws-beta", "contact-1");

    expect(res.scored).toBe(true);
    expect(leadScoreInserts).toHaveLength(0);
    expect(leadScoreUpdates).toHaveLength(1);
    expect(leadScoreUpdates[0]).toMatchObject({
      priority_score: res.priority,
      model_id: "model-1",
    });
  });

  it("isola falhas do banco e retorna { scored: false } sem propagar exceção", async () => {
    setupSupabaseMock({ throwOnContact: true });

    const res = await refreshContactLeadScore("ws-err", "contact-1");
    expect(res).toEqual({ scored: false });
  });
});
