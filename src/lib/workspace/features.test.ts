import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockMaybeSingle = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: mockMaybeSingle,
        }),
      }),
    }),
  }),
}));

import { invalidateWorkspaceCache, workspaceSettingsCache } from "@/lib/cache/server-ttl";
import { isWorkspaceFeatureEnabled, loadWorkspaceSettingsCached } from "./features";

describe("workspace features server helper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    workspaceSettingsCache.clear();
  });

  it("carrega settings isoladas por workspace, usa cache TTL e respeita invalidação", async () => {
    mockMaybeSingle
      .mockResolvedValueOnce({ data: { settings: { features: { bot_control_v2: true } } }, error: null })
      .mockResolvedValueOnce({ data: { settings: {} }, error: null })
      .mockResolvedValueOnce({ data: { settings: { features: { bot_control_v2: false } } }, error: null });

    expect(await isWorkspaceFeatureEnabled("ws-a", "bot_control_v2")).toBe(true);
    expect(await isWorkspaceFeatureEnabled("ws-b", "bot_control_v2")).toBe(false);
    // segunda leitura em ws-a vem do cache (não chama DB de novo)
    expect(await isWorkspaceFeatureEnabled("ws-a", "bot_control_v2")).toBe(true);
    expect(mockMaybeSingle).toHaveBeenCalledTimes(2);

    invalidateWorkspaceCache("ws-a");
    expect(await isWorkspaceFeatureEnabled("ws-a", "bot_control_v2")).toBe(false);
    expect(mockMaybeSingle).toHaveBeenCalledTimes(3);
  });

  it("retorna false de forma segura quando o banco falha ou lança exceção", async () => {
    mockMaybeSingle.mockRejectedValueOnce(new Error("db offline"));
    expect(await isWorkspaceFeatureEnabled("ws-err", "optout_lgpd")).toBe(false);

    mockMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: "timeout" } });
    expect(await loadWorkspaceSettingsCached("ws-err-2")).toEqual({});
    expect(await isWorkspaceFeatureEnabled("ws-err-2", "optout_lgpd")).toBe(false);
  });
});
