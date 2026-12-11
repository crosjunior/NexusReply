import { requireSession } from "@/lib/supabase/server";
import { getCrmContext, isAdminUser } from "@/lib/crm/context";
import { loadOwnershipOptionsForUser } from "@/lib/company/multi-company";
import { admin } from "@/lib/supabase/admin";
import { ContactsManager, type TeamMemberOption } from "@/components/contacts/ContactsManager";
import { listActiveWaSenders, type CrmContact } from "./actions";
import { listMessageTemplates } from "../templates/actions";

export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  const [{ user, workspaceId }, ctx] = await Promise.all([requireSession(), getCrmContext()]);
  const db = admin();

  const [contactsRes, tplRes, waSenders, membersRes, ownershipOptions] = await Promise.all([
    db
      .from("contacts")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("last_interaction_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(200),
    listMessageTemplates(),
    listActiveWaSenders(workspaceId),
    db
      .from("workspace_members")
      .select("user_id, display_name, email, job_title")
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .order("display_name", { ascending: true }),
    loadOwnershipOptionsForUser(ctx),
  ]);

  const contacts = (contactsRes.data ?? []) as CrmContact[];
  const teamMembers = (membersRes.data ?? []) as TeamMemberOption[];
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
