import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { buildPublicCorsHeaders, resolveCorsOrigin } from "@/lib/webchat/public-leads";
import { buildChatbotOfflineCode } from "@/lib/webchat/fallback-helpers";
import { reportSystemErrorAsync } from "@/lib/errors/service";
import { findActiveAgentForChannel } from "@/lib/ai/agent-service";
import { resolveAgentConversationPolicy } from "@/lib/agents/conversation-policy";
import { resolveChannelRouting } from "@/lib/crm/areas";
import { loadWorkspaceSettingsCached } from "@/lib/workspace/features";
import {
  checkWebchatAiAvailability,
  resolveWebchatFallbackContacts,
} from "@/lib/webchat/service-health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("key")?.trim();
  const origin = req.headers.get("origin");
  if (!key) {
    return NextResponse.json({ error: "Parâmetro key obrigatório." }, { status: 400 });
  }

  const db = admin();
  const { data: keyRow } = await db
    .from("workspace_public_keys")
    .select("workspace_id, allowed_origins, is_active")
    .eq("public_key", key)
    .eq("is_active", true)
    .maybeSingle();

  if (!keyRow?.workspace_id) {
    return NextResponse.json({ error: "Widget não encontrado." }, { status: 404 });
  }

  const allowedOrigins = (keyRow.allowed_origins as string[] | null) ?? [];
  const corsOrigin = origin ? resolveCorsOrigin(origin, allowedOrigins) : null;
  const headers = buildPublicCorsHeaders(corsOrigin);

  const wsId = String(keyRow.workspace_id);
  const { data: cfg } = await db
    .from("webchat_configs")
    .select("is_enabled, title, greeting, primary_color, avatar_url, position, whatsapp_bridge_enabled, whatsapp_number")
    .eq("workspace_id", wsId)
    .maybeSingle();

  if (!cfg || !cfg.is_enabled) {
    return NextResponse.json({ enabled: false }, { status: 200, headers });
  }

  const bridgeConfigured = Boolean(cfg.whatsapp_bridge_enabled && cfg.whatsapp_number);

  const [aiHealth, fallbackContact, wsSettings] = await Promise.all([
    checkWebchatAiAvailability(),
    resolveWebchatFallbackContacts(wsId, {
      whatsappNumber: cfg.whatsapp_number,
      whatsappBridgeEnabled: bridgeConfigured,
    }),
    loadWorkspaceSettingsCached(wsId).catch(() => ({})),
  ]);

  let highlightKeywords: string[] = [];
  try {
    const routing = resolveChannelRouting(null, wsSettings, "webchat");
    const activeAgent = await findActiveAgentForChannel(wsId, "webchat", {
      preferredAgentId: routing.areas.length > 1 ? null : routing.agent_id,
      area: routing.area,
      areas: routing.areas,
    });
    highlightKeywords = resolveAgentConversationPolicy(activeAgent?.guardrails).highlightKeywords;
  } catch {
    highlightKeywords = [];
  }

  // Só libera o botão do WhatsApp quando o serviço estiver verificado como ativo e conectado
  const whatsappBridgeEnabled = Boolean(
    bridgeConfigured && fallbackContact.whatsappActive && fallbackContact.whatsappNumber,
  );

  // Auto-registro assíncrono e deduplicado de incidentes (zero impacto de latência na resposta)
  const originUrl = req.headers.get("referer") || origin || null;
  if (!aiHealth.available) {
    reportSystemErrorAsync({
      workspaceId: wsId,
      codigo: buildChatbotOfflineCode(cfg.title),
      descricao: `Chatbot ${fallbackContact.unitName || cfg.title || "do Site"} indisponível (${aiHealth.reason})`,
      origem: originUrl,
      canal: "webchat",
      severidade: "critical",
      relatorio: `Indisponibilidade detectada automaticamente ao carregar o widget (${cfg.title || "Atendimento Online"}). Motivo técnico: ${aiHealth.reason}.`,
      meta: {
        source: "webchat_config",
        reason: aiHealth.reason,
        widgetTitle: cfg.title || null,
        whatsappActive: whatsappBridgeEnabled,
      },
    });
  } else if (bridgeConfigured && !whatsappBridgeEnabled) {
    reportSystemErrorAsync({
      workspaceId: wsId,
      codigo: "[WA:D1S0C0N]",
      descricao: `WhatsApp da ponte do chatbot (${fallbackContact.unitName || "empresa"}) desconectado ou inativo`,
      origem: originUrl,
      canal: "whatsapp",
      severidade: "high",
      relatorio: `O botão "Continuar no WhatsApp" está configurado no widget, mas o canal WhatsApp não foi validado como ativo/conectado e foi ocultado automaticamente.`,
      meta: {
        source: "webchat_config",
      },
    });
  }

  return NextResponse.json(
    {
      enabled: true,
      title: cfg.title || "Atendimento Online",
      greeting: cfg.greeting || "Olá! Como podemos ajudar você hoje?",
      primaryColor: cfg.primary_color || "#4f46e5",
      avatarUrl: cfg.avatar_url || null,
      position: cfg.position === "left" ? "left" : "right",
      whatsappBridgeEnabled,
      aiAvailable: aiHealth.available,
      aiStatusReason: aiHealth.reason,
      fallbackContact,
      highlightKeywords,
    },
    { status: 200, headers },
  );
}
