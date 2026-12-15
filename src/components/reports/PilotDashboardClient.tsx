"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Bot,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Coins,
  Printer,
  Settings2,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from "lucide-react";
import type {
  PilotChannelFilter,
  PilotConfig,
  PilotGoals,
  PilotKpisPayload,
} from "@/lib/crm/pilot-kpis";
import { savePilotConfigAction } from "@/app/app/reports/pilot/actions";
import type { MetaAdsDashboardData } from "@/lib/marketing/meta-ads";
import { MetaAdsSection } from "@/components/reports/MetaAdsSection";

function fmtSec(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return "—";
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  if (m < 60) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return rm > 0 ? `${h}h ${rm}m` : `${h}h`;
}

function fmtMoneyBrl(v: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  }).format(Number(v) || 0);
}

function fmtShortDate(iso: string): string {
  const clean = iso.slice(0, 10);
  const [y, m, d] = clean.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function GoalBar({
  actual,
  goal,
  lowerIsBetter = false,
}: {
  actual: number | null;
  goal?: number | null;
  lowerIsBetter?: boolean;
}) {
  if (!goal || goal <= 0 || actual === null) return null;
  const pct = lowerIsBetter
    ? actual <= goal
      ? 100
      : Math.max(5, Math.round((goal / Math.max(actual, 1)) * 100))
    : Math.min(100, Math.round((actual / goal) * 100));
  const ok = lowerIsBetter ? actual <= goal : actual >= goal;
  return (
    <div className="mt-2 space-y-1">
      <div className="flex items-center justify-between text-[11px] text-zinc-500">
        <span>Meta: {lowerIsBetter ? `≤ ${fmtSec(goal)}` : goal}</span>
        <span className={ok ? "font-semibold text-emerald-700" : "font-medium text-zinc-700"}>
          {ok ? "Atingida" : `${pct}%`}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
        <div
          className={`h-full rounded-full ${ok ? "bg-emerald-500" : "bg-brand-600"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function PilotDashboardClient({
  kpis,
  config,
  periodKey,
  channel,
  ownerId,
  members,
  canConfigure,
  dataSource,
  metaAds,
}: {
  kpis: PilotKpisPayload;
  config: PilotConfig;
  periodKey: string;
  channel: PilotChannelFilter;
  ownerId: string;
  members: Array<{ user_id: string; name: string }>;
  canConfigure: boolean;
  dataSource: "rpc" | "fallback";
  metaAds?: MetaAdsDashboardData;
}) {
  const router = useRouter();
  const [configOpen, setConfigOpen] = useState(false);
  const [startDate, setStartDate] = useState(config.pilot_start_date);
  const [goals, setGoals] = useState<PilotGoals>(config.goals);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function buildUrl(next: { period?: string; channel?: string; owner?: string }) {
    const p = next.period ?? periodKey;
    const c = next.channel ?? channel;
    const o = next.owner ?? ownerId;
    const qs = new URLSearchParams({ period: p, channel: c });
    if (o) qs.set("owner", o);
    return `/app/reports/pilot?${qs.toString()}`;
  }

  function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await savePilotConfigAction({ pilot_start_date: startDate, goals });
      if (res.ok) {
        setFeedback({ ok: true, text: "Configuração e metas do piloto salvas." });
        setConfigOpen(false);
        router.refresh();
      } else {
        setFeedback({ ok: false, text: res.error });
      }
    });
  }

  const maxWeeklyLeads = Math.max(
    1,
    ...kpis.weekly_evolution.map((w) => Math.max(w.new_leads, w.qualified_leads, w.meetings_scheduled)),
  );
  const maxStageCount = Math.max(1, ...kpis.funnel.by_stage.map((s) => s.count));

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6 print:max-w-none print:space-y-4 print:p-0">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-2 text-xs text-zinc-500 print:hidden">
            <Link href="/app/reports" className="inline-flex items-center gap-1 hover:text-zinc-800">
              <ArrowLeft className="h-3.5 w-3.5" />
              Voltar para Relatórios
            </Link>
            <span>/</span>
            <span className="text-zinc-700">Dashboard do Piloto</span>
          </div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-zinc-900">
            <Target className="h-6 w-6 text-brand-600 print:text-zinc-900" />
            <span>Dashboard e KPIs do Piloto</span>
          </h1>
          <p className="mt-1 text-xs text-zinc-500 sm:text-sm">
            Período analisado: <strong>{fmtShortDate(kpis.period_start)}</strong> a{" "}
            <strong>{fmtShortDate(kpis.period_end)}</strong> · Início do piloto:{" "}
            <strong>{fmtShortDate(config.pilot_start_date)}</strong>
            {channel !== "all" ? ` · Canal: ${channel === "whatsapp" ? "WhatsApp" : "Instagram"}` : ""}
            {dataSource === "fallback" ? " · Modo compatibilidade" : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {canConfigure && (
            <button
              type="button"
              onClick={() => setConfigOpen((v) => !v)}
              className="btn-secondary text-xs"
            >
              <Settings2 className="h-3.5 w-3.5" />
              Metas e início
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="btn-primary text-xs"
          >
            <Printer className="h-3.5 w-3.5" />
            Imprimir / Exportar PDF
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs print:hidden ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Filtros (ocultos na impressão) */}
      <div className="card flex flex-wrap items-center justify-between gap-3 p-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
            {[
              { key: "pilot", label: "Desde o início" },
              { key: "7d", label: "7 dias" },
              { key: "30d", label: "30 dias" },
              { key: "45d", label: "45 dias" },
              { key: "90d", label: "90 dias" },
            ].map((p) => (
              <Link
                key={p.key}
                href={buildUrl({ period: p.key })}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  periodKey === p.key ? "bg-brand-600 text-white" : "text-zinc-600 hover:bg-white"
                }`}
              >
                {p.label}
              </Link>
            ))}
          </div>

          <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
            {[
              { key: "all", label: "Todos canais" },
              { key: "whatsapp", label: "WhatsApp" },
              { key: "instagram", label: "Instagram" },
            ].map((ch) => (
              <Link
                key={ch.key}
                href={buildUrl({ channel: ch.key })}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  channel === ch.key ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-white"
                }`}
              >
                {ch.label}
              </Link>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <label htmlFor="pilot-owner-filter" className="text-zinc-500">
            Executivo:
          </label>
          <select
            id="pilot-owner-filter"
            className="input w-48 py-1 text-xs"
            value={ownerId}
            onChange={(e) => router.push(buildUrl({ owner: e.target.value }))}
          >
            <option value="">Todos os executivos</option>
            {members.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Painel de configuração de início e metas */}
      {configOpen && canConfigure && (
        <form onSubmit={handleSaveConfig} className="card space-y-4 p-5 print:hidden">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-900">Configuração do Piloto e Metas</h2>
            <span className="text-[11px] text-zinc-500">Salvo por workspace</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
            <div>
              <label className="label" htmlFor="pilot-start-date">Data de início do piloto</label>
              <input
                id="pilot-start-date"
                type="date"
                className="input"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="goal-leads">Meta de leads novos</label>
              <input
                id="goal-leads"
                type="number"
                min={0}
                className="input"
                value={goals.new_leads ?? ""}
                onChange={(e) => setGoals({ ...goals, new_leads: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="label" htmlFor="goal-qualified">Meta de qualificados</label>
              <input
                id="goal-qualified"
                type="number"
                min={0}
                className="input"
                value={goals.qualified_leads ?? ""}
                onChange={(e) => setGoals({ ...goals, qualified_leads: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="label" htmlFor="goal-meetings">Meta de reuniões</label>
              <input
                id="goal-meetings"
                type="number"
                min={0}
                className="input"
                value={goals.meetings_scheduled ?? ""}
                onChange={(e) => setGoals({ ...goals, meetings_scheduled: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="label" htmlFor="goal-won">Meta de ganhos</label>
              <input
                id="goal-won"
                type="number"
                min={0}
                className="input"
                value={goals.deals_won ?? ""}
                onChange={(e) => setGoals({ ...goals, deals_won: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="label" htmlFor="goal-bot-sla">Meta 1ª resp. bot (seg)</label>
              <input
                id="goal-bot-sla"
                type="number"
                min={1}
                className="input"
                value={goals.bot_first_response_sec ?? ""}
                onChange={(e) => setGoals({ ...goals, bot_first_response_sec: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="label" htmlFor="goal-human-sla">Meta 1ª resp. humano (seg)</label>
              <input
                id="goal-human-sla"
                type="number"
                min={1}
                className="input"
                value={goals.human_first_response_sec ?? ""}
                onChange={(e) => setGoals({ ...goals, human_first_response_sec: e.target.value === "" ? null : Number(e.target.value) })}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary text-xs" onClick={() => setConfigOpen(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary text-xs" disabled={pending}>
              {pending ? "Salvando..." : "Salvar metas"}
            </button>
          </div>
        </form>
      )}

      {/* Cards principais de KPI */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="card-highlight p-4 print:break-inside-avoid">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">1ª Resposta — Bot (IA)</span>
            <Bot className="h-4 w-4 text-brand-500 dark:text-cyan-electric" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-zinc-900">
            {fmtSec(kpis.first_response.bot_median_sec)}
          </div>
          <p className="mt-0.5 text-xs text-zinc-500">
            Mediana · p90: <strong>{fmtSec(kpis.first_response.bot_p90_sec)}</strong> ({kpis.first_response.bot_samples} conv.)
          </p>
          <GoalBar
            actual={kpis.first_response.bot_median_sec}
            goal={config.goals.bot_first_response_sec}
            lowerIsBetter
          />
        </div>

        <div className="card p-4 print:break-inside-avoid">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">1ª Resposta — Executivo</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-zinc-900">
            {fmtSec(kpis.first_response.human_median_sec)}
          </div>
          <p className="mt-0.5 text-xs text-zinc-500">
            Mediana · p90: <strong>{fmtSec(kpis.first_response.human_p90_sec)}</strong> ({kpis.first_response.human_samples} conv.)
          </p>
          <GoalBar
            actual={kpis.first_response.human_median_sec}
            goal={config.goals.human_first_response_sec}
            lowerIsBetter
          />
        </div>

        <div className="card p-4 print:break-inside-avoid">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">Leads e Qualificação</span>
            <Users className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-zinc-900">
            {kpis.leads.new_leads} <span className="text-sm font-semibold text-zinc-500">novos</span>
          </div>
          <p className="mt-0.5 text-xs text-zinc-500">
            Qualificados: <strong>{kpis.leads.qualified_leads}</strong> ({kpis.leads.qualification_rate_pct}%)
          </p>
          <GoalBar actual={kpis.leads.qualified_leads} goal={config.goals.qualified_leads} />
        </div>

        <div className="card p-4 print:break-inside-avoid">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">Reuniões</span>
            <CalendarCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-zinc-900">
            {kpis.meetings.scheduled} <span className="text-sm font-semibold text-zinc-500">marcadas</span>
          </div>
          <p className="mt-0.5 text-xs text-zinc-500">
            Realizadas: <strong>{kpis.meetings.completed}</strong> ({kpis.meetings.completion_rate_pct}%) · No-show:{" "}
            <strong>{kpis.meetings.no_show}</strong> ({kpis.meetings.no_show_rate_pct}%)
          </p>
          <GoalBar actual={kpis.meetings.scheduled} goal={config.goals.meetings_scheduled} />
        </div>

        <div className="card p-4 print:break-inside-avoid">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">Conversão e Ganhos</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-zinc-900">
            {kpis.funnel.won_count} <span className="text-sm font-semibold text-zinc-500">ganhos</span>
          </div>
          <p className="mt-0.5 text-xs text-zinc-500">
            {fmtMoneyBrl(kpis.funnel.won_value)} · Taxa: <strong>{kpis.funnel.conversion_rate_pct}%</strong> de {kpis.funnel.total_deals} negócios
          </p>
          <GoalBar actual={kpis.funnel.won_count} goal={config.goals.deals_won} />
        </div>

        <div className="card p-4 print:break-inside-avoid">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500">Atividades da IA</span>
            <Sparkles className="h-4 w-4 text-brand-600" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-zinc-900">
            {kpis.ai_activity.bot_messages} <span className="text-sm font-semibold text-zinc-500">msgs</span>
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
            <span>Handoffs: <strong>{kpis.ai_activity.handoffs}</strong></span>
            <span>· Proativos: <strong>{kpis.ai_activity.proactive_sent}</strong></span>
            <span className="inline-flex items-center gap-0.5">
              · <Coins className="h-3 w-3" /> US$ {kpis.ai_activity.token_cost_usd.toFixed(4)}
            </span>
          </p>
        </div>
      </div>

      {/* Evolução Semanal */}
      <section className="card p-5 print:break-inside-avoid">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">Evolução Semanal do Piloto</h2>
            <p className="text-xs text-zinc-500">Leads novos, qualificados, reuniões marcadas e negócios ganhos por semana.</p>
          </div>
        </div>
        {kpis.weekly_evolution.length === 0 ? (
          <p className="text-xs text-zinc-400">Sem dados no período selecionado.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500">
                  <th className="py-2 pr-3 font-medium">Semana (início)</th>
                  <th className="px-3 py-2 text-right font-medium">Leads novos</th>
                  <th className="px-3 py-2 text-right font-medium">Qualificados</th>
                  <th className="px-3 py-2 text-right font-medium">Reuniões</th>
                  <th className="px-3 py-2 text-right font-medium">Ganhos</th>
                  <th className="w-40 py-2 pl-3 font-medium">Volume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {kpis.weekly_evolution.map((w) => (
                  <tr key={w.week_start}>
                    <td className="py-2 pr-3 font-medium text-zinc-800">{fmtShortDate(w.week_start)}</td>
                    <td className="px-3 py-2 text-right font-mono text-zinc-900">{w.new_leads}</td>
                    <td className="px-3 py-2 text-right font-mono text-brand-700">{w.qualified_leads}</td>
                    <td className="px-3 py-2 text-right font-mono text-sky-700">{w.meetings_scheduled}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700">{w.deals_won}</td>
                    <td className="py-2 pl-3">
                      <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
                        <div
                          className="h-full rounded-full bg-brand-600"
                          style={{ width: `${Math.round((w.new_leads / maxWeeklyLeads) * 100)}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Conversão por etapa + Desempenho por atendente */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5 print:break-inside-avoid">
          <h2 className="mb-3 text-sm font-semibold text-zinc-900">Conversão por Etapa do Funil</h2>
          {kpis.funnel.by_stage.length === 0 ? (
            <p className="text-xs text-zinc-400">Nenhum negócio criado no período.</p>
          ) : (
            <ul className="space-y-3">
              {kpis.funnel.by_stage.map((s) => (
                <li key={s.stage_id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-800">{s.name}</span>
                    <span className="font-mono text-zinc-600">
                      {s.count} · {fmtMoneyBrl(s.value)}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.round((s.count / maxStageCount) * 100)}%`,
                        backgroundColor: s.color || "#3B82F6",
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-5 print:break-inside-avoid">
          <h2 className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-zinc-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Desempenho por Executivo
          </h2>
          {kpis.agents_performance.length === 0 ? (
            <p className="text-xs text-zinc-400">Nenhum atendente com atividade no período.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-zinc-500">
                    <th className="py-1.5 pr-2 font-medium">Executivo</th>
                    <th className="px-2 py-1.5 text-right font-medium">Conv.</th>
                    <th className="px-2 py-1.5 text-right font-medium">Reuniões</th>
                    <th className="px-2 py-1.5 text-right font-medium">Ganhos</th>
                    <th className="py-1.5 pl-2 text-right font-medium">Valor ganho</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {kpis.agents_performance.map((a) => (
                    <tr key={a.user_id}>
                      <td className="py-2 pr-2 font-medium text-zinc-800">{a.name}</td>
                      <td className="px-2 py-2 text-right font-mono">{a.conversations}</td>
                      <td className="px-2 py-2 text-right font-mono">
                        {a.meetings_completed}/{a.meetings_scheduled}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-semibold text-emerald-700">
                        {a.deals_won}/{a.deals_total}
                      </td>
                      <td className="py-2 pl-2 text-right font-mono">{fmtMoneyBrl(a.won_value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {metaAds && (
        <MetaAdsSection
          data={metaAds}
          defaultPeriodStart={kpis.period_start.slice(0, 10)}
          defaultPeriodEnd={kpis.period_end.slice(0, 10)}
          canConfigure={canConfigure}
        />
      )}
    </div>
  );
}
