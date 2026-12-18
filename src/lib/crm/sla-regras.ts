import type { Priority, Urgency } from "./sla";

export type SlaPrioridade = "critica" | "alta" | "media" | "baixa";
export type SlaRegimeAtendimento = "24h" | "horario_comercial";

export interface SlaRegraRow {
  id: string;
  workspace_id?: string | null;
  empreendimento_id: string;
  categoria: string;
  palavras_chave: string[];
  prioridade: SlaPrioridade;
  prazo_texto: string;
  prazo_horas_sla: number;
  regime_atendimento: SlaRegimeAtendimento;
  ativo: boolean;
}

export interface SlaDetectionResult {
  matched: boolean;
  regra: SlaRegraRow | null;
  categoria: string;
  prioridade: SlaPrioridade;
  prazoTexto: string;
  prazoHorasSla: number;
}

const PRIORITY_RANK: Record<SlaPrioridade, number> = {
  critica: 4,
  alta: 3,
  media: 2,
  baixa: 1,
};

export function normalizeSlaText(text: string): string {
  return (text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function slaPrioridadeToTicketPriority(prioridade: SlaPrioridade): Priority {
  switch (prioridade) {
    case "critica":
      return "P1";
    case "alta":
      return "P2";
    case "media":
      return "P3";
    case "baixa":
    default:
      return "P4";
  }
}

export function slaPrioridadeToUrgency(prioridade: SlaPrioridade): Urgency {
  switch (prioridade) {
    case "critica":
      return "critical";
    case "alta":
      return "high";
    case "media":
      return "medium";
    case "baixa":
    default:
      return "low";
  }
}

export const SLA_FALLBACK_RESULT: SlaDetectionResult = {
  matched: false,
  regra: null,
  categoria: "Geral",
  prioridade: "media",
  prazoTexto: "até 24 horas",
  prazoHorasSla: 24,
};

/**
 * Matcher determinístico (puro, sem banco) para `sla_regras`:
 * compara `palavras_chave` sem acento e case-insensitive; em caso de múltiplos matches,
 * prioriza maior severidade (`critica` > `alta` > `media` > `baixa`) e maior número de hits.
 */
export function matchSlaRuleFromList(
  rules: SlaRegraRow[],
  text: string,
): SlaDetectionResult {
  const normalized = normalizeSlaText(text);
  if (!normalized || !Array.isArray(rules) || rules.length === 0) {
    return { ...SLA_FALLBACK_RESULT };
  }

  let bestRule: SlaRegraRow | null = null;
  let bestRank = -1;
  let bestHits = 0;

  for (const rule of rules) {
    if (rule.ativo === false) continue;
    const keywords = Array.isArray(rule.palavras_chave) ? rule.palavras_chave : [];
    let hits = 0;
    for (const rawKw of keywords) {
      const kw = normalizeSlaText(rawKw);
      if (!kw) continue;
      if (normalized.includes(kw)) {
        hits++;
      }
    }
    if (hits === 0) continue;

    const rank = PRIORITY_RANK[rule.prioridade] ?? 1;
    if (rank > bestRank || (rank === bestRank && hits > bestHits)) {
      bestRule = rule;
      bestRank = rank;
      bestHits = hits;
    }
  }

  if (!bestRule) {
    return { ...SLA_FALLBACK_RESULT };
  }

  return {
    matched: true,
    regra: bestRule,
    categoria: bestRule.categoria,
    prioridade: bestRule.prioridade,
    prazoTexto: bestRule.prazo_texto,
    prazoHorasSla: Number(bestRule.prazo_horas_sla) || 24,
  };
}

/**
 * Consulta `sla_regras` ativas do empreendimento e retorna a regra aplicável ou fallback seguro de 24h.
 */
export async function detectSlaRuleForTicket(
  empreendimentoId: string | null | undefined,
  text: string,
): Promise<SlaDetectionResult> {
  if (!empreendimentoId || !text.trim()) {
    return { ...SLA_FALLBACK_RESULT };
  }

  try {
    const { admin } = await import("@/lib/supabase/admin");
    const db = admin();
    const { data, error } = await db
      .from("sla_regras")
      .select(
        "id, workspace_id, empreendimento_id, categoria, palavras_chave, prioridade, prazo_texto, prazo_horas_sla, regime_atendimento, ativo",
      )
      .eq("empreendimento_id", empreendimentoId)
      .eq("ativo", true);

    if (error || !data || data.length === 0) {
      return { ...SLA_FALLBACK_RESULT };
    }

    const rules: SlaRegraRow[] = data.map((r) => ({
      id: String(r.id),
      workspace_id: r.workspace_id ? String(r.workspace_id) : null,
      empreendimento_id: String(r.empreendimento_id),
      categoria: String(r.categoria),
      palavras_chave: Array.isArray(r.palavras_chave) ? r.palavras_chave.map(String) : [],
      prioridade: (r.prioridade as SlaPrioridade) ?? "media",
      prazo_texto: String(r.prazo_texto),
      prazo_horas_sla: Number(r.prazo_horas_sla) || 24,
      regime_atendimento: (r.regime_atendimento as SlaRegimeAtendimento) ?? "horario_comercial",
      ativo: Boolean(r.ativo),
    }));

    return matchSlaRuleFromList(rules, text);
  } catch (err) {
    console.warn("[sla-regras] falha ao consultar sla_regras, usando fallback 24h:", err);
    return { ...SLA_FALLBACK_RESULT };
  }
}

export interface TicketConfirmationCopyParams {
  ticketNumber: number | string;
  categoria: string;
  slaMatched: boolean;
  prazoTexto: string;
  prioridade?: SlaPrioridade;
  empreendimentoNome?: string | null;
  unidadeIdentificacao?: string | null;
  equipeNome?: string | null;
  attachedMediaCount?: number;
}

const PRIORIDADE_LABEL_PT: Record<SlaPrioridade, string> = {
  critica: "Crítica",
  alta: "Alta",
  media: "Média",
  baixa: "Baixa",
};

/**
 * Seção 5E — Copy oficial de confirmação de abertura de chamado:
 * - Variante com SLA identificado (`slaMatched = true`): informa protocolo, categoria, prioridade e prazo estimado da regra.
 * - Variante fallback (`slaMatched = false`): informa protocolo e previsão padrão de até 24 horas para triagem pela equipe.
 */
export function formatTicketConfirmationCopy(params: TicketConfirmationCopyParams): string {
  const protocolo = `#${params.ticketNumber}`;
  const localParts = [params.unidadeIdentificacao, params.empreendimentoNome].filter(Boolean);
  const localLine = localParts.length > 0 ? `\n• Unidade: *${localParts.join(" — ")}*` : "";
  const equipeLine = params.equipeNome ? `\n• Equipe direcionada: *${params.equipeNome}*` : "";
  const mediaLine =
    params.attachedMediaCount && params.attachedMediaCount > 0
      ? `\n• Anexos vinculados: *${params.attachedMediaCount} arquivo(s)*`
      : "";

  if (params.slaMatched) {
    const prioLabel = params.prioridade ? PRIORIDADE_LABEL_PT[params.prioridade] : "Média";
    return (
      `✅ *Chamado ${protocolo} aberto com sucesso!*\n\n` +
      `• Categoria: *${params.categoria}*\n` +
      `• Prioridade: *${prioLabel}*\n` +
      `• Prazo estimado de atendimento: *${params.prazoTexto}*` +
      `${localLine}${equipeLine}${mediaLine}\n\n` +
      `Você pode acompanhar o andamento a qualquer momento enviando *Meus chamados*.`
    );
  }

  return (
    `✅ *Chamado ${protocolo} aberto com sucesso!*\n\n` +
    `• Categoria: *${params.categoria || "Geral"}*\n` +
    `• Prazo estimado de retorno: *até 24 horas* (nossa equipe técnica fará a triagem e priorização)` +
    `${localLine}${equipeLine}${mediaLine}\n\n` +
    `Você pode acompanhar o andamento a qualquer momento enviando *Meus chamados*.`
  );
}
