import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFrom = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({ from: mockFrom }),
}));

import { GET } from "./route";

function makeCountChain(result: { count?: number | null; error?: unknown }) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    lte: () => Promise.resolve(result),
    then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return chain;
}

function makeHeartbeatChain(result: { data?: { worker_id: string; last_tick_at: string } | null; error?: unknown }) {
  const chain = {
    select: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: () => Promise.resolve(result),
  };
  return chain;
}

describe("GET /api/health (caracterização + heartbeat P17)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.WORKER_HEARTBEAT_STALE_SECONDS;
  });

  it("retorna 200 com { ok: true, db_ms, jobs_due, webhook_failed }", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "jobs") return makeCountChain({ count: 3, error: null });
      if (table === "webhook_events") return makeCountChain({ count: 1, error: null });
      if (table === "worker_heartbeats") return makeHeartbeatChain({ data: null, error: { message: "relation does not exist" } });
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
      if (table === "jobs") return makeCountChain({ count: null, error: new Error("connection refused") });
      return makeCountChain({ count: 0, error: null });
    });

    const res = await GET();
    const json = await res.json();

    expect(res.status).toBe(503);
    expect(json).toEqual({
      ok: false,
      error: "connection refused",
    });
  });

  it("retorna worker_ok=true quando heartbeat é recente", async () => {
    const recentIso = new Date(Date.now() - 15_000).toISOString();
    mockFrom.mockImplementation((table: string) => {
      if (table === "jobs") return makeCountChain({ count: 0, error: null });
      if (table === "webhook_events") return makeCountChain({ count: 0, error: null });
      if (table === "worker_heartbeats") {
        return makeHeartbeatChain({ data: { worker_id: "worker-1", last_tick_at: recentIso }, error: null });
      }
      throw new Error(`Tabela inesperada: ${table}`);
    });

    const res = await GET();
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.worker_ok).toBe(true);
    expect(json.worker_last_tick_at).toBe(recentIso);
    expect(json.worker_age_s).toBeGreaterThanOrEqual(14);
    expect(json.worker_age_s).toBeLessThanOrEqual(20);
  });

  it("retorna worker_ok=false quando heartbeat está velho (mantendo ok=true e 200)", async () => {
    process.env.WORKER_HEARTBEAT_STALE_SECONDS = "60";
    const oldIso = new Date(Date.now() - 300_000).toISOString();
    mockFrom.mockImplementation((table: string) => {
      if (table === "jobs") return makeCountChain({ count: 2, error: null });
      if (table === "webhook_events") return makeCountChain({ count: 0, error: null });
      if (table === "worker_heartbeats") {
        return makeHeartbeatChain({ data: { worker_id: "worker-1", last_tick_at: oldIso }, error: null });
      }
      throw new Error(`Tabela inesperada: ${table}`);
    });

    const res = await GET();
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.worker_ok).toBe(false);
    expect(json.worker_last_tick_at).toBe(oldIso);
    expect(json.worker_age_s).toBeGreaterThanOrEqual(299);
  });

  it("retorna worker_ok=null quando tabela worker_heartbeats está ausente", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "jobs") return makeCountChain({ count: 0, error: null });
      if (table === "webhook_events") return makeCountChain({ count: 0, error: null });
      if (table === "worker_heartbeats") {
        return makeHeartbeatChain({
          data: null,
          error: { code: "42P01", message: 'relation "public.worker_heartbeats" does not exist' },
        });
      }
      throw new Error(`Tabela inesperada: ${table}`);
    });

    const res = await GET();
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.worker_ok).toBeNull();
    expect(json.worker_last_tick_at).toBeNull();
    expect(json.worker_age_s).toBeNull();
  });

  it("retorna worker_ok=null quando consulta de heartbeat lança exceção", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "jobs") return makeCountChain({ count: 0, error: null });
      if (table === "webhook_events") return makeCountChain({ count: 0, error: null });
      if (table === "worker_heartbeats") {
        throw new Error("timeout reading heartbeat");
      }
      throw new Error(`Tabela inesperada: ${table}`);
    });

    const res = await GET();
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.worker_ok).toBeNull();
    expect(json.worker_last_tick_at).toBeNull();
    expect(json.worker_age_s).toBeNull();
  });
});
