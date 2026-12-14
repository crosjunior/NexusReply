"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Clock, User, Building2, Kanban, Table2, TrendingUp, Search, AlertTriangle, MessageSquare } from "lucide-react";
import { Modal, Field, Feedback } from "@/components/ui/Modal";
import { OriginBadge } from "@/components/crm/OriginBadge";
import { moveDealStage, saveDeal, type DealInput } from "@/app/app/deals/actions";
import { daysInStage, forecastByMonth, isStale, weightedValue, FIELD_LABELS } from "@/lib/crm/pipelines";
import { fmtDate, fmtMoney } from "@/lib/crm/format";

export interface BoardStage {
  id: string;
  name: string;
  position: number;
  probability: number;
  color: string;
  max_days: number | null;
  required_fields: string[] | null;
  is_won: boolean;
  is_lost: boolean;
  exit_criteria: string | null;
}

export interface BoardDeal {
  id: string;
  title: string;
  value: number;
  recurring_value: number;
  probability: number | null;
  stage_id: string;
  status: "open" | "won" | "lost";
  contact_id: string | null;
  company_id: string | null;
  owner_user_id: string | null;
  expected_close_date: string | null;
  stage_entered_at: string;
  created_at: string;
  lost_reason: string | null;
  source?: string | null;
  conversation_id?: string | null;
  contacts: {
    name: string | null;
    username: string | null;
    phone_number: string | null;
    channel?: string | null;
    origin?: string | null;
  } | null;
  companies: { name: string; trade_name: string | null } | null;
}

type Opt = { id: string; label: string };

export function DealsBoard({
  pipelines,
  pipelineId,
  stages,
  deals,
  contacts,
  companies,
  members,
  currentUserId,
  canCreate,
}: {
  pipelines: { id: string; name: string }[];
  pipelineId: string;
  stages: BoardStage[];
  deals: BoardDeal[];
  contacts: Opt[];
  companies: Opt[];
  members: Opt[];
  currentUserId: string;
  canCreate: boolean;
}) {
  const router = useRouter();
  const [items, setItems] = useState<BoardDeal[]>(deals);
  useEffect(() => setItems(deals), [deals]);
  const [view, setView] = useState<"kanban" | "table" | "forecast">("kanban");
  const [owner, setOwner] = useState<"all" | "mine">("all");
  const [q, setQ] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [pendingMove, setPendingMove] = useState<{ deal: BoardDeal; to: BoardStage } | null>(null);
  const [reason, setReason] = useState("");
  const [competitor, setCompetitor] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [form, setForm] = useState<DealInput>({ title: "", pipeline_id: pipelineId, value: 0 });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const stageById = useMemo(() => new Map(stages.map((s) => [s.id, s])), [stages]);

  const visible = items
    .filter((d) => (owner === "mine" ? d.owner_user_id === currentUserId : true))
    .filter((d) => !q || `${d.title} ${d.contacts?.name ?? ""} ${d.companies?.name ?? ""}`.toLowerCase().includes(q.toLowerCase()));

  const openDeals = visible.filter((d) => d.status === "open");
  const prob = (d: BoardDeal) => d.probability ?? stageById.get(d.stage_id)?.probability ?? 0;
  const totalOpen = openDeals.reduce((s, d) => s + Number(d.value || 0), 0);
  const totalWeighted = openDeals.reduce((s, d) => s + weightedValue(d.value, prob(d)), 0);
  const staleCount = openDeals.filter((d) => isStale(d.stage_entered_at, stageById.get(d.stage_id)?.max_days)).length;

  function requestMove(deal: BoardDeal, toStageId: string) {
    const to = stageById.get(toStageId);
    const from = stageById.get(deal.stage_id);
    if (!to || deal.stage_id === toStageId) return;
    setError(null);
    const needsReason = to.is_lost || (from && to.position < from.position && !from.is_won && !from.is_lost);
    if (needsReason) {
      setReason("");
      setCompetitor("");
      setPendingMove({ deal, to });
      return;
    }
    doMove(deal, to);
  }

  function doMove(deal: BoardDeal, to: BoardStage, extra?: { reason?: string; lostReason?: string; competitor?: string }) {
    const prevSnapshot = deal;
    const nextStatus: BoardDeal["status"] = to.is_won ? "won" : to.is_lost ? "lost" : "open";
    setItems((prev) =>
      prev.map((x) =>
        x.id === deal.id
          ? {
              ...x,
              stage_id: to.id,
              status: nextStatus,
              stage_entered_at: new Date().toISOString(),
              lost_reason: to.is_lost ? extra?.lostReason ?? x.lost_reason : x.lost_reason,
            }
          : x,
      ),
    );
    start(async () => {
      const r = await moveDealStage({ dealId: deal.id, toStageId: to.id, ...extra });
      if (!r.ok) {
        setError(r.error);
        setItems((prev) => prev.map((x) => (x.id === deal.id ? prevSnapshot : x)));
      } else {
        setPendingMove(null);
      }
    });
  }

  function confirmReasonMove() {
    if (!pendingMove) return;
    const { deal, to } = pendingMove;
    if (to.is_lost) doMove(deal, to, { lostReason: reason, competitor });
    else doMove(deal, to, { reason });
  }

  function submitNew(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveDeal({ ...form, pipeline_id: pipelineId });
      if (r.ok && r.data) {
        const contactLabel = contacts.find((c) => c.id === form.contact_id)?.label ?? null;
        const companyLabel = companies.find((c) => c.id === form.company_id)?.label ?? null;
        const stageId = r.data.stage_id ?? form.stage_id ?? stages[0]?.id ?? "";
        const nowIso = new Date().toISOString();
        const created: BoardDeal = {
          id: r.data.id,
          title: form.title.trim(),
          value: Number(form.value) || 0,
          recurring_value: Number(form.recurring_value) || 0,
          probability: form.probability ?? null,
          stage_id: stageId,
          status: "open",
          contact_id: form.contact_id ?? null,
          company_id: form.company_id ?? null,
          owner_user_id: form.owner_user_id ?? currentUserId,
          expected_close_date: form.expected_close_date ?? null,
          stage_entered_at: nowIso,
          created_at: nowIso,
          lost_reason: null,
          contacts: contactLabel ? { name: contactLabel, username: null, phone_number: null } : null,
          companies: companyLabel ? { name: companyLabel, trade_name: companyLabel } : null,
        };
        setItems((prev) => [created, ...prev]);
        setNewOpen(false);
      } else if (!r.ok) setMsg({ ok: false, text: r.error });
    });
  }

  const forecast = forecastByMonth(visible.map((d) => ({ value: d.value, probability: prob(d), expected_close_date: d.expected_close_date, status: d.status })));
  const maxForecast = Math.max(1, ...forecast.map((f) => f.total));

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <select
          className="input lg:w-60"
          value={pipelineId}
          onChange={(e) => router.push(`/app/deals?pipeline=${e.target.value}`)}
          aria-label="Selecionar funil"
        >
          {pipelines.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input className="input pl-9" placeholder="Buscar negócio, contato ou empresa..." value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar negócios" />
        </label>
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1">
          <button type="button" onClick={() => setOwner("all")} className={`rounded-md px-3 py-1.5 text-xs ${owner === "all" ? "bg-white shadow-xs" : "text-zinc-600"}`}>Todos</button>
          <button type="button" onClick={() => setOwner("mine")} className={`rounded-md px-3 py-1.5 text-xs ${owner === "mine" ? "bg-white shadow-xs" : "text-zinc-600"}`}>Meus</button>
        </div>
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1" aria-label="Visualização">
          <button type="button" title="Kanban" onClick={() => setView("kanban")} className={`rounded-md px-2.5 py-1.5 ${view === "kanban" ? "bg-white shadow-xs" : "text-zinc-600"}`}><Kanban className="h-4 w-4" /></button>
          <button type="button" title="Tabela" onClick={() => setView("table")} className={`rounded-md px-2.5 py-1.5 ${view === "table" ? "bg-white shadow-xs" : "text-zinc-600"}`}><Table2 className="h-4 w-4" /></button>
          <button type="button" title="Previsão" onClick={() => setView("forecast")} className={`rounded-md px-2.5 py-1.5 ${view === "forecast" ? "bg-white shadow-xs" : "text-zinc-600"}`}><TrendingUp className="h-4 w-4" /></button>
        </div>
        {canCreate && (
          <button type="button" className="btn-primary" onClick={() => { setForm({ title: "", pipeline_id: pipelineId, value: 0, owner_user_id: currentUserId }); setMsg(null); setNewOpen(true); }}>
            <Plus className="h-4 w-4" /> Novo negócio
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="card p-3"><div className="text-[11px] text-zinc-500">Negócios abertos</div><div className="text-lg font-bold">{openDeals.length}</div></div>
        <div className="card p-3"><div className="text-[11px] text-zinc-500">Pipeline total</div><div className="text-lg font-bold">{fmtMoney(totalOpen)}</div></div>
        <div className="card p-3"><div className="text-[11px] text-zinc-500">Pipeline ponderado</div><div className="text-lg font-bold text-emerald-700">{fmtMoney(totalWeighted)}</div></div>
        <div className="card p-3"><div className="text-[11px] text-zinc-500">Parados acima do limite</div><div className={`text-lg font-bold ${staleCount ? "text-red-600" : ""}`}>{staleCount}</div></div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
          <button type="button" className="ml-auto font-bold" onClick={() => setError(null)} aria-label="Fechar">×</button>
        </div>
      )}

      {view === "kanban" && (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {stages.map((stage) => {
            const stageDeals = visible.filter((d) => d.stage_id === stage.id);
            const total = stageDeals.reduce((s, d) => s + Number(d.value || 0), 0);
            return (
              <section
                key={stage.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  const d = visible.find((x) => x.id === dragId);
                  if (d) requestMove(d, stage.id);
                  setDragId(null);
                }}
                className={`flex w-72 shrink-0 flex-col rounded-xl border bg-zinc-100/70 p-2.5 ${dragId ? "border-dashed border-brand-300" : "border-transparent"}`}
                aria-label={`Etapa ${stage.name}`}
              >
                <header className="mb-2 px-1">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: stage.color }} />
                    <span className="truncate text-sm font-semibold">{stage.name}</span>
                    <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[11px] font-medium">{stageDeals.length}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-500">
                    {stage.probability}% · {fmtMoney(total)} · pond. {fmtMoney(weightedValue(total, stage.probability))}
                  </div>
                </header>
                <div className="flex min-h-24 flex-1 flex-col gap-2">
                  {stageDeals.map((d) => {
                    const days = daysInStage(d.stage_entered_at);
                    const stale = d.status === "open" && isStale(d.stage_entered_at, stage.max_days);
                    return (
                      <article
                        key={d.id}
                        draggable
                        onDragStart={() => setDragId(d.id)}
                        onDragEnd={() => setDragId(null)}
                        className={`cursor-grab rounded-lg border bg-white p-3 shadow-xs transition hover:shadow-md ${stale ? "border-red-300 ring-1 ring-red-200" : "border-zinc-200"} ${d.status !== "open" ? "opacity-75" : ""}`}
                      >
                        <Link href={`/app/deals/${d.id}`} className="block text-sm font-semibold leading-tight text-zinc-900 hover:text-brand-700">{d.title}</Link>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="text-base font-bold text-emerald-700">{fmtMoney(d.value)}</span>
                          {(d.source || d.contacts) && (
                            <OriginBadge
                              origin={d.contacts?.origin}
                              channel={d.contacts?.channel}
                              source={d.source}
                              phoneNumber={d.contacts?.phone_number}
                              compact
                            />
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-zinc-500">
                          {d.contacts && <span className="flex items-center gap-1"><User className="h-3 w-3" />{d.contacts.name || d.contacts.username || d.contacts.phone_number}</span>}
                          {d.companies && <span className="flex items-center gap-1"><Building2 className="h-3 w-3" />{d.companies.trade_name || d.companies.name}</span>}
                          <span className={`flex items-center gap-1 ${stale ? "font-semibold text-red-600" : ""}`}><Clock className="h-3 w-3" />{days}d{stale ? " (parado)" : ""}</span>
                        </div>
                        {d.conversation_id && (
                          <Link
                            href={`/app/inbox?conversation=${d.conversation_id}`}
                            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-brand-700 hover:underline"
                          >
                            <MessageSquare className="h-3 w-3" /> Abrir conversa
                          </Link>
                        )}
                        <label className="mt-2 block">
                          <span className="sr-only">Mover para etapa</span>
                          <select
                            className="w-full rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] text-zinc-600"
                            value={d.stage_id}
                            onChange={(e) => requestMove(d, e.target.value)}
                            disabled={pending}
                          >
                            {stages.map((s) => (
                              <option key={s.id} value={s.id}>Mover: {s.name}</option>
                            ))}
                          </select>
                        </label>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {view === "table" && (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
              <tr>
                <th className="px-4 py-3 font-medium">Negócio</th>
                <th className="px-4 py-3 font-medium">Etapa</th>
                <th className="px-4 py-3 font-medium">Valor</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">Prob.</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">Previsão</th>
                <th className="hidden px-4 py-3 font-medium lg:table-cell">Responsável</th>
                <th className="px-4 py-3 font-medium">Aging</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {visible.map((d) => {
                const st = stageById.get(d.stage_id);
                return (
                  <tr key={d.id} className="hover:bg-zinc-50/60">
                    <td className="px-4 py-2.5">
                      <Link href={`/app/deals/${d.id}`} className="font-medium hover:text-brand-700">{d.title}</Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                        <span>{d.companies?.trade_name || d.companies?.name || d.contacts?.name || "—"}</span>
                        {(d.source || d.contacts) && (
                          <OriginBadge
                            origin={d.contacts?.origin}
                            channel={d.contacts?.channel}
                            source={d.source}
                            phoneNumber={d.contacts?.phone_number}
                            compact
                          />
                        )}
                        {d.conversation_id && (
                          <Link href={`/app/inbox?conversation=${d.conversation_id}`} className="inline-flex items-center gap-0.5 text-brand-700 hover:underline">
                            <MessageSquare className="h-3 w-3" /> Conversa
                          </Link>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-xs"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: st?.color }} />{st?.name}</span></td>
                    <td className="px-4 py-2.5 font-mono text-xs">{fmtMoney(d.value)}</td>
                    <td className="hidden px-4 py-2.5 text-xs md:table-cell">{prob(d)}%</td>
                    <td className="hidden px-4 py-2.5 text-xs md:table-cell">{fmtDate(d.expected_close_date)}</td>
                    <td className="hidden px-4 py-2.5 text-xs lg:table-cell">{members.find((m) => m.id === d.owner_user_id)?.label ?? "—"}</td>
                    <td className="px-4 py-2.5 text-xs">{daysInStage(d.stage_entered_at)}d</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {view === "forecast" && (
        <div className="card space-y-3 p-5">
          <h2 className="text-sm font-semibold">Previsão de receita por mês (negócios abertos)</h2>
          {forecast.length === 0 && <p className="text-xs text-zinc-500">Defina datas estimadas de fechamento para gerar o forecast.</p>}
          {forecast.map((f) => (
            <div key={f.month} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="font-medium">{f.month === "sem-data" ? "Sem data prevista" : new Date(`${f.month}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })} · {f.count} negócio(s)</span>
                <span>{fmtMoney(f.total)} · <span className="font-semibold text-emerald-700">pond. {fmtMoney(f.weighted)}</span></span>
              </div>
              <div className="relative h-3 overflow-hidden rounded-full bg-zinc-100">
                <div className="absolute inset-y-0 left-0 rounded-full bg-brand-200" style={{ width: `${(f.total / maxForecast) * 100}%` }} />
                <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-500" style={{ width: `${(f.weighted / maxForecast) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={!!pendingMove}
        onClose={() => setPendingMove(null)}
        title={pendingMove?.to.is_lost ? "Registrar perda do negócio" : "Justificar retrocesso de etapa"}
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setPendingMove(null)}>Cancelar</button>
            <button type="button" className="btn-primary" disabled={pending || !reason.trim()} onClick={confirmReasonMove}>Confirmar</button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-zinc-600">
            {pendingMove?.to.is_lost
              ? "O motivo de perda é obrigatório e alimenta os relatórios de perdas e o Lead Intelligence."
              : `Mover "${pendingMove?.deal.title}" para uma etapa anterior exige um motivo (fica no histórico).`}
          </p>
          <Field label={pendingMove?.to.is_lost ? "Motivo da perda" : "Motivo do retrocesso"} required>
            {pendingMove?.to.is_lost ? (
              <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Selecione…</option>
                {["Preço", "Concorrente", "Sem orçamento", "Sem resposta / sumiu", "Timing / adiado", "Não era o perfil", "Escolheu fazer internamente", "Outro"].map((r) => <option key={r}>{r}</option>)}
              </select>
            ) : (
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
            )}
          </Field>
          {pendingMove?.to.is_lost && (
            <Field label="Concorrente (se conhecido)">
              <input className="input" value={competitor} onChange={(e) => setCompetitor(e.target.value)} />
            </Field>
          )}
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
      </Modal>

      <Modal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        title="Novo negócio"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setNewOpen(false)}>Cancelar</button>
            <button type="submit" form="deal-form" className="btn-primary" disabled={pending}>{pending ? "Salvando..." : "Criar negócio"}</button>
          </>
        }
      >
        <form id="deal-form" onSubmit={submitNew} className="space-y-3">
          <Feedback message={msg} onClose={() => setMsg(null)} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Título" required className="sm:col-span-2">
              <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required placeholder="Ex.: Locação de loja – Shopping Villamar" />
            </Field>
            <Field label="Valor (R$)">
              <input className="input" type="number" min={0} step="0.01" value={form.value ?? 0} onChange={(e) => setForm({ ...form, value: Number(e.target.value) })} />
            </Field>
            <Field label="Etapa inicial">
              <select className="input" value={form.stage_id ?? stages[0]?.id} onChange={(e) => setForm({ ...form, stage_id: e.target.value })}>
                {stages.filter((s) => !s.is_won && !s.is_lost).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Previsão de fechamento">
              <input className="input" type="date" value={form.expected_close_date ?? ""} onChange={(e) => setForm({ ...form, expected_close_date: e.target.value || null })} />
            </Field>
            <Field label="Responsável">
              <select className="input" value={form.owner_user_id ?? currentUserId} onChange={(e) => setForm({ ...form, owner_user_id: e.target.value })}>
                {members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </Field>
            <Field label="Contato">
              <select className="input" value={form.contact_id ?? ""} onChange={(e) => setForm({ ...form, contact_id: e.target.value || null })}>
                <option value="">—</option>
                {contacts.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="Empresa">
              <select className="input" value={form.company_id ?? ""} onChange={(e) => setForm({ ...form, company_id: e.target.value || null })}>
                <option value="">—</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </Field>
            <Field label="Origem">
              <input className="input" value={form.source ?? ""} onChange={(e) => setForm({ ...form, source: e.target.value })} placeholder="WhatsApp, indicação..." />
            </Field>
          </div>
          {stages[0]?.required_fields?.length ? (
            <p className="text-[11px] text-zinc-500">Campos exigidos nas próximas etapas: {[...new Set(stages.flatMap((s) => s.required_fields ?? []))].map((f) => FIELD_LABELS[f] ?? f).join(", ")}.</p>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}
