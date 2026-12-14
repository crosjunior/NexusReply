"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import type { ProactiveRuleRow, ProactiveRuleType } from "@/lib/runtime/proactive";

export interface ProactiveAllowlistItem {
  id: string;
  contact_id: string | null;
  phone_or_handle: string;
  created_at: string;
}

export interface ProactiveDispatchItem {
  id: string;
  rule_id: string;
  contact_id: string;
  status: "dry_run" | "sent" | "skipped" | "failed";
  message_text: string | null;
  scheduled_for: string;
  sent_at: string | null;
  error: string | null;
  created_at: string;
}

export interface ProactiveAdminData {
  rules: ProactiveRuleRow[];
  allowlist: ProactiveAllowlistItem[];
  dispatches: ProactiveDispatchItem[];
  schemaReady: boolean;
}

const RuleSchema = z.object({
  id: z.string().uuid().optional(),
  agent_id: z.string().uuid().nullable().optional(),
  rule_type: z.enum(["follow_up", "reactivation", "warmup", "post_meeting"]),
  name: z.string().trim().min(2).max(100),
  trigger_hours: z.number().int().min(1).max(2160),
  max_attempts: z.number().int().min(1).max(10),
  objective: z.string().trim().max(500).optional(),
  template_name: z.string().trim().max(120).optional(),
  is_active: z.boolean(),
});

export async function loadProactiveAdminDataAction(): Promise<ActionResult<ProactiveAdminData>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "agents", "R");
    const db = admin();

    const [rulesRes, allowRes, dispRes] = await Promise.all([
      db.from("proactive_rules").select("*").eq("workspace_id", ctx.workspaceId).order("created_at", { ascending: false }),
      db
        .from("proactive_allowlist")
        .select("id, contact_id, phone_or_handle, created_at")
        .eq("workspace_id", ctx.workspaceId)
        .order("created_at", { ascending: false }),
      db
        .from("proactive_dispatches")
        .select("id, rule_id, contact_id, status, message_text, scheduled_for, sent_at, error, created_at")
        .eq("workspace_id", ctx.workspaceId)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    if (rulesRes.error || allowRes.error || dispRes.error) {
      return {
        ok: true,
        data: { rules: [], allowlist: [], dispatches: [], schemaReady: false },
      };
    }

    return {
      ok: true,
      data: {
        rules: (rulesRes.data ?? []) as ProactiveRuleRow[],
        allowlist: (allowRes.data ?? []) as ProactiveAllowlistItem[],
        dispatches: (dispRes.data ?? []) as ProactiveDispatchItem[],
        schemaReady: true,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function saveProactiveRuleAction(input: {
  id?: string;
  agent_id?: string | null;
  rule_type: ProactiveRuleType;
  name: string;
  trigger_hours: number;
  max_attempts: number;
  objective?: string;
  template_name?: string;
  is_active: boolean;
}): Promise<ActionResult<ProactiveRuleRow>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "agents", input.id ? "U" : "C");

    const parsed = RuleSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Régua proativa inválida." };
    }

    const payload = {
      workspace_id: ctx.workspaceId,
      agent_id: parsed.data.agent_id || null,
      rule_type: parsed.data.rule_type,
      name: parsed.data.name,
      trigger_hours: parsed.data.trigger_hours,
      max_attempts: parsed.data.max_attempts,
      objective: parsed.data.objective || null,
      template_name: parsed.data.template_name || null,
      is_active: parsed.data.is_active,
      updated_at: new Date().toISOString(),
    };

    const db = admin();
    const res = parsed.data.id
      ? await db
          .from("proactive_rules")
          .update(payload)
          .eq("id", parsed.data.id)
          .eq("workspace_id", ctx.workspaceId)
          .select("*")
          .single<ProactiveRuleRow>()
      : await db.from("proactive_rules").insert(payload).select("*").single<ProactiveRuleRow>();

    if (res.error) throw res.error;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: parsed.data.id ? "update" : "create",
      entity: "proactive_rule",
      entityId: res.data.id,
      summary: `Régua proativa "${res.data.name}" (${res.data.rule_type}) salva`,
    });

    revalidatePath("/app/agents");
    return { ok: true, data: res.data };
  } catch (err) {
    return fail(err);
  }
}

export async function toggleProactiveRuleAction(id: string, isActive: boolean): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "agents", "U");
    const { error } = await admin()
      .from("proactive_rules")
      .update({ is_active: Boolean(isActive), updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId);
    if (error) throw error;
    revalidatePath("/app/agents");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function addProactiveAllowlistAction(phoneOrHandle: string): Promise<ActionResult<ProactiveAllowlistItem>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "agents", "U");
    const clean = phoneOrHandle.trim();
    if (clean.length < 3 || clean.length > 80) {
      return { ok: false, error: "Informe um telefone ou @usuário válido." };
    }

    const { data, error } = await admin()
      .from("proactive_allowlist")
      .insert({
        workspace_id: ctx.workspaceId,
        phone_or_handle: clean,
        created_by: ctx.userId,
      })
      .select("id, contact_id, phone_or_handle, created_at")
      .single<ProactiveAllowlistItem>();
    if (error) throw error;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "create",
      entity: "proactive_allowlist",
      entityId: data.id,
      summary: `Contato adicionado à lista de teste proativa: ${clean}`,
    });

    revalidatePath("/app/agents");
    return { ok: true, data };
  } catch (err) {
    return fail(err);
  }
}

export async function removeProactiveAllowlistAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "agents", "U");
    const { error } = await admin()
      .from("proactive_allowlist")
      .delete()
      .eq("id", id)
      .eq("workspace_id", ctx.workspaceId);
    if (error) throw error;
    revalidatePath("/app/agents");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
