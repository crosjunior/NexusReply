import "server-only";
import { admin } from "@/lib/supabase/admin";

export function normalizeDemandQuestion(question: string): string {
  return question
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

/**
 * Detecta se a resposta do agente indica ausência de informação/loja/serviço na base.
 */
export function isUnansweredAgentReply(replyText: string): boolean {
  const norm = replyText
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  return /\b(?:nao\s+(?:encontrei|consta|tenho|localizei|possuo)\s+(?:essa\s+informacao|essa\s+loja|esse\s+servico|registros?|dados?)|nao\s+esta\s+disponivel\s+na\s+(?:minha\s+)?base|nossa\s+equipe\s+pode\s+confirmar|posso\s+encaminhar\s+sua\s+duvida)\b/.test(
    norm,
  );
}

/**
 * Registra no Radar de Demandas toda pergunta sem resposta (loja, serviço ou informação não encontrada).
 * Agrupa perguntas equivalentes no mesmo workspace incrementando `occurrences` para manter o banco enxuto.
 */
export async function recordUnansweredDemand(opts: {
  workspaceId: string;
  empreendimentoId?: string | null;
  contactId?: string | null;
  conversationId?: string | null;
  channel?: string;
  question: string;
  intent?: string | null;
}): Promise<void> {
  const cleanQuestion = opts.question.trim();
  if (cleanQuestion.length < 4) return;
  // Ignora cumprimentos curtos
  if (/^(?:oi|ol[áa]|bom dia|boa tarde|boa noite|ok|obrigad[oa]|tudo bem)[!?.]*$/i.test(cleanQuestion)) {
    return;
  }

  const normalized = normalizeDemandQuestion(cleanQuestion);
  if (!normalized) return;

  try {
    const db = admin();
    const { data: existing, error: selErr } = await db
      .from("unanswered_demands")
      .select("id, occurrences")
      .eq("workspace_id", opts.workspaceId)
      .eq("normalized_question", normalized)
      .eq("status", "open")
      .limit(1)
      .maybeSingle();

    if (selErr && /relation .* does not exist|schema cache/i.test(selErr.message ?? "")) {
      return;
    }

    const nowIso = new Date().toISOString();
    if (existing) {
      await db
        .from("unanswered_demands")
        .update({
          occurrences: Number(existing.occurrences ?? 1) + 1,
          last_asked_at: nowIso,
          ...(opts.contactId ? { contact_id: opts.contactId } : {}),
          ...(opts.conversationId ? { conversation_id: opts.conversationId } : {}),
        })
        .eq("id", existing.id);
      return;
    }

    await db.from("unanswered_demands").insert({
      workspace_id: opts.workspaceId,
      empreendimento_id: opts.empreendimentoId ?? null,
      contact_id: opts.contactId ?? null,
      conversation_id: opts.conversationId ?? null,
      channel: opts.channel ?? "whatsapp",
      question: cleanQuestion.slice(0, 600),
      normalized_question: normalized,
      intent: opts.intent ?? null,
      occurrences: 1,
      status: "open",
      last_asked_at: nowIso,
    });
  } catch (err) {
    console.warn("[demand-radar] falha isolada ao registrar demanda:", err);
  }
}

export interface DemandRadarRow {
  id: string;
  question: string;
  channel: string;
  intent: string | null;
  occurrences: number;
  last_asked_at: string;
  status: "open" | "resolved" | "ignored";
}

export async function listOpenUnansweredDemands(
  workspaceIds: string[],
  limit = 12,
): Promise<DemandRadarRow[]> {
  if (workspaceIds.length === 0) return [];
  const db = admin();
  const { data, error } = await db
    .from("unanswered_demands")
    .select("id, question, channel, intent, occurrences, last_asked_at, status")
    .in("workspace_id", workspaceIds)
    .eq("status", "open")
    .order("occurrences", { ascending: false })
    .order("last_asked_at", { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return data.map((r) => ({
    id: String(r.id),
    question: String(r.question ?? ""),
    channel: String(r.channel ?? "whatsapp"),
    intent: (r.intent as string | null) ?? null,
    occurrences: Number(r.occurrences ?? 1),
    last_asked_at: String(r.last_asked_at),
    status: (r.status as "open" | "resolved" | "ignored") ?? "open",
  }));
}
