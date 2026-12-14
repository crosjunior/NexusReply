import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const mockAssertCan = vi.fn();
const mockGetCrmContext = vi.fn();
const mockIsAdminUser = vi.fn();
const mockLogAudit = vi.fn();
const mockInvalidateWorkspaceCache = vi.fn();
const mockMaybeSingle = vi.fn();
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
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: mockMaybeSingle,
        }),
      }),
      update: (payload: unknown) => ({
        eq: (col: string, val: string) => mockUpdateEq(payload, col, val),
      }),
    }),
  }),
}));

import { setWorkspaceMfaRequirementAction } from "./mfa-actions";
import { logExportAuditAction } from "./audit-actions";

describe("P6 mfa-actions e audit-actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAssertCan.mockReset();
    mockGetCrmContext.mockResolvedValue({
      userId: "u-admin",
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
          channel_routing: { wa1: { area: "comercial" } },
          features: { bot_control_v2: false },
        },
      },
      error: null,
    });
    mockUpdateEq.mockResolvedValue({ error: null });
    mockListFactors.mockResolvedValue({
      data: { totp: [{ id: "f1", status: "verified", factor_type: "totp" }] },
      error: null,
    });
  });

  it("bloqueia não-administrador ao tentar alterar exigência de MFA", async () => {
    mockIsAdminUser.mockReturnValue(false);
    const res = await setWorkspaceMfaRequirementAction(true);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("Administradores");
    expect(mockUpdateEq).not.toHaveBeenCalled();
  });

  it("impede administrador sem fator TOTP verificado de ligar a exigência de MFA (salvaguarda)", async () => {
    mockListFactors.mockResolvedValue({
      data: { totp: [{ id: "f1", status: "unverified", factor_type: "totp" }] },
      error: null,
    });
    const res = await setWorkspaceMfaRequirementAction(true);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("Ative e verifique primeiro");
    expect(mockUpdateEq).not.toHaveBeenCalled();
  });

  it("liga MFA obrigatório preservando settings existentes e gravando mfa_required_profiles=all + auditoria", async () => {
    const res = await setWorkspaceMfaRequirementAction(true);
    expect(res.ok).toBe(true);
    expect(mockUpdateEq).toHaveBeenCalledTimes(1);

    const [payload, col, val] = mockUpdateEq.mock.calls[0];
    expect(col).toBe("id");
    expect(val).toBe("ws-1");
    expect(payload.settings.business_hours.start).toBe("09:00");
    expect(payload.settings.channel_routing.wa1.area).toBe("comercial");
    expect(payload.settings.features.mfa_required_roles).toBe(true);
    expect(payload.settings.feature_config.mfa_required_profiles).toBe("all");
    expect(mockInvalidateWorkspaceCache).toHaveBeenCalledWith("ws-1");
    expect(mockLogAudit).toHaveBeenCalledWith(
      "ws-1",
      expect.objectContaining({ action: "mfa_policy_enabled", entity: "workspace_security" }),
    );
  });

  it("bloqueia visualizador em logExportAuditAction e registra auditoria para perfil autorizado", async () => {
    mockAssertCan.mockImplementationOnce(() => {
      throw new Error("Seu perfil de acesso não permite esta ação.");
    });
    const blocked = await logExportAuditAction({ entity: "companies", count: 5 });
    expect(blocked.ok).toBe(false);
    expect(mockLogAudit).not.toHaveBeenCalled();

    const allowed = await logExportAuditAction({ entity: "tickets", count: 12, format: "csv" });
    expect(allowed.ok).toBe(true);
    expect(mockLogAudit).toHaveBeenCalledWith(
      "ws-1",
      expect.objectContaining({ action: "export", entity: "tickets" }),
    );
  });
});
