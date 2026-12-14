import Link from "next/link";
import { Kanban, Settings2 } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import { loadMembers } from "@/lib/crm/members";
import { PageHeader } from "@/components/ui/page";
import { DealsBoard, type BoardDeal, type BoardStage } from "@/components/crm/DealsBoard";

export const dynamic = "force-dynamic";

export default async function DealsPage({ searchParams }: { searchParams: Promise<{ pipeline?: string }> }) {
  const [{ pipeline: pipelineParam }, ctx] = await Promise.all([searchParams, getCrmContext()]);
  await ensureCrmDefaults(ctx.workspaceId);
  const db = admin();

  const fetchStages = (pipelineId: string) =>
    db
      .from("pipeline_stages")
      .select("id, name, position, probability, color, max_days, required_fields, is_won, is_lost, exit_criteria")
      .eq("pipeline_id", pipelineId)
      .order("position")
      .limit(50);

  const fetchDeals = async (pipelineId: string) => {
    const baseCols =
      "id, title, value, recurring_value, probability, stage_id, status, source, conversation_id, contact_id, company_id, owner_user_id, expected_close_date, stage_entered_at, created_at, lost_reason";
    const withOrigin = await db
      .from("deals")
      .select(`${baseCols}, contacts(name, username, phone_number, channel, origin), companies(name, trade_name)`)
      .eq("workspace_id", ctx.workspaceId)
      .eq("pipeline_id", pipelineId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(250);
    if (!withOrigin.error) return withOrigin;
    return db
      .from("deals")
      .select(`${baseCols}, contacts(name, username, phone_number, channel), companies(name, trade_name)`)
      .eq("workspace_id", ctx.workspaceId)
      .eq("pipeline_id", pipelineId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(250);
  };

  const [pipelinesRes, contactsRes, companiesRes, members, preStagesRes, preDealsRes] = await Promise.all([
    db
      .from("pipelines")
      .select("id, name, is_default, kind")
      .eq("workspace_id", ctx.workspaceId)
      .eq("archived", false)
      .order("is_default", { ascending: false })
      .order("position")
      .limit(50),
    db.from("contacts").select("id, name, username, phone_number").eq("workspace_id", ctx.workspaceId).order("name").limit(150),
    db.from("companies").select("id, name, trade_name").eq("workspace_id", ctx.workspaceId).is("deleted_at", null).order("name").limit(150),
    loadMembers(ctx.workspaceId),
    pipelineParam ? fetchStages(pipelineParam) : Promise.resolve(null),
    pipelineParam ? fetchDeals(pipelineParam) : Promise.resolve(null),
  ]);

  const pipelines = pipelinesRes.data ?? [];
  const current = pipelines.find((p) => p.id === pipelineParam) ?? pipelines[0];
  const usedPrefetched = Boolean(current && pipelineParam && current.id === pipelineParam);

  const [stagesRes, dealsRes] = usedPrefetched
    ? [preStagesRes ?? { data: [] }, preDealsRes ?? { data: [] }]
    : current
      ? await Promise.all([fetchStages(current.id), fetchDeals(current.id)])
      : [{ data: [] }, { data: [] }];

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <PageHeader
        icon={Kanban}
        title="Funis e negócios"
        description="Kanban com guardrails por etapa, aging, total ponderado e previsão de receita."
        breadcrumb={[{ label: "CRM" }, { label: "Funis" }]}
        actions={
          ctx.can("pipelines", "U") ? (
            <Link href="/app/deals/pipelines" className="btn-secondary text-xs">
              <Settings2 className="h-4 w-4" /> Configurar funis
            </Link>
          ) : null
        }
      />
      {current ? (
        <DealsBoard
          pipelines={(pipelines ?? []).map((p) => ({ id: p.id, name: p.name }))}
          pipelineId={current.id}
          stages={(stagesRes.data ?? []) as BoardStage[]}
          deals={(dealsRes.data ?? []) as unknown as BoardDeal[]}
          contacts={(contactsRes.data ?? []).map((c) => ({ id: c.id, label: c.name || (c.username ? `@${c.username}` : c.phone_number) || "Contato" }))}
          companies={(companiesRes.data ?? []).map((c) => ({ id: c.id, label: c.trade_name || c.name }))}
          members={members.map((m) => ({ id: m.user_id, label: m.name }))}
          currentUserId={ctx.userId}
          canCreate={ctx.can("deals", "C")}
        />
      ) : (
        <p className="text-sm text-zinc-500">Nenhum funil configurado.</p>
      )}
    </div>
  );
}
