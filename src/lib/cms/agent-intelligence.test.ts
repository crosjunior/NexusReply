import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const mockFrom = vi.fn();
const mockGetCachedWorkspaceUnits = vi.fn();
const mockGetCachedEmpreendimentoBundle = vi.fn();
const mockResolveActiveAiProvider = vi.fn();
const mockResolveFallbackAiProviders = vi.fn();
const mockCallLlmWithUsage = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  admin: () => ({
    from: (...args: unknown[]) => mockFrom(...args),
    rpc: vi.fn().mockResolvedValue({ data: [], error: null }),
  }),
}));

vi.mock("@/lib/env", () => ({
  env: {
    appUrl: "https://app.example.com",
    tokenKey: "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
  },
}));

vi.mock("./cache", () => ({
  getCachedWorkspaceUnits: (...args: unknown[]) => mockGetCachedWorkspaceUnits(...args),
  getCachedEmpreendimentoBundle: (...args: unknown[]) => mockGetCachedEmpreendimentoBundle(...args),
}));

vi.mock("../ai/global-config", () => ({
  resolveActiveAiProvider: (...args: unknown[]) => mockResolveActiveAiProvider(...args),
  resolveFallbackAiProviders: (...args: unknown[]) => mockResolveFallbackAiProviders(...args),
}));

vi.mock("../ai/client", () => ({
  callLlmWithUsage: (...args: unknown[]) => mockCallLlmWithUsage(...args),
}));

vi.mock("../knowledge/search", () => ({
  activeKnowledgeBaseIds: vi.fn().mockResolvedValue([]),
  searchKnowledge: vi.fn().mockResolvedValue([]),
}));

import { resolveChannelRouting } from "@/lib/crm/areas";
import { filterSessionMessagesByGap, loadSessionHistory } from "@/lib/runtime/effects";
import {
  buildAppointmentIcs,
  buildSchedulingPromptSection,
  buildSignedAppointmentIcsUrl,
  processScheduleTagsInReply,
  sanitizeHallucinatedCalendarUrls,
} from "@/lib/calendar/invite";
import { GET as getAppointmentIcsRoute } from "@/app/api/public/appointments/[id]/ics/route";
import { buildSessionGreeting, extractCleanFirstName } from "./greeting";
import {
  isRecentContinuousTurn,
  resolveAutoSingleUnit,
  resolveEffectiveUserQuery,
  runCmsUnifiedAttendance,
} from "./orchestrator";
import type { EmpreendimentoRow } from "./types";

function makeUnit(overrides: Partial<EmpreendimentoRow> & { id: string; nome: string; slug: string }): EmpreendimentoRow {
  return {
    workspace_id: "ws-1",
    apelidos_unidade: [],
    tipo_negocio: "Centro Comercial",
    dominio_ou_rota_lp: null,
    identidade_lp: {},
    contatos: { email: "comercial@empresa-exemplo.com", telefone: "(11) 3000-0000" },
    horarios_padrao: [{ area: "Geral", horarios: "10h às 22h" }],
    horarios_especiais: [],
    estacionamento_e_acesso: null,
    servicos_e_facilidades: [],
    links_fallback: {},
    base_conhecimento_padrao_id: null,
    agente_customizado_id: null,
    ordem: 1,
    cache_version: 1,
    ativo: true,
    criado_em: "2026-01-01T00:00:00Z",
    atualizado_em: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("Inteligência do Agente — 1. Resolução automática de unidade única / canal", () => {
  const units: EmpreendimentoRow[] = [
    makeUnit({ id: "u-norte", nome: "Unidade Norte", slug: "unidade-norte", agente_customizado_id: "ag-norte" }),
    makeUnit({ id: "u-sul", nome: "Unidade Sul", slug: "unidade-sul", agente_customizado_id: "ag-sul" }),
    makeUnit({ id: "u-leste", nome: "Unidade Leste", slug: "unidade-leste", agente_customizado_id: null }),
    makeUnit({ id: "u-oeste", nome: "Unidade Oeste", slug: "unidade-oeste", agente_customizado_id: null }),
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCachedWorkspaceUnits.mockResolvedValue(units);
    mockResolveActiveAiProvider.mockResolvedValue({
      provider: "openai",
      apiKey: "test-key",
      model: "gpt-4o-mini",
      baseUrl: undefined,
    });
    mockResolveFallbackAiProviders.mockResolvedValue([]);
    mockCallLlmWithUsage.mockResolvedValue({
      text: "Boa tarde, Carlos! Claro, posso te ajudar com as informações da Unidade Norte.",
      model: "gpt-4o-mini",
      inputTokens: 120,
      outputTokens: 30,
    });
  });

  it("resolveAutoSingleUnit seleciona a unidade quando orquestrador está pausado e só 1 especialista está ativo", () => {
    const resolved = resolveAutoSingleUnit({
      units,
      baseAgent: null,
      activeAgents: [
        { id: "ag-orch", papel: "orquestrador", status: "paused" },
        { id: "ag-norte", papel: "atendimento_unidade", status: "active" },
        { id: "ag-sul", papel: "atendimento_unidade", status: "paused" },
      ],
    });
    expect(resolved?.id).toBe("u-norte");
  });

  it("NÃO exibe menu 1..4 no runCmsUnifiedAttendance quando orquestrador está pausado e apenas 1 especialista está ativo", async () => {
    mockGetCachedEmpreendimentoBundle.mockResolvedValue({
      bundle: {
        empreendimento: units[0],
        banners: [],
        blocos: [],
        diretorio: [],
        knowledgeBases: [],
        cacheVersion: 1,
        cachedAt: Date.now(),
      },
      cacheHit: true,
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "ai_agents") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          limit: async () => ({
            data: [{ id: "ag-norte", name: "Especialista Norte", papel: "atendimento_unidade", status: "active" }],
            error: null,
          }),
          maybeSingle: async () => ({
            data: { id: "ag-norte", name: "Especialista Norte", papel: "atendimento_unidade", status: "active" },
            error: null,
          }),
        };
        return chain;
      }
      if (table === "atendimento_logs") {
        return { insert: async () => ({ error: null }) };
      }
      if (table === "conversations") {
        return { update: () => ({ eq: async () => ({ error: null }) }) };
      }
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                gte: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: null, error: null }),
                    }),
                  }),
                }),
              }),
              order: () => ({
                limit: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
              limit: async () => ({ data: [], error: null }),
            }),
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    });

    const result = await runCmsUnifiedAttendance({
      workspaceId: "ws-1",
      channel: "whatsapp",
      userMessage: "Boa tarde",
      history: [{ role: "user", content: "Boa tarde" }],
      conversationId: "conv-1",
      contactContext: { contactId: "c-1", contactName: "Carlos" },
    });

    expect(result.handled).toBe(true);
    expect(result.selectedEmpreendimentoId).toBe("u-norte");
    expect(result.reply).not.toContain("1. *Unidade Norte*");
    expect(result.telemetry?.intencao).not.toBe("selecao_unidade");
  });

  it("NÃO exibe menu 1..4 quando channel_routing.empreendimento_id está definido", async () => {
    const routing = resolveChannelRouting(
      { id: "wa-acc-1" },
      { channel_routing: { "wa-acc-1": { area: "commercial", areas: ["commercial"], empreendimento_id: "u-sul" } } },
      "wa-acc-1",
    );
    expect(routing.empreendimento_id).toBe("u-sul");

    mockGetCachedEmpreendimentoBundle.mockResolvedValue({
      bundle: {
        empreendimento: units[1],
        banners: [],
        blocos: [],
        diretorio: [],
        knowledgeBases: [],
        cacheVersion: 1,
        cachedAt: Date.now(),
      },
      cacheHit: true,
    });
    mockFrom.mockImplementation((table: string) => {
      if (table === "atendimento_logs") return { insert: async () => ({ error: null }) };
      if (table === "conversations") return { update: () => ({ eq: async () => ({ error: null }) }) };
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                gte: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: null, error: null }),
                    }),
                  }),
                }),
                maybeSingle: async () => ({ data: null, error: null }),
              }),
              order: () => ({
                limit: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
              limit: async () => ({ data: [], error: null }),
            }),
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    });

    const result = await runCmsUnifiedAttendance({
      workspaceId: "ws-1",
      channel: "whatsapp",
      userMessage: "Olá, gostaria de informações",
      history: [{ role: "user", content: "Olá, gostaria de informações" }],
      forceEmpreendimentoId: routing.empreendimento_id ?? null,
      contactContext: { contactId: "c-1", contactName: "Carlos" },
    });

    expect(result.selectedEmpreendimentoId).toBe("u-sul");
    expect(result.reply).not.toContain("sobre qual das nossas unidades");
  });

  it("faz failover automático quando o provedor primário falha (ex.: Gemini HTTP 402) e usa fallback amigável se todos falharem", async () => {
    mockGetCachedEmpreendimentoBundle.mockResolvedValue({
      bundle: {
        empreendimento: units[0],
        eventos: [],
        campanhas: [],
        espacos: [],
        lojas: [],
        cinema: [],
        faq: [],
        cardapios: [],
        guias: [],
        linksRastreados: [],
        agentes: [
          {
            id: "ag-norte",
            workspace_id: "ws-1",
            empreendimento_id: "u-norte",
            nome: "Especialista Norte",
            papel: "atendimento_unidade",
            status: "active",
            provider: "gemini",
            model: "gemini-flash-lite-latest",
            system_prompt: "Atenda com cordialidade.",
            temperature: 0.3,
            max_tokens: 400,
          },
        ],
        cachedAt: Date.now(),
      },
      cacheHit: true,
    });
    mockFrom.mockImplementation((table: string) => {
      if (table === "atendimento_logs") return { insert: async () => ({ error: null }) };
      if (table === "conversations") return { update: () => ({ eq: async () => ({ error: null }) }) };
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                gte: () => ({
                  order: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: null, error: null }),
                    }),
                  }),
                }),
                maybeSingle: async () => ({ data: null, error: null }),
              }),
              order: () => ({
                limit: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
              limit: async () => ({ data: [], error: null }),
            }),
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    });

    // Cenário 1: Primário falha (402), fallback responde normalmente
    mockResolveActiveAiProvider.mockResolvedValue({
      provider: "gemini",
      apiKey: "gem-key",
      model: "gemini-flash-lite-latest",
      baseUrl: undefined,
    });
    mockResolveFallbackAiProviders.mockResolvedValue([
      { provider: "openai", apiKey: "oa-key", model: "gpt-4o-mini", baseUrl: undefined },
    ]);
    mockCallLlmWithUsage
      .mockRejectedValueOnce(new Error("Gemini HTTP 402: Your prepayment credits are depleted."))
      .mockResolvedValueOnce({
        text: "Olá, Mariana! Temos lojas disponíveis para cafeteria.",
        model: "gpt-4o-mini",
        inputTokens: 100,
        outputTokens: 25,
      });

    const recovered = await runCmsUnifiedAttendance({
      workspaceId: "ws-1",
      channel: "webchat",
      userMessage: "Quero alugar uma loja para cafeteria",
      history: [{ role: "user", content: "Quero alugar uma loja para cafeteria" }],
      forceEmpreendimentoId: "u-norte",
      contactContext: { contactId: "c-1", contactName: "Mariana Silva" },
    });
    expect(recovered.handled).toBe(true);
    expect(recovered.reply).toContain("cafeteria");
    expect(mockCallLlmWithUsage).toHaveBeenCalledTimes(2);

    // Cenário 2: Nenhum provedor responde -> retorna fallback amigável sem lançar exceção
    mockCallLlmWithUsage.mockReset();
    mockResolveFallbackAiProviders.mockResolvedValue([]);
    mockCallLlmWithUsage.mockRejectedValueOnce(new Error("Gemini HTTP 402: Your prepayment credits are depleted."));

    const graceful = await runCmsUnifiedAttendance({
      workspaceId: "ws-1",
      channel: "webchat",
      userMessage: "Quero alugar uma loja para cafeteria",
      history: [{ role: "user", content: "Quero alugar uma loja para cafeteria" }],
      forceEmpreendimentoId: "u-norte",
      contactContext: { contactId: "c-1", contactName: "Mariana Silva" },
    });
    expect(graceful.handled).toBe(true);
    expect(graceful.aiUnavailable).toBe(true);
    expect(graceful.reply).toContain("Recebemos sua mensagem");
    expect(graceful.reply).toContain("(11) 3000-0000");
    expect(graceful.reply).toContain("comercial@empresa-exemplo.com");
  });
});

describe("Inteligência do Agente — 2. Saudação educada (horário de Brasília + primeiro nome)", () => {
  it("gera 'Boa tarde, Carlos!' quando saudação é 'Boa tarde' e contactName é 'Carlos'", () => {
    expect(
      buildSessionGreeting({ hour: 15, contactName: "Carlos", userMessage: "Boa tarde" }),
    ).toBe("Boa tarde, Carlos!");

    expect(
      buildSessionGreeting({ hour: 10, contactName: "Carlos Silva", userMessage: "Boa tarde!" }),
    ).toBe("Boa tarde, Carlos!");
  });

  it("resolve Bom dia / Boa tarde / Boa noite pelo horário e ignora telefones/números", () => {
    expect(buildSessionGreeting({ hour: 9, contactName: "5511999990000", userMessage: "oi" })).toBe("Bom dia!");
    expect(buildSessionGreeting({ hour: 14, contactName: "+55 (11) 98888-7777", userMessage: "olá" })).toBe("Boa tarde!");
    expect(buildSessionGreeting({ hour: 20, contactName: "MARIA OLIVEIRA", userMessage: "olá" })).toBe("Boa noite, Maria!");
    expect(extractCleanFirstName("5513999998888")).toBeNull();
    expect(extractCleanFirstName("@perfil_loja")).toBeNull();
    expect(extractCleanFirstName("Visitante")).toBeNull();
  });

  it("distingue turno contínuo recente (< 2h) de início de nova sessão (>= 2h)", () => {
    const now = Date.parse("2026-12-14T18:00:00Z");
    expect(
      isRecentContinuousTurn({
        hasPriorAssistantTurn: true,
        lastAssistantAt: "2026-12-14T17:15:00Z", // 45 min atrás
        nowMs: now,
      }),
    ).toBe(true);
    expect(
      isRecentContinuousTurn({
        hasPriorAssistantTurn: true,
        lastAssistantAt: "2026-12-14T15:30:00Z", // 2h30 atrás
        nowMs: now,
      }),
    ).toBe(false);
    expect(
      isRecentContinuousTurn({
        hasPriorAssistantTurn: false,
        lastAssistantAt: null,
        nowMs: now,
      }),
    ).toBe(false);
  });
});

describe("Inteligência do Agente — 3. Isolamento temporal de sessão e resolveEffectiveUserQuery", () => {
  it("resolveEffectiveUserQuery NÃO puxa mensagem de chamado anterior a 'Boa tarde'", () => {
    const historyWithOldTicket = [
      { role: "user" as const, content: "Preciso abrir um chamado de vazamento no banheiro" },
      { role: "assistant" as const, content: "Chamado #12 aberto com sucesso!" },
      { role: "user" as const, content: "Boa tarde" },
      {
        role: "assistant" as const,
        content:
          "Boa tarde, Carlos! Tudo bem? Como posso te ajudar hoje?\n\nPara te atender com precisão, sobre qual das nossas unidades você gostaria de falar?",
      },
      { role: "user" as const, content: "1" },
    ];

    expect(resolveEffectiveUserQuery("1", historyWithOldTicket, true)).toEqual({
      effectiveQuery: "1",
      resumedFromHistory: false,
    });

    const historyWithCombinedGreeting = [
      { role: "user" as const, content: "Quero acompanhar meu chamado técnico #12" },
      { role: "assistant" as const, content: "Seu chamado está em andamento." },
      { role: "user" as const, content: "Oi, boa tarde! Tudo bem?" },
      {
        role: "assistant" as const,
        content: "Boa tarde! Sobre qual das nossas unidades você gostaria de falar?",
      },
      { role: "user" as const, content: "2" },
    ];

    expect(resolveEffectiveUserQuery("2", historyWithCombinedGreeting, true)).toEqual({
      effectiveQuery: "2",
      resumedFromHistory: false,
    });
  });

  it("filterSessionMessagesByGap e loadSessionHistory cortam mensagens com gap > 6h", async () => {
    const now = Date.parse("2026-12-14T18:00:00.000Z");
    const rows = [
      { direction: "in", text: "Quero abrir um chamado de manutenção", source: "user", created_at: "2026-12-13T14:00:00.000Z" },
      { direction: "out", text: "Chamado #44 registrado!", source: "bot", created_at: "2026-12-13T14:02:00.000Z" },
      { direction: "in", text: "Boa tarde, quero saber sobre locação", source: "user", created_at: "2026-12-14T17:50:00.000Z" },
      { direction: "out", text: "Boa tarde! Claro, me conte seu segmento.", source: "bot", created_at: "2026-12-14T17:51:00.000Z" },
    ];

    const filtered = filterSessionMessagesByGap(rows, 6, now);
    expect(filtered).toHaveLength(2);
    expect(filtered[0].text).toBe("Boa tarde, quero saber sobre locação");
    expect(filtered.some((m) => m.text?.includes("chamado"))).toBe(false);

    // Também testa loadSessionHistory consultando Supabase mockado (ordem DESC retornada pelo banco)
    const nowIso1 = new Date(Date.now() - 12 * 3600_000).toISOString();
    const nowIso2 = new Date(Date.now() - 5 * 60_000).toISOString();
    mockFrom.mockImplementationOnce(() => ({
      select: () => ({
        eq: () => ({
          not: () => ({
            neq: () => ({
              order: () => ({
                limit: async () => ({
                  data: [
                    { direction: "in", text: "Boa tarde", source: "user", created_at: nowIso2 },
                    { direction: "in", text: "Chamado antigo de ontem", source: "user", created_at: nowIso1 },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
    }));

    const sessionTurns = await loadSessionHistory("conv-gap-1", 6);
    expect(sessionTurns).toEqual([{ role: "user", content: "Boa tarde" }]);
  });
});

describe("Inteligência do Agente — 4. Agendamento inteligente, anti-repetição e convite .ics real", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("buildSchedulingPromptSection injeta trava quando há reunião futura e lista horários quando livre", () => {
    const withUpcoming = buildSchedulingPromptSection({
      slots: [],
      upcomingAppointment: {
        id: "appt-1",
        workspace_id: "ws-1",
        calendar_connection_id: null,
        contact_id: "c-1",
        title: "Reunião Comercial",
        description: null,
        start_time: "2026-12-20T17:00:00.000Z",
        end_time: "2026-12-20T17:30:00.000Z",
        meeting_url: null,
        provider_event_id: null,
        status: "scheduled",
        created_at: "2026-12-14T15:00:00.000Z",
      },
      contactEmail: "carlos@empresa.com",
      contactName: "Carlos",
    });
    expect(withUpcoming).toContain("[REUNIÃO JÁ AGENDADA:");
    expect(withUpcoming).toContain("PROIBIDO emitir a tag [[SCHEDULE:...]]");

    const openSlots = buildSchedulingPromptSection({
      slots: [
        { start: "2026-12-16T13:00:00.000Z", end: "2026-12-16T13:30:00.000Z", label: "qua., 16/12 às 10:00" },
        { start: "2026-12-16T17:00:00.000Z", end: "2026-12-16T17:30:00.000Z", label: "qua., 16/12 às 14:00" },
        { start: "2026-12-17T13:00:00.000Z", end: "2026-12-17T13:30:00.000Z", label: "qui., 17/12 às 10:00" },
      ],
      upcomingAppointment: null,
      contactEmail: null,
      contactName: "Carlos",
    });
    expect(openSlots).toContain("1. qua., 16/12 às 10:00");
    expect(openSlots).toContain("NUNCA gere links de calendário por conta própria");
    expect(openSlots).toContain("[[SCHEDULE:ISO_DO_HORARIO|Título|email_do_cliente]]");

    const paused = buildSchedulingPromptSection({
      slots: [
        { start: "2026-12-16T13:00:00.000Z", end: "2026-12-16T13:30:00.000Z", label: "qua., 16/12 às 10:00" },
      ],
      upcomingAppointment: null,
      contactEmail: "renato@empresa.com",
      contactName: "Renato",
      suppressSchedulingOffer: true,
      reactivationTriggersSummary: "valores/preços, agenda/reunião ou falar com alguém",
    });
    expect(paused).toContain("[AGENDA EM PAUSA NESTE TURNO — NÃO OFERECER HORÁRIOS]");
    expect(paused).not.toContain("qua., 16/12 às 10:00");
    expect(paused).toContain("valores/preços, agenda/reunião ou falar com alguém");
  });

  it("remove URL action=TEMPLATE alucinada e bloqueia repetição quando já agendado nos últimos 30 min", async () => {
    const cleaned = sanitizeHallucinatedCalendarUrls(
      "Perfeito! Escolha aqui: https://calendar.google.com/calendar/render?action=TEMPLATE&text=Reuniao&dates=20261216T130000Z/20261216T133000Z",
    );
    expect(cleaned).not.toContain("action=TEMPLATE");
    expect(cleaned).not.toContain("calendar.google.com");

    const mockCreate = vi.fn();
    const res = await processScheduleTagsInReply({
      reply:
        "Confirmado! [[SCHEDULE:2026-12-16T13:00:00.000Z|Reunião Comercial|carlos@cliente.com]] https://calendar.google.com/calendar/render?action=TEMPLATE&text=Foo",
      workspaceId: "ws-1",
      contactId: "c-1",
      contactName: "Carlos",
      contactEmail: "carlos@cliente.com",
      userMessage: "Obrigado, combinado!",
      createAppointmentFn: mockCreate,
      hasRecentAppointmentFn: async () => ({
        id: "appt-existing",
        workspace_id: "ws-1",
        calendar_connection_id: null,
        contact_id: "c-1",
        title: "Reunião Comercial",
        description: null,
        start_time: "2026-12-16T13:00:00.000Z",
        end_time: "2026-12-16T13:30:00.000Z",
        meeting_url: "https://app.example.com/api/public/appointments/appt-existing/ics?t=abc",
        provider_event_id: null,
        status: "scheduled",
        created_at: new Date().toISOString(),
      }),
    });

    expect(res.blockedDuplicate).toBe(true);
    expect(res.scheduled).toBe(false);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(res.reply).not.toContain("[[SCHEDULE:");
    expect(res.reply).not.toContain("action=TEMPLATE");
  });

  it("gera bloco limpo + link .ics assinado e endpoint GET /api/public/appointments/[id]/ics retorna ORGANIZER e ATTENDEE reais", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "workspaces") {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name: "Empresa Exemplo" }, error: null }) }) }) };
      }
      if (table === "calendar_connections") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({
                      data: { account_email: "comercial@empresa-exemplo.com", settings: {} },
                      error: null,
                    }),
                  }),
                }),
              }),
              maybeSingle: async () => ({
                data: { account_email: "comercial@empresa-exemplo.com", settings: {} },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "appointments") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "appt-99",
                    workspace_id: "ws-1",
                    calendar_connection_id: null,
                    contact_id: "c-1",
                    title: "Reunião Comercial com Carlos",
                    description: "Apresentação de espaços comerciais",
                    start_time: "2026-12-16T17:00:00.000Z",
                    end_time: "2026-12-16T17:30:00.000Z",
                    meeting_url: null,
                    status: "scheduled",
                  },
                  error: null,
                }),
              }),
            }),
          }),
          update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
        };
      }
      if (table === "contacts") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { name: "Carlos", email: "carlos@cliente.com" }, error: null }),
            }),
          }),
          update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
        };
      }
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) };
    });

    const mockCreate = vi.fn().mockResolvedValue({
      id: "appt-99",
      workspace_id: "ws-1",
      calendar_connection_id: null,
      contact_id: "c-1",
      title: "Reunião Comercial com Carlos",
      description: "Apresentação de espaços comerciais",
      start_time: "2026-12-16T17:00:00.000Z",
      end_time: "2026-12-16T17:30:00.000Z",
      meeting_url: null,
      provider_event_id: null,
      status: "scheduled",
      created_at: new Date().toISOString(),
    });

    const processed = await processScheduleTagsInReply({
      reply: "Agendado com sucesso!\n[[SCHEDULE:2026-12-16T17:00:00.000Z|Reunião Comercial com Carlos|carlos@cliente.com]]",
      workspaceId: "ws-1",
      contactId: "c-1",
      contactName: "Carlos",
      contactEmail: null,
      userMessage: "Pode ser dia 16 às 14h, meu email é carlos@cliente.com",
      appUrl: "https://app.example.com",
      createAppointmentFn: mockCreate,
      hasRecentAppointmentFn: async () => null,
      sendInviteEmailFn: vi.fn().mockResolvedValue({
        sent: true,
        provider: "resend",
        recipients: ["carlos@cliente.com"],
      }),
    });

    expect(processed.scheduled).toBe(true);
    expect(processed.reply).toContain("📅 Data e horário:");
    expect(processed.reply).toContain("👤 Organizador: Empresa Exemplo (comercial@empresa-exemplo.com)");
    expect(processed.reply).toContain("✉️ Convite enviado para: carlos@cliente.com");
    expect(processed.reply).toContain("[[CALENDAR_CTA:Confirmar convite na agenda|carlos@cliente.com]]");
    expect(processed.reply).not.toContain("/api/public/appointments/appt-99/ics?t=");
    expect(processed.reply).not.toContain("action=TEMPLATE");

    // Testa gerador .ics puro
    const rawIcs = buildAppointmentIcs({
      uid: "appt-99",
      title: "Reunião Comercial com Carlos",
      startTime: "2026-12-16T17:00:00.000Z",
      endTime: "2026-12-16T17:30:00.000Z",
      organizerName: "Empresa Exemplo",
      organizerEmail: "comercial@empresa-exemplo.com",
      attendeeName: "Carlos",
      attendeeEmail: "carlos@cliente.com",
    });
    expect(rawIcs).toContain("BEGIN:VCALENDAR");
    expect(rawIcs).toContain("METHOD:REQUEST");
    expect(rawIcs).toContain('ORGANIZER;CN="Empresa Exemplo":mailto:comercial@empresa-exemplo.com');
    expect(rawIcs).toContain(
      'ATTENDEE;CN="Carlos";ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:carlos@cliente.com',
    );

    // Testa rota GET /api/public/appointments/[id]/ics com token válido e inválido
    const signedUrl = buildSignedAppointmentIcsUrl({
      appointmentId: "appt-99",
      workspaceId: "ws-1",
      attendeeEmail: "carlos@cliente.com",
      attendeeName: "Carlos",
      organizerEmail: "comercial@empresa-exemplo.com",
      organizerName: "Empresa Exemplo",
      appUrl: "https://app.example.com",
    });

    const okRes = await getAppointmentIcsRoute(new NextRequest(signedUrl), {
      params: Promise.resolve({ id: "appt-99" }),
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("content-type")).toContain("text/calendar");
    expect(okRes.headers.get("content-type")).toContain("method=REQUEST");
    const body = await okRes.text();
    expect(body).toContain('ORGANIZER;CN="Empresa Exemplo":mailto:comercial@empresa-exemplo.com');
    expect(body).toContain("ATTENDEE;");
    expect(body).toContain("mailto:carlos@cliente.com");

    const badRes = await getAppointmentIcsRoute(
      new NextRequest("https://app.example.com/api/public/appointments/appt-99/ics?t=token-invalido"),
      { params: Promise.resolve({ id: "appt-99" }) },
    );
    expect(badRes.status).toBe(401);
  });

  it("cancela reunião via [[CANCEL_SCHEDULE]] na aplicação/agenda e dispara e-mail às partes", async () => {
    const mockCancel = vi.fn().mockResolvedValue({ ok: true, syncedExternal: true });
    const mockSendCancel = vi.fn().mockResolvedValue({ sent: true, provider: "smtp", recipients: ["lead@empresa.com"] });

    const res = await processScheduleTagsInReply({
      reply: "Entendido! Cancelei nossa reunião conforme solicitado. [[CANCEL_SCHEDULE:Solicitado pelo lead]]",
      workspaceId: "ws-1",
      contactId: "c-1",
      contactName: "Mariana",
      contactEmail: "lead@empresa.com",
      userMessage: "Preciso cancelar nossa reunião",
      cancelAppointmentFn: mockCancel,
      sendCancelEmailFn: mockSendCancel,
      getUpcomingAppointmentFn: async () => ({
        id: "appt-cancel-1",
        workspace_id: "ws-1",
        calendar_connection_id: null,
        contact_id: "c-1",
        title: "Reunião Comercial com Mariana",
        description: null,
        start_time: "2026-12-18T13:00:00.000Z",
        end_time: "2026-12-18T13:30:00.000Z",
        meeting_url: null,
        provider_event_id: null,
        status: "scheduled",
        created_at: new Date().toISOString(),
      }),
    });

    expect(res.cancelled).toBe(true);
    expect(res.appointmentId).toBe("appt-cancel-1");
    expect(res.reply).not.toContain("[[CANCEL_SCHEDULE");
    expect(mockCancel).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      appointmentId: "appt-cancel-1",
      action: "cancel",
    });
    expect(mockSendCancel).toHaveBeenCalledTimes(1);
    expect(mockSendCancel.mock.calls[0][0].attendeeEmail).toBe("lead@empresa.com");
    expect(mockSendCancel.mock.calls[0][0].icsCancelContent).toContain("METHOD:CANCEL");
  });

  it("corrige e-mail via [[UPDATE_SCHEDULE_EMAIL]] cancelando convite anterior e enviando ao novo e-mail", async () => {
    const mockCancel = vi.fn().mockResolvedValue({ ok: true, syncedExternal: true });
    const mockCreate = vi.fn().mockResolvedValue({
      id: "appt-new-2",
      workspace_id: "ws-1",
      calendar_connection_id: null,
      contact_id: "c-1",
      title: "Reunião Comercial com Mariana",
      description: null,
      start_time: "2026-12-18T13:00:00.000Z",
      end_time: "2026-12-18T13:30:00.000Z",
      meeting_url: null,
      provider_event_id: null,
      status: "scheduled",
      created_at: new Date().toISOString(),
    });
    const mockSendCancel = vi.fn().mockResolvedValue({ sent: true, provider: "smtp", recipients: ["errado@empresa.com"] });
    const mockSendInvite = vi.fn().mockResolvedValue({ sent: true, provider: "smtp", recipients: ["correto@empresa.com"] });

    const res = await processScheduleTagsInReply({
      reply: "Sem problemas! Já cancelei o convite anterior e enviei um novo para correto@empresa.com.\n[[UPDATE_SCHEDULE_EMAIL:correto@empresa.com]]",
      workspaceId: "ws-1",
      contactId: "c-1",
      contactName: "Mariana",
      contactEmail: "errado@empresa.com",
      channel: "webchat",
      userMessage: "O email estava errado, o certo é correto@empresa.com",
      cancelAppointmentFn: mockCancel,
      createAppointmentFn: mockCreate,
      sendCancelEmailFn: mockSendCancel,
      sendInviteEmailFn: mockSendInvite,
      getUpcomingAppointmentFn: async () => ({
        id: "appt-old-1",
        workspace_id: "ws-1",
        calendar_connection_id: null,
        contact_id: "c-1",
        title: "Reunião Comercial com Mariana",
        description: null,
        start_time: "2026-12-18T13:00:00.000Z",
        end_time: "2026-12-18T13:30:00.000Z",
        meeting_url: null,
        provider_event_id: null,
        status: "scheduled",
        created_at: new Date().toISOString(),
      }),
    });

    expect(res.scheduled).toBe(true);
    expect(res.emailUpdated).toBe(true);
    expect(res.appointmentId).toBe("appt-new-2");
    expect(mockCancel).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      appointmentId: "appt-old-1",
      action: "cancel",
    });
    expect(mockSendCancel).toHaveBeenCalledTimes(1);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[0][0].attendeeEmail).toBe("correto@empresa.com");
    expect(mockSendInvite).toHaveBeenCalledTimes(1);
    expect(res.reply).toContain("✉️ Convite enviado para: correto@empresa.com");
    expect(res.reply).toContain("[[CALENDAR_CTA:Confirmar convite na agenda|correto@empresa.com]]");
    expect(res.reply).not.toContain("[[UPDATE_SCHEDULE_EMAIL");
  });
});
