"use client";

import { Activity, BarChart2, CheckCircle2, ExternalLink, Link2, MousePointerClick } from "lucide-react";
import { BarList, StatCard } from "@/components/ui/page";
import type { TrackedLinkStats30d } from "@/lib/cms/links";
import type { AtendimentoLogRow, EmpreendimentoRow } from "@/lib/cms/types";

export function CmsDashboardTab({
  unit,
  counts,
  linkStats,
  logs,
}: {
  unit: EmpreendimentoRow;
  counts: {
    banners: number;
    blocos: number;
    diretorio: number;
    eventosAtivos: number;
    campanhasAtivas: number;
    programacaoAtiva: number;
  };
  linkStats: TrackedLinkStats30d;
  logs: AtendimentoLogRow[];
}) {
  return (
    <div className="space-y-6">
      {/* Status de sincronização */}
      <div className="card flex flex-col justify-between gap-4 bg-gradient-to-r from-emerald-50/60 via-white to-brand-50/40 p-5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-zinc-900">
              Fonte Única Sincronizada (Landing Page + Agente IA)
            </h3>
            <p className="text-xs text-zinc-600">
              Cache versão <strong>v{unit.cache_version}</strong> • Atualizado em{" "}
              {new Date(unit.atualizado_em).toLocaleString("pt-BR")}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={`/lp/${unit.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary text-xs"
          >
            Ver Landing Page <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <a
            href={`/api/public/lp/${unit.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-ghost text-xs"
          >
            JSON API Pública <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Contagem de itens ativos + métricas de links */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Envios de Links (30d)"
          value={linkStats.totalEnvios}
          hint="Links rastreados enviados pelo agente"
          icon={Link2}
          tone="brand"
        />
        <StatCard
          label="Cliques em Links (30d)"
          value={linkStats.totalCliques}
          hint={`CTR médio: ${linkStats.ctrPercent}%`}
          icon={MousePointerClick}
          tone="emerald"
        />
        <StatCard
          label="Diretório & Banners"
          value={`${counts.diretorio} / ${counts.banners}`}
          hint={`${counts.blocos} blocos institucionais`}
          icon={BarChart2}
          tone="sky"
        />
        <StatCard
          label="Agenda / Campanhas / Grade"
          value={`${counts.eventosAtivos} / ${counts.campanhasAtivas} / ${counts.programacaoAtiva}`}
          hint="Itens vigentes hoje (Horário Brasília)"
          icon={Activity}
          tone="amber"
        />
      </div>

      {/* Card de Cliques em Links Rastreados (Envios vs. Cliques por categoria nos últimos 30 dias) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-zinc-900">
                Cliques em Links Rastreados (Últimos 30 dias)
              </h3>
              <p className="text-xs text-zinc-500">Envios pelo agente vs. cliques reais por categoria</p>
            </div>
            <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
              CTR {linkStats.ctrPercent}%
            </span>
          </div>

          {linkStats.byCategory.length === 0 ? (
            <p className="py-4 text-xs text-zinc-400">
              Nenhum link rastreado enviado ou clicado nos últimos 30 dias ainda.
            </p>
          ) : (
            <div className="space-y-3">
              {linkStats.byCategory.map((c) => (
                <div key={c.origemTipo} className="rounded-xl border border-zinc-100 bg-zinc-50/70 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold capitalize text-zinc-800">{c.origemTipo}</span>
                    <span className="font-mono text-zinc-700">
                      {c.cliques} cliques / {c.envios} envios ({c.ctrPercent}%)
                    </span>
                  </div>
                </div>
              ))}
              <BarList
                items={linkStats.byCategory.map((c) => ({
                  label: `Cliques — ${c.origemTipo}`,
                  value: c.cliques,
                }))}
              />
            </div>
          )}
        </div>

        {/* Top Links + Logs recentes */}
        <div className="card p-5 space-y-4">
          <h3 className="text-sm font-bold text-zinc-900">Links Mais Clicados</h3>
          {linkStats.topLinks.length === 0 ? (
            <p className="py-4 text-xs text-zinc-400">Ainda sem links registrados para esta unidade.</p>
          ) : (
            <div className="space-y-2">
              {linkStats.topLinks.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 rounded-lg border border-zinc-100 p-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-zinc-600">
                        {l.origem_tipo}
                      </span>
                      <code className="text-[11px] font-semibold text-brand-700">/r/{l.codigo_curto}</code>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-zinc-500">{l.url_destino_original}</p>
                  </div>
                  <div className="shrink-0 text-right font-mono text-[11px] text-zinc-700">
                    <div>{l.total_cliques} cliques</div>
                    <div className="text-zinc-400">{l.total_envios} envios</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Observabilidade estruturada */}
      <div className="card p-5 space-y-3">
        <h3 className="text-sm font-bold text-zinc-900">Telemetria Recente de Atendimentos (Agente & Cache)</h3>
        {logs.length === 0 ? (
          <p className="text-xs text-zinc-400">Nenhum atendimento registrado ainda para este empreendimento.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 text-[11px] text-zinc-500">
                <tr>
                  <th className="py-2 pr-3">Data</th>
                  <th className="py-2 pr-3">Intenção</th>
                  <th className="py-2 pr-3">Agente / Delegação</th>
                  <th className="py-2 pr-3">Cache</th>
                  <th className="py-2 pr-3">Modelo</th>
                  <th className="py-2 pr-3">Tokens</th>
                  <th className="py-2">Latência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pr-3 text-zinc-500">
                      {new Date(log.criado_em).toLocaleString("pt-BR")}
                      {log.simulacao && (
                        <span className="ml-1 rounded bg-sky-50 px-1 text-[10px] text-sky-700">simulação</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-medium text-zinc-800">{log.intencao || "-"}</td>
                    <td className="py-2 pr-3 text-zinc-600">
                      {log.agente_executado || "-"}
                      {log.houve_delegacao && (
                        <span className="ml-1 rounded bg-purple-50 px-1 text-[10px] text-purple-700">delegado</span>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          log.cache_hit ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-600"
                        }`}
                      >
                        {log.cache_hit ? "HIT" : "MISS"}
                      </span>
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-zinc-600">{log.modelo_utilizado || "-"}</td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-zinc-600">
                      {log.tokens_entrada} / {log.tokens_saida}
                    </td>
                    <td className="py-2 font-mono text-[11px] text-zinc-700">{log.latencia_ms}ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
