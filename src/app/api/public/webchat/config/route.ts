import { NextResponse, type NextRequest } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { buildPublicCorsHeaders, resolveCorsOrigin } from "@/lib/webchat/public-leads";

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

  const { data: cfg } = await db
    .from("webchat_configs")
    .select("is_enabled, title, greeting, primary_color, avatar_url, position, whatsapp_bridge_enabled, whatsapp_number")
    .eq("workspace_id", keyRow.workspace_id)
    .maybeSingle();

  if (!cfg || !cfg.is_enabled) {
    return NextResponse.json({ enabled: false }, { status: 200, headers });
  }

  return NextResponse.json(
    {
      enabled: true,
      title: cfg.title || "Atendimento Online",
      greeting: cfg.greeting || "Olá! Como podemos ajudar você hoje?",
      primaryColor: cfg.primary_color || "#4f46e5",
      avatarUrl: cfg.avatar_url || null,
      position: cfg.position === "left" ? "left" : "right",
      whatsappBridgeEnabled: Boolean(cfg.whatsapp_bridge_enabled && cfg.whatsapp_number),
    },
    { status: 200, headers },
  );
}
