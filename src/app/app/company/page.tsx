import { Building } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import { loadGroupsAndRequestsForUser, loadUserProfile } from "@/lib/company/multi-company";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page";
import {
  CompanyAdminManager,
  type AuditRow,
  type CompanyWorkspace,
  type CustomFieldRow,
  type MemberRow,
  type PrivacyRow,
  type QueueRow,
  type SlaRow,
  type TeamRow,
} from "@/components/company/CompanyAdminManager";

export const dynamic = "force-dynamic";

export default async function CompanyAdminPage({
  searchParams,
}: {
  searchParams?: Promise<{ aba?: string; mfa_enroll?: string }>;
}) {
  const sp = (await searchParams) ?? {};
  const ctx = await getCrmContext();
  await ensureCrmDefaults(ctx.workspaceId);
  const db = admin();
  const isCompanyAdmin = !ctx.isReadOnlyGroupViewer && (ctx.profile === "administrador" || ctx.isSuperAdmin);

  const wsSelectWithSlug = await db
    .from("workspaces")
    .select("id, name, slug, legal_name, trade_name, cnpj, segment, company_size, service_nature, website, phone, contact_email, dpo_name, dpo_email, privacy_policy_url, terms_url, timezone, brand, settings")
    .eq("id", ctx.workspaceId)
    .single();
  const wsRes = !wsSelectWithSlug.error
    ? wsSelectWithSlug
    : await db
        .from("workspaces")
        .select("id, name, legal_name, trade_name, cnpj, segment, company_size, service_nature, website, phone, contact_email, dpo_name, dpo_email, privacy_policy_url, terms_url, timezone, brand, settings")
        .eq("id", ctx.workspaceId)
        .single();

  const [teamsRes, queuesRes, membersRes, slasRes, cfRes, privRes, auditRes, userProfile, groupsData] =
    await Promise.all([
      db.from("teams").select("id, name, kind, description, capacity").eq("workspace_id", ctx.workspaceId).order("name"),
      db.from("queues").select("id, name, description, channels, is_default").eq("workspace_id", ctx.workspaceId).order("name"),
      db
        .from("workspace_members")
        .select("user_id, email, display_name, job_title, access_profile, status, team_id, capacity")
        .eq("workspace_id", ctx.workspaceId),
      db
        .from("sla_policies")
        .select("id, name, priority, first_response_minutes, resolution_minutes")
        .eq("workspace_id", ctx.workspaceId)
        .order("first_response_minutes"),
      db
        .from("custom_field_definitions")
        .select("id, object, key, label, field_type, required, sensitive, options")
        .eq("workspace_id", ctx.workspaceId)
        .order("object"),
      db
        .from("privacy_requests")
        .select("id, requester_name, requester_email, type, status, due_at, notes, created_at")
        .eq("workspace_id", ctx.workspaceId)
        .order("created_at", { ascending: false })
        .limit(50),
      db
        .from("audit_logs")
        .select("id, actor_email, action, entity, summary, severity, created_at")
        .eq("workspace_id", ctx.workspaceId)
        .order("created_at", { ascending: false })
        .limit(100),
      loadUserProfile(ctx.userId, ctx.userEmail),
      loadGroupsAndRequestsForUser(ctx.userId, ctx.workspaceId, isCompanyAdmin),
    ]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Building}
        title="Administração da Empresa"
        description="Cadastro institucional, grupos (workspaces), perfil de usuário, marca/white-label, equipes, RBAC, SLA, LGPD e auditoria."
        breadcrumb={[{ label: "Empresa e Governança" }, { label: "Administração da Empresa" }]}
      />
      <CompanyAdminManager
        workspace={wsRes.data as CompanyWorkspace}
        teams={(teamsRes.data ?? []) as TeamRow[]}
        queues={(queuesRes.data ?? []) as QueueRow[]}
        members={(membersRes.data ?? []) as MemberRow[]}
        slas={(slasRes.data ?? []) as SlaRow[]}
        customFields={(cfRes.data ?? []) as CustomFieldRow[]}
        privacyRequests={(privRes.data ?? []) as PrivacyRow[]}
        auditLogs={(auditRes.data ?? []) as AuditRow[]}
        canManageCompany={ctx.can("company_profile", "U")}
        canManageUsers={ctx.can("users", "U")}
        accessibleCompanies={ctx.accessibleCompanies}
        companyAccessLevel={ctx.companyAccessLevel}
        isReadOnlyGroupViewer={ctx.isReadOnlyGroupViewer}
        isCompanyAdmin={isCompanyAdmin}
        userProfile={userProfile}
        groupsData={groupsData}
        initialTab={sp.aba}
        autoHighlightMfa={sp.mfa_enroll === "1"}
        currentUserId={ctx.userId}
        canViewAudit={ctx.can("audit", "R")}
      />
    </div>
  );
}
