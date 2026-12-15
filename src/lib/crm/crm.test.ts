import { describe, expect, it } from "vitest";
import { can, explain, normalizeProfile, wouldRemoveLastAdmin } from "./rbac";
import {
  addBusinessMinutes,
  computeDueDates,
  computePriority,
  evaluateSla,
  validatePriorityChange,
  validateTransition,
  DEFAULT_BUSINESS_HOURS,
} from "./sla";
import { forecastByMonth, isStale, validateStageTransition, weightedValue, type StageLike } from "./pipelines";
import { DEFAULT_RULES, DEFAULT_WEIGHTS, findProhibitedRules, rankLeads, scoreLead, validateWeights } from "./lead-scoring";
import { allConditionsMatch, interpolate, isSafeWebhookUrl, planActions } from "./automation";
import {
  autoMap,
  csvSafe,
  dedupeKey,
  isValidCnpj,
  mapRows,
  normalizeEmail,
  normalizePhone,
  parseCsv,
  parseMarkdownTable,
  parseMoney,
  parseTabular,
} from "./import";
import { buildBrandCssVars } from "../brand/theme";
import { formatProductDescription, parseProductDetails } from "./products";
import { currentMonthKey, estimateCostUsd, formatTokens, getModelPricing } from "../ai/pricing";
import {
  applyAreaTag,
  normalizeArea,
  OPERATIONAL_QUEUE_PRESETS,
  resolveChannelRouting,
  resolveConversationArea,
  stripAreaTags,
} from "./areas";
import { classifyTicketQueue, parseOpenTicketTag } from "./ticket-routing";
import { classifyConversationTopic, computeAgentAnalytics } from "./agent-analytics";
import { extractRichTextFromHtml, sha256Text, sortPriorityUrls } from "../knowledge/web-crawler";

describe("RBAC por perfil de acesso", () => {
  it("administrador administra tudo e atendente não acessa auditoria", () => {
    expect(can("administrador", "users", "C")).toBe(true);
    expect(can("administrador", "contacts", "D")).toBe(true); // A implica D
    expect(can("atendente", "audit", "R")).toBe(false);
    expect(can("diretor", "deals", "P")).toBe(true);
    expect(can("diretor", "deals", "U")).toBe(false);
  });

  it("normaliza papéis legados", () => {
    expect(normalizeProfile(undefined, "owner")).toBe("administrador");
    expect(normalizeProfile(undefined, "agent")).toBe("atendente");
    expect(normalizeProfile("gestor", "agent")).toBe("gestor");
  });

  it("simulador explica a decisão", () => {
    const e = explain("atendente", "audit", "R");
    expect(e.allowed).toBe(false);
    expect(e.reason).toContain("Negado");
    expect(explain("gestor", "tickets", "C").allowed).toBe(true);
  });

  it("impede remover o último administrador ativo", () => {
    const members = [
      { user_id: "a", access_profile: "administrador", status: "active" },
      { user_id: "b", access_profile: "atendente", status: "active" },
    ];
    expect(wouldRemoveLastAdmin(members, "a", { access_profile: "gestor" })).toBe(true);
    expect(wouldRemoveLastAdmin(members, "a", { removing: true })).toBe(true);
    expect(wouldRemoveLastAdmin(members, "b", { removing: true })).toBe(false);
    expect(
      wouldRemoveLastAdmin([...members, { user_id: "c", access_profile: "administrador", status: "active" }], "a", { removing: true }),
    ).toBe(false);
  });
});

describe("SLA e prioridade", () => {
  it("matriz impacto × urgência do PRD", () => {
    expect(computePriority("individual", "low")).toBe("P4");
    expect(computePriority("group", "critical")).toBe("P1");
    expect(computePriority("company", "medium")).toBe("P2");
    expect(computePriority("service_down", "low")).toBe("P2");
  });

  it("soma minutos úteis pulando noite e fim de semana (Brasília)", () => {
    // sexta 17:00 BRT = 20:00Z; +120 min úteis → segunda 10:00 BRT = 13:00Z
    const start = new Date("2026-12-04T20:00:00Z");
    const due = addBusinessMinutes(start, 120, DEFAULT_BUSINESS_HOURS);
    expect(due.toISOString()).toBe("2026-12-07T13:00:00.000Z");
  });

  it("P1 conta em minutos corridos", () => {
    const start = new Date("2026-12-05T02:00:00Z");
    const d = computeDueDates(start, { first_response_minutes: 15, resolution_minutes: 240, business_hours_only: false });
    expect(d.firstResponseDueAt.toISOString()).toBe("2026-12-05T02:15:00.000Z");
    expect(d.resolutionDueAt.toISOString()).toBe("2026-12-05T06:00:00.000Z");
  });

  it("níveis de alerta 50/75/90 e violação", () => {
    const createdAt = new Date("2026-01-01T00:00:00Z");
    const dueAt = new Date("2026-01-01T10:00:00Z");
    const at = (h: number) => evaluateSla({ createdAt, dueAt, status: "in_progress", now: new Date(createdAt.getTime() + h * 3600_000) });
    expect(at(2).state).toBe("ok");
    expect(at(5).state).toBe("warning_50");
    expect(at(8).state).toBe("warning_75");
    expect(at(9.5).state).toBe("warning_90");
    expect(at(11).state).toBe("breached");
    expect(evaluateSla({ createdAt, dueAt, status: "pending_customer", now: new Date("2026-01-01T09:00:00Z") }).state).toBe("paused");
    expect(
      evaluateSla({ createdAt, dueAt, status: "resolved", resolvedAt: new Date("2026-01-01T05:00:00Z") }).state,
    ).toBe("met");
  });

  it("resolução exige solução e P1 só reduz com motivo", () => {
    expect(validateTransition("in_progress", "resolved", {})).toMatch(/solução/);
    expect(validateTransition("in_progress", "resolved", { solution: "Reiniciado" })).toBeNull();
    expect(validateTransition("closed", "in_progress", {})).toMatch(/reaberto/);
    expect(validatePriorityChange("P1", "P3", "")).toMatch(/motivo/);
    expect(validatePriorityChange("P1", "P3", "Impacto menor")).toBeNull();
  });
});

describe("Funis e guardrails", () => {
  const stage = (over: Partial<StageLike>): StageLike => ({
    id: "s",
    name: "Etapa",
    position: 1,
    probability: 10,
    max_days: 5,
    required_fields: [],
    is_won: false,
    is_lost: false,
    ...over,
  });

  it("perda exige motivo e retrocesso exige justificativa", () => {
    expect(validateStageTransition({}, stage({ position: 1 }), stage({ position: 7, is_lost: true }), {}).ok).toBe(false);
    expect(validateStageTransition({}, stage({ position: 1 }), stage({ position: 7, is_lost: true }), { lostReason: "Preço" }).ok).toBe(true);
    expect(validateStageTransition({}, stage({ position: 3 }), stage({ position: 1 }), {}).ok).toBe(false);
    expect(validateStageTransition({}, stage({ position: 3 }), stage({ position: 1 }), { reason: "Cliente pediu revisão" }).ok).toBe(true);
  });

  it("bloqueia avanço sem campos obrigatórios", () => {
    const r = validateStageTransition({ value: 0 }, stage({ position: 1 }), stage({ position: 4, name: "Proposta", required_fields: ["value"] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Valor");
    expect(validateStageTransition({ value: 1000 }, stage({ position: 1 }), stage({ position: 4, required_fields: ["value"] })).ok).toBe(true);
  });

  it("aging, ponderado e forecast", () => {
    const now = new Date("2026-12-10T00:00:00Z");
    expect(isStale("2026-12-01T00:00:00Z", 5, now)).toBe(true);
    expect(isStale("2026-12-08T00:00:00Z", 5, now)).toBe(false);
    expect(weightedValue(10000, 60)).toBe(6000);
    const f = forecastByMonth([
      { value: 1000, probability: 50, expected_close_date: "2026-12-20", status: "open" },
      { value: 3000, probability: 10, expected_close_date: "2026-12-05", status: "open" },
      { value: 5000, probability: 100, expected_close_date: "2026-11-05", status: "won" },
    ]);
    expect(f).toEqual([{ month: "2026-12", total: 4000, weighted: 800, count: 2 }]);
  });
});

describe("Lead Intelligence", () => {
  it("pesos devem somar 100%", () => {
    expect(validateWeights(DEFAULT_WEIGHTS)).toBeNull();
    expect(validateWeights({ propensity: 50, value: 50, urgency: 10, fit: 0 })).toMatch(/100%/);
  });

  it("separa propensão e prioridade com reason codes", () => {
    const hot = scoreLead({
      days_since_interaction: 1,
      messages_in: 12,
      open_deals: 1,
      max_deal_value: 50000,
      has_email: true,
      has_phone: true,
      has_company: true,
      channel: "whatsapp",
      interest: "Loja no shopping",
      lead_source: "instagram",
      open_tickets: 0,
    });
    const cold = scoreLead({ days_since_interaction: 90, messages_in: 0, has_email: false });
    expect(hot.priority).toBeGreaterThan(cold.priority);
    expect(hot.propensity).toBeGreaterThan(cold.propensity);
    expect(hot.reasons.length).toBeGreaterThan(3);
    expect(hot.confidence).toBe("alta");
    expect(cold.recommendedAction).toMatch(/não descartar/);
  });

  it("bloqueia atributos sensíveis", () => {
    const rules = [...DEFAULT_RULES, { id: "x", label: "Religião", field: "religiao", op: "eq" as const, value: "x", points: 50, dimension: "fit" as const }];
    expect(findProhibitedRules(rules).map((r) => r.id)).toEqual(["x"]);
    const s = scoreLead({ religiao: "x" }, rules);
    expect(s.reasons.some((r) => r.label === "Religião")).toBe(false);
  });

  it("ranqueia e marca top 10%", () => {
    const ranked = rankLeads(Array.from({ length: 20 }, (_, i) => ({ id: i, priority: i * 5 })), 10);
    expect(ranked[0].priority).toBe(95);
    expect(ranked.filter((r) => r.topBucket)).toHaveLength(2);
    expect(ranked[19].rank).toBe(20);
  });
});

describe("Automações", () => {
  it("avalia condições e interpola ações", () => {
    const payload = { priority: "P1", subject: "Sistema fora", contact: { name: "Ana" }, tags: ["vip"] };
    expect(allConditionsMatch([{ field: "priority", op: "eq", value: "p1" }], payload)).toBe(true);
    expect(allConditionsMatch([{ field: "tags", op: "contains", value: "vip" }], payload)).toBe(true);
    expect(allConditionsMatch([{ field: "priority", op: "in", value: "P3,P4" }], payload)).toBe(false);
    expect(interpolate("Crítico: {{subject}} - {{contact.name}}", payload)).toBe("Crítico: Sistema fora - Ana");
    const steps = planActions({ actions: [{ type: "notify", params: { title: "Alerta {{subject}}" } }] }, payload);
    expect(steps[0].params.title).toBe("Alerta Sistema fora");
  });

  it("bloqueia webhooks inseguros (SSRF)", () => {
    expect(isSafeWebhookUrl("https://hooks.zapier.com/abc")).toBe(true);
    expect(isSafeWebhookUrl("http://example.com")).toBe(false);
    expect(isSafeWebhookUrl("https://127.0.0.1/x")).toBe(false);
    expect(isSafeWebhookUrl("https://192.168.0.10/x")).toBe(false);
    expect(isSafeWebhookUrl("https://localhost/x")).toBe(false);
  });
});

describe("Importação e qualidade de dados", () => {
  it("detecta delimitador, aspas e BOM", () => {
    const t = parseCsv('\uFEFFNome;E-mail;Telefone\n"Silva; Ana";ANA@X.COM;(11) 98765-4321\nBruno;bruno@y.com;\n');
    expect(t.delimiter).toBe(";");
    expect(t.headers).toEqual(["Nome", "E-mail", "Telefone"]);
    expect(t.rows[0][0]).toBe("Silva; Ana");
    expect(t.rows).toHaveLength(2);
  });

  it("mapeia colunas automaticamente e valida", () => {
    const t = parseCsv("Nome,Email,Celular\nAna,ana@x.com,11987654321\n,invalido,123\n");
    const map = autoMap(t.headers, "contacts");
    expect(Object.values(map)).toEqual(["name", "email", "phone_number"]);
    const rows = mapRows(t, map, "contacts");
    expect(rows[0].errors).toEqual([]);
    expect(rows[1].errors.length).toBeGreaterThanOrEqual(2);
  });

  it("normaliza e deduplica", () => {
    expect(normalizeEmail(" ANA@X.com ")).toBe("ana@x.com");
    expect(normalizePhone("(11) 98765-4321")).toBe("5511987654321");
    expect(normalizePhone("+55 11 98765-4321")).toBe("5511987654321");
    expect(dedupeKey("contacts", { email: "A@B.com" })).toBe("a@b.com");
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.111.111/1111-11")).toBe(false);
    expect(parseMoney("R$ 1.234,56")).toBe(1234.56);
    expect(parseMoney("1234.5")).toBe(1234.5);
  });

  it("markdown tabular e rejeição de markdown livre", () => {
    const md = "| Nome | Email |\n|---|---|\n| Ana | ana@x.com |";
    expect(parseMarkdownTable(md)?.rows).toEqual([["Ana", "ana@x.com"]]);
    expect("error" in parseTabular("# Título\nTexto livre", "notas.md")).toBe(true);
  });

  it("protege exportação contra CSV injection", () => {
    expect(csvSafe("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvSafe("a;b")).toBe('"a;b"');
    expect(csvSafe("normal")).toBe("normal");
  });
});

describe("Identidade da marca e catálogo genérico", () => {
  it("gera paleta CSS dinâmica a partir das cores da empresa", () => {
    expect(buildBrandCssVars("")).toEqual({});
    const vars = buildBrandCssVars("#0c4a6e", "#0284c7");
    expect(vars["--color-brand-600"]).toBe("#0c4a6e");
    expect(vars["--color-brand-secondary"]).toBe("#0284c7");
    expect(vars["--color-brand-25"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(vars["--color-brand-50"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(vars["--color-brand-400"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(vars["--color-brand-900"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(vars["--color-brand-950"]).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("extrai e serializa metadados genéricos de produtos com compatibilidade retroativa", () => {
    const desc = formatProductDescription("Unidade pronta para operação.", {
      availability_status: "negotiating",
      offer_type: "rent",
      subcategory: "Âncora",
      location: "1º Piso · Ala Kennedy",
      attributes: { "Área (ABL)": "1.781,91 m²", "Piso": "1º" },
      tags: ["ancora", "villamar"],
    });
    const parsed = parseProductDetails({ description: desc, kind: "product", recurrence: "monthly" });
    expect(parsed.availability_status).toBe("negotiating");
    expect(parsed.offer_type).toBe("rent");
    expect(parsed.subcategory).toBe("Âncora");
    expect(parsed.location).toBe("1º Piso · Ala Kennedy");
    expect(parsed.attributes["Área (ABL)"]).toBe("1.781,91 m²");
    expect(parsed.tags).toEqual(["ancora", "villamar"]);
    expect(parsed.summary).toBe("Unidade pronta para operação.");
  });
});

describe("Cálculo de custo e formatação de tokens de IA", () => {
  it("estima custos por modelo e formata valores", () => {
    const p = getModelPricing("gemini", "gemini-3.5-flash-lite");
    expect(p).toEqual({ inputPer1M: 0.1, outputPer1M: 0.4 });
    expect(estimateCostUsd("gemini", "gemini-3.5-flash-lite", 1_000_000, 1_000_000)).toBe(0.5);
    expect(formatTokens(1_500_000)).toBe("1,5M");
    expect(currentMonthKey(new Date("2026-12-07T14:00:00Z"))).toBe("2026-12");
  });
});

describe("Separação por áreas, tags e roteamento de canais", () => {
  it("resolve área pela coluna nativa ou fallback em conv_tags", () => {
    expect(normalizeArea("unknown")).toBe("commercial");
    expect(resolveConversationArea({ area: "relationship" })).toBe("relationship");
    expect(resolveConversationArea({ area: null, conv_tags: ["vip", "area:public"] })).toBe("public");
    expect(resolveConversationArea({ area: "commercial", conv_tags: ["area:relationship"] })).toBe("relationship");
    expect(applyAreaTag(["vip", "area:public"], "commercial")).toEqual(["vip", "area:commercial"]);
    expect(stripAreaTags(["vip", "area:commercial"])).toEqual(["vip"]);
  });

  it("resolve roteamento de canal via colunas ou settings.channel_routing", () => {
    expect(
      resolveChannelRouting(
        { id: "acc-1", default_area: null, default_queue_id: null },
        { channel_routing: { "acc-1": { area: "public", queue_id: "q-vis" } } },
      ),
    ).toEqual({ area: "public", areas: ["public"], queue_id: "q-vis", agent_id: null });
    expect(OPERATIONAL_QUEUE_PRESETS.some((p) => p.name.includes("Bombeiros"))).toBe(true);
  });

  it("apenas Administrador possui permissão de exclusão (D) em contatos, conversas e registros CRM", () => {
    const nonAdmins = ["diretor", "gestor", "supervisor", "coordenador", "analista", "atendente"] as const;
    const resources = ["contacts", "conversations", "companies", "deals", "tickets", "activities", "products"] as const;
    for (const p of nonAdmins) {
      for (const r of resources) {
        expect(can(p, r, "D")).toBe(false);
      }
    }
    for (const r of resources) {
      expect(can("administrador", r, "D")).toBe(true);
    }
  });
});

describe("Roteamento automático de chamados e comando OPEN_TICKET", () => {
  const queues = [
    { id: "q-ele", name: "Elétrica", area: "relationship" },
    { id: "q-hid", name: "Hidráulica & Encanamento", area: "relationship" },
    { id: "q-bom", name: "Bombeiros & Segurança", area: "relationship" },
    { id: "q-man", name: "Manutenção Predial", area: "relationship" },
    { id: "q-log", name: "Logística & Docas", area: "relationship" },
    { id: "q-com", name: "Comercial & Locação", area: "commercial" },
    { id: "q-rel", name: "Relacionamento Lojistas (B2B)", area: "relationship" },
    { id: "q-vis", name: "Visitantes & Público Geral", area: "public" },
  ];

  it("direciona energia/lâmpada para Elétrica e cano/vazamento para Hidráulica & Encanamento", () => {
    const rEle = classifyTicketQueue("Troca de lâmpada queimada e disjuntor", "Loja 12 sem energia elétrica", queues);
    expect(rEle.queue?.id).toBe("q-ele");
    expect(rEle.category).toBe("Elétrica");

    const rHid = classifyTicketQueue("Vazamento de água no cano da pia", "Cano estourado molhando o corredor", queues);
    expect(rHid.queue?.id).toBe("q-hid");
    expect(rHid.category).toBe("Hidráulica & Encanamento");

    const rBom = classifyTicketQueue("Extintor vencido e alarme disparando", "Cheiro de fumaça na doca", queues);
    expect(rBom.queue?.id).toBe("q-bom");
  });

  it("extrai corretamente o comando [[OPEN_TICKET:...]] da resposta da IA", () => {
    const parsed = parseOpenTicketTag(
      "Perfeito, já registrei seu chamado! [[OPEN_TICKET:Troca de lâmpada na loja 14|Lâmpadas do provador queimadas|individual|medium]]",
    );
    expect(parsed).toEqual({
      subject: "Troca de lâmpada na loja 14",
      description: "Lâmpadas do provador queimadas",
      impact: "individual",
      urgency: "medium",
      cleanReply: "Perfeito, já registrei seu chamado!",
    });
  });
});

describe("Analytics de eficiência e eficácia do Agente de Atendimento", () => {
  it("classifica assunto por palavras-chave sem custo de LLM", () => {
    expect(classifyConversationTopic("Quero a segunda via do boleto")).toBe("segunda_via");
    expect(classifyConversationTopic("Qual o status do meu chamado?")).toBe("status");
    expect(classifyConversationTopic("Quero agendar uma visita")).toBe("agendamento");
    expect(classifyConversationTopic("Tem vazamento de água no cano")).toBe("suporte_tecnico");
  });

  it("calcula KPIs de resolução autônoma, tempos, reabertura e custo por resultado", () => {
    const summary = computeAgentAnalytics(
      [
        {
          id: "1",
          status: "closed",
          topic: "segunda_via",
          first_inbound_at: "2026-12-07T10:00:00Z",
          first_response_at: "2026-12-07T10:00:10Z",
          resolved_at: "2026-12-07T10:05:00Z",
          human_handoff: false,
          reopen_count: 0,
        },
        {
          id: "2",
          status: "closed",
          topic: "segunda_via",
          first_inbound_at: "2026-12-07T11:00:00Z",
          first_response_at: "2026-12-07T11:00:20Z",
          resolved_at: "2026-12-07T11:15:00Z",
          human_handoff: true,
          reopen_count: 1,
        },
      ],
      1.0,
    );
    expect(summary.totalConversations).toBe(2);
    expect(summary.resolvedCount).toBe(2);
    expect(summary.autonomousResolvedCount).toBe(1);
    expect(summary.autonomousPct).toBe(50);
    expect(summary.avgFirstResponseSec).toBe(15);
    expect(summary.avgResolutionMin).toBe(10);
    expect(summary.reopenedConversations).toBe(1);
    expect(summary.reopenRatePct).toBe(50);
    expect(summary.costPerResultUsd).toBe(0.5);
  });
});

describe("Raspagem web recursiva e hash incremental de conhecimento", () => {
  it("extrai título, texto estruturado, JSON-LD e prioriza links de lojas/cinema/eventos", () => {
    const html = `
      <html>
        <head>
          <title>Shopping Villamar — Oficial</title>
          <script type="application/ld+json">{"@type":"ShoppingCenter","openingHours":"10:00-22:00"}</script>
        </head>
        <body>
          <h1>Horário de Funcionamento</h1>
          <p>Lojas das 10h às 22h</p>
          <a href="/politica-de-privacidade">Privacidade</a>
          <a href="/lojas">Lojas</a>
          <a href="/cinema">Cinema em Cartaz</a>
        </body>
      </html>
    `;
    const extracted = extractRichTextFromHtml(html, "https://shoppingvillamar.com.br/");
    expect(extracted.title).toContain("Shopping Villamar");
    expect(extracted.text).toContain("Lojas das 10h às 22h");
    expect(extracted.text).toContain("10:00-22:00");
    const sorted = sortPriorityUrls(extracted.links);
    expect(sorted[0]).toMatch(/\/lojas|\/cinema/);
    expect(sha256Text("abc")).toBe(sha256Text("abc"));
    expect(sha256Text("abc")).not.toBe(sha256Text("abcd"));
  });
});
