import "server-only";
import { admin } from "../supabase/admin";
import { buildAgentPrompt, findActiveAgentForChannel, matchesHandoffKeyword } from "../ai/agent-service";
import { createAppointment } from "../calendar/service";
import { processScheduleTagsInReply } from "../calendar/invite";
import { runCmsUnifiedAttendance } from "../cms/orchestrator";
import { resolveChannelRouting } from "../crm/areas";
import { extractQualifyTags } from "../crm/qualification";
import { runAutomations } from "../crm/automation-runner";
import { env } from "../env";
import { isFeatureEnabled } from "../workspace/feature-keys";
import { loadWorkspaceSettingsCached } from "../workspace/features";
import { extractSiteBridgeCode } from "../webchat/public-leads";
import { buildFallbackAttendanceReply, type WebchatFallbackContact } from "../webchat/fallback-helpers";
import { resolveWebchatFallbackContacts } from "../webchat/service-health";
import {
  enforceCharacterBudget,
  evaluateTurnPolicy,
  extractLeadDetailsFromUserMessage,
  extractLeadInfoTag,
  isGenericLeadName,
  resolveAgentConversationPolicy,
  type LeadIdentityState,
} from "../agents/conversation-policy";
import { generateReply } from "./ai";
import { isBotPaused, isContactOptedOut } from "./bot-control";
import { loadHistory } from "./effects";
import { recordAgentInteraction } from "./agent-metrics";
import { isUnansweredAgentReply, recordUnansweredDemand } from "../security/demand-radar";

export async function handleSiteAgentReply(opts: {
  workspaceId: string;
  contactId: string;
  conversationId: string;
  contactName?: string | null;
  userMessage: string;
}): Promise<{
  reply: string | null;
  handoff: boolean;
  contactName?: string | null;
  aiUnavailable?: boolean;
  fallbackContact?: WebchatFallbackContact;
}> {
  const db = admin();
  const startedAt = Date.now();
  const wsSettings = await loadWorkspaceSettingsCached(opts.workspaceId);

  const [{ data: contact }, { data: conv }] = await Promise.all([
    db
      .from("contacts")
      .select("id, name, email, company, fields, phone_number, opted_out_at")
      .eq("id", opts.contactId)
      .maybeSingle(),
    db
      .from("conversations")
      .select("id, status, bot_paused_until, empreendimento_id")
      .eq("id", opts.conversationId)
      .maybeSingle(),
  ]);

  if (!conv) return { reply: null, handoff: false };
  if (isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(contact as { opted_out_at?: string | null })) {
    return { reply: null, handoff: false };
  }
  if (isFeatureEnabled(wsSettings, "bot_control_v2") && isBotPaused(conv)) {
    return { reply: null, handoff: false };
  }
  if (conv.status !== "bot") {
    return { reply: null, handoff: false };
  }

  const webchatRouting = resolveChannelRouting(null, wsSettings, "webchat");
  const isMultiArea = webchatRouting.areas.length > 1;
  const agent = await findActiveAgentForChannel(opts.workspaceId, "webchat", {
    preferredAgentId: isMultiArea ? null : webchatRouting.agent_id,
    area: webchatRouting.area,
    areas: webchatRouting.areas,
  });

  if (agent && matchesHandoffKeyword(agent, opts.userMessage)) {
    const handoffMsg = "Certo! Estou transferindo seu atendimento para um especialista da equipe.";
    await db
      .from("conversations")
      .update({ status: "human", unread_count: 1, human_handoff: true })
      .eq("id", opts.conversationId)
      .eq("workspace_id", opts.workspaceId);
    await db.from("messages").insert({
      workspace_id: opts.workspaceId,
      conversation_id: opts.conversationId,
      direction: "out",
      source: "bot",
      kind: "text",
      text: handoffMsg,
    });
    await runAutomations(opts.workspaceId, "conversation_handoff", {
      entityType: "conversation",
      entityId: opts.conversationId,
      data: { channel: "site", contact_id: opts.contactId, message_text: opts.userMessage },
    });
    await recordAgentInteraction({
      workspaceId: opts.workspaceId,
      agentId: agent.id,
      conversationId: opts.conversationId,
      channel: "site",
      question: opts.userMessage,
      answer: handoffMsg,
      handoff: true,
      startedAt,
    });
    return { reply: handoffMsg, handoff: true };
  }

  const history = await loadHistory(opts.conversationId);
  if (history.at(-1)?.content !== opts.userMessage) {
    history.push({ role: "user", content: opts.userMessage });
  }

  const contactFields =
    contact?.fields && typeof contact.fields === "object"
      ? (contact.fields as Record<string, unknown>)
      : {};

  let leadState: LeadIdentityState = {
    name: !isGenericLeadName(opts.contactName)
      ? opts.contactName!.trim()
      : !isGenericLeadName(contact?.name as string | null)
        ? String(contact?.name).trim()
        : null,
    companyOrSegment:
      (typeof contact?.company === "string" && contact.company.trim()) ||
      (typeof contactFields.segment === "string" && contactFields.segment.trim()) ||
      null,
    email: (typeof contact?.email === "string" && contact.email.trim()) || null,
  };

  const persistLeadIdentity = async (patch: Partial<LeadIdentityState>) => {
    const dbPatch: Record<string, unknown> = {};
    const nextFields: Record<string, unknown> = { ...contactFields };
    let changed = false;

    if (patch.name && !isGenericLeadName(patch.name) && isGenericLeadName(leadState.name)) {
      leadState = { ...leadState, name: patch.name };
      dbPatch.name = patch.name;
      changed = true;
    }
    if (patch.companyOrSegment && !leadState.companyOrSegment) {
      leadState = { ...leadState, companyOrSegment: patch.companyOrSegment };
      dbPatch.company = patch.companyOrSegment;
      nextFields.segment = patch.companyOrSegment;
      dbPatch.fields = nextFields;
      changed = true;
    }
    if (patch.email && (!leadState.email || patch.email !== leadState.email)) {
      leadState = { ...leadState, email: patch.email };
      dbPatch.email = patch.email;
      changed = true;
    }

    if (!changed) return;
    try {
      await db.from("contacts").update(dbPatch).eq("id", opts.contactId).eq("workspace_id", opts.workspaceId);
      // Atualiza também o título do deal automático se ainda estiver genérico ("Visitante do Site")
      if (dbPatch.name) {
        await db
          .from("deals")
          .update({ title: `Lead ${String(dbPatch.name)} — Site`, updated_at: new Date().toISOString() })
          .eq("workspace_id", opts.workspaceId)
          .eq("contact_id", opts.contactId)
          .ilike("title", "%Visitante do Site%");
      }
    } catch (err) {
      console.warn("[site-agent-reply] falha silenciosa ao persistir dados do lead:", err);
    }
  };

  // 1) Extração determinística imediata (ex.: visitante respondeu nome/empresa/email nesta mensagem)
  const lastAssistantMsg = [...history].reverse().find((h) => h.role === "assistant")?.content ?? null;
  const userExtracted = extractLeadDetailsFromUserMessage({
    userMessage: opts.userMessage,
    lastAssistantMessage: lastAssistantMsg,
    currentLead: leadState,
  });
  await persistLeadIdentity(userExtracted);

  // Registra nota de avaliação (1-5) quando o visitante responde ao pedido de avaliação
  const conversationPolicy = resolveAgentConversationPolicy(agent?.guardrails);
  let pureRatingResponse: number | null = null;
  if (
    lastAssistantMsg &&
    /avalia(?:[cç][aã]o| este atendimento)|1 a 5/i.test(lastAssistantMsg) &&
    /^\s*(?:nota\s*)?([1-5])(?:\s*(?:estrelas?|\/\s*5))?\b/i.test(opts.userMessage)
  ) {
    const ratingMatch = opts.userMessage.match(/([1-5])/);
    if (ratingMatch) {
      const rating = Number(ratingMatch[1]);
      void db
        .from("contacts")
        .update({
          fields: { ...contactFields, last_csat_rating: rating, last_csat_at: new Date().toISOString() },
        })
        .eq("id", opts.contactId)
        .eq("workspace_id", opts.workspaceId);
      if (/^\s*(?:nota\s*)?[1-5](?:\s*(?:estrelas?|\/\s*5))?\s*[!.]*\s*$/i.test(opts.userMessage)) {
        pureRatingResponse = rating;
      }
    }
  }

  const resolvedContactName = leadState.name;
  const resolvedContactPhone = (contact as { phone_number?: string | null } | null)?.phone_number ?? null;
  const resolvedContactEmail = leadState.email;
  const resolvedCompanyName = leadState.companyOrSegment;

  const turnPolicyEval = evaluateTurnPolicy({
    policy: conversationPolicy,
    userMessage: opts.userMessage,
    lead: leadState,
    historyText: history
      .filter((h) => h.role === "user")
      .map((h) => h.content)
      .join(" "),
  });

  if (pureRatingResponse !== null && conversationPolicy.ratingThanks) {
    const thanksReply = enforceCharacterBudget(
      resolvedContactName
        ? `${resolvedContactName.split(/\s+/)[0]}, ${conversationPolicy.ratingThanks.charAt(0).toLowerCase()}${conversationPolicy.ratingThanks.slice(1)}`
        : conversationPolicy.ratingThanks,
      conversationPolicy.defaultMaxChars,
    );
    const nowIso = new Date().toISOString();
    await db.from("messages").insert({
      workspace_id: opts.workspaceId,
      conversation_id: opts.conversationId,
      direction: "out",
      source: "bot",
      kind: "text",
      text: thanksReply,
    });
    await db
      .from("conversations")
      .update({ last_message_at: nowIso, last_message_preview: thanksReply.slice(0, 140) })
      .eq("id", opts.conversationId)
      .eq("workspace_id", opts.workspaceId);
    return { reply: thanksReply, handoff: false, contactName: leadState.name };
  }

  let cmsResult: Awaited<ReturnType<typeof runCmsUnifiedAttendance>> = {
    handled: false,
    reply: "",
    selectedEmpreendimentoId: null,
  };
  try {
    cmsResult = await runCmsUnifiedAttendance({
      workspaceId: opts.workspaceId,
      channel: "webchat",
      userMessage: opts.userMessage,
      history,
      conversationId: opts.conversationId,
      sessionEmpreendimentoId: (conv as { empreendimento_id?: string | null }).empreendimento_id ?? null,
      forceEmpreendimentoId: webchatRouting.empreendimento_id ?? null,
      baseAgent: agent,
      contactContext: {
        contactId: opts.contactId,
        contactName: resolvedContactName,
        companyName: resolvedCompanyName,
        email: resolvedContactEmail,
        portalUrl: `${env.appUrl}/portal/${opts.workspaceId}`,
      },
    });
  } catch (err) {
    console.error("[site-agent-reply] erro no orquestrador CMS:", err instanceof Error ? err.message : err);
  }

  let rawReply = "";
  let aiUnavailable = false;
  let fallbackContact: WebchatFallbackContact | undefined;

  if (cmsResult.handled) {
    rawReply = cmsResult.reply;
    aiUnavailable = Boolean(cmsResult.aiUnavailable);
    if (cmsResult.extractedLeadInfo) {
      await persistLeadIdentity(cmsResult.extractedLeadInfo);
    }
  } else if (agent) {
    try {
      const prompt = await buildAgentPrompt(agent, opts.userMessage, {
        contactId: opts.contactId,
        conversationId: opts.conversationId,
        contactName: resolvedContactName,
        companyName: resolvedCompanyName,
        email: resolvedContactEmail,
        hasHistory: history.length > 1,
        channel: "webchat",
        historyText: history
          .filter((h) => h.role === "user")
          .map((h) => h.content)
          .join(" "),
      });

      rawReply = await generateReply({
        systemPrompt: prompt,
        history,
        channel: "whatsapp",
        workspaceId: opts.workspaceId,
        source: "site_webchat_agent",
        throwOnUnavailable: true,
      });
    } catch (err) {
      console.error("[site-agent-reply] erro ao gerar resposta do agente:", err instanceof Error ? err.message : err);
      aiUnavailable = true;
    }
  } else {
    aiUnavailable = true;
  }

  if (aiUnavailable) {
    const { data: webchatCfg } = await db
      .from("webchat_configs")
      .select("whatsapp_bridge_enabled, whatsapp_number")
      .eq("workspace_id", opts.workspaceId)
      .maybeSingle();

    fallbackContact = await resolveWebchatFallbackContacts(opts.workspaceId, {
      whatsappNumber: webchatCfg?.whatsapp_number ?? null,
      whatsappBridgeEnabled: Boolean(webchatCfg?.whatsapp_bridge_enabled && webchatCfg?.whatsapp_number),
      empreendimentoId: cmsResult.selectedEmpreendimentoId ?? webchatRouting.empreendimento_id ?? null,
    });

    rawReply = buildFallbackAttendanceReply({
      contact: fallbackContact,
      includeFormHint: true,
    });
  }

  // Processa agendamentos [[SCHEDULE:ISO|Título|email]] com trava anti-repetição, dossiê completo e convite real
  const scheduleProcessed = await processScheduleTagsInReply({
    reply: rawReply,
    workspaceId: opts.workspaceId,
    contactId: opts.contactId,
    contactName: resolvedContactName,
    contactPhone: resolvedContactPhone,
    contactEmail: resolvedContactEmail,
    conversationId: opts.conversationId,
    channel: "webchat",
    userMessage: opts.userMessage,
    history,
    appUrl: env.appUrl,
    createAppointmentFn: createAppointment,
  });
  rawReply = scheduleProcessed.reply;

  // Extrai dados silenciosos [[LEAD_INFO:...]] emitidos pelo agente e remove marcações ocultas
  const leadTagParsed = extractLeadInfoTag(rawReply);
  rawReply = leadTagParsed.cleanText;
  await persistLeadIdentity(leadTagParsed.extracted);

  rawReply = extractQualifyTags(rawReply).cleanText;
  rawReply = rawReply
    .replace(/\[\[ROUTE:(?:commercial|relationship|public)\]\]/gi, "")
    .replace(/\[\[SEND_IMAGE:[^\]]+\]\]/gi, "")
    .replace(/\[\[OPEN_TICKET:[^\]]+\]\]/gi, "")
    .replace(/\[\[CANCEL_SCHEDULE(?::[^\]]*)?\]\]/gi, "")
    .replace(/\[\[UPDATE_SCHEDULE_EMAIL:[^\]]+\]\]/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!aiUnavailable && rawReply && !scheduleProcessed.scheduled) {
    const budget = cmsResult.appliedMaxChars ?? turnPolicyEval.maxChars;
    rawReply = enforceCharacterBudget(rawReply, budget);
  }

  if (rawReply) {
    const nowIso = new Date().toISOString();
    await db.from("messages").insert({
      workspace_id: opts.workspaceId,
      conversation_id: opts.conversationId,
      direction: "out",
      source: "bot",
      kind: "text",
      text: rawReply,
    });
    await db
      .from("conversations")
      .update({ last_message_at: nowIso, last_message_preview: rawReply.slice(0, 140) })
      .eq("id", opts.conversationId)
      .eq("workspace_id", opts.workspaceId);
    await recordAgentInteraction({
      workspaceId: opts.workspaceId,
      agentId: (cmsResult.handled ? cmsResult.telemetry?.agente_id : null) ?? agent?.id,
      conversationId: opts.conversationId,
      contactId: opts.contactId,
      channel: "site",
      question: opts.userMessage,
      answer: rawReply,
      kbHits: cmsResult.handled ? cmsResult.telemetry?.kb_hits : null,
      startedAt,
    });

    if (
      (cmsResult.handled && cmsResult.telemetry?.kb_hits === 0 && cmsResult.telemetry?.intencao !== "fora_escopo") ||
      isUnansweredAgentReply(rawReply)
    ) {
      await recordUnansweredDemand({
        workspaceId: opts.workspaceId,
        empreendimentoId: cmsResult.handled ? cmsResult.telemetry?.empreendimento_id : null,
        contactId: opts.contactId,
        conversationId: opts.conversationId,
        channel: "site",
        question: opts.userMessage,
        intent: cmsResult.handled ? cmsResult.telemetry?.intencao : null,
      });
    }
  }

  return {
    reply: rawReply || null,
    handoff: aiUnavailable,
    contactName: leadState.name,
    ...(aiUnavailable ? { aiUnavailable: true, fallbackContact } : {}),
  };
}

/**
 * Ponte Site -> WhatsApp: chamada em try/catch dentro de processWaEvent.
 * Só age quando a mensagem traz um código `[REF:XXXXXX]` válido do mesmo workspace,
 * copiando o histórico recente do webchat para a conversa WhatsApp e marcando `consumed_at`.
 */
export async function tryConsumeSiteWhatsappBridge(opts: {
  workspaceId: string;
  waContactId: string;
  waConversationId: string;
  inboundText: string | null | undefined;
}): Promise<boolean> {
  const code = extractSiteBridgeCode(opts.inboundText);
  if (!code) return false;

  const db = admin();
  const { data: bridge, error } = await db
    .from("site_whatsapp_bridges")
    .select("id, contact_id, conversation_id, expires_at, consumed_at")
    .eq("workspace_id", opts.workspaceId)
    .eq("code", code)
    .is("consumed_at", null)
    .maybeSingle();

  if (error || !bridge) return false;
  if (Date.parse(String(bridge.expires_at)) < Date.now()) return false;

  // Copia histórico recente da conversa do site como contexto na conversa WhatsApp
  const { data: siteMsgs } = await db
    .from("messages")
    .select("direction, source, text, created_at")
    .eq("conversation_id", bridge.conversation_id)
    .order("created_at", { ascending: true })
    .limit(12);

  const summaryLines = (siteMsgs ?? [])
    .filter((m) => typeof m.text === "string" && m.text.trim())
    .map((m) => `${m.direction === "in" ? "Visitante" : "IA"}: ${String(m.text).slice(0, 200)}`);

  if (summaryLines.length > 0) {
    await db.from("messages").insert({
      workspace_id: opts.workspaceId,
      conversation_id: opts.waConversationId,
      direction: "in",
      source: "system",
      kind: "system",
      text: `[Histórico trazido do chat do site — código ${code}]\n${summaryLines.join("\n")}`.slice(0, 3000),
    });
  }

  // Vincula deals abertos do contato do site ao contato WhatsApp quando existir
  if (bridge.contact_id && bridge.contact_id !== opts.waContactId) {
    await db
      .from("deals")
      .update({ contact_id: opts.waContactId, conversation_id: opts.waConversationId, updated_at: new Date().toISOString() })
      .eq("workspace_id", opts.workspaceId)
      .eq("contact_id", bridge.contact_id)
      .eq("status", "open");
  }

  await db
    .from("site_whatsapp_bridges")
    .update({ consumed_at: new Date().toISOString() })
    .eq("id", bridge.id)
    .eq("workspace_id", opts.workspaceId);

  return true;
}
