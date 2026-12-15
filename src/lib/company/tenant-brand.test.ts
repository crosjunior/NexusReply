import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const mockFrom = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: (...args: unknown[]) => mockFrom(...args),
  }),
}));

import { invalidateTenantSlugCache, resolveTenantBySlug } from "./tenant";

describe("resolveTenantBySlug — personalização multiempresa da tela de login", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateTenantSlugCache();
  });

  it("mapeia imagem de fundo, visibilidade do logo direito e textos configurados por empresa", async () => {
    mockFrom.mockImplementation((table: string) => ({
      select: () => ({
        ilike: (_col: string, slugVal: string) => ({
          limit: () => ({
            maybeSingle: async () => {
              if (table !== "workspaces") return { data: null, error: null };
              if (slugVal === "empresaalfa") {
                return {
                  data: {
                    id: "ws-alfa",
                    name: "Empresa Alfa Ltda",
                    trade_name: "Empresa Alfa",
                    slug: "empresaalfa",
                    is_active: true,
                    brand: {
                      primary_color: "#3B82F6",
                      secondary_color: "#00D4FF",
                      logo_url: "https://cdn.exemplo.com/alfa-logo.png",
                      logo_format: "rect",
                      portal_title: "Central Empresa Alfa",
                      portal_greeting: "Atendimento digital",
                      login_bg_url: "https://cdn.exemplo.com/alfa-bg.jpg",
                      login_bg_overlay: 40,
                      login_show_right_logo: false,
                      login_badge_text: "Portal Corporativo Alfa",
                      login_headline: "Bem-vindo à Empresa Alfa",
                      login_description: "Acesse seus chamados e operações.",
                    },
                  },
                  error: null,
                };
              }
              return { data: null, error: null };
            },
          }),
        }),
      }),
    }));

    const resolved = await resolveTenantBySlug("empresaalfa");
    expect(resolved).toMatchObject({
      slug: "empresaalfa",
      kind: "workspace",
      companyName: "Empresa Alfa",
      workspaceId: "ws-alfa",
      logoUrl: "https://cdn.exemplo.com/alfa-logo.png",
      logoFormat: "rect",
      loginBgUrl: "https://cdn.exemplo.com/alfa-bg.jpg",
      loginBgOverlay: 40,
      loginShowRightLogo: false,
      loginBadgeText: "Portal Corporativo Alfa",
      loginHeadline: "Bem-vindo à Empresa Alfa",
      loginDescription: "Acesse seus chamados e operações.",
    });
  });

  it("aplica padrão loginShowRightLogo=true quando empresa ainda não configurou painel direito", async () => {
    mockFrom.mockImplementation((table: string) => ({
      select: () => ({
        ilike: () => ({
          limit: () => ({
            maybeSingle: async () =>
              table === "workspaces"
                ? {
                    data: {
                      id: "ws-beta",
                      name: "Empresa Beta",
                      slug: "empresabeta",
                      is_active: true,
                      brand: {
                        logo_url: "https://cdn.exemplo.com/beta-logo.png",
                      },
                    },
                    error: null,
                  }
                : { data: null, error: null },
          }),
        }),
      }),
    }));

    const resolved = await resolveTenantBySlug("empresabeta");
    expect(resolved?.loginShowRightLogo).toBe(true);
    expect(resolved?.loginBgUrl).toBeNull();
    expect(resolved?.loginBgOverlay).toBeNull();
  });
});
