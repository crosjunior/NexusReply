"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import {
  DEFAULT_REMINDER_SETTINGS,
  normalizeReminderSteps,
  type ReminderDispatchRow,
  type ReminderRule,
  type ReminderScopeType,
  type ReminderSettings,
  type ReminderStep,
} from "@/lib/calendar/reminder-config";

export interface ReminderPipelineStageOption {
  id: string;
  name: string;
  pipelineName: string;
  isWon: boolean;
  isLost: boolean;
}

export interface ReminderDispatchView extends ReminderDispatchRow {
  appointment_title?: string | null;
  appointment_start?: string | null;
  contact_name?: string | null;
}

export interface ReminderAdminData {
  settings: ReminderSettings;
  rules: ReminderRule[];
  dispatches: ReminderDispatchView[];
  pipelineStages: ReminderPipelineStageOption[];
  availableTags: string[];
  availableLeadStatuses: string[];
  schemaReady: boolean;
}

const SettingsSchema = z.object({
  enabled: z.boolean(),
  quiet_hours_enabled: z.boolean(),
  quiet_start: z.string().regex(/^\d{2}:\d{2}$/),
  quiet_end: z.string().regex(/^\d{2}:\d{2}$/),
  timezone: z.string().trim().min(3).max(60).default("America/Sao_Paulo"),
  max_reminders_per_appointment: z.number().int().min(1).max(10),
  min_interval_minutes_per_contact: z.number().int().min(0).max(10080),
  respect_optout: z.boolean(),
  append_optout_footer: z.boolean(),
  optout_footer_text: z.string().trim().max(200),
});

const StepSchema = z.object({
  key: z.string().trim().min(1).max(32),
  label: z.string().trim().min(1).max(60),
  hours_before: z.number().positive().max(336),
  enabled: z.boolean(),
  template: z.string().trim().min(5).max(1200),
});

const RuleSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(100),
  is_active: z.boolean(),
  priority: z.number().int().min(1).max(999).default(100),
  scope_type: z.enum(["all", "pipeline_stage", "contact_category"]),
  pipeline_stage_ids: z.array(z.string().trim().min(1)).default([]),
  exclude_closed_deals: z.boolean().default(true),
  contact_tags: z.array(z.string().trim().min(1)).default([]),
  contact_lead_statuses: z.array(z.string().trim().min(1)).default([]),
  service_areas: z.array(z.enum(["commercial", "relationship", "public"])).default([]),
  steps: z.array(StepSchema).min(1).max(6),
  max_sends_per_appointment: z.number().int().min(1).max(10).default(2),
  respect_optout: z.boolean().default(true),
  append_optout_footer: z.boolean().default(true),
});

function isMissingSchema(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "42703" || err.code === "PGRST204" || err.code === "PGRST205") return true;
  return /(appointment_reminder_settings|appointment_reminder_rules|appointment_reminder_dispatches)/i.test(
    err.message ?? "",
  );
}

export async function loadReminderAdminDataAction(): Promise<ActionResult<ReminderAdminData>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "automations", "R");
    const db = admin();

    const [wsRes, setRes, rulesRes, dispRes, pipesRes, contactsRes] = await Promise.all([
      db.from("workspaces").select("timezone").eq("id", ctx.workspaceId).maybeSingle(),
      db.from("appointment_reminder_settings").select("*").eq("workspace_id", ctx.workspaceId).maybeSingle(),
      db
        .from("appointment_reminder_rules")
        .select("*")
        .eq("workspace_id", ctx.workspaceId)
        .order("priority", { ascending: true })
        .order("created_at", { ascending: false }),
      db
        .from("appointment_reminder_dispatches")
        .select("*, appointments(title, start_time), contacts(name, phone_number)")
        .eq("workspace_id", ctx.workspaceId)
        .order("created_at", { ascending: false })
        .limit(40),
      db
        .from("pipelines")
        .select("id, name, pipeline_stages(id, name, position, is_won, is_lost)")
        .eq("workspace_id", ctx.workspaceId)
        .order("created_at", { ascending: true }),
      db
        .from("contacts")
        .select("tags, lead_status")
        .eq("workspace_id", ctx.workspaceId)
        .limit(400),
    ]);

    const schemaReady = !isMissingSchema(setRes.error) && !isMissingSchema(rulesRes.error) && !isMissingSchema(dispRes.error);
    const wsTz = (wsRes.data?.timezone as string | null) || "America/Sao_Paulo";
    const row = (setRes.data as Partial<ReminderSettings> | null) ?? null;

    const settings: ReminderSettings = {
      workspace_id: ctx.workspaceId,
      enabled: row?.enabled ?? DEFAULT_REMINDER_SETTINGS.enabled,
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

    const rules: ReminderRule[] = schemaReady
      ? (rulesRes.data ?? []).map((r) => ({
          ...(r as ReminderRule),
          steps: normalizeReminderSteps((r as { steps?: unknown }).steps),
        }))
      : [];

    const dispatches: ReminderDispatchView[] = schemaReady
      ? (dispRes.data ?? []).map((d) => {
          const joined = d as ReminderDispatchRow & {
            appointments?: { title?: string | null; start_time?: string | null } | null;
            contacts?: { name?: string | null; phone_number?: string | null } | null;
          };
          return {
            id: joined.id,
            workspace_id: joined.workspace_id,
            appointment_id: joined.appointment_id,
            rule_id: joined.rule_id,
            contact_id: joined.contact_id,
            step_key: joined.step_key,
            dedupe_key: joined.dedupe_key,
            status: joined.status,
            skip_reason: joined.skip_reason,
            message_text: joined.message_text,
            wa_mid: joined.wa_mid,
            error: joined.error,
            sent_at: joined.sent_at,
            created_at: joined.created_at,
            appointment_title: joined.appointments?.title ?? null,
            appointment_start: joined.appointments?.start_time ?? null,
            contact_name: joined.contacts?.name || joined.contacts?.phone_number || null,
          };
        })
      : [];

    const pipelineStages: ReminderPipelineStageOption[] = [];
    for (const p of (pipesRes.data ?? []) as Array<{
      id: string;
      name: string;
      pipeline_stages?: Array<{ id: string; name: string; position?: number | null; is_won?: boolean; is_lost?: boolean }>;
    }>) {
      const stages = [...(p.pipeline_stages ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
      for (const s of stages) {
        pipelineStages.push({
          id: s.id,
          name: s.name,
          pipelineName: p.name,
          isWon: Boolean(s.is_won),
          isLost: Boolean(s.is_lost),
        });
      }
    }

    const tagSet = new Set<string>();
    const statusSet = new Set<string>();
    for (const c of (contactsRes.data ?? []) as Array<{ tags?: string[] | null; lead_status?: string | null }>) {
      for (const t of c.tags ?? []) {
        const clean = String(t ?? "").trim();
        if (clean) tagSet.add(clean);
      }
      if (c.lead_status && String(c.lead_status).trim()) {
        statusSet.add(String(c.lead_status).trim());
      }
    }

    return {
      ok: true,
      data: {
        settings,
        rules,
        dispatches,
        pipelineStages,
        availableTags: Array.from(tagSet).sort((a, b) => a.localeCompare(b, "pt-BR")),
        availableLeadStatuses: Array.from(statusSet).sort((a, b) => a.localeCompare(b, "pt-BR")),
        schemaReady,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function saveReminderSettingsAction(
  input: ReminderSettings,
): Promise<ActionResult<ReminderSettings>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "automations", "U");
    const parsed = SettingsSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Configurações de lembrete inválidas." };
    }

    const db = admin();
    const payload = {
      workspace_id: ctx.workspaceId,
      ...parsed.data,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await db
      .from("appointment_reminder_settings")
      .upsert(payload, { onConflict: "workspace_id" })
      .select("*")
      .single<ReminderSettings>();
    if (error) {
      if (isMissingSchema(error)) {
        return {
          ok: false,
          error: "Aplique a migration 0052 no Supabase antes de salvar as configurações de lembretes.",
        };
      }
      throw error;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "appointment_reminder_settings",
      entityId: ctx.workspaceId,
      summary: `Lembretes globais ${data.enabled ? "ativados" : "desativados"} (silêncio ${data.quiet_start}-${data.quiet_end}, máx ${data.max_reminders_per_appointment}/reunião)`,
    });

    revalidatePath("/app/automations");
    revalidatePath("/app/calendar");
    return { ok: true, data };
  } catch (err) {
    return fail(err);
  }
}

export async function saveReminderRuleAction(input: {
  id?: string;
  name: string;
  is_active: boolean;
  priority?: number;
  scope_type: ReminderScopeType;
  pipeline_stage_ids?: string[];
  exclude_closed_deals?: boolean;
  contact_tags?: string[];
  contact_lead_statuses?: string[];
  service_areas?: Array<"commercial" | "relationship" | "public">;
  steps: ReminderStep[];
  max_sends_per_appointment?: number;
  respect_optout?: boolean;
  append_optout_footer?: boolean;
}): Promise<ActionResult<ReminderRule>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "automations", input.id ? "U" : "C");

    const parsed = RuleSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Regra de lembrete inválida." };
    }

    if (parsed.data.scope_type === "pipeline_stage" && parsed.data.pipeline_stage_ids.length === 0) {
      return { ok: false, error: "Selecione ao menos uma etapa do funil para esta regra." };
    }
    if (
      parsed.data.scope_type === "contact_category" &&
      parsed.data.contact_tags.length === 0 &&
      parsed.data.contact_lead_statuses.length === 0
    ) {
      return { ok: false, error: "Informe ao menos uma tag/categoria ou status de lead." };
    }

    const cleanSteps = normalizeReminderSteps(parsed.data.steps);
    const payload = {
      workspace_id: ctx.workspaceId,
      name: parsed.data.name,
      is_active: parsed.data.is_active,
      priority: parsed.data.priority,
      scope_type: parsed.data.scope_type,
      pipeline_stage_ids: parsed.data.scope_type === "pipeline_stage" ? parsed.data.pipeline_stage_ids : [],
      exclude_closed_deals: parsed.data.exclude_closed_deals,
      contact_tags: parsed.data.scope_type === "contact_category" ? parsed.data.contact_tags : [],
      contact_lead_statuses: parsed.data.scope_type === "contact_category" ? parsed.data.contact_lead_statuses : [],
      service_areas: parsed.data.service_areas,
      steps: cleanSteps,
      max_sends_per_appointment: parsed.data.max_sends_per_appointment,
      respect_optout: parsed.data.respect_optout,
      append_optout_footer: parsed.data.append_optout_footer,
      updated_at: new Date().toISOString(),
    };

    const db = admin();
    const res = parsed.data.id
      ? await db
          .from("appointment_reminder_rules")
          .update(payload)
          .eq("id", parsed.data.id)
          .eq("workspace_id", ctx.workspaceId)
          .select("*")
          .single<ReminderRule>()
      : await db
          .from("appointment_reminder_rules")
          .insert(payload)
          .select("*")
          .single<ReminderRule>();

    if (res.error) {
      if (isMissingSchema(res.error)) {
        return {
          ok: false,
          error: "Aplique a migration 0052 no Supabase antes de salvar regras de lembretes.",
        };
      }
      throw res.error;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: parsed.data.id ? "update" : "create",
      entity: "appointment_reminder_rule",
      entityId: res.data.id,
      summary: `Regra de lembrete "${res.data.name}" (${res.data.scope_type}) salva`,
    });

    revalidatePath("/app/automations");
    return { ok: true, data: { ...res.data, steps: normalizeReminderSteps(res.data.steps) } };
  } catch (err) {
    return fail(err);
  }
}

export async function toggleReminderRuleAction(id: string, isActive: boolean): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "automations", "U");
    const { error } = await admin()
      .from("appointment_reminder_rules")
      .update({ is_active: Boolean(isActive), updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId);
    if (error) throw error;
    revalidatePath("/app/automations");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteReminderRuleAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "automations", "D");
    const { error } = await admin()
      .from("appointment_reminder_rules")
      .delete()
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId);
    if (error) throw error;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "delete",
      entity: "appointment_reminder_rule",
      entityId: id,
      summary: "Regra de lembrete de agendamento excluída",
    });

    revalidatePath("/app/automations");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
