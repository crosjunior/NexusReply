import "server-only";
import { admin } from "../supabase/admin";
import { generateReply } from "../runtime/ai";
import { isFeatureEnabled } from "../workspace/feature-keys";
import { loadWorkspaceSettingsCached } from "../workspace/features";
import { notify } from "./audit";
import { runAutomations } from "./automation-runner";
import {
  computeQualificationScore,
  DEFAULT_EXAMPLE_QUALIFICATION_CONFIG,
  isCriticalHandoffMessage,
  isMissingP7SchemaError,
  type QualificationConfig,
  type QualificationCriterion,
} from "./qualification";
import { assignRoundRobin } from "./round-robin";
import { refreshContactLeadScore } from "./lead-scoring-realtime";

/** Carrega configuração de qualificação do workspace ou retorna defaults de exemplo. */
export async function loadQualificationConfig(workspaceId: string): Promise<QualificationConfig> {
  try {
    const { data, error } = await admin()
      .from("qualification_configs")
      .select("criteria, min_handoff_score, critical_queue_id")
      .eq("workspace_id", workspaceId)
      .maybeSingle();

    if (error) {
      if (!isMissingP7SchemaError(error)) {
        console.warn("[qualification] falha ao carregar config:", error.message);
      }
      return DEFAULT_EXAMPLE_QUALIFICATION_CONFIG;
    }

    if (!data) return DEFAULT_EXAMPLE_QUALIFICATION_CONFIG;

    const rawCriteria = Array.isArray(data.criteria) ? (data.criteria as QualificationCriterion[]) : [];
    const criteria = rawCriteria.length > 0 ? rawCriteria : DEFAULT_EXAMPLE_QUALIFICATION_CONFIG.criteria;
    const minScore =
      typeof data.min_handoff_score === "number" && Number.isFinite(data.min_handoff_score)
        ? Math.min(100, Math.max(1, Math.round(data.min_handoff_score)))
        : DEFAULT_EXAMPLE_QUALIFICATION_CONFIG.min_handoff_score;

    return {
      criteria,
      min_handoff_score: minScore,
      critical_queue_id: (data.critical_queue_id as string | null) ?? null,
      is_example: rawCriteria.length === 0,
    };
  } catch {
    return DEFAULT_EXAMPLE_QUALIFICATION_CONFIG;
  }
}

/** Carrega respostas já coletadas para a conversa (vazio se migration 0030 ausente). */
export async function loadQualificationAnswers(
  workspaceId: string,
  conversationId: string,
): Promise<{ answers: Record<string, string>; score: number; summary: string | null }> {
  try {
    const { data, error } = await admin()
      .from("qualification_responses")
      .select("answers, score, summary")
      .eq("workspace_id", workspaceId)
      .eq("conversation_id", conversationId)
      .maybeSingle();

    if (error || !data) {
      return { answers: {}, score: 0, summary: null };
    }
    const raw =
      data.answers && typeof data.answers === "object" && !Array.isArray(data.answers)
        ? (data.answers as Record<string, string>)
        : {};
    return {
      answers: raw,
      score: Number(data.score) || 0,
      summary: (data.summary as string | null) ?? null,
    };
  } catch {
    return { answers: {}, score: 0, summary: null };
  }
}

function buildDeterministicSummary(opts: {
  contactLabel: string;
  answers: Record<string, string>;
  score: number;
  reason: string;
  lastUserMessage: string;
}): string {
  const answerLines = Object.entries(opts.answers).map(([k, v]) => `- ${k}: ${v}`);
  return [
    `Lead: ${opts.contactLabel} | Nota de qualificação: ${opts.score}/100`,
    `Motivo da transferência: ${opts.reason}`,
    ...(answerLines.length > 0 ? ["Respostas coletadas:", ...answerLines] : []),
    `Última mensagem: "${opts.lastUserMessage.slice(0, 180)}"`,
    "Próximo passo: dar continuidade ao atendimento humano consultivo.",
  ].join("\n");
}

async function generateHandoffSummary(opts: {
  workspaceId: string;
  channel: "whatsapp" | "instagram";
  contactLabel: string;
  answers: Record<string, string>;
  score: number;
  reason: string;
  history: { role: "user" | "assistant"; content: string }[];
  lastUserMessage: string;
}): Promise<string> {
  const fallback = buildDeterministicSummary(opts);
  try {
    const answersText = Object.entries(opts.answers)
      .map(([k, v]) => `${k}: ${v}`)
      .join("; ");
    const transcript = opts.history
      .slice(-8)
      .map((t) => `${t.role === "user" ? "Lead" : "IA"}: ${t.content.slice(0, 200)}`)
      .join("\n");

    const prompt = [
      "Você é um assistente interno de CRM. Gere um resumo executivo curto em pt-BR (máx. 6 linhas) para o executivo que vai assumir o atendimento.",
      "Inclua exatamente: quem é o lead, o que procura, respostas-chave, nota de qualificação e próximos passos recomendados.",
      `Lead: ${opts.contactLabel} | Nota: ${opts.score}/100 | Motivo: ${opts.reason}`,
      answersText ? `Respostas estruturadas: ${answersText}` : "",
      transcript ? `Trecho recente:\n${transcript}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const text = await generateReply({
      systemPrompt: prompt,
      history: [{ role: "user", content: "Gere o resumo de handoff agora." }],
      channel: opts.channel,
      workspaceId: opts.workspaceId,
      source: "qualification_handoff_summary",
    });
    return text?.trim() ? text.trim().slice(0, 1500) : fallback;
  } catch {
    return fallback;
  }
}

export interface ProcessQualificationTurnInput {
  workspaceId: string;
  channel: "whatsapp" | "instagram";
  area?: string | null;
  contactId: string;
  contactLabel: string;
  conversationId: string;
  userMessage: string;
  history: { role: "user" | "assistant"; content: string }[];
  extractedAnswers: Record<string, string>;
  forceHandoff?: boolean;
  handoffReason?: string;
}

export interface ProcessQualificationTurnResult {
  score: number;
  handoffTriggered: boolean;
  summary: string | null;
  assignedUserId: string | null;
  criticalRouted: boolean;
}

/**
 * Persiste respostas extraídas de [[QUALIFY]], atualiza nota adicional no card do P2
 * e, ao atingir nota mínima ou handoff explícito/crítico, gera resumo IA, atribui via
 * round_robin (se ligado), roteia caso crítico e dispara `conversation_handoff`.
 * Toda falha é isolada para nunca interromper a resposta principal.
 */
export async function processQualificationTurn(
  input: ProcessQualificationTurnInput,
): Promise<ProcessQualificationTurnResult> {
  const db = admin();
  try {
    const wsSettings = await loadWorkspaceSettingsCached(input.workspaceId);
    const qualEnabled = isFeatureEnabled(wsSettings, "qualification_v2");
    const rrEnabled = isFeatureEnabled(wsSettings, "round_robin");

    if (!qualEnabled && !input.forceHandoff) {
      return { score: 0, handoffTriggered: false, summary: null, assignedUserId: null, criticalRouted: false };
    }

    const config = await loadQualificationConfig(input.workspaceId);
    const prev = await loadQualificationAnswers(input.workspaceId, input.conversationId);
    const mergedAnswers: Record<string, string> = { ...prev.answers, ...input.extractedAnswers };
    const scoreResult = computeQualificationScore(mergedAnswers, config.criteria);

    // Localiza card aberto do contato (criado pelo P2 ou manualmente)
    const { data: openDeal } = await db
      .from("deals")
      .select("id")
      .eq("workspace_id", input.workspaceId)
      .eq("contact_id", input.contactId)
      .eq("status", "open")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const dealId = openDeal?.id ? String(openDeal.id) : null;

    // Persiste respostas/score em qualification_responses + deals.qualification_score
    if (Object.keys(input.extractedAnswers).length > 0 || prev.score !== scoreResult.score) {
      const upResp = await db.from("qualification_responses").upsert(
        {
          workspace_id: input.workspaceId,
          contact_id: input.contactId,
          conversation_id: input.conversationId,
          deal_id: dealId,
          answers: mergedAnswers,
          score: scoreResult.score,
          summary: prev.summary,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "conversation_id" },
      );
      if (upResp.error && !isMissingP7SchemaError(upResp.error)) {
        console.warn("[qualification] falha ao salvar qualification_responses:", upResp.error.message);
      }

      if (dealId) {
        const upDeal = await db
          .from("deals")
          .update({ qualification_score: scoreResult.score, updated_at: new Date().toISOString() })
          .eq("id", dealId)
          .eq("workspace_id", input.workspaceId);
        if (upDeal.error && !isMissingP7SchemaError(upDeal.error)) {
          console.warn("[qualification] falha ao atualizar deals.qualification_score:", upDeal.error.message);
        }
      }

      try {
        await refreshContactLeadScore(input.workspaceId, input.contactId);
      } catch {
        // isolado
      }
    }

    const isCritical = isCriticalHandoffMessage(input.userMessage);
    const reachedMinScore = qualEnabled && scoreResult.score >= config.min_handoff_score && !prev.summary;
    const shouldHandoff = Boolean(input.forceHandoff) || reachedMinScore || (qualEnabled && isCritical);

    if (!shouldHandoff) {
      return {
        score: scoreResult.score,
        handoffTriggered: false,
        summary: prev.summary,
        assignedUserId: null,
        criticalRouted: false,
      };
    }

    const reason =
      input.handoffReason ||
      (isCritical
        ? "Caso crítico identificado (reclamação/jurídico/emergência)"
        : `Nota mínima de qualificação atingida (${scoreResult.score}/${config.min_handoff_score})`);

    const summary = await generateHandoffSummary({
      workspaceId: input.workspaceId,
      channel: input.channel,
      contactLabel: input.contactLabel,
      answers: mergedAnswers,
      score: scoreResult.score,
      reason,
      history: input.history,
      lastUserMessage: input.userMessage,
    });

    // Grava resumo em qualification_responses, deals e conversations (com degradação segura)
    await db
      .from("qualification_responses")
      .upsert(
        {
          workspace_id: input.workspaceId,
          contact_id: input.contactId,
          conversation_id: input.conversationId,
          deal_id: dealId,
          answers: mergedAnswers,
          score: scoreResult.score,
          summary,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "conversation_id" },
      )
      .then(() => undefined, () => undefined);

    if (dealId) {
      const dUp = await db
        .from("deals")
        .update({
          qualification_score: scoreResult.score,
          qualification_summary: summary,
          updated_at: new Date().toISOString(),
        })
        .eq("id", dealId)
        .eq("workspace_id", input.workspaceId);
      if (dUp.error && !isMissingP7SchemaError(dUp.error)) {
        console.warn("[qualification] falha ao gravar resumo no card:", dUp.error.message);
      }
    }

    const convPatch: Record<string, unknown> = {
      status: "human",
      unread_count: 1,
      human_handoff: true,
      qualification_summary: summary,
    };
    let criticalRouted = false;
    if (isCritical && config.critical_queue_id) {
      convPatch.queue_id = config.critical_queue_id;
      criticalRouted = true;
    }

    const cUp = await db
      .from("conversations")
      .update(convPatch)
      .eq("id", input.conversationId)
      .eq("workspace_id", input.workspaceId);
    if (cUp.error && isMissingP7SchemaError(cUp.error)) {
      const fallbackPatch = { ...convPatch };
      delete fallbackPatch.qualification_summary;
      await db
        .from("conversations")
        .update(fallbackPatch)
        .eq("id", input.conversationId)
        .eq("workspace_id", input.workspaceId);
    }

    // Distribuição por rodízio (somente se round_robin estiver ligado E brand_routing desligado)
    let assignedUserId: string | null = null;
    if (rrEnabled && !isFeatureEnabled(wsSettings, "brand_routing")) {
      const rr = await assignRoundRobin({
        workspaceId: input.workspaceId,
        area: input.area ?? "commercial",
        conversationId: input.conversationId,
        dealId,
      });
      assignedUserId = rr.assignedUserId;
    }

    await notify(input.workspaceId, {
      type: criticalRouted ? "handoff_critical" : "qualification_handoff",
      title: criticalRouted
        ? `Caso crítico encaminhado: ${input.contactLabel}`
        : `Lead qualificado (${scoreResult.score}/100): ${input.contactLabel}`,
      body: summary.slice(0, 900),
      link: `/app/inbox?conversation=${input.conversationId}`,
      severity: criticalRouted ? "critical" : "info",
      userId: assignedUserId,
    });

    // Dispara automação conversation_handoff quando o handoff foi iniciado pela qualificação (não duplicar quando já disparado por palavra-chave)
    if (!input.forceHandoff) {
      await runAutomations(
        input.workspaceId,
        "conversation_handoff",
        {
          channel: input.channel,
          contact_id: input.contactId,
          contact_name: input.contactLabel,
          qualification_score: scoreResult.score,
          qualification_summary: summary,
          assigned_user_id: assignedUserId,
          critical: criticalRouted,
        },
        { entityType: "conversation", entityId: input.conversationId },
      );
    }

    try {
      await refreshContactLeadScore(input.workspaceId, input.contactId);
    } catch {
      // isolado
    }

    return {
      score: scoreResult.score,
      handoffTriggered: true,
      summary,
      assignedUserId,
      criticalRouted,
    };
  } catch (err) {
    console.warn("[qualification] erro isolado em processQualificationTurn:", err);
    return { score: 0, handoffTriggered: false, summary: null, assignedUserId: null, criticalRouted: false };
  }
}
