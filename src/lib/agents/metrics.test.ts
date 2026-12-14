import { describe, expect, it } from "vitest";
import {
  activeIntervals,
  computeAgentDashboard,
  countWords,
  isUnanswered,
  parseSurveyRating,
  parseSurveyResolution,
  type InteractionRow,
} from "./metrics";

const T0 = Date.parse("2026-12-01T12:00:00Z");
const MIN = 60_000;
const at = (min: number) => new Date(T0 + min * MIN).toISOString();

function row(min: number, extra: Partial<InteractionRow> = {}): InteractionRow {
  return {
    conversation_id: "c1",
    channel: "whatsapp",
    question: "pergunta",
    answer_words: 10,
    unanswered: false,
    handoff: false,
    latency_ms: MIN,
    created_at: at(min),
    ...extra,
  };
}

describe("detecção de pergunta sem resposta", () => {
  it("conta base vazia e respostas que admitem não saber", () => {
    expect(isUnanswered({ answer: "O horário é 10h", kbHits: 0 })).toBe(true);
    expect(isUnanswered({ answer: "Essa informação não consta no momento.", kbHits: null })).toBe(true);
    expect(isUnanswered({ answer: "Não encontrei esse dado, fale com a equipe.", kbHits: 3 })).toBe(true);
    expect(isUnanswered({ answer: "Abrimos às 10h.", kbHits: 3 })).toBe(false);
  });

  it("conta palavras", () => {
    expect(countWords("  Abrimos às   10h ")).toBe(3);
    expect(countWords("")).toBe(0);
  });
});

describe("respostas da pesquisa", () => {
  it("lê a nota de 1 a 5", () => {
    expect(parseSurveyRating("5")).toBe(5);
    expect(parseSurveyRating("nota 4!")).toBe(4);
    expect(parseSurveyRating("10")).toBeNull();
    expect(parseSurveyRating("qual o horário de domingo?")).toBeNull();
  });

  it("lê se a dúvida foi resolvida", () => {
    expect(parseSurveyResolution("1")).toBe("total");
    expect(parseSurveyResolution("Parcialmente")).toBe("partial");
    expect(parseSurveyResolution("não")).toBe("none");
    expect(parseSurveyResolution("3 - Não foi resolvida")).toBe("none");
    expect(parseSurveyResolution("e o estacionamento?")).toBeNull();
  });
});

describe("períodos ativos do agente", () => {
  it("reconstrói ativo/pausado a partir do histórico", () => {
    const list = activeIntervals({
      events: [
        { action: "create", created_at: at(0) },
        { action: "pause", created_at: at(60) },
        { action: "activate", created_at: at(120) },
      ],
      currentStatus: "active",
      createdAt: at(0),
      from: T0,
      to: T0 + 180 * MIN,
    });
    expect(list).toEqual([
      [T0, T0 + 60 * MIN],
      [T0 + 120 * MIN, T0 + 180 * MIN],
    ]);
  });

  it("sem histórico usa o status atual", () => {
    const args = { events: [], createdAt: at(-1000), from: T0, to: T0 + 10 * MIN };
    expect(activeIntervals({ ...args, currentStatus: "paused" })).toEqual([]);
    expect(activeIntervals({ ...args, currentStatus: "active" })).toEqual([[T0, T0 + 10 * MIN]]);
  });
});

describe("computeAgentDashboard", () => {
  const dash = computeAgentDashboard({
    interactions: [
      row(1), // pergunta em 0, resposta em 1
      row(6), // cliente respondeu em 5 (esperou 4 min)
      row(100, { unanswered: true, question: "tem cinema?" }), // novo atendimento (> 30 min)
      row(101, { handoff: true, answer_words: 15 }),
      row(10, { conversation_id: "c2", channel: "instagram" }),
    ],
    surveys: [
      { status: "completed", rating: 5, resolution: "total" },
      { status: "completed", rating: 2, resolution: "none" },
      { status: "awaiting_rating", rating: null, resolution: null },
    ],
    statusEvents: [],
    currentStatus: "active",
    createdAt: at(-1000),
    from: T0,
    to: T0 + 200 * MIN,
  });

  it("conta consultas, respostas, palavras e transferências", () => {
    expect(dash.queries).toBe(5);
    expect(dash.conversations).toBe(2);
    expect(dash.answered).toBe(4);
    expect(dash.words).toBe(40);
    expect(dash.unanswered).toBe(1);
    expect(dash.handoffs).toBe(1);
    expect(dash.recentUnanswered[0].question).toBe("tem cinema?");
  });

  it("mede atendimentos, espera pelo cliente e ociosidade do agente", () => {
    expect(dash.sessions).toBe(3);
    expect(dash.customerWaitMs).toBe(4 * MIN + 0); // 0→1, cliente volta em 5; 99→100, cliente volta em 100
    // Ocupado: [0,6] ∪ [9,10] ∪ [99,101] = 9 min de 200
    expect(dash.activeMs).toBe(200 * MIN);
    expect(dash.agentIdleMs).toBe(191 * MIN);
  });

  it("resume a pesquisa com nota média, resolução e NPS", () => {
    expect(dash.survey.sent).toBe(3);
    expect(dash.survey.rated).toBe(2);
    expect(dash.survey.avgRating).toBe(3.5);
    expect(dash.survey.correct).toBe(1);
    expect(dash.survey.nps).toBe(0);
  });

  it("agrupa consultas por dia no fuso de Brasília", () => {
    expect(dash.daily.reduce((n, d) => n + d.queries, 0)).toBe(5);
    expect(dash.channels[0]).toEqual({ channel: "whatsapp", queries: 4 });
  });
});
