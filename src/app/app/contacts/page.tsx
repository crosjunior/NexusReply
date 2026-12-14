import { requireSession } from "@/lib/supabase/server";
import { getCrmContext, isAdminUser } from "@/lib/crm/context";
import { loadOwnershipOptionsForUser } from "@/lib/company/multi-company";
import { workspaceRoleMembersCache } from "@/lib/cache/server-ttl";
import { admin } from "@/lib/supabase/admin";
import { ContactsManager, type TeamMemberOption } from "@/components/contacts/ContactsManager";
import { listActiveWaSenders, type CrmContact } from "./actions";
import { listMessageTemplates } from "../templates/actions";

export const dynamic = "force-dynamic";

const CONTACT_LIST_COLUMNS =
  "id, workspace_id, channel, origin, username, name, email, phone_number, igsid, wa_jid, profile_pic, company, birth_date, address, lead_source, social_links, interest, responsible, owner_user_id, lead_status, deleted_at, notes, tags, fields, last_interaction_at, created_at";

export default async function ContactsPage() {
  const [{ user, workspaceId }, ctx] = await Promise.all([requireSession(), getCrmContext()]);
  const db = admin();

  const cachedRoleMembers = workspaceRoleMembersCache.get(workspaceId) as
    | Array<TeamMemberOption & { status?: string }>
    | undefined;

  const [contactsRes, tplRes, waSenders, teamMembers, ownershipOptions] = await Promise.all([
    (async () => {
      const res = await db
        .from("contacts")
        .select(CONTACT_LIST_COLUMNS)
        .eq("workspace_id", workspaceId)
        .order("last_interaction_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(200);
      if (!res.error) return res;
      return db
        .from("contacts")
        .select(
          "id, workspace_id, channel, username, name, email, phone_number, igsid, wa_jid, profile_pic, company, birth_date, address, lead_source, social_links, interest, responsible, owner_user_id, lead_status, deleted_at, notes, tags, fields, last_interaction_at, created_at",
        )
        .eq("workspace_id", workspaceId)
        .order("last_interaction_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(200);
    })(),
    listMessageTemplates(),
    listActiveWaSenders(workspaceId),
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
          .eq("workspace_id", workspaceId)
          .eq("status", "active")
          .order("display_name", { ascending: true })
          .limit(200)
          .then(({ data }) => (data ?? []) as TeamMemberOption[]),
    loadOwnershipOptionsForUser(ctx),
  ]);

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
      teamMembers={teamMembers}
      ownershipOptions={ownershipOptions}
    />
  );
}
