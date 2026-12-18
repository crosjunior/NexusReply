import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { resolvePublicLpSlugCandidates } from "@/lib/cms/public-lp";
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
import {
  buildBuiltinGovernance,
  getChannelGovernance,
  toPublicWebchatGovernance,
} from "@/lib/governance/terms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("key")?.trim() || "";
  const slug = req.nextUrl.searchParams.get("slug")?.trim() || "";
  const origin = req.headers.get("origin");
  if (!key && !slug) {
    return NextResponse.json({ error: "Parâmetro key ou slug obrigatório." }, { status: 400 });
  }

  const db = admin();
  let keyRow: { workspace_id: string; public_key: string; allowed_origins: string[] | null; is_active: boolean } | null = null;

  if (key) {
    const { data } = await db
      .from("workspace_public_keys")
      .select("workspace_id, public_key, allowed_origins, is_active")
      .eq("public_key", key)
      .eq("is_active", true)
      .maybeSingle();
    if (data?.workspace_id) {
      keyRow = {
        workspace_id: String(data.workspace_id),
        public_key: String(data.public_key || key),
        allowed_origins: (data.allowed_origins as string[] | null) ?? null,
        is_active: Boolean(data.is_active),
      };
    }
  } else if (slug) {
    const candidates = resolvePublicLpSlugCandidates(slug);
    const searchSlugs = candidates.length > 0 ? candidates : [slug.toLowerCase()];
    let resolvedWorkspaceId: string | null = null;

    const { data: siteRow } = await db
      .from("cms_sites")
      .select("workspace_id")
      .in("slug", searchSlugs)
      .limit(1)
      .maybeSingle();
    if (siteRow?.workspace_id) {
      resolvedWorkspaceId = String(siteRow.workspace_id);
    } else {
      const { data: empRow } = await db
        .from("empreendimentos")
        .select("workspace_id")
        .in("slug", searchSlugs)
        .eq("ativo", true)
        .limit(1)
        .maybeSingle();
      if (empRow?.workspace_id) {
        resolvedWorkspaceId = String(empRow.workspace_id);
      }
    }

    if (resolvedWorkspaceId) {
      const { data } = await db
        .from("workspace_public_keys")
        .select("workspace_id, public_key, allowed_origins, is_active")
        .eq("workspace_id", resolvedWorkspaceId)
        .eq("is_active", true)
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (data?.workspace_id && data.public_key) {
        keyRow = {
          workspace_id: String(data.workspace_id),
          public_key: String(data.public_key),
          allowed_origins: (data.allowed_origins as string[] | null) ?? null,
          is_active: Boolean(data.is_active),
        };
      }
    }
  }

  if (!keyRow?.workspace_id) {
    return NextResponse.json({ error: "Widget não encontrado." }, { status: 404 });
  }

  const allowedOrigins = keyRow.allowed_origins ?? [];
  const corsOrigin = origin ? resolveCorsOrigin(origin, allowedOrigins) : null;
  const headers = {
    ...buildPublicCorsHeaders(corsOrigin),
    "Cache-Control": "no-store, max-age=0",
  };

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

  const [aiHealth, fallbackContact, wsSettings, governanceCfg] = await Promise.all([
    checkWebchatAiAvailability(),
    resolveWebchatFallbackContacts(wsId, {
      whatsappNumber: cfg.whatsapp_number,
      whatsappBridgeEnabled: bridgeConfigured,
    }),
    loadWorkspaceSettingsCached(wsId).catch(() => ({})),
    getChannelGovernance(wsId, "webchat").catch(() => buildBuiltinGovernance(wsId, "webchat")),
  ]);

  let highlightKeywords: string[] = [];
  let activeAgentName: string | null = null;
  let activeAgentAvatarUrl: string | null = null;
  let hasExplicitChannelAgent = false;
  try {
    const routing = resolveChannelRouting(null, wsSettings, "webchat");
    const isMultiArea = routing.areas.length > 1;
    const activeAgent = await findActiveAgentForChannel(wsId, "webchat", {
      preferredAgentId: isMultiArea ? null : routing.agent_id,
      area: routing.area,
      areas: routing.areas,
    });
    highlightKeywords = resolveAgentConversationPolicy(activeAgent?.guardrails).highlightKeywords;
    activeAgentName = activeAgent?.name?.trim() || null;
    activeAgentAvatarUrl = activeAgent?.avatar_url?.trim() || null;
    hasExplicitChannelAgent = !isMultiArea && Boolean(routing.agent_id && activeAgent?.id === routing.agent_id);
  } catch {
    highlightKeywords = [];
  }

  const configuredTitle = typeof cfg.title === "string" ? cfg.title.trim() : "";
  const isGenericTitle = !configuredTitle || configuredTitle.toLowerCase() === "atendimento online";
  const effectiveTitle =
    hasExplicitChannelAgent && activeAgentName && isGenericTitle
      ? activeAgentName
      : configuredTitle || activeAgentName || "Atendimento Online";
  const effectiveAvatarUrl =
    (typeof cfg.avatar_url === "string" && cfg.avatar_url.trim()) ||
    activeAgentAvatarUrl ||
    null;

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
      publicKey: keyRow.public_key,
      title: effectiveTitle,
      greeting: cfg.greeting || "Olá! Como podemos ajudar você hoje?",
      primaryColor: cfg.primary_color || "#2563eb",
      avatarUrl: effectiveAvatarUrl,
      position: cfg.position === "left" ? "left" : "right",
      whatsappBridgeEnabled,
      aiAvailable: aiHealth.available,
      aiStatusReason: aiHealth.reason,
      fallbackContact,
      highlightKeywords,
      governance: toPublicWebchatGovernance(governanceCfg),
    },
    { status: 200, headers },
  );
}
