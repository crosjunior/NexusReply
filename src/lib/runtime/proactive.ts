/**
 * Agentes proativos (P9): aquecimento, follow-up, reativação e pós-reunião.
 * Salvaguardas obrigatórias por padrão:
 * - Chave `proactive_agents` desligada por padrão.
 * - Modo simulação (`proactive_dry_run = true`) ligado por padrão (zero envio real).
 * - Allowlist (`proactive_enforce_allowlist = true`) obrigatória por padrão.
 * - Nunca envia para opt-out (`opted_out_at`), conversa humana/pausada, fora do horário
 *   permitido, acima do teto/hora ou acima de `max_attempts`. Idempotência via `dedupe_key`.
 */
import { admin } from "../supabase/admin";
import { decrypt } from "../crypto";
import { getFeatureConfig, isFeatureEnabled } from "../workspace/feature-keys";
import { isBotPaused, isContactOptedOut } from "./bot-control";
import { generateReply } from "./ai";
import { loadHistory, recordOutbound } from "./effects";
import { isEvolutionAccount, waSendText } from "./wa-send";
import type { ContactRow, ConversationRow, RunContext, WaAccountRow } from "./types";

export type ProactiveRuleType = "follow_up" | "reactivation" | "warmup" | "post_meeting";

export interface ProactiveRuleRow {
  id: string;
  workspace_id: string;
  agent_id: string | null;
  rule_type: ProactiveRuleType;
  name: string;
  trigger_hours: number;
  max_attempts: number;
  objective: string | null;
  template_name: string | null;
  is_active: boolean;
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

/**
 * Verifica se `now` está FORA da janela de silêncio (`quietStart`..`quietEnd`, ex.: 21:00..08:00)
 * no fuso `timeZone` (padrão America/Sao_Paulo).
 */
export function isWithinAllowedHours(
  now: Date,
  quietStart = "21:00",
  quietEnd = "08:00",
  timeZone = "America/Sao_Paulo",
): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timeZone || "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const h = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const curMin = (h === 24 ? 0 : h) * 60 + m;

  const qStart = parseHm(quietStart, 21 * 60);
  const qEnd = parseHm(quietEnd, 8 * 60);

  if (qStart === qEnd) return true;
  if (qStart > qEnd) {
    // Janela cruza meia-noite (ex.: 21:00 -> 08:00): silencioso se cur >= 21:00 OU cur < 08:00
    const isQuiet = curMin >= qStart || curMin < qEnd;
    return !isQuiet;
  }
  const isQuiet = curMin >= qStart && curMin < qEnd;
  return !isQuiet;
}

/** Chave determinística de idempotência para impedir disparo duplicado do mesmo passo. */
export function buildProactiveDedupeKey(ruleId: string, contactId: string, step: number): string {
  return `proactive:${ruleId}:${contactId}:step_${Math.max(1, Math.round(step))}`;
}

export interface ProactiveEligibilityInput {
  contact: { opted_out_at?: string | null; last_interaction_at?: string | null };
  conversation: { status: string; bot_paused_until?: string | null };
  attempts: number;
  maxAttempts: number;
  inAllowlist: boolean;
  enforceAllowlist: boolean;
  hourlyCount: number;
  maxPerHour: number;
  eligibleSince?: string | null;
  quietStart?: string;
  quietEnd?: string;
  timeZone?: string;
  now?: Date;
}

export interface ProactiveEligibilityResult {
  eligible: boolean;
  reason: string;
}

/** Avalia todas as salvaguardas obrigatórias antes de gerar ou disparar uma mensagem proativa. */
export function isEligibleForProactive(input: ProactiveEligibilityInput): ProactiveEligibilityResult {
  const now = input.now ?? new Date();

  if (isContactOptedOut(input.contact)) {
    return { eligible: false, reason: "opted_out" };
  }
  if (input.conversation.status !== "bot") {
    return { eligible: false, reason: "conversation_not_bot" };
  }
  if (isBotPaused(input.conversation, now)) {
    return { eligible: false, reason: "bot_paused" };
  }
  if (!isWithinAllowedHours(now, input.quietStart, input.quietEnd, input.timeZone)) {
    return { eligible: false, reason: "quiet_hours" };
  }
  if (input.enforceAllowlist && !input.inAllowlist) {
    return { eligible: false, reason: "not_in_allowlist" };
  }
  if (input.attempts >= Math.max(1, input.maxAttempts)) {
    return { eligible: false, reason: "max_attempts_reached" };
  }
  if (input.hourlyCount >= Math.max(1, input.maxPerHour)) {
    return { eligible: false, reason: "hourly_limit_reached" };
  }
  if (input.eligibleSince && input.contact.last_interaction_at) {
    const sinceMs = Date.parse(input.eligibleSince);
    const lastMs = Date.parse(input.contact.last_interaction_at);
    if (!Number.isNaN(sinceMs) && !Number.isNaN(lastMs) && lastMs > sinceMs) {
      return { eligible: false, reason: "contact_replied" };
    }
  }

  return { eligible: true, reason: "ok" };
}

function isMissingP9SchemaError(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "42703" || err.code === "PGRST204" || err.code === "PGRST205") return true;
  return /(proactive_rules|proactive_allowlist|proactive_dispatches)/i.test(err.message ?? "");
}

function normalizeHandle(raw: string | null | undefined): string {
  return (raw ?? "").trim().toLowerCase().replace(/\D+/g, "") || (raw ?? "").trim().toLowerCase();
}

export interface RunProactiveResult {
  workspacesChecked: number;
  dryRunCount: number;
  sentCount: number;
  skippedCount: number;
}

/**
 * Job isolado do worker para executar réguas proativas.
 * Com `proactive_agents` desligada, retorna imediatamente sem queries pesadas nem envios.
 * Em `dry_run = true` (padrão), grava simulação em `proactive_dispatches` SEM chamar `waSendText`.
 */
export async function runProactiveAgents(opts?: {
  now?: Date;
  sendTextFn?: (ctx: RunContext, text: string) => Promise<string | undefined>;
}): Promise<RunProactiveResult> {
  const db = admin();
  const lockKey = "job:proactive_agents";
  const { data: locked, error: lockErr } = await db.rpc("acquire_lock", {
    lock_key: lockKey,
    ttl_seconds: 55,
  });
  if (lockErr || !locked) {
    return { workspacesChecked: 0, dryRunCount: 0, sentCount: 0, skippedCount: 0 };
  }

  const now = opts?.now ?? new Date();
  const nowIso = now.toISOString();
  const oneHourAgoIso = new Date(now.getTime() - 3600_000).toISOString();
  const sendFn = opts?.sendTextFn ?? waSendText;

  let workspacesChecked = 0;
  let dryRunCount = 0;
  let sentCount = 0;
  let skippedCount = 0;

  try {
    const { data: workspaces } = await db.from("workspaces").select("id, timezone, settings").limit(500);

    for (const ws of workspaces ?? []) {
      const settings = (ws.settings as Record<string, unknown> | null) ?? null;
      if (!isFeatureEnabled(settings, "proactive_agents")) continue;

      workspacesChecked += 1;
      const cfg = getFeatureConfig(settings);
      const tz = (ws.timezone as string | null) || "America/Sao_Paulo";

      const rulesRes = await db
        .from("proactive_rules")
        .select("*")
        .eq("workspace_id", ws.id)
        .eq("is_active", true)
        .limit(30);

      if (rulesRes.error) {
        if (isMissingP9SchemaError(rulesRes.error)) continue;
        console.warn("[proactive] falha ao listar réguas:", rulesRes.error.message);
        continue;
      }

      const rules = (rulesRes.data ?? []) as ProactiveRuleRow[];
      if (rules.length === 0) continue;

      const [allowRes, hourlyRes] = await Promise.all([
        db.from("proactive_allowlist").select("contact_id, phone_or_handle").eq("workspace_id", ws.id),
        db
          .from("proactive_dispatches")
          .select("id", { count: "exact", head: true })
          .eq("workspace_id", ws.id)
          .eq("status", "sent")
          .gte("sent_at", oneHourAgoIso),
      ]);

      const allowContactIds = new Set<string>();
      const allowHandles = new Set<string>();
      for (const a of allowRes.data ?? []) {
        if (a.contact_id) allowContactIds.add(String(a.contact_id));
        if (a.phone_or_handle) allowHandles.add(normalizeHandle(String(a.phone_or_handle)));
      }
      let hourlyCount = hourlyRes.count ?? 0;

      for (const rule of rules) {
        try {
          const cutoffIso = new Date(now.getTime() - rule.trigger_hours * 3600_000).toISOString();

          // Seleciona conversas candidatas em modo bot (WhatsApp) elegíveis pelo tempo de inatividade
          const { data: convs } = await db
            .from("conversations")
            .select("id, workspace_id, contact_id, status, channel, last_message_at, bot_paused_until")
            .eq("workspace_id", ws.id)
            .eq("status", "bot")
            .eq("channel", "whatsapp")
            .lte("last_message_at", cutoffIso)
            .order("last_message_at", { ascending: true })
            .limit(25);

          for (const conv of convs ?? []) {
            const { data: contact } = await db
              .from("contacts")
              .select("*")
              .eq("id", conv.contact_id)
              .eq("workspace_id", ws.id)
              .maybeSingle<ContactRow>();
            if (!contact) continue;

            const { count: attemptsCount } = await db
              .from("proactive_dispatches")
              .select("id", { count: "exact", head: true })
              .eq("rule_id", rule.id)
              .eq("contact_id", contact.id)
              .in("status", ["sent", "dry_run"]);

            const attempts = attemptsCount ?? 0;
            const step = attempts + 1;
            const dedupeKey = buildProactiveDedupeKey(rule.id, contact.id, step);

            const inAllowlist =
              allowContactIds.has(contact.id) ||
              allowHandles.has(normalizeHandle(contact.phone_number)) ||
              allowHandles.has(normalizeHandle(contact.username));

            const check = isEligibleForProactive({
              contact,
              conversation: conv as ConversationRow,
              attempts,
              maxAttempts: rule.max_attempts,
              inAllowlist,
              enforceAllowlist: cfg.proactive_enforce_allowlist,
              hourlyCount,
              maxPerHour: cfg.proactive_max_per_hour,
              eligibleSince: conv.last_message_at,
              quietStart: cfg.proactive_quiet_start,
              quietEnd: cfg.proactive_quiet_end,
              timeZone: tz,
              now,
            });

            if (!check.eligible) {
              skippedCount += 1;
              continue;
            }

            // Verifica se já existe registro idempotente para este passo
            const { data: dup } = await db
              .from("proactive_dispatches")
              .select("id")
              .eq("dedupe_key", dedupeKey)
              .maybeSingle();
            if (dup?.id) continue;

            // Gera mensagem curta com base no objetivo da régua e histórico
            const history = (await loadHistory(conv.id)).slice(-6);
            const fallbackMsg = `Olá${contact.name ? `, ${contact.name}` : ""}! Passando para saber se podemos ajudar com o próximo passo.`;
            let text = fallbackMsg;
            try {
              const generated = await generateReply({
                systemPrompt: [
                  `Você é um agente comercial proativo executando a régua "${rule.name}" (${rule.rule_type}).`,
                  `Objetivo: ${rule.objective || "Retomar contato de forma cordial e objetiva em 1 parágrafo curto."}`,
                  "Responda em pt-BR, máximo 2 frases curtas, sem mencionar automação.",
                ].join("\n"),
                history: history.length > 0 ? history : [{ role: "user", content: "Inicie o contato cordial." }],
                channel: "whatsapp",
                workspaceId: ws.id,
                source: "proactive_agent",
              });
              if (generated?.trim()) text = generated.trim().slice(0, 800);
            } catch {
              text = fallbackMsg;
            }

            // MODO SIMULAÇÃO (dry-run = true por padrão): grava relatório SEM enviar nada!
            if (cfg.proactive_dry_run) {
              await db.from("proactive_dispatches").insert({
                workspace_id: ws.id,
                rule_id: rule.id,
                contact_id: contact.id,
                conversation_id: conv.id,
                dedupe_key: dedupeKey,
                status: "dry_run",
                message_text: text,
                scheduled_for: nowIso,
              });
              dryRunCount += 1;
              continue;
            }

            if (!contact.wa_account_id) {
              skippedCount += 1;
              continue;
            }

            const { data: waAccount } = await db
              .from("whatsapp_accounts")
              .select("*")
              .eq("id", contact.wa_account_id)
              .eq("status", "active")
              .maybeSingle<WaAccountRow>();
            if (!waAccount) {
              skippedCount += 1;
              continue;
            }

            // Janela de 24h: Cloud API oficial fora da janela exige template aprovado
            const isCloud = !isEvolutionAccount(waAccount);
            const windowOpen = contact.window_expires_at ? Date.parse(contact.window_expires_at) > now.getTime() : false;
            if (isCloud && !windowOpen && !rule.template_name) {
              await db.from("proactive_dispatches").insert({
                workspace_id: ws.id,
                rule_id: rule.id,
                contact_id: contact.id,
                conversation_id: conv.id,
                dedupe_key: dedupeKey,
                status: "skipped",
                message_text: text,
                scheduled_for: nowIso,
                error: "Fora da janela de 24h na API oficial sem modelo aprovado configurado.",
              });
              skippedCount += 1;
              continue;
            }

            const ctx: RunContext = {
              channel: "whatsapp",
              account: waAccount,
              token: decrypt(waAccount.access_token_enc),
              contact,
              conversation: conv as ConversationRow,
            };

            try {
              const mid = await sendFn(ctx, text);
              await recordOutbound(ctx, { mid, text, kind: "text", source: "bot" });
              await db.from("proactive_dispatches").insert({
                workspace_id: ws.id,
                rule_id: rule.id,
                contact_id: contact.id,
                conversation_id: conv.id,
                dedupe_key: dedupeKey,
                status: "sent",
                message_text: text,
                scheduled_for: nowIso,
                sent_at: nowIso,
              });
              hourlyCount += 1;
              sentCount += 1;
            } catch (sendErr) {
              await db.from("proactive_dispatches").insert({
                workspace_id: ws.id,
                rule_id: rule.id,
                contact_id: contact.id,
                conversation_id: conv.id,
                dedupe_key: dedupeKey,
                status: "failed",
                message_text: text,
                scheduled_for: nowIso,
                error: sendErr instanceof Error ? sendErr.message.slice(0, 300) : String(sendErr),
              });
            }
          }
        } catch (ruleErr) {
          console.warn("[proactive] erro isolado na régua:", rule.id, ruleErr);
        }
      }
    }
  } catch (err) {
    console.warn("[proactive] erro isolado na execução:", err);
  } finally {
    await db.rpc("release_lock", { lock_key: lockKey });
  }

  return { workspacesChecked, dryRunCount, sentCount, skippedCount };
}
