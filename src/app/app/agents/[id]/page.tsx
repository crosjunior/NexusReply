import { admin } from "@/lib/supabase/admin";
import { getCrmContext } from "@/lib/crm/context";
import { isGlobalModuleEnabled } from "@/lib/workspace/global-modules";
import { notFound } from "next/navigation";
import { AgentEditor } from "@/components/agents/AgentEditor";
import type { AgentData } from "@/lib/agents/types";

export default async function EditAgentPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await getCrmContext();
  const isCompanyAdmin = ctx.profile === "administrador" || ctx.isSuperAdmin;
  const scopeIds = Array.from(
    new Set([ctx.workspaceId, ...ctx.selectedWorkspaceIds].filter(Boolean)),
  );
  const db = admin();

  const agentRes = await db
    .from("ai_agents")
    .select("*")
    .eq("id", id)
    .in("workspace_id", scopeIds)
    .maybeSingle();

  if (agentRes.error || !agentRes.data) {
    notFound();
  }

  const agent = agentRes.data as unknown as AgentData;
  const agentWorkspaceId = String(agentRes.data.workspace_id);

  const [kbRes, calRes, wsRes] = await Promise.all([
    db
      .from("knowledge_bases")
      .select("id, name, category, description, knowledge_documents(count)")
      .eq("workspace_id", agentWorkspaceId)
      .is("archived_at", null),
    db
      .from("calendar_connections")
      .select("id, provider, account_email")
      .eq("workspace_id", agentWorkspaceId)
      .eq("status", "active"),
    agentWorkspaceId === ctx.workspaceId
      ? Promise.resolve({ data: { settings: ctx.settings } })
      : db.from("workspaces").select("settings").eq("id", agentWorkspaceId).maybeSingle(),
  ]);

  const relationshipEnabled = isGlobalModuleEnabled(
    (wsRes.data?.settings as Record<string, unknown> | null) ?? null,
    "relationship",
  );

  const knowledgeBases = (kbRes.data ?? []).map((b) => ({
    id: b.id,
    name: b.name,
    category: b.category,
    description: b.description,
    docsCount:
      (b.knowledge_documents as unknown as Array<{ count: number }>)?.[0]
        ?.count ?? 0,
  }));

  const calendars = calRes.data ?? [];

  return (
    <AgentEditor
      agent={agent}
      knowledgeBases={knowledgeBases}
      calendars={calendars}
      isCompanyAdmin={isCompanyAdmin}
      relationshipEnabled={relationshipEnabled}
    />
  );
}
