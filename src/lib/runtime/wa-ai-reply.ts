import "server-only";
import { admin } from "../supabase/admin";
import { buildAgentPrompt, findMatchingAgentsForAreas, getAgentServiceAreas, type AgentRow } from "../ai/agent-service";
import { createAppointment } from "../calendar/service";
import { processScheduleTagsInReply } from "../calendar/invite";
import { applyAreaTag, type ServiceArea } from "../crm/areas";
import { notify } from "../crm/audit";
import { loadCustomerIdentityContext } from "../crm/customer-identity";
import { classifyTicketQueue, parseOpenTicketTag } from "../crm/ticket-routing";
import { createTicketRecord } from "../crm/tickets-server";
import { buildQualificationPromptSection, extractQualifyTags } from "../crm/qualification";
import { loadQualificationAnswers, loadQualificationConfig, processQualificationTurn } from "../crm/qualification-server";
import { isFeatureEnabled } from "../workspace/feature-keys";
import { loadWorkspaceSettingsCached } from "../workspace/features";
import { runCmsUnifiedAttendance } from "../cms/orchestrator";
import { formatMessageForChannel } from "../cms/channel-format";
import { env } from "../env";
import { generateReply } from "./ai";
import { recordOutbound } from "./effects";
import { recordAgentInteraction } from "./agent-metrics";
import { transferConversationToHuman } from "./agent-handoff";
import { extractHandoffTag } from "../agents/handoff";
import { extractBrandTag } from "../crm/brand-routing";
import {
  checkContactWhatsappTicketAccess,
  issueContactOtp,
  requestWhatsappAccessLiberation,
  verifyContactOtp,
} from "../security/otp-service";
import {
  buildOtpEmailRequestCopy,
  buildOtpRevokedMessage,
  extractOtpCodeFromText,
} from "../security/otp-core";
import { createAccessRequest } from "../security/access-approval";
import {
  detectSlaRuleForTicket,
  formatTicketConfirmationCopy,
  slaPrioridadeToTicketPriority,
  slaPrioridadeToUrgency,
} from "../crm/sla-regras";
import {
  agendarReuniaoComercial,
  buildCommercialLeadPromptContext,
  type CommercialLeadContext,
} from "../crm/commercial-leads";
import {
  formatIsolatedTicketsReply,
  isMyTicketsLookupIntent,
  listIsolatedTicketsForRequester,
} from "../security/ticket-isolation";
import { isUnansweredAgentReply, recordUnansweredDemand } from "../security/demand-radar";
import { handleChannelFormTurn } from "../forms/channel-runtime";
import { attachRecentConversationMediaToTicket } from "./media-ticket";
import type { ContactRow, ConversationRow, RunContext, WaAccountRow } from "./types";
import { isEvolutionAccount, waSendImage, waSendText } from "./wa-send";

/**
 * Executa o atendimento de IA no WhatsApp (CMS unificado ou agente do canal)
 * aplicando roteamento `[[ROUTE]]`, abertura de chamado `[[OPEN_TICKET]]`,
 * agendamentos `[[SCHEDULE]]` e envio de imagens `[[SEND_IMAGE]]`.
 * Reutilizado tanto pela resposta imediata quanto pelo worker do batching (`ai_reply`).
 */
export async function runWaAiAttendanceReply(opts: {
  account: WaAccountRow;
  contact: ContactRow;
  conversation: ConversationRow;
  ctx: RunContext;
  waRouting: { area: ServiceArea; areas: ServiceArea[]; empreendimento_id?: string | null };
  agent: AgentRow | null;
  userMessage: string;
  history: { role: "user" | "assistant"; content: string }[];
  commercialLead?: CommercialLeadContext | null;
}): Promise<"handled" | "no_agent"> {
  const { account, contact, conversation, ctx, waRouting, agent, userMessage, history, commercialLead } = opts;
  const startedAt = Date.now();
  const db = admin();
  const hasHistory = history.length > 1;
  const customerIdentity = await loadCustomerIdentityContext(account.workspace_id, contact);
  const activeEmpId = conversation.empreendimento_id ?? waRouting.empreendimento_id ?? null;
  const agentRequiresAuth = Boolean(
    (agent as (AgentRow & { exige_autenticacao_chamados?: boolean }) | null)?.exige_autenticacao_chamados,
  );

  // 0. Fluxos determinísticos de segurança: Solicitar liberação, OTP (anti-enumeração + hash) e consulta isolada de chamados
  const trimmedMsg = userMessage.trim();
  const normMsg = trimmedMsg
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const lastAssistantMsg = [...history].reverse().find((h) => h.role === "assistant")?.content ?? "";

  // 0.0 Formulários Omnichannel configurados no canal WhatsApp (bloco único, passo a passo ou link)
  try {
    const formTurn = await handleChannelFormTurn({
      workspaceId: account.workspace_id,
      channel: "whatsapp",
      accountId: account.id,
      contact: {
        id: contact.id,
        name: customerIdentity.contactName || contact.name,
        email: customerIdentity.email,
        phone_number: customerIdentity.phoneNumber || contact.phone_number,
        company: customerIdentity.companyName,
      },
      conversationId: conversation.id,
      userMessage: trimmedMsg,
      lastAssistantMessage: lastAssistantMsg,
      appUrl: env.appUrl,
      isFirstContact: !hasHistory,
    });
    if (formTurn.handled && formTurn.replyText) {
      const formattedFormReply = formatMessageForChannel("whatsapp", formTurn.replyText);
      const mid = await waSendText(ctx, formattedFormReply);
      await recordOutbound(ctx, { mid, text: formattedFormReply, kind: "text", source: "bot" });
      return "handled";
    }
  } catch (formErr) {
    console.warn("[wa-ai-reply] erro no fluxo de formulário do canal:", formErr);
  }

  if (/\bsolicitar\s+liberacao\b/.test(normMsg)) {
    const emailInMsg = trimmedMsg.match(/([^\s@]+@[^\s@]+\.[^\s@]+)/i)?.[1] ?? customerIdentity.email ?? null;
    let libMsg = "";
    if (activeEmpId && emailInMsg && contact.phone_number) {
      try {
        const reqRes = await createAccessRequest({
          workspaceId: account.workspace_id,
          empreendimentoId: activeEmpId,
          nome: customerIdentity.contactName || contact.name || "Solicitante",
          email: emailInMsg,
          telefone: contact.phone_number,
          unidadeIdentificacao: customerIdentity.companyName || "Unidade não informada",
          sessaoChatId: conversation.id,
          canalOrigem: "whatsapp",
        });
        libMsg = reqRes.publicMessage;
      } catch (err) {
        console.warn("[wa-ai-reply] fallback em createAccessRequest:", err);
      }
    }
    if (!libMsg) {
      libMsg = await requestWhatsappAccessLiberation({
        workspaceId: account.workspace_id,
        contactId: contact.id,
        contactLabel: customerIdentity.contactName || contact.name || contact.phone_number || "Contato",
        email: emailInMsg,
      });
    }
    const formatted = formatMessageForChannel("whatsapp", libMsg);
    const mid = await waSendText(ctx, formatted);
    await recordOutbound(ctx, { mid, text: formatted, kind: "text", source: "bot" });
    return "handled";
  }

  const verifyEmailMatch = trimmedMsg.match(/^(?:verificar|codigo|c[óo]digo|validar)\s+([^\s@]+@[^\s@]+\.[^\s@]+)$/i);
  const askedForOtpEmail = /informe o \*?e-mail|confirmar sua identidade|envie novamente o seu e-mail/i.test(
    lastAssistantMsg,
  );
  const bareEmailMatch = askedForOtpEmail ? trimmedMsg.match(/^([^\s@]+@[^\s@]+\.[^\s@]+)$/i) : null;
  const otpEmailTarget = verifyEmailMatch?.[1] ?? bareEmailMatch?.[1] ?? null;

  if (otpEmailTarget) {
    const otpRes = await issueContactOtp({
      workspaceId: account.workspace_id,
      requesterContactId: contact.id,
      email: otpEmailTarget,
      empreendimentoId: activeEmpId,
      sessaoChatId: conversation.id,
      canalOrigem: "whatsapp",
    });
    if (otpRes.ok && otpRes.dispatchedCode && otpRes.authorizedPhone) {
      const codeMsg =
        (isEvolutionAccount(account) ? otpRes.dispatchMessageEvolution : otpRes.dispatchMessageMeta) ??
        `Seu código de verificação é: *${otpRes.dispatchedCode}*\nVálido por 10 minutos (até 3 tentativas). Não compartilhe este código.`;
      try {
        const targetDigits = otpRes.authorizedPhone.replace(/\D/g, "");
        const currentDigits = (contact.phone_number ?? "").replace(/\D/g, "");
        if (targetDigits && targetDigits === currentDigits) {
          const codeMid = await waSendText(ctx, codeMsg);
          await recordOutbound(ctx, { mid: codeMid, text: codeMsg, kind: "text", source: "bot" });
        } else if (targetDigits) {
          const targetCtx = {
            ...ctx,
            contact: { ...ctx.contact, phone_number: targetDigits, wa_jid: `${targetDigits}@s.whatsapp.net` },
          };
          await waSendText(targetCtx, codeMsg);
        }
      } catch (err) {
        console.warn("[wa-ai-reply] falha ao enviar código OTP ao WhatsApp autorizado:", err);
      }
    }
    const formattedPub = formatMessageForChannel("whatsapp", otpRes.publicMessage);
    const mid = await waSendText(ctx, formattedPub);
    await recordOutbound(ctx, { mid, text: formattedPub, kind: "text", source: "bot" });
    return "handled";
  }

  const extractedOtp = extractOtpCodeFromText(trimmedMsg);
  if (extractedOtp) {
    const vRes = await verifyContactOtp({
      workspaceId: account.workspace_id,
      contactId: contact.id,
      code: extractedOtp,
      sessaoChatId: conversation.id,
      canalOrigem: "whatsapp",
    });
    const formatted = formatMessageForChannel("whatsapp", vRes.message);
    const mid = await waSendText(ctx, formatted);
    await recordOutbound(ctx, { mid, text: formatted, kind: "text", source: "bot" });
    return "handled";
  }

  const accessStatus = await checkContactWhatsappTicketAccess(
    account.workspace_id,
    contact.id,
    activeEmpId,
  );

  if (isMyTicketsLookupIntent(trimmedMsg)) {
    if (!accessStatus.allowed) {
      const blockedMsg = formatMessageForChannel("whatsapp", buildOtpRevokedMessage());
      const mid = await waSendText(ctx, blockedMsg);
      await recordOutbound(ctx, { mid, text: blockedMsg, kind: "text", source: "bot" });
      return "handled";
    }
    if (agentRequiresAuth && !accessStatus.trusted) {
      const askEmail = formatMessageForChannel("whatsapp", buildOtpEmailRequestCopy());
      const mid = await waSendText(ctx, askEmail);
      await recordOutbound(ctx, { mid, text: askEmail, kind: "text", source: "bot" });
      return "handled";
    }

    const isolatedTickets = await listIsolatedTicketsForRequester({
      workspaceId: account.workspace_id,
      solicitanteId: contact.id,
      contatoAutenticadoId: accessStatus.contatoAutenticadoId ?? null,
      empreendimentoId: accessStatus.empreendimentoId ?? activeEmpId,
    });
    const ticketsReply = formatMessageForChannel("whatsapp", formatIsolatedTicketsReply(isolatedTickets));
    const mid = await waSendText(ctx, ticketsReply);
    await recordOutbound(ctx, { mid, text: ticketsReply, kind: "text", source: "bot" });
    return "handled";
  }

  const extraSystemContext = commercialLead ? buildCommercialLeadPromptContext(commercialLead) : null;

  const cmsResult = await runCmsUnifiedAttendance({
    workspaceId: account.workspace_id,
    channel: "whatsapp",
    userMessage,
    history,
    conversationId: conversation.id,
    sessionEmpreendimentoId: conversation.empreendimento_id ?? null,
    forceEmpreendimentoId: commercialLead?.empreendimentoId ?? waRouting.empreendimento_id ?? null,
    baseAgent: agent,
    extraSystemContext,
    contactContext: {
      contactId: contact.id,
      contactName: commercialLead?.nome || customerIdentity.contactName || contact.name,
      contactPhone: customerIdentity.phoneNumber || contact.phone_number,
      isKnownCustomer: customerIdentity.isKnownCustomer,
      companyName: commercialLead?.empresa || customerIdentity.companyName,
      email: commercialLead?.email || customerIdentity.email,
      document: customerIdentity.document,
      openTicketsCount: customerIdentity.openTicketsCount,
      portalUrl: `${env.appUrl}/portal/${account.workspace_id}`,
      queueNames: customerIdentity.queues.map((q) => q.name),
    },
  });

  if (!cmsResult.handled && !agent) {
    return "no_agent";
  }

  let reply = "";
  let wsSettings: Record<string, unknown> = {};
  try {
    wsSettings = await loadWorkspaceSettingsCached(account.workspace_id);
  } catch {
    wsSettings = {};
  }
  const qualificationEnabled = isFeatureEnabled(wsSettings, "qualification_v2");

  if (cmsResult.handled) {
    reply = cmsResult.reply;
  } else if (agent) {
    let qualificationSection: string | undefined;
    if (qualificationEnabled) {
      try {
        const [qCfg, qPrev] = await Promise.all([
          loadQualificationConfig(account.workspace_id),
          loadQualificationAnswers(account.workspace_id, conversation.id),
        ]);
        qualificationSection = buildQualificationPromptSection(qCfg, qPrev.answers) || undefined;
      } catch (err) {
        console.warn("[runWaAiAttendanceReply] falha ao montar seção qualification_v2:", err);
      }
    }

    let prompt = await buildAgentPrompt(agent, userMessage, {
      contactId: contact.id,
      conversationId: conversation.id,
      contactName: customerIdentity.contactName || contact.name,
      contactPhone: customerIdentity.phoneNumber || contact.phone_number,
      hasHistory,
      isKnownCustomer: customerIdentity.isKnownCustomer,
      companyName: customerIdentity.companyName,
      email: customerIdentity.email,
      document: customerIdentity.document,
      openTicketsCount: customerIdentity.openTicketsCount,
      portalUrl: `${env.appUrl}/portal/${account.workspace_id}`,
      queueNames: customerIdentity.queues.map((q) => q.name),
      qualificationSection,
      channel: "whatsapp",
      historyText: history
        .filter((h) => h.role === "user")
        .map((h) => h.content)
        .join(" "),
      recentMessages: history,
    });
    if (waRouting.areas.length > 1) {
      const specialists = await findMatchingAgentsForAreas(account.workspace_id, "whatsapp", waRouting.areas);
      const specialistsSummary =
        specialists.length > 0
          ? `\nAgentes especialistas ativos que cobrem as áreas deste canal:\n${specialists
              .map(
                (s) =>
                  `- ${s.name} (${s.role || "Especialista"}) · Áreas: ${getAgentServiceAreas(s).join(", ")}`,
              )
              .join("\n")}`
          : "";
      prompt += `\n\n[MODO ORQUESTRADOR MULTI-ÁREA]\nEste canal atende múltiplas áreas: ${waRouting.areas.join(", ")}.${specialistsSummary}\nIdentifique o interesse do usuário (commercial = vendas/comercial/lead; relationship = pós-venda/suporte/cliente B2B; public = público geral/dúvidas/informações). Quando identificar claramente a área, inclua ao final da resposta exatamente a tag oculta [[ROUTE:commercial]], [[ROUTE:relationship]] ou [[ROUTE:public]].`;
    }
    const waAgentName = agent.name?.trim();
    prompt += `\n\n[ESTILO DE COMUNICAÇÃO — ÍCONES E ASSINATURA]\n- Use ícones/emojis de forma sutil e moderada, SOMENTE quando estiverem dentro do contexto (ex.: 📅 agenda/reunião, ⭐ avaliação, 🏪 loja, 🏬 shopping, 🤝 ou 🙏 agradecimento). NUNCA exagere (máx. 1 a 2 por mensagem).\n- ${waAgentName ? `Sempre que mencionar o seu próprio nome, destaque-o em negrito: *${waAgentName}*.` : "Sempre que mencionar o seu próprio nome, destaque-o em negrito (*Nome*)."}`;
    reply = await generateReply({
      systemPrompt: prompt,
      history,
      channel: "whatsapp",
      workspaceId: account.workspace_id,
      source: "whatsapp_agent",
    });
  }

  // 0. Roteamento automático do Agente Orquestrador [[ROUTE:area]]
  const routeMatch = reply.match(/\[\[ROUTE:(commercial|relationship|public)\]\]/i);
  if (routeMatch) {
    const targetArea = routeMatch[1].toLowerCase() as "commercial" | "relationship" | "public";
    reply = reply.replace(/\[\[ROUTE:(?:commercial|relationship|public)\]\]/gi, "");
    (conversation as { area?: string | null }).area = targetArea;
    await db
      .from("conversations")
      .update({ area: targetArea, conv_tags: applyAreaTag([], targetArea) })
      .eq("id", conversation.id);
  }

  // 0.2. Extrai e SEMPRE remove marcações ocultas [[QUALIFY:...]] antes de enviar ao cliente (P7)
  const qualifyExtracted = extractQualifyTags(reply);
  reply = qualifyExtracted.cleanText;

  // 0.3. Pedido de transferência para humano [[HANDOFF]]: nunca vai para o cliente
  const handoffTag = extractHandoffTag(reply);
  reply = handoffTag.text;

  // 0.4. Marca identificada [[BRAND:nome]]: sempre removida antes do envio (mesmo malformada)
  const brandTag = extractBrandTag(reply);
  reply = brandTag.text;

  // 0.5. Abertura automática de chamado via IA [[OPEN_TICKET:...]] com `sla_regras` dinâmico e Seção 5E
  const openTicketCmd = parseOpenTicketTag(reply);
  if (openTicketCmd && !accessStatus.allowed) {
    reply = buildOtpRevokedMessage();
  } else if (openTicketCmd && agentRequiresAuth && !accessStatus.trusted) {
    reply = buildOtpEmailRequestCopy();
  } else if (openTicketCmd) {
    const resolvedTicketEmpId =
      (cmsResult.handled ? cmsResult.selectedEmpreendimentoId : null) ??
      accessStatus.empreendimentoId ??
      activeEmpId;
    const slaDetected = await detectSlaRuleForTicket(
      resolvedTicketEmpId,
      `${openTicketCmd.subject} ${openTicketCmd.description || ""}`,
    );
    const ticketRoute = classifyTicketQueue(
      openTicketCmd.subject,
      openTicketCmd.description,
      customerIdentity.queues,
    );
    try {
      const effectiveCategory = slaDetected.matched ? slaDetected.categoria : ticketRoute.category;
      const effectivePriority = slaDetected.matched
        ? slaPrioridadeToTicketPriority(slaDetected.prioridade)
        : undefined;
      const effectiveUrgencyForCreate = slaDetected.matched
        ? slaPrioridadeToUrgency(slaDetected.prioridade)
        : openTicketCmd.urgency;

      const createdTicket = await createTicketRecord(
        account.workspace_id,
        {
          subject: openTicketCmd.subject,
          description: openTicketCmd.description || null,
          category: effectiveCategory,
          impact: openTicketCmd.impact,
          urgency: effectiveUrgencyForCreate,
          priority: effectivePriority,
          channel: "whatsapp",
          contactId: contact.id,
          companyId: customerIdentity.companyId,
          queueId: ticketRoute.queue?.id ?? null,
          assigneeUserId: ticketRoute.queue?.responsible_user_id ?? null,
          conversationId: conversation.id,
          requesterName: accessStatus.nome || customerIdentity.contactName || contact.name || contact.phone_number,
          requesterEmail: customerIdentity.email,
          type: "incident",
        },
        { source: "ai" },
      );

      // Persiste colunas incrementais da migration 0057 em `tickets`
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

      const convPatch = {
        queue_id: ticketRoute.queue?.id ?? null,
        ticket_id: createdTicket.id,
        conv_tags: applyAreaTag([], ticketRoute.area),
      };
      const { error: convAreaErr } = await db
        .from("conversations")
        .update({ ...convPatch, area: ticketRoute.area })
        .eq("id", conversation.id);
      if (convAreaErr) {
        await db.from("conversations").update(convPatch).eq("id", conversation.id);
      }

      const mediaAttach = await attachRecentConversationMediaToTicket({
        workspaceId: account.workspace_id,
        ticketId: createdTicket.id,
        contactId: contact.id,
        conversationId: conversation.id,
        currentUrgency: effectiveUrgencyForCreate,
        currentImpact: openTicketCmd.impact,
      });

      const queueLabel = ticketRoute.queue?.name || effectiveCategory;
      const effectiveUrgency = mediaAttach.upgradedUrgency ?? effectiveUrgencyForCreate;
      await notify(account.workspace_id, {
        type: "new_ticket_ai",
        title: `Novo chamado #${createdTicket.number} — ${queueLabel}`,
        body: `${customerIdentity.companyName || customerIdentity.contactName || contact.phone_number}: ${openTicketCmd.subject}`,
        link: `/app/tickets/${createdTicket.id}`,
        severity: effectiveUrgency === "critical" || effectiveUrgency === "high" ? "critical" : "warning",
        userId: ticketRoute.queue?.responsible_user_id ?? null,
      });

      const ticketNotice = formatTicketConfirmationCopy({
        ticketNumber: createdTicket.number,
        categoria: effectiveCategory,
        slaMatched: slaDetected.matched,
        prazoTexto: slaDetected.prazoTexto,
        prioridade: slaDetected.prioridade,
        empreendimentoNome: cmsResult.handled ? cmsResult.telemetry?.empreendimento_nome : null,
        unidadeIdentificacao: accessStatus.unidadeIdentificacao ?? customerIdentity.companyName ?? null,
        equipeNome: queueLabel,
        attachedMediaCount: mediaAttach.attachedCount,
      });
      reply = openTicketCmd.cleanReply
        ? `${openTicketCmd.cleanReply}\n\n${ticketNotice}`
        : ticketNotice;
    } catch (err) {
      console.error("[runWaAiAttendanceReply] Falha ao abrir chamado pela IA:", err);
      reply = openTicketCmd.cleanReply;
    }
  }

  // 1. Processa agendamentos [[SCHEDULE:ISO|Título|email_opcional]] com trava anti-repetição, dossiê completo e convite real (OAuth ou .ics)
  const scheduleProcessed = await processScheduleTagsInReply({
    reply,
    workspaceId: account.workspace_id,
    contactId: contact.id,
    contactName: commercialLead?.nome || customerIdentity.contactName || contact.name,
    contactPhone: customerIdentity.phoneNumber || contact.phone_number || null,
    contactEmail: commercialLead?.email || customerIdentity.email || null,
    conversationId: conversation.id,
    channel: "whatsapp",
    userMessage,
    history,
    appUrl: env.appUrl,
    createAppointmentFn: createAppointment,
  });
  reply = scheduleProcessed.reply;

  if (scheduleProcessed.scheduled && (commercialLead || waRouting.area === "commercial")) {
    try {
      await agendarReuniaoComercial({
        workspaceId: account.workspace_id,
        empreendimentoId: commercialLead?.empreendimentoId ?? activeEmpId,
        leadCodigo: commercialLead?.leadCodigo ?? null,
        leadPublicoId: commercialLead?.id ?? null,
        contactId: contact.id,
        nomeLead: commercialLead?.nome || customerIdentity.contactName || contact.name || "Lead",
        empresa: commercialLead?.empresa || customerIdentity.companyName || null,
        interesse: commercialLead?.interesse ?? null,
        attendeeEmail: commercialLead?.email || customerIdentity.email || null,
        origem: "whatsapp",
      });
    } catch (schedErr) {
      console.warn("[runWaAiAttendanceReply] falha isolada ao gravar agendamentos_comerciais:", schedErr);
    }
  }

  // 2. Extrai fotos solicitadas [[SEND_IMAGE:URL|Legenda]]
  const imageMatches = [...reply.matchAll(/\[\[SEND_IMAGE:(https?:\/\/[^|\]]+)(?:\|([^\]]*))?\]\]/g)];
  for (const m of imageMatches) {
    reply = reply.replace(m[0], "");
  }
  const cleanReply = formatMessageForChannel("whatsapp", reply.replace(/\n{3,}/g, "\n\n").trim());

  if (cleanReply) {
    const mid = await waSendText(ctx, cleanReply);
    await recordOutbound(ctx, { mid, text: cleanReply, kind: "text", source: "bot" });
  }

  for (const m of imageMatches) {
    const imageUrl = m[1].trim();
    const caption = m[2]?.trim() || undefined;
    try {
      const imgMid = await waSendImage(ctx, imageUrl, caption);
      await recordOutbound(ctx, {
        mid: imgMid,
        text: caption || "[foto]",
        kind: "image",
        payload: { imageUrl },
        source: "bot",
      });
    } catch (err) {
      console.error("[runWaAiAttendanceReply] Falha ao enviar imagem da base:", imageUrl, err);
    }
  }

  await recordAgentInteraction({
    workspaceId: account.workspace_id,
    agentId: (cmsResult.handled ? cmsResult.telemetry?.agente_id : null) ?? agent?.id,
    conversationId: conversation.id,
    contactId: contact.id,
    channel: "whatsapp",
    question: userMessage,
    answer: cleanReply,
    kbHits: cmsResult.handled ? cmsResult.telemetry?.kb_hits : null,
    handoff: handoffTag.handoff,
    startedAt,
  });

  if (
    (cmsResult.handled && cmsResult.telemetry?.kb_hits === 0 && cmsResult.telemetry?.intencao !== "fora_escopo") ||
    isUnansweredAgentReply(cleanReply)
  ) {
    await recordUnansweredDemand({
      workspaceId: account.workspace_id,
      empreendimentoId: cmsResult.handled ? cmsResult.telemetry?.empreendimento_id : conversation.empreendimento_id ?? null,
      contactId: contact.id,
      conversationId: conversation.id,
      channel: "whatsapp",
      question: userMessage,
      intent: cmsResult.handled ? cmsResult.telemetry?.intencao : null,
      agentReply: cleanReply,
      visitorName: customerIdentity.contactName || contact.name || null,
      visitorIdentifier: contact.phone_number || null,
    });
  }

  // 0.5. Roteamento por marca (chave `brand_routing`, desligada por padrão, isolado em try/catch)
  const brandRoutingEnabled = isFeatureEnabled(wsSettings, "brand_routing");
  if (brandRoutingEnabled && (brandTag.brandName !== null || handoffTag.handoff)) {
    try {
      const { routeConversationByBrand } = await import("../crm/brand-routing-server");
      const br = await routeConversationByBrand({
        workspaceId: account.workspace_id,
        contactId: contact.id,
        contactLabel: customerIdentity.contactName || contact.name || contact.phone_number || "Lead",
        conversationId: conversation.id,
        channel: "whatsapp",
        reportedBrand: brandTag.brandName,
        lastUserMessage: userMessage,
        wsSettings,
      });
      if (br.handled) {
        return "handled";
      }
    } catch (err) {
      console.warn("[runWaAiAttendanceReply] erro isolado em brand_routing:", err);
    }
  }

  if (handoffTag.handoff) {
    await transferConversationToHuman(ctx, {
      channel: "whatsapp",
      area: waRouting.area,
      contactLabel: customerIdentity.contactName || contact.name || contact.phone_number || "Lead",
      userMessage,
      history,
      wsSettings,
    });
    return "handled";
  }

  if (qualificationEnabled) {
    try {
      await processQualificationTurn({
        workspaceId: account.workspace_id,
        channel: "whatsapp",
        area: waRouting.area,
        contactId: contact.id,
        contactLabel: customerIdentity.contactName || contact.name || contact.phone_number || "Lead",
        conversationId: conversation.id,
        userMessage,
        history,
        extractedAnswers: qualifyExtracted.answers,
      });
    } catch (err) {
      console.warn("[runWaAiAttendanceReply] erro isolado em qualification_v2:", err);
    }
  }

  return "handled";
}
