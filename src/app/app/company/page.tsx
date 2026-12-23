import Link from "next/link";
import { Building, ShieldAlert } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import { loadGroupsAndRequestsForUser, loadUserProfile } from "@/lib/company/multi-company";
import { listTicketCategories } from "@/app/app/tickets/category-actions";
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
  const [resolvedSp, ctx] = await Promise.all([
    searchParams ?? Promise.resolve({} as { aba?: string; mfa_enroll?: string }),
    getCrmContext(),
  ]);
  const sp = resolvedSp ?? {};
  await ensureCrmDefaults(ctx.workspaceId);
  const db = admin();
  const isCompanyAdmin = !ctx.isReadOnlyGroupViewer && (ctx.profile === "administrador" || ctx.isSuperAdmin);

  const [wsRes, teamsRes, queuesRes, membersRes, slasRes, cfRes, privRes, auditRes, userProfile, groupsData, ticketCategories] =
    await Promise.all([
      (async () => {
        const withSlug = await db
          .from("workspaces")
          .select("id, name, slug, legal_name, trade_name, cnpj, segment, company_size, service_nature, website, phone, contact_email, dpo_name, dpo_email, privacy_policy_url, terms_url, timezone, brand, settings")
          .eq("id", ctx.workspaceId)
          .single();
        if (!withSlug.error) return withSlug;
        return db
          .from("workspaces")
          .select("id, name, legal_name, trade_name, cnpj, segment, company_size, service_nature, website, phone, contact_email, dpo_name, dpo_email, privacy_policy_url, terms_url, timezone, brand, settings")
          .eq("id", ctx.workspaceId)
          .single();
      })(),
      db.from("teams").select("id, name, kind, description, capacity, manager_user_id, business_hours").eq("workspace_id", ctx.workspaceId).order("name").limit(100),
      db.from("queues").select("id, name, description, channels, is_default").eq("workspace_id", ctx.workspaceId).order("name").limit(100),
      db
        .from("workspace_members")
        .select("user_id, email, display_name, job_title, access_profile, status, team_id, capacity")
        .eq("workspace_id", ctx.workspaceId)
        .limit(200),
      (async () => {
        const withMeta = await db
          .from("sla_policies")
          .select("id, name, priority, description, criteria, first_response_minutes, resolution_minutes")
          .eq("workspace_id", ctx.workspaceId)
          .order("first_response_minutes")
          .limit(50);
        if (!withMeta.error) return withMeta;
        return db
          .from("sla_policies")
          .select("id, name, priority, first_response_minutes, resolution_minutes")
          .eq("workspace_id", ctx.workspaceId)
          .order("first_response_minutes")
          .limit(50);
      })(),
      db
        .from("custom_field_definitions")
        .select("id, object, key, label, field_type, required, sensitive, options")
        .eq("workspace_id", ctx.workspaceId)
        .order("object")
        .limit(200),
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
      listTicketCategories(ctx.workspaceId),
    ]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <PageHeader
        icon={Building}
        title="Administração da Empresa"
        description="Cadastro institucional, grupos (workspaces), perfil de usuário, marca/white-label, equipes, RBAC, SLA, LGPD e auditoria."
        breadcrumb={[{ label: "Empresa e Governança" }, { label: "Administração da Empresa" }]}
        actions={
          isCompanyAdmin ? (
            <Link
              href="/app/admin/errors"
              className="btn-secondary text-xs border-rose-200 text-rose-700 hover:bg-rose-50"
            >
              <ShieldAlert className="h-4 w-4 text-rose-600" /> Central de Erros e Suporte
            </Link>
          ) : undefined
        }
      />
      <CompanyAdminManager
        workspace={wsRes.data as CompanyWorkspace}
        teams={(teamsRes.data ?? []) as TeamRow[]}
        queues={(queuesRes.data ?? []) as QueueRow[]}
        members={(membersRes.data ?? []) as MemberRow[]}
        slas={((slasRes.data ?? []) as Record<string, unknown>[]).map((row) => {
          const settingsMeta = (
            (wsRes.data?.settings as Record<string, unknown> | null | undefined)?.sla_policy_meta as
              | Record<string, { description?: string | null; criteria?: string[] }>
              | undefined
          )?.[String(row.id)];
          const rawCriteria = Array.isArray(row.criteria)
            ? row.criteria
            : Array.isArray(settingsMeta?.criteria)
              ? settingsMeta.criteria
              : [];
          return {
            id: String(row.id),
            name: String(row.name),
            priority: row.priority as SlaRow["priority"],
            description:
              typeof row.description === "string"
                ? row.description
                : (settingsMeta?.description ?? null),
            criteria: rawCriteria.map((c) => String(c ?? "").trim()).filter(Boolean),
            first_response_minutes: Number(row.first_response_minutes) || 60,
            resolution_minutes: Number(row.resolution_minutes) || 480,
          } satisfies SlaRow;
        })}
        customFields={(cfRes.data ?? []) as CustomFieldRow[]}
        ticketCategories={ticketCategories}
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
