import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { ContactsManager } from "@/components/contacts/ContactsManager";
import { listActiveWaSenders, type CrmContact } from "./actions";
import { listMessageTemplates } from "../templates/actions";

export const dynamic = "force-dynamic";

export default async function ContactsPage() {
  const { user, workspaceId } = await requireSession();
  const db = admin();

  const [contactsRes, tplRes, waSenders] = await Promise.all([
    db
      .from("contacts")
      .select("*")
      .eq("workspace_id", workspaceId)
      .order("last_interaction_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(100),
    listMessageTemplates(),
    listActiveWaSenders(workspaceId),
  ]);

  const contacts = (contactsRes.data ?? []) as CrmContact[];
  const defaultResponsible = user.email?.split("@")[0] || "Equipe";

  return (
    <ContactsManager
      initialContacts={contacts}
      templates={tplRes.templates}
      waSenders={waSenders}
      defaultResponsible={defaultResponsible}
    />
  );
}
