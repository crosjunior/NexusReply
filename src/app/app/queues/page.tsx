import Link from "next/link";
import { Layers, Lock } from "lucide-react";
import { getCrmContext, isAdminUser } from "@/lib/crm/context";
import { isWorkspaceModuleEnabled } from "@/lib/workspace/features";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page";
import { QueuesManager, type QueueMemberOption } from "@/components/queues/QueuesManager";
import type { QueueDetailRow } from "./actions";

export const dynamic = "force-dynamic";

export default async function QueuesPage() {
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
            As filas de atendimento não estão habilitadas para esta empresa no momento.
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

  const rawMembers = (mRes.data ?? []) as QueueMemberOption[];
  const memberIds = Array.from(new Set(rawMembers.map((m) => m.user_id).filter(Boolean)));
  const profileNameByUser = new Map<string, string>();
  if (memberIds.length > 0) {
    const { data: profiles } = await db
      .from("user_profiles")
      .select("user_id, full_name")
      .in("user_id", memberIds);
    for (const p of profiles ?? []) {
      const fullName = typeof p.full_name === "string" ? p.full_name.trim() : "";
      if (fullName) profileNameByUser.set(String(p.user_id), fullName);
    }
  }

  const members: QueueMemberOption[] = rawMembers
    .map((m) => {
      const rawDisplay = (m.display_name ?? "").trim();
      const nonEmailDisplay = rawDisplay && !rawDisplay.includes("@") ? rawDisplay : "";
      const fallbackPrefix = (m.email ?? "").split("@")[0]?.trim() || "";
      const resolvedName =
        profileNameByUser.get(m.user_id) || nonEmailDisplay || fallbackPrefix || m.email || "Profissional";
      return {
        ...m,
        display_name: resolvedName,
      };
    })
    .sort((a, b) => (a.display_name ?? "").localeCompare(b.display_name ?? "", "pt-BR"));

  const memberNameById = new Map(members.map((m) => [m.user_id, m.display_name]));
  queues = queues.map((q) => {
    if (q.responsible_user_id && memberNameById.has(q.responsible_user_id)) {
      return { ...q, responsible_name: memberNameById.get(q.responsible_user_id) ?? q.responsible_name };
    }
    return q;
  });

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
