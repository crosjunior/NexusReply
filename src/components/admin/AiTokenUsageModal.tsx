"use client";

import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Calendar, ChevronLeft, ChevronRight, DollarSign, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { fetchAiUsagePageAction } from "@/app/app/admin/usage-actions";
import type { AiUsageDetailPage } from "@/lib/ai/usage";
import { AI_PROVIDER_MAP, type AiProviderId } from "@/lib/ai/providers";
import { formatBrl, formatMonthLabel, formatTokens, formatUsd, getModelPricing } from "@/lib/ai/pricing";

export interface ActiveModelFilterOption {
  provider: string;
  providerName: string;
  model: string;
}

export function AiTokenUsageModal({
  open,
  onClose,
  initialProvider,
  initialModel,
  activeModels,
  currentMonth,
}: {
  open: boolean;
  onClose: () => void;
  initialProvider?: string;
  initialModel?: string;
  activeModels: ActiveModelFilterOption[];
  currentMonth: string;
}) {
  const [month, setMonth] = useState(currentMonth);
  const [provider, setProvider] = useState(initialProvider ?? "");
  const [model, setModel] = useState(initialModel ?? "");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AiUsageDetailPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMonth(currentMonth);
    setProvider(initialProvider ?? "");
    setModel(initialModel ?? "");
    setPage(1);
  }, [open, currentMonth, initialProvider, initialModel]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchAiUsagePageAction({
      month,
      provider: provider || undefined,
      model: model || undefined,
      page,
    }).then((res) => {
      if (cancelled) return;
      setLoading(false);
      if (!res.ok) setError(res.error);
      else setData(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [open, month, provider, model, page]);

  const modelOptions = provider ? activeModels.filter((m) => m.provider === provider) : activeModels;
  const pricing = model ? getModelPricing(provider || "gemini", model) : provider ? getModelPricing(provider, "") : null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Consumo Global de Tokens de IA & Custo Estimado"
      subtitle={`Mês filtrado: ${formatMonthLabel(month)} · Paginação de 30 registros sob demanda`}
      size="2xl"
      footer={
        <button type="button" className="btn-secondary text-xs" onClick={onClose}>
          Fechar
        </button>
      }
    >
      <div className="space-y-4">
        {/* Filtros: Mês, Provedor e Modelo ativo */}
        <div className="grid gap-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3 sm:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Mês de referência</span>
            <select
              className="input text-xs"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setPage(1);
              }}
            >
              {(data?.months?.length ? data.months.map((m) => m.month) : [currentMonth]).map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                  {ym === currentMonth ? " (atual)" : ""}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Provedor</span>
            <select
              className="input text-xs"
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value);
                setModel("");
                setPage(1);
              }}
            >
              <option value="">Todos os provedores</option>
              {Object.values(AI_PROVIDER_MAP).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block sm:col-span-2">
            <span className="mb-1 block text-[11px] font-semibold text-zinc-600">Modelo ativo disponível</span>
            <select
              className="input text-xs"
              value={model}
              onChange={(e) => {
                const val = e.target.value;
                setModel(val);
                if (val) {
                  const found = activeModels.find((m) => m.model === val);
                  if (found) setProvider(found.provider);
                }
                setPage(1);
              }}
            >
              <option value="">Todos os modelos</option>
              {modelOptions.map((m) => (
                <option key={`${m.provider}:${m.model}`} value={m.model}>
                  {m.providerName} — {m.model}
                </option>
              ))}
            </select>
          </label>
        </div>

        {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>}

        {/* Cards de resumo do mês filtrado */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-zinc-200 bg-white p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500">
              <ArrowDownLeft className="h-3.5 w-3.5 text-sky-600" /> Tokens de Entrada
            </div>
            <div className="mt-1 text-lg font-bold text-zinc-900">{formatTokens(data?.monthInputTokens ?? 0)}</div>
            <div className="text-[10px] text-zinc-400">Prompts & contexto no mês</div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500">
              <ArrowUpRight className="h-3.5 w-3.5 text-violet-600" /> Tokens de Saída
            </div>
            <div className="mt-1 text-lg font-bold text-zinc-900">{formatTokens(data?.monthOutputTokens ?? 0)}</div>
            <div className="text-[10px] text-zinc-400">Respostas geradas no mês</div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500">
              <Calendar className="h-3.5 w-3.5 text-brand-600" /> Chamadas no Mês
            </div>
            <div className="mt-1 text-lg font-bold text-zinc-900">{(data?.totalCount ?? 0).toLocaleString("pt-BR")}</div>
            <div className="text-[10px] text-zinc-400">{data?.dailySummary.length ?? 0} dia(s) com uso</div>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <DollarSign className="h-3.5 w-3.5" /> Valor Estimado (Pagamento)
            </div>
            <div className="mt-1 text-lg font-bold text-emerald-800">{formatUsd(data?.monthEstimatedUsd ?? 0)}</div>
            <div className="text-[10px] text-emerald-700/80">
              ≈ {formatBrl(data?.monthEstimatedUsd ?? 0)}
              {pricing ? ` · $${pricing.inputPer1M}/$${pricing.outputPer1M} por 1M` : ""}
            </div>
          </div>
        </div>

        {/* Agrupamento por Mês + Consumo Diário lado a lado */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="overflow-hidden rounded-xl border border-zinc-200">
            <div className="border-b border-zinc-100 bg-zinc-50 px-3.5 py-2 text-xs font-semibold text-zinc-700">
              Consumo agrupado por mês
            </div>
            <div className="max-h-48 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-zinc-100 text-left text-[11px] text-zinc-500">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Mês</th>
                    <th className="px-3 py-1.5 font-medium text-right">Entrada</th>
                    <th className="px-3 py-1.5 font-medium text-right">Saída</th>
                    <th className="px-3 py-1.5 font-medium text-right">Custo Est.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {(data?.months ?? []).map((m) => (
                    <tr
                      key={m.month}
                      onClick={() => {
                        setMonth(m.month);
                        setPage(1);
                      }}
                      className={`cursor-pointer transition ${
                        m.month === month ? "bg-brand-50 font-semibold text-brand-800" : "hover:bg-zinc-50"
                      }`}
                    >
                      <td className="px-3 py-1.5 capitalize">{formatMonthLabel(m.month)}</td>
                      <td className="px-3 py-1.5 text-right font-mono">{formatTokens(m.inputTokens)}</td>
                      <td className="px-3 py-1.5 text-right font-mono">{formatTokens(m.outputTokens)}</td>
                      <td className="px-3 py-1.5 text-right font-mono text-emerald-700">{formatUsd(m.estimatedUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200">
            <div className="border-b border-zinc-100 bg-zinc-50 px-3.5 py-2 text-xs font-semibold text-zinc-700">
              Consumo diário — {formatMonthLabel(month)}
            </div>
            <div className="max-h-48 overflow-y-auto">
              {data?.dailySummary.length ? (
                <table className="w-full text-xs">
                  <thead className="border-b border-zinc-100 text-left text-[11px] text-zinc-500">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">Dia</th>
                      <th className="px-3 py-1.5 font-medium text-right">Chamadas</th>
                      <th className="px-3 py-1.5 font-medium text-right">Entrada</th>
                      <th className="px-3 py-1.5 font-medium text-right">Saída</th>
                      <th className="px-3 py-1.5 font-medium text-right">Custo Est.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.dailySummary.map((d) => (
                      <tr key={d.date} className="hover:bg-zinc-50">
                        <td className="px-3 py-1.5 font-mono">{d.date.split("-").reverse().join("/")}</td>
                        <td className="px-3 py-1.5 text-right">{d.calls}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{formatTokens(d.inputTokens)}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{formatTokens(d.outputTokens)}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-emerald-700">{formatUsd(d.estimatedUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="p-4 text-center text-xs text-zinc-400">Nenhuma chamada registrada neste mês para o filtro selecionado.</p>
              )}
            </div>
          </div>
        </div>

        {/* Lista detalhada paginada (30 por página sob demanda) */}
        <div className="overflow-hidden rounded-xl border border-zinc-200">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50 px-3.5 py-2">
            <span className="text-xs font-semibold text-zinc-700">
              Registros do mês ({formatMonthLabel(month)}) — {data?.totalCount ?? 0} no total (máx. 30/página)
            </span>
            <div className="flex items-center gap-2 text-xs">
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" />}
              <button
                type="button"
                disabled={loading || page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium hover:bg-zinc-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Anterior
              </button>
              <span className="font-mono text-[11px] text-zinc-600">
                Página {data?.page ?? page} de {data?.totalPages ?? 1}
              </span>
              <button
                type="button"
                disabled={loading || !data || page >= data.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium hover:bg-zinc-50 disabled:opacity-40"
              >
                Próxima <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-60 overflow-auto">
            {data?.records.length ? (
              <table className="w-full text-xs">
                <thead className="border-b border-zinc-100 bg-white text-left text-[11px] text-zinc-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Data / Hora</th>
                    <th className="px-3 py-2 font-medium">Provedor / Modelo</th>
                    <th className="px-3 py-2 font-medium">Origem</th>
                    <th className="px-3 py-2 font-medium text-right">Entrada</th>
                    <th className="px-3 py-2 font-medium text-right">Saída</th>
                    <th className="px-3 py-2 font-medium text-right">Valor Est.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.records.map((r) => {
                    const pName = AI_PROVIDER_MAP[r.provider as AiProviderId]?.name ?? r.provider;
                    return (
                      <tr key={r.id} className="hover:bg-zinc-50/70">
                        <td className="whitespace-nowrap px-3 py-1.5 font-mono text-[11px] text-zinc-600">
                          {new Date(r.createdAt).toLocaleString("pt-BR", {
                            timeZone: "America/Sao_Paulo",
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </td>
                        <td className="px-3 py-1.5">
                          <span className="font-medium text-zinc-800">{pName}</span>{" "}
                          <span className="font-mono text-[11px] text-zinc-500">{r.model}</span>
                        </td>
                        <td className="px-3 py-1.5 text-[11px] text-zinc-500">
                          {r.source}
                          {r.channel ? ` · ${r.channel}` : ""}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">{formatTokens(r.inputTokens)}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{formatTokens(r.outputTokens)}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-emerald-700">{formatUsd(r.estimatedUsd)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="p-6 text-center text-xs text-zinc-400">
                {loading ? "Carregando registros..." : "Nenhum registro de consumo para este filtro."}
              </p>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
