import { Settings2 } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import { PageHeader } from "@/components/ui/page";
import { PipelineConfigurator, type PipelineWithStages } from "@/components/crm/PipelineConfigurator";

export const dynamic = "force-dynamic";

export default async function PipelinesConfigPage() {
  const ctx = await getCrmContext();
  await ensureCrmDefaults(ctx.workspaceId);
  const { data } = await admin()
    .from("pipelines")
    .select("id, name, objective, kind, is_default, archived, pipeline_stages(id, name, position, probability, color, max_days, entry_criteria, exit_criteria, required_fields, requires_approval, is_won, is_lost)")
    .eq("workspace_id", ctx.workspaceId)
    .order("is_default", { ascending: false })
    .order("created_at");

  const pipelines = (data ?? []).map((p) => ({
    ...p,
    pipeline_stages: [...((p.pipeline_stages as PipelineWithStages["pipeline_stages"]) ?? [])].sort((a, b) => a.position - b.position),
  })) as PipelineWithStages[];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Settings2}
        title="Configuração de funis"
        description="Crie funis por template (produtos, serviços, sucesso do cliente) e edite etapas, probabilidades, limites de permanência e critérios."
        breadcrumb={[{ label: "CRM" }, { label: "Funis", href: "/app/deals" }, { label: "Configuração" }]}
      />
      <PipelineConfigurator pipelines={pipelines} canEdit={ctx.can("pipelines", "U")} />
    </div>
  );
}
