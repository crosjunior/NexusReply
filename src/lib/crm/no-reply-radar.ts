/**
 * Radar de conversas sem resposta (P7).
 * Procura conversas `status = 'human'` sem resposta humana além do prazo configurado
 * (padrão 30 min em horário comercial), notifica o responsável e, no dobro do prazo,
 * escala ao gestor (`user_profiles.manager_user_id` ou admin do workspace), respeitando
 * teto máximo de alertas por conversa.
 */
import { admin } from "../supabase/admin";
import { getFeatureConfig, isFeatureEnabled } from "../workspace/feature-keys";
import { notify } from "./audit";
import { isMissingP7SchemaError } from "./qualification";

export interface BusinessHoursConfig {
  start?: string; // "09:00"
  end?: string; // "18:00"
  days?: number[]; // 0=Dom..6=Sáb (padrão [1,2,3,4,5])
}

function parseHm(value: string | undefined, fallbackMin: number): number {
  if (!value) return fallbackMin;
  const m = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallbackMin;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallbackMin;
  return h * 60 + min;
}

/** Verifica se `now` está dentro do horário comercial no fuso do workspace (padrão America/Sao_Paulo). */
export function isWithinBusinessHours(
  now: Date,
  businessHours?: BusinessHoursConfig | null,
  timeZone = "America/Sao_Paulo",
): boolean {
  const safeTz = timeZone || "America/Sao_Paulo";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const weekdayStr = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const day = weekdayMap[weekdayStr] ?? 1;
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const totalMin = (hour === 24 ? 0 : hour) * 60 + minute;

  const allowedDays =
    Array.isArray(businessHours?.days) && businessHours.days.length > 0
      ? businessHours.days
      : [1, 2, 3, 4, 5];
  if (!allowedDays.includes(day)) return false;

  const startMin = parseHm(businessHours?.start, 9 * 60);
  const endMin = parseHm(businessHours?.end, 18 * 60);
  return totalMin >= startMin && totalMin < endMin;
}

export interface EvaluateNoReplyInput {
  nowMs: number;
  lastInboundAt: string | null | undefined;
  lastHumanReplyAt: string | null | undefined;
  alertCount: number;
  lastAlertAt: string | null | undefined;
  thresholdMinutes: number;
  maxAlerts: number;
}

export interface EvaluateNoReplyResult {
  shouldAlert: boolean;
  level?: "executive" | "manager";
  nextAlertCount?: number;
  elapsedMinutes?: number;
  reason: string;
}

/**
 * Avalia se uma conversa humana deve gerar alerta de "sem resposta".
 * Nunca excede `maxAlerts` e respeita espaçamento mínimo de `thresholdMinutes` entre alertas.
 */
export function evaluateNoReplyAlert(input: EvaluateNoReplyInput): EvaluateNoReplyResult {
  if (!input.lastInboundAt) {
    return { shouldAlert: false, reason: "no_inbound" };
  }
  const inboundMs = Date.parse(input.lastInboundAt);
  if (Number.isNaN(inboundMs)) {
    return { shouldAlert: false, reason: "invalid_inbound" };
  }

  if (input.lastHumanReplyAt) {
    const replyMs = Date.parse(input.lastHumanReplyAt);
    if (!Number.isNaN(replyMs) && replyMs >= inboundMs) {
      return { shouldAlert: false, reason: "already_replied" };
    }
  }

  const maxAlerts = Math.max(1, input.maxAlerts || 3);
  const currentCount = Math.max(0, input.alertCount || 0);
  if (currentCount >= maxAlerts) {
    return { shouldAlert: false, reason: "max_alerts_reached" };
  }

  const thresholdMin = Math.max(1, input.thresholdMinutes || 30);
  const elapsedMin = Math.floor((input.nowMs - inboundMs) / 60_000);
  if (elapsedMin < thresholdMin) {
    return { shouldAlert: false, reason: "within_threshold", elapsedMinutes: elapsedMin };
  }

  if (input.lastAlertAt) {
    const lastAlertMs = Date.parse(input.lastAlertAt);
    if (!Number.isNaN(lastAlertMs)) {
      const sinceLastAlertMin = Math.floor((input.nowMs - lastAlertMs) / 60_000);
      if (sinceLastAlertMin < thresholdMin) {
        return { shouldAlert: false, reason: "alert_cooldown", elapsedMinutes: elapsedMin };
      }
    }
  }

  const level: "executive" | "manager" = elapsedMin >= thresholdMin * 2 ? "manager" : "executive";
  return {
    shouldAlert: true,
    level,
    nextAlertCount: currentCount + 1,
    elapsedMinutes: elapsedMin,
    reason: level === "manager" ? "escalate_manager" : "notify_executive",
  };
}

/**
 * Job isolado do worker para varrer conversas `status = 'human'` sem resposta
 * apenas em workspaces com `no_reply_radar` ligado.
 */
export async function runNoReplyRadar(opts?: { now?: Date }): Promise<{ checked: number; alerted: number }> {
  const db = admin();
  const lockKey = "job:no_reply_radar";
  const { data: locked, error: lockErr } = await db.rpc("acquire_lock", {
    lock_key: lockKey,
    ttl_seconds: 55,
  });
  if (lockErr || !locked) return { checked: 0, alerted: 0 };

  let checked = 0;
  let alerted = 0;
  const now = opts?.now ?? new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  try {
    const { data: workspaces } = await db
      .from("workspaces")
      .select("id, timezone, settings")
      .limit(500);

    for (const ws of workspaces ?? []) {
      const settings = (ws.settings as Record<string, unknown> | null) ?? null;
      if (!isFeatureEnabled(settings, "no_reply_radar")) continue;

      const bh = (settings?.business_hours as BusinessHoursConfig | undefined) ?? null;
      const tz = (ws.timezone as string | null) || "America/Sao_Paulo";
      if (!isWithinBusinessHours(now, bh, tz)) continue;

      const cfg = getFeatureConfig(settings);
      const thresholdMin = cfg.no_reply_radar_minutes;
      const maxAlerts = cfg.no_reply_radar_max_alerts;

      const convRes = await db
        .from("conversations")
        .select(
          "id, workspace_id, contact_id, assigned_to, last_message_at, no_reply_alert_count, no_reply_last_alert_at, contacts(name, phone_number, username)",
        )
        .eq("workspace_id", ws.id)
        .eq("status", "human")
        .lt("no_reply_alert_count", maxAlerts)
        .limit(100);

      if (convRes.error) {
        if (isMissingP7SchemaError(convRes.error)) continue;
        console.warn("[no-reply-radar] erro ao listar conversas:", convRes.error.message);
        continue;
      }

      const convs = convRes.data ?? [];
      for (const c of convs) {
        checked += 1;
        const { data: recent } = await db
          .from("messages")
          .select("direction, source, created_at")
          .eq("conversation_id", c.id)
          .order("created_at", { ascending: false })
          .limit(20);

        const lastIn = (recent ?? []).find((m) => m.direction === "in")?.created_at as string | undefined;
        const lastAgentOut = (recent ?? []).find((m) => m.direction === "out" && m.source === "agent")
          ?.created_at as string | undefined;

        const decision = evaluateNoReplyAlert({
          nowMs,
          lastInboundAt: lastIn ?? null,
          lastHumanReplyAt: lastAgentOut ?? null,
          alertCount: Number(c.no_reply_alert_count) || 0,
          lastAlertAt: (c.no_reply_last_alert_at as string | null) ?? null,
          thresholdMinutes: thresholdMin,
          maxAlerts,
        });

        if (!decision.shouldAlert || !decision.level) continue;

        const contactObj = c.contacts as unknown as {
          name?: string | null;
          phone_number?: string | null;
          username?: string | null;
        } | null;
        const contactLabel =
          contactObj?.name || contactObj?.phone_number || (contactObj?.username ? `@${contactObj.username}` : "Lead");

        let targetUserId: string | null = (c.assigned_to as string | null) ?? null;
        if (decision.level === "manager") {
          let managerId: string | null = null;
          if (targetUserId) {
            const { data: prof } = await db
              .from("user_profiles")
              .select("manager_user_id")
              .eq("user_id", targetUserId)
              .maybeSingle();
            managerId = (prof?.manager_user_id as string | null) ?? null;
          }
          if (!managerId) {
            const { data: adminMember } = await db
              .from("workspace_members")
              .select("user_id")
              .eq("workspace_id", ws.id)
              .in("access_profile", ["administrador", "gestor"])
              .limit(1)
              .maybeSingle();
            managerId = (adminMember?.user_id as string | null) ?? null;
          }
          targetUserId = managerId ?? targetUserId;
        }

        await notify(ws.id, {
          type: decision.level === "manager" ? "no_reply_escalated" : "no_reply_warning",
          title:
            decision.level === "manager"
              ? `Escalonamento: ${contactLabel} sem resposta há ${decision.elapsedMinutes} min`
              : `Sem resposta há ${decision.elapsedMinutes} min: ${contactLabel}`,
          body: `Conversa em atendimento humano aguardando retorno da equipe (alerta ${decision.nextAlertCount}/${maxAlerts}).`,
          link: `/app/inbox?conversation=${c.id}`,
          severity: decision.level === "manager" ? "critical" : "warning",
          userId: targetUserId,
        });

        await db
          .from("conversations")
          .update({
            no_reply_alert_count: decision.nextAlertCount,
            no_reply_last_alert_at: nowIso,
          })
          .eq("id", c.id)
          .eq("workspace_id", ws.id);

        alerted += 1;
      }
    }
  } catch (err) {
    console.warn("[no-reply-radar] erro na execução:", err);
  } finally {
    await db.rpc("release_lock", { lock_key: lockKey });
  }

  return { checked, alerted };
}
