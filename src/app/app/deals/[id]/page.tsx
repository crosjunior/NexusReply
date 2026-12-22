import Link from "next/link";
import { notFound } from "next/navigation";
import { Briefcase, History, MessageSquare } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { admin } from "@/lib/supabase/admin";
import { loadMembers, memberName } from "@/lib/crm/members";
import { PageHeader, Badge } from "@/components/ui/page";
import { OriginBadge } from "@/components/crm/OriginBadge";
import { DealEditor } from "@/components/crm/DealEditor";
import { DealProposalsPanel, type CatalogProductOption } from "@/components/crm/DealProposalsPanel";
import { ActivitiesManager, type ActivityRow } from "@/components/crm/ActivitiesManager";
import { daysInStage, weightedValue } from "@/lib/crm/pipelines";
import { fmtDateTime, fmtMoney } from "@/lib/crm/format";
import { parseProductDetails } from "@/lib/crm/products";
import { isMissingProposalsTableError, type ProposalRow, type ProposalTemplateRow } from "@/lib/crm/proposals";
import { isWorkspaceFeatureEnabled } from "@/lib/workspace/features";
import { isTimeoutOverdue } from "@/lib/crm/brand-routing";

export const dynamic = "force-dynamic";

export default async function DealDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getCrmContext();
  const db = admin();

  const withOrigin = await db
    .from("deals")
    .select("*, contacts(id, name, username, phone_number, email, channel, origin), companies(id, name, trade_name)")
    .eq("id", id)
    .eq("workspace_id", ctx.workspaceId)
    .is("deleted_at", null)
    .maybeSingle();
  const deal = withOrigin.error
    ? (
        await db
          .from("deals")
          .select("*, contacts(id, name, username, phone_number, email, channel), companies(id, name, trade_name)")
          .eq("id", id)
          .eq("workspace_id", ctx.workspaceId)
          .is("deleted_at", null)
          .maybeSingle()
      ).data
    : withOrigin.data;
  if (!deal) notFound();

  const [stagesRes, historyRes, actsRes, contactsRes, companiesRes, members, pipeRes, proposalsEnabled] = await Promise.all([
    db.from("pipeline_stages").select("id, name, position, probability, color, is_won, is_lost").eq("pipeline_id", deal.pipeline_id).order("position"),
    db.from("deal_stage_history").select("id, from_stage_id, to_stage_id, from_value, to_value, reason, changed_by, created_at").eq("deal_id", id).order("created_at", { ascending: false }),
    db
      .from("activities")
      .select("id, type, title, description, due_at, completed_at, priority, result, contact_id, deal_id, ticket_id, owner_user_id, created_at, contacts(name, username, phone_number), deals(title)")
      .eq("deal_id", id)
      .order("created_at", { ascending: false }),
    db.from("contacts").select("id, name, username, phone_number").eq("workspace_id", ctx.workspaceId).order("name").limit(500),
    db.from("companies").select("id, name, trade_name").eq("workspace_id", ctx.workspaceId).is("deleted_at", null).order("name").limit(500),
    loadMembers(ctx.workspaceId),
    db.from("pipelines").select("name").eq("id", deal.pipeline_id).maybeSingle(),
    isWorkspaceFeatureEnabled(ctx.workspaceId, "proposals"),
  ]);

  let dealProposals: ProposalRow[] = [];
  let proposalTemplates: ProposalTemplateRow[] = [];
  let catalogProducts: CatalogProductOption[] = [];
  let hasWhatsappConversation = false;

  if (proposalsEnabled) {
    try {
      const [propsRes, tplsRes, prodsRes, waConvRes] = await Promise.all([
        db
          .from("proposals")
          .select("*")
          .eq("workspace_id", ctx.workspaceId)
          .eq("deal_id", deal.id)
          .order("created_at", { ascending: false })
          .limit(50),
        db
          .from("proposal_templates")
          .select("*")
          .eq("workspace_id", ctx.workspaceId)
          .order("is_default", { ascending: false })
          .order("updated_at", { ascending: false })
          .limit(20),
        db
          .from("products")
          .select("id, name, sku, category, location, price, recurrence, description, attributes, availability_status, offer_type, kind")
          .eq("workspace_id", ctx.workspaceId)
          .eq("status", "active")
          .order("name")
          .limit(200),
        deal.conversation_id
          ? db
              .from("conversations")
              .select("id, channel")
              .eq("id", deal.conversation_id)
              .eq("workspace_id", ctx.workspaceId)
              .maybeSingle()
          : deal.contact_id
            ? db
                .from("conversations")
                .select("id, channel")
                .eq("workspace_id", ctx.workspaceId)
                .eq("contact_id", deal.contact_id)
                .eq("channel", "whatsapp")
                .limit(1)
                .maybeSingle()
            : Promise.resolve({ data: null, error: null }),
      ]);

      if (!propsRes.error) {
        dealProposals = (propsRes.data ?? []) as ProposalRow[];
      } else if (!isMissingProposalsTableError(propsRes.error)) {
        console.warn("[deal/page] erro ao carregar propostas:", propsRes.error.message);
      }
      if (!tplsRes.error) {
        proposalTemplates = (tplsRes.data ?? []) as ProposalTemplateRow[];
      }
      catalogProducts = (prodsRes.data ?? []).map((p) => {
        const parsed = parseProductDetails(p as Record<string, unknown>);
        return {
          id: p.id as string,
          name: p.name as string,
          sku: (p.sku as string | null) ?? null,
          category: (p.category as string | null) ?? null,
          location: parsed.location,
          price: Number(p.price) || 0,
          recurrence: (p.recurrence as string) || "one_time",
          attributes: parsed.attributes,
        };
      });
      hasWhatsappConversation = waConvRes.data?.channel === "whatsapp";
    } catch (err) {
      console.warn("[deal/page] falha isolada ao carregar propostas:", err);
    }
  }

  const stages = stagesRes.data ?? [];
  const stage = stages.find((s) => s.id === deal.stage_id);
  let brandName: string | null = (deal.brand_name_raw as string | null) ?? null;
  let occupancy: {
    operational_status: string | null;
    timeout_date: string | null;
    timeout_completed: boolean;
    dashboard_note: string | null;
    sucs: string[];
  } | null = null;
  try {
    if (deal.brand_id) {
      const bRes = await db.from("brands").select("name").eq("id", deal.brand_id).eq("workspace_id", ctx.workspaceId).maybeSingle();
      if (!bRes.error && bRes.data?.name) brandName = String(bRes.data.name);
    }
    const oRes = await db
      .from("occupancies")
      .select("id, operational_status, timeout_date, timeout_completed, dashboard_note")
      .eq("deal_id", deal.id)
      .eq("workspace_id", ctx.workspaceId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!oRes.error && oRes.data?.id) {
      const lRes = await db
        .from("occupancy_units")
        .select("commercial_units(suc)")
        .eq("occupancy_id", oRes.data.id)
        .eq("workspace_id", ctx.workspaceId);
      const sucs = (lRes.data ?? [])
        .map((r) => (r.commercial_units as unknown as { suc?: string } | null)?.suc)
        .filter((s): s is string => Boolean(s));
      occupancy = {
        operational_status: (oRes.data.operational_status as string | null) ?? null,
        timeout_date: (oRes.data.timeout_date as string | null) ?? null,
        timeout_completed: Boolean(oRes.data.timeout_completed),
        dashboard_note: (oRes.data.dashboard_note as string | null) ?? null,
        sucs,
      };
    }
  } catch {
    // degradado de forma segura caso migration 0068 não esteja aplicada
  }
  const dealAlerts = Array.isArray(deal.alerts) ? (deal.alerts as string[]) : [];
  const timeoutOverdue = isTimeoutOverdue(occupancy?.timeout_date, occupancy?.timeout_completed);

  const stageName = (sid?: string | null) => stages.find((s) => s.id === sid)?.name ?? "—";
  const probability = deal.probability ?? stage?.probability ?? 0;
  const contact = deal.contacts as {
    id: string;
    name: string | null;
    username: string | null;
    phone_number: string | null;
    email: string | null;
    channel?: string | null;
    origin?: string | null;
  } | null;
  const company = deal.companies as { id: string; name: string; trade_name: string | null } | null;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Briefcase}
        title={deal.title}
        description={`${pipeRes.data?.name ?? "Funil"} · ${stage?.name ?? "—"} · ${daysInStage(deal.stage_entered_at)} dia(s) na etapa`}
        breadcrumb={[{ label: "CRM" }, { label: "Funis", href: `/app/deals?pipeline=${deal.pipeline_id}` }, { label: deal.title }]}
      />

      {/* Barra de etapas */}
      <ol className="flex gap-1 overflow-x-auto" aria-label="Etapas do funil">
        {stages.map((s) => {
          const reached = stage ? s.position <= stage.position && !s.is_lost : false;
          const current = s.id === deal.stage_id;
          return (
            <li key={s.id} className={`min-w-28 flex-1 rounded-md px-2 py-1.5 text-center text-[11px] font-medium ${current ? "text-white" : reached ? "bg-brand-100 text-brand-800" : "bg-zinc-100 text-zinc-500"}`} style={current ? { backgroundColor: s.color } : undefined}>
              {s.name}
            </li>
          );
        })}
      </ol>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <DealEditor
            deal={{
              id: deal.id,
              title: deal.title,
              pipeline_id: deal.pipeline_id,
              value: Number(deal.value),
              recurring_value: Number(deal.recurring_value),
              probability: deal.probability,
              contact_id: deal.contact_id,
              company_id: deal.company_id,
              owner_user_id: deal.owner_user_id,
              expected_close_date: deal.expected_close_date,
              source: deal.source,
              competitor: deal.competitor,
              notes: deal.notes,
            }}
            status={deal.status}
            stageId={deal.stage_id}
            stages={stages.map((s) => ({ id: s.id, name: s.name, is_lost: s.is_lost, position: s.position }))}
            contacts={(contactsRes.data ?? []).map((c) => ({ id: c.id, label: c.name || (c.username ? `@${c.username}` : c.phone_number) || "Contato" }))}
            companies={(companiesRes.data ?? []).map((c) => ({ id: c.id, label: c.trade_name || c.name }))}
            members={members.map((m) => ({ id: m.user_id, label: m.name }))}
            canEdit={ctx.can("deals", "U")}
            canDelete={ctx.can("deals", "D")}
          />

          {proposalsEnabled && (
            <DealProposalsPanel
              dealId={deal.id}
              proposals={dealProposals}
              templates={proposalTemplates}
              products={catalogProducts}
              canEdit={ctx.can("deals", "U")}
              hasWhatsappConversation={hasWhatsappConversation}
            />
          )}

          <section className="space-y-2">
            <h2 className="text-sm font-semibold text-zinc-900">Atividades do negócio</h2>
            <ActivitiesManager
              initial={(actsRes.data ?? []) as unknown as ActivityRow[]}
              contacts={(contactsRes.data ?? []).map((c) => ({ id: c.id, label: c.name || c.username || c.phone_number || "Contato" }))}
              deals={[{ id: deal.id, label: deal.title }]}
              members={members.map((m) => ({ id: m.user_id, label: m.name }))}
              currentUserId={ctx.userId}
              defaultDealId={deal.id}
              defaultContactId={deal.contact_id ?? undefined}
              compact
            />
          </section>
        </div>

        <aside className="space-y-4">
          <div className="card space-y-2 p-5 text-sm">
            <div className="flex justify-between"><span className="text-zinc-500">Valor</span><span className="font-bold text-emerald-700">{fmtMoney(deal.value)}</span></div>
            <div className="flex justify-between"><span className="text-zinc-500">Probabilidade</span><span>{probability}%</span></div>
            <div className="flex justify-between"><span className="text-zinc-500">Ponderado</span><span className="font-semibold">{fmtMoney(weightedValue(Number(deal.value), probability))}</span></div>
            <div className="flex justify-between"><span className="text-zinc-500">Status</span>
              <Badge className={deal.status === "won" ? "bg-emerald-50 text-emerald-700" : deal.status === "lost" ? "bg-red-50 text-red-700" : "bg-brand-50 text-brand-700"}>{deal.status === "won" ? "Ganho" : deal.status === "lost" ? "Perdido" : "Aberto"}</Badge>
            </div>
            {deal.lost_reason && <div className="rounded-md bg-red-50 p-2 text-xs text-red-700">Motivo da perda: {deal.lost_reason}{deal.competitor ? ` · Concorrente: ${deal.competitor}` : ""}</div>}
            <div className="flex justify-between"><span className="text-zinc-500">Responsável</span><span>{memberName(members, deal.owner_user_id)}</span></div>
            {(deal.source || contact) && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Origem</span>
                <OriginBadge
                  origin={contact?.origin}
                  channel={contact?.channel}
                  source={deal.source}
                  phoneNumber={contact?.phone_number}
                />
              </div>
            )}
            {deal.conversation_id && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Atendimento</span>
                <Link
                  href={`/app/inbox?conversation=${deal.conversation_id}`}
                  className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
                >
                  <MessageSquare className="h-3.5 w-3.5" /> Abrir conversa
                </Link>
              </div>
            )}
            {contact && <div className="flex justify-between gap-2"><span className="text-zinc-500">Contato</span><Link href={`/app/contacts/${contact.id}`} className="truncate text-brand-700 hover:underline">{contact.name || contact.username || contact.phone_number}</Link></div>}
            {company && <div className="flex justify-between gap-2"><span className="text-zinc-500">Empresa</span><Link href={`/app/crm/companies/${company.id}`} className="truncate text-brand-700 hover:underline">{company.trade_name || company.name}</Link></div>}
          </div>

          {(brandName || occupancy || dealAlerts.length > 0) && (
            <div className="card space-y-2 p-5 text-sm">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Prospecção &amp; Ocupação</h3>
              {brandName && (
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Marca</span>
                  <span className="font-medium text-zinc-900">{brandName}</span>
                </div>
              )}
              {occupancy?.operational_status && (
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">Ocupação</span>
                  <span className="font-medium text-zinc-800">{occupancy.operational_status}</span>
                </div>
              )}
              {occupancy && occupancy.sucs.length > 0 && (
                <div className="flex justify-between gap-2">
                  <span className="text-zinc-500">SUC</span>
                  <span className="font-mono text-xs text-zinc-800">{occupancy.sucs.join(", ")}</span>
                </div>
              )}
              {occupancy?.timeout_date && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500">Prazo</span>
                  <span className="flex items-center gap-1.5 text-xs">
                    <span>{occupancy.timeout_date}</span>
                    {timeoutOverdue && (
                      <Badge className="bg-red-100 text-red-700">Vencido</Badge>
                    )}
                    {occupancy.timeout_completed && (
                      <Badge className="bg-emerald-50 text-emerald-700">Concluído</Badge>
                    )}
                  </span>
                </div>
              )}
              {occupancy?.dashboard_note && (
                <div className="rounded-md bg-zinc-50 p-2 text-xs text-zinc-700">{occupancy.dashboard_note}</div>
              )}
              {dealAlerts.length > 0 && (
                <div className="space-y-1 pt-1">
                  <span className="text-xs font-medium text-amber-800">Alertas</span>
                  <ul className="list-disc space-y-0.5 pl-4 text-xs text-amber-700">
                    {dealAlerts.map((a, i) => (
                      <li key={i}>{a}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="card p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><History className="h-4 w-4 text-brand-600" /> Histórico</h2>
            <ol className="space-y-3 border-l border-zinc-200 pl-4">
              {(historyRes.data ?? []).map((h) => (
                <li key={h.id} className="relative text-xs">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand-500" />
                  <div className="font-medium text-zinc-800">
                    {h.to_stage_id ? (h.from_stage_id ? `${stageName(h.from_stage_id)} → ${stageName(h.to_stage_id)}` : `Entrou em ${stageName(h.to_stage_id)}`) : `Valor: ${fmtMoney(h.from_value)} → ${fmtMoney(h.to_value)}`}
                  </div>
                  {h.reason && <div className="text-zinc-500">{h.reason}</div>}
                  <div className="text-[10px] text-zinc-400">{fmtDateTime(h.created_at)} · {memberName(members, h.changed_by)}</div>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}
