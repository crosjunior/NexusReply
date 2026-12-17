import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import {
  buildPublicCorsHeaders,
  extractSiteBridgeCode,
  generateBridgeCode,
  PublicLeadPayloadSchema,
  resolveCorsOrigin,
  resolveWidgetPublicOrigin,
  verifyRecaptchaV3,
} from "./public-leads";

const mockSendInstagram = vi.fn();
const mockInsertedMessages: Record<string, unknown>[] = [];

const mockSupabaseClient = {
  from: () => ({
    select: () => ({
      eq: () => ({
        single: async () => ({
          data: {
            id: "conv-site-1",
            workspace_id: "ws-a",
            contact_id: "contact-site-1",
            status: "bot",
            channel: "site",
            wa_account_id: null,
            ig_account_id: null,
            contacts: {
              id: "contact-site-1",
              channel: "site",
              igsid: null,
              phone_number: null,
              window_expires_at: null,
              last_interaction_at: new Date().toISOString(),
              ig_account_id: null,
              wa_account_id: null,
            },
          },
          error: null,
        }),
      }),
    }),
  }),
};

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => mockSupabaseClient,
  requireSession: async () => ({ supabase: mockSupabaseClient, workspaceId: "ws-a", user: { id: "u-1" } }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    rpc: async () => ({ data: false, error: null }),
    from: (table: string) => {
      if (table === "workspace_public_keys") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { workspace_id: "ws-a", allowed_origins: ["https://site-a.com.br"], is_active: true },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "messages") {
        return {
          insert: async (row: Record<string, unknown>) => {
            mockInsertedMessages.push(row);
            return { data: null, error: null };
          },
        };
      }
      if (table === "conversations") {
        return {
          update: () => ({
            eq: () => ({
              eq: async () => ({ data: null, error: null }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { settings: {} }, error: null }),
          }),
        }),
      };
    },
  }),
}));

vi.mock("@/lib/instagram/api", () => ({
  IgApiError: class extends Error {},
  sendMessage: (...args: unknown[]) => mockSendInstagram(...args),
}));

vi.mock("@/lib/crm/context", () => ({
  getCrmContext: async () => ({
    workspaceId: "ws-a",
    userId: "u-1",
    userEmail: "agente@empresa.com",
    profile: "administrador",
    isSuperAdmin: false,
    can: () => true,
  }),
  assertCan: () => {},
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { NextRequest } from "next/server";
import { sendAgentMessage } from "@/app/app/actions";
import { POST as postPublicLead } from "@/app/api/public/leads/route";
import { GET as getWidgetScript } from "@/app/widget.js/route";

describe("P12 — API pública de leads, CORS, reCAPTCHA, ponte WA e canal 'site'", () => {
  it("valida payload Zod exigindo consentimento LGPD = true", () => {
    const valid = PublicLeadPayloadSchema.safeParse({
      name: "João Silva",
      phone: "11999998888",
      email: "joao@empresa.com",
      interest: "Locação de espaço",
      unit: "L-102",
      source: "site",
      lgpdConsent: true,
    });
    expect(valid.success).toBe(true);

    const noConsent = PublicLeadPayloadSchema.safeParse({
      name: "João Silva",
      phone: "11999998888",
      interest: "Locação",
      lgpdConsent: false,
    });
    expect(noConsent.success).toBe(false);
  });

  it("aplica CORS estrito por workspace (ws-a vs ws-b)", () => {
    const wsAOrigins = ["https://site-a.com.br"];
    const wsBOrigins = ["https://site-b.com.br"];

    expect(resolveCorsOrigin("https://site-a.com.br", wsAOrigins)).toBe("https://site-a.com.br");
    expect(resolveCorsOrigin("https://site-b.com.br", wsAOrigins)).toBeNull();
    expect(resolveCorsOrigin("https://site-b.com.br", wsBOrigins)).toBe("https://site-b.com.br");

    const headers = buildPublicCorsHeaders("https://site-a.com.br");
    expect(headers["Access-Control-Allow-Origin"]).toBe("https://site-a.com.br");
  });

  it("recusa reCAPTCHA v3 ausente ou com score baixo quando RECAPTCHA_V3_SECRET_KEY está configurada", async () => {
    const missing = await verifyRecaptchaV3(undefined, { secret: "test-secret" });
    expect(missing.ok).toBe(false);

    const lowScoreFetch = vi.fn(async () =>
      new Response(JSON.stringify({ success: true, score: 0.2 }), { status: 200 }),
    ) as unknown as typeof fetch;
    const low = await verifyRecaptchaV3("tok-1", { secret: "test-secret", fetchImpl: lowScoreFetch });
    expect(low.ok).toBe(false);

    const okFetch = vi.fn(async () =>
      new Response(JSON.stringify({ success: true, score: 0.9 }), { status: 200 }),
    ) as unknown as typeof fetch;
    const ok = await verifyRecaptchaV3("tok-2", { secret: "test-secret", fetchImpl: okFetch });
    expect(ok.ok).toBe(true);
  });

  it("extrai código da ponte Site -> WhatsApp [REF:XXXXXX] apenas quando presente", () => {
    const code = generateBridgeCode();
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
    expect(extractSiteBridgeCode(`Olá! Quero continuar [REF:${code}]`)).toBe(code);
    expect(extractSiteBridgeCode("Mensagem normal sem código")).toBeNull();
  });

  it("sendAgentMessage em conversa channel='site' grava mensagem local e NUNCA chama API do Instagram", async () => {
    mockSendInstagram.mockClear();
    mockInsertedMessages.length = 0;

    const res = await sendAgentMessage("conv-site-1", "Olá, como posso ajudar?");
    expect(res.ok).toBe(true);
    expect(mockSendInstagram).not.toHaveBeenCalled();
    expect(mockInsertedMessages).toHaveLength(1);
    expect(mockInsertedMessages[0].source).toBe("agent");
  });

  it("POST /api/public/leads retorna 429 quando consume_public_rate excede o limite", async () => {
    const req = new NextRequest("https://app.exemplo.com/api/public/leads", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://site-a.com.br",
        "x-workspace-key": "pk_valid_key_1234",
      },
      body: JSON.stringify({
        name: "Lead Rate",
        phone: "11999998888",
        interest: "Locação",
        lgpdConsent: true,
      }),
    });
    const res = await postPublicLead(req);
    expect(res.status).toBe(429);
  });

  it("resolveWidgetPublicOrigin ignora host interno Docker (0.0.0.0:3000) e prioriza x-forwarded-host ou appUrl", () => {
    const withProxy = new Headers({
      "x-forwarded-host": "app.nexusia.work",
      "x-forwarded-proto": "https",
      host: "0.0.0.0:3000",
    });
    expect(resolveWidgetPublicOrigin(withProxy, "http://0.0.0.0:3000", "https://fallback.example.com")).toBe(
      "https://app.nexusia.work",
    );

    const dockerInternalOnly = new Headers({ host: "0.0.0.0:3000" });
    expect(resolveWidgetPublicOrigin(dockerInternalOnly, "https://0.0.0.0:3000", "https://app.nexusia.work/")).toBe(
      "https://app.nexusia.work",
    );

    const directPublicHost = new Headers({ host: "chat.cliente.com.br" });
    expect(resolveWidgetPublicOrigin(directPublicHost, "https://chat.cliente.com.br", "https://app.nexusia.work")).toBe(
      "https://chat.cliente.com.br",
    );
  });

  it("GET /widget.js nunca vaza 0.0.0.0:3000 e inclui guarda contra duplicação", async () => {
    const req = new NextRequest("http://0.0.0.0:3000/widget.js", {
      headers: {
        host: "0.0.0.0:3000",
        "x-forwarded-host": "app.nexusia.work",
        "x-forwarded-proto": "https",
      },
    });
    const res = await getWidgetScript(req);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('var base = "https://app.nexusia.work"');
    expect(body).not.toContain('var base = "https://0.0.0.0:3000"');
    expect(body).not.toContain('var base = "http://0.0.0.0:3000"');
    expect(body).toContain("nexus-webchat-launcher");
  });
});
