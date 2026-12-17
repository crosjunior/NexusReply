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
import { env } from "../env";
import { generateReply } from "./ai";
import { recordOutbound } from "./effects";
import { recordAgentInteraction } from "./agent-metrics";
import { transferConversationToHuman } from "./agent-handoff";
import { extractHandoffTag } from "../agents/handoff";
import {
  checkContactWhatsappTicketAccess,
  issueContactOtp,
  requestWhatsappAccessLiberation,
  verifyContactOtp,
} from "../security/otp-service";
import { isValidOtpFormat, normalizeOtpInput } from "../security/otp-core";
import {
  formatIsolatedTicketsReply,
  isMyTicketsLookupIntent,
  listIsolatedTicketsForRequester,
} from "../security/ticket-isolation";
import { isUnansweredAgentReply, recordUnansweredDemand } from "../security/demand-radar";
import { attachRecentConversationMediaToTicket } from "./media-ticket";
import type { ContactRow, ConversationRow, RunContext, WaAccountRow } from "./types";
import { waSendImage, waSendText } from "./wa-send";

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
}): Promise<"handled" | "no_agent"> {
  const { account, contact, conversation, ctx, waRouting, agent, userMessage, history } = opts;
  const startedAt = Date.now();
  const db = admin();
  const hasHistory = history.length > 1;
  const customerIdentity = await loadCustomerIdentityContext(account.workspace_id, contact);

  // 0. Fluxos determinísticos de segurança: Solicitar liberação, OTP (anti-enumeração + hash) e consulta isolada de chamados
  const trimmedMsg = userMessage.trim();
  const normMsg = trimmedMsg
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (/\bsolicitar\s+liberacao\b/.test(normMsg)) {
    const libMsg = await requestWhatsappAccessLiberation({
      workspaceId: account.workspace_id,
      contactId: contact.id,
      contactLabel: customerIdentity.contactName || contact.name || contact.phone_number || "Contato",
      email: customerIdentity.email,
    });
    const mid = await waSendText(ctx, libMsg);
    await recordOutbound(ctx, { mid, text: libMsg, kind: "text", source: "bot" });
    return "handled";
  }

  const verifyEmailMatch = trimmedMsg.match(/^(?:verificar|codigo|c[óo]digo|validar)\s+([^\s@]+@[^\s@]+\.[^\s@]+)$/i);
  if (verifyEmailMatch) {
    const otpRes = await issueContactOtp({
      workspaceId: account.workspace_id,
      requesterContactId: contact.id,
      email: verifyEmailMatch[1],
    });
    if (otpRes.ok && otpRes.dispatchedCode && otpRes.authorizedPhone) {
      const codeMsg = `Seu código de verificação NexusReply é: *${otpRes.dispatchedCode}*\nVálido por 10 minutos (até 3 tentativas). Não compartilhe este código.`;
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
    const mid = await waSendText(ctx, otpRes.publicMessage);
    await recordOutbound(ctx, { mid, text: otpRes.publicMessage, kind: "text", source: "bot" });
    return "handled";
  }

  if (isValidOtpFormat(trimmedMsg)) {
    const vRes = await verifyContactOtp({
      workspaceId: account.workspace_id,
      contactId: contact.id,
      code: normalizeOtpInput(trimmedMsg),
    });
    const mid = await waSendText(ctx, vRes.message);
    await recordOutbound(ctx, { mid, text: vRes.message, kind: "text", source: "bot" });
    return "handled";
  }

  const accessStatus = await checkContactWhatsappTicketAccess(account.workspace_id, contact.id);

  if (isMyTicketsLookupIntent(trimmedMsg)) {
    if (!accessStatus.allowed) {
      const blockedMsg =
        "Seu acesso para consultar ou abrir chamados pelo WhatsApp foi revogado pela administração.\n\n" +
        "Para revalidar, envie *verificar seuemail@empresa.com* ou responda *SOLICITAR LIBERAÇÃO*.";
      const mid = await waSendText(ctx, blockedMsg);
      await recordOutbound(ctx, { mid, text: blockedMsg, kind: "text", source: "bot" });
      return "handled";
    }

    const isolatedTickets = await listIsolatedTicketsForRequester({
      workspaceId: account.workspace_id,
      solicitanteId: contact.id,
      empreendimentoId: conversation.empreendimento_id ?? waRouting.empreendimento_id ?? null,
    });
    const ticketsReply = formatIsolatedTicketsReply(isolatedTickets);
    const mid = await waSendText(ctx, ticketsReply);
    await recordOutbound(ctx, { mid, text: ticketsReply, kind: "text", source: "bot" });
    return "handled";
  }

  const cmsResult = await runCmsUnifiedAttendance({
    workspaceId: account.workspace_id,
    channel: "whatsapp",
    userMessage,
    history,
    conversationId: conversation.id,
    sessionEmpreendimentoId: conversation.empreendimento_id ?? null,
    forceEmpreendimentoId: waRouting.empreendimento_id ?? null,
    baseAgent: agent,
    contactContext: {
      contactId: contact.id,
      contactName: customerIdentity.contactName || contact.name,
      contactPhone: customerIdentity.phoneNumber || contact.phone_number,
      isKnownCustomer: customerIdentity.isKnownCustomer,
      companyName: customerIdentity.companyName,
      email: customerIdentity.email,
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

  // 0.5. Abertura automática de chamado via IA [[OPEN_TICKET:...]]
  const openTicketCmd = parseOpenTicketTag(reply);
  if (openTicketCmd && !accessStatus.allowed) {
    reply =
      "Seu acesso para abrir chamados pelo WhatsApp foi revogado pela administração.\n\n" +
      "Para revalidar, envie *verificar seuemail@empresa.com* ou responda *SOLICITAR LIBERAÇÃO*.";
  } else if (openTicketCmd) {
    const ticketRoute = classifyTicketQueue(
      openTicketCmd.subject,
      openTicketCmd.description,
      customerIdentity.queues,
    );
    try {
      const createdTicket = await createTicketRecord(
        account.workspace_id,
        {
          subject: openTicketCmd.subject,
          description: openTicketCmd.description || null,
          category: ticketRoute.category,
          impact: openTicketCmd.impact,
          urgency: openTicketCmd.urgency,
          channel: "whatsapp",
          contactId: contact.id,
          companyId: customerIdentity.companyId,
          queueId: ticketRoute.queue?.id ?? null,
          assigneeUserId: ticketRoute.queue?.responsible_user_id ?? null,
          conversationId: conversation.id,
          requesterName: customerIdentity.contactName || contact.name || contact.phone_number,
          requesterEmail: customerIdentity.email,
          type: "incident",
        },
        { source: "ai" },
      );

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
        currentUrgency: openTicketCmd.urgency,
        currentImpact: openTicketCmd.impact,
      });

      const queueLabel = ticketRoute.queue?.name || ticketRoute.category;
      const effectiveUrgency = mediaAttach.upgradedUrgency ?? openTicketCmd.urgency;
      await notify(account.workspace_id, {
        type: "new_ticket_ai",
        title: `Novo chamado #${createdTicket.number} — ${queueLabel}`,
        body: `${customerIdentity.companyName || customerIdentity.contactName || contact.phone_number}: ${openTicketCmd.subject}`,
        link: `/app/tickets/${createdTicket.id}`,
        severity: effectiveUrgency === "critical" || effectiveUrgency === "high" ? "critical" : "warning",
        userId: ticketRoute.queue?.responsible_user_id ?? null,
      });

      const attachSuffix =
        mediaAttach.attachedCount > 0
          ? `\n📎 ${mediaAttach.attachedCount} anexo(s) de mídia vinculados ao chamado.`
          : "";
      const ticketNotice = `\n\n✅ *Chamado #${createdTicket.number} aberto com sucesso!*\n📌 Equipe direcionada: *${queueLabel}*${attachSuffix}`;
      reply = `${openTicketCmd.cleanReply}${ticketNotice}`;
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
    contactName: customerIdentity.contactName || contact.name,
    contactPhone: customerIdentity.phoneNumber || contact.phone_number || null,
    contactEmail: customerIdentity.email ?? null,
    conversationId: conversation.id,
    channel: "whatsapp",
    userMessage,
    history,
    appUrl: env.appUrl,
    createAppointmentFn: createAppointment,
  });
  reply = scheduleProcessed.reply;

  // 2. Extrai fotos solicitadas [[SEND_IMAGE:URL|Legenda]]
  const imageMatches = [...reply.matchAll(/\[\[SEND_IMAGE:(https?:\/\/[^|\]]+)(?:\|([^\]]*))?\]\]/g)];
  for (const m of imageMatches) {
    reply = reply.replace(m[0], "");
  }
  const cleanReply = reply.replace(/\n{3,}/g, "\n\n").trim();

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
    });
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
