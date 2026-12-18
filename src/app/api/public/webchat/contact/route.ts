import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { applyAreaTag, resolveChannelRouting } from "@/lib/crm/areas";
import { notify } from "@/lib/crm/audit";
import { ensureAutoDealForContact } from "@/lib/crm/auto-deal";
import { refreshContactLeadScore } from "@/lib/crm/lead-scoring-realtime";
import { getPlatformSuperAdminEmails, getPlatformSupportEmail } from "@/lib/platform/super-admin";
import { loadWorkspaceSettingsCached } from "@/lib/workspace/features";
import { sendSupportContactEmail } from "@/lib/webchat/email-delivery";
import { buildPublicCorsHeaders, resolveCorsOrigin } from "@/lib/webchat/public-leads";
import { resolveWebchatFallbackContacts } from "@/lib/webchat/service-health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ContactFormSchema = z.object({
  key: z.string().trim().min(8).max(120),
  visitorId: z.string().trim().min(6).max(80).optional(),
  name: z.string().trim().min(2, "Informe seu nome.").max(100),
  email: z.string().trim().email("Informe um e-mail válido.").max(160),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  subject: z.string().trim().max(140).optional().or(z.literal("")),
  message: z.string().trim().min(5, "Escreva sua mensagem (mínimo 5 caracteres).").max(2000),
  sourceUrl: z.string().trim().max(500).optional(),
});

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

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  let headers: Record<string, string> = buildPublicCorsHeaders(null);

  try {
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return NextResponse.json({ error: "JSON inválido." }, { status: 400, headers });
    }

    const parsed = ContactFormSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Preencha corretamente os campos obrigatórios." },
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
      return NextResponse.json({ error: "Chave do widget inválida ou inativa." }, { status: 401, headers });
    }

    const allowedOrigins = (keyRow.allowed_origins as string[] | null) ?? [];
    headers = buildPublicCorsHeaders(origin ? resolveCorsOrigin(origin, allowedOrigins) : null);

    const wsId = String(keyRow.workspace_id);
    const ip = extractIp(req);
    const { data: rateOk } = await db.rpc("consume_public_rate", {
      p_bucket_key: `webchat_contact:ip:${ip}`,
      p_max_per_hour: 20,
    });
    if (rateOk === false) {
      return NextResponse.json(
        { error: "Muitos envios em pouco tempo. Aguarde alguns minutos e tente novamente." },
        { status: 429, headers },
      );
    }

    const visitorId = parsed.data.visitorId || randomUUID().replace(/-/g, "").slice(0, 16);
    const handle = `site_${visitorId}`;
    const nowIso = new Date().toISOString();
    const cleanPhone = parsed.data.phone?.trim() || null;
    const cleanSubject = parsed.data.subject?.trim() || null;

    const [{ data: webchatCfg }, wsSettings] = await Promise.all([
      db
        .from("webchat_configs")
        .select("whatsapp_bridge_enabled, whatsapp_number")
        .eq("workspace_id", wsId)
        .maybeSingle(),
      loadWorkspaceSettingsCached(wsId),
    ]);

    const webchatRouting = resolveChannelRouting(null, wsSettings, "webchat");
    const fallbackContact = await resolveWebchatFallbackContacts(wsId, {
      whatsappNumber: webchatCfg?.whatsapp_number ?? null,
      whatsappBridgeEnabled: Boolean(webchatCfg?.whatsapp_bridge_enabled && webchatCfg?.whatsapp_number),
      empreendimentoId: webchatRouting.empreendimento_id ?? null,
    });

    // 1) Cria ou atualiza contato no CRM
    let { data: contact } = await db
      .from("contacts")
      .select("id, name, fields")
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
          name: parsed.data.name,
          email: parsed.data.email,
          phone_number: cleanPhone,
          tags: ["contato-fallback-chat"],
          fields: {
            visitor_id: visitorId,
            fallback_contact_form: true,
          },
          last_interaction_at: nowIso,
        })
        .select("id, name, fields")
        .single();
      if (error || !created?.id) {
        return NextResponse.json({ error: "Não foi possível registrar seu contato agora." }, { status: 500, headers });
      }
      contact = created;
      isNewContact = true;
    } else {
      const prevFields =
        contact.fields && typeof contact.fields === "object" ? (contact.fields as Record<string, unknown>) : {};
      await db
        .from("contacts")
        .update({
          name: parsed.data.name,
          email: parsed.data.email,
          ...(cleanPhone ? { phone_number: cleanPhone } : {}),
          fields: { ...prevFields, visitor_id: visitorId, fallback_contact_form: true },
          last_interaction_at: nowIso,
        })
        .eq("id", contact.id)
        .eq("workspace_id", wsId);
    }

    // 2) Registra conversa em modo atendimento humano (visível na Inbox)
    const formattedMsg = [
      "[Formulário de Contato — Chatbot do Site]",
      `Nome: ${parsed.data.name}`,
      `E-mail: ${parsed.data.email}`,
      cleanPhone ? `Telefone: ${cleanPhone}` : null,
      cleanSubject ? `Assunto: ${cleanSubject}` : null,
      "",
      parsed.data.message,
    ]
      .filter((line): line is string => line !== null)
      .join("\n");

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
        status: "human",
        human_handoff: true,
        area: webchatRouting.area,
        conv_tags: applyAreaTag(["contato-site"], webchatRouting.area),
        last_message_at: nowIso,
        last_message_preview: parsed.data.message.slice(0, 140),
        unread_count: 1,
      };
      if (webchatRouting.queue_id) convPayload.queue_id = webchatRouting.queue_id;
      if (webchatRouting.empreendimento_id) convPayload.empreendimento_id = webchatRouting.empreendimento_id;

      const { data: createdConv, error } = await db
        .from("conversations")
        .insert(convPayload)
        .select("id")
        .single();
      if (error || !createdConv?.id) {
        return NextResponse.json({ error: "Não foi possível abrir o protocolo de atendimento." }, { status: 500, headers });
      }
      conv = createdConv;
    } else {
      await db
        .from("conversations")
        .update({
          status: "human",
          human_handoff: true,
          last_message_at: nowIso,
          last_message_preview: parsed.data.message.slice(0, 140),
          unread_count: 1,
        })
        .eq("id", conv.id)
        .eq("workspace_id", wsId);
    }

    await db.from("messages").insert({
      workspace_id: wsId,
      conversation_id: conv.id,
      direction: "in",
      source: "user",
      kind: "text",
      text: formattedMsg,
    });

    if (isNewContact) {
      try {
        await ensureAutoDealForContact({
          workspaceId: wsId,
          contactId: contact.id,
          conversationId: conv.id,
          channel: "site",
          area: webchatRouting.area,
          contactName: parsed.data.name,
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

    // 3) Envia e-mail para o atendimento geral do shopping / workspace
    const recipientEmail =
      fallbackContact.email || getPlatformSupportEmail() || getPlatformSuperAdminEmails()[0] || "";

    const emailResult = recipientEmail
      ? await sendSupportContactEmail({
          workspaceId: wsId,
          to: recipientEmail,
          unitName: fallbackContact.unitName,
          visitorName: parsed.data.name,
          visitorEmail: parsed.data.email,
          visitorPhone: cleanPhone,
          subject: cleanSubject,
          message: parsed.data.message,
          sourceUrl: parsed.data.sourceUrl || req.headers.get("referer") || null,
        })
      : { sent: false, provider: "none" as const };

    // 4) Notificação imediata no painel para a equipe humana
    await notify(wsId, {
      type: "webchat_fallback_contact",
      title: `Novo contato via formulário do site: ${parsed.data.name}`,
      body: `${parsed.data.email}${cleanPhone ? ` • ${cleanPhone}` : ""} — ${parsed.data.message.slice(0, 240)}`,
      link: "/app/inbox",
      severity: "warning",
    });

    return NextResponse.json(
      {
        ok: true,
        emailed: emailResult.sent,
        emailProvider: emailResult.provider,
        recipientEmail: recipientEmail || null,
        contactPhone: fallbackContact.phone,
        unitName: fallbackContact.unitName,
        visitorId,
        conversationId: conv.id,
      },
      { status: 200, headers },
    );
  } catch (err) {
    console.error("[webchat/contact POST] erro inesperado:", err);
    return NextResponse.json(
      { error: "Não foi possível enviar sua mensagem agora. Utilize o telefone ou e-mail exibidos acima." },
      { status: 500, headers },
    );
  }
}
