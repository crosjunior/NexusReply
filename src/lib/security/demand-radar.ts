import "server-only";
import { admin } from "@/lib/supabase/admin";
import { callLlmWithUsage } from "@/lib/ai/client";
import { resolveActiveAiProvider } from "@/lib/ai/global-config";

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
 * Extrai de forma limpa qual item/termo/loja/serviço não foi encontrado a partir da pergunta.
 */
export function extractMissingItemFromQuestion(question: string, intent?: string | null): string {
  const clean = question.replace(/[?!.]+$/g, "").trim();
  if (!clean) return "Informação não localizada";

  const patterns: RegExp[] = [
    /(?:tem|possui|existe|há|ha)\s+(?:a\s+|o\s+)?(?:loja|quiosque|restaurante|serviço|servico|clinica|clínica)?\s*(?:da|do|de)?\s*(.+)$/i,
    /(?:onde\s+(?:fica|está|esta|encontro)|qual\s+(?:o|a)\s+(?:localização|localizacao|piso|andar|telefone|whatsapp|horário|horario)\s+(?:da|do|de)?)\s*(.+)$/i,
    /(?:quero\s+saber\s+sobre|informações?\s+sobre|informacoes?\s+sobre|procuro\s+(?:por\s+)?|busco\s+(?:por\s+)?)\s*(.+)$/i,
  ];

  for (const re of patterns) {
    const m = clean.match(re);
    const candidate = m?.[1]
      ?.replace(/(?:^|\s)(?:aí|ai|aqui|no shopping|na unidade)(?=$|[\s?!.,;:])/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (candidate && candidate.length >= 2) {
      return candidate.slice(0, 120);
    }
  }

  if (clean.length <= 80) return clean;
  if (intent) return `${clean.slice(0, 77)}... (${intent})`;
  return `${clean.slice(0, 97)}...`;
}

/**
 * Gera uma sugestão determinística de melhoria caso o provedor de IA não esteja disponível.
 */
export function buildDeterministicImprovementSuggestion(input: {
  question: string;
  missingItem?: string | null;
  intent?: string | null;
  channel?: string | null;
  agentReply?: string | null;
}): string {
  const item = (input.missingItem || extractMissingItemFromQuestion(input.question, input.intent)).trim();
  const intent = (input.intent ?? "").toLowerCase();

  if (intent.includes("diretorio") || intent.includes("loja")) {
    return (
      `1. Verificar se "${item}" faz parte do mix atual da unidade.\n` +
      `2. Se existir, cadastrar/atualizar no Diretório de Lojas com piso/localização, horário, telefone e apelidos de busca (sinônimos).\n` +
      `3. Caso não exista na unidade, publicar uma FAQ na Base de Conhecimento informando a indisponibilidade e sugerindo alternativas similares para que o Agente IA responda com precisão.`
    );
  }

  if (intent.includes("evento") || intent.includes("campanha") || intent.includes("programacao")) {
    return (
      `1. Conferir se há programação, evento ou campanha vigente relacionada a "${item}".\n` +
      `2. Cadastrar no módulo de Eventos/Campanhas com datas de vigência e link oficial.\n` +
      `3. Caso seja uma ação futura ou encerrada, registrar uma FAQ orientando o visitante sobre canais oficiais.`
    );
  }

  return (
    `1. Revisar a Base de Conhecimento / FAQ da unidade para incluir uma resposta oficial sobre "${item}".\n` +
    `2. Caso se trate de loja, serviço ou facilidade física, adicionar o termo "${item}" nas palavras-chave e apelidos do Diretório.\n` +
    `3. Após atualizar o conteúdo, testar novamente a pergunta "${input.question.slice(0, 120)}" no canal ${(input.channel || "site").toUpperCase()} para validar a resposta do Agente IA.`
  );
}

/**
 * Gera sugestão de melhoria utilizando o provedor de IA ativo do sistema (com fallback seguro).
 */
export async function generateAiImprovementSuggestion(input: {
  workspaceId: string;
  question: string;
  missingItem?: string | null;
  intent?: string | null;
  channel?: string | null;
  agentReply?: string | null;
}): Promise<string> {
  const missingItem = input.missingItem || extractMissingItemFromQuestion(input.question, input.intent);
  const fallback = buildDeterministicImprovementSuggestion({ ...input, missingItem });

  try {
    const provider = await resolveActiveAiProvider();
    if (!provider) return fallback;

    const userPrompt = [
      `Pergunta do usuário/visitante: "${input.question}"`,
      `Item não encontrado: "${missingItem}"`,
      `Canal: ${(input.channel || "site").toUpperCase()}`,
      input.intent ? `Intenção detectada: ${input.intent}` : null,
      input.agentReply ? `O que o agente respondeu: "${input.agentReply.slice(0, 500)}"` : null,
      "",
      "Forneça uma sugestão prática e objetiva (em português do Brasil, até 4 tópicos curtos) de como a equipe da empresa pode resolver essa lacuna na Base de Conhecimento, Diretório ou atendimento, incluindo uma proposta breve de resposta oficial caso aplicável.",
    ]
      .filter(Boolean)
      .join("\n");

    const res = await callLlmWithUsage({
      provider: provider.provider,
      apiKey: provider.apiKey,
      model: provider.model,
      baseUrl: provider.baseUrl,
      systemPrompt:
        "Você é um especialista em gestão de conhecimento e melhoria contínua de atendimento omnichannel com IA para shoppings e empreendimentos. Seja direto, prático e claro, sem rodeios.",
      history: [{ role: "user", content: userPrompt }],
      temperature: 0.3,
      maxTokens: 380,
      timeoutMs: 12_000,
      workspaceId: input.workspaceId,
      source: "improvement_radar_suggestion",
      channel: input.channel ?? null,
    });

    const text = res.text?.trim();
    return text && text.length >= 20 ? text : fallback;
  } catch (err) {
    console.warn("[demand-radar] fallback na geração de sugestão IA:", err);
    return fallback;
  }
}

/**
 * Registra no Radar de Melhorias toda pergunta sem resposta (loja, serviço ou informação não encontrada).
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
  missingItem?: string | null;
  agentReply?: string | null;
  visitorName?: string | null;
  visitorIdentifier?: string | null;
}): Promise<void> {
  const cleanQuestion = opts.question.trim();
  if (cleanQuestion.length < 4) return;
  // Ignora cumprimentos curtos
  if (/^(?:oi|ol[áa]|bom dia|boa tarde|boa noite|ok|obrigad[oa]|tudo bem)[!?.]*$/i.test(cleanQuestion)) {
    return;
  }

  const normalized = normalizeDemandQuestion(cleanQuestion);
  if (!normalized) return;

  const missingItem = (opts.missingItem?.trim() || extractMissingItemFromQuestion(cleanQuestion, opts.intent)).slice(
    0,
    200,
  );
  const agentReply = opts.agentReply?.trim() ? opts.agentReply.trim().slice(0, 2000) : null;
  const visitorName = opts.visitorName?.trim() ? opts.visitorName.trim().slice(0, 160) : null;
  const visitorIdentifier = opts.visitorIdentifier?.trim() ? opts.visitorIdentifier.trim().slice(0, 160) : null;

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
      const richUpdate: Record<string, unknown> = {
        occurrences: Number(existing.occurrences ?? 1) + 1,
        last_asked_at: nowIso,
        updated_at: nowIso,
        ...(opts.contactId ? { contact_id: opts.contactId } : {}),
        ...(opts.conversationId ? { conversation_id: opts.conversationId } : {}),
        ...(missingItem ? { missing_item: missingItem } : {}),
        ...(agentReply ? { agent_reply: agentReply } : {}),
        ...(visitorName ? { visitor_name: visitorName } : {}),
        ...(visitorIdentifier ? { visitor_identifier: visitorIdentifier } : {}),
      };
      const { error: updErr } = await db
        .from("unanswered_demands")
        .update(richUpdate)
        .eq("id", existing.id);

      if (updErr && /column .* does not exist|schema cache/i.test(updErr.message ?? "")) {
        await db
          .from("unanswered_demands")
          .update({
            occurrences: Number(existing.occurrences ?? 1) + 1,
            last_asked_at: nowIso,
            ...(opts.contactId ? { contact_id: opts.contactId } : {}),
            ...(opts.conversationId ? { conversation_id: opts.conversationId } : {}),
          })
          .eq("id", existing.id);
      }
      return;
    }

    const richInsert: Record<string, unknown> = {
      workspace_id: opts.workspaceId,
      empreendimento_id: opts.empreendimentoId ?? null,
      contact_id: opts.contactId ?? null,
      conversation_id: opts.conversationId ?? null,
      channel: opts.channel ?? "whatsapp",
      question: cleanQuestion.slice(0, 600),
      normalized_question: normalized,
      intent: opts.intent ?? null,
      missing_item: missingItem,
      agent_reply: agentReply,
      visitor_name: visitorName,
      visitor_identifier: visitorIdentifier,
      occurrences: 1,
      status: "open",
      last_asked_at: nowIso,
      updated_at: nowIso,
    };

    const { error: insErr } = await db.from("unanswered_demands").insert(richInsert);
    if (insErr && /column .* does not exist|schema cache/i.test(insErr.message ?? "")) {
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
    }
  } catch (err) {
    console.warn("[demand-radar] falha isolada ao registrar melhoria:", err);
  }
}

export type DemandHistoryActionType =
  | "resolved"
  | "reopened"
  | "ignored"
  | "ai_suggestion_generated"
  | "ai_suggestion_authorized"
  | "ai_suggestion_rejected"
  | "note_added";

export interface DemandHistoryEntry {
  id: string;
  action: DemandHistoryActionType;
  resolution_note: string | null;
  ai_suggestion: string | null;
  ai_suggestion_authorized: boolean | null;
  target_type: string | null;
  created_resource_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  created_at: string;
}

export interface DemandRadarRow {
  id: string;
  workspace_id?: string;
  empreendimento_id?: string | null;
  empreendimento_nome?: string | null;
  contact_id?: string | null;
  conversation_id?: string | null;
  question: string;
  missing_item: string;
  agent_reply: string | null;
  visitor_name: string | null;
  visitor_identifier: string | null;
  channel: string;
  intent: string | null;
  occurrences: number;
  last_asked_at: string;
  created_at: string;
  status: "open" | "resolved" | "ignored";
  ai_suggestion: string | null;
  ai_suggestion_generated_at: string | null;
  ai_suggestion_authorized: boolean | null;
  ai_suggestion_authorized_by_name: string | null;
  ai_suggestion_authorized_at: string | null;
  resolution_note: string | null;
  resolved_at: string | null;
  resolved_by_name: string | null;
  history: DemandHistoryEntry[];
}

const RICH_DEMAND_SELECT =
  "id, workspace_id, empreendimento_id, contact_id, conversation_id, question, missing_item, agent_reply, visitor_name, visitor_identifier, channel, intent, occurrences, status, last_asked_at, created_at, ai_suggestion, ai_suggestion_generated_at, ai_suggestion_authorized, ai_suggestion_authorized_by_name, ai_suggestion_authorized_at, resolution_note, resolved_at, resolved_by_name";

const BASE_DEMAND_SELECT =
  "id, workspace_id, empreendimento_id, contact_id, conversation_id, question, channel, intent, occurrences, status, last_asked_at, created_at";

async function enrichDemandRows(
  rawRows: Array<Record<string, unknown>>,
): Promise<DemandRadarRow[]> {
  if (rawRows.length === 0) return [];
  const db = admin();

  const demandIds = rawRows.map((r) => String(r.id));
  const contactIds = Array.from(
    new Set(rawRows.map((r) => (r.contact_id ? String(r.contact_id) : "")).filter(Boolean)),
  );
  const empIds = Array.from(
    new Set(rawRows.map((r) => (r.empreendimento_id ? String(r.empreendimento_id) : "")).filter(Boolean)),
  );
  const convIdsNeedingReply = Array.from(
    new Set(
      rawRows
        .filter((r) => !r.agent_reply && r.conversation_id)
        .map((r) => String(r.conversation_id)),
    ),
  );

  const [contactsRes, empsRes, historyRes, msgsRes] = await Promise.all([
    contactIds.length > 0
      ? db
          .from("contacts")
          .select("id, name, username, phone_number, email")
          .in("id", contactIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    empIds.length > 0
      ? db.from("empreendimentos").select("id, nome").in("id", empIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    db
      .from("unanswered_demand_history")
      .select(
        "id, demand_id, action, resolution_note, ai_suggestion, ai_suggestion_authorized, target_type, created_resource_id, actor_name, actor_email, created_at",
      )
      .in("demand_id", demandIds)
      .order("created_at", { ascending: false })
      .limit(200)
      .then((res) => (res.error ? { data: [] as Array<Record<string, unknown>> } : res)),
    convIdsNeedingReply.length > 0
      ? db
          .from("messages")
          .select("conversation_id, direction, source, text, created_at")
          .in("conversation_id", convIdsNeedingReply)
          .order("created_at", { ascending: true })
          .limit(300)
          .then((res) => (res.error ? { data: [] as Array<Record<string, unknown>> } : res))
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);

  const contactMap = new Map<string, { name: string | null; identifier: string | null }>();
  for (const c of (contactsRes.data ?? []) as Array<Record<string, unknown>>) {
    const id = String(c.id);
    const name = typeof c.name === "string" && c.name.trim() ? c.name.trim() : null;
    const identifier =
      (typeof c.phone_number === "string" && c.phone_number.trim()) ||
      (typeof c.email === "string" && c.email.trim()) ||
      (typeof c.username === "string" && c.username.trim() ? `@${c.username.trim()}` : null) ||
      null;
    contactMap.set(id, { name, identifier });
  }

  const empMap = new Map<string, string>();
  for (const e of (empsRes.data ?? []) as Array<Record<string, unknown>>) {
    empMap.set(String(e.id), String(e.nome ?? ""));
  }

  const historyByDemand = new Map<string, DemandHistoryEntry[]>();
  for (const h of (historyRes.data ?? []) as Array<Record<string, unknown>>) {
    const dId = String(h.demand_id);
    const list = historyByDemand.get(dId) ?? [];
    list.push({
      id: String(h.id),
      action: (h.action as DemandHistoryActionType) ?? "note_added",
      resolution_note: typeof h.resolution_note === "string" ? h.resolution_note : null,
      ai_suggestion: typeof h.ai_suggestion === "string" ? h.ai_suggestion : null,
      ai_suggestion_authorized:
        typeof h.ai_suggestion_authorized === "boolean" ? h.ai_suggestion_authorized : null,
      target_type: typeof h.target_type === "string" ? h.target_type : null,
      created_resource_id: typeof h.created_resource_id === "string" ? h.created_resource_id : null,
      actor_name: typeof h.actor_name === "string" ? h.actor_name : null,
      actor_email: typeof h.actor_email === "string" ? h.actor_email : null,
      created_at: String(h.created_at),
    });
    historyByDemand.set(dId, list);
  }

  const msgsByConv = new Map<string, Array<{ direction: string; source: string; text: string }>>();
  for (const m of (msgsRes.data ?? []) as Array<Record<string, unknown>>) {
    const cid = String(m.conversation_id);
    const list = msgsByConv.get(cid) ?? [];
    list.push({
      direction: String(m.direction ?? ""),
      source: String(m.source ?? ""),
      text: String(m.text ?? ""),
    });
    msgsByConv.set(cid, list);
  }

  return rawRows.map((r) => {
    const id = String(r.id);
    const question = String(r.question ?? "");
    const intent = (r.intent as string | null) ?? null;
    const contactId = r.contact_id ? String(r.contact_id) : null;
    const conversationId = r.conversation_id ? String(r.conversation_id) : null;
    const empId = r.empreendimento_id ? String(r.empreendimento_id) : null;

    const contactInfo = contactId ? contactMap.get(contactId) : undefined;
    const visitorName =
      (typeof r.visitor_name === "string" && r.visitor_name.trim()) ||
      contactInfo?.name ||
      null;
    const visitorIdentifier =
      (typeof r.visitor_identifier === "string" && r.visitor_identifier.trim()) ||
      contactInfo?.identifier ||
      null;

    // Se `agent_reply` não estava gravado (registros antigos), recupera da conversa
    let agentReply =
      typeof r.agent_reply === "string" && r.agent_reply.trim() ? r.agent_reply.trim() : null;
    if (!agentReply && conversationId) {
      const msgs = msgsByConv.get(conversationId) ?? [];
      const normQ = normalizeDemandQuestion(question);
      let matchedIdx = -1;
      for (let i = msgs.length - 1; i >= 0; i--) {
        if (msgs[i].direction === "in" && normalizeDemandQuestion(msgs[i].text) === normQ) {
          matchedIdx = i;
          break;
        }
      }
      if (matchedIdx >= 0) {
        const nextOut = msgs.slice(matchedIdx + 1).find((m) => m.direction === "out" && m.text.trim());
        if (nextOut) agentReply = nextOut.text.trim();
      } else {
        const lastBot = [...msgs].reverse().find((m) => m.direction === "out" && m.text.trim());
        if (lastBot) agentReply = lastBot.text.trim();
      }
    }

    const missingItem =
      (typeof r.missing_item === "string" && r.missing_item.trim()) ||
      extractMissingItemFromQuestion(question, intent);

    return {
      id,
      workspace_id: r.workspace_id ? String(r.workspace_id) : undefined,
      empreendimento_id: empId,
      empreendimento_nome: empId ? empMap.get(empId) ?? null : null,
      contact_id: contactId,
      conversation_id: conversationId,
      question,
      missing_item: missingItem,
      agent_reply: agentReply,
      visitor_name: visitorName,
      visitor_identifier: visitorIdentifier,
      channel: String(r.channel ?? "whatsapp"),
      intent,
      occurrences: Number(r.occurrences ?? 1),
      last_asked_at: String(r.last_asked_at),
      created_at: String(r.created_at ?? r.last_asked_at),
      status: (r.status as "open" | "resolved" | "ignored") ?? "open",
      ai_suggestion: typeof r.ai_suggestion === "string" ? r.ai_suggestion : null,
      ai_suggestion_generated_at:
        typeof r.ai_suggestion_generated_at === "string" ? r.ai_suggestion_generated_at : null,
      ai_suggestion_authorized:
        typeof r.ai_suggestion_authorized === "boolean" ? r.ai_suggestion_authorized : null,
      ai_suggestion_authorized_by_name:
        typeof r.ai_suggestion_authorized_by_name === "string"
          ? r.ai_suggestion_authorized_by_name
          : null,
      ai_suggestion_authorized_at:
        typeof r.ai_suggestion_authorized_at === "string" ? r.ai_suggestion_authorized_at : null,
      resolution_note: typeof r.resolution_note === "string" ? r.resolution_note : null,
      resolved_at: typeof r.resolved_at === "string" ? r.resolved_at : null,
      resolved_by_name: typeof r.resolved_by_name === "string" ? r.resolved_by_name : null,
      history: historyByDemand.get(id) ?? [],
    };
  });
}

async function queryDemandRows(opts: {
  workspaceIds: string[];
  statuses: Array<"open" | "resolved" | "ignored">;
  empreendimentoId?: string | null;
  limit: number;
  orderBy: "occurrences" | "updated";
}): Promise<Array<Record<string, unknown>>> {
  if (opts.workspaceIds.length === 0) return [];
  const db = admin();

  const buildQuery = (selectCols: string, useUpdatedAt: boolean) => {
    let q = db
      .from("unanswered_demands")
      .select(selectCols)
      .in("workspace_id", opts.workspaceIds)
      .in("status", opts.statuses);
    if (opts.empreendimentoId) {
      q = q.or(`empreendimento_id.eq.${opts.empreendimentoId},empreendimento_id.is.null`);
    }
    if (opts.orderBy === "occurrences") {
      q = q.order("occurrences", { ascending: false }).order("last_asked_at", { ascending: false });
    } else if (useUpdatedAt) {
      q = q.order("resolved_at", { ascending: false, nullsFirst: false }).order("updated_at", { ascending: false });
    } else {
      q = q.order("last_asked_at", { ascending: false });
    }
    return q.limit(opts.limit);
  };

  const primary = await buildQuery(RICH_DEMAND_SELECT, true);
  if (!primary.error) {
    return (primary.data ?? []) as unknown as Array<Record<string, unknown>>;
  }

  const fallback = await buildQuery(BASE_DEMAND_SELECT, false);
  return (fallback.data ?? []) as unknown as Array<Record<string, unknown>>;
}

export async function listOpenUnansweredDemands(
  workspaceIds: string[],
  limit = 12,
  empreendimentoId?: string | null,
): Promise<DemandRadarRow[]> {
  const rows = await queryDemandRows({
    workspaceIds,
    statuses: ["open"],
    empreendimentoId,
    limit,
    orderBy: "occurrences",
  });
  return enrichDemandRows(rows);
}

export async function listImprovementRadarItems(opts: {
  workspaceIds: string[];
  empreendimentoId?: string | null;
  limitOpen?: number;
  limitHistory?: number;
}): Promise<{ openItems: DemandRadarRow[]; historyItems: DemandRadarRow[] }> {
  const [openRaw, histRaw] = await Promise.all([
    queryDemandRows({
      workspaceIds: opts.workspaceIds,
      statuses: ["open"],
      empreendimentoId: opts.empreendimentoId,
      limit: opts.limitOpen ?? 15,
      orderBy: "occurrences",
    }),
    queryDemandRows({
      workspaceIds: opts.workspaceIds,
      statuses: ["resolved", "ignored"],
      empreendimentoId: opts.empreendimentoId,
      limit: opts.limitHistory ?? 20,
      orderBy: "updated",
    }),
  ]);

  const [openItems, historyItems] = await Promise.all([
    enrichDemandRows(openRaw),
    enrichDemandRows(histRaw),
  ]);

  return { openItems, historyItems };
}

export async function getDemandRadarItemDetail(
  workspaceIds: string[],
  demandId: string,
): Promise<DemandRadarRow | null> {
  if (workspaceIds.length === 0 || !demandId) return null;
  const db = admin();

  let row: Record<string, unknown> | null = null;
  const primary = await db
    .from("unanswered_demands")
    .select(RICH_DEMAND_SELECT)
    .eq("id", demandId)
    .in("workspace_id", workspaceIds)
    .maybeSingle();

  if (!primary.error && primary.data) {
    row = primary.data as unknown as Record<string, unknown>;
  } else if (primary.error) {
    const fb = await db
      .from("unanswered_demands")
      .select(BASE_DEMAND_SELECT)
      .eq("id", demandId)
      .in("workspace_id", workspaceIds)
      .maybeSingle();
    if (fb.data) row = fb.data as unknown as Record<string, unknown>;
  }

  if (!row) return null;
  const enriched = await enrichDemandRows([row]);
  return enriched[0] ?? null;
}

export async function appendDemandHistory(entry: {
  workspaceId: string;
  demandId: string;
  action: DemandHistoryActionType;
  resolutionNote?: string | null;
  aiSuggestion?: string | null;
  aiSuggestionAuthorized?: boolean | null;
  targetType?: string | null;
  createdResourceId?: string | null;
  actorUserId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
}): Promise<void> {
  try {
    const db = admin();
    await db.from("unanswered_demand_history").insert({
      workspace_id: entry.workspaceId,
      demand_id: entry.demandId,
      action: entry.action,
      resolution_note: entry.resolutionNote ?? null,
      ai_suggestion: entry.aiSuggestion ?? null,
      ai_suggestion_authorized:
        typeof entry.aiSuggestionAuthorized === "boolean" ? entry.aiSuggestionAuthorized : null,
      target_type: entry.targetType ?? null,
      created_resource_id: entry.createdResourceId ?? null,
      actor_user_id: entry.actorUserId ?? null,
      actor_name: entry.actorName ?? null,
      actor_email: entry.actorEmail ?? null,
    });
  } catch (err) {
    console.warn("[demand-radar] falha isolada ao gravar histórico:", err);
  }
}
