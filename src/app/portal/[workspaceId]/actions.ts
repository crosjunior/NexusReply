"use server";

import { admin } from "@/lib/supabase/admin";
import { createTicketRecord } from "@/lib/crm/tickets-server";
import { normalizeEmail } from "@/lib/crm/import";
import { STATUS_LABELS, type TicketStatus, type Urgency } from "@/lib/crm/sla";

async function loadPortalWorkspace(workspaceId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId)) return null;
  const { data } = await admin().from("workspaces").select("id, name, settings, is_blocked").eq("id", workspaceId).maybeSingle();
  if (!data || data.is_blocked) return null;
  const settings = (data.settings as Record<string, unknown>) ?? {};
  if (settings.portal_enabled === false) return null;
  return data;
}

export async function portalCreateTicket(
  workspaceId: string,
  input: { name: string; email: string; subject: string; description: string; urgency: Urgency; website?: string },
): Promise<{ ok: true; number: number } | { ok: false; error: string }> {
  try {
    if (input.website) return { ok: false, error: "Solicitação inválida." }; // honeypot anti-bot
    const ws = await loadPortalWorkspace(workspaceId);
    if (!ws) return { ok: false, error: "Portal indisponível." };
    const email = normalizeEmail(input.email);
    const name = input.name?.trim().slice(0, 120);
    const subject = input.subject?.trim().slice(0, 200);
    if (!name || !email || !subject) return { ok: false, error: "Preencha nome, e-mail válido e assunto." };
    if (!["low", "medium", "high", "critical"].includes(input.urgency)) return { ok: false, error: "Urgência inválida." };

    const db = admin();
    // limite simples: 5 chamados por e-mail por hora
    const { count } = await db
      .from("tickets")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .eq("requester_email", email)
      .gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if ((count ?? 0) >= 5) return { ok: false, error: "Muitas solicitações em pouco tempo. Tente novamente mais tarde." };

    // identidade: reutiliza contato pelo e-mail ou cria contato manual
    let contactId: string | null = null;
    const { data: existing } = await db.from("contacts").select("id").eq("workspace_id", workspaceId).eq("email", email).limit(1).maybeSingle();
    if (existing) contactId = existing.id;
    else {
      const { data: created } = await db
        .from("contacts")
        .insert({ workspace_id: workspaceId, channel: "manual", name, email, lead_source: "Portal do cliente", tags: ["portal"], fields: {} })
        .select("id")
        .single();
      contactId = created?.id ?? null;
    }

    const t = await createTicketRecord(
      workspaceId,
      {
        subject,
        description: input.description?.trim().slice(0, 5000) || null,
        urgency: input.urgency,
        impact: "individual",
        channel: "portal",
        contactId,
        requesterName: name,
        requesterEmail: email,
        type: "request",
      },
      { source: "portal", email },
    );
    return { ok: true, number: t.number };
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
  // cliente só vê dados autorizados da própria solicitação (PRD §13.4)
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
