import { requireSession } from "@/lib/supabase/server";
import { getCrmContext, isAdminUser, canTransferContacts } from "@/lib/crm/context";
import { loadOwnershipOptionsForUser } from "@/lib/company/multi-company";
import { workspaceRoleMembersCache } from "@/lib/cache/server-ttl";
import { admin } from "@/lib/supabase/admin";
import { ContactsManager, type TeamMemberOption } from "@/components/contacts/ContactsManager";
import { listActiveWaSenders, type CrmContact } from "./actions";
import { listMessageTemplates } from "../templates/actions";

export const dynamic = "force-dynamic";

const CONTACT_LIST_COLUMNS =
  "id, workspace_id, channel, origin, username, name, email, phone_number, igsid, wa_jid, profile_pic, company, birth_date, address, lead_source, social_links, interest, responsible, owner_user_id, lead_status, deleted_at, notes, tags, fields, wa_trusted_until, wa_revoked_at, wa_access_requested_at, last_interaction_at, created_at";

export default async function ContactsPage() {
  const [{ user, workspaceId, activeSlug }, ctx] = await Promise.all([requireSession(), getCrmContext()]);
  const scopeIds = ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [workspaceId];
  const isWorkspaceMode = ctx.viewMode === "workspace";
  const db = admin();

  const cachedRoleMembers =
    scopeIds.length === 1
      ? (workspaceRoleMembersCache.get(scopeIds[0]) as Array<TeamMemberOption & { status?: string }> | undefined)
      : undefined;

  const [contactsRes, tplRes, waSenders, teamMembers, ownershipOptions, wonDealsRes] = await Promise.all([
    (async () => {
      const res = await db
        .from("contacts")
        .select(CONTACT_LIST_COLUMNS)
        .in("workspace_id", scopeIds)
        .order("last_interaction_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(300);
      if (!res.error) return res;
      return db
        .from("contacts")
        .select(
          "id, workspace_id, channel, username, name, email, phone_number, igsid, wa_jid, profile_pic, company, birth_date, address, lead_source, social_links, interest, responsible, owner_user_id, lead_status, deleted_at, notes, tags, fields, last_interaction_at, created_at",
        )
        .in("workspace_id", scopeIds)
        .order("last_interaction_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(300);
    })(),
    listMessageTemplates(),
    listActiveWaSenders(scopeIds),
    cachedRoleMembers
      ? Promise.resolve(
          cachedRoleMembers
            .filter((m) => (m.status ?? "active") === "active")
            .map(({ user_id, display_name, email, job_title }) => ({ user_id, display_name, email, job_title }))
            .sort((a, b) => (a.display_name || "").localeCompare(b.display_name || "", "pt-BR")),
        )
      : db
          .from("workspace_members")
          .select("user_id, display_name, email, job_title")
          .in("workspace_id", scopeIds)
          .eq("status", "active")
          .order("display_name", { ascending: true })
          .limit(300)
          .then(({ data }) => {
            const byUser = new Map<string, TeamMemberOption>();
            for (const row of (data ?? []) as TeamMemberOption[]) {
              if (!byUser.has(row.user_id)) byUser.set(row.user_id, row);
            }
            return Array.from(byUser.values());
          }),
    loadOwnershipOptionsForUser(ctx),
    db
      .from("deals")
      .select("contact_id")
      .in("workspace_id", scopeIds)
      .eq("status", "won")
      .is("deleted_at", null)
      .not("contact_id", "is", null)
      .limit(2000),
  ]);

  const wonContactIds = Array.from(
    new Set(
      ((wonDealsRes.data ?? []) as Array<{ contact_id: string | null }>)
        .map((r) => r.contact_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const contacts = (contactsRes.data ?? []) as CrmContact[];
  const defaultResponsible = user.email?.split("@")[0] || "Equipe";

  return (
    <ContactsManager
      initialContacts={contacts}
      templates={tplRes.templates}
      waSenders={waSenders}
      defaultResponsible={defaultResponsible}
      currentUserId={ctx.userId}
      isAdmin={isAdminUser(ctx)}
      canTransfer={canTransferContacts(ctx)}
      wonContactIds={wonContactIds}
      teamMembers={teamMembers}
      ownershipOptions={ownershipOptions}
      isWorkspaceMode={isWorkspaceMode}
      companyNameById={ctx.companyNameById}
      activeSlug={activeSlug}
    />
  );
}
