import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  classificarMaturidadeOkr,
  escapeIlikePattern,
  mergeLeadTags,
  normalizeLeadEmail,
  OkrDiagnosticoPayloadSchema,
  verifyWebhookSecretHeader,
} from "./okr-diagnostico";

const mockRefreshScore = vi.fn().mockResolvedValue(undefined);
const mockRunAutomations = vi.fn().mockResolvedValue(undefined);
const mockEnsureCrmDefaults = vi.fn().mockResolvedValue(undefined);
const mockGetOkrWebhookConfig = vi.fn().mockResolvedValue({ defaultWorkspaceId: null });

type TableRow = Record<string, unknown>;

interface FakeDbState {
  workspaces: TableRow[];
  contacts: TableRow[];
  pipelines: TableRow[];
  pipeline_stages: TableRow[];
  deals: TableRow[];
  deal_stage_history: TableRow[];
}

let dbState: FakeDbState;
let idSeq = 0;

function nextId(prefix: string): string {
  idSeq += 1;
  return `${prefix}-${idSeq}`;
}

function ilikeMatch(value: unknown, pattern: string): boolean {
  if (typeof value !== "string") return false;
  let regexStr = "^";
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\\" && i + 1 < pattern.length) {
      regexStr += pattern[i + 1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      i += 1;
    } else if (ch === "%") {
      regexStr += ".*";
    } else if (ch === "_") {
      regexStr += ".";
    } else {
      regexStr += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  regexStr += "$";
  return new RegExp(regexStr, "i").test(value);
}

function createFakeDb() {
  return {
    from(table: keyof FakeDbState) {
      const filters: Array<(row: TableRow) => boolean> = [];
      let orderSpec: { col: string; ascending: boolean } | null = null;
      let limitNum: number | null = null;
      let op: "select" | "insert" | "update" = "select";
      let payload: TableRow | null = null;

      const runQuery = () => {
        const rows = dbState[table];
        if (op === "insert" && payload) {
          const newRow: TableRow = {
            id: payload.id ?? nextId(table),
            created_at: new Date().toISOString(),
            ...payload,
          };
          rows.push(newRow);
          return [newRow];
        }

        let matched = rows.filter((r) => filters.every((fn) => fn(r)));
        if (orderSpec) {
          const { col, ascending } = orderSpec;
          matched = [...matched].sort((a, b) => {
            const av = a[col];
            const bv = b[col];
            if (av === bv) return 0;
            if (av === undefined || av === null) return 1;
            if (bv === undefined || bv === null) return -1;
            if (typeof av === "boolean" && typeof bv === "boolean") {
              return ascending ? Number(av) - Number(bv) : Number(bv) - Number(av);
            }
            if (typeof av === "number" && typeof bv === "number") {
              return ascending ? av - bv : bv - av;
            }
            return ascending
              ? String(av).localeCompare(String(bv))
              : String(bv).localeCompare(String(av));
          });
        }

        if (op === "update" && payload) {
          for (const row of matched) {
            Object.assign(row, payload);
          }
        }

        return limitNum !== null ? matched.slice(0, limitNum) : matched;
      };

      const builder = {
        select() {
          return builder;
        },
        insert(row: TableRow) {
          op = "insert";
          payload = row;
          return builder;
        },
        update(patch: TableRow) {
          op = "update";
          payload = patch;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        is(col: string, val: unknown) {
          filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
          return builder;
        },
        ilike(col: string, pattern: string) {
          filters.push((r) => ilikeMatch(r[col], pattern));
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderSpec = { col, ascending: opts?.ascending !== false };
          return builder;
        },
        limit(n: number) {
          limitNum = n;
          return builder;
        },
        async maybeSingle() {
          const res = runQuery();
          return { data: res[0] ?? null, error: null };
        },
        async single() {
          const res = runQuery();
          return { data: res[0] ?? null, error: res[0] ? null : { message: "no rows" } };
        },
        then(resolve: (value: { data: TableRow[]; error: null }) => unknown) {
          return Promise.resolve({ data: runQuery(), error: null }).then(resolve);
        },
      };

      return builder;
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => createFakeDb(),
}));

vi.mock("@/lib/crm/lead-scoring-realtime", () => ({
  refreshContactLeadScore: (...args: unknown[]) => mockRefreshScore(...args),
}));

vi.mock("@/lib/crm/automation-runner", () => ({
  runAutomations: (...args: unknown[]) => mockRunAutomations(...args),
}));

vi.mock("@/lib/crm/defaults", () => ({
  ensureCrmDefaults: (...args: unknown[]) => mockEnsureCrmDefaults(...args),
}));

vi.mock("@/lib/platform/okr-webhook", () => ({
  getOkrWebhookConfig: (...args: unknown[]) => mockGetOkrWebhookConfig(...args),
}));

import { POST } from "@/app/api/webhooks/leads/okr-diagnostico/route";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const WS_ID_2 = "22222222-2222-4222-8222-222222222222";
const SECRET = "test-webhook-secret-123";

function makeRequest(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost:3000/api/webhooks/leads/okr-diagnostico", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("okr-diagnostico helpers", () => {
  it("classifica corretamente todas as faixas de maturityScore", () => {
    expect(classificarMaturidadeOkr(5)).toEqual({
      score_maturidade: 5,
      nivel_maturidade: "Figurativo",
      oferta_sugerida: "Consultoria / Estruturação de OKRs",
      prioridade: "media",
      tag: "okr-figurativo",
    });
    expect(classificarMaturidadeOkr(8).nivel_maturidade).toBe("Figurativo");
    expect(classificarMaturidadeOkr(9)).toEqual({
      score_maturidade: 9,
      nivel_maturidade: "Operacional",
      oferta_sugerida: "Mentoria / Workshop de Execução",
      prioridade: "alta",
      tag: "okr-operacional",
    });
    expect(classificarMaturidadeOkr(12).tag).toBe("okr-operacional");
    expect(classificarMaturidadeOkr(13)).toEqual({
      score_maturidade: 13,
      nivel_maturidade: "Estratégico",
      oferta_sugerida: "Demo Nexus Strategy",
      prioridade: "urgente",
      tag: "okr-estrategico",
    });
    expect(classificarMaturidadeOkr(15).prioridade).toBe("urgente");
  });

  it("rejeita scores fora do intervalo ou não inteiros", () => {
    expect(() => classificarMaturidadeOkr(4)).toThrow(RangeError);
    expect(() => classificarMaturidadeOkr(16)).toThrow(RangeError);
    expect(() => classificarMaturidadeOkr(10.5)).toThrow(RangeError);
  });

  it("valida payload Zod, normaliza e-mail e aplica origem padrão", () => {
    const parsed = OkrDiagnosticoPayloadSchema.parse({
      nome: "  Maria Silva  ",
      email: "  Maria.Silva@Empresa.COM.BR  ",
      empresa: "  ",
      maturityScore: "11",
    });

    expect(parsed.nome).toBe("Maria Silva");
    expect(parsed.email).toBe("maria.silva@empresa.com.br");
    expect(parsed.empresa).toBeNull();
    expect(parsed.tamanho).toBeNull();
    expect(parsed.maturityScore).toBe(11);
    expect(parsed.origem).toBe("lp-fechamento-okrs");
  });

  it("rejeita payloads inválidos no Zod", () => {
    expect(
      OkrDiagnosticoPayloadSchema.safeParse({
        nome: "",
        email: "maria@empresa.com",
        maturityScore: 10,
      }).success,
    ).toBe(false);
    expect(
      OkrDiagnosticoPayloadSchema.safeParse({
        nome: "Maria",
        email: "email-invalido",
        maturityScore: 10,
      }).success,
    ).toBe(false);
    expect(
      OkrDiagnosticoPayloadSchema.safeParse({
        nome: "Maria",
        email: "maria@empresa.com",
        maturityScore: "",
      }).success,
    ).toBe(false);
    expect(
      OkrDiagnosticoPayloadSchema.safeParse({
        nome: "Maria",
        email: "maria@empresa.com",
        maturityScore: 10.5,
      }).success,
    ).toBe(false);
    expect(
      OkrDiagnosticoPayloadSchema.safeParse({
        nome: "Maria",
        email: "maria@empresa.com",
        maturityScore: 4,
      }).success,
    ).toBe(false);
  });

  it("mescla tags sem apagar antigas e sem duplicar (case-insensitive)", () => {
    expect(mergeLeadTags(["vip", "OKR-Figurativo"], ["okr-figurativo", "okr-estrategico"])).toEqual([
      "vip",
      "OKR-Figurativo",
      "okr-estrategico",
    ]);
    expect(normalizeLeadEmail("  Joao_Silva@Acme.COM ")).toBe("joao_silva@acme.com");
    expect(escapeIlikePattern("joao_silva%1\\a@acme.com")).toBe("joao\\_silva\\%1\\\\a@acme.com");
  });

  it("valida segredo do webhook em tempo constante", () => {
    expect(verifyWebhookSecretHeader(SECRET, SECRET)).toBe(true);
    expect(verifyWebhookSecretHeader("errado", SECRET)).toBe(false);
    expect(verifyWebhookSecretHeader("", SECRET)).toBe(false);
    expect(verifyWebhookSecretHeader(SECRET, undefined)).toBe(false);
  });
});

describe("POST /api/webhooks/leads/okr-diagnostico", () => {
  const prevSecret = process.env.NEXUSCRM_WEBHOOK_SECRET;
  const prevWs = process.env.NEXUSCRM_OKR_WORKSPACE_ID;

  beforeEach(() => {
    process.env.NEXUSCRM_WEBHOOK_SECRET = SECRET;
    process.env.NEXUSCRM_OKR_WORKSPACE_ID = WS_ID;
    idSeq = 0;
    mockRefreshScore.mockClear();
    mockRunAutomations.mockClear();
    mockEnsureCrmDefaults.mockClear();
    mockGetOkrWebhookConfig.mockReset();
    mockGetOkrWebhookConfig.mockResolvedValue({ defaultWorkspaceId: null });

    dbState = {
      workspaces: [{ id: WS_ID, created_at: "2026-01-01T00:00:00.000Z" }],
      contacts: [],
      pipelines: [
        { id: "pipe-1", workspace_id: WS_ID, archived: false, is_default: true, position: 0 },
      ],
      pipeline_stages: [
        {
          id: "stage-won",
          workspace_id: WS_ID,
          pipeline_id: "pipe-1",
          position: 0,
          is_won: true,
          is_lost: false,
        },
        {
          id: "stage-1",
          workspace_id: WS_ID,
          pipeline_id: "pipe-1",
          position: 1,
          is_won: false,
          is_lost: false,
        },
      ],
      deals: [],
      deal_stage_history: [],
    };
  });

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.NEXUSCRM_WEBHOOK_SECRET;
    else process.env.NEXUSCRM_WEBHOOK_SECRET = prevSecret;
    if (prevWs === undefined) delete process.env.NEXUSCRM_OKR_WORKSPACE_ID;
    else process.env.NEXUSCRM_OKR_WORKSPACE_ID = prevWs;
  });

  it("retorna 401 quando x-webhook-secret está ausente, inválido ou env não configurada", async () => {
    const r1 = await POST(makeRequest({ nome: "Ana", email: "ana@a.com", maturityScore: 10 }));
    expect(r1.status).toBe(401);

    const r2 = await POST(
      makeRequest(
        { nome: "Ana", email: "ana@a.com", maturityScore: 10 },
        { "x-webhook-secret": "wrong" },
      ),
    );
    expect(r2.status).toBe(401);

    delete process.env.NEXUSCRM_WEBHOOK_SECRET;
    const r3 = await POST(
      makeRequest(
        { nome: "Ana", email: "ana@a.com", maturityScore: 10 },
        { "x-webhook-secret": SECRET },
      ),
    );
    expect(r3.status).toBe(401);
  });

  it("retorna 400 para JSON malformado ou payload inválido", async () => {
    const rBadJson = await POST(makeRequest("{json-quebrado", { "x-webhook-secret": SECRET }));
    expect(rBadJson.status).toBe(400);

    const rBadPayload = await POST(
      makeRequest({ nome: "Ana", email: "invalido", maturityScore: 20 }, { "x-webhook-secret": SECRET }),
    );
    expect(rBadPayload.status).toBe(400);
  });

  it("cria novo contato e encaixa na primeira etapa aberta do funil existente", async () => {
    const res = await POST(
      makeRequest(
        {
          nome: "Carlos Souza",
          email: "  Carlos_Souza@Empresa.com.BR ",
          empresa: "Empresa Alpha",
          tamanho: "20-50",
          maturityScore: 11,
        },
        { "x-webhook-secret": SECRET },
      ),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      status: "ok",
      lead_id: expect.any(String),
      is_new: true,
      classificacao: {
        score_maturidade: 11,
        nivel_maturidade: "Operacional",
        oferta_sugerida: "Mentoria / Workshop de Execução",
        prioridade: "alta",
        tag: "okr-operacional",
      },
    });

    expect(dbState.contacts).toHaveLength(1);
    expect(dbState.contacts[0]).toMatchObject({
      workspace_id: WS_ID,
      name: "Carlos Souza",
      email: "carlos_souza@empresa.com.br",
      company: "Empresa Alpha",
      tamanho_time: "20-50",
      lead_source: "lp-fechamento-okrs",
      score_maturidade: 11,
      nivel_maturidade: "Operacional",
      oferta_sugerida: "Mentoria / Workshop de Execução",
      prioridade: "alta",
      tags: ["okr-operacional"],
    });

    expect(dbState.deals).toHaveLength(1);
    expect(dbState.deals[0]).toMatchObject({
      workspace_id: WS_ID,
      pipeline_id: "pipe-1",
      stage_id: "stage-1",
      contact_id: json.lead_id,
      status: "open",
      source: "lp-fechamento-okrs",
    });
    expect(dbState.deal_stage_history).toHaveLength(1);
    expect(mockEnsureCrmDefaults).not.toHaveBeenCalled();
    expect(mockRefreshScore).toHaveBeenCalledWith(WS_ID, json.lead_id);
    expect(mockRunAutomations).toHaveBeenCalledTimes(1);
  });

  it("faz upsert por e-mail normalizado preservando tags antigas e atualizando o deal aberto", async () => {
    dbState.contacts.push({
      id: "lead-existing-1",
      workspace_id: WS_ID,
      name: "Carlos Old",
      email: "carlos_souza@empresa.com.br",
      company: "Empresa Antiga",
      tags: ["inbound-vip", "okr-figurativo"],
      fields: { utm_source: "google" },
      deleted_at: null,
      updated_at: "2026-01-01T00:00:00.000Z",
    });
    dbState.deals.push({
      id: "deal-existing-1",
      workspace_id: WS_ID,
      pipeline_id: "pipe-1",
      stage_id: "stage-1",
      contact_id: "lead-existing-1",
      status: "open",
      deleted_at: null,
      custom_fields: { origem_anterior: "site" },
      updated_at: "2026-01-01T00:00:00.000Z",
    });

    // Garante que '_' no e-mail é tratado literalmente e não casa com 'carlosXsouza@empresa.com.br'
    dbState.contacts.push({
      id: "lead-other",
      workspace_id: WS_ID,
      name: "Outro",
      email: "carlosXsouza@empresa.com.br",
      tags: [],
      fields: {},
      deleted_at: null,
    });

    const res = await POST(
      makeRequest(
        {
          nome: "Carlos Souza",
          email: "CARLOS_SOUZA@EMPRESA.COM.BR",
          maturityScore: 14,
          origem: "lp-fechamento-okrs",
        },
        { "x-webhook-secret": SECRET },
      ),
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      status: "ok",
      lead_id: "lead-existing-1",
      is_new: false,
      classificacao: {
        score_maturidade: 14,
        nivel_maturidade: "Estratégico",
        oferta_sugerida: "Demo Nexus Strategy",
        prioridade: "urgente",
        tag: "okr-estrategico",
      },
    });

    const updated = dbState.contacts.find((c) => c.id === "lead-existing-1")!;
    expect(updated.tags).toEqual(["inbound-vip", "okr-figurativo", "okr-estrategico"]);
    expect(updated.company).toBe("Empresa Antiga");
    expect(updated.updated_at).not.toBe("2026-01-01T00:00:00.000Z");
    expect((updated.fields as Record<string, unknown>).utm_source).toBe("google");

    expect(dbState.deals).toHaveLength(1);
    expect((dbState.deals[0].custom_fields as Record<string, unknown>).origem_anterior).toBe("site");
    expect((dbState.deals[0].custom_fields as Record<string, unknown>).okr_diagnostico).toBeTruthy();
    expect(mockRunAutomations).not.toHaveBeenCalled();
  });

  it("usa o workspace padrão do Admin Global quando múltiplos workspaces existem e nenhum é enviado", async () => {
    delete process.env.NEXUSCRM_OKR_WORKSPACE_ID;
    dbState.workspaces.push({ id: WS_ID_2, created_at: "2026-01-02T00:00:00.000Z" });
    dbState.pipelines.push({
      id: "pipe-2",
      workspace_id: WS_ID_2,
      archived: false,
      is_default: true,
      position: 0,
    });
    dbState.pipeline_stages.push({
      id: "stage-2",
      workspace_id: WS_ID_2,
      pipeline_id: "pipe-2",
      position: 0,
      is_won: false,
      is_lost: false,
    });
    mockGetOkrWebhookConfig.mockResolvedValue({ defaultWorkspaceId: WS_ID_2 });

    const res = await POST(
      makeRequest(
        {
          nome: "Joana Lima",
          email: "joana@grupo.com.br",
          maturityScore: 8,
        },
        { "x-webhook-secret": SECRET },
      ),
    );

    expect(res.status).toBe(200);
    expect(dbState.contacts[0].workspace_id).toBe(WS_ID_2);
    expect(dbState.deals[0]).toMatchObject({
      workspace_id: WS_ID_2,
      pipeline_id: "pipe-2",
      stage_id: "stage-2",
    });
  });

  it("permite sobrescrever o workspace padrão do Admin Global via payload ou header", async () => {
    delete process.env.NEXUSCRM_OKR_WORKSPACE_ID;
    dbState.workspaces.push({ id: WS_ID_2, created_at: "2026-01-02T00:00:00.000Z" });
    dbState.pipelines.push({
      id: "pipe-2",
      workspace_id: WS_ID_2,
      archived: false,
      is_default: true,
      position: 0,
    });
    dbState.pipeline_stages.push({
      id: "stage-2",
      workspace_id: WS_ID_2,
      pipeline_id: "pipe-2",
      position: 0,
      is_won: false,
      is_lost: false,
    });
    mockGetOkrWebhookConfig.mockResolvedValue({ defaultWorkspaceId: WS_ID });

    const resPayload = await POST(
      makeRequest(
        {
          nome: "Lead Payload",
          email: "payload@grupo.com.br",
          maturityScore: 10,
          workspace_id: WS_ID_2,
        },
        { "x-webhook-secret": SECRET },
      ),
    );
    expect(resPayload.status).toBe(200);
    expect(dbState.contacts[0].workspace_id).toBe(WS_ID_2);
    expect(dbState.deals[0].pipeline_id).toBe("pipe-2");

    const resHeader = await POST(
      makeRequest(
        {
          nome: "Lead Header",
          email: "header@grupo.com.br",
          maturityScore: 13,
        },
        { "x-webhook-secret": SECRET, "x-workspace-id": WS_ID_2 },
      ),
    );
    expect(resHeader.status).toBe(200);
    expect(dbState.contacts[1].workspace_id).toBe(WS_ID_2);
    expect(dbState.deals[1].pipeline_id).toBe("pipe-2");
  });

  it("retorna 400 quando existem múltiplos workspaces sem padrão no Admin Global, sem env e sem workspace_id", async () => {
    delete process.env.NEXUSCRM_OKR_WORKSPACE_ID;
    dbState.workspaces.push({ id: WS_ID_2, created_at: "2026-01-02T00:00:00.000Z" });
    mockGetOkrWebhookConfig.mockResolvedValue({ defaultWorkspaceId: null });

    const res = await POST(
      makeRequest(
        {
          nome: "Lead Sem Workspace",
          email: "sem@grupo.com.br",
          maturityScore: 10,
        },
        { "x-webhook-secret": SECRET },
      ),
    );

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(String(json.error)).toContain("/app/admin");
  });
});
