import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { isAiCurrentlyDegraded } from "@/lib/ai/health";
import { buildWhatsappBridgeMessage } from "@/lib/webchat/fallback-helpers";
import { generateBridgeCode } from "@/lib/webchat/public-leads";
import { checkWorkspaceWhatsappHealth } from "@/lib/webchat/service-health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BridgeSchema = z.object({
  key: z.string().trim().min(8).max(120),
  visitorId: z.string().trim().min(6).max(80),
  chatbotOffline: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = BridgeSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Dados inválidos." }, { status: 400 });
  }

  const db = admin();
  const { data: keyRow } = await db
    .from("workspace_public_keys")
    .select("workspace_id")
    .eq("public_key", parsed.data.key)
    .eq("is_active", true)
    .maybeSingle();
  if (!keyRow?.workspace_id) {
    return NextResponse.json({ error: "Chave inválida." }, { status: 401 });
  }

  const wsId = String(keyRow.workspace_id);
  const { data: cfg } = await db
    .from("webchat_configs")
    .select("title, whatsapp_number, whatsapp_bridge_enabled")
    .eq("workspace_id", wsId)
    .maybeSingle();

  const waDigits = String(cfg?.whatsapp_number ?? "").replace(/\D/g, "");
  if (!cfg?.whatsapp_bridge_enabled || !waDigits) {
    return NextResponse.json(
      { error: "Ponte para WhatsApp não configurada.", whatsappUnavailable: true },
      { status: 404 },
    );
  }

  // Verifica em tempo real se o serviço do WhatsApp está ativo e conectado antes de redirecionar
  const waHealth = await checkWorkspaceWhatsappHealth(wsId, waDigits);
  if (!waHealth.active || !waHealth.phoneNumber) {
    return NextResponse.json(
      {
        error: "O atendimento via WhatsApp está indisponível no momento. Utilize o formulário de contato, telefone ou e-mail.",
        whatsappUnavailable: true,
        reason: waHealth.reason,
      },
      { status: 503 },
    );
  }

  const chatbotOffline = Boolean(parsed.data.chatbotOffline) || isAiCurrentlyDegraded();

  const { data: contact } = await db
    .from("contacts")
    .select("id")
    .eq("workspace_id", wsId)
    .eq("channel", "site")
    .eq("username", `site_${parsed.data.visitorId}`)
    .maybeSingle();
  if (!contact?.id) {
    const directText = encodeURIComponent(
      buildWhatsappBridgeMessage({
        bridgeCode: null,
        chatbotOffline,
        widgetTitle: cfg.title,
      }),
    );
    return NextResponse.json({
      ok: true,
      code: null,
      whatsappUrl: `https://wa.me/${waHealth.phoneNumber}?text=${directText}`,
    });
  }

  const { data: conv } = await db
    .from("conversations")
    .select("id")
    .eq("workspace_id", wsId)
    .eq("contact_id", contact.id)
    .maybeSingle();
  if (!conv?.id) {
    const directText = encodeURIComponent(
      buildWhatsappBridgeMessage({
        bridgeCode: null,
        chatbotOffline,
        widgetTitle: cfg.title,
      }),
    );
    return NextResponse.json({
      ok: true,
      code: null,
      whatsappUrl: `https://wa.me/${waHealth.phoneNumber}?text=${directText}`,
    });
  }

  const code = generateBridgeCode();
  const expiresAt = new Date(Date.now() + 24 * 3600_000).toISOString();

  await db.from("site_whatsapp_bridges").insert({
    workspace_id: wsId,
    code,
    contact_id: contact.id,
    conversation_id: conv.id,
    expires_at: expiresAt,
  });

  const text = encodeURIComponent(
    buildWhatsappBridgeMessage({
      bridgeCode: code,
      chatbotOffline,
      widgetTitle: cfg.title,
    }),
  );
  return NextResponse.json({
    ok: true,
    code,
    whatsappUrl: `https://wa.me/${waHealth.phoneNumber}?text=${text}`,
  });
}
