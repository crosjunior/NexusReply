import { Zap } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page";
import { AutomationsManager, type AutomationRow, type RunRow } from "@/components/automations/AutomationsManager";

export const dynamic = "force-dynamic";

export default async function AutomationsPage() {
  const ctx = await getCrmContext();
  const db = admin();
  const [autoRes, runsRes] = await Promise.all([
    db.from("automations").select("id, name, description, trigger_type, conditions, actions, status, version, run_count, last_run_at, updated_at").eq("workspace_id", ctx.workspaceId).order("created_at", { ascending: false }),
    db.from("automation_runs").select("id, automation_id, trigger_type, entity_type, entity_id, status, steps, error, created_at").eq("workspace_id", ctx.workspaceId).order("created_at", { ascending: false }).limit(50),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Zap}
        title="Automações"
        description="Gatilho → condições → ações, com dry-run, versionamento, prevenção de loop, kill switch e log de execuções."
        breadcrumb={[{ label: "IA e Automação" }, { label: "Automações" }]}
      />
      <AutomationsManager
        initial={(autoRes.data ?? []) as AutomationRow[]}
        runs={(runsRes.data ?? []) as RunRow[]}
        canEdit={ctx.can("automations", "U")}
        canPublish={ctx.can("automations", "P")}
      />
    </div>
  );
}
