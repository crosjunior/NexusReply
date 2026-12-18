import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { admin } from "@/lib/supabase/admin";
import { buildPublicStorageUrl } from "@/lib/supabase/storage-url";
import { resolvePublicLpSlugCandidates } from "@/lib/cms/public-lp";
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
import { buildPublicCorsHeaders } from "@/lib/webchat/public-leads";
import {
  buildFallbackAttendanceReply,
  type WebchatFallbackContact,
} from "@/lib/webchat/fallback-helpers";
import { resolveWebchatFallbackContacts } from "@/lib/webchat/service-health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_IMAGE_MIMES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const STORAGE_BUCKET = "cms-media";

export interface ChatQuickAction {
  label: string;
  payload: string;
}

function extractIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd ? fwd.split(",")[0] : req.headers.get("x-real-ip") || "unknown").trim().slice(0, 64);
}

function buildQuickActions(tipoNegocio: string | null | undefined, hasHandoff: boolean): ChatQuickAction[] {
  if (hasHandoff) {
    return [
      { label: "Ver horários de funcionamento", payload: "Qual o horário de funcionamento?" },
      { label: "Endereço e como chegar", payload: "Qual o endereço e como chegar?" },
    ];
  }
  const tipo = String(tipoNegocio || "").toLowerCase();
  if (tipo.includes("corporat") || tipo.includes("comercial") || tipo.includes("escritor")) {
    return [
      { label: "Salas e lajes disponíveis", payload: "Quais metragens de salas e lajes estão disponíveis?" },
      { label: "Agendar visita comercial", payload: "Quero agendar uma visita comercial" },
      { label: "Abrir chamado / manutenção", payload: "Preciso abrir um chamado de manutenção" },
      { label: "Horários e acesso", payload: "Qual o horário de funcionamento e endereço?" },
    ];
  }
  return [
    { label: "Horário de funcionamento", payload: "Qual o horário de funcionamento hoje?" },
    { label: "Encontrar uma loja", payload: "Quero encontrar uma loja no shopping" },
    { label: "Locação / comercial", payload: "Quero alugar uma loja ou quiosque" },
    { label: "Abrir chamado (lojista)", payload: "Sou lojista e preciso abrir um chamado" },
  ];
}

async function uploadWebchatImage(opts: {
  workspaceId: string;
  sessionId: string;
  buffer: Buffer;
  mime: string;
}): Promise<string | null> {
  const ext = ALLOWED_IMAGE_MIMES[opts.mime.toLowerCase()];
  if (!ext) return null;
  if (opts.buffer.byteLength === 0 || opts.buffer.byteLength > MAX_UPLOAD_BYTES) return null;

  const db = admin();
  const safeWs = opts.workspaceId.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeSession = opts.sessionId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "anon";
  const filePath = `webchat-attachments/${safeWs}/${safeSession}/${randomUUID()}.${ext}`;

  const { error } = await db.storage.from(STORAGE_BUCKET).upload(filePath, opts.buffer, {
    contentType: opts.mime,
    upsert: false,
  });
  if (error) {
    console.warn("[api/public/chat/message] falha no upload de foto:", error.message);
    return null;
  }

  return buildPublicStorageUrl(STORAGE_BUCKET, filePath);
}

function parseDataUrl(dataUrl: string): { mime: string; buffer: Buffer } | null {
  const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  if (!ALLOWED_IMAGE_MIMES[mime]) return null;
  const buffer = Buffer.from(m[2].replace(/\s+/g, ""), "base64");
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_UPLOAD_BYTES) return null;
  return { mime, buffer };
}

async function attachPhotoToRecentTicket(opts: {
  workspaceId: string;
  contactId: string;
  conversationId: string;
  attachmentUrl: string;
}): Promise<void> {
  try {
    const db = admin();
    const { data: ticket } = await db
      .from("tickets")
      .select("id, metadata")
      .eq("workspace_id", opts.workspaceId)
      .or(`conversation_id.eq.${opts.conversationId},contact_id.eq.${opts.contactId}`)
      .in("status", ["open", "in_progress", "aberto", "em_andamento", "pendente"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!ticket?.id) return;
    const prevMeta =
      ticket.metadata && typeof ticket.metadata === "object"
        ? (ticket.metadata as Record<string, unknown>)
        : {};
    const prevPhotos = Array.isArray(prevMeta.attachments)
      ? (prevMeta.attachments as unknown[]).map(String)
      : [];
    if (!prevPhotos.includes(opts.attachmentUrl)) {
      prevPhotos.push(opts.attachmentUrl);
    }
    await db
      .from("tickets")
      .update({
        metadata: { ...prevMeta, attachments: prevPhotos, last_attachment_url: opts.attachmentUrl },
      })
      .eq("id", ticket.id)
      .eq("workspace_id", opts.workspaceId);
  } catch {
    // best-effort — não bloqueia o chat
  }
}

export async function OPTIONS(req: NextRequest) {
  const origin = req.headers.get("origin");
  return new NextResponse(null, {
    status: 204,
    headers: buildPublicCorsHeaders(origin || "*"),
  });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  const headers = buildPublicCorsHeaders(origin || "*");

  try {
    const contentType = req.headers.get("content-type") || "";
    let empreendimentoSlug = "";
    let canal = "webchat";
    let message = "";
    let sessionId = "";
    let visitorName = "";
    let publicKey = "";
    let attachmentUrl: string | null = null;
    let pendingUpload: { buffer: Buffer; mime: string } | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      empreendimentoSlug = String(form.get("empreendimento_slug") || form.get("slug") || "").trim();
      canal = String(form.get("canal") || "webchat").trim() || "webchat";
      message = String(form.get("message") || form.get("text") || "").trim();
      sessionId = String(form.get("sessionId") || form.get("visitorId") || "").trim();
      visitorName = String(form.get("visitorName") || "").trim();
      publicKey = String(form.get("publicKey") || form.get("key") || "").trim();
      const rawAttUrl = String(form.get("attachmentUrl") || "").trim();
      if (rawAttUrl && /^https?:\/\//i.test(rawAttUrl)) attachmentUrl = rawAttUrl;

      const file = form.get("file") || form.get("photo") || form.get("attachment");
      if (file instanceof File && file.size > 0) {
        if (file.size > MAX_UPLOAD_BYTES) {
          return NextResponse.json(
            { error: "A imagem deve ter no máximo 5 MB." },
            { status: 400, headers },
          );
        }
        const mime = (file.type || "").toLowerCase();
        if (!ALLOWED_IMAGE_MIMES[mime]) {
          return NextResponse.json(
            { error: "Formato de imagem inválido. Envie JPG, PNG, WebP ou GIF." },
            { status: 400, headers },
          );
        }
        const ab = await file.arrayBuffer();
        pendingUpload = { buffer: Buffer.from(ab), mime };
      }
    } else {
      let body: Record<string, unknown>;
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        return NextResponse.json({ error: "JSON inválido." }, { status: 400, headers });
      }
      empreendimentoSlug = String(body.empreendimento_slug || body.slug || "").trim();
      canal = String(body.canal || "webchat").trim() || "webchat";
      message = String(body.message || body.text || "").trim();
      sessionId = String(body.sessionId || body.visitorId || "").trim();
      visitorName = String(body.visitorName || "").trim();
      publicKey = String(body.publicKey || body.key || "").trim();

      const rawAttUrl = typeof body.attachmentUrl === "string" ? body.attachmentUrl.trim() : "";
      if (rawAttUrl && /^https?:\/\//i.test(rawAttUrl)) {
        attachmentUrl = rawAttUrl;
      } else if (typeof body.attachmentDataUrl === "string" && body.attachmentDataUrl.trim()) {
        const parsed = parseDataUrl(body.attachmentDataUrl.trim());
        if (!parsed) {
          return NextResponse.json(
            { error: "Imagem inválida ou maior que 5 MB. Use JPG, PNG, WebP ou GIF." },
            { status: 400, headers },
          );
        }
        pendingUpload = parsed;
      }
    }

    if (!message && !attachmentUrl && !pendingUpload) {
      return NextResponse.json(
        { error: "Envie uma mensagem ou uma foto." },
        { status: 400, headers },
      );
    }

    if (message.length > 2000) {
      message = message.slice(0, 2000);
    }

    const db = admin();

    // 1. Resolve empreendimento + workspace_id
    let workspaceId: string | null = null;
    let empreendimentoId: string | null = null;
    let empreendimentoNome = "Atendimento";
    let empreendimentoTipo = "shopping";
    let resolvedSlug = empreendimentoSlug;

    const candidates = resolvePublicLpSlugCandidates(empreendimentoSlug);
    if (candidates.length > 0) {
      const { data: empRows } = await db
        .from("empreendimentos")
        .select("id, workspace_id, nome, slug, tipo_negocio")
        .in("slug", candidates)
        .eq("ativo", true);

      const empHit =
        candidates
          .map((c) => (empRows ?? []).find((r) => String(r.slug).toLowerCase() === c))
          .find(Boolean) ?? empRows?.[0];

      if (empHit) {
        workspaceId = String(empHit.workspace_id);
        empreendimentoId = String(empHit.id);
        empreendimentoNome = String(empHit.nome);
        empreendimentoTipo = String(empHit.tipo_negocio || "shopping");
        resolvedSlug = String(empHit.slug);
      } else {
        const { data: siteRow } = await db
          .from("cms_sites")
          .select("workspace_id, empreendimento_id, name, slug")
          .in("slug", candidates)
          .limit(1)
          .maybeSingle();
        if (siteRow?.workspace_id) {
          workspaceId = String(siteRow.workspace_id);
          empreendimentoId = siteRow.empreendimento_id ? String(siteRow.empreendimento_id) : null;
          empreendimentoNome = String(siteRow.name || empreendimentoNome);
          resolvedSlug = String(siteRow.slug || resolvedSlug);
        }
      }
    }

    if (!workspaceId && publicKey) {
      const { data: keyRow } = await db
        .from("workspace_public_keys")
        .select("workspace_id")
        .eq("public_key", publicKey)
        .eq("is_active", true)
        .maybeSingle();
      if (keyRow?.workspace_id) {
        workspaceId = String(keyRow.workspace_id);
      }
    }

    if (!workspaceId) {
      return NextResponse.json(
        { error: "Empreendimento não encontrado para iniciar o chat." },
        { status: 404, headers },
      );
    }

    // 2. Rate limit
    const ip = extractIp(req);
    const { data: rateOk } = await db.rpc("consume_public_rate", {
      p_bucket_key: `chat:ip:${ip}`,
      p_max_per_hour: 120,
    });
    if (rateOk === false) {
      return NextResponse.json(
        { error: "Muitas mensagens em pouco tempo. Aguarde alguns minutos." },
        { status: 429, headers },
      );
    }

    const activeSessionId = sessionId && sessionId.length >= 6
      ? sessionId.slice(0, 80)
      : randomUUID().replace(/-/g, "").slice(0, 18);

    // 3. Upload opcional de imagem para Supabase Storage
    if (pendingUpload) {
      const uploaded = await uploadWebchatImage({
        workspaceId,
        sessionId: activeSessionId,
        buffer: pendingUpload.buffer,
        mime: pendingUpload.mime,
      });
      if (uploaded) {
        attachmentUrl = uploaded;
      }
    }

    const handle = `site_${activeSessionId}`;
    const nowIso = new Date().toISOString();

    let { data: contact } = await db
      .from("contacts")
      .select("id, name, email")
      .eq("workspace_id", workspaceId)
      .eq("channel", "site")
      .eq("username", handle)
      .maybeSingle();

    let isNewContact = false;
    if (!contact?.id) {
      const { data: created, error } = await db
        .from("contacts")
        .insert({
          workspace_id: workspaceId,
          channel: "site",
          origin: canal,
          username: handle,
          name: visitorName || "Visitante do Site",
          tags: resolvedSlug ? [`empreendimento:${resolvedSlug}`] : [],
          fields: {
            visitor_id: activeSessionId,
            empreendimento_slug: resolvedSlug || null,
            canal,
          },
          last_interaction_at: nowIso,
        })
        .select("id, name, email")
        .single();
      if (error || !created) {
        return NextResponse.json({ error: "Falha ao iniciar atendimento." }, { status: 500, headers });
      }
      contact = created;
      isNewContact = true;
    } else {
      await db
        .from("contacts")
        .update({ last_interaction_at: nowIso })
        .eq("id", contact.id)
        .eq("workspace_id", workspaceId);
    }

    const wsSettings = await loadWorkspaceSettingsCached(workspaceId);
    const webchatRouting = resolveChannelRouting(null, wsSettings, "webchat");
    const finalEmpId = empreendimentoId ?? webchatRouting.empreendimento_id ?? null;

    const userText =
      message && attachmentUrl
        ? `${message}\n[Foto anexada: ${attachmentUrl}]`
        : message || `[Foto anexada: ${attachmentUrl}]`;

    let { data: conv } = await db
      .from("conversations")
      .select("id, empreendimento_id")
      .eq("workspace_id", workspaceId)
      .eq("contact_id", contact.id)
      .maybeSingle();

    if (!conv?.id) {
      const convPayload: Record<string, unknown> = {
        workspace_id: workspaceId,
        contact_id: contact.id,
        channel: "site",
        status: "bot",
        area: webchatRouting.area,
        conv_tags: applyAreaTag([], webchatRouting.area),
        last_message_at: nowIso,
        last_message_preview: userText.slice(0, 140),
        unread_count: 1,
      };
      if (webchatRouting.queue_id) convPayload.queue_id = webchatRouting.queue_id;
      if (finalEmpId) convPayload.empreendimento_id = finalEmpId;

      const { data: createdConv, error } = await db
        .from("conversations")
        .insert(convPayload)
        .select("id, empreendimento_id")
        .single();
      if (error || !createdConv) {
        return NextResponse.json({ error: "Falha ao criar conversa." }, { status: 500, headers });
      }
      conv = createdConv;
    } else {
      const patch: Record<string, unknown> = {
        last_message_at: nowIso,
        last_message_preview: userText.slice(0, 140),
      };
      if (finalEmpId && !conv.empreendimento_id) {
        patch.empreendimento_id = finalEmpId;
      }
      await db
        .from("conversations")
        .update(patch)
        .eq("id", conv.id)
        .eq("workspace_id", workspaceId);
    }

    await db.from("messages").insert({
      workspace_id: workspaceId,
      conversation_id: conv.id,
      direction: "in",
      source: "user",
      kind: attachmentUrl ? "image" : "text",
      text: userText,
    });

    if (attachmentUrl) {
      await attachPhotoToRecentTicket({
        workspaceId,
        contactId: contact.id,
        conversationId: conv.id,
        attachmentUrl,
      });
    }

    if (isNewContact) {
      try {
        await ensureAutoDealForContact({
          workspaceId,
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
      await refreshContactLeadScore(workspaceId, contact.id);
    } catch {
      // isolado
    }

    let reply: string | null = null;
    let handoff = false;
    let fallbackContact: WebchatFallbackContact | undefined;
    let identifiedLead: IdentifiedLeadInfo | null = buildIdentifiedLead(
      contact.name,
      (contact as { email?: string | null }).email ?? null,
    );
    let isRatingPrompt = false;

    try {
      const aiRes = await handleSiteAgentReply({
        workspaceId,
        contactId: contact.id,
        conversationId: conv.id,
        contactName: contact.name,
        userMessage: userText,
      });
      reply = aiRes.reply;
      handoff = aiRes.handoff;
      if (aiRes.identifiedLead !== undefined) {
        identifiedLead = aiRes.identifiedLead;
      } else {
        identifiedLead = buildIdentifiedLead(
          aiRes.contactName ?? contact.name,
          aiRes.contactEmail ?? (contact as { email?: string | null }).email ?? null,
        );
      }
      isRatingPrompt =
        typeof aiRes.isRatingPrompt === "boolean"
          ? aiRes.isRatingPrompt
          : !aiRes.aiUnavailable && isRatingPromptReply(reply);
      if (aiRes.aiUnavailable) {
        fallbackContact = aiRes.fallbackContact;
      }
    } catch (aiErr) {
      console.error("[api/public/chat/message] falha ao gerar resposta IA:", aiErr);
      handoff = true;
      try {
        const { data: wc } = await db
          .from("webchat_configs")
          .select("whatsapp_bridge_enabled, whatsapp_number")
          .eq("workspace_id", workspaceId)
          .maybeSingle();
        fallbackContact = await resolveWebchatFallbackContacts(workspaceId, {
          whatsappNumber: wc?.whatsapp_number ?? null,
          whatsappBridgeEnabled: Boolean(wc?.whatsapp_bridge_enabled && wc?.whatsapp_number),
          empreendimentoId: finalEmpId,
        });
        reply = buildFallbackAttendanceReply({ contact: fallbackContact, includeFormHint: true });
      } catch {
        reply =
          "No momento nosso assistente virtual está com instabilidade. Por favor, utilize o formulário de contato da página para falar com nossa equipe.";
      }
    }

    const quickActions = buildQuickActions(empreendimentoTipo, handoff);

    return NextResponse.json(
      {
        ok: true,
        reply: reply ?? "Recebi sua mensagem! Nossa equipe continuará o atendimento em instantes.",
        quickActions,
        sessionId: activeSessionId,
        conversationId: conv.id,
        identifiedLead,
        isRatingPrompt,
        attachmentUrl,
        handoff,
        empreendimento: {
          id: empreendimentoId,
          nome: empreendimentoNome,
          slug: resolvedSlug,
        },
        ...(fallbackContact ? { fallbackContact } : {}),
      },
      { status: 200, headers },
    );
  } catch (err) {
    console.error("[api/public/chat/message] erro inesperado:", err);
    return NextResponse.json(
      { error: "Não foi possível processar sua mensagem agora. Tente novamente em instantes." },
      { status: 500, headers },
    );
  }
}
