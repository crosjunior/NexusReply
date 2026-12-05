"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";

export interface OnboardingState {
  completed_steps?: number[];
  delegated_steps?: Record<string, string>;
  objectives?: {
    sales?: boolean;
    support?: boolean;
    customer_success?: boolean;
    b2b?: boolean;
    b2c?: boolean;
    expected_volume?: string;
  };
  go_live_approved?: boolean;
  go_live_at?: string;
}

export async function saveWizardStep(input: {
  step: number;
  completed?: boolean;
  delegateEmail?: string;
  objectives?: OnboardingState["objectives"];
  goLiveApproved?: boolean;
}): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "company_profile", "U");
    const db = admin();
    const { data: ws } = await db.from("workspaces").select("onboarding").eq("id", ctx.workspaceId).maybeSingle();
    const current = ((ws?.onboarding as OnboardingState) ?? {}) as OnboardingState;

    const done = new Set<number>(current.completed_steps ?? []);
    if (input.completed === true) done.add(input.step);
    if (input.completed === false) done.delete(input.step);

    const delegated = { ...(current.delegated_steps ?? {}) };
    if (input.delegateEmail !== undefined) {
      if (input.delegateEmail.trim()) delegated[String(input.step)] = input.delegateEmail.trim();
      else delete delegated[String(input.step)];
    }

    const next: OnboardingState = {
      ...current,
      completed_steps: [...done].sort((a, b) => a - b),
      delegated_steps: delegated,
      objectives: input.objectives ?? current.objectives,
      go_live_approved: input.goLiveApproved ?? current.go_live_approved,
      go_live_at: input.goLiveApproved ? new Date().toISOString() : current.go_live_at,
    };

    const { error } = await db
      .from("workspaces")
      .update({ onboarding: next, updated_at: new Date().toISOString() })
      .eq("id", ctx.workspaceId);
    if (error) throw error;

    await logAudit(ctx.workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "onboarding_wizard",
      entityId: String(input.step),
      summary: `Etapa ${input.step} do Wizard atualizada${input.goLiveApproved ? " (Go-live aprovado)" : ""}`,
    });

    revalidatePath("/app/wizard");
    revalidatePath("/app");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}
