"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useConfirm } from "@/context/ConfirmContext";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Link2,
  RefreshCw,
  Settings2,
  Target,
  Trash2,
} from "lucide-react";
import type { MetaAdsDashboardData } from "@/lib/marketing/meta-ads";
import {
  disconnectMetaAdsConnectionAction,
  saveMarketingGoalsAction,
  saveMetaAdsConnectionAction,
  syncMetaAdsNowAction,
} from "@/app/app/reports/pilot/meta-ads-actions";

function fmtBrl(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(v);
}

function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "Nunca sincronizado";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(d);
}

export function MetaAdsSection({
  data,
  defaultPeriodStart,
  defaultPeriodEnd,
  canConfigure,
}: {
  data: MetaAdsDashboardData;
  defaultPeriodStart: string;
  defaultPeriodEnd: string;
  canConfigure: boolean;
}) {
  const router = useRouter();
  const confirmDialog = useConfirm();
  const hasActiveData = Boolean(
    data.connection || data.goal || data.summary.campaigns.length > 0,
  );

  const [expanded, setExpanded] = useState(hasActiveData);
  const [connFormOpen, setConnFormOpen] = useState(false);
  const [goalsFormOpen, setGoalsFormOpen] = useState(false);

  const [adAccountId, setAdAccountId] = useState(data.connection?.ad_account_id ?? "");
  const [accountName, setAccountName] = useState(data.connection?.account_name ?? "");
  const [accessToken, setAccessToken] = useState("");

  const [periodStart, setPeriodStart] = useState(data.goal?.period_start ?? defaultPeriodStart);
  const [periodEnd, setPeriodEnd] = useState(data.goal?.period_end ?? defaultPeriodEnd);
  const [targetLeads, setTargetLeads] = useState<string>(
    data.goal?.target_leads ? String(data.goal.target_leads) : "",
  );
  const [targetQualified, setTargetQualified] = useState<string>(
    data.goal?.target_qualified ? String(data.goal.target_qualified) : "",
  );
  const [targetMeetings, setTargetMeetings] = useState<string>(
    data.goal?.target_meetings ? String(data.goal.target_meetings) : "",
  );
  const [targetWon, setTargetWon] = useState<string>(
    data.goal?.target_won ? String(data.goal.target_won) : "",
  );

  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  // Sem conexão nem dados: preserva o dashboard P10 idêntico, exibindo apenas um gatilho discreto fora da impressão.
  if (!expanded && !hasActiveData) {
    if (!canConfigure) return null;
    return (
      <div className="flex justify-end print:hidden">
        <button
          type="button"
          onClick={() => {
            setExpanded(true);
            setConnFormOpen(true);
          }}
          className="btn-secondary text-xs"
        >
          <BarChart3 className="h-3.5 w-3.5" />
          Conectar Meta Ads e metas de campanha
        </button>
      </div>
    );
  }

  function handleSaveConnection(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await saveMetaAdsConnectionAction({
        ad_account_id: adAccountId,
        account_name: accountName,
        access_token: accessToken,
      });
      if (res.ok) {
        setAccessToken("");
        setConnFormOpen(false);
        setFeedback({ ok: true, text: "Conexão Meta Ads salva com token cifrado." });
        router.refresh();
      } else {
        setFeedback({ ok: false, text: res.error });
      }
    });
  }

  async function handleDisconnect() {
    const ok = await confirmDialog({
      title: "Desconectar Meta Ads",
      description: `Tem certeza que deseja desconectar a conta de anúncios${accountName ? ` "${accountName}"` : ""}? Os tokens de sincronização serão removidos.`,
      confirmLabel: "Desconectar",
      danger: true,
    });
    if (!ok) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await disconnectMetaAdsConnectionAction();
      if (res.ok) {
        setAdAccountId("");
        setAccountName("");
        setAccessToken("");
        setFeedback({ ok: true, text: "Conexão Meta Ads removida." });
        router.refresh();
      } else {
        setFeedback({ ok: false, text: res.error });
      }
    });
  }

  function handleSyncNow() {
    setFeedback(null);
    startTransition(async () => {
      const res = await syncMetaAdsNowAction();
      if (res.ok) {
        const count = res.data?.syncedRows ?? 0;
        setFeedback({
          ok: true,
          text: `Sincronização concluída (${count} registro${count === 1 ? "" : "s"} atualizado${count === 1 ? "" : "s"}).`,
        });
        router.refresh();
      } else {
        setFeedback({ ok: false, text: res.error });
      }
    });
  }

  function handleSaveGoals(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await saveMarketingGoalsAction({
        period_start: periodStart,
        period_end: periodEnd,
        target_leads: targetLeads === "" ? null : Number(targetLeads),
        target_qualified: targetQualified === "" ? null : Number(targetQualified),
        target_meetings: targetMeetings === "" ? null : Number(targetMeetings),
        target_won: targetWon === "" ? null : Number(targetWon),
      });
      if (res.ok) {
        setGoalsFormOpen(false);
        setFeedback({ ok: true, text: "Metas de marketing do período salvas." });
        router.refresh();
      } else {
        setFeedback({ ok: false, text: res.error });
      }
    });
  }

  const { summary } = data;
  const hasGoalsSet = summary.goalProgress.some((g) => g.target !== null);

  return (
    <section className="space-y-4 print:break-inside-avoid">
      <div className="card p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-900">
              <BarChart3 className="h-4 w-4 text-brand-600" />
              <span>Meta Ads, Atribuição e Metas do Período</span>
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              {data.connection ? (
                <>
                  Conta: <strong>{data.connection.account_name || data.connection.ad_account_id}</strong>{" "}
                  ({data.connection.ad_account_id}) · Última sincronização:{" "}
                  <strong>{fmtDateTime(data.connection.last_synced_at)}</strong>
                </>
              ) : (
                "Conecte sua conta de anúncios da Meta (Business Manager) para acompanhar CPL e ROI por campanha."
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {data.connection && canConfigure && (
              <button
                type="button"
                onClick={handleSyncNow}
                disabled={pending}
                className="btn-primary text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${pending ? "animate-spin" : ""}`} />
                {pending ? "Sincronizando..." : "Sincronizar agora"}
              </button>
            )}
            {canConfigure && (
              <>
                <button
                  type="button"
                  onClick={() => setGoalsFormOpen((v) => !v)}
                  className="btn-secondary text-xs"
                >
                  <Target className="h-3.5 w-3.5" />
                  Metas de marketing
                </button>
                <button
                  type="button"
                  onClick={() => setConnFormOpen((v) => !v)}
                  className="btn-secondary text-xs"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  {data.connection ? "Conta Meta Ads" : "Conectar conta"}
                </button>
              </>
            )}
          </div>
        </div>

        {!data.migrationReady && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 print:hidden">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              A migration <code>0038_meta_ads_attribution.sql</code> ainda não foi aplicada neste banco.
            </span>
          </div>
        )}

        {data.connection?.last_error && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 print:hidden">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Último erro de sincronização: {data.connection.last_error}</span>
          </div>
        )}

        {feedback && (
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-xs print:hidden ${
              feedback.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-800"
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Formulário de conexão da conta Meta Ads */}
        {connFormOpen && canConfigure && (
          <form
            onSubmit={handleSaveConnection}
            className="mt-4 space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 print:hidden"
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                <Link2 className="h-3.5 w-3.5 text-brand-600" />
                Credenciais da Marketing API (Business Manager)
              </span>
              {data.connection && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  disabled={pending}
                  className="inline-flex items-center gap-1 text-xs text-red-600 hover:underline"
                >
                  <Trash2 className="h-3 w-3" />
                  Desconectar
                </button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="label" htmlFor="meta-ad-account-id">
                  ID da conta de anúncios
                </label>
                <input
                  id="meta-ad-account-id"
                  type="text"
                  className="input"
                  placeholder="act_123456789"
                  value={adAccountId}
                  onChange={(e) => setAdAccountId(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="meta-account-name">
                  Nome da conta (opcional)
                </label>
                <input
                  id="meta-account-name"
                  type="text"
                  className="input"
                  placeholder="Conta Principal"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="meta-system-token">
                  Token de sistema {data.connection ? "(deixe vazio para manter)" : ""}
                </label>
                <input
                  id="meta-system-token"
                  type="password"
                  autoComplete="off"
                  className="input"
                  placeholder="EAAB..."
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  required={!data.connection}
                />
              </div>
            </div>
            <p className="text-[11px] text-zinc-500">
              O token é cifrado com AES-256-GCM antes de ser salvo e nunca é exibido ou retornado pela API.
              Conexões existentes de Instagram e WhatsApp não são alteradas.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn-secondary text-xs"
                onClick={() => setConnFormOpen(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn-primary text-xs" disabled={pending}>
                {pending ? "Salvando..." : "Salvar conexão"}
              </button>
            </div>
          </form>
        )}

        {/* Formulário de metas de marketing do período */}
        {goalsFormOpen && canConfigure && (
          <form
            onSubmit={handleSaveGoals}
            className="mt-4 space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4 print:hidden"
          >
            <div className="text-xs font-semibold text-zinc-900">Metas de Marketing do Período</div>
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <label className="label" htmlFor="mkt-period-start">Início</label>
                <input
                  id="mkt-period-start"
                  type="date"
                  className="input"
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="mkt-period-end">Fim</label>
                <input
                  id="mkt-period-end"
                  type="date"
                  className="input"
                  value={periodEnd}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="mkt-target-leads">Meta leads</label>
                <input
                  id="mkt-target-leads"
                  type="number"
                  min={0}
                  className="input"
                  value={targetLeads}
                  onChange={(e) => setTargetLeads(e.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="mkt-target-qualified">Meta qualificados</label>
                <input
                  id="mkt-target-qualified"
                  type="number"
                  min={0}
                  className="input"
                  value={targetQualified}
                  onChange={(e) => setTargetQualified(e.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="mkt-target-meetings">Meta reuniões</label>
                <input
                  id="mkt-target-meetings"
                  type="number"
                  min={0}
                  className="input"
                  value={targetMeetings}
                  onChange={(e) => setTargetMeetings(e.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="mkt-target-won">Meta contratos</label>
                <input
                  id="mkt-target-won"
                  type="number"
                  min={0}
                  className="input"
                  value={targetWon}
                  onChange={(e) => setTargetWon(e.target.value)}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn-secondary text-xs"
                onClick={() => setGoalsFormOpen(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn-primary text-xs" disabled={pending}>
                {pending ? "Salvando..." : "Salvar metas"}
              </button>
            </div>
          </form>
        )}

        {/* Progresso das metas do período */}
        {hasGoalsSet && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {summary.goalProgress.map((item) => (
              <div key={item.metric} className="rounded-lg border border-zinc-200 bg-white p-3">
                <div className="flex items-center justify-between text-xs text-zinc-500">
                  <span>{item.label}</span>
                  {item.achieved && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-lg font-bold text-zinc-900">{item.actual}</span>
                  <span className="text-xs text-zinc-500">
                    {item.target ? `Meta: ${item.target}` : "Sem meta"}
                  </span>
                </div>
                {item.pct !== null && (
                  <div className="mt-2 space-y-1">
                    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
                      <div
                        className={`h-full rounded-full ${item.achieved ? "bg-emerald-500" : "bg-brand-600"}`}
                        style={{ width: `${item.pct}%` }}
                      />
                    </div>
                    <div className="text-right text-[11px] font-medium text-zinc-600">
                      {item.achieved ? "Atingida" : `${item.pct}%`}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Cards de resumo de custos Meta Ads */}
        {(data.connection || summary.campaigns.length > 0) && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[11px] font-medium text-zinc-500">Investimento no período</div>
              <div className="mt-1 text-lg font-bold text-zinc-900">{fmtBrl(summary.totals.spend)}</div>
              <div className="text-[11px] text-zinc-500">
                {summary.totals.impressions.toLocaleString("pt-BR")} impr. ·{" "}
                {summary.totals.clicks.toLocaleString("pt-BR")} cliques
              </div>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[11px] font-medium text-zinc-500">Custo por Lead (CPL)</div>
              <div className="mt-1 text-lg font-bold text-zinc-900">{fmtBrl(summary.totals.cpl)}</div>
              <div className="text-[11px] text-zinc-500">
                {summary.totals.effective_leads} leads ({summary.totals.crm_leads} via UTM)
              </div>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[11px] font-medium text-zinc-500">Custo por Qualificado</div>
              <div className="mt-1 text-lg font-bold text-zinc-900">
                {fmtBrl(summary.totals.cost_per_qualified)}
              </div>
              <div className="text-[11px] text-zinc-500">{summary.totals.qualified} qualificados</div>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[11px] font-medium text-zinc-500">Custo por Reunião</div>
              <div className="mt-1 text-lg font-bold text-zinc-900">
                {fmtBrl(summary.totals.cost_per_meeting)}
              </div>
              <div className="text-[11px] text-zinc-500">{summary.totals.meetings} reuniões</div>
            </div>
          </div>
        )}

        {/* Tabela de campanhas */}
        {(data.connection || summary.campaigns.length > 0) && (
          <div className="mt-4">
            {summary.campaigns.length === 0 ? (
              <p className="text-xs text-zinc-400">
                Nenhuma campanha sincronizada ou atribuída por UTM neste período. Clique em &ldquo;Sincronizar agora&rdquo; para importar os dados da conta.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 text-zinc-500">
                      <th className="py-2 pr-3 font-medium">Campanha</th>
                      <th className="px-2 py-2 text-right font-medium">Investimento</th>
                      <th className="px-2 py-2 text-right font-medium">Leads</th>
                      <th className="px-2 py-2 text-right font-medium">CPL</th>
                      <th className="px-2 py-2 text-right font-medium">Qualif.</th>
                      <th className="px-2 py-2 text-right font-medium">Custo/Qualif.</th>
                      <th className="px-2 py-2 text-right font-medium">Reuniões</th>
                      <th className="py-2 pl-2 text-right font-medium">Custo/Reunião</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {summary.campaigns.map((c) => (
                      <tr key={c.campaign_id}>
                        <td className="py-2 pr-3 font-medium text-zinc-800">{c.campaign_name}</td>
                        <td className="px-2 py-2 text-right font-mono">{fmtBrl(c.spend)}</td>
                        <td className="px-2 py-2 text-right font-mono">{c.effective_leads}</td>
                        <td className="px-2 py-2 text-right font-mono">{fmtBrl(c.cpl)}</td>
                        <td className="px-2 py-2 text-right font-mono">{c.qualified}</td>
                        <td className="px-2 py-2 text-right font-mono">{fmtBrl(c.cost_per_qualified)}</td>
                        <td className="px-2 py-2 text-right font-mono">{c.meetings}</td>
                        <td className="py-2 pl-2 text-right font-mono">{fmtBrl(c.cost_per_meeting)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
