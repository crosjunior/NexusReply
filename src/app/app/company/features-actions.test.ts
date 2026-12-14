import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const mockAssertCan = vi.fn();
const mockGetCrmContext = vi.fn();
const mockIsAdminUser = vi.fn();
const mockLogAudit = vi.fn();
const mockInvalidateWorkspaceCache = vi.fn();
const mockEnsureCrmDefaults = vi.fn();
const mockMaybeSingle = vi.fn();
const mockOrderResult = vi.fn();
const mockUpdateEq = vi.fn();
const mockListFactors = vi.fn();

vi.mock("@/lib/crm/context", () => ({
  getCrmContext: (...args: unknown[]) => mockGetCrmContext(...args),
  assertCan: (...args: unknown[]) => mockAssertCan(...args),
  isAdminUser: (...args: unknown[]) => mockIsAdminUser(...args),
  fail: (err: unknown) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }),
}));

vi.mock("@/lib/crm/audit", () => ({
  logAudit: (...args: unknown[]) => mockLogAudit(...args),
}));

vi.mock("@/lib/cache/server-ttl", () => ({
  invalidateWorkspaceCache: (...args: unknown[]) => mockInvalidateWorkspaceCache(...args),
}));

vi.mock("@/lib/crm/defaults", () => ({
  ensureCrmDefaults: (...args: unknown[]) => mockEnsureCrmDefaults(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      mfa: {
        listFactors: () => mockListFactors(),
      },
    },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        maybeSingle: mockMaybeSingle,
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(mockOrderResult()).then(resolve),
        update: (payload: unknown) => ({
          eq: (col: string, val: string) => mockUpdateEq(payload, col, val),
        }),
      };
      return chain;
    },
  }),
}));

import { WORKSPACE_FEATURE_MAP } from "@/lib/workspace/feature-keys";
import {
  listWorkspacePipelinesForFeaturesAction,
  saveWorkspaceFeaturesAction,
} from "./features-actions";

describe("saveWorkspaceFeaturesAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertCan.mockReset();
    mockGetCrmContext.mockResolvedValue({
      userId: "u1",
      userEmail: "admin@empresa.com",
      workspaceId: "ws-1",
      profile: "administrador",
      isSuperAdmin: false,
      isReadOnlyGroupViewer: false,
      can: () => true,
    });
    mockIsAdminUser.mockReturnValue(true);
    mockMaybeSingle.mockResolvedValue({
      data: {
        settings: {
          business_hours: { start: "09:00", end: "18:00", days: [1, 2, 3, 4, 5], holidays: [] },
          channel_routing: { ch1: { area: "commercial" } },
          features: {},
        },
      },
      error: null,
    });
    mockUpdateEq.mockResolvedValue({ error: null });
    mockOrderResult.mockReturnValue({ data: [], error: null });
    mockEnsureCrmDefaults.mockResolvedValue(undefined);
    mockListFactors.mockResolvedValue({ data: { totp: [] }, error: null });
  });

  it("bloqueia quando usuário não tem permissão company_profile U", async () => {
    mockAssertCan.mockImplementation(() => {
      throw new Error("Seu perfil de acesso não permite esta ação.");
    });

    const res = await saveWorkspaceFeaturesAction({ features: {} });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("não permite");
  });

  it("rejeita chave desconhecida ou recurso ainda indisponível (available=false)", async () => {
    const resUnknown = await saveWorkspaceFeaturesAction({
      features: { unknown_flag: true } as never,
    });
    expect(resUnknown.ok).toBe(false);

    WORKSPACE_FEATURE_MAP.instagram_ai_agent.available = false;
    try {
      const resUnavailable = await saveWorkspaceFeaturesAction({
        features: { instagram_ai_agent: true },
      });
      expect(resUnavailable.ok).toBe(false);
      if (!resUnavailable.ok) expect(resUnavailable.error).toContain("ainda não está disponível");
    } finally {
      WORKSPACE_FEATURE_MAP.instagram_ai_agent.available = true;
    }
  });

  it("preserva business_hours e channel_routing no read-modify-write quando recurso está disponível", async () => {
    const res = await saveWorkspaceFeaturesAction({
      features: { bot_control_v2: true, optout_lgpd: true, message_batching: true, audio_transcription: true },
      feature_config: {
        bot_pause_hours: 24,
        optout_keywords: ["SAIR", "DESCADASTRAR"],
        message_batching_delay_sec: 10,
        message_batching_max_sec: 45,
        transcription_provider: "openai",
      },
    });

    expect(res.ok).toBe(true);
    expect(mockUpdateEq).toHaveBeenCalledTimes(1);
    const [payload] = mockUpdateEq.mock.calls[0] as [{ settings: Record<string, unknown> }];
    expect(payload.settings.business_hours).toEqual({
      start: "09:00",
      end: "18:00",
      days: [1, 2, 3, 4, 5],
      holidays: [],
    });
    expect(payload.settings.channel_routing).toEqual({ ch1: { area: "commercial" } });
    expect((payload.settings.features as Record<string, boolean>).bot_control_v2).toBe(true);
    expect((payload.settings.features as Record<string, boolean>).optout_lgpd).toBe(true);
    expect((payload.settings.features as Record<string, boolean>).message_batching).toBe(true);
    expect((payload.settings.features as Record<string, boolean>).audio_transcription).toBe(true);
    expect((payload.settings.feature_config as Record<string, unknown>).bot_pause_hours).toBe(24);
    expect((payload.settings.feature_config as Record<string, unknown>).message_batching_delay_sec).toBe(10);
    expect((payload.settings.feature_config as Record<string, unknown>).message_batching_max_sec).toBe(45);
    expect((payload.settings.feature_config as Record<string, unknown>).transcription_provider).toBe("openai");
    expect((payload.settings.feature_config as Record<string, unknown>).optout_keywords).toEqual([
      "SAIR",
      "DESCADASTRAR",
    ]);
    expect(mockLogAudit).toHaveBeenCalledTimes(1);
    expect(mockInvalidateWorkspaceCache).toHaveBeenCalledWith("ws-1");
  });

  it("exige fator TOTP verificado para ligar mfa_required_roles", async () => {
    WORKSPACE_FEATURE_MAP.mfa_required_roles.available = true;
    try {
      mockListFactors.mockResolvedValueOnce({ data: { totp: [] }, error: null });
      const resFail = await saveWorkspaceFeaturesAction({
        features: { mfa_required_roles: true },
      });
      expect(resFail.ok).toBe(false);
      if (!resFail.ok) expect(resFail.error).toContain("TOTP");

      mockListFactors.mockResolvedValueOnce({ data: { totp: [{ id: "f1", status: "verified" }] }, error: null });
      const resOk = await saveWorkspaceFeaturesAction({
        features: { mfa_required_roles: true },
      });
      expect(resOk.ok).toBe(true);
    } finally {
      WORKSPACE_FEATURE_MAP.mfa_required_roles.available = false;
    }
  });

  it("lista funis do workspace e salva auto_deal_from_conversation com funil e áreas", async () => {
    mockOrderResult.mockReturnValueOnce({
      data: [
        { id: "11111111-1111-4111-8111-111111111111", name: "Funil Comercial", is_default: true },
      ],
      error: null,
    });
    const listRes = await listWorkspacePipelinesForFeaturesAction();
    expect(listRes.ok).toBe(true);
    if (listRes.ok) {
      expect(listRes.data).toEqual([
        { id: "11111111-1111-4111-8111-111111111111", name: "Funil Comercial", is_default: true },
      ]);
    }
    expect(mockEnsureCrmDefaults).toHaveBeenCalledWith("ws-1");

    const saveRes = await saveWorkspaceFeaturesAction({
      features: { auto_deal_from_conversation: true },
      feature_config: {
        auto_deal_pipeline_id: "11111111-1111-4111-8111-111111111111",
        auto_deal_areas: ["commercial", "relationship"],
      },
    });
    expect(saveRes.ok).toBe(true);
  });
});
