import Link from "next/link";
import { notFound } from "next/navigation";
import { Building2, Users, Kanban, Ticket, Globe, Phone, Mail } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { PageHeader, StatCard, Badge } from "@/components/ui/page";
import { fmtDate, fmtMoney, PRIORITY_STYLES } from "@/lib/crm/format";
import { STATUS_LABELS, type TicketStatus } from "@/lib/crm/sla";

export const dynamic = "force-dynamic";

export default async function CompanyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getCrmContext();
  const db = admin();

  const { data: company } = await db
    .from("companies")
    .select("*")
    .eq("id", id)
    .eq("workspace_id", ctx.workspaceId)
    .maybeSingle();
  if (!company) notFound();

  const [parentRes, subsRes, contactsRes, dealsRes, ticketsRes] = await Promise.all([
    company.parent_id
      ? db.from("companies").select("id, name, trade_name").eq("id", company.parent_id).maybeSingle()
      : Promise.resolve({ data: null }),
    db.from("companies").select("id, name, trade_name").eq("parent_id", id).is("deleted_at", null),
    db.from("contacts").select("id, name, username, email, phone_number, job_title, lifecycle_stage").eq("workspace_id", ctx.workspaceId).eq("company_id", id).limit(100),
    db
      .from("deals")
      .select("id, title, value, status, expected_close_date, pipeline_stages(name, color)")
      .eq("workspace_id", ctx.workspaceId)
      .eq("company_id", id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    db
      .from("tickets")
      .select("id, number, subject, priority, status, created_at")
      .eq("workspace_id", ctx.workspaceId)
      .eq("company_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const deals = dealsRes.data ?? [];
  const tickets = ticketsRes.data ?? [];
  const contacts = contactsRes.data ?? [];
  const openPipeline = deals.filter((d) => d.status === "open").reduce((s, d) => s + Number(d.value || 0), 0);
  const won = deals.filter((d) => d.status === "won").reduce((s, d) => s + Number(d.value || 0), 0);
  const parent = parentRes.data as { id: string; name: string; trade_name: string | null } | null;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Building2}
        title={company.trade_name || company.name}
        description={[company.trade_name ? company.name : null, company.segment, company.size].filter(Boolean).join(" · ")}
        breadcrumb={[{ label: "CRM" }, { label: "Clientes", href: "/app/crm/companies" }, { label: company.trade_name || company.name }]}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Contatos" value={contacts.length} icon={Users} />
        <StatCard label="Pipeline aberto" value={fmtMoney(openPipeline)} icon={Kanban} tone="emerald" />
        <StatCard label="Receita ganha" value={fmtMoney(won)} icon={Kanban} tone="sky" />
        <StatCard label="Chamados abertos" value={tickets.filter((t) => !["resolved", "closed", "cancelled"].includes(t.status)).length} icon={Ticket} tone="amber" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card space-y-3 p-5 lg:col-span-1">
          <h2 className="text-sm font-semibold text-zinc-900">Dados do cliente</h2>
          <dl className="space-y-2 text-xs">
            <div className="flex justify-between gap-2"><dt className="text-zinc-500">CNPJ</dt><dd className="font-mono">{company.cnpj ?? "—"}</dd></div>
            <div className="flex items-center gap-2"><Globe className="h-3.5 w-3.5 text-zinc-400" />{company.website ? <a className="text-brand-700 hover:underline" href={company.website} target="_blank" rel="noreferrer">{company.website}</a> : "—"}</div>
            <div className="flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-zinc-400" />{company.phone ?? "—"}</div>
            <div className="flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-zinc-400" />{company.email ?? "—"}</div>
            <div className="flex justify-between gap-2"><dt className="text-zinc-500">Cadastrada em</dt><dd>{fmtDate(company.created_at)}</dd></div>
          </dl>
          {(company.tags as string[])?.length > 0 && (
            <div className="flex flex-wrap gap-1">{(company.tags as string[]).map((t) => <Badge key={t} className="bg-zinc-100 text-zinc-700">{t}</Badge>)}</div>
          )}
          <div className="border-t border-zinc-100 pt-3">
            <h3 className="mb-1 text-xs font-semibold text-zinc-700">Hierarquia</h3>
            {parent ? (
              <p className="text-xs">Filial de <Link className="text-brand-700 hover:underline" href={`/app/crm/companies/${parent.id}`}>{parent.trade_name || parent.name}</Link></p>
            ) : (
              <p className="text-xs text-zinc-500">Matriz / independente</p>
            )}
            {(subsRes.data ?? []).length > 0 && (
              <ul className="mt-1 space-y-0.5 text-xs">
                {(subsRes.data ?? []).map((s) => (
                  <li key={s.id}>↳ <Link className="text-brand-700 hover:underline" href={`/app/crm/companies/${s.id}`}>{s.trade_name || s.name}</Link></li>
                ))}
              </ul>
            )}
          </div>
          {company.notes && <p className="whitespace-pre-wrap border-t border-zinc-100 pt-3 text-xs text-zinc-600">{company.notes}</p>}
        </div>

        <div className="space-y-4 lg:col-span-2">
          <section className="card p-5">
            <h2 className="mb-3 text-sm font-semibold text-zinc-900">Contatos ({contacts.length})</h2>
            {contacts.length === 0 ? (
              <p className="text-xs text-zinc-500">Vincule contatos a esta empresa pela visão 360 do contato.</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {contacts.map((c) => (
                  <li key={c.id} className="flex items-center justify-between py-2 text-sm">
                    <Link href={`/app/contacts/${c.id}`} className="font-medium text-zinc-900 hover:text-brand-700">{c.name || c.username || c.phone_number || "Contato"}</Link>
                    <span className="text-xs text-zinc-500">{[c.job_title, c.email].filter(Boolean).join(" · ")}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card p-5">
            <h2 className="mb-3 text-sm font-semibold text-zinc-900">Negócios ({deals.length})</h2>
            {deals.length === 0 ? (
              <p className="text-xs text-zinc-500">Nenhum negócio vinculado.</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {deals.map((d) => {
                  const st = d.pipeline_stages as unknown as { name: string; color: string } | null;
                  return (
                    <li key={d.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <Link href={`/app/deals/${d.id}`} className="truncate font-medium hover:text-brand-700">{d.title}</Link>
                      <span className="flex shrink-0 items-center gap-2 text-xs">
                        {st && <Badge className="bg-zinc-100 text-zinc-700"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: st.color }} />{st.name}</Badge>}
                        <span className="font-semibold text-emerald-700">{fmtMoney(d.value)}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="card p-5">
            <h2 className="mb-3 text-sm font-semibold text-zinc-900">Chamados ({tickets.length})</h2>
            {tickets.length === 0 ? (
              <p className="text-xs text-zinc-500">Nenhum chamado.</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {tickets.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <Link href={`/app/tickets/${t.id}`} className="truncate hover:text-brand-700">#{t.number} {t.subject}</Link>
                    <span className="flex shrink-0 items-center gap-2 text-xs">
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${PRIORITY_STYLES[t.priority]}`}>{t.priority}</span>
                      {STATUS_LABELS[t.status as TicketStatus] ?? t.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
