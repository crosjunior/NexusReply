import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { buildPublicStorageUrl } from "@/lib/supabase/storage-url";
import { applyAreaTag, resolveChannelRouting } from "@/lib/crm/areas";
import { ensureAutoDealForContact } from "@/lib/crm/auto-deal";
import { refreshContactLeadScore } from "@/lib/crm/lead-scoring-realtime";
import { loadWorkspaceSettingsCached } from "@/lib/workspace/features";
import {
  buildIdentifiedLead,
  handleSiteAgentReply,
  isRatingPromptReply,
  type IdentifiedLeadInfo,
} from "@/lib/runtime/site-agent-reply";
import { buildPublicCorsHeaders, resolveCorsOrigin } from "@/lib/webchat/public-leads";
import {
  buildChatbotOfflineCode,
  buildFallbackAttendanceReply,
  type WebchatFallbackContact,
} from "@/lib/webchat/fallback-helpers";
import { resolveWebchatFallbackContacts } from "@/lib/webchat/service-health";
import { reportSystemErrorAsync } from "@/lib/errors/service";
import { isGenericLeadName } from "@/lib/agents/conversation-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MessageBodySchema = z.object({
  key: z.string().trim().min(8).max(120),
  visitorId: z.string().trim().min(6).max(80).optional(),
  visitorName: z.string().trim().max(80).optional(),
  text: z.string().trim().max(2000).optional().default(""),
  attachmentUrl: z.string().trim().url().max(1000).optional(),
  attachmentDataUrl: z.string().trim().max(8_000_000).optional(),
  attachmentName: z.string().trim().max(160).optional(),
  attachmentMime: z.string().trim().max(60).optional(),
});

const ALLOWED_IMG_MIMES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
const MAX_IMG_BYTES = 5 * 1024 * 1024;

async function uploadWebchatBuffer(opts: {
  workspaceId: string;
  visitorId: string;
  buffer: Buffer;
  mime: string;
}): Promise<string | null> {
  const mime = opts.mime.toLowerCase();
  const ext = ALLOWED_IMG_MIMES[mime];
  if (!ext) return null;
  if (opts.buffer.byteLength === 0 || opts.buffer.byteLength > MAX_IMG_BYTES) return null;

  const db = admin();
  const safeWs = opts.workspaceId.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeVid = opts.visitorId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "anon";
  const filePath = `webchat-attachments/${safeWs}/${safeVid}/${randomUUID()}.${ext}`;
  const { error } = await db.storage.from("cms-media").upload(filePath, opts.buffer, {
    contentType: mime,
    upsert: false,
  });
  if (error) {
    console.warn("[webchat/message] falha no upload de imagem:", error.message);
    return null;
  }
  return buildPublicStorageUrl("cms-media", filePath);
}

function parseDataUrlImage(dataUrl: string): { mime: string; buffer: Buffer } | null {
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  if (!ALLOWED_IMG_MIMES[mime]) return null;
  const buffer = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMG_BYTES) return null;
  return { mime, buffer };
}

function buildWebchatQuickActions(handoff: boolean): Array<{ label: string; payload: string }> {
  if (handoff) {
    return [
      { label: "Horário de funcionamento", payload: "Qual o horário de funcionamento?" },
      { label: "Endereço e como chegar", payload: "Qual o endereço e como chegar?" },
    ];
  }
  return [
    { label: "Horário de funcionamento", payload: "Qual o horário de funcionamento hoje?" },
    { label: "Encontrar loja / serviço", payload: "Quero encontrar uma loja ou serviço" },
    { label: "Falar com comercial", payload: "Quero informações comerciais / locação" },
    { label: "Abrir chamado", payload: "Preciso abrir um chamado de atendimento" },
  ];
}

function extractIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd ? fwd.split(",")[0] : req.headers.get("x-real-ip") || "unknown").trim().slice(0, 64);
}

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  return new NextResponse(null, {
    status: 204,
    headers: buildPublicCorsHeaders(origin),
  });
}

export async function GET(req: NextRequest) {
  const origin = req.headers.get("origin");
  let headers: Record<string, string> = buildPublicCorsHeaders(null);

  try {
    const key = req.nextUrl.searchParams.get("key")?.trim();
    const visitorId = req.nextUrl.searchParams.get("visitorId")?.trim();
    if (!key || !visitorId) {
      return NextResponse.json({ messages: [] }, { status: 200, headers });
    }

    const db = admin();
    const { data: keyRow } = await db
      .from("workspace_public_keys")
      .select("workspace_id, allowed_origins")
      .eq("public_key", key)
      .eq("is_active", true)
      .maybeSingle();
    if (!keyRow?.workspace_id) {
      return NextResponse.json({ error: "Chave inválida." }, { status: 401, headers });
    }

    const allowedOrigins = (keyRow.allowed_origins as string[] | null) ?? [];
    headers = buildPublicCorsHeaders(origin ? resolveCorsOrigin(origin, allowedOrigins) : null);

    const { data: contact } = await db
      .from("contacts")
      .select("id, name, email")
      .eq("workspace_id", keyRow.workspace_id)
      .eq("channel", "site")
      .eq("username", `site_${visitorId}`)
      .maybeSingle();
    if (!contact?.id) return NextResponse.json({ messages: [] }, { status: 200, headers });

    const { data: conv } = await db
      .from("conversations")
      .select("id")
      .eq("workspace_id", keyRow.workspace_id)
      .eq("contact_id", contact.id)
      .maybeSingle();
    if (!conv?.id) return NextResponse.json({ messages: [] }, { status: 200, headers });

    const { data: msgs } = await db
      .from("messages")
      .select("id, direction, source, text, created_at")
      .eq("conversation_id", conv.id)
      .order("created_at", { ascending: true })
      .limit(50);

    const knownContactName =
      contact.name && !isGenericLeadName(contact.name) ? String(contact.name) : null;
    const identifiedLead = buildIdentifiedLead(knownContactName, contact.email as string | null);

    return NextResponse.json(
      { conversationId: conv.id, contactName: knownContactName, identifiedLead, messages: msgs ?? [] },
      { status: 200, headers },
    );
  } catch (err) {
    console.error("[webchat/message GET] erro inesperado:", err);
    return NextResponse.json(
      { error: "Não foi possível carregar o histórico do chat.", messages: [] },
      { status: 500, headers },
    );
  }
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  let headers: Record<string, string> = buildPublicCorsHeaders(null);

  try {
    const contentType = req.headers.get("content-type") || "";
    let raw: unknown;
    let pendingUpload: { buffer: Buffer; mime: string } | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const rawAttUrl = String(form.get("attachmentUrl") || "").trim();
      raw = {
        key: String(form.get("key") || form.get("publicKey") || "").trim(),
        visitorId: String(form.get("visitorId") || form.get("sessionId") || "").trim() || undefined,
        visitorName: String(form.get("visitorName") || "").trim() || undefined,
        text: String(form.get("text") || form.get("message") || "").trim(),
        attachmentUrl: rawAttUrl && /^https?:\/\//i.test(rawAttUrl) ? rawAttUrl : undefined,
      };
      const file = form.get("file") || form.get("photo") || form.get("attachment");
      if (file instanceof File && file.size > 0) {
        if (file.size > MAX_IMG_BYTES) {
          return NextResponse.json(
            { error: "A imagem deve ter no máximo 5 MB." },
            { status: 400, headers },
          );
        }
        const mime = (file.type || "").toLowerCase();
        if (!ALLOWED_IMG_MIMES[mime]) {
          return NextResponse.json(
            { error: "Formato de imagem inválido. Envie JPG, PNG, WebP ou GIF." },
            { status: 400, headers },
          );
        }
        pendingUpload = { buffer: Buffer.from(await file.arrayBuffer()), mime };
      }
    } else {
      try {
        raw = await req.json();
      } catch {
        return NextResponse.json({ error: "JSON inválido." }, { status: 400, headers });
      }
    }

    const parsed = MessageBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Mensagem inválida." },
        { status: 400, headers },
      );
    }

    if (!pendingUpload && parsed.data.attachmentDataUrl) {
      const decoded = parseDataUrlImage(parsed.data.attachmentDataUrl);
      if (!decoded) {
        return NextResponse.json(
          { error: "Imagem inválida ou maior que 5 MB. Use JPG, PNG, WebP ou GIF." },
          { status: 400, headers },
        );
      }
      pendingUpload = decoded;
    }

    if (!parsed.data.text && !parsed.data.attachmentUrl && !pendingUpload) {
      return NextResponse.json(
        { error: "Envie uma mensagem ou uma foto." },
        { status: 400, headers },
      );
    }

    const db = admin();
    const { data: keyRow } = await db
      .from("workspace_public_keys")
      .select("workspace_id, allowed_origins")
      .eq("public_key", parsed.data.key)
      .eq("is_active", true)
      .maybeSingle();
    if (!keyRow?.workspace_id) {
      return NextResponse.json({ error: "Chave inválida ou inativa." }, { status: 401, headers });
    }

    const allowedOrigins = (keyRow.allowed_origins as string[] | null) ?? [];
    headers = buildPublicCorsHeaders(origin ? resolveCorsOrigin(origin, allowedOrigins) : null);

    const wsId = String(keyRow.workspace_id);
    const ip = extractIp(req);
    const { data: rateOk } = await db.rpc("consume_public_rate", {
      p_bucket_key: `webchat:ip:${ip}`,
      p_max_per_hour: 120,
    });
    if (rateOk === false) {
      return NextResponse.json(
        { error: "Muitas mensagens em pouco tempo. Aguarde alguns minutos." },
        { status: 429, headers },
      );
    }

    const visitorId = parsed.data.visitorId || randomUUID().replace(/-/g, "").slice(0, 16);
    const handle = `site_${visitorId}`;
    const nowIso = new Date().toISOString();

    let resolvedAttachmentUrl: string | null = parsed.data.attachmentUrl ?? null;
    if (!resolvedAttachmentUrl && pendingUpload) {
      resolvedAttachmentUrl = await uploadWebchatBuffer({
        workspaceId: wsId,
        visitorId,
        buffer: pendingUpload.buffer,
        mime: pendingUpload.mime,
      });
    }
    const effectiveUserText =
      parsed.data.text && resolvedAttachmentUrl
        ? `${parsed.data.text}\n[Foto anexada: ${resolvedAttachmentUrl}]`
        : parsed.data.text || `[Foto anexada: ${resolvedAttachmentUrl}]`;

    let { data: contact } = await db
      .from("contacts")
      .select("id, name, email")
      .eq("workspace_id", wsId)
      .eq("channel", "site")
      .eq("username", handle)
      .maybeSingle();

    let isNewContact = false;
    if (!contact?.id) {
      const { data: created, error } = await db
        .from("contacts")
        .insert({
          workspace_id: wsId,
          channel: "site",
          origin: "site",
          username: handle,
          name: parsed.data.visitorName || "Visitante do Site",
          tags: [],
          fields: { visitor_id: visitorId },
          last_interaction_at: nowIso,
        })
        .select("id, name, email")
        .single();
      if (error) {
        return NextResponse.json({ error: "Falha ao iniciar atendimento." }, { status: 500, headers });
      }
      contact = created;
      isNewContact = true;
    } else {
      await db
        .from("contacts")
        .update({ last_interaction_at: nowIso })
        .eq("id", contact.id)
        .eq("workspace_id", wsId);
    }

    const wsSettings = await loadWorkspaceSettingsCached(wsId);
    const webchatRouting = resolveChannelRouting(null, wsSettings, "webchat");

    let { data: conv } = await db
      .from("conversations")
      .select("id")
      .eq("workspace_id", wsId)
      .eq("contact_id", contact.id)
      .maybeSingle();

    if (!conv?.id) {
      const convPayload: Record<string, unknown> = {
        workspace_id: wsId,
        contact_id: contact.id,
        channel: "site",
        status: "bot",
        area: webchatRouting.area,
        conv_tags: applyAreaTag([], webchatRouting.area),
        last_message_at: nowIso,
        last_message_preview: effectiveUserText.slice(0, 140),
        unread_count: 1,
      };
      if (webchatRouting.queue_id) convPayload.queue_id = webchatRouting.queue_id;
      if (webchatRouting.empreendimento_id) convPayload.empreendimento_id = webchatRouting.empreendimento_id;

      const { data: createdConv, error } = await db
        .from("conversations")
        .insert(convPayload)
        .select("id")
        .single();
      if (error) {
        return NextResponse.json({ error: "Falha ao criar conversa." }, { status: 500, headers });
      }
      conv = createdConv;

      // Registra também a saudação inicial do widget na conversa para que o Inbox exiba o diálogo completo
      try {
        const { data: wcGreet } = await db
          .from("webchat_configs")
          .select("greeting")
          .eq("workspace_id", wsId)
          .maybeSingle();
        const initialGreeting = typeof wcGreet?.greeting === "string" ? wcGreet.greeting.trim() : "";
        if (initialGreeting) {
          await db.from("messages").insert({
            workspace_id: wsId,
            conversation_id: conv.id,
            direction: "out",
            source: "bot",
            kind: "text",
            text: initialGreeting,
          });
        }
      } catch {
        // isolado — não bloqueia o atendimento
      }
    } else {
      await db
        .from("conversations")
        .update({
          last_message_at: nowIso,
          last_message_preview: effectiveUserText.slice(0, 140),
        })
        .eq("id", conv.id)
        .eq("workspace_id", wsId);
    }

    await db.from("messages").insert({
      workspace_id: wsId,
      conversation_id: conv.id,
      direction: "in",
      source: "user",
      kind: resolvedAttachmentUrl ? "image" : "text",
      text: effectiveUserText,
    });

    if (resolvedAttachmentUrl) {
      try {
        const { data: openTicket } = await db
          .from("tickets")
          .select("id, metadata")
          .eq("workspace_id", wsId)
          .or(`conversation_id.eq.${conv.id},contact_id.eq.${contact.id}`)
          .in("status", ["open", "in_progress", "aberto", "em_andamento", "pendente"])
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (openTicket?.id) {
          const prevMeta =
            openTicket.metadata && typeof openTicket.metadata === "object"
              ? (openTicket.metadata as Record<string, unknown>)
              : {};
          const prevAtts = Array.isArray(prevMeta.attachments)
            ? (prevMeta.attachments as unknown[]).map(String)
            : [];
          if (!prevAtts.includes(resolvedAttachmentUrl)) prevAtts.push(resolvedAttachmentUrl);
          await db
            .from("tickets")
            .update({
              metadata: {
                ...prevMeta,
                attachments: prevAtts,
                last_attachment_url: resolvedAttachmentUrl,
              },
            })
            .eq("id", openTicket.id)
            .eq("workspace_id", wsId);
        }
      } catch {
        // best-effort
      }
    }

    if (isNewContact) {
      try {
        await ensureAutoDealForContact({
          workspaceId: wsId,
          contactId: contact.id,
          conversationId: conv.id,
          channel: "site",
          area: webchatRouting.area,
          contactName: contact.name,
          settings: wsSettings,
        });
      } catch {
        // isolado
      }
    }

    try {
      await refreshContactLeadScore(wsId, contact.id);
    } catch {
      // isolado
    }

    let reply: string | null = null;
    let handoff = false;
    let aiFallback = false;
    let fallbackContact: WebchatFallbackContact | undefined;
    let resolvedLeadName: string | null =
      contact.name && !isGenericLeadName(contact.name) ? String(contact.name) : null;
    let identifiedLead: IdentifiedLeadInfo | null = buildIdentifiedLead(
      resolvedLeadName,
      (contact as { email?: string | null }).email ?? null,
    );
    let isRatingPrompt = false;

    try {
      const aiRes = await handleSiteAgentReply({
        workspaceId: wsId,
        contactId: contact.id,
        conversationId: conv.id,
        contactName: contact.name,
        userMessage: effectiveUserText,
      });
      reply = aiRes.reply;
      handoff = aiRes.handoff;
      if (aiRes.contactName && !isGenericLeadName(aiRes.contactName)) {
        resolvedLeadName = aiRes.contactName;
      }
      if (aiRes.identifiedLead !== undefined) {
        identifiedLead = aiRes.identifiedLead;
      } else {
        identifiedLead = buildIdentifiedLead(
          resolvedLeadName,
          aiRes.contactEmail ?? (contact as { email?: string | null }).email ?? null,
        );
      }
      isRatingPrompt =
        typeof aiRes.isRatingPrompt === "boolean"
          ? aiRes.isRatingPrompt
          : !aiRes.aiUnavailable && isRatingPromptReply(reply);
      if (aiRes.aiUnavailable) {
        aiFallback = true;
        fallbackContact = aiRes.fallbackContact;
      }
    } catch (aiErr) {
      console.error("[webchat/message] falha ao gerar resposta IA:", aiErr);
      aiFallback = true;
      handoff = true;
      try {
        const { data: wc } = await db
          .from("webchat_configs")
          .select("whatsapp_bridge_enabled, whatsapp_number")
          .eq("workspace_id", wsId)
          .maybeSingle();
        fallbackContact = await resolveWebchatFallbackContacts(wsId, {
          whatsappNumber: wc?.whatsapp_number ?? null,
          whatsappBridgeEnabled: Boolean(wc?.whatsapp_bridge_enabled && wc?.whatsapp_number),
          empreendimentoId: webchatRouting.empreendimento_id ?? null,
        });
        reply = buildFallbackAttendanceReply({ contact: fallbackContact, includeFormHint: true });
      } catch {
        reply =
          "No momento nosso assistente virtual está com instabilidade. Por favor, preencha o formulário de contato abaixo para falar diretamente com nossa equipe.";
      }

      const fallbackNow = new Date().toISOString();
      try {
        await db.from("messages").insert({
          workspace_id: wsId,
          conversation_id: conv.id,
          direction: "out",
          source: "bot",
          kind: "text",
          text: reply,
        });
        await db
          .from("conversations")
          .update({
            last_message_at: fallbackNow,
            last_message_preview: reply.slice(0, 140),
            unread_count: 1,
          })
          .eq("id", conv.id)
          .eq("workspace_id", wsId);
      } catch (persistErr) {
        console.error("[webchat/message] falha ao persistir fallback:", persistErr);
      }
    }

    if (aiFallback) {
      const originUrl = req.headers.get("referer") || origin || null;
      const unitLabel = fallbackContact?.unitName || "do Site";
      const convId = conv.id;
      void db
        .from("webchat_configs")
        .select("title")
        .eq("workspace_id", wsId)
        .maybeSingle()
        .then(({ data: wcRow }) => {
          reportSystemErrorAsync({
            workspaceId: wsId,
            codigo: buildChatbotOfflineCode(wcRow?.title || unitLabel),
            descricao: `Chatbot ${unitLabel} indisponível ao responder visitante`,
            origem: originUrl,
            canal: "webchat",
            severidade: "critical",
            relatorio: `Falha detectada automaticamente ao processar mensagem do visitante (conversa ${convId}). A contingência com canais oficiais e formulário de contato foi exibida.`,
            meta: {
              source: "webchat_message",
              conversationId: convId,
              whatsappActive: Boolean(fallbackContact?.whatsappActive),
            },
          });
        });
    }

    return NextResponse.json(
      {
        ok: true,
        visitorId,
        conversationId: conv.id,
        contactName: resolvedLeadName,
        identifiedLead,
        isRatingPrompt,
        reply,
        quickActions: buildWebchatQuickActions(handoff),
        attachmentUrl: resolvedAttachmentUrl,
        handoff,
        ...(aiFallback
          ? {
              aiFallback: true,
              aiUnavailable: true,
              whatsappBridgeEnabled: Boolean(fallbackContact?.whatsappActive && fallbackContact?.whatsappNumber),
              fallbackContact,
            }
          : {}),
      },
      { status: 200, headers },
    );
  } catch (err) {
    console.error("[webchat/message POST] erro inesperado:", err);
    return NextResponse.json(
      { error: "Não foi possível processar sua mensagem agora. Tente novamente em instantes." },
      { status: 500, headers },
    );
  }
}
