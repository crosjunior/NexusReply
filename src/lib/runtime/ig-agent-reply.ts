import "server-only";
import { admin } from "../supabase/admin";
import { buildAgentPrompt, findActiveAgentForChannel, matchesHandoffKeyword } from "../ai/agent-service";
import { transcribeAudio } from "../ai/transcribe";
import { createAppointment } from "../calendar/service";
import { processScheduleTagsInReply } from "../calendar/invite";
import { applyAreaTag, type ServiceArea } from "../crm/areas";
import { notify } from "../crm/audit";
import { runAutomations } from "../crm/automation-runner";
import { loadCustomerIdentityContext } from "../crm/customer-identity";
import { classifyTicketQueue, parseOpenTicketTag } from "../crm/ticket-routing";
import { createTicketRecord } from "../crm/tickets-server";
import { buildQualificationPromptSection, extractQualifyTags } from "../crm/qualification";
import { loadQualificationAnswers, loadQualificationConfig, processQualificationTurn } from "../crm/qualification-server";
import { runCmsUnifiedAttendance } from "../cms/orchestrator";
import { formatMessageForChannel } from "../cms/channel-format";
import { env } from "../env";
import { IgApiError, sendMessage, typingOn } from "../instagram/api";
import { isFeatureEnabled } from "../workspace/feature-keys";
import { generateReply } from "./ai";
import { isBotPaused, isContactOptedOut } from "./bot-control";
import { loadHistory, recordOutbound } from "./effects";
import { recordAgentInteraction } from "./agent-metrics";
import { transferConversationToHuman } from "./agent-handoff";
import { extractHandoffTag } from "../agents/handoff";
import { extractBrandTag } from "../crm/brand-routing";
import { handleChannelFormTurn } from "../forms/channel-runtime";
import type { ContactRow, ConversationRow, IgAccountRow, RunContext } from "./types";

const MAX_IG_AUDIO_BYTES = 10 * 1024 * 1024;

/**
 * Divide uma resposta longa em até `maxChunks` mensagens de até `maxChunk` caracteres
 * (padrão Meta Direct <= 1000 chars), priorizando quebras de parágrafo, frase ou espaço.
 */
export function splitInstagramMessage(
  text: string,
  maxChunk = 950,
  maxChunks = 2,
): string[] {
  const clean = (text ?? "").trim();
  if (!clean) return [];
  if (clean.length <= maxChunk || maxChunks <= 1) {
    return [clean.slice(0, maxChunk).trim()];
  }

  const chunks: string[] = [];
  let remaining = clean;
  const minSplit = Math.floor(maxChunk * 0.4);

  while (remaining.length > 0 && chunks.length < maxChunks) {
    if (remaining.length <= maxChunk) {
      chunks.push(remaining);
      break;
    }

    const isLastChunk = chunks.length === maxChunks - 1;
    const windowLimit = isLastChunk ? maxChunk - 3 : maxChunk;
    const slice = remaining.slice(0, windowLimit + 1);

    let splitAt = -1;
    for (const sep of ["\n\n", "\n", ". ", "! ", "? ", " "]) {
      const idx = slice.lastIndexOf(sep);
      if (idx >= minSplit) {
        splitAt = idx + (sep.trim().length > 0 ? 1 : 0);
        break;
      }
    }

    if (splitAt <= 0) {
      splitAt = windowLimit;
    }

    const part = remaining.slice(0, splitAt).trim();
    if (isLastChunk) {
      chunks.push(`${part}...`.slice(0, maxChunk).trim());
      break;
    }

    chunks.push(part);
    remaining = remaining.slice(splitAt).trim();
  }

  return chunks.filter(Boolean);
}

/** Verifica se a janela de 24h do Instagram Direct está aberta antes de consumir LLM. */
export function isInstagramWindowOpen(
  windowExpiresAt: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!windowExpiresAt) return false;
  const ms = Date.parse(windowExpiresAt);
  if (Number.isNaN(ms)) return false;
  return ms > now.getTime();
}

/** Baixa áudio recebido por URL no Instagram (HTTPS) e transcreve usando o módulo de P4. */
export async function transcribeInstagramAudioUrl(
  url: string,
  opts: {
    preferredProvider?: "gemini" | "openai";
    workspaceId?: string | null;
  },
) {
  if (!url || !/^https:\/\//i.test(url)) {
    return { ok: false as const, error: "invalid_audio_url" };
  }
  try {
    const res = await fetch(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      return { ok: false as const, error: `download_http_${res.status}` };
    }
    const contentLen = Number(res.headers.get("content-length") || 0);
    if (contentLen > MAX_IG_AUDIO_BYTES) {
      return { ok: false as const, error: "audio_too_large" };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > MAX_IG_AUDIO_BYTES) {
      return { ok: false as const, error: "audio_size_out_of_bounds" };
    }
    const mimeType = res.headers.get("content-type") || "audio/mp4";
    return await transcribeAudio({
      base64: buf.toString("base64"),
      mimeType,
      preferredProvider: opts.preferredProvider,
      workspaceId: opts.workspaceId,
      channel: "instagram",
    });
  } catch (err) {
    return {
      ok: false as const,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export type InstagramAiReplyOutcome =
  | "replied"
  | "handoff"
  | "window_closed"
  | "skipped"
  | "no_agent"
  | "error";

/**
 * Executa o atendimento de IA no Instagram Direct quando nenhum fluxo ou gatilho
 * respondeu antes. Reaproveita os mesmos serviços de baixo nível do runtime sem
 * alterar `processWaEvent`.
 */
export async function handleInstagramAiReply(opts: {
  account: IgAccountRow;
  contact: ContactRow;
  conversation: ConversationRow;
  ctx: RunContext;
  token: string;
  wsSettings: Record<string, unknown> | null;
  igRouting: { agent_id?: string | null; area: ServiceArea; areas: ServiceArea[]; empreendimento_id?: string | null };
  userMessage: string;
  historyOverride?: { role: "user" | "assistant"; content: string }[];
}): Promise<InstagramAiReplyOutcome> {
  const { account, contact, conversation, ctx, token, wsSettings, igRouting, userMessage } = opts;
  const startedAt = Date.now();

  // 1. Checa janela de 24h ANTES de chamar qualquer LLM (economia de tokens)
  if (!isInstagramWindowOpen(contact.window_expires_at)) {
    return "window_closed";
  }

  // 2. Respeita P3 (opt-out LGPD e pausa do bot)
  if (isFeatureEnabled(wsSettings, "optout_lgpd") && isContactOptedOut(contact)) {
    return "skipped";
  }
  if (isFeatureEnabled(wsSettings, "bot_control_v2")) {
    if (isBotPaused(conversation)) return "skipped";
  } else if (conversation.status !== "bot") {
    return "skipped";
  }
  if (conversation.status !== "bot") {
    return "skipped";
  }

  const trimmedInput = userMessage.trim();
  if (!trimmedInput || !contact.igsid) {
    return "skipped";
  }

  const db = admin();
  const agent = await findActiveAgentForChannel(account.workspace_id, "instagram", {
    preferredAgentId: igRouting.agent_id,
    area: igRouting.area,
    areas: igRouting.areas,
  });

  // 3. Transferência imediata por palavra-chave de handoff
  if (agent && matchesHandoffKeyword(agent, trimmedInput)) {
    const handoffMsg =
      "Certo! Estou transferindo seu atendimento para um especialista humano. Em instantes alguém da equipe continua por aqui.";
    try {
      const sent = await sendMessage(
        token,
        { id: contact.igsid },
        { text: handoffMsg },
        { igUserId: account.ig_user_id },
      );
      await recordOutbound(ctx, { mid: sent.message_id, text: handoffMsg, kind: "text", source: "bot" });
    } catch (err) {
      if (err instanceof IgApiError && err.isAuth) {
        await db.from("ig_accounts").update({ status: "token_expired" }).eq("id", account.id);
      }
      return "error";
    }

    const { error: hErr } = await db
      .from("conversations")
      .update({ status: "human", unread_count: 1, human_handoff: true })
      .eq("id", conversation.id);
    if (hErr) {
      await db.from("conversations").update({ status: "human", unread_count: 1 }).eq("id", conversation.id);
    }
    await recordOutbound(ctx, { kind: "system", text: "Conversa transferida para atendimento humano", source: "system" });
    await recordAgentInteraction({
      workspaceId: account.workspace_id,
      agentId: agent.id,
      conversationId: conversation.id,
      contactId: contact.id,
      channel: "instagram",
      question: trimmedInput,
      answer: handoffMsg,
      handoff: true,
      startedAt,
    });

    try {
      await runAutomations(account.workspace_id, "conversation_handoff", {
        entityType: "conversation",
        entityId: conversation.id,
        data: {
          channel: "instagram",
          contact_id: contact.id,
          contact_name: contact.name || contact.username,
          message_text: trimmedInput,
        },
      });
    } catch (err) {
      console.error("[handleInstagramAiReply] Erro em automação pós-handoff:", err);
    }
    if (isFeatureEnabled(wsSettings, "qualification_v2") || isFeatureEnabled(wsSettings, "round_robin")) {
      try {
        const hHistory = opts.historyOverride ? [...opts.historyOverride] : await loadHistory(conversation.id);
        await processQualificationTurn({
          workspaceId: account.workspace_id,
          channel: "instagram",
          area: igRouting.area,
          contactId: contact.id,
          contactLabel: contact.name || (contact.username ? `@${contact.username}` : "Lead IG"),
          conversationId: conversation.id,
          userMessage: trimmedInput,
          history: hHistory,
          extractedAnswers: {},
          forceHandoff: true,
          handoffReason: "Palavra-chave de transferência para humano",
        });
      } catch (err) {
        console.warn("[handleInstagramAiReply] erro isolado em handoff P7:", err);
      }
    }
    return "handoff";
  }

  // 4. Histórico, identidade CRM e geração da resposta
  const history = opts.historyOverride
    ? [...opts.historyOverride]
    : await loadHistory(conversation.id);
  if (!opts.historyOverride && history.at(-1)?.content !== trimmedInput) {
    history.push({ role: "user", content: trimmedInput });
  }
  const hasHistory = history.length > 1;

  // Formulários Omnichannel configurados no canal Instagram (bloco único, passo a passo ou link)
  try {
    const lastAssistantIg = [...history].reverse().find((h) => h.role === "assistant")?.content ?? "";
    const formTurn = await handleChannelFormTurn({
      workspaceId: account.workspace_id,
      channel: "instagram",
      accountId: account.id,
      contact: {
        id: contact.id,
        name: contact.name || contact.username || null,
        email: (contact as { email?: string | null }).email ?? null,
        phone_number: (contact as { phone_number?: string | null }).phone_number ?? null,
        company: (contact as { company?: string | null }).company ?? null,
      },
      conversationId: conversation.id,
      userMessage: trimmedInput,
      lastAssistantMessage: lastAssistantIg,
      appUrl: env.appUrl,
      isFirstContact: !hasHistory,
    });
    if (formTurn.handled && formTurn.replyText) {
      const igReply = formatMessageForChannel("instagram", formTurn.replyText);
      const chunks = splitInstagramMessage(igReply, 950, 2);
      for (const chunk of chunks) {
        const sent = await sendMessage(
          token,
          { id: contact.igsid },
          { text: chunk },
          { igUserId: account.ig_user_id },
        );
        await recordOutbound(ctx, { mid: sent.message_id, text: chunk, kind: "text", source: "bot" });
      }
      return "replied";
    }
  } catch (formErr) {
    console.warn("[handleInstagramAiReply] erro no fluxo de formulário do canal:", formErr);
  }
  const customerIdentity = await loadCustomerIdentityContext(account.workspace_id, contact);

  const cmsResult = await runCmsUnifiedAttendance({
    workspaceId: account.workspace_id,
    channel: "instagram",
    userMessage: trimmedInput,
    history,
    conversationId: conversation.id,
    sessionEmpreendimentoId: conversation.empreendimento_id ?? null,
    forceEmpreendimentoId: igRouting.empreendimento_id ?? null,
    baseAgent: agent,
    contactContext: {
      contactId: contact.id,
      contactName: customerIdentity.contactName || contact.name || contact.username,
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

  const qualificationEnabled = isFeatureEnabled(wsSettings, "qualification_v2");
  let reply = "";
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
        console.warn("[handleInstagramAiReply] falha ao montar seção qualification_v2:", err);
      }
    }

    let prompt = await buildAgentPrompt(agent, trimmedInput, {
      contactId: contact.id,
      conversationId: conversation.id,
      contactName: customerIdentity.contactName || contact.name || contact.username,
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
      channel: "instagram",
      historyText: history
        .filter((h) => h.role === "user")
        .map((h) => h.content)
        .join(" "),
      recentMessages: history,
    });
    if (igRouting.areas.length > 1) {
      prompt += `\n\n[MODO ORQUESTRADOR MULTI-ÁREA]\nEste canal atende múltiplas áreas: ${igRouting.areas.join(", ")}.\nIdentifique o interesse do usuário (commercial = vendas/comercial/lead; relationship = pós-venda/suporte/cliente B2B; public = público geral/dúvidas/informações). Quando identificar claramente a área, inclua ao final da resposta exatamente a tag oculta [[ROUTE:commercial]], [[ROUTE:relationship]] ou [[ROUTE:public]].`;
    }
    reply = await generateReply({
      systemPrompt: prompt,
      history,
      channel: "instagram",
      workspaceId: account.workspace_id,
      source: "instagram_agent",
    });
  }

  // 5. Efeitos ocultos ([[ROUTE]], [[QUALIFY]], [[OPEN_TICKET]], [[SCHEDULE]], [[SEND_IMAGE]])
  const qualifyExtracted = extractQualifyTags(reply);
  reply = qualifyExtracted.cleanText;

  // Pedido de transferência para humano [[HANDOFF]]: nunca vai para o cliente
  const handoffTag = extractHandoffTag(reply);
  reply = handoffTag.text;

  // Marca identificada [[BRAND:nome]]: sempre removida antes do envio (mesmo malformada)
  const brandTag = extractBrandTag(reply);
  reply = brandTag.text;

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

  const openTicketCmd = parseOpenTicketTag(reply);
  if (openTicketCmd) {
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
          channel: "instagram",
          contactId: contact.id,
          companyId: customerIdentity.companyId,
          queueId: ticketRoute.queue?.id ?? null,
          assigneeUserId: ticketRoute.queue?.responsible_user_id ?? null,
          conversationId: conversation.id,
          requesterName: customerIdentity.contactName || contact.name || contact.username,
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

      const queueLabel = ticketRoute.queue?.name || ticketRoute.category;
      await notify(account.workspace_id, {
        type: "new_ticket_ai",
        title: `Novo chamado #${createdTicket.number} — ${queueLabel}`,
        body: `${customerIdentity.companyName || customerIdentity.contactName || contact.username || "Lead IG"}: ${openTicketCmd.subject}`,
        link: `/app/tickets/${createdTicket.id}`,
        severity: openTicketCmd.urgency === "critical" || openTicketCmd.urgency === "high" ? "critical" : "warning",
        userId: ticketRoute.queue?.responsible_user_id ?? null,
      });

      const ticketNotice = `\n\nChamado #${createdTicket.number} aberto com sucesso! Equipe direcionada: ${queueLabel}.`;
      reply = `${openTicketCmd.cleanReply}${ticketNotice}`;
    } catch (err) {
      console.error("[handleInstagramAiReply] Falha ao abrir chamado pela IA:", err);
      reply = openTicketCmd.cleanReply;
    }
  }

  const scheduleProcessed = await processScheduleTagsInReply({
    reply,
    workspaceId: account.workspace_id,
    contactId: contact.id,
    contactName: customerIdentity.contactName || contact.name || contact.username,
    contactPhone: customerIdentity.phoneNumber || null,
    contactEmail: customerIdentity.email ?? null,
    conversationId: conversation.id,
    channel: "instagram",
    userMessage: trimmedInput,
    history,
    appUrl: env.appUrl,
    createAppointmentFn: createAppointment,
  });
  reply = scheduleProcessed.reply;

  const imageList: { url: string; caption?: string }[] = [];
  const imageMatches = [...reply.matchAll(/\[\[SEND_IMAGE:(https?:\/\/[^|\]]+)(?:\|([^\]]*))?\]\]/g)];
  for (const m of imageMatches) {
    imageList.push({ url: m[1].trim(), caption: m[2]?.trim() || undefined });
    reply = reply.replace(m[0], "");
  }

  const cleanReply = formatMessageForChannel("instagram", reply);
  const chunks = splitInstagramMessage(cleanReply, 950, 2);

  // 6. Envio via Instagram Direct (até 2 DMs <= 950 chars + imagens separadas)
  try {
    await typingOn(token, contact.igsid);

    for (const chunk of chunks) {
      const sent = await sendMessage(
        token,
        { id: contact.igsid },
        { text: chunk },
        { igUserId: account.ig_user_id },
      );
      await recordOutbound(ctx, { mid: sent.message_id, text: chunk, kind: "text", source: "bot" });
    }

    for (const img of imageList) {
      try {
        const imgSent = await sendMessage(
          token,
          { id: contact.igsid },
          { attachment: { type: "image", payload: { url: img.url } } },
          { igUserId: account.ig_user_id },
        );
        await recordOutbound(ctx, {
          mid: imgSent.message_id,
          text: img.caption || "[foto]",
          kind: "image",
          payload: { imageUrl: img.url },
          source: "bot",
        });
      } catch (imgErr) {
        if (imgErr instanceof IgApiError && (imgErr.isAuth || imgErr.isWindowClosed)) {
          throw imgErr;
        }
        console.warn("[handleInstagramAiReply] Falha ao enviar imagem no Instagram:", img.url, imgErr);
      }
    }

    await recordAgentInteraction({
      workspaceId: account.workspace_id,
      agentId: (cmsResult.handled ? cmsResult.telemetry?.agente_id : null) ?? agent?.id,
      conversationId: conversation.id,
      contactId: contact.id,
      channel: "instagram",
      question: trimmedInput,
      answer: cleanReply,
      kbHits: cmsResult.handled ? cmsResult.telemetry?.kb_hits : null,
      handoff: handoffTag.handoff,
      startedAt,
    });

    // Roteamento por marca (chave `brand_routing`, desligada por padrão, isolado em try/catch)
    const brandRoutingEnabled = isFeatureEnabled(wsSettings, "brand_routing");
    if (brandRoutingEnabled && (brandTag.brandName !== null || handoffTag.handoff)) {
      try {
        const { routeConversationByBrand } = await import("../crm/brand-routing-server");
        const br = await routeConversationByBrand({
          workspaceId: account.workspace_id,
          contactId: contact.id,
          contactLabel: customerIdentity.contactName || contact.name || (contact.username ? `@${contact.username}` : "Lead IG"),
          conversationId: conversation.id,
          channel: "instagram",
          reportedBrand: brandTag.brandName,
          lastUserMessage: trimmedInput,
          wsSettings,
        });
        if (br.handled) {
          return "handoff";
        }
      } catch (err) {
        console.warn("[handleInstagramAiReply] erro isolado em brand_routing:", err);
      }
    }

    if (handoffTag.handoff) {
      await transferConversationToHuman(ctx, {
        channel: "instagram",
        area: igRouting.area,
        contactLabel: customerIdentity.contactName || contact.name || (contact.username ? `@${contact.username}` : "Lead IG"),
        userMessage: trimmedInput,
        history,
        wsSettings,
      });
      return "handoff";
    }

    if (qualificationEnabled) {
      try {
        await processQualificationTurn({
          workspaceId: account.workspace_id,
          channel: "instagram",
          area: igRouting.area,
          contactId: contact.id,
          contactLabel: customerIdentity.contactName || contact.name || contact.username || "Lead IG",
          conversationId: conversation.id,
          userMessage: trimmedInput,
          history,
          extractedAnswers: qualifyExtracted.answers,
        });
      } catch (err) {
        console.warn("[handleInstagramAiReply] erro isolado em qualification_v2:", err);
      }
    }

    return "replied";
  } catch (err) {
    if (err instanceof IgApiError) {
      if (err.isAuth) {
        await db.from("ig_accounts").update({ status: "token_expired" }).eq("id", account.id);
        return "error";
      }
      if (err.isWindowClosed) {
        return "window_closed";
      }
    }
    console.warn("[handleInstagramAiReply] Falha no envio pela Meta API:", err);
    return "error";
  }
}
