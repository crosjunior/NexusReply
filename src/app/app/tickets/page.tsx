import { after } from "next/server";
import Link from "next/link";
import { BellRing, Lock, Ticket } from "lucide-react";
import { getCrmContext, isAdminUser } from "@/lib/crm/context";
import { isAnyWorkspaceModuleEnabled, isWorkspaceModuleEnabled } from "@/lib/workspace/features";
import { canAccessTicketEmpreendimento, getTicketEmpreendimentoScope } from "@/lib/crm/tickets-server";
import { canMutateCompany } from "@/lib/company/rules";
import { admin } from "@/lib/supabase/admin";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import { loadMembers } from "@/lib/crm/members";
import { checkWorkspaceSlas } from "@/lib/crm/sla-monitor";
import { listTicketCategories } from "./category-actions";
import { PageHeader } from "@/components/ui/page";
import { TicketsManager, type TicketRow } from "@/components/tickets/TicketsManager";

export const dynamic = "force-dynamic";

export default async function TicketsPage() {
  const ctx = await getCrmContext();
  const scopeIds = ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
  const relationshipEnabled =
    ctx.viewMode === "workspace"
      ? await isAnyWorkspaceModuleEnabled(scopeIds, "relationship")
      : await isWorkspaceModuleEnabled(ctx.workspaceId, "relationship");

  if (!relationshipEnabled) {
    return (
      <div className="mx-auto max-w-3xl p-4 sm:p-8">
        <div className="card p-8 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-zinc-900">Módulo de Relacionamento desativado</h1>
          <p className="text-sm text-zinc-500">
            As funcionalidades de Chamados &amp; SLA e gestão de demandas a lojistas/empresários não estão habilitadas para esta empresa no momento.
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

  after(() => {
    void ensureCrmDefaults(ctx.workspaceId);
    void checkWorkspaceSlas(ctx.workspaceId);
  });
  const db = admin();
  const empScope = await getTicketEmpreendimentoScope(ctx.workspaceId, ctx.userId, {
    isSuperAdmin: ctx.isSuperAdmin,
    accessProfile: ctx.profile,
    isReadOnlyGroupViewer: ctx.isReadOnlyGroupViewer,
  });

  let ticketsQuery = db
    .from("tickets")
    .select(
      "id, workspace_id, empreendimento_id, number, subject, category, type, priority, status, channel, impact, urgency, contact_id, company_id, queue_id, assignee_user_id, resolution_due_at, first_response_due_at, first_response_at, sla_breached, sla_paused_at, sla_paused_minutes, resolved_at, created_at, contacts(name, username, phone_number), companies(name, trade_name)",
    )
    .in("workspace_id", scopeIds)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(150);

  if (!empScope.isUnrestricted) {
    if (empScope.empreendimentosPermitidos.length > 0) {
      ticketsQuery = ticketsQuery.or(
        `empreendimento_id.is.null,empreendimento_id.in.(${empScope.empreendimentosPermitidos.join(",")})`,
      );
    } else {
      ticketsQuery = ticketsQuery.is("empreendimento_id", null);
    }
  }

  const [ticketsRes, contactsRes, companiesRes, productsRes, queuesRes, members, categories] = await Promise.all([
    ticketsQuery,
    db.from("contacts").select("id, name, username, phone_number").in("workspace_id", scopeIds).order("name").limit(200),
    db.from("companies").select("id, name, trade_name").in("workspace_id", scopeIds).is("deleted_at", null).order("name").limit(200),
    db.from("products").select("id, name").in("workspace_id", scopeIds).eq("status", "active").order("name"),
    db.from("queues").select("id, name").in("workspace_id", scopeIds).order("name"),
    loadMembers(scopeIds),
    listTicketCategories(ctx.workspaceId),
  ]);

  const workspaceOptions = ctx.accessibleCompanies
    .filter((c) => canMutateCompany(c.accessLevel))
    .map((c) => ({ id: c.workspaceId, label: c.tradeName || c.name }));

  const tickets = ((ticketsRes.data ?? []) as Array<Record<string, unknown>>)
    .filter((t) =>
      canAccessTicketEmpreendimento(empScope, (t.empreendimento_id as string | null | undefined) ?? null),
    ) as unknown as TicketRow[];
  const queueNameMap = new Map((queuesRes.data ?? []).map((q) => [q.id as string, q.name as string]));
  const newDemands = tickets.filter((t) => t.status === "new");

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <PageHeader
        icon={Ticket}
        title="Chamados e SLA"
        description="Service desk com matriz impacto × urgência, filas, SLA em horário útil, pausas e escalonamento."
        breadcrumb={[{ label: "Atendimento" }, { label: "Chamados" }]}
      />

      {newDemands.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-xs">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-200/70 text-amber-900">
              <BellRing className="h-4 w-4 animate-pulse" />
            </span>
            <div>
              <div className="font-bold">
                {newDemands.length} {newDemands.length === 1 ? "nova demanda aguardando triagem/atendimento" : "novas demandas aguardando triagem/atendimento"}
              </div>
              <div className="text-[11px] text-amber-800">
                Última entrada: #{newDemands[0].number} · {newDemands[0].subject}
                {newDemands[0].queue_id && queueNameMap.get(newDemands[0].queue_id)
                  ? ` (${queueNameMap.get(newDemands[0].queue_id)})`
                  : ""}
              </div>
            </div>
          </div>
          <Link
            href={`/app/tickets/${newDemands[0].id}`}
            className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
          >
            Abrir #{newDemands[0].number} →
          </Link>
        </div>
      )}

      <TicketsManager
        initial={tickets}
        contacts={(contactsRes.data ?? []).map((c) => ({ id: c.id, label: c.name || (c.username ? `@${c.username}` : c.phone_number) || "Contato" }))}
        companies={(companiesRes.data ?? []).map((c) => ({ id: c.id, label: c.trade_name || c.name }))}
        products={(productsRes.data ?? []).map((p) => ({ id: p.id, label: p.name }))}
        queues={(queuesRes.data ?? []).map((q) => ({ id: q.id, label: q.name }))}
        members={members.map((m) => ({ id: m.user_id, label: m.name }))}
        categories={categories}
        isAdmin={isAdminUser(ctx) && !ctx.isReadOnlyGroupViewer}
        currentUserId={ctx.userId}
        canCreate={ctx.can("tickets", "C")}
        canExport={ctx.can("exports", "E")}
        isWorkspaceMode={ctx.viewMode === "workspace"}
        companyNameById={ctx.companyNameById}
        workspaceOptions={workspaceOptions}
        defaultWorkspaceId={ctx.workspaceId}
      />
    </div>
  );
}
