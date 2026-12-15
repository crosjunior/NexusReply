import { CalendarCheck } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { loadMembers } from "@/lib/crm/members";
import { PageHeader } from "@/components/ui/page";
import { ActivitiesManager, type ActivityRow } from "@/components/crm/ActivitiesManager";

export const dynamic = "force-dynamic";

export default async function ActivitiesPage() {
  const ctx = await getCrmContext();
  const scopeIds = ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
  const db = admin();
  const [actsRes, contactsRes, dealsRes, members] = await Promise.all([
    db
      .from("activities")
      .select("id, workspace_id, type, title, description, due_at, completed_at, priority, result, contact_id, deal_id, ticket_id, owner_user_id, created_at, contacts(name, username, phone_number), deals(title)")
      .in("workspace_id", scopeIds)
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(150),
    db.from("contacts").select("id, name, username, phone_number").in("workspace_id", scopeIds).order("name").limit(200),
    db.from("deals").select("id, title").in("workspace_id", scopeIds).eq("status", "open").is("deleted_at", null).order("created_at", { ascending: false }).limit(150),
    loadMembers(scopeIds),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={CalendarCheck}
        title="Atividades e tarefas"
        description="Ligações, reuniões, tarefas e notas vinculadas a contatos, negócios e chamados."
        breadcrumb={[{ label: "CRM" }, { label: "Atividades" }]}
      />
      <ActivitiesManager
        initial={(actsRes.data ?? []) as unknown as ActivityRow[]}
        contacts={(contactsRes.data ?? []).map((c) => ({ id: c.id, label: c.name || (c.username ? `@${c.username}` : c.phone_number) || "Contato" }))}
        deals={(dealsRes.data ?? []).map((d) => ({ id: d.id, label: d.title }))}
        members={members.map((m) => ({ id: m.user_id, label: m.name }))}
        currentUserId={ctx.userId}
        isWorkspaceMode={ctx.viewMode === "workspace"}
        companyNameById={ctx.companyNameById}
      />
    </div>
  );
}
