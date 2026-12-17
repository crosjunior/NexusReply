import "server-only";
import { admin } from "../supabase/admin";
import { decrypt } from "../crypto";
import { getFeatureConfig, isFeatureEnabled } from "../workspace/feature-keys";
import { isContactOptedOut, matchesOptOutPhrase } from "../runtime/bot-control";
import { waSendText } from "../runtime/wa-send";
import type { ContactRow, ConversationRow, RunContext, WaAccountRow } from "../runtime/types";
import {
  buildReminderDedupeKey,
  DEFAULT_REMINDER_SETTINGS,
  DEFAULT_REMINDER_STEPS,
  isWithinReminderAllowedHours,
  normalizeReminderSteps,
  pickDueReminderStep,
  renderReminderMessage,
  selectMatchingReminderRule,
  type ReminderRule,
  type ReminderSettings,
} from "./reminder-config";

function isMissingReminderSchemaError(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "42703" || err.code === "PGRST204" || err.code === "PGRST205") return true;
  return /(appointment_reminder_settings|appointment_reminder_rules|appointment_reminder_dispatches|reminder_2h_sent_at|\barea\b)/i.test(
    err.message ?? "",
  );
}

interface AppointmentCandidate {
  id: string;
  workspace_id: string;
  contact_id: string | null;
  deal_id?: string | null;
  area?: string | null;
  title: string;
  start_time: string;
  meeting_url: string | null;
  reminder_24h_sent_at?: string | null;
  reminder_2h_sent_at?: string | null;
  reminder_1h_sent_at?: string | null;
}

interface WorkspaceReminderBundle {
  wsSettings: Record<string, unknown> | null;
  settings: ReminderSettings;
  rules: ReminderRule[];
  schemaReady: boolean;
}

async function loadWorkspaceReminderBundle(
  db: ReturnType<typeof admin>,
  wsId: string,
): Promise<WorkspaceReminderBundle> {
  const [wsRes, setRes, rulesRes] = await Promise.all([
    db.from("workspaces").select("timezone, settings").eq("id", wsId).maybeSingle(),
    db.from("appointment_reminder_settings").select("*").eq("workspace_id", wsId).maybeSingle(),
    db
      .from("appointment_reminder_rules")
      .select("*")
      .eq("workspace_id", wsId)
      .eq("is_active", true)
      .order("priority", { ascending: true })
      .limit(50),
  ]);

  const wsSettings = (wsRes.data?.settings as Record<string, unknown> | null) ?? null;
  const wsTz = (wsRes.data?.timezone as string | null) || "America/Sao_Paulo";
  const schemaReady = !isMissingReminderSchemaError(setRes.error) && !isMissingReminderSchemaError(rulesRes.error);

  const row = setRes.data as Partial<ReminderSettings> | null;
  const settings: ReminderSettings = {
    workspace_id: wsId,
    enabled: row?.enabled ?? true,
    quiet_hours_enabled: row?.quiet_hours_enabled ?? DEFAULT_REMINDER_SETTINGS.quiet_hours_enabled,
    quiet_start: row?.quiet_start ?? DEFAULT_REMINDER_SETTINGS.quiet_start,
    quiet_end: row?.quiet_end ?? DEFAULT_REMINDER_SETTINGS.quiet_end,
    timezone: row?.timezone ?? wsTz,
    max_reminders_per_appointment:
      row?.max_reminders_per_appointment ?? DEFAULT_REMINDER_SETTINGS.max_reminders_per_appointment,
    min_interval_minutes_per_contact:
      row?.min_interval_minutes_per_contact ?? DEFAULT_REMINDER_SETTINGS.min_interval_minutes_per_contact,
    respect_optout: row?.respect_optout ?? DEFAULT_REMINDER_SETTINGS.respect_optout,
    append_optout_footer: row?.append_optout_footer ?? DEFAULT_REMINDER_SETTINGS.append_optout_footer,
    optout_footer_text: row?.optout_footer_text ?? DEFAULT_REMINDER_SETTINGS.optout_footer_text,
  };

  const rules: ReminderRule[] = (rulesRes.data ?? []).map((r) => ({
    ...(r as ReminderRule),
    steps: normalizeReminderSteps((r as { steps?: unknown }).steps),
  }));

  return { wsSettings, settings, rules, schemaReady };
}

function buildDefaultFallbackRule(wsId: string, settings: ReminderSettings): ReminderRule {
  return {
    id: `default:${wsId}`,
    workspace_id: wsId,
    name: "Padrão (24h e 2h antes)",
    is_active: true,
    priority: 999,
    scope_type: "all",
    pipeline_stage_ids: [],
    exclude_closed_deals: true,
    contact_tags: [],
    contact_lead_statuses: [],
    service_areas: [],
    steps: DEFAULT_REMINDER_STEPS.map((s) => ({ ...s })),
    max_sends_per_appointment: settings.max_reminders_per_appointment,
    respect_optout: settings.respect_optout,
    append_optout_footer: settings.append_optout_footer,
  };
}

/**
 * Verifica se o contato pediu para sair recentemente mesmo se a flag `optout_lgpd`
 * global estiver desligada, e grava `opted_out_at` preventivamente.
 */
async function checkContactOptedOutWithFallback(
  db: ReturnType<typeof admin>,
  wsId: string,
  contact: ContactRow & { consent_whatsapp?: boolean | null },
  conversationId: string,
  wsSettings: Record<string, unknown> | null,
): Promise<boolean> {
  if (isContactOptedOut(contact)) return true;
  if (contact.consent_whatsapp === false) return true;

  const { data: lastIn } = await db
    .from("messages")
    .select("text")
    .eq("conversation_id", conversationId)
    .eq("direction", "in")
    .order("created_at", { ascending: false })
    .limit(3);

  const keywords = getFeatureConfig(wsSettings).optout_keywords;
  const askedOut = (lastIn ?? []).some((m) => matchesOptOutPhrase(String(m.text ?? ""), keywords));
  if (askedOut) {
    const nowIso = new Date().toISOString();
    await db
      .from("contacts")
      .update({ opted_out_at: nowIso, consent_whatsapp: false, consent_updated_at: nowIso })
      .eq("id", contact.id)
      .eq("workspace_id", wsId)
      .then(() => undefined, () => undefined);
    return true;
  }

  return false;
}

/**
 * Job isolado do worker para enviar lembretes configuráveis (padrão 24h e 2h antes).
 * Garantias:
 * - Chave mestra global + regras por escopo (toda empresa / etapa do funil / categoria do contato);
 * - Máximo de 1 regra por agendamento (sem sobreposição);
 * - Horário de silêncio, limite por agendamento e cooldown mínimo por contato;
 * - Opt-out LGPD + detecção de pedido de saída ("SAIR", "PARAR", etc.);
 * - Claim atômico no banco (`dedupe_key` único) ANTES do envio + deduplicação de horários duplicados.
 */
export async function runAppointmentReminders(opts?: {
  now?: Date;
  sendTextFn?: (ctx: RunContext, text: string) => Promise<string | undefined>;
}): Promise<{ checked: number; sent: number; skipped: number }> {
  const db = admin();
  const lockKey = "job:appointment_reminders";
  const { data: locked, error: lockErr } = await db.rpc("acquire_lock", {
    lock_key: lockKey,
    ttl_seconds: 55,
  });
  if (lockErr || !locked) return { checked: 0, sent: 0, skipped: 0 };

  const now = opts?.now ?? new Date();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  const horizonIso = new Date(nowMs + 73 * 3600_000).toISOString();
  const sendFn = opts?.sendTextFn ?? waSendText;

  let checked = 0;
  let sent = 0;
  let skipped = 0;

  try {
    let appts: AppointmentCandidate[] = [];
    const extRes = await db
      .from("appointments")
      .select(
        "id, workspace_id, contact_id, deal_id, area, title, start_time, meeting_url, reminder_24h_sent_at, reminder_2h_sent_at, reminder_1h_sent_at",
      )
      .eq("status", "scheduled")
      .gt("start_time", nowIso)
      .lte("start_time", horizonIso)
      .order("start_time", { ascending: true })
      .limit(120);

    if (extRes.error && isMissingReminderSchemaError(extRes.error)) {
      const legacyRes = await db
        .from("appointments")
        .select("id, workspace_id, contact_id, title, start_time, meeting_url, reminder_24h_sent_at, reminder_1h_sent_at")
        .eq("status", "scheduled")
        .gt("start_time", nowIso)
        .lte("start_time", horizonIso)
        .order("start_time", { ascending: true })
        .limit(120);
      if (legacyRes.error || !legacyRes.data?.length) return { checked: 0, sent: 0, skipped: 0 };
      appts = legacyRes.data as AppointmentCandidate[];
    } else if (extRes.error || !extRes.data?.length) {
      return { checked: 0, sent: 0, skipped: 0 };
    } else {
      appts = extRes.data as AppointmentCandidate[];
    }

    const wsCache = new Map<string, WorkspaceReminderBundle>();
    // Evita enviar 2 lembretes no mesmo tick caso existam 2 linhas duplicadas para o mesmo contato+horário
    const sentInTickSlotKey = new Set<string>();
    const sentInTickContact = new Set<string>();

    for (const a of appts) {
      checked += 1;
      const wsId = String(a.workspace_id);
      if (!a.contact_id) continue;

      let bundle = wsCache.get(wsId);
      if (!bundle) {
        bundle = await loadWorkspaceReminderBundle(db, wsId);
        wsCache.set(wsId, bundle);
      }

      // Se migration 0052 existe, respeita switch mestre da aba Lembretes de Agendamento;
      // se o workspace ainda não configurou regras personalizadas e calendar_integration está desligada, mantém opt-in seguro.
      if (!bundle.settings.enabled) {
        skipped += 1;
        continue;
      }
      if (bundle.rules.length === 0 && !isFeatureEnabled(bundle.wsSettings, "calendar_integration")) {
        skipped += 1;
        continue;
      }

      if (!isWithinReminderAllowedHours(now, bundle.settings)) {
        skipped += 1;
        continue;
      }

      const diffHours = (Date.parse(String(a.start_time)) - nowMs) / 3600_000;
      if (!Number.isFinite(diffHours) || diffHours <= 0.08) continue;

      // Impede múltiplos envios ao mesmo contato dentro do mesmo tick
      const contactTickKey = `${wsId}:${a.contact_id}`;
      const slotMinuteKey = `${contactTickKey}:${Math.floor(Date.parse(String(a.start_time)) / 60_000)}`;
      if (sentInTickSlotKey.has(slotMinuteKey) || sentInTickContact.has(contactTickKey)) {
        skipped += 1;
        continue;
      }

      const { data: contact } = await db
        .from("contacts")
        .select("*")
        .eq("id", a.contact_id)
        .eq("workspace_id", wsId)
        .maybeSingle<ContactRow & { tags?: string[] | null; lead_status?: string | null; consent_whatsapp?: boolean | null }>();
      if (!contact || !contact.wa_account_id) continue;

      const { data: conv } = await db
        .from("conversations")
        .select("id, workspace_id, contact_id, status")
        .eq("contact_id", contact.id)
        .maybeSingle<ConversationRow>();
      if (!conv) continue;

      // Contexto de funil (etapa + se o negócio já foi ganho/perdido)
      let dealStageId: string | null = null;
      let dealStatus: string | null = null;
      let dealIsClosed = false;
      try {
        const dealQuery = a.deal_id
          ? db
              .from("deals")
              .select("id, stage_id, status, pipeline_stages(is_won, is_lost)")
              .eq("id", a.deal_id)
              .eq("workspace_id", wsId)
              .maybeSingle()
          : db
              .from("deals")
              .select("id, stage_id, status, pipeline_stages(is_won, is_lost)")
              .eq("contact_id", contact.id)
              .eq("workspace_id", wsId)
              .is("deleted_at", null)
              .order("updated_at", { ascending: false })
              .limit(1)
              .maybeSingle();
        const { data: deal } = await dealQuery;
        if (deal) {
          dealStageId = (deal.stage_id as string | null) ?? null;
          dealStatus = (deal.status as string | null) ?? null;
          const stageJoin = deal.pipeline_stages as { is_won?: boolean; is_lost?: boolean } | null | undefined;
          dealIsClosed = Boolean(stageJoin?.is_won || stageJoin?.is_lost || dealStatus === "won" || dealStatus === "lost");
        }
      } catch {
        // segue sem bloquear por schema antigo
      }

      // Seleciona exatamente 1 regra (ou fallback padrão 24h/2h se não houver nenhuma regra criada ainda)
      const activeRule =
        bundle.rules.length > 0
          ? selectMatchingReminderRule(bundle.rules, {
              dealStageId,
              dealStatus,
              dealIsClosed,
              contactTags: contact.tags ?? [],
              contactLeadStatus: contact.lead_status ?? null,
              serviceArea: a.area ?? "commercial",
            })
          : buildDefaultFallbackRule(wsId, bundle.settings);

      if (!activeRule) {
        skipped += 1;
        continue;
      }

      const mustRespectOptout = bundle.settings.respect_optout || activeRule.respect_optout;
      if (mustRespectOptout) {
        const optedOut = await checkContactOptedOutWithFallback(db, wsId, contact, conv.id, bundle.wsSettings);
        if (optedOut) {
          skipped += 1;
          continue;
        }
      }

      // Carrega passos já enviados (tabela de dispatches + colunas legadas em appointments)
      const sentStepKeys = new Set<string>();
      let sentCountForAppt = 0;

      if (a.reminder_24h_sent_at) {
        sentStepKeys.add("24h");
        sentCountForAppt += 1;
      }
      if (a.reminder_2h_sent_at) {
        sentStepKeys.add("2h");
        sentCountForAppt += 1;
      }
      if (a.reminder_1h_sent_at) {
        sentStepKeys.add("1h");
        sentStepKeys.add("2h");
        sentCountForAppt += 1;
      }

      if (bundle.schemaReady) {
        const { data: existingDispatches } = await db
          .from("appointment_reminder_dispatches")
          .select("step_key, status")
          .eq("appointment_id", a.id)
          .in("status", ["sent", "claiming"]);

        let dispatchSent = 0;
        for (const d of existingDispatches ?? []) {
          const sk = String(d.step_key ?? "").toLowerCase();
          if (sk) sentStepKeys.add(sk);
          if (d.status === "sent") dispatchSent += 1;
        }
        sentCountForAppt = Math.max(sentCountForAppt, dispatchSent);
      }

      const maxPerAppt = Math.min(
        bundle.settings.max_reminders_per_appointment,
        activeRule.max_sends_per_appointment || bundle.settings.max_reminders_per_appointment,
      );
      if (sentCountForAppt >= maxPerAppt) {
        skipped += 1;
        continue;
      }

      const dueStep = pickDueReminderStep(activeRule.steps, diffHours, sentStepKeys);
      if (!dueStep) continue;

      // Cooldown mínimo por contato (evita rajada de lembretes seguidos mesmo entre reuniões diferentes)
      if (bundle.schemaReady && bundle.settings.min_interval_minutes_per_contact > 0) {
        const cooldownSince = new Date(
          nowMs - bundle.settings.min_interval_minutes_per_contact * 60_000,
        ).toISOString();
        const { data: recentForContact } = await db
          .from("appointment_reminder_dispatches")
          .select("id")
          .eq("workspace_id", wsId)
          .eq("contact_id", contact.id)
          .eq("status", "sent")
          .gte("sent_at", cooldownSince)
          .limit(1);
        if (recentForContact && recentForContact.length > 0) {
          skipped += 1;
          continue;
        }
      }

      // Deduplicação contra linhas duplicadas em `appointments` para o mesmo contato e mesmo horário
      if (bundle.schemaReady) {
        const startMs = Date.parse(String(a.start_time));
        const dupWinStart = new Date(startMs - 15 * 60_000).toISOString();
        const dupWinEnd = new Date(startMs + 15 * 60_000).toISOString();
        const { data: siblingAppts } = await db
          .from("appointments")
          .select("id")
          .eq("workspace_id", wsId)
          .eq("contact_id", contact.id)
          .eq("status", "scheduled")
          .neq("id", a.id)
          .gte("start_time", dupWinStart)
          .lte("start_time", dupWinEnd)
          .limit(10);

        if (siblingAppts && siblingAppts.length > 0) {
          const siblingIds = siblingAppts.map((s) => String(s.id));
          const { data: siblingDispatches } = await db
            .from("appointment_reminder_dispatches")
            .select("id")
            .in("appointment_id", siblingIds)
            .eq("step_key", dueStep.key)
            .in("status", ["sent", "claiming"])
            .limit(1);
          if (siblingDispatches && siblingDispatches.length > 0) {
            skipped += 1;
            continue;
          }
        }
      }

      const { data: waAccount } = await db
        .from("whatsapp_accounts")
        .select("*")
        .eq("id", contact.wa_account_id)
        .eq("status", "active")
        .maybeSingle<WaAccountRow>();
      if (!waAccount) continue;

      const text = renderReminderMessage(
        dueStep.template,
        {
          contactName: contact.name,
          title: a.title,
          startTimeIso: a.start_time,
          meetingUrl: a.meeting_url,
          timezone: bundle.settings.timezone,
        },
        {
          appendFooter: bundle.settings.append_optout_footer && activeRule.append_optout_footer,
          footerText: bundle.settings.optout_footer_text,
        },
      );

      const dedupeKey = buildReminderDedupeKey(a.id, dueStep.key);
      let dispatchId: string | null = null;

      // CLAIM ATÔMICO ANTES DO ENVIO: impossibilita disparo duplicado mesmo sob concorrência
      if (bundle.schemaReady) {
        const claimRes = await db
          .from("appointment_reminder_dispatches")
          .insert({
            workspace_id: wsId,
            appointment_id: a.id,
            rule_id: activeRule.id.startsWith("default:") ? null : activeRule.id,
            contact_id: contact.id,
            step_key: dueStep.key,
            dedupe_key: dedupeKey,
            status: "claiming",
            message_text: text,
          })
          .select("id")
          .single();

        if (claimRes.error || !claimRes.data) {
          // Violação de unicidade (23505) ou falha de claim: nunca envia sem trava!
          skipped += 1;
          continue;
        }
        dispatchId = String(claimRes.data.id);
      } else {
        // Fallback seguro sem migration 0052: grava timestamp ANTES de enviar usando condição `is null`
        const legacyCol = dueStep.hours_before >= 12 ? "reminder_24h_sent_at" : "reminder_1h_sent_at";
        const claimLegacy = await db
          .from("appointments")
          .update({ [legacyCol]: nowIso })
          .eq("id", a.id)
          .eq("workspace_id", wsId)
          .is(legacyCol, null)
          .select("id");
        if (claimLegacy.error || !claimLegacy.data?.length) {
          skipped += 1;
          continue;
        }
      }

      const ctx: RunContext = {
        channel: "whatsapp",
        account: waAccount,
        token: decrypt(waAccount.access_token_enc),
        contact,
        conversation: conv,
      };

      try {
        const mid = await sendFn(ctx, text);
        await db.from("messages").insert({
          workspace_id: wsId,
          conversation_id: conv.id,
          direction: "out",
          source: "bot",
          mid: mid ?? null,
          kind: "text",
          text,
        });

        if (dispatchId) {
          await db
            .from("appointment_reminder_dispatches")
            .update({ status: "sent", wa_mid: mid ?? null, sent_at: nowIso })
            .eq("id", dispatchId);
        }

        // Atualiza colunas auxiliares em appointments (best-effort)
        const apptPatch: Record<string, string> = {};
        if (dueStep.hours_before >= 12) {
          apptPatch.reminder_24h_sent_at = nowIso;
        } else {
          apptPatch.reminder_2h_sent_at = nowIso;
          apptPatch.reminder_1h_sent_at = nowIso;
        }
        const updRes = await db
          .from("appointments")
          .update(apptPatch)
          .eq("id", a.id)
          .eq("workspace_id", wsId);
        if (updRes.error && isMissingReminderSchemaError(updRes.error)) {
          delete apptPatch.reminder_2h_sent_at;
          if (Object.keys(apptPatch).length > 0) {
            await db.from("appointments").update(apptPatch).eq("id", a.id).eq("workspace_id", wsId);
          }
        }

        sentInTickSlotKey.add(slotMinuteKey);
        sentInTickContact.add(contactTickKey);
        sent += 1;
      } catch (sendErr) {
        const errMsg = sendErr instanceof Error ? sendErr.message.slice(0, 300) : String(sendErr);
        console.warn("[calendar/reminders] falha ao enviar lembrete:", a.id, errMsg);
        if (dispatchId) {
          await db
            .from("appointment_reminder_dispatches")
            .update({ status: "failed", error: errMsg })
            .eq("id", dispatchId);
        }
      }
    }
  } catch (err) {
    console.warn("[calendar/reminders] erro isolado:", err);
  } finally {
    await db.rpc("release_lock", { lock_key: lockKey });
  }

  return { checked, sent, skipped };
}
