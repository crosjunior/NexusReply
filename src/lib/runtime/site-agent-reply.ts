import "server-only";
import { admin } from "../supabase/admin";
import { buildAgentPrompt, findActiveAgentForChannel, matchesHandoffKeyword } from "../ai/agent-service";
import { createAppointment } from "../calendar/service";
import { processScheduleTagsInReply } from "../calendar/invite";
import { runCmsUnifiedAttendance } from "../cms/orchestrator";
import { formatMessageForChannel } from "../cms/channel-format";
import { resolveChannelRouting } from "../crm/areas";
import { extractQualifyTags } from "../crm/qualification";
import { runAutomations } from "../crm/automation-runner";
import { parseOpenTicketTag } from "../crm/ticket-routing";
import { createTicketRecord } from "../crm/tickets-server";
import {
  detectSlaRuleForTicket,
  formatTicketConfirmationCopy,
  slaPrioridadeToTicketPriority,
  slaPrioridadeToUrgency,
} from "../crm/sla-regras";
import { decrypt } from "../crypto";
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
import {
  buildOtpEmailRequestCopy,
  buildOtpRevokedMessage,
  extractOtpCodeFromText,
} from "../security/otp-core";
import {
  checkContactWhatsappTicketAccess,
  issueContactOtp,
  requestWhatsappAccessLiberation,
  verifyContactOtp,
} from "../security/otp-service";
import { createAccessRequest } from "../security/access-approval";
import {
  formatIsolatedTicketsReply,
  isMyTicketsLookupIntent,
  listIsolatedTicketsForRequester,
} from "../security/ticket-isolation";
import { isEvolutionAccount, waSendText } from "./wa-send";
import type { ContactRow, ConversationRow, RunContext, WaAccountRow } from "./types";
import { generateReply } from "./ai";
import { isBotPaused, isContactOptedOut } from "./bot-control";
import { loadHistory } from "./effects";
import { recordAgentInteraction } from "./agent-metrics";
import { isUnansweredAgentReply, recordUnansweredDemand } from "../security/demand-radar";
import { handleChannelFormTurn } from "../forms/channel-runtime";

const VALID_LEAD_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface IdentifiedLeadInfo {
  name: string;
  email: string;
}

export function buildIdentifiedLead(
  name?: string | null,
  email?: string | null,
): IdentifiedLeadInfo | null {
  const cleanName = typeof name === "string" ? name.trim() : "";
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!cleanName || isGenericLeadName(cleanName)) return null;
  if (!cleanEmail || !VALID_LEAD_EMAIL_RE.test(cleanEmail)) return null;
  return { name: cleanName, email: cleanEmail };
}

export function isRatingPromptReply(reply: string | null | undefined): boolean {
  if (!reply) return false;
  const text = reply.trim();
  if (!text) return false;
  return (
    /(?:avalia[cç][aã]o|avalie|avaliar|nota)\b.{0,80}\b(?:1\s*(?:a|at[eé]|-|–)\s*5|estrelas?)/i.test(text) ||
    /\b(?:1\s*(?:a|at[eé]|-|–)\s*5)\b.{0,50}\b(?:estrelas?|avalia|atendimento|nota)/i.test(text) ||
    /como voc[eê] avalia(?:ria)? (?:este|o|nosso) atendimento/i.test(text) ||
    /de\s*1\s*a\s*5.{0,40}(?:estrelas?|atendimento|nota)/i.test(text)
  );
}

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
  contactEmail?: string | null;
  identifiedLead?: IdentifiedLeadInfo | null;
  isRatingPrompt?: boolean;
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
  const hasExplicitChannelAgent =
    !isMultiArea && Boolean(webchatRouting.agent_id && agent && agent.id === webchatRouting.agent_id);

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

  // Formulários Omnichannel configurados no canal Chatbot do Site (bloco único, passo a passo ou link)
  try {
    const lastAssistantWeb = [...history].reverse().find((h) => h.role === "assistant")?.content ?? "";
    const formTurn = await handleChannelFormTurn({
      workspaceId: opts.workspaceId,
      channel: "webchat",
      accountId: "webchat",
      contact: {
        id: opts.contactId,
        name: (contact?.name as string | null) ?? opts.contactName ?? null,
        email: (contact?.email as string | null) ?? null,
        phone_number: (contact?.phone_number as string | null) ?? null,
        company: (contact?.company as string | null) ?? null,
      },
      conversationId: opts.conversationId,
      userMessage: opts.userMessage,
      lastAssistantMessage: lastAssistantWeb,
      appUrl: env.appUrl,
      isFirstContact: history.length <= 1,
    });
    if (formTurn.handled && formTurn.replyText) {
      const cleanFormReply = formatMessageForChannel("webchat", formTurn.replyText);
      const nowIso = new Date().toISOString();
      await db.from("messages").insert({
        workspace_id: opts.workspaceId,
        conversation_id: opts.conversationId,
        direction: "out",
        source: "bot",
        kind: "text",
        text: cleanFormReply,
      });
      await db
        .from("conversations")
        .update({ last_message_at: nowIso, last_message_preview: cleanFormReply.slice(0, 140) })
        .eq("id", opts.conversationId)
        .eq("workspace_id", opts.workspaceId);
      return { reply: cleanFormReply, handoff: false };
    }
  } catch (formErr) {
    console.warn("[site-agent-reply] erro no fluxo de formulário do canal:", formErr);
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
  const activeEmpId =
    (conv as { empreendimento_id?: string | null }).empreendimento_id ??
    webchatRouting.empreendimento_id ??
    null;
  const agentRequiresAuth = Boolean(
    (agent as ({ exige_autenticacao_chamados?: boolean } & Record<string, unknown>) | null)
      ?.exige_autenticacao_chamados,
  );

  const persistWebchatReply = async (text: string) => {
    const formatted = formatMessageForChannel("webchat", text);
    const nowIso = new Date().toISOString();
    await db.from("messages").insert({
      workspace_id: opts.workspaceId,
      conversation_id: opts.conversationId,
      direction: "out",
      source: "bot",
      kind: "text",
      text: formatted,
    });
    await db
      .from("conversations")
      .update({ last_message_at: nowIso, last_message_preview: formatted.slice(0, 140) })
      .eq("id", opts.conversationId)
      .eq("workspace_id", opts.workspaceId);
    return formatted;
  };

  // 0. Fluxos determinísticos Webchat: Solicitar liberação, OTP (envio exclusivo via WhatsApp cadastrado) e consulta isolada de chamados
  const trimmedMsg = opts.userMessage.trim();
  const normMsg = trimmedMsg
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (/\bsolicitar\s+liberacao\b/.test(normMsg)) {
    const emailInMsg = trimmedMsg.match(/([^\s@]+@[^\s@]+\.[^\s@]+)/i)?.[1] ?? resolvedContactEmail ?? null;
    let libMsg = "";
    if (activeEmpId && emailInMsg && resolvedContactPhone) {
      try {
        const reqRes = await createAccessRequest({
          workspaceId: opts.workspaceId,
          empreendimentoId: activeEmpId,
          nome: resolvedContactName || "Solicitante Webchat",
          email: emailInMsg,
          telefone: resolvedContactPhone,
          unidadeIdentificacao: resolvedCompanyName || "Unidade não informada",
          sessaoChatId: opts.conversationId,
          canalOrigem: "webchat",
        });
        libMsg = reqRes.publicMessage;
      } catch (err) {
        console.warn("[site-agent-reply] fallback em createAccessRequest:", err);
      }
    }
    if (!libMsg) {
      libMsg = await requestWhatsappAccessLiberation({
        workspaceId: opts.workspaceId,
        contactId: opts.contactId,
        contactLabel: resolvedContactName || resolvedContactEmail || "Visitante Webchat",
        email: emailInMsg,
      });
    }
    const out = await persistWebchatReply(libMsg);
    return { reply: out, handoff: false, contactName: leadState.name };
  }

  const verifyEmailMatch = trimmedMsg.match(/^(?:verificar|codigo|c[óo]digo|validar)\s+([^\s@]+@[^\s@]+\.[^\s@]+)$/i);
  const askedForOtpEmail =
    Boolean(lastAssistantMsg) &&
    /informe o \*?e-mail|confirmar sua identidade|envie novamente o seu e-mail/i.test(lastAssistantMsg ?? "");
  const bareEmailMatch = askedForOtpEmail ? trimmedMsg.match(/^([^\s@]+@[^\s@]+\.[^\s@]+)$/i) : null;
  const otpEmailTarget = verifyEmailMatch?.[1] ?? bareEmailMatch?.[1] ?? null;

  if (otpEmailTarget) {
    const otpRes = await issueContactOtp({
      workspaceId: opts.workspaceId,
      requesterContactId: opts.contactId,
      email: otpEmailTarget,
      empreendimentoId: activeEmpId,
      sessaoChatId: opts.conversationId,
      canalOrigem: "webchat",
    });

    if (otpRes.ok && otpRes.dispatchedCode && otpRes.authorizedPhone) {
      try {
        const digits = otpRes.authorizedPhone.replace(/\D/g, "");
        const { data: waAcc } = await db
          .from("whatsapp_accounts")
          .select(
            "id, workspace_id, phone_number_id, waba_id, display_phone_number, name, access_token_enc, status, provider, instance_name, api_url",
          )
          .eq("workspace_id", opts.workspaceId)
          .eq("status", "active")
          .limit(1)
          .maybeSingle<WaAccountRow>();

        if (digits && waAcc?.access_token_enc) {
          const codeMsg =
            (isEvolutionAccount(waAcc) ? otpRes.dispatchMessageEvolution : otpRes.dispatchMessageMeta) ??
            `Seu código de verificação é: *${otpRes.dispatchedCode}*\nVálido por 10 minutos (até 3 tentativas).`;
          const waCtx: RunContext = {
            channel: "whatsapp",
            account: waAcc,
            contact: {
              id: opts.contactId,
              workspace_id: opts.workspaceId,
              phone_number: digits,
              wa_jid: `${digits}@s.whatsapp.net`,
              name: resolvedContactName,
            } as unknown as ContactRow,
            conversation: {
              id: opts.conversationId,
              workspace_id: opts.workspaceId,
              contact_id: opts.contactId,
              status: "bot",
            } as ConversationRow,
            token: decrypt(waAcc.access_token_enc),
          };
          await waSendText(waCtx, codeMsg);
        }
      } catch (err) {
        console.warn("[site-agent-reply] falha ao enviar OTP para WhatsApp cadastrado:", err);
      }
    }

    const out = await persistWebchatReply(otpRes.publicMessage);
    return { reply: out, handoff: false, contactName: leadState.name };
  }

  const extractedOtp = extractOtpCodeFromText(trimmedMsg);
  if (extractedOtp) {
    const vRes = await verifyContactOtp({
      workspaceId: opts.workspaceId,
      contactId: opts.contactId,
      code: extractedOtp,
      sessaoChatId: opts.conversationId,
      canalOrigem: "webchat",
    });
    const out = await persistWebchatReply(vRes.message);
    return { reply: out, handoff: false, contactName: leadState.name };
  }

  const accessStatus = await checkContactWhatsappTicketAccess(
    opts.workspaceId,
    opts.contactId,
    activeEmpId,
  );

  if (isMyTicketsLookupIntent(trimmedMsg)) {
    if (!accessStatus.allowed) {
      const out = await persistWebchatReply(buildOtpRevokedMessage());
      return { reply: out, handoff: false, contactName: leadState.name };
    }
    if (agentRequiresAuth && !accessStatus.trusted) {
      const out = await persistWebchatReply(buildOtpEmailRequestCopy());
      return { reply: out, handoff: false, contactName: leadState.name };
    }

    const isolatedTickets = await listIsolatedTicketsForRequester({
      workspaceId: opts.workspaceId,
      solicitanteId: opts.contactId,
      contatoAutenticadoId: accessStatus.contatoAutenticadoId ?? null,
      empreendimentoId: accessStatus.empreendimentoId ?? activeEmpId,
    });
    const out = await persistWebchatReply(formatIsolatedTicketsReply(isolatedTickets));
    return { reply: out, handoff: false, contactName: leadState.name };
  }

  const turnPolicyEval = evaluateTurnPolicy({
    policy: conversationPolicy,
    userMessage: opts.userMessage,
    lead: leadState,
    historyText: history
      .filter((h) => h.role === "user")
      .map((h) => h.content)
      .join(" "),
    recentMessages: history,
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
      lockBaseAgent: hasExplicitChannelAgent,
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
      const basePrompt = await buildAgentPrompt(agent, opts.userMessage, {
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
        recentMessages: history,
      });
      const siteAgentName = agent.name?.trim();
      const prompt = `${basePrompt}\n\n[ESTILO DE COMUNICAÇÃO — ÍCONES E ASSINATURA]\n- Use ícones/emojis de forma sutil e moderada, SOMENTE quando estiverem dentro do contexto (ex.: 📅 agenda/reunião, ⭐ avaliação, 🏪 loja, 🏬 shopping, 🤝 ou 🙏 agradecimento). NUNCA exagere (máx. 1 a 2 por mensagem).\n- ${siteAgentName ? `Sempre que mencionar o seu próprio nome, destaque-o em negrito: **${siteAgentName}**.` : "Sempre que mencionar o seu próprio nome, destaque-o em negrito (**Nome**)."}`;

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
  if (scheduleProcessed.resolvedEmail) {
    await persistLeadIdentity({ email: scheduleProcessed.resolvedEmail });
  }

  // Extrai dados silenciosos [[LEAD_INFO:...]] emitidos pelo agente e remove marcações ocultas
  const leadTagParsed = extractLeadInfoTag(rawReply);
  rawReply = leadTagParsed.cleanText;
  await persistLeadIdentity(leadTagParsed.extracted);

  // Abertura de chamado via IA no Webchat [[OPEN_TICKET:...]] com `sla_regras` e Seção 5E
  const openTicketCmd = parseOpenTicketTag(rawReply);
  if (openTicketCmd) {
    if (!accessStatus.allowed) {
      rawReply = buildOtpRevokedMessage();
    } else if (agentRequiresAuth && !accessStatus.trusted) {
      rawReply = buildOtpEmailRequestCopy();
    } else {
      const resolvedTicketEmpId =
        (cmsResult.handled ? cmsResult.selectedEmpreendimentoId : null) ??
        accessStatus.empreendimentoId ??
        activeEmpId;
      const slaDetected = await detectSlaRuleForTicket(
        resolvedTicketEmpId,
        `${openTicketCmd.subject} ${openTicketCmd.description || ""}`,
      );
      try {
        const createdTicket = await createTicketRecord(
          opts.workspaceId,
          {
            subject: openTicketCmd.subject,
            description: openTicketCmd.description || null,
            category: slaDetected.matched ? slaDetected.categoria : "Geral",
            impact: openTicketCmd.impact,
            urgency: slaDetected.matched ? slaPrioridadeToUrgency(slaDetected.prioridade) : openTicketCmd.urgency,
            priority: slaDetected.matched ? slaPrioridadeToTicketPriority(slaDetected.prioridade) : undefined,
            channel: "webchat",
            contactId: opts.contactId,
            conversationId: opts.conversationId,
            requesterName: accessStatus.nome || resolvedContactName || resolvedContactEmail || "Solicitante Webchat",
            requesterEmail: resolvedContactEmail,
            type: "incident",
          },
          { source: "ai" },
        );

        await db
          .from("tickets")
          .update({
            empreendimento_id: resolvedTicketEmpId,
            solicitante_id: accessStatus.contatoAutenticadoId ?? null,
            sla_regra_id: slaDetected.regra?.id ?? null,
            origem_ia: true,
            prazo_sla_horas: slaDetected.prazoHorasSla,
          })
          .eq("id", createdTicket.id);

        const ticketNotice = formatTicketConfirmationCopy({
          ticketNumber: createdTicket.number,
          categoria: slaDetected.categoria,
          slaMatched: slaDetected.matched,
          prazoTexto: slaDetected.prazoTexto,
          prioridade: slaDetected.prioridade,
          empreendimentoNome: cmsResult.handled ? cmsResult.telemetry?.empreendimento_nome : null,
          unidadeIdentificacao: accessStatus.unidadeIdentificacao ?? resolvedCompanyName ?? null,
        });
        rawReply = openTicketCmd.cleanReply
          ? `${openTicketCmd.cleanReply}\n\n${ticketNotice}`
          : ticketNotice;
      } catch (err) {
        console.error("[site-agent-reply] Falha ao abrir chamado via webchat:", err);
        rawReply = openTicketCmd.cleanReply;
      }
    }
  }

  rawReply = extractQualifyTags(rawReply).cleanText;
  rawReply = rawReply
    .replace(/\[\[ROUTE:(?:commercial|relationship|public)\]\]/gi, "")
    .replace(/\[\[SEND_IMAGE:[^\]]+\]\]/gi, "")
    .replace(/\[\[OPEN_TICKET:[^\]]+\]\]/gi, "")
    .replace(/\[\[CANCEL_SCHEDULE(?::[^\]]*)?\]\]/gi, "")
    .replace(/\[\[UPDATE_SCHEDULE_EMAIL:[^\]]+\]\]/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!aiUnavailable && rawReply && !scheduleProcessed.scheduled && !openTicketCmd) {
    const budget = cmsResult.appliedMaxChars ?? turnPolicyEval.maxChars;
    rawReply = enforceCharacterBudget(rawReply, budget);
  }

  if (rawReply) {
    rawReply = formatMessageForChannel("webchat", rawReply);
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
        agentReply: rawReply,
        visitorName: leadState.name ?? null,
        visitorIdentifier: leadState.email ?? null,
      });
    }
  }

  const identifiedLead = buildIdentifiedLead(leadState.name, leadState.email);
  const isRatingPrompt = !aiUnavailable && isRatingPromptReply(rawReply);

  return {
    reply: rawReply || null,
    handoff: aiUnavailable,
    contactName: leadState.name,
    contactEmail: leadState.email,
    identifiedLead,
    isRatingPrompt,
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
