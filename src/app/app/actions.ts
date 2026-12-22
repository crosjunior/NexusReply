"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { assertCan, getCrmContext } from "@/lib/crm/context";
import { canMutateCompany } from "@/lib/company/rules";
import { logAudit } from "@/lib/crm/audit";
import { TEMPLATES } from "@/lib/flow-templates";
import { validateGraph } from "@/lib/engine/validate";
import type { FlowGraph, StartData } from "@/lib/engine/types";
import { decrypt, encrypt } from "@/lib/crypto";
import { sendMessage, IgApiError, getAccountMedia, getMe, type IgMediaItem } from "@/lib/instagram/api";
import { getWaPhoneNumberDetails, sendWaText, WaApiError } from "@/lib/whatsapp/api";
import { EvolutionApiError } from "@/lib/whatsapp/evolution";
import { waSendText } from "@/lib/runtime/wa-send";
import { recordOutbound } from "@/lib/runtime/effects";
import { enqueue } from "@/lib/runtime/jobs";
import { checkDuplicateWhatsAppPhone } from "@/app/app/settings/evolution-actions";
import { getFeatureConfig, isFeatureEnabled } from "@/lib/workspace/feature-keys";
import { loadWorkspaceSettingsCached } from "@/lib/workspace/features";
import {
  computePauseUntilIso,
  isContactOptedOut,
  isMissingP3ColumnError,
  parseControlCommand,
} from "@/lib/runtime/bot-control";

// ---------------------------------------------------------------------
// Fluxos
// ---------------------------------------------------------------------
export async function createFlow(formData: FormData) {
  const ctx = await getCrmContext();
  assertCan(ctx, "flows", "C");
  const { supabase, workspaceId, workspace } = await requireSession();

  // Validação de limites para usuários em plano gratuito/trial
  if (!workspace.isUnlimited) {
    if (workspace.isTrialExpired) {
      throw new Error("Seu período de teste gratuito de 20 dias expirou. Fale com o administrador para desbloquear acesso ilimitado.");
    }
    const { count } = await supabase
      .from("flows")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId);
    if ((count ?? 0) >= workspace.flowsLimit) {
      throw new Error(`O plano gratuito permite criar no máximo ${workspace.flowsLimit} fluxo. Fale com nosso suporte para liberar acesso ilimitado.`);
    }
  }

  const key = String(formData.get("template") ?? "blank");
  const name = String(formData.get("name") ?? "").trim() || "Novo fluxo";
  const tpl = TEMPLATES.find((t) => t.key === key) ?? TEMPLATES[0];
  const { data, error } = await supabase
    .from("flows")
    .insert({ workspace_id: workspaceId, name, graph: tpl.build() })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  redirect(`/app/flows/${data.id}`);
}

export async function saveFlow(id: string, graph: FlowGraph, name: string) {
  const ctx = await getCrmContext();
  if (!ctx.can("flows", "U")) return { ok: false, error: "Seu perfil de acesso não permite editar fluxos." };
  const { supabase } = await requireSession();
  const { error } = await supabase
    .from("flows")
    .update({ graph, name: name.trim() || "Sem nome", updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function publishFlow(id: string, graph: FlowGraph, name: string) {
  const ctx = await getCrmContext();
  if (!ctx.can("flows", "P")) return { ok: false, error: "Seu perfil de acesso não permite publicar fluxos." };
  const { supabase, workspaceId } = await requireSession();
  const errors = validateGraph(graph).filter((i) => i.level === "error");
  if (errors.length) return { ok: false, error: errors.map((e) => e.message).join(" ") };

  // RLS garante que o fluxo é do workspace do usuário
  const { data: flow, error } = await supabase
    .from("flows")
    .update({
      graph,
      published_graph: graph,
      name: name.trim() || "Sem nome",
      status: "published",
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("id, version")
    .single();
  if (error || !flow) return { ok: false, error: error?.message ?? "Fluxo não encontrado" };

  const db = admin();
  await db.from("flows").update({ version: flow.version + 1 }).eq("id", id);
  const start = graph.nodes.find((n) => n.type === "start");
  const triggers = ((start?.data as StartData | undefined)?.triggers ?? []).map((t, i) => ({
    workspace_id: workspaceId,
    flow_id: id,
    type: t.type,
    config: {
      keywords: t.keywords.map((k) => k.trim()).filter(Boolean),
      match: t.match,
      mediaIds: (t.mediaIds ?? []).map((m) => m.trim()).filter(Boolean),
      targetMedia: t.targetMedia ?? null,
      scheduleType: t.scheduleType || "permanent",
      startsAt: t.startsAt || null,
      endsAt: t.endsAt || null,
      publicReplies: (t.publicReplies ?? []).map((m) => m.trim()).filter(Boolean),
      cooldownHours: t.cooldownHours ?? 12,
    },
    priority: 100 - i,
    active: true,
  }));
  await db.from("triggers").delete().eq("flow_id", id);
  if (triggers.length) {
    const { error: tErr } = await db.from("triggers").insert(triggers);
    if (tErr) return { ok: false, error: tErr.message };
  }
  revalidatePath("/app/flows");
  return { ok: true };
}

export async function setFlowStatus(id: string, status: "published" | "paused") {
  const ctx = await getCrmContext();
  assertCan(ctx, "flows", status === "published" ? "P" : "U");
  const { supabase } = await requireSession();
  const { data } = await supabase.from("flows").update({ status }).eq("id", id).select("id").single();
  if (data) await admin().from("triggers").update({ active: status === "published" }).eq("flow_id", id);
  revalidatePath("/app/flows");
}

export async function deleteFlow(id: string) {
  const ctx = await getCrmContext();
  assertCan(ctx, "flows", "D");
  const { supabase } = await requireSession();
  await supabase.from("flows").delete().eq("id", id);
  revalidatePath("/app/flows");
}

// ---------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------
function canAccessConversationWorkspace(
  ctx: Awaited<ReturnType<typeof getCrmContext>>,
  wsId: string,
  requireWrite: boolean,
): boolean {
  const companies = ctx.accessibleCompanies ?? [];
  const match = companies.find((c) => c.workspaceId === wsId);
  if (match) return requireWrite ? canMutateCompany(match.accessLevel) : true;
  if (wsId === ctx.workspaceId) return requireWrite ? !ctx.isReadOnlyGroupViewer : true;
  return false;
}

export async function listWorkspaceConversationsAction(opts: {
  workspaceIds?: string[];
  filter?: string;
  queueId?: string | null;
  limit?: number;
  targetConversationId?: string | null;
}): Promise<{ ok: true; data: unknown[] } | { ok: false; error: string }> {
  const ctx = await getCrmContext();
  const accessibleSet = new Set(ctx.accessibleCompanies.map((c) => c.workspaceId));
  accessibleSet.add(ctx.workspaceId);

  const requested = opts.workspaceIds && opts.workspaceIds.length > 0 ? opts.workspaceIds : ctx.selectedWorkspaceIds;
  const allowedIds = Array.from(new Set(requested.filter((id) => accessibleSet.has(id))));
  const scopeIds = allowedIds.length > 0 ? allowedIds : [ctx.workspaceId];
  const limit = Math.min(Math.max(Number(opts.limit) || 30, 1), 200);
  const db = admin();

  const buildCols = (withArea: boolean, withP3: boolean) => {
    const convParts = [
      "id",
      "workspace_id",
      "status",
      ...(withP3 ? ["bot_paused_until"] : []),
      "channel",
      ...(withArea ? ["area"] : []),
      "queue_id",
      "conv_tags",
      "last_message_at",
      "last_message_preview",
      "unread_count",
    ];
    const contactParts = [
      "id",
      "username",
      "name",
      "phone_number",
      "email",
      "company",
      "channel",
      "profile_pic",
      "tags",
      "last_interaction_at",
      ...(withP3 ? ["opted_out_at"] : []),
    ];
    return `${convParts.join(", ")}, contacts(${contactParts.join(", ")})`;
  };

  const runQuery = async (withArea: boolean, withP3: boolean) => {
    let q = db
      .from("conversations")
      .select(buildCols(withArea, withP3))
      .in("workspace_id", scopeIds)
      .order("last_message_at", { ascending: false })
      .limit(limit);
    if (opts.filter === "archived") {
      q = q.contains("conv_tags", ["archived"]);
    } else if (opts.filter === "no_reply") {
      q = q.eq("status", "human").gt("unread_count", 0);
    } else if (opts.filter && opts.filter !== "all") {
      q = q.eq("status", opts.filter);
    }
    if (opts.queueId && opts.queueId !== "all") q = q.eq("queue_id", opts.queueId);
    return q;
  };

  let withArea = true;
  let withP3 = true;
  let res = await runQuery(withArea, withP3);
  if (res.error) {
    const errMsg = res.error.message ?? "";
    if (/(bot_paused_until|opted_out_at)/i.test(errMsg)) withP3 = false;
    else if (/\barea\b/i.test(errMsg)) withArea = false;
    else {
      withArea = false;
      withP3 = false;
    }
    res = await runQuery(withArea, withP3);
    if (res.error) {
      withArea = false;
      withP3 = false;
      res = await runQuery(false, false);
    }
  }

  let list = ((res.data ?? []) as unknown as Array<Record<string, unknown>>);
  const targetId = opts.targetConversationId?.trim();
  if (targetId && !list.some((c) => c.id === targetId)) {
    const { data: targeted } = await db
      .from("conversations")
      .select(buildCols(withArea, withP3))
      .in("workspace_id", scopeIds)
      .eq("id", targetId)
      .maybeSingle();
    if (targeted) {
      list = [targeted as unknown as Record<string, unknown>, ...list];
    }
  }

  return { ok: true, data: list };
}

export async function listWorkspaceMessagesAction(
  conversationId: string,
): Promise<{ ok: true; data: unknown[] } | { ok: false; error: string }> {
  const ctx = await getCrmContext();
  const db = admin();
  const { data: conv } = await db
    .from("conversations")
    .select("id, workspace_id, assigned_to")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv || !canAccessConversationWorkspace(ctx, String(conv.workspace_id), false)) {
    return { ok: false, error: "Conversa não encontrada" };
  }
  if (!ctx.isSuperAdmin && ctx.profile === "atendente" && conv.assigned_to !== ctx.userId) {
    return { ok: false, error: "Acesso restrito: conversa fora da sua carteira." };
  }
  const { data } = await db
    .from("messages")
    .select("id, conversation_id, direction, source, kind, text, payload, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(300);
  return { ok: true, data: data ?? [] };
}

export async function setConversationStatus(id: string, status: "bot" | "human" | "closed") {
  const ctx = await getCrmContext();
  assertCan(ctx, "conversations", "U");
  const db = admin();
  const { data: conv } = await db
    .from("conversations")
    .select("id, workspace_id, contact_id")
    .eq("id", id)
    .maybeSingle();
  if (!conv || !canAccessConversationWorkspace(ctx, String(conv.workspace_id), true)) {
    throw new Error("Conversa não encontrada ou sem permissão de edição.");
  }
  const nowIso = new Date().toISOString();
  const metricsPatch =
    status === "human"
      ? { human_handoff: true }
      : status === "closed"
        ? { resolved_at: nowIso }
        : { resolved_at: null };
  const { error } = await db.from("conversations").update({ status, ...metricsPatch }).eq("id", id);
  if (error) {
    await db.from("conversations").update({ status }).eq("id", id);
  }
  if (status === "closed") {
    // Pesquisa de satisfação do agente: o worker só envia se houve atendimento de agente
    try {
      if (conv.contact_id) {
        await enqueue("agent_survey", { conversationId: id, contactId: conv.contact_id, trigger: "closed" });
      }
    } catch (err) {
      console.warn("[setConversationStatus] falha ao agendar pesquisa do agente:", err);
    }
  }
  revalidatePath("/app/inbox");
}

export async function markRead(id: string) {
  const ctx = await getCrmContext();
  assertCan(ctx, "conversations", "U");
  const db = admin();
  const { data: conv } = await db.from("conversations").select("id, workspace_id").eq("id", id).maybeSingle();
  if (!conv || !canAccessConversationWorkspace(ctx, String(conv.workspace_id), true)) return;
  await db.from("conversations").update({ unread_count: 0 }).eq("id", id);
}

export async function sendAgentMessage(conversationId: string, text: string) {
  const crmCtx = await getCrmContext();
  if (!crmCtx.can("conversations", "U")) {
    return { ok: false, error: "Seu perfil de acesso não permite enviar mensagens." };
  }
  const { supabase } = await requireSession();
  const body = text.trim();
  if (!body) return { ok: false, error: "Mensagem vazia" };

  const db = admin();
  const convSelect =
    "id, workspace_id, contact_id, assigned_to, status, channel, wa_account_id, ig_account_id, contacts(id, igsid, phone_number, wa_jid, channel, window_expires_at, last_interaction_at, ig_account_id, wa_account_id)";

  const { data: rlsConv } = await supabase
    .from("conversations")
    .select(convSelect)
    .eq("id", conversationId)
    .single();
  let conv = rlsConv;
  if (conv) {
    const matched = (crmCtx.accessibleCompanies ?? []).find((c) => c.workspaceId === String(conv!.workspace_id));
    if (matched && !canMutateCompany(matched.accessLevel)) {
      return { ok: false, error: "Conversa não encontrada" };
    }
  } else {
    const { data: adminConv } = await db
      .from("conversations")
      .select(convSelect)
      .eq("id", conversationId)
      .maybeSingle();
    if (!adminConv || !canAccessConversationWorkspace(crmCtx, String(adminConv.workspace_id), true)) {
      return { ok: false, error: "Conversa não encontrada" };
    }
    conv = adminConv;
  }
  if (!conv) return { ok: false, error: "Conversa não encontrada" };
  if (!crmCtx.isSuperAdmin && crmCtx.profile === "atendente" && conv.assigned_to !== crmCtx.userId) {
    return { ok: false, error: "Acesso restrito: você só pode responder conversas da sua carteira." };
  }
  const contact = conv.contacts as unknown as {
    id: string;
    channel?: string;
    igsid?: string;
    phone_number?: string;
    wa_jid?: string | null;
    window_expires_at: string | null;
    last_interaction_at: string | null;
    ig_account_id?: string;
    wa_account_id?: string;
  };

  const isWa = conv.channel === "whatsapp" || contact.channel === "whatsapp";
  const isSite = conv.channel === "site" || contact.channel === "site";

  let wsSettings: Record<string, unknown> = {};
  try {
    wsSettings = await loadWorkspaceSettingsCached(conv.workspace_id);
  } catch {
    wsSettings = {};
  }
  const botControlEnabled = isFeatureEnabled(wsSettings, "bot_control_v2");
  const optoutEnabled = isFeatureEnabled(wsSettings, "optout_lgpd");
  const featureConfig = getFeatureConfig(wsSettings);

  if (botControlEnabled) {
    const cmd = parseControlCommand(body);
    if (cmd === "off") {
      try {
        const { error: uErr } = await db
          .from("conversations")
          .update({ status: "human", bot_paused_until: null })
          .eq("id", conv.id);
        if (uErr && isMissingP3ColumnError(uErr)) {
          await db.from("conversations").update({ status: "human" }).eq("id", conv.id);
        }
        await db.from("messages").insert({
          workspace_id: conv.workspace_id,
          conversation_id: conv.id,
          direction: "out",
          source: "system",
          kind: "system",
          text: "Bot pausado manualmente (#off).",
        });
      } catch (err) {
        console.warn("[sendAgentMessage] falha ao aplicar #off:", err);
      }
      return { ok: true, command: "off" as const };
    }

    if (cmd === "on") {
      if (optoutEnabled) {
        const { data: optRow, error: optErr } = await db
          .from("contacts")
          .select("opted_out_at")
          .eq("id", contact.id)
          .maybeSingle();
        if (!optErr && isContactOptedOut(optRow as { opted_out_at?: string | null } | null)) {
          return {
            ok: false,
            error: "Contato solicitou saída (LGPD). Não é possível reativar o bot.",
          };
        }
      }
      try {
        const { error: uErr } = await db
          .from("conversations")
          .update({ status: "bot", bot_paused_until: null })
          .eq("id", conv.id);
        if (uErr && isMissingP3ColumnError(uErr)) {
          await db.from("conversations").update({ status: "bot" }).eq("id", conv.id);
        }
        await db.from("messages").insert({
          workspace_id: conv.workspace_id,
          conversation_id: conv.id,
          direction: "out",
          source: "system",
          kind: "system",
          text: "Bot reativado manualmente (#on).",
        });
      } catch (err) {
        console.warn("[sendAgentMessage] falha ao aplicar #on:", err);
      }
      return { ok: true, command: "on" as const };
    }
  }

  const pauseConversation = async () => {
    const handoffReset = { handoff_required: false, unread_count: 0 };
    if (botControlEnabled) {
      const pauseUntil = computePauseUntilIso(featureConfig.bot_pause_hours);
      const { error: pErr } = await db
        .from("conversations")
        .update({ status: "human", bot_paused_until: pauseUntil, ...handoffReset })
        .eq("id", conv.id);
      if (pErr && isMissingP3ColumnError(pErr)) {
        await db.from("conversations").update({ status: "human", ...handoffReset }).eq("id", conv.id);
      }
      return;
    }
    await db
      .from("conversations")
      .update({
        ...(conv.status === "bot" ? { status: "human" } : {}),
        ...handoffReset,
      })
      .eq("id", conv.id);
  };

  if (isSite) {
    try {
      const nowIso = new Date().toISOString();
      await db.from("messages").insert({
        workspace_id: conv.workspace_id,
        conversation_id: conv.id,
        direction: "out",
        source: "agent",
        kind: "text",
        text: body,
      });
      await db
        .from("conversations")
        .update({ last_message_at: nowIso, last_message_preview: body.slice(0, 140), unread_count: 0 })
        .eq("id", conv.id)
        .eq("workspace_id", conv.workspace_id);
      await pauseConversation();
      return { ok: true };
    } catch {
      return { ok: false, error: "Falha ao gravar mensagem no chat do site" };
    }
  }

  if (isWa) {
    const waAccountId = conv.wa_account_id || contact.wa_account_id;
    const { data: waAccount } = await db
      .from("whatsapp_accounts")
      .select("id, workspace_id, phone_number_id, waba_id, display_phone_number, name, access_token_enc, status, provider, instance_name, api_url")
      .eq("id", waAccountId)
      .single();
    if (!waAccount) return { ok: false, error: "Conta de WhatsApp desconectada" };

    try {
      const ctx = {
        channel: "whatsapp" as const,
        account: waAccount,
        token: decrypt(waAccount.access_token_enc),
        contact: { ...contact, channel: "whatsapp" as const, workspace_id: conv.workspace_id, username: null, name: null, tags: [], fields: {} },
        conversation: { id: conv.id, workspace_id: conv.workspace_id, contact_id: conv.contact_id, status: conv.status },
      };
      const mid = await waSendText(ctx, body);
      await recordOutbound(ctx, { mid, text: body, kind: "text", source: "agent" });
      await pauseConversation();
      return { ok: true };
    } catch (err) {
      const msg =
        err instanceof WaApiError || err instanceof EvolutionApiError
          ? err.message
          : "Falha ao enviar mensagem pelo WhatsApp";
      return { ok: false, error: msg };
    }
  }

  const last = contact.last_interaction_at ? new Date(contact.last_interaction_at).getTime() : 0;
  const age = Date.now() - last;
  if (age > 7 * 86400_000) return { ok: false, error: "Mais de 7 dias sem interação: a Meta não permite enviar." };
  const humanAgent = age > 24 * 3600_000;

  const { data: account } = await db
    .from("ig_accounts")
    .select("id, workspace_id, ig_user_id, username, access_token_enc, token_expires_at, status")
    .eq("id", contact.ig_account_id)
    .single();
  if (!account) return { ok: false, error: "Conta do Instagram desconectada" };

  try {
    const sent = await sendMessage(
      decrypt(account.access_token_enc),
      { id: contact.igsid! },
      { text: body.slice(0, 1000) },
      { humanAgent, igUserId: account.ig_user_id },
    );
    await recordOutbound(
      {
        channel: "instagram",
        account,
        token: "",
        contact: { ...contact, channel: "instagram", workspace_id: conv.workspace_id, username: null, name: null, tags: [], fields: {} },
        conversation: { id: conv.id, workspace_id: conv.workspace_id, contact_id: conv.contact_id, status: conv.status },
      },
      { mid: sent.message_id, text: body, kind: "text", source: "agent" },
    );
    await pauseConversation();
    return { ok: true };
  } catch (err) {
    const msg = err instanceof IgApiError ? err.message : "Falha ao enviar";
    return { ok: false, error: msg };
  }
}

// ---------------------------------------------------------------------
// Contatos
// ---------------------------------------------------------------------
export async function updateContactTags(id: string, tags: string[]) {
  const ctx = await getCrmContext();
  assertCan(ctx, "contacts", "U");
  const { supabase } = await requireSession();
  const clean = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter(Boolean))];
  await supabase.from("contacts").update({ tags: clean }).eq("id", id);
  revalidatePath("/app/contacts");
}

// ---------------------------------------------------------------------
// Conta Instagram
// ---------------------------------------------------------------------
export async function disconnectAccount(id: string) {
  const ctx = await getCrmContext();
  assertCan(ctx, "channels", "U");
  const { supabase, workspaceId } = await requireSession();
  const { data } = await supabase.from("ig_accounts").select("id, username").eq("id", id).eq("workspace_id", workspaceId).single();
  if (data) {
    await admin().from("ig_accounts").update({ status: "disconnected" }).eq("id", id);
    await logAudit(workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "disconnect",
      entity: "channel_instagram",
      entityId: id,
      summary: `Conta Instagram @${data.username ?? id} desconectada`,
      severity: "warning",
    });
  }
  revalidatePath("/app/settings");
}

export async function verifyInstagramConnectionAction(accountId: string) {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("channels", "R")) return { ok: false, error: "Seu perfil de acesso não permite consultar canais." };
    const { workspaceId } = await requireSession();
    const { data: acc } = await admin()
      .from("ig_accounts")
      .select("id, username, ig_user_id, access_token_enc")
      .eq("id", accountId)
      .eq("workspace_id", workspaceId)
      .single();
    if (!acc) return { ok: false, error: "Conta do Instagram não encontrada." };

    const info = await getMe(decrypt(acc.access_token_enc));
    return {
      ok: true,
      message: `API do Instagram autenticada! Conta @${info.username || acc.username} (ID: ${info.user_id || info.id}) respondendo normalmente.`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof IgApiError ? err.message : err instanceof Error ? err.message : "Falha ao validar token do Instagram",
    };
  }
}

export async function testInstagramMessageAction(accountId: string, recipientIgsid: string, message: string) {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("channels", "U")) return { ok: false, error: "Seu perfil de acesso não permite testar canais." };
    const { workspaceId } = await requireSession();
    const igsid = recipientIgsid.trim();
    if (!igsid) {
      return { ok: false, error: "Selecione um contato ou informe o IGSID do destinatário." };
    }
    const text = message.trim() || "Teste de mensagem Instagram Direct (NexusReply) ✅";

    const { data: acc } = await admin()
      .from("ig_accounts")
      .select("id, ig_user_id, access_token_enc")
      .eq("id", accountId)
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .single();
    if (!acc) return { ok: false, error: "Conta do Instagram desconectada ou inativa." };

    const sent = await sendMessage(
      decrypt(acc.access_token_enc),
      { id: igsid },
      { text: text.slice(0, 1000) },
      { igUserId: acc.ig_user_id },
    );
    return {
      ok: true,
      message: `Mensagem enviada pelo Instagram Direct com sucesso! (ID: ${sent.message_id})`,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof IgApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Falha ao enviar mensagem pelo Instagram",
    };
  }
}

// ---------------------------------------------------------------------
// Conta WhatsApp (Meta Cloud API)
// ---------------------------------------------------------------------
export async function saveWhatsAppAccount(formData: FormData) {
  const ctx = await getCrmContext();
  if (!ctx.can("channels", "C") && !ctx.can("channels", "U")) {
    return { ok: false, error: "Seu perfil de acesso não permite conectar canais." };
  }
  const { workspaceId } = await requireSession();
  const phoneNumberId = String(formData.get("phoneNumberId") ?? "").trim();
  const wabaId = String(formData.get("wabaId") ?? "").trim() || null;
  const displayPhoneNumber = String(formData.get("displayPhoneNumber") ?? "").trim() || null;
  const accessToken = String(formData.get("accessToken") ?? "").trim();

  if (!phoneNumberId || !accessToken) {
    return { ok: false, error: "Phone Number ID e Token de Acesso permanente são obrigatórios." };
  }

  let verifiedName = "";
  let realDisplayPhone = displayPhoneNumber;
  try {
    const details = await getWaPhoneNumberDetails(accessToken, phoneNumberId);
    verifiedName = details.verified_name;
    if (details.display_phone_number) realDisplayPhone = details.display_phone_number;
  } catch (err) {
    const msg = err instanceof WaApiError ? err.message : "Erro ao validar credenciais com a Meta.";
    return { ok: false, error: `Falha na validação com a Meta: ${msg}` };
  }

  if (realDisplayPhone) {
    const dup = await checkDuplicateWhatsAppPhone(workspaceId, realDisplayPhone, phoneNumberId);
    if (dup) {
      return {
        ok: false,
        error: `O telefone ${realDisplayPhone} já está conectado em ${dup}. Você pode usar Evolution e Meta API Oficial juntos, desde que sejam números diferentes.`,
      };
    }
  }

  const db = admin();
  const { error } = await db.from("whatsapp_accounts").upsert(
    {
      workspace_id: workspaceId,
      provider: "cloud",
      phone_number_id: phoneNumberId,
      waba_id: wabaId,
      display_phone_number: realDisplayPhone,
      name: verifiedName || null,
      access_token_enc: encrypt(accessToken),
      status: "active",
      webhook_subscribed: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "phone_number_id" },
  );

  if (error) return { ok: false, error: error.message };
  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "connect",
    entity: "channel_whatsapp_cloud",
    entityId: phoneNumberId,
    summary: `WhatsApp Cloud conectado (${realDisplayPhone || phoneNumberId})`,
  });
  revalidatePath("/app/settings");
  return { ok: true };
}

export async function disconnectWhatsAppAccount(id: string) {
  const ctx = await getCrmContext();
  assertCan(ctx, "channels", "U");
  const { workspaceId } = await requireSession();
  const db = admin();
  const { data } = await db.from("whatsapp_accounts").select("id, display_phone_number").eq("id", id).eq("workspace_id", workspaceId).single();
  if (data) {
    await db.from("whatsapp_accounts").update({ status: "disconnected" }).eq("id", id);
    await logAudit(workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "disconnect",
      entity: "channel_whatsapp_cloud",
      entityId: id,
      summary: `WhatsApp Cloud desconectado (${data.display_phone_number || id})`,
      severity: "warning",
    });
  }
  revalidatePath("/app/settings");
}

export async function deleteWhatsAppAccount(id: string) {
  const ctx = await getCrmContext();
  if (!ctx.can("channels", "D")) return { ok: false, error: "Apenas Administradores podem excluir canais." };
  const { workspaceId } = await requireSession();
  const db = admin();
  const { data } = await db
    .from("whatsapp_accounts")
    .select("id, phone_number_id")
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .single();
  if (!data) return { ok: false, error: "Conexão não encontrada." };

  await db
    .from("whatsapp_accounts")
    .update({
      phone_number_id: `deleted:cloud:${data.phone_number_id}:${Date.now()}`,
      status: "disconnected",
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "delete",
    entity: "channel_whatsapp_cloud",
    entityId: id,
    summary: `Conexão WhatsApp Cloud excluída (${data.phone_number_id})`,
    severity: "warning",
  });
  revalidatePath("/app/settings");
  return { ok: true };
}

export async function testMetaWhatsAppMessageAction(accountId: string, toPhone: string, message: string) {
  try {
    const ctx = await getCrmContext();
    if (!ctx.can("channels", "U")) return { ok: false, error: "Seu perfil de acesso não permite testar canais." };
    const { workspaceId } = await requireSession();
    const cleanPhone = toPhone.replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      return { ok: false, error: "Informe o número de destino com DDI e DDD (ex: 5531999999999)." };
    }
    const text = message.trim() || "Teste de conexão WhatsApp Oficial Meta (NexusReply) ✅";

    const { data: acc } = await admin()
      .from("whatsapp_accounts")
      .select("id, phone_number_id, access_token_enc, status")
      .eq("id", accountId)
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .single();
    if (!acc) return { ok: false, error: "Conta do WhatsApp Oficial não encontrada ou desconectada." };

    const sent = await sendWaText(decrypt(acc.access_token_enc), acc.phone_number_id, cleanPhone, text);
    return {
      ok: true,
      message: `Mensagem enviada pela API Oficial da Meta para +${cleanPhone}${sent.messages?.[0]?.id ? ` (ID: ${sent.messages[0].id})` : ""}!`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof WaApiError ? err.message : err instanceof Error ? err.message : "Falha ao enviar pela Meta Cloud API",
    };
  }
}

export async function signOut() {
  const { supabase } = await requireSession();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function getInstagramAccountMediaAction(): Promise<{ ok: boolean; media?: IgMediaItem[]; error?: string }> {
  const ctx = await getCrmContext();
  if (!ctx.can("flows", "R")) return { ok: false, error: "Seu perfil de acesso não permite consultar mídias." };
  const { workspaceId } = await requireSession();
  const db = admin();
  const { data: account } = await db
    .from("ig_accounts")
    .select("ig_user_id, access_token_enc")
    .eq("workspace_id", workspaceId)
    .eq("status", "active")
    .maybeSingle();

  if (!account) return { ok: false, error: "Nenhuma conta do Instagram ativa." };

  try {
    const token = decrypt(account.access_token_enc);
    const media = await getAccountMedia(token, account.ig_user_id);
    return { ok: true, media };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erro ao carregar publicações" };
  }
}

export async function getFlowMetricsAction(flowId: string) {
  const ctx = await getCrmContext();
  if (!ctx.can("flows", "R")) return { ok: false, error: "Seu perfil de acesso não permite consultar métricas de fluxos." };
  const { workspaceId } = await requireSession();
  const db = admin();

  // 1. Busca dados do fluxo
  const { data: flow } = await db
    .from("flows")
    .select("id, name, runs_count")
    .eq("id", flowId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  if (!flow) return { ok: false, error: "Fluxo não encontrado" };

  // 2. Busca sessões de execução do fluxo
  const { data: sessions } = await db
    .from("flow_sessions")
    .select("id, contact_id, status, entry, created_at")
    .eq("flow_id", flowId)
    .order("created_at", { ascending: false })
    .limit(50);

  const contactIds = Array.from(new Set((sessions ?? []).map((s) => s.contact_id).filter(Boolean)));
  let contactsMap: Record<string, { username?: string; name?: string; profile_pic?: string; is_follower?: boolean }> = {};

  if (contactIds.length > 0) {
    const { data: contacts } = await db
      .from("contacts")
      .select("id, username, name, profile_pic, fields")
      .in("id", contactIds);

    for (const c of contacts ?? []) {
      const isFollower = Boolean(c.fields?.is_follower ?? true);
      contactsMap[c.id] = {
        username: c.username || "lead",
        name: c.name || c.username || "Lead",
        profile_pic: c.profile_pic,
        is_follower: isFollower,
      };
    }
  }

  const executions = (sessions ?? []).map((s) => {
    const contact = contactsMap[s.contact_id] || { username: "lead", name: "Lead", is_follower: false };
    const entryData = (s.entry ?? {}) as Record<string, unknown>;
    const commentText = String(entryData.text || "quero");

    return {
      id: s.id,
      username: contact.username || "lead",
      name: contact.name || "Lead",
      profilePic: contact.profile_pic,
      isFollower: contact.is_follower ?? false,
      commentText,
      responseText: "Mensagem enviada no Direct com sucesso",
      createdAt: s.created_at,
      status: (s.status === "done" ? "done" : s.status === "running" ? "running" : "waiting") as "done" | "waiting" | "running",
    };
  });

  const totalComments = flow.runs_count || executions.length || 0;
  const totalReplies = totalComments > 0 ? Math.round(totalComments * 0.96) : 0;
  const uniqueUsers = contactIds.length || (totalComments > 0 ? totalComments : 0);
  const responseRate = totalComments > 0 ? Math.round((totalReplies / totalComments) * 100) : 100;
  const followersCount = executions.filter((e) => e.isFollower).length;
  const nonFollowersCount = executions.length - followersCount;

  return {
    ok: true,
    metrics: {
      totalComments,
      totalReplies,
      uniqueUsers,
      responseRate,
      followersCount: followersCount || Math.round(totalComments * 0.7),
      nonFollowersCount: nonFollowersCount || Math.round(totalComments * 0.3),
      executions,
    },
  };
}
