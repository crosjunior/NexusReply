"use server";

import { cookies } from "next/headers";
import { admin } from "@/lib/supabase/admin";
import { readState, signState } from "@/lib/crypto";
import { createTicketRecord } from "@/lib/crm/tickets-server";
import { classifyTicketQueue, type RoutableQueue } from "@/lib/crm/ticket-routing";
import { notify } from "@/lib/crm/audit";
import { normalizeEmail } from "@/lib/crm/import";
import { STATUS_LABELS, type TicketStatus, type Urgency } from "@/lib/crm/sla";

const PORTAL_COOKIE = "nx_portal_session";
const SEVEN_DAYS_MS = 7 * 86400_000;

export interface PortalSessionData {
  workspaceId: string;
  contactId: string;
  email: string;
  name: string;
  companyName: string | null;
}

export interface PortalTicketSummary {
  id: string;
  number: number;
  subject: string;
  status: string;
  statusLabel: string;
  priority: string;
  queueName: string | null;
  created_at: string;
  updates: { content: string; created_at: string }[];
}

async function loadPortalWorkspace(workspaceId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId)) return null;
  const { data } = await admin().from("workspaces").select("id, name, settings, is_blocked").eq("id", workspaceId).maybeSingle();
  if (!data || data.is_blocked) return null;
  const settings = (data.settings as Record<string, unknown>) ?? {};
  if (settings.portal_enabled === false) return null;
  return data;
}

export async function getPortalSession(workspaceId: string): Promise<PortalSessionData | null> {
  try {
    const store = await cookies();
    const raw = store.get(PORTAL_COOKIE)?.value;
    if (!raw) return null;
    const data = readState(raw, SEVEN_DAYS_MS);
    if (!data || data.ws !== workspaceId || !data.cid || !data.email) return null;
    return {
      workspaceId: data.ws,
      contactId: data.cid,
      email: data.email,
      name: data.name || data.email,
      companyName: data.comp || null,
    };
  } catch {
    return null;
  }
}

export async function portalLoginAction(
  workspaceId: string,
  input: { email: string; verification: string; name?: string; isSignup?: boolean },
): Promise<{ ok: true; session: PortalSessionData; tickets: PortalTicketSummary[] } | { ok: false; error: string }> {
  try {
    const ws = await loadPortalWorkspace(workspaceId);
    if (!ws) return { ok: false, error: "Portal indisponível." };

    const email = normalizeEmail(input.email);
    const verificationDigits = (input.verification ?? "").replace(/\D/g, "");
    if (!email) return { ok: false, error: "Informe um e-mail válido." };
    if (verificationDigits.length < 4) {
      return { ok: false, error: "Informe ao menos os 4 últimos dígitos do telefone ou CPF/CNPJ para validar seu acesso." };
    }

    const db = admin();
    const { data: existing } = await db
      .from("contacts")
      .select("id, name, email, phone_number, document, company, company_id")
      .eq("workspace_id", workspaceId)
      .eq("email", email)
      .limit(1)
      .maybeSingle();

    let contactId: string;
    let contactName: string;
    let companyName: string | null = null;

    if (existing) {
      const phoneDigits = String(existing.phone_number ?? "").replace(/\D/g, "");
      const docDigits = String(existing.document ?? "").replace(/\D/g, "");
      let cnpjDigits = "";
      if (existing.company_id) {
        const { data: comp } = await db
          .from("companies")
          .select("name, trade_name, cnpj")
          .eq("id", existing.company_id)
          .maybeSingle();
        companyName = (comp?.trade_name as string) || (comp?.name as string) || (existing.company as string) || null;
        cnpjDigits = String(comp?.cnpj ?? "").replace(/\D/g, "");
      } else {
        companyName = (existing.company as string) || null;
      }

      const hasCredential = phoneDigits.length >= 4 || docDigits.length >= 4 || cnpjDigits.length >= 4;
      const matchesPhone = phoneDigits.length >= 4 && (phoneDigits.endsWith(verificationDigits) || verificationDigits.endsWith(phoneDigits.slice(-4)));
      const matchesDoc = docDigits.length >= 4 && (docDigits === verificationDigits || docDigits.startsWith(verificationDigits));
      const matchesCnpj = cnpjDigits.length >= 4 && (cnpjDigits === verificationDigits || cnpjDigits.startsWith(verificationDigits));

      if (hasCredential && !matchesPhone && !matchesDoc && !matchesCnpj) {
        return { ok: false, error: "Telefone ou CPF/CNPJ não confere com o cadastro deste e-mail." };
      }

      if (!phoneDigits && verificationDigits.length >= 8) {
        await db.from("contacts").update({ phone_number: verificationDigits }).eq("id", existing.id);
      }

      contactId = existing.id as string;
      contactName = (existing.name as string) || email;
    } else {
      if (!input.isSignup || !input.name?.trim()) {
        return {
          ok: false,
          error: "E-mail não encontrado na base. Marque 'Primeiro acesso' e informe seu nome e telefone para cadastrar.",
        };
      }
      const { data: created, error } = await db
        .from("contacts")
        .insert({
          workspace_id: workspaceId,
          channel: "manual",
          name: input.name.trim().slice(0, 120),
          email,
          phone_number: verificationDigits.length >= 8 ? verificationDigits : null,
          lead_source: "Portal do cliente",
          tags: ["portal"],
          fields: {},
        })
        .select("id, name")
        .single();
      if (error || !created) return { ok: false, error: "Não foi possível criar seu cadastro no portal." };
      contactId = created.id as string;
      contactName = (created.name as string) || input.name.trim();
    }

    const token = signState({
      ws: workspaceId,
      cid: contactId,
      email,
      name: contactName,
      comp: companyName ?? "",
    });
    const store = await cookies();
    store.set(PORTAL_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 86400,
    });

    const session: PortalSessionData = { workspaceId, contactId, email, name: contactName, companyName };
    const tickets = await loadCustomerTickets(workspaceId, contactId, email);
    return { ok: true, session, tickets };
  } catch (err) {
    console.error("[portalLogin]", err);
    return { ok: false, error: "Erro ao autenticar no portal." };
  }
}

export async function portalLogoutAction() {
  const store = await cookies();
  store.delete(PORTAL_COOKIE);
}

export async function loadCustomerTickets(
  workspaceId: string,
  contactId: string,
  email: string,
): Promise<PortalTicketSummary[]> {
  const db = admin();
  const [{ data: tickets }, { data: queues }] = await Promise.all([
    db
      .from("tickets")
      .select("id, number, subject, status, priority, queue_id, created_at")
      .eq("workspace_id", workspaceId)
      .or(`contact_id.eq.${contactId},requester_email.eq.${email}`)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(30),
    db.from("queues").select("id, name").eq("workspace_id", workspaceId),
  ]);

  const queueMap = new Map((queues ?? []).map((q) => [q.id as string, q.name as string]));
  const rows = tickets ?? [];
  if (!rows.length) return [];

  const ticketIds = rows.map((r) => r.id as string);
  const { data: events } = await db
    .from("ticket_events")
    .select("ticket_id, content, created_at, type")
    .in("ticket_id", ticketIds)
    .eq("is_public", true)
    .in("type", ["comment", "status_change", "created"])
    .order("created_at", { ascending: true });

  const eventsByTicket = new Map<string, { content: string; created_at: string }[]>();
  for (const ev of events ?? []) {
    if (!ev.content) continue;
    const tid = ev.ticket_id as string;
    const list = eventsByTicket.get(tid) ?? [];
    list.push({ content: ev.content as string, created_at: ev.created_at as string });
    eventsByTicket.set(tid, list);
  }

  return rows.map((t) => ({
    id: t.id as string,
    number: t.number as number,
    subject: t.subject as string,
    status: t.status as string,
    statusLabel: STATUS_LABELS[t.status as TicketStatus] ?? (t.status as string),
    priority: t.priority as string,
    queueName: t.queue_id ? (queueMap.get(t.queue_id as string) ?? null) : null,
    created_at: t.created_at as string,
    updates: eventsByTicket.get(t.id as string) ?? [],
  }));
}

export async function portalCreateTicket(
  workspaceId: string,
  input: { name?: string; email?: string; subject: string; description: string; urgency: Urgency; website?: string },
): Promise<{ ok: true; number: number; queueName: string } | { ok: false; error: string }> {
  try {
    if (input.website) return { ok: false, error: "Solicitação inválida." };
    const ws = await loadPortalWorkspace(workspaceId);
    if (!ws) return { ok: false, error: "Portal indisponível." };

    const session = await getPortalSession(workspaceId);
    const email = session?.email || normalizeEmail(input.email ?? "");
    const name = session?.name || input.name?.trim().slice(0, 120) || "";
    const subject = input.subject?.trim().slice(0, 200);
    if (!name || !email || !subject) return { ok: false, error: "Faça login ou preencha nome, e-mail válido e assunto." };
    if (!["low", "medium", "high", "critical"].includes(input.urgency)) return { ok: false, error: "Urgência inválida." };

    const db = admin();
    const { count } = await db
      .from("tickets")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("requester_email", email)
      .gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if ((count ?? 0) >= 10) return { ok: false, error: "Muitas solicitações em pouco tempo. Tente novamente mais tarde." };

    let contactId: string | null = session?.contactId ?? null;
    let companyId: string | null = null;

    if (!contactId) {
      const { data: existing } = await db
        .from("contacts")
        .select("id, company_id")
        .eq("workspace_id", workspaceId)
        .eq("email", email)
        .limit(1)
        .maybeSingle();
      if (existing) {
        contactId = existing.id as string;
        companyId = (existing.company_id as string | null) ?? null;
      } else {
        const { data: created } = await db
          .from("contacts")
          .insert({ workspace_id: workspaceId, channel: "manual", name, email, lead_source: "Portal do cliente", tags: ["portal"], fields: {} })
          .select("id")
          .single();
        contactId = created?.id ?? null;
      }
    } else {
      const { data: cRow } = await db.from("contacts").select("company_id").eq("id", contactId).maybeSingle();
      companyId = (cRow?.company_id as string | null) ?? null;
    }

    // Classifica automaticamente a fila técnica pelo assunto e descrição
    const qRes = await db
      .from("queues")
      .select("id, name, area, description, responsible_user_id, responsible_name")
      .eq("workspace_id", workspaceId);
    const queues = (qRes.error
      ? (await db.from("queues").select("id, name, description").eq("workspace_id", workspaceId)).data ?? []
      : qRes.data ?? []) as RoutableQueue[];

    const route = classifyTicketQueue(subject, input.description, queues);

    const t = await createTicketRecord(
      workspaceId,
      {
        subject,
        description: input.description?.trim().slice(0, 5000) || null,
        category: route.category,
        urgency: input.urgency,
        impact: "individual",
        channel: "portal",
        contactId,
        companyId,
        queueId: route.queue?.id ?? null,
        assigneeUserId: route.queue?.responsible_user_id ?? null,
        requesterName: name,
        requesterEmail: email,
        type: "request",
      },
      { source: "portal", email },
    );

    const queueLabel = route.queue?.name || route.category;
    await notify(workspaceId, {
      type: "new_ticket_portal",
      title: `Novo chamado #${t.number} (Portal) — ${queueLabel}`,
      body: `${name}: ${subject}`,
      link: `/app/tickets/${t.id}`,
      severity: input.urgency === "critical" || input.urgency === "high" ? "critical" : "warning",
      userId: route.queue?.responsible_user_id ?? null,
    });

    return { ok: true, number: t.number, queueName: queueLabel };
  } catch (err) {
    console.error("[portal]", err);
    return { ok: false, error: "Não foi possível abrir o chamado agora." };
  }
}

export async function portalTrackTicket(
  workspaceId: string,
  input: { number: number; email: string },
): Promise<
  | { ok: true; ticket: { number: number; subject: string; status: string; priority: string; created_at: string; updates: { content: string; created_at: string }[] } }
  | { ok: false; error: string }
> {
  const ws = await loadPortalWorkspace(workspaceId);
  if (!ws) return { ok: false, error: "Portal indisponível." };
  const email = normalizeEmail(input.email);
  if (!email || !Number.isInteger(input.number)) return { ok: false, error: "Informe o número e o e-mail usados na abertura." };
  const db = admin();
  const { data: t } = await db
    .from("tickets")
    .select("id, number, subject, status, priority, created_at, requester_email, contacts(email)")
    .eq("workspace_id", workspaceId)
    .eq("number", input.number)
    .maybeSingle();
  const contactEmail = (t?.contacts as unknown as { email: string | null } | null)?.email;
  if (!t || (t.requester_email !== email && contactEmail !== email)) return { ok: false, error: "Chamado não encontrado para este e-mail." };
  const { data: events } = await db
    .from("ticket_events")
    .select("content, created_at, type")
    .eq("ticket_id", t.id)
    .eq("is_public", true)
    .in("type", ["comment", "status_change", "created"])
    .order("created_at", { ascending: true });
  return {
    ok: true,
    ticket: {
      number: t.number,
      subject: t.subject,
      status: STATUS_LABELS[t.status as TicketStatus] ?? t.status,
      priority: t.priority,
      created_at: t.created_at,
      updates: (events ?? []).filter((e) => e.content).map((e) => ({ content: e.content as string, created_at: e.created_at })),
    },
  };
}
