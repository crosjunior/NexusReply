import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { applyAreaTag, resolveChannelRouting } from "@/lib/crm/areas";
import { ensureAutoDealForContact } from "@/lib/crm/auto-deal";
import { refreshContactLeadScore } from "@/lib/crm/lead-scoring-realtime";
import { loadWorkspaceSettingsCached } from "@/lib/workspace/features";
import { handleSiteAgentReply } from "@/lib/runtime/site-agent-reply";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MessageBodySchema = z.object({
  key: z.string().trim().min(8).max(120),
  visitorId: z.string().trim().min(6).max(80).optional(),
  visitorName: z.string().trim().max(80).optional(),
  text: z.string().trim().min(1).max(2000),
});

function extractIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd ? fwd.split(",")[0] : req.headers.get("x-real-ip") || "unknown").trim().slice(0, 64);
}

export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("key")?.trim();
  const visitorId = req.nextUrl.searchParams.get("visitorId")?.trim();
  if (!key || !visitorId) {
    return NextResponse.json({ messages: [] }, { status: 200 });
  }

  const db = admin();
  const { data: keyRow } = await db
    .from("workspace_public_keys")
    .select("workspace_id")
    .eq("public_key", key)
    .eq("is_active", true)
    .maybeSingle();
  if (!keyRow?.workspace_id) {
    return NextResponse.json({ error: "Chave inválida." }, { status: 401 });
  }

  const { data: contact } = await db
    .from("contacts")
    .select("id")
    .eq("workspace_id", keyRow.workspace_id)
    .eq("channel", "site")
    .eq("username", `site_${visitorId}`)
    .maybeSingle();
  if (!contact?.id) return NextResponse.json({ messages: [] }, { status: 200 });

  const { data: conv } = await db
    .from("conversations")
    .select("id")
    .eq("workspace_id", keyRow.workspace_id)
    .eq("contact_id", contact.id)
    .maybeSingle();
  if (!conv?.id) return NextResponse.json({ messages: [] }, { status: 200 });

  const { data: msgs } = await db
    .from("messages")
    .select("id, direction, source, text, created_at")
    .eq("conversation_id", conv.id)
    .order("created_at", { ascending: true })
    .limit(50);

  return NextResponse.json({ conversationId: conv.id, messages: msgs ?? [] }, { status: 200 });
}

export async function POST(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = MessageBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Mensagem inválida." }, { status: 400 });
  }

  const db = admin();
  const { data: keyRow } = await db
    .from("workspace_public_keys")
    .select("workspace_id")
    .eq("public_key", parsed.data.key)
    .eq("is_active", true)
    .maybeSingle();
  if (!keyRow?.workspace_id) {
    return NextResponse.json({ error: "Chave inválida ou inativa." }, { status: 401 });
  }

  const wsId = String(keyRow.workspace_id);
  const ip = extractIp(req);
  const { data: rateOk } = await db.rpc("consume_public_rate", {
    p_bucket_key: `webchat:ip:${ip}`,
    p_max_per_hour: 120,
  });
  if (rateOk === false) {
    return NextResponse.json({ error: "Muitas mensagens em pouco tempo. Aguarde alguns minutos." }, { status: 429 });
  }

  const visitorId = parsed.data.visitorId || randomUUID().replace(/-/g, "").slice(0, 16);
  const handle = `site_${visitorId}`;
  const nowIso = new Date().toISOString();

  let { data: contact } = await db
    .from("contacts")
    .select("id, name")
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
      .select("id, name")
      .single();
    if (error) {
      return NextResponse.json({ error: "Falha ao iniciar atendimento." }, { status: 500 });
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
      last_message_preview: parsed.data.text.slice(0, 140),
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
      return NextResponse.json({ error: "Falha ao criar conversa." }, { status: 500 });
    }
    conv = createdConv;
  } else {
    await db
      .from("conversations")
      .update({
        last_message_at: nowIso,
        last_message_preview: parsed.data.text.slice(0, 140),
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
    text: parsed.data.text,
  });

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

  const aiRes = await handleSiteAgentReply({
    workspaceId: wsId,
    contactId: contact.id,
    conversationId: conv.id,
    contactName: contact.name,
    userMessage: parsed.data.text,
  });

  return NextResponse.json(
    {
      ok: true,
      visitorId,
      conversationId: conv.id,
      reply: aiRes.reply,
      handoff: aiRes.handoff,
    },
    { status: 200 },
  );
}
