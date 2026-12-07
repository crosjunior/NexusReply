import { after } from "next/server";
import { Ticket } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import { loadMembers } from "@/lib/crm/members";
import { checkWorkspaceSlas } from "@/lib/crm/sla-monitor";
import { PageHeader } from "@/components/ui/page";
import { TicketsManager, type TicketRow } from "@/components/tickets/TicketsManager";

export const dynamic = "force-dynamic";

export default async function TicketsPage() {
  const ctx = await getCrmContext();
  await ensureCrmDefaults(ctx.workspaceId);
  after(() => checkWorkspaceSlas(ctx.workspaceId));
  const db = admin();

  const [ticketsRes, contactsRes, companiesRes, productsRes, queuesRes, members] = await Promise.all([
    db
      .from("tickets")
      .select("id, number, subject, category, type, priority, status, channel, impact, urgency, contact_id, company_id, queue_id, assignee_user_id, resolution_due_at, first_response_due_at, first_response_at, sla_breached, sla_paused_at, sla_paused_minutes, resolved_at, created_at, contacts(name, username, phone_number), companies(name, trade_name)")
      .eq("workspace_id", ctx.workspaceId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(100),
    db.from("contacts").select("id, name, username, phone_number").eq("workspace_id", ctx.workspaceId).order("name").limit(150),
    db.from("companies").select("id, name, trade_name").eq("workspace_id", ctx.workspaceId).is("deleted_at", null).order("name").limit(150),
    db.from("products").select("id, name").eq("workspace_id", ctx.workspaceId).eq("status", "active").order("name"),
    db.from("queues").select("id, name").eq("workspace_id", ctx.workspaceId).order("name"),
    loadMembers(ctx.workspaceId),
  ]);

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <PageHeader
        icon={Ticket}
        title="Chamados e SLA"
        description="Service desk com matriz impacto × urgência, filas, SLA em horário útil, pausas e escalonamento."
        breadcrumb={[{ label: "Atendimento" }, { label: "Chamados" }]}
      />
      <TicketsManager
        initial={(ticketsRes.data ?? []) as unknown as TicketRow[]}
        contacts={(contactsRes.data ?? []).map((c) => ({ id: c.id, label: c.name || (c.username ? `@${c.username}` : c.phone_number) || "Contato" }))}
        companies={(companiesRes.data ?? []).map((c) => ({ id: c.id, label: c.trade_name || c.name }))}
        products={(productsRes.data ?? []).map((p) => ({ id: p.id, label: p.name }))}
        queues={(queuesRes.data ?? []).map((q) => ({ id: q.id, label: q.name }))}
        members={members.map((m) => ({ id: m.user_id, label: m.name }))}
        currentUserId={ctx.userId}
        canCreate={ctx.can("tickets", "C")}
      />
    </div>
  );
}
