import { Zap } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page";
import { AutomationsManager, type AutomationRow, type RunRow } from "@/components/automations/AutomationsManager";
import { AutomationsTabs, type AutomationsTabKey } from "@/components/automations/AutomationsTabs";
import { ProactiveRulesManager } from "@/components/agents/ProactiveRulesManager";

export const dynamic = "force-dynamic";

export default async function AutomationsPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const sp = (await searchParams) ?? {};
  const initialTab: AutomationsTabKey = sp.tab === "proactive" ? "proactive" : "rules";

  const ctx = await getCrmContext();
  const db = admin();
  const [autoRes, runsRes, agentsRes] = await Promise.all([
    db
      .from("automations")
      .select("id, name, description, trigger_type, conditions, actions, status, version, run_count, last_run_at, updated_at")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false }),
    db
      .from("automation_runs")
      .select("id, automation_id, trigger_type, entity_type, entity_id, status, steps, error, created_at")
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("ai_agents")
      .select("id, name, status")
      .eq("workspace_id", ctx.workspaceId)
      .order("name", { ascending: true }),
  ]);

  const automations = (autoRes.data ?? []) as AutomationRow[];
  const runs = (runsRes.data ?? []) as RunRow[];
  const agents = (agentsRes.data ?? []).map((a) => ({
    id: String(a.id),
    name: String(a.name),
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Zap}
        title="Automações & Réguas Proativas"
        description="Gerencie regras de gatilho → condições → ações do CRM e réguas proativas de follow-up, aquecimento e reativação com segurança."
        breadcrumb={[{ label: "IA e Automação" }, { label: "Automações" }]}
      />
      <AutomationsTabs
        initialTab={initialTab}
        rulesCount={automations.length}
        rulesSlot={
          <AutomationsManager
            initial={automations}
            runs={runs}
            canEdit={ctx.can("automations", "U")}
            canPublish={ctx.can("automations", "P")}
          />
        }
        proactiveSlot={<ProactiveRulesManager agents={agents} />}
      />
    </div>
  );
}
