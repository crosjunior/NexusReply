/**
 * Indicadores do dashboard por agente e regras da pesquisa de satisfação.
 * Puro (sem I/O): usado pelo runtime, pela ação do dashboard e nos testes.
 */

/** Sem nova mensagem por este tempo, o atendimento é considerado encerrado. */
export const SESSION_GAP_MS = 30 * 60_000;

function normalize(text: string): string {
  return (text || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

export function countWords(text: string | null | undefined): number {
  const t = (text ?? "").trim();
  return t ? t.split(/\s+/).length : 0;
}

const REFUSAL_PATTERNS = [
  /nao (consta|encontrei|tenho (essa|esta|essas|estas)? ?informac)/,
  /nao (possuo|disponho|sei informar|consigo informar|tenho como informar)/,
  /sem (essa|esta) informacao/,
  /informac(ao|oes) (nao (consta|esta disponivel|estao disponiveis))/,
];

/** A resposta do agente admite que não tem a informação pedida. */
export function isRefusalAnswer(answer: string | null | undefined): boolean {
  const t = normalize(answer ?? "");
  return t.length > 0 && REFUSAL_PATTERNS.some((re) => re.test(t));
}

/** Pergunta sem resposta: a busca na base não trouxe nada ou o agente disse que não sabe. */
export function isUnanswered(opts: { answer: string | null | undefined; kbHits: number | null | undefined }): boolean {
  return opts.kbHits === 0 || isRefusalAnswer(opts.answer);
}

// ---------------------------------------------------------------------------
// Pesquisa de satisfação
// ---------------------------------------------------------------------------

export type SurveyResolution = "total" | "partial" | "none";

export const RESOLUTION_LABELS: Record<SurveyResolution, string> = {
  total: "Resolveu totalmente",
  partial: "Resolveu parcialmente",
  none: "Não resolveu",
};

export function surveyRatingPrompt(channel: string): string {
  const b = (s: string) => (channel === "whatsapp" ? `*${s}*` : s);
  return `Gostaria de lhe pedir sua contribuição para nossa avaliação de atendimento. Como você avalia a nossa conversa hoje?\nResponda com uma nota de ${b("1")} a ${b("5")} (1 = muito ruim, 5 = excelente). Sua opinião faz toda a diferença!`;
}

export const SURVEY_RESOLUTION_PROMPT =
  "Obrigado! E a sua dúvida foi resolvida?\n1 - Totalmente\n2 - Parcialmente\n3 - Não foi resolvida";

export const SURVEY_THANKS = "Obrigado pela avaliação! Ela nos ajuda a melhorar o atendimento.";

/** Lê a nota (1 a 5) de uma resposta curta como "5", "nota 4" ou "3!". */
export function parseSurveyRating(text: string | null | undefined): number | null {
  const t = normalize(text ?? "");
  if (!t || t.length > 20) return null;
  const m = t.match(/^\D*([1-5])\D*$/);
  return m ? Number(m[1]) : null;
}

/** Lê se a dúvida foi resolvida: "1"/"totalmente", "2"/"parcialmente", "3"/"não". */
export function parseSurveyResolution(text: string | null | undefined): SurveyResolution | null {
  const t = normalize(text ?? "").replace(/[.!]+$/, "");
  if (!t || t.length > 40) return null;
  const digit = t.match(/^\D*([1-3])\D*$/);
  if (digit) return (["total", "partial", "none"] as const)[Number(digit[1]) - 1];
  if (/^(sim|totalmente|total|resolveu|resolvida|foi resolvida)$/.test(t)) return "total";
  if (/parcial/.test(t)) return "partial";
  if (/^(nao|n|nao resolveu|nao foi resolvida)$/.test(t)) return "none";
  return null;
}

// ---------------------------------------------------------------------------
// Cálculo do dashboard
// ---------------------------------------------------------------------------

export interface InteractionRow {
  conversation_id: string | null;
  channel: string;
  question: string | null;
  answer_words: number;
  unanswered: boolean;
  handoff: boolean;
  latency_ms: number;
  created_at: string;
}

export interface SurveyRow {
  status: string;
  rating: number | null;
  resolution: SurveyResolution | null;
}

/** Eventos do histórico do agente (audit_logs): create, activate, pause. */
export interface StatusEvent {
  action: string;
  created_at: string;
}

export interface AgentDashboard {
  periodDays: number;
  queries: number;
  conversations: number;
  answered: number;
  words: number;
  avgWordsPerAnswer: number;
  unanswered: number;
  handoffs: number;
  avgLatencyMs: number | null;
  sessions: number;
  avgSessionMs: number | null;
  totalSessionMs: number;
  customerWaitMs: number;
  activeMs: number;
  agentIdleMs: number;
  survey: {
    sent: number;
    rated: number;
    avgRating: number | null;
    distribution: number[];
    resolution: Record<SurveyResolution, number>;
    correct: number;
    nps: number | null;
  };
  daily: Array<{ day: string; queries: number; unanswered: number }>;
  channels: Array<{ channel: string; queries: number }>;
  recentUnanswered: Array<{ question: string; created_at: string }>;
}

type Interval = [number, number];

function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Interval[] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

function intersect(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const [a1, a2] of a) {
    for (const [b1, b2] of b) {
      const s = Math.max(a1, b1);
      const e = Math.min(a2, b2);
      if (e > s) out.push([s, e]);
    }
  }
  return out;
}

const total = (list: Interval[]) => list.reduce((n, [a, b]) => n + (b - a), 0);

/** Períodos em que o agente esteve ativo dentro de [from, to]. */
export function activeIntervals(opts: {
  events: StatusEvent[];
  currentStatus: string;
  createdAt: string;
  from: number;
  to: number;
}): Interval[] {
  const start = Math.max(opts.from, Date.parse(opts.createdAt));
  if (start >= opts.to) return [];
  const events = opts.events
    .map((e) => ({ action: e.action, at: Date.parse(e.created_at) }))
    .filter((e) => ["create", "activate", "pause"].includes(e.action) && e.at <= opts.to)
    .sort((a, b) => a.at - b.at);

  const before = events.filter((e) => e.at <= start);
  const inside = events.filter((e) => e.at > start);
  let active: boolean;
  if (before.length > 0) active = before[before.length - 1].action !== "pause";
  else if (inside.length > 0) active = inside[0].action === "pause";
  else active = opts.currentStatus === "active";

  const out: Interval[] = [];
  let cursor = start;
  for (const e of inside) {
    const nowActive = e.action !== "pause";
    if (active && !nowActive) out.push([cursor, e.at]);
    if (!active && nowActive) cursor = e.at;
    active = nowActive;
  }
  if (active) out.push([cursor, opts.to]);
  return out;
}

const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function saoPauloDay(ms: number): string {
  return dayFormatter.format(new Date(ms));
}

export function computeAgentDashboard(input: {
  interactions: InteractionRow[];
  surveys: SurveyRow[];
  statusEvents: StatusEvent[];
  currentStatus: string;
  createdAt: string;
  from: number;
  to: number;
}): AgentDashboard {
  const rows = [...input.interactions].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

  // Atendimentos: interações da mesma conversa sem pausa maior que SESSION_GAP_MS
  const sessions: Interval[] = [];
  let customerWaitMs = 0;
  const byConversation = new Map<string, InteractionRow[]>();
  for (const r of rows) {
    const key = r.conversation_id ?? `solo:${r.created_at}`;
    byConversation.set(key, [...(byConversation.get(key) ?? []), r]);
  }
  for (const list of byConversation.values()) {
    let current: Interval | null = null;
    for (const r of list) {
      const replyAt = Date.parse(r.created_at);
      const askedAt = replyAt - Math.max(0, r.latency_ms);
      if (current && askedAt - current[1] <= SESSION_GAP_MS) {
        customerWaitMs += Math.max(0, askedAt - current[1]);
        current[1] = replyAt;
      } else {
        if (current) sessions.push(current);
        current = [askedAt, replyAt];
      }
    }
    if (current) sessions.push(current);
  }

  const active = activeIntervals({
    events: input.statusEvents,
    currentStatus: input.currentStatus,
    createdAt: input.createdAt,
    from: input.from,
    to: input.to,
  });
  const activeMs = total(active);
  const busyMs = total(mergeIntervals(intersect(mergeIntervals(sessions), active)));
  const totalSessionMs = sessions.reduce((n, [a, b]) => n + (b - a), 0);

  const answeredRows = rows.filter((r) => !r.handoff && r.answer_words > 0);
  const words = answeredRows.reduce((n, r) => n + r.answer_words, 0);
  const latencies = rows.map((r) => r.latency_ms).filter((v) => v > 0);

  // Barras por dia (fuso de Brasília), incluindo os dias sem movimento
  const daily = new Map<string, { queries: number; unanswered: number }>();
  for (let t = input.from; t <= input.to; t += 86_400_000) daily.set(saoPauloDay(t), { queries: 0, unanswered: 0 });
  daily.set(saoPauloDay(input.to), daily.get(saoPauloDay(input.to)) ?? { queries: 0, unanswered: 0 });
  const channels = new Map<string, number>();
  for (const r of rows) {
    const d = daily.get(saoPauloDay(Date.parse(r.created_at)));
    if (d) {
      d.queries++;
      if (r.unanswered) d.unanswered++;
    }
    channels.set(r.channel, (channels.get(r.channel) ?? 0) + 1);
  }

  const rated = input.surveys.filter((s) => typeof s.rating === "number") as Array<SurveyRow & { rating: number }>;
  const distribution = [1, 2, 3, 4, 5].map((n) => rated.filter((s) => s.rating === n).length);
  const resolution: Record<SurveyResolution, number> = { total: 0, partial: 0, none: 0 };
  for (const s of input.surveys) if (s.resolution) resolution[s.resolution]++;
  const promoters = distribution[4];
  const detractors = distribution[0] + distribution[1] + distribution[2];

  return {
    periodDays: Math.round((input.to - input.from) / 86_400_000),
    queries: rows.length,
    conversations: new Set(rows.map((r) => r.conversation_id).filter(Boolean)).size,
    answered: answeredRows.length,
    words,
    avgWordsPerAnswer: answeredRows.length ? Math.round(words / answeredRows.length) : 0,
    unanswered: rows.filter((r) => r.unanswered).length,
    handoffs: rows.filter((r) => r.handoff).length,
    avgLatencyMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null,
    sessions: sessions.length,
    avgSessionMs: sessions.length ? Math.round(totalSessionMs / sessions.length) : null,
    totalSessionMs,
    customerWaitMs,
    activeMs,
    agentIdleMs: Math.max(0, activeMs - busyMs),
    survey: {
      sent: input.surveys.length,
      rated: rated.length,
      avgRating: rated.length ? Math.round((rated.reduce((n, s) => n + s.rating, 0) / rated.length) * 10) / 10 : null,
      distribution,
      resolution,
      correct: resolution.total,
      nps: rated.length ? Math.round(((promoters - detractors) / rated.length) * 100) : null,
    },
    daily: Array.from(daily.entries()).map(([day, v]) => ({ day, ...v })),
    channels: Array.from(channels.entries())
      .map(([channel, queries]) => ({ channel, queries }))
      .sort((a, b) => b.queries - a.queries),
    recentUnanswered: rows
      .filter((r) => r.unanswered && r.question)
      .slice(-10)
      .reverse()
      .map((r) => ({ question: r.question as string, created_at: r.created_at })),
  };
}
