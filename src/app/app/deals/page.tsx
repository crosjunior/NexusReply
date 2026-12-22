import Link from "next/link";
import { after } from "next/server";
import { Kanban, Settings2 } from "lucide-react";
import { getCrmContext, isAdminUser } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import { loadMembers } from "@/lib/crm/members";
import { PageHeader } from "@/components/ui/page";
import { DealsBoard, type BoardDeal, type BoardStage } from "@/components/crm/DealsBoard";

export const dynamic = "force-dynamic";

export default async function DealsPage({ searchParams }: { searchParams: Promise<{ pipeline?: string }> }) {
  const [{ pipeline: pipelineParam }, ctx] = await Promise.all([searchParams, getCrmContext()]);
  const db = admin();

  const baseCols =
    "id, pipeline_id, title, value, recurring_value, probability, stage_id, status, source, conversation_id, contact_id, company_id, owner_user_id, expected_close_date, stage_entered_at, created_at, lost_reason";

  const fetchDeals = async (pipelineId?: string) => {
    let q = db
      .from("deals")
      .select(`${baseCols}, contacts(name, username, phone_number, channel, origin), companies(name, trade_name)`)
      .eq("workspace_id", ctx.workspaceId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(250);
    if (pipelineId) q = q.eq("pipeline_id", pipelineId);
    const withOrigin = await q;
    if (!withOrigin.error) return withOrigin;

    let fb = db
      .from("deals")
      .select(`${baseCols}, contacts(name, username, phone_number, channel), companies(name, trade_name)`)
      .eq("workspace_id", ctx.workspaceId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(250);
    if (pipelineId) fb = fb.eq("pipeline_id", pipelineId);
    return fb;
  };

  // Onda única paralela: busca pipelines + stages do workspace + deals (sem bloquear em ensureCrmDefaults)
  const [pipelinesRes, allStagesRes, initialDealsRes, contactsRes, companiesRes, members] = await Promise.all([
    db
      .from("pipelines")
      .select("id, name, is_default, kind")
      .eq("workspace_id", ctx.workspaceId)
      .eq("archived", false)
      .order("is_default", { ascending: false })
      .order("position")
      .limit(50),
    db
      .from("pipeline_stages")
      .select("id, pipeline_id, name, position, probability, color, max_days, required_fields, is_won, is_lost, exit_criteria")
      .eq("workspace_id", ctx.workspaceId)
      .order("position")
      .limit(200),
    fetchDeals(pipelineParam || undefined),
    db.from("contacts").select("id, name, username, phone_number").eq("workspace_id", ctx.workspaceId).order("name").limit(150),
    db.from("companies").select("id, name, trade_name").eq("workspace_id", ctx.workspaceId).is("deleted_at", null).order("name").limit(150),
    loadMembers(ctx.workspaceId),
  ]);

  let pipelines = pipelinesRes.data ?? [];
  let allStages = allStagesRes.data ?? [];

  if (pipelines.length === 0) {
    await ensureCrmDefaults(ctx.workspaceId);
    const [p2, s2] = await Promise.all([
      db
        .from("pipelines")
        .select("id, name, is_default, kind")
        .eq("workspace_id", ctx.workspaceId)
        .eq("archived", false)
        .order("is_default", { ascending: false })
        .order("position")
        .limit(50),
      db
        .from("pipeline_stages")
        .select("id, pipeline_id, name, position, probability, color, max_days, required_fields, is_won, is_lost, exit_criteria")
        .eq("workspace_id", ctx.workspaceId)
        .order("position")
        .limit(200),
    ]);
    pipelines = p2.data ?? [];
    allStages = s2.data ?? [];
  } else {
    after(() => ensureCrmDefaults(ctx.workspaceId));
  }

  const current = pipelines.find((p) => p.id === pipelineParam) ?? pipelines[0];
  const stages = current ? allStages.filter((s) => s.pipeline_id === current.id) : [];

  let dealsRows = (initialDealsRes.data ?? []) as Array<{ pipeline_id?: string | null } & Record<string, unknown>>;
  if (current) {
    if (!pipelineParam && pipelines.length > 1 && dealsRows.length >= 250) {
      // Se workspace tem >250 negócios distribuídos em vários funis, faz fetch focado no funil padrão
      const focused = await fetchDeals(current.id);
      dealsRows = (focused.data ?? []) as typeof dealsRows;
    } else if (!pipelineParam) {
      dealsRows = dealsRows.filter((d) => d.pipeline_id === current.id);
    }
  }

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <PageHeader
        icon={Kanban}
        title="Funis e negócios"
        description="Kanban com guardrails por etapa, aging, total ponderado e previsão de receita."
        breadcrumb={[{ label: "CRM" }, { label: "Funis" }]}
        actions={
          isAdminUser(ctx) ? (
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
          stages={stages as unknown as BoardStage[]}
          deals={dealsRows as unknown as BoardDeal[]}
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
