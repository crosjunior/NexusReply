import { after, NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { admin } from "@/lib/supabase/admin";
import { DEFAULT_EVOLUTION_API_KEY } from "@/lib/whatsapp/evolution";
import {
  normalizeEventName,
  normalizeEvolutionWebhook,
  type EvolutionWebhookBody,
} from "@/lib/whatsapp/evolution-webhook";
import { ensureEvolutionAccount, setEvolutionAccountStatus } from "@/lib/whatsapp/evolution-account";
import { dedupeWaKey } from "@/lib/whatsapp/webhook";
import { enqueue } from "@/lib/runtime/jobs";
import { processStoredEvent } from "@/lib/runtime/process-event";
import { isWorkspaceFeatureEnabled } from "@/lib/workspace/features";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Health check */
export async function GET() {
  return NextResponse.json({ ok: true, service: "Evolution Webhook Receiver" });
}

function sameSecret(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * Recebe eventos da Evolution API (MESSAGES_UPSERT, CONNECTION_UPDATE).
 * Mensagens são persistidas em webhook_events (idempotente pelo id da mensagem) e
 * processadas em background pelo mesmo motor do WhatsApp/Instagram (fluxos + agente de IA).
 */
export async function POST(req: NextRequest) {
  let body: EvolutionWebhookBody;
  try {
    body = (await req.json()) as EvolutionWebhookBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Bad JSON" }, { status: 400 });
  }

  // A Evolution envia a apikey da instância no corpo do webhook
  const expected = process.env.EVOLUTION_WEBHOOK_APIKEY || DEFAULT_EVOLUTION_API_KEY;
  if (!body.apikey || !sameSecret(String(body.apikey), expected)) {
    console.warn("[Evolution webhook] apikey inválida para instância", body.instance);
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const eventName = normalizeEventName(body.event);
  const instanceName = body.instance || "";

  try {
    if (eventName === "connection.update") {
      const state = (body.data as { state?: string } | undefined)?.state;
      if (state === "open") {
        await ensureEvolutionAccount({ instanceName, phoneNumber: body.sender?.replace(/@.+$/, "") });
      } else if (state === "close") {
        await setEvolutionAccountStatus(instanceName, "disconnected");
      }
      return NextResponse.json({ ok: true });
    }

    const events = normalizeEvolutionWebhook(body);
    if (!events.length) return NextResponse.json({ ok: true });

    // Garante a conta (cria na 1ª mensagem se ninguém sincronizou pela tela de Conexões)
    const evoAcc = await ensureEvolutionAccount({ instanceName });

    const rows = events.map((e) => ({
      dedupe_key: dedupeWaKey(e),
      ig_user_id: `wa:${e.phoneNumberId}`,
      kind: "wa_message",
      payload: e,
    }));

    const { data, error } = await admin()
      .from("webhook_events")
      .upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true })
      .select("id, payload");
    if (error) {
      console.error("[Evolution webhook] persist failed", error);
      return NextResponse.json({ ok: false }, { status: 500 });
    }

    const insertedRows = (data ?? []) as Array<{ id: string; payload?: { fromMe?: boolean } | null }>;
    const hasFromMe = insertedRows.some((r) => Boolean(r.payload?.fromMe));
    let delayFromMe = false;
    if (hasFromMe && evoAcc?.workspace_id) {
      try {
        delayFromMe = await isWorkspaceFeatureEnabled(evoAcc.workspace_id, "bot_control_v2");
      } catch {
        delayFromMe = false;
      }
    }

    const immediateIds: string[] = [];
    const delayedIds: string[] = [];
    for (const r of insertedRows) {
      if (delayFromMe && r.payload?.fromMe) {
        delayedIds.push(r.id);
      } else {
        immediateIds.push(r.id);
      }
    }

    if (delayedIds.length) {
      // Aguarda 6s para garantir que a resposta do bot e seu mid já estejam gravados antes de classificar eco vs humano
      const runAt = new Date(Date.now() + 6_000);
      for (const id of delayedIds) {
        try {
          await enqueue("process_event", { eventId: id }, runAt);
        } catch (err) {
          console.warn("[Evolution webhook] fallback para after() em fromMe:", err);
          immediateIds.push(id);
        }
      }
    }

    if (immediateIds.length) {
      after(async () => {
        for (const id of immediateIds) await processStoredEvent(id);
      });
    }
  } catch (err) {
    console.error("[Evolution Webhook Error]:", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
