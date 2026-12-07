import "server-only";
import { admin } from "../supabase/admin";
import type { RoutableQueue } from "./ticket-routing";

export interface CustomerIdentityContext {
  isKnownCustomer: boolean;
  contactId: string;
  contactName: string | null;
  email: string | null;
  phoneNumber: string | null;
  document: string | null;
  companyId: string | null;
  companyName: string | null;
  lifecycleStage: string | null;
  openTicketsCount: number;
  queues: RoutableQueue[];
}

export async function loadCustomerIdentityContext(
  workspaceId: string,
  contact: {
    id: string;
    name?: string | null;
    email?: string | null;
    phone_number?: string | null;
    company?: string | null;
    company_id?: string | null;
    document?: string | null;
    lifecycle_stage?: string | null;
  },
): Promise<CustomerIdentityContext> {
  const db = admin();

  const [contactRes, companyRes, ticketsCountRes, queuesRes] = await Promise.all([
    db
      .from("contacts")
      .select("id, name, email, phone_number, company, company_id, document, lifecycle_stage")
      .eq("id", contact.id)
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
    contact.company_id
      ? db
          .from("companies")
          .select("id, name, trade_name, cnpj")
          .eq("id", contact.company_id)
          .eq("workspace_id", workspaceId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    db
      .from("tickets")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("contact_id", contact.id)
      .not("status", "in", "(closed,cancelled)"),
    db
      .from("queues")
      .select("id, name, area, description, responsible_user_id, responsible_name")
      .eq("workspace_id", workspaceId)
      .order("name"),
  ]);

  const c = contactRes.data ?? contact;
  let companyId = (c.company_id as string | null) ?? null;
  let companyName =
    (companyRes.data?.trade_name as string | null) ||
    (companyRes.data?.name as string | null) ||
    (c.company as string | null) ||
    null;

  // Se ainda não tiver empresa vinculada mas tiver nome da empresa no contato, tenta localizar
  if (!companyId && c.company) {
    const { data: compByName } = await db
      .from("companies")
      .select("id, name, trade_name")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .or(`name.ilike.%${c.company}%,trade_name.ilike.%${c.company}%`)
      .limit(1)
      .maybeSingle();
    if (compByName) {
      companyId = compByName.id as string;
      companyName = (compByName.trade_name as string) || (compByName.name as string);
    }
  }

  let queues: RoutableQueue[] = [];
  if (queuesRes.error) {
    const fallback = await db
      .from("queues")
      .select("id, name, description")
      .eq("workspace_id", workspaceId)
      .order("name");
    queues = (fallback.data ?? []) as RoutableQueue[];
  } else {
    queues = (queuesRes.data ?? []) as RoutableQueue[];
  }

  const openTicketsCount = ticketsCountRes.count ?? 0;
  const isKnownCustomer = Boolean(
    companyId ||
      c.lifecycle_stage === "customer" ||
      c.email ||
      c.document ||
      c.phone_number ||
      openTicketsCount > 0,
  );

  return {
    isKnownCustomer,
    contactId: contact.id,
    contactName: (c.name as string | null) ?? null,
    email: (c.email as string | null) ?? null,
    phoneNumber: (c.phone_number as string | null) ?? null,
    document: (c.document as string | null) ?? null,
    companyId,
    companyName,
    lifecycleStage: (c.lifecycle_stage as string | null) ?? null,
    openTicketsCount,
    queues,
  };
}
