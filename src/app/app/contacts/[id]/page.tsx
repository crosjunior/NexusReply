import Link from "next/link";
import { notFound } from "next/navigation";
import { UserRound, MessageSquare, Kanban, Ticket, Gauge, Mail, Phone, ArrowRightLeft } from "lucide-react";
import { getCrmContext, canTransferContacts } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { loadMembers } from "@/lib/crm/members";
import { PageHeader, Badge, StatCard } from "@/components/ui/page";
import { ContactCrmPanel } from "@/components/crm/ContactCrmPanel";
import { RevokeWhatsappAccessButton } from "@/components/contacts/RevokeWhatsappAccessButton";
import { ContactTransferTrigger } from "@/components/contacts/ContactTransferTrigger";
import { ActivitiesManager, type ActivityRow } from "@/components/crm/ActivitiesManager";
import { fmtDateTime, fmtMoney, LIFECYCLE_LABELS, PRIORITY_STYLES } from "@/lib/crm/format";
import { STATUS_LABELS, type TicketStatus } from "@/lib/crm/sla";

export const dynamic = "force-dynamic";

export default async function Contact360Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getCrmContext();
  const db = admin();

  const { data: contact } = await db.from("contacts").select("*").eq("id", id).eq("workspace_id", ctx.workspaceId).maybeSingle();
  if (!contact) notFound();

  const [convRes, dealsRes, ticketsRes, actsRes, companiesRes, scoreRes, members, transfersRes, wsMembersRes] = await Promise.all([
    db.from("conversations").select("id, status, channel, last_message_at").eq("contact_id", id).maybeSingle(),
    db.from("deals").select("id, title, value, status, pipeline_stages(name, color)").eq("contact_id", id).is("deleted_at", null).order("created_at", { ascending: false }),
    db.from("tickets").select("id, number, subject, priority, status, created_at").eq("contact_id", id).order("created_at", { ascending: false }),
    db
      .from("activities")
      .select("id, type, title, description, due_at, completed_at, priority, result, contact_id, deal_id, ticket_id, owner_user_id, created_at, contacts(name, username, phone_number), deals(title)")
      .eq("contact_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
    db.from("companies").select("id, name, trade_name").eq("workspace_id", ctx.workspaceId).is("deleted_at", null).order("name").limit(500),
    db.from("lead_scores").select("priority_score, propensity, confidence_band, reason_codes, recommended_action, scored_at, top_bucket").eq("contact_id", id).order("scored_at", { ascending: false }).limit(1).maybeSingle(),
    loadMembers(ctx.workspaceId),
    db
      .from("contact_transfer_history")
      .select("id, from_user_id, from_user_name, to_user_id, to_user_name, transferred_by_name, reason, moved_deals_count, moved_conversations_count, moved_activities_count, created_at")
      .eq("workspace_id", ctx.workspaceId)
      .eq("contact_id", id)
      .order("created_at", { ascending: false })
      .limit(30),
    db
      .from("workspace_members")
      .select("user_id, display_name, email, job_title")
      .eq("workspace_id", ctx.workspaceId)
      .eq("status", "active")
      .order("display_name", { ascending: true })
      .limit(300),
  ]);

  const transferHistory = transfersRes.error
    ? []
    : ((transfersRes.data ?? []) as Array<{
        id: string;
        from_user_id: string | null;
        from_user_name: string | null;
        to_user_name: string;
        transferred_by_name: string;
        reason: string;
        moved_deals_count: number;
        moved_conversations_count: number;
        moved_activities_count: number;
        created_at: string;
      }>);
  const transferMembers = (wsMembersRes.data ?? []) as Array<{
    user_id: string;
    display_name: string | null;
    email: string | null;
    job_title: string | null;
  }>;
  const allowTransfer = canTransferContacts(ctx);

  const conv = convRes.data;
  const { data: messages } = conv
    ? await db.from("messages").select("id, direction, source, text, kind, created_at").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(15)
    : { data: [] as { id: string; direction: string; source: string; text: string | null; kind: string; created_at: string }[] };

  const deals = dealsRes.data ?? [];
  const tickets = ticketsRes.data ?? [];
  const display = contact.name || (contact.username ? `@${contact.username}` : contact.phone_number) || "Contato";
  const score = scoreRes.data;
  const company = (companiesRes.data ?? []).find((c) => c.id === contact.company_id);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={UserRound}
        title={display}
        description={[contact.job_title, company ? company.trade_name || company.name : contact.company, LIFECYCLE_LABELS[contact.lifecycle_stage] ?? contact.lifecycle_stage].filter(Boolean).join(" · ")}
        breadcrumb={[{ label: "CRM" }, { label: "Contatos", href: "/app/contacts" }, { label: display }]}
        actions={
          <div className="flex items-center gap-2">
            {allowTransfer && (
              <ContactTransferTrigger
                contact={{
                  id: contact.id,
                  name: contact.name,
                  username: contact.username,
                  email: contact.email,
                  phone_number: contact.phone_number,
                  company: contact.company,
                  owner_user_id: contact.owner_user_id,
                  responsible: contact.responsible,
                  lead_status: contact.lead_status,
                }}
                teamMembers={transferMembers}
              />
            )}
            {conv ? (
              <Link href="/app/inbox" className="btn-secondary text-xs"><MessageSquare className="h-4 w-4" /> Abrir conversa</Link>
            ) : null}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Score de prioridade" value={score ? `${score.priority_score}/100` : contact.score ? `${contact.score}/100` : "—"} hint={score ? `Confiança ${score.confidence_band}${score.top_bucket ? " · TOP" : ""}` : "Calcule em Lead Intelligence"} icon={Gauge} href="/app/lead-intelligence" />
        <StatCard label="Negócios abertos" value={deals.filter((d) => d.status === "open").length} hint={fmtMoney(deals.filter((d) => d.status === "open").reduce((s, d) => s + Number(d.value || 0), 0))} icon={Kanban} tone="emerald" />
        <StatCard label="Chamados" value={tickets.length} hint={`${tickets.filter((t) => !["resolved", "closed", "cancelled"].includes(t.status)).length} em aberto`} icon={Ticket} tone="amber" />
        <StatCard label="Última interação" value={<span className="text-base">{contact.last_interaction_at ? fmtDateTime(contact.last_interaction_at) : "—"}</span>} hint={conv ? `Canal: ${conv.channel}` : contact.channel} icon={MessageSquare} tone="sky" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <div className="card space-y-2 p-5 text-xs">
            <h2 className="text-sm font-semibold text-zinc-900">Identidade</h2>
            <div className="flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-zinc-400" />{contact.phone_number ? `+${contact.phone_number}` : "—"}</div>
            <div className="flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-zinc-400" />{contact.email ?? "—"}</div>
            {contact.username && <div>Instagram: @{contact.username}</div>}
            <div>Origem: {contact.lead_source ?? contact.channel ?? "—"}</div>
            {contact.interest && <div>Interesse: {contact.interest}</div>}
            {(contact.tags as string[])?.length > 0 && <div className="flex flex-wrap gap-1 pt-1">{(contact.tags as string[]).map((t) => <Badge key={t} className="bg-zinc-100 text-zinc-700">{t}</Badge>)}</div>}
            {ctx.can("contacts", "U") && (
              <div className="pt-2 border-t border-zinc-100">
                <RevokeWhatsappAccessButton
                  contactId={contact.id}
                  contactName={contact.name}
                  waTrustedUntil={contact.wa_trusted_until as string | null | undefined}
                  waRevokedAt={contact.wa_revoked_at as string | null | undefined}
                />
              </div>
            )}
          </div>

          <ContactCrmPanel
            contactId={contact.id}
            initial={{
              company_id: contact.company_id,
              lifecycle_stage: contact.lifecycle_stage ?? "lead",
              job_title: contact.job_title ?? "",
              document: contact.document ?? "",
              consent_marketing: !!contact.consent_marketing,
              consent_whatsapp: !!contact.consent_whatsapp,
              owner_user_id: contact.owner_user_id,
            }}
            consentUpdatedAt={contact.consent_updated_at}
            companies={(companiesRes.data ?? []).map((c) => ({ id: c.id, label: c.trade_name || c.name }))}
            members={members.map((m) => ({ id: m.user_id, label: m.name }))}
            canEdit={ctx.can("contacts", "U")}
          />

          {score && (
            <div className="card space-y-2 p-5 text-xs">
              <h2 className="text-sm font-semibold text-zinc-900">Por que esta prioridade?</h2>
              <p className="text-zinc-600">{score.recommended_action}</p>
              <ul className="space-y-1">
                {((score.reason_codes as { label: string; points: number }[]) ?? []).slice(0, 6).map((r, i) => (
                  <li key={i} className={r.points >= 0 ? "text-emerald-700" : "text-red-600"}>{r.points >= 0 ? "▲" : "▼"} {r.label}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="space-y-4 lg:col-span-2">
          <section className="card p-5">
            <h2 className="mb-3 text-sm font-semibold">Linha do tempo de mensagens</h2>
            {(messages ?? []).length === 0 ? (
              <p className="text-xs text-zinc-500">Sem mensagens registradas.</p>
            ) : (
              <ol className="space-y-2">
                {[...(messages ?? [])].reverse().map((m) => (
                  <li key={m.id} className={`flex ${m.direction === "out" ? "justify-end" : ""}`}>
                    <div className={`max-w-[80%] rounded-2xl px-3 py-1.5 text-xs ${m.direction === "out" ? "bg-brand-600 text-white" : "bg-zinc-100 text-zinc-800"}`}>
                      <div className="whitespace-pre-wrap">{m.text || `[${m.kind}]`}</div>
                      <div className={`mt-0.5 text-[10px] ${m.direction === "out" ? "text-white/70" : "text-zinc-400"}`}>{m.direction === "out" ? (m.source === "agent" ? "equipe" : "bot") : "cliente"} · {fmtDateTime(m.created_at)}</div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <section className="card p-5">
              <h2 className="mb-2 text-sm font-semibold">Negócios</h2>
              {deals.length === 0 ? <p className="text-xs text-zinc-500">Nenhum negócio.</p> : (
                <ul className="space-y-1.5 text-xs">
                  {deals.map((d) => {
                    const st = d.pipeline_stages as unknown as { name: string; color: string } | null;
                    return (
                      <li key={d.id} className="flex items-center justify-between gap-2">
                        <Link href={`/app/deals/${d.id}`} className="truncate font-medium hover:text-brand-700">{d.title}</Link>
                        <span className="flex shrink-0 items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: st?.color }} />{st?.name} · {fmtMoney(d.value)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            <section className="card p-5">
              <h2 className="mb-2 text-sm font-semibold">Chamados</h2>
              {tickets.length === 0 ? <p className="text-xs text-zinc-500">Nenhum chamado.</p> : (
                <ul className="space-y-1.5 text-xs">
                  {tickets.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-2">
                      <Link href={`/app/tickets/${t.id}`} className="truncate hover:text-brand-700">#{t.number} {t.subject}</Link>
                      <span className="flex shrink-0 items-center gap-1.5"><span className={`rounded px-1 text-[10px] font-bold ${PRIORITY_STYLES[t.priority]}`}>{t.priority}</span>{STATUS_LABELS[t.status as TicketStatus]}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="card p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <ArrowRightLeft className="h-4 w-4 text-brand-600" />
              Histórico de transferências
            </h2>
            {transferHistory.length === 0 ? (
              <p className="text-xs text-zinc-500">Nenhuma transferência registrada para este contato.</p>
            ) : (
              <ol className="space-y-2.5 text-xs">
                {transferHistory.map((tr) => (
                  <li key={tr.id} className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-900">
                        {tr.from_user_name ? `${tr.from_user_name} → ` : "Atribuído para "}
                        {tr.to_user_name}
                      </span>
                      <span className="text-[11px] text-zinc-500">{fmtDateTime(tr.created_at)}</span>
                    </div>
                    <p className="mt-1 text-zinc-700">
                      <strong>Justificativa:</strong> {tr.reason}
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Realizado por <strong>{tr.transferred_by_name}</strong> · Movidos:{" "}
                      {tr.moved_deals_count} negócio(s), {tr.moved_conversations_count} conversa(s),{" "}
                      {tr.moved_activities_count} atividade(s).
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Atividades e notas</h2>
            <ActivitiesManager
              initial={(actsRes.data ?? []) as unknown as ActivityRow[]}
              contacts={[{ id: contact.id, label: display }]}
              deals={deals.filter((d) => d.status === "open").map((d) => ({ id: d.id, label: d.title }))}
              members={members.map((m) => ({ id: m.user_id, label: m.name }))}
              currentUserId={ctx.userId}
              defaultContactId={contact.id}
              compact
            />
          </section>
        </div>
      </div>
    </div>
  );
}
