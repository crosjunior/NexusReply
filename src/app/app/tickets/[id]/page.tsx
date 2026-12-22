import Link from "next/link";
import { notFound } from "next/navigation";
import { Lock, Ticket } from "lucide-react";
import { getCrmContext, isAdminUser } from "@/lib/crm/context";
import { isWorkspaceModuleEnabled } from "@/lib/workspace/features";
import { admin } from "@/lib/supabase/admin";
import { loadMembers } from "@/lib/crm/members";
import { listTicketCategories } from "../category-actions";
import { PageHeader } from "@/components/ui/page";
import { TicketDetail, type TicketAttachment, type TicketEvent, type TicketFull } from "@/components/tickets/TicketDetail";

export const dynamic = "force-dynamic";

export default async function TicketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getCrmContext();
  const relationshipEnabled = await isWorkspaceModuleEnabled(ctx.workspaceId, "relationship");
  if (!relationshipEnabled) {
    return (
      <div className="mx-auto max-w-3xl p-4 sm:p-8">
        <div className="card p-8 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-zinc-900">Módulo de Relacionamento desativado</h1>
          <p className="text-sm text-zinc-500">
            A visualização de chamados não está habilitada para esta empresa no momento.
          </p>
          {ctx.isSuperAdmin && (
            <div className="pt-2">
              <Link href="/app/admin/modules" className="btn-primary text-xs">
                Gerenciar módulos no Console Global
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }
  const db = admin();

  const { data: ticket } = await db
    .from("tickets")
    .select("*, contacts(id, name, username, phone_number, email), companies(id, name, trade_name), products(id, name)")
    .eq("id", id)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (!ticket) notFound();

  const [eventsRes, attachmentsRes, queuesRes, contactsRes, companiesRes, productsRes, policyRes, members, categories] = await Promise.all([
    db
      .from("ticket_events")
      .select("id, type, content, from_value, to_value, is_public, author_name, created_at")
      .eq("ticket_id", id)
      .order("created_at", { ascending: false }),
    db
      .from("ticket_attachments")
      .select("id, media_type, mime_type, file_url, file_name, file_size, transcript, ai_urgency, ai_urgency_reason, created_at")
      .eq("ticket_id", id)
      .order("created_at", { ascending: true })
      .then((r) => (r.error ? { data: [] as TicketAttachment[] } : r)),
    db.from("queues").select("id, name").eq("workspace_id", ctx.workspaceId).order("name"),
    db.from("contacts").select("id, name, username, phone_number").eq("workspace_id", ctx.workspaceId).order("name").limit(500),
    db.from("companies").select("id, name, trade_name").eq("workspace_id", ctx.workspaceId).is("deleted_at", null).order("name").limit(500),
    db.from("products").select("id, name").eq("workspace_id", ctx.workspaceId).order("name"),
    ticket.sla_policy_id
      ? db.from("sla_policies").select("name, first_response_minutes, resolution_minutes, business_hours_only").eq("id", ticket.sla_policy_id).maybeSingle()
      : Promise.resolve({ data: null }),
    loadMembers(ctx.workspaceId),
    listTicketCategories(ctx.workspaceId),
  ]);

  const isAdmin = isAdminUser(ctx) && !ctx.isReadOnlyGroupViewer;

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-8">
      <PageHeader
        icon={Ticket}
        title={`#${ticket.number} · ${ticket.subject}`}
        description={`Aberto via ${ticket.channel}`}
        breadcrumb={[{ label: "Atendimento" }, { label: "Chamados", href: "/app/tickets" }, { label: `#${ticket.number}` }]}
        actions={ticket.conversation_id ? <Link href={`/app/inbox?conversation=${ticket.conversation_id}`} className="btn-secondary text-xs">Ver conversa no Inbox</Link> : null}
      />
      <TicketDetail
        ticket={ticket as unknown as TicketFull}
        events={(eventsRes.data ?? []) as TicketEvent[]}
        attachments={(attachmentsRes.data ?? []) as TicketAttachment[]}
        policy={policyRes.data as { name: string; first_response_minutes: number; resolution_minutes: number; business_hours_only: boolean } | null}
        queues={(queuesRes.data ?? []).map((q) => ({ id: q.id, label: q.name }))}
        contacts={(contactsRes.data ?? []).map((c) => ({ id: c.id, label: c.name || (c.username ? `@${c.username}` : c.phone_number) || "Contato" }))}
        companies={(companiesRes.data ?? []).map((c) => ({ id: c.id, label: c.trade_name || c.name }))}
        products={(productsRes.data ?? []).map((p) => ({ id: p.id, label: p.name }))}
        members={members.map((m) => ({ id: m.user_id, label: m.name }))}
        categories={categories}
        canEdit={ctx.can("tickets", "U")}
        isAdmin={isAdmin}
      />
    </div>
  );
}
