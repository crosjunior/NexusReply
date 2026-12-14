import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockFrom = vi.fn();
const mockRpc = vi.fn();
const mockEnsureCrmDefaults = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: (...args: unknown[]) => mockFrom(...args),
    rpc: (...args: unknown[]) => mockRpc(...args),
  }),
}));

vi.mock("./defaults", () => ({
  ensureCrmDefaults: (...args: unknown[]) => mockEnsureCrmDefaults(...args),
}));

import { ensureAutoDealForContact } from "./auto-deal";
import { runAutomations } from "./automation-runner";

interface FakeDeal {
  id: string;
  workspace_id: string;
  pipeline_id: string;
  stage_id: string;
  contact_id: string | null;
  conversation_id?: string | null;
  source?: string | null;
  status: "open" | "won" | "lost";
  deleted_at: string | null;
  title: string;
}

function setupMemoryDb(opts?: {
  initialDeals?: FakeDeal[];
  pipelines?: { id: string; workspace_id: string; is_default: boolean; position: number; archived: boolean }[];
  stages?: { id: string; workspace_id: string; pipeline_id: string; position: number }[];
  automations?: {
    id: string;
    workspace_id: string;
    name: string;
    trigger_type: string;
    conditions: unknown[];
    actions: unknown[];
    status: string;
    run_count: number;
  }[];
  throwOnDeals?: boolean;
}) {
  const deals: FakeDeal[] = [...(opts?.initialDeals ?? [])];
  const history: Record<string, unknown>[] = [];
  const convUpdates: { id: string; patch: Record<string, unknown> }[] = [];
  const activeLocks = new Set<string>();

  const pipelines = opts?.pipelines ?? [
    { id: "pipe-ws-a", workspace_id: "ws-a", is_default: true, position: 0, archived: false },
    { id: "pipe-ws-b", workspace_id: "ws-b", is_default: true, position: 0, archived: false },
  ];
  const stages = opts?.stages ?? [
    { id: "st-a-1", workspace_id: "ws-a", pipeline_id: "pipe-ws-a", position: 0 },
    { id: "st-a-2", workspace_id: "ws-a", pipeline_id: "pipe-ws-a", position: 1 },
    { id: "st-b-1", workspace_id: "ws-b", pipeline_id: "pipe-ws-b", position: 0 },
  ];

  mockRpc.mockImplementation(async (fn: string, params: { lock_key: string }) => {
    if (fn === "acquire_lock") {
      if (activeLocks.has(params.lock_key)) return { data: false, error: null };
      activeLocks.add(params.lock_key);
      return { data: true, error: null };
    }
    if (fn === "release_lock") {
      activeLocks.delete(params.lock_key);
      return { data: null, error: null };
    }
    return { data: null, error: null };
  });

  mockFrom.mockImplementation((table: string) => {
    if (table === "deals") {
      if (opts?.throwOnDeals) {
        throw new Error("DB failure on deals");
      }
      const filters: Record<string, unknown> = {};
      let deletedNull = false;
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters[col] = val;
          return chain;
        },
        is: (col: string, val: unknown) => {
          if (col === "deleted_at" && val === null) deletedNull = true;
          return chain;
        },
        limit: () => chain,
        maybeSingle: async () => {
          const found = deals.find(
            (d) =>
              (!filters.workspace_id || d.workspace_id === filters.workspace_id) &&
              (!filters.contact_id || d.contact_id === filters.contact_id) &&
              (!filters.status || d.status === filters.status) &&
              (!deletedNull || d.deleted_at === null),
          );
          return { data: found ?? null, error: null };
        },
        insert: (row: Omit<FakeDeal, "id" | "deleted_at" | "status"> & { status?: "open" }) => {
          const newDeal: FakeDeal = {
            id: `deal-${deals.length + 1}`,
            deleted_at: null,
            status: row.status ?? "open",
            ...row,
          };
          deals.push(newDeal);
          return {
            select: () => ({
              single: async () => ({ data: newDeal, error: null }),
            }),
          };
        },
      };
      return chain;
    }

    if (table === "pipelines") {
      const filters: Record<string, unknown> = {};
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters[col] = val;
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => {
          const list = pipelines
            .filter(
              (p) =>
                (!filters.id || p.id === filters.id) &&
                (!filters.workspace_id || p.workspace_id === filters.workspace_id) &&
                (filters.archived === undefined || p.archived === filters.archived),
            )
            .sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.position - b.position);
          const pick = list[0];
          if (!pick) return { data: null, error: null };
          return {
            data: {
              ...pick,
              pipeline_stages: stages.filter((s) => s.pipeline_id === pick.id),
            },
            error: null,
          };
        },
      };
      return chain;
    }

    if (table === "pipeline_stages") {
      const filters: Record<string, unknown> = {};
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters[col] = val;
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        maybeSingle: async () => {
          const list = stages
            .filter(
              (s) =>
                (!filters.pipeline_id || s.pipeline_id === filters.pipeline_id) &&
                (!filters.workspace_id || s.workspace_id === filters.workspace_id),
            )
            .sort((a, b) => a.position - b.position);
          return { data: list[0] ?? null, error: null };
        },
      };
      return chain;
    }

    if (table === "deal_stage_history") {
      return {
        insert: async (row: Record<string, unknown>) => {
          history.push(row);
          return { error: null };
        },
      };
    }

    if (table === "conversations") {
      return {
        update: (patch: Record<string, unknown>) => ({
          eq: (_c1: string, id: string) => ({
            eq: async () => {
              convUpdates.push({ id, patch });
              return { error: null };
            },
          }),
        }),
      };
    }

    if (table === "automations") {
      const filters: Record<string, unknown> = {};
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters[col] = val;
          return chain;
        },
        update: () => ({ eq: async () => ({ error: null }) }),
        then: (resolve: (v: unknown) => unknown) => {
          const rows = (opts?.automations ?? []).filter(
            (a) =>
              a.workspace_id === filters.workspace_id &&
              a.trigger_type === filters.trigger_type &&
              a.status === filters.status,
          );
          return Promise.resolve({ data: rows, error: null }).then(resolve);
        },
      };
      return chain;
    }

    if (table === "automation_runs") {
      return {
        insert: async () => ({ error: null }),
      };
    }

    return {
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
    };
  });

  return { deals, history, convUpdates, activeLocks };
}

describe("ensureAutoDealForContact & idempotência P2", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("chave desligada não cria card e não consulta banco", async () => {
    const db = setupMemoryDb();
    const res = await ensureAutoDealForContact({
      workspaceId: "ws-a",
      contactId: "c1",
      conversationId: "conv-1",
      channel: "whatsapp",
      area: "commercial",
      contactName: "Ana",
      settings: {},
    });

    expect(res).toEqual({ created: false, reason: "feature_disabled" });
    expect(db.deals).toHaveLength(0);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("chave ligada cria 1 card na 1ª etapa do funil com source e vincula conversa", async () => {
    const db = setupMemoryDb();
    const res = await ensureAutoDealForContact({
      workspaceId: "ws-a",
      contactId: "c1",
      conversationId: "conv-1",
      channel: "whatsapp",
      area: "commercial",
      contactName: "Ana Paula",
      settings: { features: { auto_deal_from_conversation: true } },
    });

    expect(res.created).toBe(true);
    expect(db.deals).toHaveLength(1);
    expect(db.deals[0]).toMatchObject({
      workspace_id: "ws-a",
      pipeline_id: "pipe-ws-a",
      stage_id: "st-a-1",
      contact_id: "c1",
      conversation_id: "conv-1",
      source: "whatsapp",
      status: "open",
      title: "Ana Paula (WhatsApp)",
    });
    expect(db.history).toHaveLength(1);
    expect(db.convUpdates).toEqual([{ id: "conv-1", patch: { deal_id: "deal-1" } }]);
    expect(db.activeLocks.size).toBe(0);
  });

  it("segunda mensagem do mesmo contato não duplica card", async () => {
    const db = setupMemoryDb();
    const settings = { features: { auto_deal_from_conversation: true } };

    const first = await ensureAutoDealForContact({
      workspaceId: "ws-a",
      contactId: "c1",
      conversationId: "conv-1",
      channel: "whatsapp",
      area: "commercial",
      contactName: "Ana",
      settings,
    });
    const second = await ensureAutoDealForContact({
      workspaceId: "ws-a",
      contactId: "c1",
      conversationId: "conv-1",
      channel: "whatsapp",
      area: "commercial",
      contactName: "Ana",
      settings,
    });

    expect(first.created).toBe(true);
    expect(second).toEqual({ created: false, dealId: "deal-1", reason: "already_exists" });
    expect(db.deals).toHaveLength(1);
  });

  it("automação create_deal pré-existente + ensureAutoDealForContact resultam em 1 único card", async () => {
    const db = setupMemoryDb({
      automations: [
        {
          id: "auto-1",
          workspace_id: "ws-a",
          name: "Cria card ao cadastrar",
          trigger_type: "contact_created",
          conditions: [],
          actions: [{ type: "create_deal", params: { title: "Lead {{name}}" } }],
          status: "active",
          run_count: 0,
        },
      ],
    });

    await runAutomations("ws-a", "contact_created", { id: "c1", name: "Bruno" }, { entityType: "contact", entityId: "c1" });
    expect(db.deals).toHaveLength(1);

    const res = await ensureAutoDealForContact({
      workspaceId: "ws-a",
      contactId: "c1",
      conversationId: "conv-1",
      channel: "instagram",
      area: "commercial",
      contactName: "Bruno",
      settings: { features: { auto_deal_from_conversation: true } },
    });

    expect(res.created).toBe(false);
    expect(res.reason).toBe("already_exists");
    expect(db.deals).toHaveLength(1);

    // Chamar create_deal de automação novamente também não duplica para o mesmo contato
    await runAutomations("ws-a", "contact_created", { id: "c1", name: "Bruno" }, { entityType: "contact", entityId: "c1" });
    expect(db.deals).toHaveLength(1);
  });

  it("filtra por área configurada (relationship não cria por padrão, mas cria se configurado)", async () => {
    const db = setupMemoryDb();
    const denied = await ensureAutoDealForContact({
      workspaceId: "ws-a",
      contactId: "c1",
      channel: "whatsapp",
      area: "relationship",
      settings: { features: { auto_deal_from_conversation: true } },
    });
    expect(denied).toEqual({ created: false, reason: "area_filtered" });
    expect(db.deals).toHaveLength(0);

    const allowed = await ensureAutoDealForContact({
      workspaceId: "ws-a",
      contactId: "c1",
      channel: "whatsapp",
      area: "relationship",
      settings: {
        features: { auto_deal_from_conversation: true },
        feature_config: { auto_deal_areas: ["commercial", "relationship"] },
      },
    });
    expect(allowed.created).toBe(true);
    expect(db.deals).toHaveLength(1);
  });

  it("falha de banco fica isolada em try/catch e não lança exceção", async () => {
    setupMemoryDb({ throwOnDeals: true });
    const res = await ensureAutoDealForContact({
      workspaceId: "ws-a",
      contactId: "c1",
      channel: "whatsapp",
      area: "commercial",
      settings: { features: { auto_deal_from_conversation: true } },
    });
    expect(res).toEqual({ created: false, reason: "error" });
  });

  it("isola workspaces ws-a e ws-b (funil de outro workspace nunca vaza)", async () => {
    const db = setupMemoryDb();

    const resA = await ensureAutoDealForContact({
      workspaceId: "ws-a",
      contactId: "c-a",
      channel: "instagram",
      area: "commercial",
      contactName: "Lead A",
      settings: {
        features: { auto_deal_from_conversation: true },
        feature_config: { auto_deal_pipeline_id: "pipe-ws-b" }, // tentativa de apontar funil de outro workspace
      },
    });
    expect(resA.created).toBe(true);
    // Caiu para o funil padrão do próprio ws-a, nunca usou pipe-ws-b
    expect(db.deals[0].pipeline_id).toBe("pipe-ws-a");

    // ws-b com chave desligada não cria nada
    const resB = await ensureAutoDealForContact({
      workspaceId: "ws-b",
      contactId: "c-b",
      channel: "whatsapp",
      area: "commercial",
      settings: {},
    });
    expect(resB).toEqual({ created: false, reason: "feature_disabled" });
    expect(db.deals).toHaveLength(1);
  });
});
