import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { signOut } from "./actions";
import { Clock, AlertTriangle, Lock } from "lucide-react";
import { Sidebar } from "@/components/layout/Sidebar";
import { MobileNav } from "@/components/layout/MobileNav";
import { TopBar } from "@/components/layout/TopBar";
import { NAV_GROUPS } from "@/components/layout/nav-config";
import { can, normalizeProfile, PROFILES } from "@/lib/crm/rbac";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { workspaceName, user, workspace, workspaceId } = await requireSession();

  // Se o usuário estiver bloqueado pelo administrador
  if (workspace.isBlocked) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 p-6 text-center">
        <div className="card max-w-md p-8 shadow-lg">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-600">
            <Lock className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-xl font-bold text-zinc-900">Acesso Suspenso</h2>
          <p className="mt-2 text-sm text-zinc-600">
            Sua conta está suspensa temporariamente pelo administrador do sistema.
          </p>
          <div className="mt-6 rounded-lg bg-zinc-100 p-3 text-xs text-zinc-500 font-mono">
            ID: {workspace.id}
          </div>
          <p className="mt-4 text-xs text-zinc-500">
            Para reativar seu acesso, entre em contato com <span className="font-semibold text-zinc-800">carlos@conexaoagil.com.br</span>
          </p>
          <form action={signOut} className="mt-6">
            <button className="btn-secondary w-full">Sair da Conta</button>
          </form>
        </div>
      </div>
    );
  }

  const db = admin();
  const [memberRes, wsRes, unreadRes] = await Promise.all([
    db
      .from("workspace_members")
      .select("role, access_profile, email")
      .eq("workspace_id", workspaceId)
      .eq("user_id", user.id)
      .maybeSingle(),
    db.from("workspaces").select("brand").eq("id", workspaceId).maybeSingle(),
    db
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .or(`user_id.is.null,user_id.eq.${user.id}`)
      .is("read_at", null),
  ]);

  // Mantém o e-mail do membro sincronizado (usado em atribuições e automações)
  if (memberRes.data && !memberRes.data.email && user.email) {
    await db
      .from("workspace_members")
      .update({ email: user.email.toLowerCase() })
      .eq("workspace_id", workspaceId)
      .eq("user_id", user.id);
  }

  const profile = workspace.isSuperAdmin
    ? "administrador"
    : normalizeProfile(memberRes.data?.access_profile as string | undefined, memberRes.data?.role as string | undefined);
  const profileLabel = PROFILES.find((p) => p.key === profile)?.name ?? "Administrador";

  // Menu e cards aparecem apenas se o perfil possuir leitura no recurso (PRD §2.7.18)
  const allowed = NAV_GROUPS.flatMap((g) => g.items)
    .filter((i) => !i.superAdminOnly && (!i.resource || can(profile, i.resource, "R") || can(profile, i.resource, "C")))
    .map((i) => i.href);

  const brandColor = ((wsRes.data?.brand as { primary_color?: string } | null)?.primary_color ?? null) || null;

  return (
    <div className="flex h-full flex-col md:flex-row">
      <Sidebar
        allowed={allowed}
        workspaceName={workspaceName}
        isSuperAdmin={workspace.isSuperAdmin}
        profileLabel={profileLabel}
        brandColor={brandColor}
      />

      <main className="min-h-0 flex-1 overflow-y-auto pb-16 md:pb-0 flex flex-col">
        <TopBar userEmail={user.email ?? ""} unreadCount={unreadRes.count ?? 0} signOutAction={signOut} />

        {/* Banner de Período de Teste Gratuito */}
        {!workspace.isUnlimited && (
          <div
            className={`px-4 py-2 text-xs font-medium flex items-center justify-between border-b ${
              workspace.isTrialExpired
                ? "bg-amber-50 border-amber-200 text-amber-900"
                : "bg-blue-50 border-blue-200 text-blue-900"
            }`}
          >
            <div className="flex items-center gap-2">
              {workspace.isTrialExpired ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    <strong>Período de teste gratuito expirado.</strong> Seus fluxos existentes continuam salvos. Para desbloquear novos fluxos e WhatsApp, fale com o administrador.
                  </span>
                </>
              ) : (
                <>
                  <Clock className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>
                    Período de Teste Gratuito: <strong>{workspace.daysLeft} dias restantes</strong> (limite: 1 fluxo • 1 conta Instagram).
                  </span>
                </>
              )}
            </div>
            <a
              href="mailto:carlos@conexaoagil.com.br?subject=Upgrade%20NexusReply%20-%20Plano%20VIP"
              className="ml-3 shrink-0 rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-800 shadow-xs hover:bg-zinc-100 border border-zinc-200"
            >
              Liberar Ilimitado
            </a>
          </div>
        )}

        <div className="flex-1">{children}</div>
      </main>

      <MobileNav allowed={allowed} isSuperAdmin={workspace.isSuperAdmin} />
    </div>
  );
}
