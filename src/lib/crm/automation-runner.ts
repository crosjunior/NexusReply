import "server-only";
import { admin } from "../supabase/admin";
import {
  allConditionsMatch,
  isSafeWebhookUrl,
  MAX_AUTOMATION_DEPTH,
  planActions,
  type AutomationAction,
  type Condition,
  type TriggerType,
} from "./automation";
import { notify } from "./audit";
import { isWorkspaceFeatureEnabled } from "../workspace/features";
import { isContactOptedOut, isMissingP3ColumnError } from "../runtime/bot-control";

interface RunOpts {
  entityType?: string;
  entityId?: string;
  depth?: number;
}

/**
 * Executa as automações ativas do gatilho. Nunca lança erro para o chamador:
 * falhas ficam registradas em automation_runs (PRD §15.4).
 */
export async function runAutomations(
  workspaceId: string,
  trigger: TriggerType,
  payload: Record<string, unknown>,
  opts: RunOpts = {},
) {
  const depth = opts.depth ?? 0;
  if (depth >= MAX_AUTOMATION_DEPTH) return; // prevenção de loop
  const db = admin();
  try {
    const contactId =
      contactIdFrom(payload, opts) ??
      ((payload.data as { contact_id?: string } | undefined)?.contact_id ?? null);
    if (contactId && (await isWorkspaceFeatureEnabled(workspaceId, "optout_lgpd"))) {
      const { data: optRow, error: optErr } = await db
        .from("contacts")
        .select("opted_out_at")
        .eq("id", contactId)
        .eq("workspace_id", workspaceId)
        .maybeSingle();
      if (!optErr && isContactOptedOut(optRow as { opted_out_at?: string | null } | null)) {
        return;
      }
      if (optErr && !isMissingP3ColumnError(optErr)) {
        console.warn("[automations] falha ao checar optout_lgpd:", optErr.message);
      }
    }

    const { data: automations } = await db
      .from("automations")
      .select("id, name, trigger_type, conditions, actions, status, run_count")
      .eq("workspace_id", workspaceId)
      .eq("trigger_type", trigger)
      .eq("status", "active");

    for (const a of automations ?? []) {
      const conditions = (a.conditions ?? []) as Condition[];
      if (!allConditionsMatch(conditions, payload)) {
        await db.from("automation_runs").insert({
          workspace_id: workspaceId,
          automation_id: a.id,
          trigger_type: trigger,
          entity_type: opts.entityType ?? null,
          entity_id: opts.entityId ?? null,
          status: "skipped",
          steps: [{ description: "Condições não atendidas" }],
        });
        continue;
      }

      const steps = planActions({ actions: (a.actions ?? []) as AutomationAction[] }, payload);
      const results: { description: string; ok: boolean; error?: string }[] = [];
      let failed = false;
      for (const step of steps) {
        try {
          await executeStep(workspaceId, step.type, step.params, payload, opts, depth);
          results.push({ description: step.description, ok: true });
        } catch (err) {
          failed = true;
          results.push({ description: step.description, ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      }

      await db.from("automation_runs").insert({
        workspace_id: workspaceId,
        automation_id: a.id,
        trigger_type: trigger,
        entity_type: opts.entityType ?? null,
        entity_id: opts.entityId ?? null,
        status: failed ? "failed" : "success",
        steps: results,
        error: failed ? results.find((r) => !r.ok)?.error ?? null : null,
      });
      const { error: incErr } = await db.rpc("increment_automation_run_count", {
        p_automation_id: a.id,
        p_workspace_id: workspaceId,
      });
      if (incErr) {
        await db
          .from("automations")
          .update({ run_count: (Number(a.run_count) || 0) + 1, last_run_at: new Date().toISOString() })
          .eq("id", a.id)
          .eq("workspace_id", workspaceId);
      }

      if (failed) {
        await notify(workspaceId, {
          type: "automation_failed",
          title: `Falha na automação "${a.name}"`,
          body: results.find((r) => !r.ok)?.error,
          link: "/app/automations",
          severity: "warning",
        });
      }
    }
  } catch (err) {
    console.error("[automations] erro ao executar", trigger, err);
  }
}

function contactIdFrom(payload: Record<string, unknown>, opts: RunOpts): string | null {
  if (opts.entityType === "contact" && opts.entityId) return opts.entityId;
  return (payload.contact_id as string) ?? null;
}

async function findUserIdByEmail(workspaceId: string, email: string): Promise<string | null> {
  const { data } = await admin()
    .from("workspace_members")
    .select("user_id")
    .eq("workspace_id", workspaceId)
    .ilike("email", email.trim())
    .maybeSingle();
  return (data?.user_id as string) ?? null;
}

async function executeStep(
  workspaceId: string,
  type: string,
  params: Record<string, string>,
  payload: Record<string, unknown>,
  opts: RunOpts,
  depth: number,
) {
  const db = admin();
  switch (type) {
    case "notify":
      await notify(workspaceId, {
        type: "automation",
        title: params.title || "Automação executada",
        body: params.body,
        link: opts.entityType === "ticket" ? `/app/tickets/${opts.entityId}` : opts.entityType === "deal" ? `/app/deals/${opts.entityId}` : undefined,
      });
      return;

    case "create_activity": {
      const hours = Number(params.due_hours) || 24;
      await db.from("activities").insert({
        workspace_id: workspaceId,
        type: "task",
        title: params.title || "Tarefa automática",
        due_at: new Date(Date.now() + hours * 3600_000).toISOString(),
        contact_id: contactIdFrom(payload, opts),
        deal_id: opts.entityType === "deal" ? opts.entityId : null,
        ticket_id: opts.entityType === "ticket" ? opts.entityId : null,
        owner_user_id: (payload.owner_user_id as string) ?? (payload.assignee_user_id as string) ?? null,
      });
      return;
    }

    case "add_tag": {
      const contactId = contactIdFrom(payload, opts);
      if (!contactId || !params.tag) throw new Error("Sem contato vinculado para adicionar tag");
      const { data: c } = await db.from("contacts").select("tags").eq("id", contactId).eq("workspace_id", workspaceId).maybeSingle();
      const tags = new Set<string>((c?.tags as string[]) ?? []);
      tags.add(params.tag.trim());
      await db.from("contacts").update({ tags: [...tags] }).eq("id", contactId).eq("workspace_id", workspaceId);
      return;
    }

    case "assign_user": {
      const userId = params.email ? await findUserIdByEmail(workspaceId, params.email) : null;
      if (!userId) throw new Error(`Usuário ${params.email} não encontrado na empresa`);
      if (opts.entityType === "ticket") {
        await db.from("tickets").update({ assignee_user_id: userId }).eq("id", opts.entityId!).eq("workspace_id", workspaceId);
      } else if (opts.entityType === "deal") {
        await db.from("deals").update({ owner_user_id: userId }).eq("id", opts.entityId!).eq("workspace_id", workspaceId);
      } else if (opts.entityType === "contact") {
        await db.from("contacts").update({ owner_user_id: userId }).eq("id", opts.entityId!).eq("workspace_id", workspaceId);
      }
      return;
    }

    case "set_priority":
      if (opts.entityType !== "ticket") throw new Error("Ação válida apenas para chamados");
      if (!["P1", "P2", "P3", "P4"].includes(params.priority)) throw new Error("Prioridade inválida");
      await db.from("tickets").update({ priority: params.priority, updated_at: new Date().toISOString() }).eq("id", opts.entityId!).eq("workspace_id", workspaceId);
      await db.from("ticket_events").insert({
        workspace_id: workspaceId,
        ticket_id: opts.entityId,
        type: "priority_change",
        to_value: params.priority,
        content: "Prioridade alterada por automação",
        author_name: "Automação",
      });
      return;

    case "set_ticket_status":
      if (opts.entityType !== "ticket") throw new Error("Ação válida apenas para chamados");
      await db.from("tickets").update({ status: params.status, updated_at: new Date().toISOString() }).eq("id", opts.entityId!).eq("workspace_id", workspaceId);
      await db.from("ticket_events").insert({
        workspace_id: workspaceId,
        ticket_id: opts.entityId,
        type: "status_change",
        to_value: params.status,
        content: "Status alterado por automação",
        author_name: "Automação",
      });
      return;

    case "create_ticket": {
      const { createTicketRecord } = await import("./tickets-server");
      await createTicketRecord(
        workspaceId,
        {
          subject: params.subject || "Chamado automático",
          priority: (["P1", "P2", "P3", "P4"].includes(params.priority) ? params.priority : null) as never,
          contactId: contactIdFrom(payload, opts),
          channel: "automation",
        },
        { source: "automation" },
        depth + 1,
      );
      return;
    }

    case "create_deal": {
      const contactId = contactIdFrom(payload, opts);
      if (contactId) {
        const { data: existingDeal } = await db
          .from("deals")
          .select("id")
          .eq("workspace_id", workspaceId)
          .eq("contact_id", contactId)
          .eq("status", "open")
          .is("deleted_at", null)
          .limit(1)
          .maybeSingle();
        if (existingDeal?.id) return;
      }
      const { data: pipe } = await db
        .from("pipelines")
        .select("id, pipeline_stages(id, position)")
        .eq("workspace_id", workspaceId)
        .order("is_default", { ascending: false })
        .limit(1)
        .maybeSingle();
      const stages = ((pipe?.pipeline_stages as { id: string; position: number }[]) ?? []).sort((a, b) => a.position - b.position);
      if (!pipe || !stages.length) throw new Error("Nenhum funil configurado");
      const { data: createdDeal, error: dealErr } = await db
        .from("deals")
        .insert({
          workspace_id: workspaceId,
          pipeline_id: pipe.id,
          stage_id: stages[0].id,
          title: params.title || "Novo negócio",
          value: Number(params.value) || 0,
          contact_id: contactId,
          source: "automação",
        })
        .select("id")
        .single();
      if (dealErr || !createdDeal) throw new Error(dealErr?.message || "Falha ao criar negócio por automação");
      await db.from("deal_stage_history").insert({
        workspace_id: workspaceId,
        deal_id: createdDeal.id,
        to_stage_id: stages[0].id,
        to_value: Number(params.value) || 0,
        reason: "Negócio criado por automação",
      });
      return;
    }

    case "webhook": {
      if (!isSafeWebhookUrl(params.url)) throw new Error("URL de webhook inválida (use https público)");
      const res = await fetch(params.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": "NexusReply-Automation/1.0" },
        body: JSON.stringify({ event: opts.entityType, entity_id: opts.entityId, data: payload, sent_at: new Date().toISOString() }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`Webhook respondeu HTTP ${res.status}`);
      return;
    }

    default:
      throw new Error(`Ação desconhecida: ${type}`);
  }
}
