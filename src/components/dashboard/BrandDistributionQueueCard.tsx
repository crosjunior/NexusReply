"use client";

import { useState, useTransition } from "react";
import { Clock, Send, AlertCircle } from "lucide-react";
import { assignBrandQueueAction } from "@/app/app/deals/distribution-actions";

export interface BrandQueueItemView {
  id: string;
  reported_brand: string | null;
  suggested_brand_name: string | null;
  reason: string;
  contact_label: string;
  last_message: string | null;
  channel: string;
  created_at: string;
}

export interface ExecutiveOption {
  user_id: string;
  name: string;
}

const REASON_LABELS: Record<string, string> = {
  sem_marca: "Sem marca informada",
  marca_desconhecida: "Marca desconhecida",
  nome_parecido: "Nome parecido",
  gerente_comercial: "Roteamento ao gerente",
  executivo_inativo: "Executivo inativo",
};

function formatWait(createdAt: string): string {
  const ms = Date.now() - Date.parse(createdAt);
  if (!Number.isFinite(ms) || ms < 0) return "agora";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${mins % 60}min`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

export function BrandDistributionQueueCard({
  items: initialItems,
  executives,
}: {
  items: BrandQueueItemView[];
  executives: ExecutiveOption[];
}) {
  const [items, setItems] = useState(initialItems);
  const [selectedExec, setSelectedExec] = useState<Record<string, string>>({});
  const [saveMapping, setSaveMapping] = useState<Record<string, boolean>>({});
  const [errorById, setErrorById] = useState<Record<string, string>>({});
  const [isPending, startTransition] = useTransition();

  if (items.length === 0) return null;

  function handleAssign(item: BrandQueueItemView) {
    const execId = selectedExec[item.id];
    if (!execId) {
      setErrorById((prev) => ({ ...prev, [item.id]: "Escolha um executivo." }));
      return;
    }
    setErrorById((prev) => ({ ...prev, [item.id]: "" }));
    startTransition(async () => {
      const res = await assignBrandQueueAction({
        queueId: item.id,
        executiveUserId: execId,
        saveBrandMapping: Boolean(saveMapping[item.id]),
      });
      if (!res.ok) {
        setErrorById((prev) => ({ ...prev, [item.id]: res.error || "Erro ao direcionar." }));
        return;
      }
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    });
  }

  return (
    <section className="mx-auto mb-6 max-w-[1440px] rounded-xl border border-amber-300 bg-amber-50/70 p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <AlertCircle className="h-5 w-5 text-amber-600" />
          <h2 className="text-sm font-semibold text-amber-950">Aguardando distribuição</h2>
          <span className="rounded-full bg-amber-600 px-2 py-0.5 text-xs font-semibold text-white">
            {items.length}
          </span>
        </div>
        <span className="text-xs text-amber-800">Leads direcionados para revisão do Gerente Comercial</span>
      </div>

      <div className="space-y-3">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-white p-3 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="space-y-1 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-zinc-900">{item.contact_label}</span>
                <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] uppercase text-zinc-600">
                  {item.channel}
                </span>
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900">
                  {REASON_LABELS[item.reason] || item.reason}
                </span>
                <span className="inline-flex items-center gap-1 text-zinc-500">
                  <Clock className="h-3 w-3" /> {formatWait(item.created_at)}
                </span>
              </div>
              <div className="text-zinc-700">
                Marca informada: <strong>{item.reported_brand || "—"}</strong>
                {item.suggested_brand_name ? (
                  <>
                    {" · "}Sugestão: <strong className="text-indigo-700">{item.suggested_brand_name}</strong>
                  </>
                ) : null}
              </div>
              {item.last_message && (
                <div className="max-w-xl truncate text-zinc-500">Última mensagem: “{item.last_message}”</div>
              )}
              {errorById[item.id] && <div className="text-red-600">{errorById[item.id]}</div>}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <select
                value={selectedExec[item.id] ?? ""}
                onChange={(e) => setSelectedExec((prev) => ({ ...prev, [item.id]: e.target.value }))}
                className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-800"
              >
                <option value="">Selecionar executivo...</option>
                {executives.map((ex) => (
                  <option key={ex.user_id} value={ex.user_id}>
                    {ex.name}
                  </option>
                ))}
              </select>

              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-600">
                <input
                  type="checkbox"
                  checked={Boolean(saveMapping[item.id])}
                  onChange={(e) => setSaveMapping((prev) => ({ ...prev, [item.id]: e.target.checked }))}
                  className="rounded border-zinc-300"
                />
                Gravar este executivo para a marca
              </label>

              <button
                type="button"
                disabled={isPending}
                onClick={() => handleAssign(item)}
                className="inline-flex items-center justify-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Direcionar
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
