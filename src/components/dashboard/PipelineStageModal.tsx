"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { X, Loader2, ExternalLink, AlertTriangle, User, Building2, Clock } from "lucide-react";
import { listDealsByStageAction, type StageDealDetailItem } from "@/app/app/dashboard-actions";
import { fmtMoney } from "@/lib/crm/format";
import { toTenantHref } from "@/lib/company/slug";
import type { PipelineStageMetric } from "@/lib/dashboard/types";

interface PipelineStageModalProps {
  stage: PipelineStageMetric;
  activeSlug?: string | null;
  onClose: () => void;
}

/**
 * Modal de detalhes de uma etapa do funil comercial.
 * Lista os negócios abertos na etapa; clicar em qualquer item abre `/app/deals/[id]`.
 */
export function PipelineStageModal({ stage, activeSlug, onClose }: PipelineStageModalProps) {
  const [items, setItems] = useState<StageDealDetailItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setItems(null);
    setError(null);
    listDealsByStageAction(stage.id, stage.max_days || 14)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setError(res.error);
          setItems([]);
          return;
        }
        setItems(res.data ?? []);
      })
      .catch(() => {
        if (cancelled) return;
        setError("Não foi possível carregar os negócios desta etapa.");
        setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [stage.id, stage.max_days]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Detalhes da etapa ${stage.name}`}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-gray-800 dark:bg-charcoal-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-cyan-electric/25 bg-navy-900 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <span
              className="h-4 w-4 shrink-0 rounded-full ring-2 ring-white/30"
              style={{ backgroundColor: stage.color || "#3B82F6" }}
            />
            <div>
              <h3 className="text-base font-bold text-white">{stage.name}</h3>
              <p className="text-xs text-white/75">
                {stage.deal_count} negócio(s) · {fmtMoney(stage.total_value)} · Prazo esperado: {stage.max_days}d
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[68vh] overflow-y-auto p-5">
          {stage.stalled_count > 0 && (
            <div className="mb-3 flex items-center gap-2 rounded-xl border border-error-200 bg-error-50 px-3 py-2 text-xs font-semibold text-error-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {stage.stalled_count} negócio(s) acima do prazo esperado ({stage.max_days} dias) nesta etapa.
            </div>
          )}

          {items === null ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Carregando negócios da etapa...
            </div>
          ) : error ? (
            <div className="rounded-xl border border-error-200 bg-error-50 p-4 text-xs text-error-700">
              {error}
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 py-10 text-center text-xs text-gray-500">
              Nenhum negócio aberto nesta etapa para o seu escopo.
            </div>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {items.map((item) => (
                <li key={item.id}>
                  <Link
                    href={toTenantHref(`/app/deals/${item.id}`, activeSlug)}
                    onClick={onClose}
                    className="group flex flex-col gap-2 rounded-xl px-3 py-3 transition hover:bg-brand-50/50 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-white/5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-bold text-navy-900 group-hover:text-brand-600 dark:text-white dark:group-hover:text-cyan-electric">
                          {item.title}
                        </span>
                        {item.is_stalled && (
                          <span className="rounded-full bg-error-100 px-2 py-0.5 text-[10px] font-bold text-error-700">
                            Parado · {item.days_in_stage}d
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-500 dark:text-gray-400">
                        {item.company_name && (
                          <span className="inline-flex items-center gap-1">
                            <Building2 className="h-3 w-3" /> {item.company_name}
                          </span>
                        )}
                        {item.contact_name && (
                          <span className="inline-flex items-center gap-1">
                            <User className="h-3 w-3" /> {item.contact_name}
                          </span>
                        )}
                        {item.owner_name && (
                          <span>Resp.: <strong>{item.owner_name}</strong></span>
                        )}
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" /> {item.days_in_stage} dia(s) na etapa
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="tabular-nums text-xs font-bold text-navy-900 dark:text-white">
                        {fmtMoney(item.value)}
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-gray-400 group-hover:text-brand-600" />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
