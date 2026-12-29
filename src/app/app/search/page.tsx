import Link from "next/link";
import { Building2, BookOpen, Kanban, Package, Search, Ticket, Users } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { fmtMoney } from "@/lib/crm/format";
import { Badge, EmptyState, PageHeader } from "@/components/ui/page";
import { getProfileAccessPolicy } from "@/lib/crm/profile-access";
import { CATEGORY_LABELS, searchHelpGlossary } from "@/lib/help/knowledge-glossary";

export const dynamic = "force-dynamic";

export default async function GlobalSearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q: rawQ } = await searchParams;
  const q = (rawQ ?? "").trim();
  const ctx = await getCrmContext();
  const scopeIds = ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
  const isWorkspaceMode = ctx.viewMode === "workspace";
  const db = admin();

  const like = `%${q.replace(/[%_]/g, "")}%`;
  const [contactsRes, companiesRes, dealsRes, ticketsRes, productsRes, kbRes] = q
    ? await Promise.all([
        db
          .from("contacts")
          .select("id, workspace_id, name, username, phone_number, email, channel, score")
          .in("workspace_id", scopeIds)
          .is("deleted_at", null)
          .or(`name.ilike.${like},email.ilike.${like},phone_number.ilike.${like},username.ilike.${like}`)
          .limit(20),
        db
          .from("companies")
          .select("id, workspace_id, name, trade_name, cnpj, segment")
          .in("workspace_id", scopeIds)
          .is("deleted_at", null)
          .or(`name.ilike.${like},trade_name.ilike.${like},cnpj.ilike.${like},segment.ilike.${like}`)
          .limit(20),
        db
          .from("deals")
          .select("id, workspace_id, title, value, status, currency")
          .in("workspace_id", scopeIds)
          .is("deleted_at", null)
          .ilike("title", like)
          .limit(20),
        db
          .from("tickets")
          .select("id, workspace_id, number, subject, priority, status")
          .in("workspace_id", scopeIds)
          .is("deleted_at", null)
          .or(Number.isFinite(Number(q)) ? `subject.ilike.${like},number.eq.${Number(q)}` : `subject.ilike.${like}`)
          .limit(20),
        db
          .from("products")
          .select("id, workspace_id, name, sku, kind, price")
          .in("workspace_id", scopeIds)
          .or(`name.ilike.${like},sku.ilike.${like},category.ilike.${like}`)
          .limit(20),
        db
          .from("knowledge_documents")
          .select("id, workspace_id, knowledge_base_id, title, source_type, knowledge_bases!inner(archived_at)")
          .in("workspace_id", scopeIds)
          .is("knowledge_bases.archived_at", null)
          .ilike("title", like)
          .limit(15),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }];

  const contacts = contactsRes.data ?? [];
  const companies = companiesRes.data ?? [];
  const deals = dealsRes.data ?? [];
  const tickets = ticketsRes.data ?? [];
  const products = productsRes.data ?? [];
  const kbDocs = kbRes.data ?? [];
  const policy = getProfileAccessPolicy(ctx.profile, ctx.isSuperAdmin);
  const helpResults = q ? searchHelpGlossary(q, policy.allowedHrefs, ctx.isSuperAdmin, 8) : [];
  const total = contacts.length + companies.length + deals.length + tickets.length + products.length + kbDocs.length + helpResults.length;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Search}
        title="Busca Global"
        description="Encontre rapidamente contatos, empresas, negócios, chamados, produtos e documentos da base de conhecimento."
        breadcrumb={[{ label: "Operação" }, { label: "Busca Global" }]}
      />

      <form action="/app/search" method="get" className="card flex gap-2 p-3">
        <input
          name="q"
          defaultValue={q}
          placeholder="Digite nome, e-mail, telefone, CNPJ, número do chamado (#1024), negócio..."
          className="input flex-1 text-sm"
        />
        <button type="submit" className="btn-primary text-xs">
          <Search className="h-4 w-4" /> Buscar
        </button>
      </form>

      {!q ? (
        <EmptyState
          title="Digite um termo acima para pesquisar em toda a empresa"
          description="Você também pode pesquisar diretamente pela barra superior em qualquer tela."
        />
      ) : total === 0 ? (
        <EmptyState
          title={`Nenhum resultado para "${q}"`}
          description="Tente buscar por outro nome, parte do e-mail, CNPJ ou número do chamado."
        />
      ) : (
        <div className="space-y-6">
          <p className="text-xs font-medium text-zinc-500">
            {total} resultado(s) encontrado(s) para <span className="font-bold text-zinc-800">“{q}”</span>
          </p>

          {helpResults.length > 0 && (
            <section className="card space-y-2 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-navy-900">
                <BookOpen className="h-4 w-4 text-brand-600" /> Ajuda, Telas e Campos ({helpResults.length})
              </h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {helpResults.map((entry) => (
                  <Link
                    key={entry.id}
                    href={entry.href}
                    className="rounded-xl border border-gray-100 bg-gray-50/70 p-3 transition hover:border-brand-300 hover:bg-brand-50/30"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-bold text-navy-900">
                      <span>{entry.title}</span>
                      <span className="rounded bg-white px-1.5 py-0.5 text-[9px] uppercase text-gray-500 ring-1 ring-gray-200">
                        {CATEGORY_LABELS[entry.category]}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-gray-600">{entry.summary}</p>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {contacts.length > 0 && (
            <section className="card space-y-2 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <Users className="h-4 w-4 text-brand-600" /> Contatos ({contacts.length})
              </h2>
              <div className="divide-y divide-zinc-100">
                {contacts.map((c) => (
                  <Link
                    key={c.id}
                    href={`/app/contacts/${c.id}`}
                    className="flex items-center justify-between gap-3 py-2 text-xs hover:bg-zinc-50"
                  >
                    <div>
                      <div className="font-semibold text-zinc-900">
                        {c.name || (c.username ? `@${c.username}` : c.phone_number) || "Contato"}
                      </div>
                      <div className="text-zinc-500">{[c.phone_number, c.email].filter(Boolean).join(" · ") || "Sem contato"}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      {isWorkspaceMode && c.workspace_id && ctx.companyNameById[c.workspace_id] && (
                        <Badge className="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                          {ctx.companyNameById[c.workspace_id]}
                        </Badge>
                      )}
                      <Badge className="bg-zinc-100 text-zinc-600">{c.channel}</Badge>
                      <Badge className="bg-brand-50 text-brand-700">Score {c.score ?? 0}</Badge>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {companies.length > 0 && (
            <section className="card space-y-2 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <Building2 className="h-4 w-4 text-brand-600" /> Empresas ({companies.length})
              </h2>
              <div className="divide-y divide-zinc-100">
                {companies.map((c) => (
                  <Link
                    key={c.id}
                    href={`/app/crm/companies/${c.id}`}
                    className="flex items-center justify-between gap-3 py-2 text-xs hover:bg-zinc-50"
                  >
                    <div>
                      <div className="font-semibold text-zinc-900">{c.trade_name || c.name}</div>
                      <div className="text-zinc-500">{[c.cnpj, c.segment].filter(Boolean).join(" · ") || "Empresa B2B"}</div>
                    </div>
                    {isWorkspaceMode && c.workspace_id && ctx.companyNameById[c.workspace_id] && (
                      <Badge className="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                        {ctx.companyNameById[c.workspace_id]}
                      </Badge>
                    )}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {deals.length > 0 && (
            <section className="card space-y-2 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <Kanban className="h-4 w-4 text-brand-600" /> Negócios ({deals.length})
              </h2>
              <div className="divide-y divide-zinc-100">
                {deals.map((d) => (
                  <Link
                    key={d.id}
                    href={`/app/deals/${d.id}`}
                    className="flex items-center justify-between gap-3 py-2 text-xs hover:bg-zinc-50"
                  >
                    <div className="font-semibold text-zinc-900">{d.title}</div>
                    <div className="flex items-center gap-2">
                      {isWorkspaceMode && d.workspace_id && ctx.companyNameById[d.workspace_id] && (
                        <Badge className="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                          {ctx.companyNameById[d.workspace_id]}
                        </Badge>
                      )}
                      <span className="font-mono font-bold text-zinc-800">{fmtMoney(Number(d.value) || 0)}</span>
                      <Badge className="bg-zinc-100 text-zinc-700">{d.status}</Badge>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {tickets.length > 0 && (
            <section className="card space-y-2 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <Ticket className="h-4 w-4 text-brand-600" /> Chamados ({tickets.length})
              </h2>
              <div className="divide-y divide-zinc-100">
                {tickets.map((t) => (
                  <Link
                    key={t.id}
                    href={`/app/tickets/${t.id}`}
                    className="flex items-center justify-between gap-3 py-2 text-xs hover:bg-zinc-50"
                  >
                    <div>
                      <span className="font-mono font-bold text-brand-700">#{t.number ?? "—"}</span>{" "}
                      <span className="font-semibold text-zinc-900">{t.subject}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {isWorkspaceMode && t.workspace_id && ctx.companyNameById[t.workspace_id] && (
                        <Badge className="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                          {ctx.companyNameById[t.workspace_id]}
                        </Badge>
                      )}
                      <Badge className="bg-zinc-100 text-zinc-700">{t.priority}</Badge>
                      <Badge className="bg-zinc-100 text-zinc-700">{t.status}</Badge>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {products.length > 0 && (
            <section className="card space-y-2 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <Package className="h-4 w-4 text-brand-600" /> Produtos e Serviços ({products.length})
              </h2>
              <div className="divide-y divide-zinc-100">
                {products.map((p) => (
                  <Link
                    key={p.id}
                    href="/app/crm/products"
                    className="flex items-center justify-between gap-3 py-2 text-xs hover:bg-zinc-50"
                  >
                    <div>
                      <span className="font-semibold text-zinc-900">{p.name}</span>
                      {p.sku && <span className="ml-2 font-mono text-zinc-400">({p.sku})</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      {isWorkspaceMode && p.workspace_id && ctx.companyNameById[p.workspace_id] && (
                        <Badge className="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                          {ctx.companyNameById[p.workspace_id]}
                        </Badge>
                      )}
                      <span className="font-mono font-bold text-zinc-800">{fmtMoney(Number(p.price) || 0)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {kbDocs.length > 0 && (
            <section className="card space-y-2 p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <BookOpen className="h-4 w-4 text-brand-600" /> Base de Conhecimento ({kbDocs.length})
              </h2>
              <div className="divide-y divide-zinc-100">
                {kbDocs.map((doc) => (
                  <Link
                    key={doc.id}
                    href={`/app/knowledge/${doc.knowledge_base_id}`}
                    className="flex items-center justify-between gap-3 py-2 text-xs hover:bg-zinc-50"
                  >
                    <span className="font-semibold text-zinc-900">{doc.title}</span>
                    <div className="flex items-center gap-2">
                      {isWorkspaceMode && doc.workspace_id && ctx.companyNameById[doc.workspace_id] && (
                        <Badge className="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                          {ctx.companyNameById[doc.workspace_id]}
                        </Badge>
                      )}
                      <Badge className="bg-zinc-100 text-zinc-600">{doc.source_type}</Badge>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
