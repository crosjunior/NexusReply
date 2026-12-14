"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import {
  DEFAULT_EXAMPLE_QUALIFICATION_CONFIG,
  isMissingP7SchemaError,
  type QualificationConfig,
  type QualificationCriterion,
} from "@/lib/crm/qualification";
import { loadQualificationConfig } from "@/lib/crm/qualification-server";

const CriterionSchema = z.object({
  key: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9_]+$/i, "Use apenas letras, números e _ na chave."),
  label: z.string().trim().min(2).max(100),
  question: z.string().trim().min(4).max(300),
  weight: z.number().int().min(1).max(100),
});

const SaveQualificationSchema = z.object({
  criteria: z.array(CriterionSchema).min(1).max(15),
  min_handoff_score: z.number().int().min(1).max(100),
  critical_queue_id: z.string().uuid().nullable().optional(),
});

export interface QualificationMemberRow {
  user_id: string;
  name: string;
  email: string;
  status: string;
  is_absent: boolean;
}

export interface QualificationAdminPayload {
  config: QualificationConfig;
  members: QualificationMemberRow[];
  queues: { id: string; name: string }[];
  schemaReady: boolean;
}

export async function loadQualificationAdminDataAction(): Promise<ActionResult<QualificationAdminPayload>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "company_profile", "R");
    const db = admin();

    const [config, queuesRes] = await Promise.all([
      loadQualificationConfig(ctx.workspaceId),
      db.from("queues").select("id, name").eq("workspace_id", ctx.workspaceId).order("name"),
    ]);

    let schemaReady = true;
    let members: QualificationMemberRow[] = [];
    const withAbsent = await db
      .from("workspace_members")
      .select("user_id, display_name, email, status, is_absent")
      .eq("workspace_id", ctx.workspaceId);

    if (withAbsent.error && isMissingP7SchemaError(withAbsent.error)) {
      schemaReady = false;
      const legacy = await db
        .from("workspace_members")
        .select("user_id, display_name, email, status")
        .eq("workspace_id", ctx.workspaceId);
      members = (legacy.data ?? []).map((m) => ({
        user_id: String(m.user_id),
        name: (m.display_name as string) || ((m.email as string) ?? "").split("@")[0] || "Usuário",
        email: (m.email as string) ?? "",
        status: (m.status as string) ?? "active",
        is_absent: false,
      }));
    } else {
      members = (withAbsent.data ?? []).map((m) => ({
        user_id: String(m.user_id),
        name: (m.display_name as string) || ((m.email as string) ?? "").split("@")[0] || "Usuário",
        email: (m.email as string) ?? "",
        status: (m.status as string) ?? "active",
        is_absent: Boolean(m.is_absent),
      }));
    }

    return {
      ok: true,
      data: {
        config: config ?? DEFAULT_EXAMPLE_QUALIFICATION_CONFIG,
        members,
        queues: (queuesRes.data ?? []).map((q) => ({ id: String(q.id), name: String(q.name) })),
        schemaReady,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function saveQualificationConfigAction(input: {
  criteria: QualificationCriterion[];
  min_handoff_score: number;
  critical_queue_id?: string | null;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "company_profile", "U");

    const parsed = SaveQualificationSchema.safeParse({
      criteria: input.criteria.map((c) => ({
        key: c.key.trim().toLowerCase(),
        label: c.label.trim(),
        question: c.question.trim(),
        weight: Math.round(Number(c.weight) || 0),
      })),
      min_handoff_score: Math.round(Number(input.min_handoff_score) || 70),
      critical_queue_id: input.critical_queue_id || null,
    });
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message || "Critérios de qualificação inválidos." };
    }

    const { error } = await admin()
      .from("qualification_configs")
      .upsert(
        {
          workspace_id: ctx.workspaceId,
          criteria: parsed.data.criteria,
          min_handoff_score: parsed.data.min_handoff_score,
          critical_queue_id: parsed.data.critical_queue_id ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id" },
      );

    if (error) {
      if (isMissingP7SchemaError(error)) {
        return { ok: false, error: "Aplique a migration 0030 antes de salvar critérios de qualificação." };
      }
      throw error;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "qualification_config",
      entityId: ctx.workspaceId,
      summary: `Critérios de qualificação atualizados (${parsed.data.criteria.length} perguntas, nota mínima ${parsed.data.min_handoff_score})`,
    });

    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function toggleMemberAbsenceAction(input: {
  userId: string;
  isAbsent: boolean;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "company_profile", "U");

    const { error } = await admin()
      .from("workspace_members")
      .update({ is_absent: Boolean(input.isAbsent), updated_at: new Date().toISOString() })
      .eq("workspace_id", ctx.workspaceId)
      .eq("user_id", input.userId);

    if (error) {
      if (isMissingP7SchemaError(error)) {
        return { ok: false, error: "Aplique a migration 0030 para gerenciar ausência no rodízio." };
      }
      throw error;
    }

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "workspace_member_absence",
      entityId: input.userId,
      summary: input.isAbsent ? "Membro marcado como ausente no rodízio" : "Membro marcado como disponível no rodízio",
    });

    revalidatePath("/app/company");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
