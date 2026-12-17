import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import {
  evaluateErrorCenterAccess,
  listErrorCatalog,
  listErrorTickets,
} from "@/lib/errors/service";
import { getTechSupportEmail } from "@/lib/errors/types";
import { getPlatformBrandConfig } from "@/lib/platform/brand";
import { ErrorManagementCenter } from "@/components/admin/ErrorManagementCenter";

export const dynamic = "force-dynamic";

export default async function AdminErrorsPage({
  searchParams,
}: {
  searchParams?: Promise<{ id?: string; aba?: string }>;
}) {
  const [resolvedSp, session] = await Promise.all([
    searchParams ?? Promise.resolve({} as { id?: string; aba?: string }),
    requireSession(),
  ]);

  const access = evaluateErrorCenterAccess({
    email: session.user.email,
    isSuperAdmin: session.workspace.isSuperAdmin,
    isReadOnlyGroupViewer: session.isReadOnlyGroupViewer,
    accessProfile: session.accessProfile,
    role: session.role,
  });

  if (!access.allowed || access.scope === "none") {
    redirect("/app");
  }

  const db = admin();
  const [ticketsRes, catalogRes, brand, workspacesRes] = await Promise.all([
    listErrorTickets({
      scope: access.scope,
      workspaceId: session.workspaceId,
      limit: 200,
    }),
    listErrorCatalog(),
    getPlatformBrandConfig().catch(() => ({ appName: "NexusCRM", logoUrl: null })),
    access.scope === "platform"
      ? db.from("workspaces").select("id, name").order("name", { ascending: true }).limit(300)
      : Promise.resolve({ data: [{ id: session.workspaceId, name: session.workspaceName }] }),
  ]);

  const workspaces = ((workspacesRes.data ?? []) as Array<{ id: string; name: string }>).map((w) => ({
    id: String(w.id),
    name: String(w.name || "Empresa"),
  }));

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-100 text-red-700">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-zinc-900">
                Central de Gestão de Erros e Suporte Técnico
              </h1>
              <p className="text-xs text-zinc-500">
                {access.scope === "platform"
                  ? "Visão global da plataforma • Todas as empresas"
                  : `Visão administrativa da empresa • ${session.workspaceName}`}{" "}
                • Alerta automático para{" "}
                <span className="font-semibold text-zinc-700">{getTechSupportEmail()}</span>
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={access.scope === "platform" ? "/app/admin" : "/app/company"}
            className="btn-secondary text-xs"
          >
            <ArrowLeft className="h-4 w-4" />
            {access.scope === "platform" ? "Voltar ao Console Global" : "Voltar à Administração"}
          </Link>
        </div>
      </div>

      <ErrorManagementCenter
        scope={access.scope}
        currentWorkspaceId={session.workspaceId}
        currentWorkspaceName={session.workspaceName}
        platformAppName={brand.appName}
        supportEmail={getTechSupportEmail()}
        workspaces={workspaces}
        initialTickets={ticketsRes.tickets}
        initialCatalog={catalogRes.entries}
        initialSelectedTicketId={resolvedSp?.id ?? null}
        initialTab={resolvedSp?.aba === "catalogo" ? "catalog" : "tickets"}
        migrationPending={ticketsRes.migrationPending || catalogRes.migrationPending}
      />
    </div>
  );
}
