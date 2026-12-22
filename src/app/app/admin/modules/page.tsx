import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Blocks } from "lucide-react";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { isPlatformSuperAdmin } from "@/lib/platform/super-admin";
import { getEnabledGlobalModules } from "@/lib/workspace/global-modules";
import {
  AdminModulesManager,
  type AdminModuleEmpreendimentoRow,
  type AdminModuleWorkspaceRow,
} from "@/components/admin/AdminModulesManager";

export const dynamic = "force-dynamic";

export default async function AdminModulesPage() {
  const { user, workspace } = await requireSession();

  if (!workspace.isSuperAdmin || !isPlatformSuperAdmin(user.email)) {
    redirect("/app");
  }

  const db = admin();
  const [wsRes, authUsersRes, empsRes] = await Promise.all([
    db
      .from("workspaces")
      .select("id, name, trade_name, slug, owner_id, settings, is_active, created_at")
      .order("name", { ascending: true }),
    db.auth.admin.listUsers({ perPage: 1000 }),
    db
      .from("empreendimentos")
      .select("id, workspace_id, nome, slug, ativo, modulo_relacionamento")
      .order("nome", { ascending: true })
      .then((res) => (res.error ? { data: [] as Array<Record<string, unknown>> } : res)),
  ]);

  const emailMap = new Map<string, string>();
  for (const u of authUsersRes.data?.users ?? []) {
    if (u.id && u.email) emailMap.set(u.id, u.email);
  }

  const wsNameMap = new Map<string, string>();
  const rows: AdminModuleWorkspaceRow[] = (wsRes.data ?? []).map((w) => {
    const label = String(w.trade_name || w.name || "Empresa");
    wsNameMap.set(String(w.id), label);
    return {
      workspaceId: String(w.id),
      workspaceName: label,
      slug: w.slug ? String(w.slug) : null,
      ownerEmail: emailMap.get(String(w.owner_id)) || "sem-email",
      isActive: w.is_active !== false,
      modules: getEnabledGlobalModules(w.settings),
    };
  });

  const empreendimentoRows: AdminModuleEmpreendimentoRow[] = (empsRes.data ?? []).map((e) => ({
    id: String(e.id),
    nome: String(e.nome ?? "Empreendimento"),
    slug: String(e.slug ?? ""),
    workspaceName: wsNameMap.get(String(e.workspace_id ?? "")) || "Workspace",
    ativo: e.ativo !== false,
    relationshipEnabled: Boolean(e.modulo_relacionamento),
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/app/admin"
            className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-800 mb-2 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Console Global
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
              <Blocks className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-zinc-900">Módulos por Empresa e Empreendimento</h1>
              <p className="text-sm text-zinc-500">
                Decida individualmente quais empresas e empreendimentos têm acesso aos módulos opcionais da plataforma, incluindo o módulo de Relacionamento.
              </p>
            </div>
          </div>
        </div>
      </div>

      <AdminModulesManager initialWorkspaces={rows} initialEmpreendimentos={empreendimentoRows} />
    </div>
  );
}
