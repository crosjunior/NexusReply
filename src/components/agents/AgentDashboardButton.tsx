"use client";

import { useState, useTransition } from "react";
import { BarChart3, Loader2, X } from "lucide-react";
import { getAgentDashboardAction } from "@/app/app/agents/actions";
import { RESOLUTION_LABELS, type AgentDashboard, type SurveyResolution } from "@/lib/agents/metrics";

const PERIODS = [7, 30, 90] as const;
const CHANNEL_LABELS: Record<string, string> = { whatsapp: "WhatsApp", instagram: "Instagram", site: "Site" };

function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `${sec} s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h}h ${min % 60}min`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");
const fmt = (n: number) => n.toLocaleString("pt-BR");
const dayLabel = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3">
      <div className="text-[11px] font-medium text-zinc-500">{label}</div>
      <div className="mt-1 text-xl font-bold text-zinc-900 tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-zinc-400">{hint}</div>}
    </div>
  );
}

function DailyBars({ daily }: { daily: AgentDashboard["daily"] }) {
  const max = Math.max(1, ...daily.map((d) => d.queries));
  const ticks = [0, Math.floor((daily.length - 1) / 2), daily.length - 1];
  return (
    <div>
      <div className="relative flex h-40 items-end gap-[2px] border-b border-zinc-200 pt-4">
        <span className="absolute left-0 top-0 text-[10px] text-zinc-400 tabular-nums">{fmt(max)}</span>
        {daily.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 items-end">
            <div
              className="w-full rounded-t-[4px] bg-brand-500 transition-colors group-hover:bg-brand-700"
              style={{ height: d.queries > 0 ? `${Math.max(2, (d.queries / max) * 100)}%` : "0" }}
            />
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-zinc-900 px-2 py-1 text-[11px] text-white shadow group-hover:block">
              <div className="font-semibold">{dayLabel(d.day)}</div>
              <div>{fmt(d.queries)} consultas</div>
              <div>{fmt(d.unanswered)} sem resposta</div>
            </div>
          </div>
        ))}
      </div>
      <div className="relative mt-1 h-4 text-[10px] text-zinc-400">
        {ticks.map((i, k) => (
          <span
            key={k}
            className="absolute"
            style={{
              left: `${((i + 0.5) / daily.length) * 100}%`,
              transform: k === 0 ? "none" : k === 2 ? "translateX(-100%)" : "translateX(-50%)",
            }}
          >
            {daily[i] ? dayLabel(daily[i].day) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

export function AgentDashboardButton({ agentId, agentName }: { agentId: string; agentName: string }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<AgentDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();

  function load(period: number) {
    setDays(period);
    setError(null);
    startLoading(async () => {
      const res = await getAgentDashboardAction(agentId, period).catch(() => ({
        ok: false as const,
        error: "Não foi possível carregar os indicadores.",
      }));
      if (res.ok) setData(res.dashboard);
      else {
        setData(null);
        setError(res.error);
      }
    });
  }

  const d = data;
  const s = d?.survey;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          load(days);
        }}
        className="btn-secondary text-[11px] py-1 px-2.5 flex items-center gap-1"
      >
        <BarChart3 className="h-3 w-3" />
        Dashboard
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setOpen(false)}>
          <div
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-50 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-5 py-4">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-zinc-900">Dashboard · {agentName}</h3>
                <p className="text-[11px] text-zinc-400">Indicadores registrados desde a ativação do dashboard</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
                  {PERIODS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => load(p)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                        days === p ? "bg-brand-600 text-white" : "text-zinc-600 hover:bg-zinc-100"
                      }`}
                    >
                      {p} dias
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                  aria-label="Fechar"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-5 overflow-y-auto p-5">
              {loading && !d && (
                <div className="flex justify-center py-16 text-zinc-400">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
              )}
              {error && (
                <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {error}
                </div>
              )}

              {d && s && (
                <div className={`space-y-5 ${loading ? "opacity-60" : ""}`}>
                  <section className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Atendimento</h4>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                      <Stat label="Consultas" value={fmt(d.queries)} hint={`${fmt(d.conversations)} conversas`} />
                      <Stat label="Respostas originadas" value={fmt(d.answered)} />
                      <Stat label="Palavras retornadas" value={fmt(d.words)} hint={`${fmt(d.avgWordsPerAnswer)} por resposta`} />
                      <Stat label="Sem resposta" value={fmt(d.unanswered)} hint={`${pct(d.unanswered, d.queries)} das consultas`} />
                      <Stat label="Respostas corretas" value={fmt(s.correct)} hint="cliente disse que resolveu totalmente" />
                      <Stat label="Para humano" value={fmt(d.handoffs)} hint={`${pct(d.handoffs, d.queries)} das consultas`} />
                    </div>
                  </section>

                  <section className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Tempo</h4>
                    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                      <Stat
                        label="Tempo médio de atendimento"
                        value={formatDuration(d.avgSessionMs)}
                        hint={`${fmt(d.sessions)} atendimentos · ${formatDuration(d.totalSessionMs)} no total`}
                      />
                      <Stat label="Tempo médio de resposta" value={formatDuration(d.avgLatencyMs)} />
                      <Stat
                        label="Ocioso esperando o cliente"
                        value={formatDuration(d.customerWaitMs)}
                        hint="total dentro dos atendimentos"
                      />
                      <Stat
                        label="Ocioso sem conversas"
                        value={formatDuration(d.agentIdleMs)}
                        hint={`${pct(d.agentIdleMs, d.activeMs)} do tempo ativo (${formatDuration(d.activeMs)})`}
                      />
                    </div>
                  </section>

                  <section className="space-y-2 rounded-xl border border-zinc-200 bg-white p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Consultas por dia</h4>
                    <DailyBars daily={d.daily} />
                  </section>

                  <section className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Satisfação</h4>
                    <div className="grid grid-cols-1 gap-2 lg:grid-cols-3">
                      <div className="grid grid-cols-2 gap-2">
                        <Stat
                          label="NPS do agente"
                          value={s.nps === null ? "—" : String(s.nps)}
                          hint="% nota 5 − % notas 1 a 3"
                        />
                        <Stat
                          label="Nota média"
                          value={s.avgRating === null ? "—" : `${s.avgRating.toLocaleString("pt-BR")}/5`}
                          hint={`${fmt(s.rated)} de ${fmt(s.sent)} pesquisas respondidas`}
                        />
                      </div>
                      <div className="rounded-xl border border-zinc-200 bg-white p-3">
                        <div className="mb-2 text-[11px] font-medium text-zinc-500">Distribuição das notas</div>
                        {[5, 4, 3, 2, 1].map((n) => {
                          const count = s.distribution[n - 1];
                          return (
                            <div key={n} className="flex items-center gap-2 py-0.5 text-[11px] text-zinc-600">
                              <span className="w-3 tabular-nums">{n}</span>
                              <div className="h-2 flex-1 rounded-full bg-zinc-100">
                                <div
                                  className="h-2 rounded-full bg-brand-500"
                                  style={{ width: s.rated ? `${(count / s.rated) * 100}%` : "0" }}
                                />
                              </div>
                              <span className="w-8 text-right tabular-nums">{fmt(count)}</span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="rounded-xl border border-zinc-200 bg-white p-3">
                        <div className="mb-2 text-[11px] font-medium text-zinc-500">A dúvida foi resolvida?</div>
                        {(Object.keys(RESOLUTION_LABELS) as SurveyResolution[]).map((k) => {
                          const answered = s.resolution.total + s.resolution.partial + s.resolution.none;
                          return (
                            <div key={k} className="flex items-center justify-between py-1 text-xs text-zinc-700">
                              <span>{RESOLUTION_LABELS[k]}</span>
                              <span className="tabular-nums font-semibold">
                                {fmt(s.resolution[k])} <span className="font-normal text-zinc-400">({pct(s.resolution[k], answered)})</span>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </section>

                  <div className="grid grid-cols-1 gap-2 lg:grid-cols-3">
                    <section className="rounded-xl border border-zinc-200 bg-white p-4">
                      <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-zinc-500">Por canal</h4>
                      {d.channels.length === 0 ? (
                        <p className="text-xs text-zinc-400">Sem consultas no período.</p>
                      ) : (
                        d.channels.map((c) => (
                          <div key={c.channel} className="flex justify-between py-1 text-xs text-zinc-700">
                            <span>{CHANNEL_LABELS[c.channel] ?? c.channel}</span>
                            <span className="tabular-nums font-semibold">{fmt(c.queries)}</span>
                          </div>
                        ))
                      )}
                    </section>
                    <section className="rounded-xl border border-zinc-200 bg-white p-4 lg:col-span-2">
                      <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-zinc-500">
                        Últimas perguntas sem resposta
                      </h4>
                      {d.recentUnanswered.length === 0 ? (
                        <p className="text-xs text-zinc-400">Nenhuma no período.</p>
                      ) : (
                        <ul className="divide-y divide-zinc-100">
                          {d.recentUnanswered.map((q, i) => (
                            <li key={i} className="flex gap-3 py-1.5 text-xs">
                              <span className="shrink-0 text-zinc-400 tabular-nums">
                                {new Date(q.created_at).toLocaleDateString("pt-BR")}
                              </span>
                              <span className="min-w-0 break-words text-zinc-700">{q.question}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
