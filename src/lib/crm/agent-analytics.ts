export type ConversationTopic =
  | "status"
  | "segunda_via"
  | "agendamento"
  | "suporte_tecnico"
  | "comercial"
  | "duvida_geral"
  | "outros";

export const TOPIC_LABELS: Record<ConversationTopic, string> = {
  status: "Status / Acompanhamento",
  segunda_via: "2ª Via / Boleto",
  agendamento: "Agendamento / Visita",
  suporte_tecnico: "Suporte / Manutenção",
  comercial: "Comercial / Locação",
  duvida_geral: "Dúvida Geral",
  outros: "Outros",
};

export const TOPIC_COLORS: Record<ConversationTopic, string> = {
  status: "#2563eb",
  segunda_via: "#d97706",
  agendamento: "#7c3aed",
  suporte_tecnico: "#e11d48",
  comercial: "#059669",
  duvida_geral: "#0284c7",
  outros: "#71717a",
};

function norm(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

const TOPIC_RULES: { topic: ConversationTopic; keywords: string[] }[] = [
  {
    topic: "segunda_via",
    keywords: ["2a via", "segunda via", "boleto", "fatura", "codigo de barras", "pix", "vencimento", "pagamento", "cobranca"],
  },
  {
    topic: "status",
    keywords: ["status", "andamento", "protocolo", "acompanhar", "meu chamado", "numero do chamado", "previsao"],
  },
  {
    topic: "agendamento",
    keywords: ["agendar", "agendamento", "marcar horario", "visita", "reuniao", "disponibilidade", "horario disponivel"],
  },
  {
    topic: "suporte_tecnico",
    keywords: [
      "vazamento", "cano", "agua", "lampada", "eletrica", "energia", "ar-condicionado",
      "ar condicionado", "bombeiro", "extintor", "manutencao", "quebrou", "chamado", "defeito", "reparo", "doca",
    ],
  },
  {
    topic: "comercial",
    keywords: ["alugar", "locacao", "comprar", "loja disponivel", "espaco", "quiosque", "orcamento", "proposta", "preco", "valor"],
  },
  {
    topic: "duvida_geral",
    keywords: ["horario de funcionamento", "endereco", "onde fica", "estacionamento", "evento", "promocao", "cinema", "aberto"],
  },
];

/**
 * Classifica o assunto da conversa em O(1) sem custo de LLM.
 */
export function classifyConversationTopic(text?: string | null): ConversationTopic {
  if (!text?.trim()) return "outros";
  const t = norm(text);
  for (const rule of TOPIC_RULES) {
    if (rule.keywords.some((kw) => t.includes(kw))) {
      return rule.topic;
    }
  }
  return "outros";
}

export interface AnalyticsConversationRow {
  id: string;
  status: string;
  channel?: string | null;
  topic?: string | null;
  first_inbound_at?: string | null;
  first_response_at?: string | null;
  resolved_at?: string | null;
  human_handoff?: boolean | null;
  reopen_count?: number | null;
  created_at?: string | null;
  last_message_at?: string | null;
}

export interface TopicMetricRow {
  topic: ConversationTopic;
  label: string;
  color: string;
  total: number;
  resolved: number;
  autonomousResolved: number;
  autonomousPct: number;
  avgFirstResponseSec: number | null;
  avgResolutionMin: number | null;
  reopenedCount: number;
  reopenPct: number;
  estimatedCostUsd: number;
  costPerResultUsd: number | null;
}

export interface AgentAnalyticsSummary {
  totalConversations: number;
  resolvedCount: number;
  autonomousResolvedCount: number;
  autonomousPct: number;
  avgFirstResponseSec: number | null;
  avgResolutionMin: number | null;
  reopenedConversations: number;
  totalReopens: number;
  reopenRatePct: number;
  totalAiCostUsd: number;
  costPerResultUsd: number | null;
  byTopic: TopicMetricRow[];
}

export function computeAgentAnalytics(
  convs: AnalyticsConversationRow[],
  totalAiCostUsd: number,
): AgentAnalyticsSummary {
  const totalConversations = convs.length;
  let resolvedCount = 0;
  let autonomousResolvedCount = 0;
  let reopenedConversations = 0;
  let totalReopens = 0;

  let frSumSec = 0;
  let frCount = 0;
  let resSumMin = 0;
  let resCount = 0;

  const topicMap = new Map<
    ConversationTopic,
    {
      total: number;
      resolved: number;
      autonomousResolved: number;
      frSumSec: number;
      frCount: number;
      resSumMin: number;
      resCount: number;
      reopened: number;
    }
  >();

  for (const c of convs) {
    const rawTopic = c.topic as ConversationTopic | undefined;
    const topic: ConversationTopic = rawTopic && rawTopic in TOPIC_LABELS ? rawTopic : "outros";

    const bucket = topicMap.get(topic) ?? {
      total: 0,
      resolved: 0,
      autonomousResolved: 0,
      frSumSec: 0,
      frCount: 0,
      resSumMin: 0,
      resCount: 0,
      reopened: 0,
    };

    bucket.total += 1;

    const isResolved = c.status === "closed" || Boolean(c.resolved_at);
    const isAutonomous = isResolved && !c.human_handoff;
    if (isResolved) {
      resolvedCount += 1;
      bucket.resolved += 1;
    }
    if (isAutonomous) {
      autonomousResolvedCount += 1;
      bucket.autonomousResolved += 1;
    }

    const reopens = Math.max(0, Number(c.reopen_count) || 0);
    if (reopens > 0) {
      reopenedConversations += 1;
      totalReopens += reopens;
      bucket.reopened += 1;
    }

    const startIso = c.first_inbound_at || c.created_at;
    if (startIso && c.first_response_at) {
      const diffSec = Math.max(0, (new Date(c.first_response_at).getTime() - new Date(startIso).getTime()) / 1000);
      if (Number.isFinite(diffSec) && diffSec < 7 * 86400) {
        frSumSec += diffSec;
        frCount += 1;
        bucket.frSumSec += diffSec;
        bucket.frCount += 1;
      }
    }

    const endIso = c.resolved_at || (c.status === "closed" ? c.last_message_at : null);
    if (startIso && endIso) {
      const diffMin = Math.max(0, (new Date(endIso).getTime() - new Date(startIso).getTime()) / 60_000);
      if (Number.isFinite(diffMin) && diffMin < 30 * 1440) {
        resSumMin += diffMin;
        resCount += 1;
        bucket.resSumMin += diffMin;
        bucket.resCount += 1;
      }
    }

    topicMap.set(topic, bucket);
  }

  const byTopic: TopicMetricRow[] = [...topicMap.entries()]
    .map(([topic, b]) => {
      // Rateio proporcional do custo total por volume do assunto
      const share = totalConversations > 0 ? b.total / totalConversations : 0;
      const topicCost = totalAiCostUsd * share;
      return {
        topic,
        label: TOPIC_LABELS[topic],
        color: TOPIC_COLORS[topic],
        total: b.total,
        resolved: b.resolved,
        autonomousResolved: b.autonomousResolved,
        autonomousPct: b.total > 0 ? Math.round((b.autonomousResolved / b.total) * 100) : 0,
        avgFirstResponseSec: b.frCount > 0 ? Math.round(b.frSumSec / b.frCount) : null,
        avgResolutionMin: b.resCount > 0 ? Math.round(b.resSumMin / b.resCount) : null,
        reopenedCount: b.reopened,
        reopenPct: b.total > 0 ? Math.round((b.reopened / b.total) * 100) : 0,
        estimatedCostUsd: topicCost,
        costPerResultUsd: b.resolved > 0 ? topicCost / b.resolved : null,
      };
    })
    .sort((a, b) => b.total - a.total);

  return {
    totalConversations,
    resolvedCount,
    autonomousResolvedCount,
    autonomousPct: totalConversations > 0 ? Math.round((autonomousResolvedCount / totalConversations) * 100) : 0,
    avgFirstResponseSec: frCount > 0 ? Math.round(frSumSec / frCount) : null,
    avgResolutionMin: resCount > 0 ? Math.round(resSumMin / resCount) : null,
    reopenedConversations,
    totalReopens,
    reopenRatePct: resolvedCount > 0 ? Math.round((reopenedConversations / resolvedCount) * 100) : 0,
    totalAiCostUsd,
    costPerResultUsd: resolvedCount > 0 ? totalAiCostUsd / resolvedCount : null,
    byTopic,
  };
}

export function formatSecondsCompact(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "—";
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export function formatMinutesCompact(min: number | null): string {
  if (min === null || !Number.isFinite(min)) return "—";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}
