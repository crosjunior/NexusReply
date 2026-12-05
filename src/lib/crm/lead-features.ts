import "server-only";
import { admin } from "../supabase/admin";
import type { LeadFeatures } from "./lead-scoring";

export interface ContactFeatureRow {
  contactId: string;
  name: string;
  features: LeadFeatures;
  converted: boolean; // possui negócio ganho (rótulo para avaliação do ciclo)
}

/** Constrói o snapshot de features por contato (PRD §11.11.4 – pipeline de scoring). */
export async function buildLeadFeatures(workspaceId: string, limit = 2000): Promise<ContactFeatureRow[]> {
  const db = admin();
  const [contactsRes, dealsRes, ticketsRes, convRes, companiesRes] = await Promise.all([
    db
      .from("contacts")
      .select("id, name, username, phone_number, email, channel, lead_source, interest, tags, company_id, job_title, lifecycle_stage, consent_marketing, last_interaction_at, created_at")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(limit),
    db.from("deals").select("contact_id, value, status").eq("workspace_id", workspaceId).is("deleted_at", null).not("contact_id", "is", null),
    db.from("tickets").select("contact_id, status").eq("workspace_id", workspaceId).not("contact_id", "is", null),
    db.from("conversations").select("id, contact_id").eq("workspace_id", workspaceId),
    db.from("companies").select("id, segment, size").eq("workspace_id", workspaceId),
  ]);

  const convByContact = new Map((convRes.data ?? []).map((c) => [c.contact_id as string, c.id as string]));
  const convIds = [...convByContact.values()];
  const inboundCount = new Map<string, number>();
  // conta mensagens recebidas por conversa (em lotes para não estourar a URL)
  for (let i = 0; i < convIds.length; i += 200) {
    const chunk = convIds.slice(i, i + 200);
    const { data } = await db.from("messages").select("conversation_id").in("conversation_id", chunk).eq("direction", "in").limit(20000);
    for (const m of data ?? []) inboundCount.set(m.conversation_id as string, (inboundCount.get(m.conversation_id as string) ?? 0) + 1);
  }

  const dealsByContact = new Map<string, { open: number; maxValue: number; won: boolean }>();
  for (const d of dealsRes.data ?? []) {
    const k = d.contact_id as string;
    const cur = dealsByContact.get(k) ?? { open: 0, maxValue: 0, won: false };
    if (d.status === "open") cur.open += 1;
    if (d.status === "won") cur.won = true;
    cur.maxValue = Math.max(cur.maxValue, Number(d.value) || 0);
    dealsByContact.set(k, cur);
  }
  const openTickets = new Map<string, number>();
  for (const t of ticketsRes.data ?? []) {
    if (!["resolved", "closed", "cancelled"].includes(t.status as string)) openTickets.set(t.contact_id as string, (openTickets.get(t.contact_id as string) ?? 0) + 1);
  }
  const companyById = new Map((companiesRes.data ?? []).map((c) => [c.id as string, c]));

  const now = Date.now();
  return (contactsRes.data ?? []).map((c) => {
    const deals = dealsByContact.get(c.id) ?? { open: 0, maxValue: 0, won: false };
    const convId = convByContact.get(c.id);
    const company = c.company_id ? companyById.get(c.company_id) : null;
    const last = c.last_interaction_at ?? c.created_at;
    return {
      contactId: c.id,
      name: c.name || (c.username ? `@${c.username}` : c.phone_number) || "Contato",
      converted: deals.won,
      features: {
        channel: c.channel,
        lead_source: c.lead_source,
        interest: c.interest,
        tags: (c.tags as string[]) ?? [],
        has_email: !!c.email,
        has_phone: !!c.phone_number,
        has_company: !!c.company_id,
        job_title: c.job_title,
        lifecycle_stage: c.lifecycle_stage,
        consent_marketing: !!c.consent_marketing,
        open_deals: deals.open,
        max_deal_value: deals.maxValue,
        messages_in: convId ? inboundCount.get(convId) ?? 0 : 0,
        days_since_interaction: last ? Math.floor((now - new Date(last).getTime()) / 86_400_000) : null,
        open_tickets: openTickets.get(c.id) ?? 0,
        company_segment: (company?.segment as string) ?? null,
        company_size: (company?.size as string) ?? null,
      },
    };
  });
}
