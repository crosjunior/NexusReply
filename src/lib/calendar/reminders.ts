import "server-only";
import { admin } from "../supabase/admin";
import { decrypt } from "../crypto";
import { isFeatureEnabled } from "../workspace/feature-keys";
import { isContactOptedOut } from "../runtime/bot-control";
import { waSendText } from "../runtime/wa-send";
import type { ContactRow, ConversationRow, RunContext, WaAccountRow } from "../runtime/types";

/**
 * Job isolado do worker para enviar lembretes 24h e 1h antes das reuniões marcadas
 * em workspaces com `calendar_integration` ligada. Respeita opt-out LGPD (`opted_out_at`).
 */
export async function runAppointmentReminders(opts?: { now?: Date }): Promise<{ checked: number; sent: number }> {
  const db = admin();
  const lockKey = "job:appointment_reminders";
  const { data: locked, error: lockErr } = await db.rpc("acquire_lock", {
    lock_key: lockKey,
    ttl_seconds: 55,
  });
  if (lockErr || !locked) return { checked: 0, sent: 0 };

  const now = opts?.now ?? new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const horizonIso = new Date(nowMs + 25 * 3600_000).toISOString();
  let checked = 0;
  let sent = 0;

  try {
    const { data: appts, error } = await db
      .from("appointments")
      .select("id, workspace_id, contact_id, title, start_time, meeting_url, reminder_24h_sent_at, reminder_1h_sent_at")
      .eq("status", "scheduled")
      .gt("start_time", nowIso)
      .lte("start_time", horizonIso)
      .limit(100);

    if (error || !appts?.length) return { checked: 0, sent: 0 };

    const wsSettingsCache = new Map<string, Record<string, unknown> | null>();

    for (const a of appts) {
      checked += 1;
      const wsId = String(a.workspace_id);
      if (!wsSettingsCache.has(wsId)) {
        const { data: ws } = await db.from("workspaces").select("settings").eq("id", wsId).maybeSingle();
        wsSettingsCache.set(wsId, (ws?.settings as Record<string, unknown> | null) ?? null);
      }
      if (!isFeatureEnabled(wsSettingsCache.get(wsId), "calendar_integration")) continue;
      if (!a.contact_id) continue;

      const diffHours = (Date.parse(String(a.start_time)) - nowMs) / 3600_000;
      const due24h = !a.reminder_24h_sent_at && diffHours <= 24.25 && diffHours > 2;
      const due1h = !a.reminder_1h_sent_at && diffHours <= 1.25 && diffHours > 0;
      if (!due24h && !due1h) continue;

      const { data: contact } = await db
        .from("contacts")
        .select("*")
        .eq("id", a.contact_id)
        .eq("workspace_id", wsId)
        .maybeSingle<ContactRow>();
      if (!contact || isContactOptedOut(contact) || !contact.wa_account_id) continue;

      const { data: waAccount } = await db
        .from("whatsapp_accounts")
        .select("*")
        .eq("id", contact.wa_account_id)
        .eq("status", "active")
        .maybeSingle<WaAccountRow>();
      if (!waAccount) continue;

      const { data: conv } = await db
        .from("conversations")
        .select("id, workspace_id, contact_id, status")
        .eq("contact_id", contact.id)
        .maybeSingle<ConversationRow>();
      if (!conv) continue;

      const whenBr = new Date(String(a.start_time)).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        dateStyle: "short",
        timeStyle: "short",
      });
      const prefix = due1h ? "Lembrete: sua reunião começa em 1 hora" : "Lembrete: sua reunião é amanhã";
      const linkPart = a.meeting_url ? `\nLink da sala: ${a.meeting_url}` : "";
      const text = `${prefix} — *${a.title}* (${whenBr}).${linkPart}`;

      const ctx: RunContext = {
        channel: "whatsapp",
        account: waAccount,
        token: decrypt(waAccount.access_token_enc),
        contact,
        conversation: conv,
      };

      try {
        const mid = await waSendText(ctx, text);
        await db.from("messages").insert({
          workspace_id: wsId,
          conversation_id: conv.id,
          direction: "out",
          source: "bot",
          mid: mid ?? null,
          kind: "text",
          text,
        });
        await db
          .from("appointments")
          .update(due1h ? { reminder_1h_sent_at: nowIso } : { reminder_24h_sent_at: nowIso })
          .eq("id", a.id)
          .eq("workspace_id", wsId);
        sent += 1;
      } catch (sendErr) {
        console.warn("[calendar/reminders] falha ao enviar lembrete:", a.id, sendErr);
      }
    }
  } catch (err) {
    console.warn("[calendar/reminders] erro isolado:", err);
  } finally {
    await db.rpc("release_lock", { lock_key: lockKey });
  }

  return { checked, sent };
}
