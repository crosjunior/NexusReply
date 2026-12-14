import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFrom = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({ from: mockFrom }),
}));

import { GET } from "./route";

function makeChain(result: { count?: number | null; error?: unknown }) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    lte: () => Promise.resolve(result),
    then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

describe("GET /api/health (caracterização)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("retorna 200 com { ok: true, db_ms, jobs_due, webhook_failed }", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "jobs") return makeChain({ count: 3, error: null });
      if (table === "webhook_events") return makeChain({ count: 1, error: null });
      throw new Error(`Tabela inesperada: ${table}`);
    });

    const res = await GET();
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toMatchObject({
      ok: true,
      jobs_due: 3,
      webhook_failed: 1,
    });
    expect(typeof json.db_ms).toBe("number");
    expect(json.db_ms).toBeGreaterThanOrEqual(0);
  });

  it("retorna 503 com { ok: false, error } quando a consulta ao banco falha", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "jobs") return makeChain({ count: null, error: new Error("connection refused") });
      return makeChain({ count: 0, error: null });
    });

    const res = await GET();
    const json = await res.json();

    expect(res.status).toBe(503);
    expect(json).toEqual({
      ok: false,
      error: "connection refused",
    });
  });
});
