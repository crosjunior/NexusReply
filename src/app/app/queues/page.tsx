import { Layers } from "lucide-react";
import { getCrmContext, isAdminUser } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page";
import { QueuesManager, type QueueMemberOption } from "@/components/queues/QueuesManager";
import type { QueueDetailRow } from "./actions";

export const dynamic = "force-dynamic";

export default async function QueuesPage() {
  const ctx = await getCrmContext();
  const db = admin();

  const [qRes, mRes] = await Promise.all([
    db
      .from("queues")
      .select("id, name, description, area, responsible_user_id, responsible_name, phone, email, service_period, channels, is_default")
      .eq("workspace_id", ctx.workspaceId)
      .order("name", { ascending: true }),
    db
      .from("workspace_members")
      .select("user_id, display_name, email, job_title")
      .eq("workspace_id", ctx.workspaceId)
      .eq("status", "active")
      .order("display_name", { ascending: true }),
  ]);

  let queues: QueueDetailRow[] = [];
  if (qRes.error) {
    const fallback = await db
      .from("queues")
      .select("id, name, description, channels, is_default")
      .eq("workspace_id", ctx.workspaceId)
      .order("name", { ascending: true });
    queues = (fallback.data ?? []).map((q) => ({
      id: q.id as string,
      name: q.name as string,
      description: (q.description as string) ?? null,
      area: "relationship",
      responsible_user_id: null,
      responsible_name: null,
      phone: null,
      email: null,
      service_period: null,
      channels: (q.channels as string[]) ?? [],
      is_default: Boolean(q.is_default),
    }));
  } else {
    queues = (qRes.data ?? []) as QueueDetailRow[];
  }

  const members = (mRes.data ?? []) as QueueMemberOption[];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Layers}
        title="Filas de Atendimento"
        description="Gerencie filas operacionais, áreas responsáveis, profissionais encarregados, contatos de plantão e horários de atendimento."
        breadcrumb={[{ label: "Relacionamento" }, { label: "Filas de Atendimento" }]}
      />
      <QueuesManager
        initialQueues={queues}
        members={members}
        canManage={ctx.can("tickets", "U") || ctx.can("company_profile", "U")}
        isAdmin={isAdminUser(ctx)}
      />
    </div>
  );
}
