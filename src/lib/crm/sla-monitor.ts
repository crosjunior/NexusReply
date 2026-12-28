import "server-only";
import { admin } from "../supabase/admin";
import { evaluateSla, OPEN_STATUSES, type TicketStatus } from "./sla";
import { notify } from "./audit";
import { runAutomations } from "./automation-runner";

const g = globalThis as unknown as { __nxSlaCheckAt?: Map<string, number> };
const lastSlaCheck = (g.__nxSlaCheckAt ??= new Map<string, number>());

const SLA_TICKET_COLS =
  "id, workspace_id, number, subject, status, created_at, resolution_due_at, sla_paused_minutes, sla_paused_at, sla_warning_level, assignee_user_id";

/**
 * Monitor de SLA (PRD §7.3 item 5): avisos em 50/75/90% e violação.
 * Idempotente: só age quando o nível de alerta sobe (com throttle de 60s por workspace).
 */
export async function checkWorkspaceSlas(workspaceId: string) {
  const now = Date.now();
  const prev = lastSlaCheck.get(workspaceId) ?? 0;
  if (now - prev < 60_000) return;
  lastSlaCheck.set(workspaceId, now);

  const db = admin();
  const { data: tickets } = await db
    .from("tickets")
    .select(SLA_TICKET_COLS)
    .eq("workspace_id", workspaceId)
    .in("status", OPEN_STATUSES)
    .eq("sla_breached", false)
    .lt("sla_warning_level", 100)
    .not("resolution_due_at", "is", null)
    .limit(500);
  await processTickets((tickets ?? []) as unknown as Record<string, unknown>[]);
}

export async function checkAllSlas(limit = 1000) {
  const db = admin();
  const { data: tickets } = await db
    .from("tickets")
    .select(SLA_TICKET_COLS)
    .in("status", OPEN_STATUSES)
    .eq("sla_breached", false)
    .not("resolution_due_at", "is", null)
    .lt("sla_warning_level", 100)
    .limit(limit);
  await processTickets((tickets ?? []) as unknown as Record<string, unknown>[]);
  return { checked: tickets?.length ?? 0 };
}

async function processTickets(tickets: Record<string, unknown>[]) {
  const db = admin();
  for (const t of tickets) {
    try {
      const ev = evaluateSla({
        createdAt: new Date(String(t.created_at)),
        dueAt: t.resolution_due_at ? new Date(String(t.resolution_due_at)) : null,
        status: t.status as TicketStatus,
        pausedMinutes: Number(t.sla_paused_minutes) || 0,
        pausedAt: t.sla_paused_at ? new Date(String(t.sla_paused_at)) : null,
      });
      const current = Number(t.sla_warning_level) || 0;
      if (ev.level <= current) continue;

      const workspaceId = String(t.workspace_id);
      const patch: Record<string, unknown> = { sla_warning_level: ev.level };
      if (ev.level === 100) patch.sla_breached = true;
      await db.from("tickets").update(patch).eq("id", t.id as string).eq("workspace_id", workspaceId);

      await db.from("ticket_events").insert({
        workspace_id: workspaceId,
        ticket_id: t.id,
        type: ev.level === 100 ? "sla_breach" : "sla_warning",
        content: ev.level === 100 ? "SLA de resolução violado" : `SLA atingiu ${ev.level}% do prazo`,
        author_name: "Monitor de SLA",
      });

      if (ev.level >= 75) {
        await notify(workspaceId, {
          type: ev.level === 100 ? "sla_breach" : "sla_warning",
          title: ev.level === 100 ? `SLA violado: chamado #${t.number}` : `SLA em ${ev.level}%: chamado #${t.number}`,
          body: String(t.subject ?? ""),
          link: `/app/tickets/${t.id}`,
          severity: ev.level === 100 ? "critical" : "warning",
          userId: (t.assignee_user_id as string) ?? null,
        });
      }
      if (ev.level === 100) {
        await runAutomations(workspaceId, "ticket_sla_breached", { ...t, ...patch }, { entityType: "ticket", entityId: String(t.id) });
      } else if (ev.level >= 75 && current < 75) {
        await runAutomations(workspaceId, "ticket_sla_warning", { ...t, ...patch }, { entityType: "ticket", entityId: String(t.id) });
      }
    } catch (err) {
      console.error("[sla-monitor]", t.id, err);
    }
  }
}
