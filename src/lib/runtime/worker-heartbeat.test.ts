import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockHeartbeatUpsert = vi.fn();
const mockClaimJobs = vi.fn();

vi.mock("./jobs", () => ({
  claimJobs: (...args: unknown[]) => mockClaimJobs(...args),
  completeJob: vi.fn(),
  failJob: vi.fn(),
}));

vi.mock("./process-event", () => ({
  processStoredEvent: vi.fn(),
}));

vi.mock("../instagram/api", () => ({
  refreshToken: vi.fn(),
}));

vi.mock("../crm/sla-monitor", () => ({
  checkAllSlas: vi.fn().mockResolvedValue({ checked: 0 }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: (table: string) => {
      if (table === "webhook_events" || table === "ig_accounts") {
        const empty = {
          select: () => empty,
          or: () => empty,
          eq: () => empty,
          lt: () => empty,
          limit: () => Promise.resolve({ data: [], error: null }),
        };
        return empty;
      }
      if (table === "knowledge_bases") {
        const kb = {
          delete: () => kb,
          lt: () => kb,
          select: () => Promise.resolve({ data: [], error: null }),
        };
        return kb;
      }
      if (table === "worker_heartbeats") {
        return {
          upsert: (...args: unknown[]) => mockHeartbeatUpsert(...args),
        };
      }
      throw new Error(`Tabela inesperada: ${table}`);
    },
    storage: { from: () => ({ list: vi.fn().mockResolvedValue({ data: [] }), remove: vi.fn() }) },
  }),
}));

import { tick } from "./worker";

describe("worker tick heartbeat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClaimJobs.mockResolvedValue([]);
    mockHeartbeatUpsert.mockResolvedValue({ error: null });
  });

  it("registra heartbeat com workerId explícito no final de tick()", async () => {
    const res = await tick(5000, { workerId: "cron" });
    expect(res.processed).toBe(0);
    expect(mockHeartbeatUpsert).toHaveBeenCalledTimes(1);
    const [row, opts] = mockHeartbeatUpsert.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>];
    expect(row.worker_id).toBe("cron");
    expect(row.last_processed).toBe(0);
    expect(opts).toEqual({ onConflict: "worker_id" });
  });

  it("não derruba tick() se o upsert de heartbeat lançar exceção", async () => {
    mockHeartbeatUpsert.mockRejectedValueOnce(new Error("table missing"));
    const res = await tick(5000, { workerId: "worker-test" });
    expect(res.processed).toBe(0);
  });
});
