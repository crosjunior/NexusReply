import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const TEST_SECRET_TOKEN = "EAAB_SUPER_SECRET_META_SYSTEM_TOKEN_987654321";

// Estado mockado em memória por workspace para testar sync e isolamento ws-a vs ws-b
let mockLockGranted = true;
let mockConnections: Array<Record<string, unknown>> = [];
const mockUpsertedInsights: Array<Record<string, unknown>> = [];
const mockConnectionUpdates: Array<{ id: string; workspaceId: string; patch: Record<string, unknown> }> = [];

vi.mock("@/lib/env", () => ({
  env: {
    tokenKey: "test-encryption-key-for-meta-ads-unit-tests-32b",
  },
}));

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    rpc: async (fn: string, params: Record<string, unknown>) => {
      if (fn === "acquire_lock" && params.lock_key === "job:meta_ads_sync") {
        return { data: mockLockGranted, error: null };
      }
      return { data: true, error: null };
    },
    from: (table: string) => {
      if (table === "meta_ad_connections") {
        return {
          select: () => ({
            eq: (col1: string, val1: unknown) => {
              const step1 = mockConnections.filter((r) => r[col1] === val1);
              return {
                eq: (col2: string, val2: unknown) => {
                  const step2 = step1.filter((r) => r[col2] === val2);
                  return {
                    maybeSingle: async () => ({ data: step2[0] ?? null, error: null }),
                  };
                },
                limit: async () => ({ data: step1, error: null }),
                maybeSingle: async () => ({ data: step1[0] ?? null, error: null }),
              };
            },
          }),
          update: (patch: Record<string, unknown>) => ({
            eq: (_c1: string, id: string) => ({
              eq: async (_c2: string, workspaceId: string) => {
                mockConnectionUpdates.push({ id, workspaceId, patch });
                return { data: null, error: null };
              },
            }),
          }),
        };
      }
      if (table === "meta_ad_insights_daily") {
        return {
          upsert: async (rows: Array<Record<string, unknown>>) => {
            mockUpsertedInsights.push(...rows);
            return { data: null, error: null };
          },
        };
      }
      return {
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
        }),
      };
    },
  }),
}));

import { encrypt, decrypt } from "@/lib/crypto";
import { PublicLeadPayloadSchema } from "@/lib/webchat/public-leads";
import {
  buildUtmAttributionCounts,
  computeCampaignRoi,
  encryptMetaAdsToken,
  extractMetaLeadsFromActions,
  fetchMetaAdsInsights,
  normalizeAdAccountId,
  redactSecret,
  runDailyMetaAdsSync,
  sanitizeConnectionPublic,
  syncMetaAdsForWorkspace,
} from "./meta-ads";

describe("P15 — Meta Ads, atribuição UTM, sigilo de token e isolamento multiempresa", () => {
  beforeEach(() => {
    mockLockGranted = true;
    mockConnections = [];
    mockUpsertedInsights.length = 0;
    mockConnectionUpdates.length = 0;
  });

  it("calcula CPL, custo por qualificado, custo por reunião e progresso de metas corretamente", () => {
    const insights = [
      {
        campaign_id: "camp_1",
        campaign_name: "Campanha Lançamento",
        spend: 600,
        impressions: 12000,
        clicks: 300,
        leads: 10,
      },
      {
        campaign_id: "camp_1",
        campaign_name: "Campanha Lançamento",
        spend: 400,
        impressions: 8000,
        clicks: 200,
        leads: 10,
      },
      {
        campaign_id: "camp_2",
        campaign_name: "Remarketing",
        spend: 500,
        impressions: 5000,
        clicks: 150,
        leads: 5,
      },
    ];

    const summary = computeCampaignRoi(
      insights,
      { "campanha lançamento": 25 },
      { "campanha lançamento": 10, camp_2: 2 },
      { "campanha lançamento": 4, camp_2: 1 },
      {
        target_leads: 30,
        target_qualified: 10,
        target_meetings: 10,
        target_won: 2,
      },
      { leads: 30, qualified: 12, meetings: 5, won: 1 },
    );

    expect(summary.campaigns).toHaveLength(2);
    const c1 = summary.campaigns.find((c) => c.campaign_id === "camp_1")!;
    expect(c1.spend).toBe(1000);
    expect(c1.crm_leads).toBe(25);
    expect(c1.effective_leads).toBe(25);
    expect(c1.cpl).toBe(40); // 1000 / 25
    expect(c1.cost_per_qualified).toBe(100); // 1000 / 10
    expect(c1.cost_per_meeting).toBe(250); // 1000 / 4

    const c2 = summary.campaigns.find((c) => c.campaign_id === "camp_2")!;
    expect(c2.effective_leads).toBe(5); // fallback para leads da Meta quando CRM não atribuiu
    expect(c2.cpl).toBe(100); // 500 / 5
    expect(c2.cost_per_qualified).toBe(250); // 500 / 2
    expect(c2.cost_per_meeting).toBe(500); // 500 / 1

    expect(summary.totals.spend).toBe(1500);
    expect(summary.totals.effective_leads).toBe(30);
    expect(summary.totals.cpl).toBe(50);
    expect(summary.totals.cost_per_qualified).toBe(125); // 1500 / 12
    expect(summary.totals.cost_per_meeting).toBe(300); // 1500 / 5

    const leadsGoal = summary.goalProgress.find((g) => g.metric === "leads")!;
    expect(leadsGoal.achieved).toBe(true);
    expect(leadsGoal.pct).toBe(100);

    const meetingsGoal = summary.goalProgress.find((g) => g.metric === "meetings")!;
    expect(meetingsGoal.achieved).toBe(false);
    expect(meetingsGoal.pct).toBe(50);
  });

  it("atribui UTMs (incluindo utm_content e ad_id) e isola estritamente ws-a vs ws-b", () => {
    const parsed = PublicLeadPayloadSchema.safeParse({
      name: "Maria Oliveira",
      phone: "11988887777",
      interest: "Locação comercial",
      lgpdConsent: true,
      utm_source: "facebook",
      utm_medium: "cpc",
      utm_campaign: "Campanha_A",
      utm_content: "video_01",
      ad_id: "ad_999111",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.utm_content).toBe("video_01");
      expect(parsed.data.ad_id).toBe("ad_999111");
    }

    const contacts = [
      { id: "c-a1", workspace_id: "ws-a", utm_campaign: "Campanha_A", fields: null },
      { id: "c-a2", workspace_id: "ws-a", utm_campaign: null, fields: { utm_campaign: "campanha_a" } },
      { id: "c-b1", workspace_id: "ws-b", utm_campaign: "Campanha_A", fields: null },
      { id: "c-b2", workspace_id: "ws-b", utm_campaign: "Campanha_B", fields: null },
    ];
    const qualified = new Set(["c-a1", "c-b1"]);
    const meetings = new Map([
      ["c-a1", 2],
      ["c-b1", 5],
    ]);

    const wsA = buildUtmAttributionCounts("ws-a", contacts, qualified, meetings);
    const wsB = buildUtmAttributionCounts("ws-b", contacts, qualified, meetings);

    expect(wsA.leadsByCampaign).toEqual({ campanha_a: 2 });
    expect(wsA.qualifiedByCampaign).toEqual({ campanha_a: 1 });
    expect(wsA.meetingsByCampaign).toEqual({ campanha_a: 2 });

    expect(wsB.leadsByCampaign).toEqual({ campanha_a: 1, campanha_b: 1 });
    expect(wsB.qualifiedByCampaign).toEqual({ campanha_a: 1 });
    expect(wsB.meetingsByCampaign).toEqual({ campanha_a: 5 });
  });

  it("cifra o token e garante que nunca é exposto em metadados públicos, URLs ou mensagens de erro", async () => {
    const enc = encryptMetaAdsToken(TEST_SECRET_TOKEN);
    expect(enc).not.toContain(TEST_SECRET_TOKEN);
    expect(decrypt(enc)).toBe(TEST_SECRET_TOKEN);
    expect(normalizeAdAccountId("123456789")).toBe("act_123456789");

    const publicConn = sanitizeConnectionPublic({
      id: "conn-1",
      workspace_id: "ws-a",
      ad_account_id: "act_123456789",
      account_name: "Conta A",
      access_token_enc: enc,
      is_active: true,
      last_synced_at: null,
      last_error: `Erro com access_token=${TEST_SECRET_TOKEN}`,
    });
    expect(publicConn).not.toBeNull();
    const serialized = JSON.stringify(publicConn);
    expect(serialized).not.toContain(TEST_SECRET_TOKEN);
    expect(serialized).not.toContain(enc);
    expect(serialized).not.toContain("access_token_enc");
    expect(publicConn?.has_token).toBe(true);
    expect(publicConn?.last_error).toContain("[REDACTED]");

    expect(redactSecret(`Falha Bearer ${TEST_SECRET_TOKEN}`, TEST_SECRET_TOKEN)).not.toContain(
      TEST_SECRET_TOKEN,
    );

    // Simula erro da Meta API ecoando o token — não deve vazar no retorno nem em last_error
    mockConnections = [
      {
        id: "conn-1",
        workspace_id: "ws-a",
        ad_account_id: "act_123456789",
        account_name: "Conta A",
        access_token_enc: encrypt(TEST_SECRET_TOKEN),
        is_active: true,
        last_synced_at: null,
      },
    ];

    const failingFetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      // Token deve ir apenas no header Authorization, nunca na URL
      expect(String(url)).not.toContain(TEST_SECRET_TOKEN);
      expect((init?.headers as Record<string, string>)?.Authorization).toBe(`Bearer ${TEST_SECRET_TOKEN}`);
      return new Response(
        JSON.stringify({ error: { message: `Invalid token ${TEST_SECRET_TOKEN}` } }),
        { status: 401 },
      );
    }) as unknown as typeof fetch;

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await syncMetaAdsForWorkspace("ws-a", { fetchImpl: failingFetch });
    consoleSpy.mockRestore();

    expect(res.ok).toBe(false);
    expect(res.error).not.toContain(TEST_SECRET_TOKEN);
    expect(res.error).toContain("[REDACTED]");
    expect(mockConnectionUpdates[0]?.patch.last_error).not.toContain(TEST_SECRET_TOKEN);
  });

  it("sincroniza insights por workspace e respeita isolamento ws-a vs ws-b e lock diário", async () => {
    expect(
      extractMetaLeadsFromActions([
        { action_type: "link_click", value: "42" },
        { action_type: "lead", value: "7" },
      ]),
    ).toBe(7);

    mockConnections = [
      {
        id: "conn-a",
        workspace_id: "ws-a",
        ad_account_id: "act_111222333",
        account_name: "Empresa A",
        access_token_enc: encrypt(TEST_SECRET_TOKEN),
        is_active: true,
        last_synced_at: null,
      },
    ];

    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: [
            {
              date_start: "2026-12-10",
              campaign_id: "cmp_a",
              campaign_name: "Campanha A",
              adset_id: "ads_1",
              adset_name: "Conjunto 1",
              spend: "123.45",
              impressions: "1500",
              clicks: "60",
              actions: [{ action_type: "lead", value: "4" }],
            },
          ],
        }),
        { status: 200 },
      ),
    ) as unknown as typeof fetch;

    // ws-b não tem conexão -> não sincroniza nada
    const resB = await syncMetaAdsForWorkspace("ws-b", { fetchImpl: okFetch });
    expect(resB.ok).toBe(true);
    expect(resB.skipped).toBe(true);
    expect(resB.syncedRows).toBe(0);
    expect(okFetch).not.toHaveBeenCalled();

    // fetchMetaAdsInsights direto
    const fetched = await fetchMetaAdsInsights({
      workspaceId: "ws-a",
      adAccountId: "111222333",
      accessToken: TEST_SECRET_TOKEN,
      since: "2026-12-01",
      until: "2026-12-14",
      fetchImpl: okFetch,
    });
    expect(fetched).toHaveLength(1);
    expect(fetched[0].workspace_id).toBe("ws-a");
    expect(fetched[0].leads).toBe(4);

    // runDailyMetaAdsSync com lock bloqueado não roda
    mockLockGranted = false;
    const lockedRes = await runDailyMetaAdsSync({ fetchImpl: okFetch });
    expect(lockedRes.ran).toBe(false);
    expect(lockedRes.reason).toBe("locked");

    // runDailyMetaAdsSync com lock liberado sincroniza apenas ws-a
    mockLockGranted = true;
    const dailyRes = await runDailyMetaAdsSync({ fetchImpl: okFetch });
    expect(dailyRes.ran).toBe(true);
    expect(dailyRes.workspaces).toBe(1);
    expect(dailyRes.syncedRows).toBe(1);
    expect(mockUpsertedInsights).toHaveLength(1);
    expect(mockUpsertedInsights[0].workspace_id).toBe("ws-a");
  });
});
