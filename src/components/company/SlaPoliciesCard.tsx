"use client";

import { useState } from "react";
import { ListChecks, Plus, Save, Trash2 } from "lucide-react";

export interface SlaPolicyItem {
  id: string;
  name: string;
  description?: string | null;
  criteria?: string[];
  priority: "P1" | "P2" | "P3" | "P4";
  first_response_minutes: number;
  resolution_minutes: number;
}

const PRIORITY_BADGE_STYLE: Record<SlaPolicyItem["priority"], string> = {
  P1: "bg-red-50 text-red-700 border-red-200",
  P2: "bg-orange-50 text-orange-700 border-orange-200",
  P3: "bg-amber-50 text-amber-800 border-amber-200",
  P4: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

export function SlaPoliciesCard({
  policies,
  canEdit,
  pending,
  onSave,
}: {
  policies: SlaPolicyItem[];
  canEdit: boolean;
  pending: boolean;
  onSave: (patch: {
    id: string;
    name: string;
    description: string | null;
    criteria: string[];
    priority: SlaPolicyItem["priority"];
    first_response_minutes: number;
    resolution_minutes: number;
  }) => void;
}) {
  return (
    <div className="card space-y-4 p-5">
      <div>
        <h2 className="text-sm font-bold text-zinc-900">Políticas de SLA por Prioridade</h2>
        <p className="mt-0.5 text-xs text-zinc-500">
          Personalize o nome, descrição, prazos e critérios de enquadramento para cada prioridade.
        </p>
      </div>
      <div className="space-y-3">
        {policies.map((s) => (
          <SlaPolicyEditorItem
            key={s.id}
            policy={s}
            canEdit={canEdit}
            pending={pending}
            onSave={onSave}
          />
        ))}
      </div>
    </div>
  );
}

function SlaPolicyEditorItem({
  policy,
  canEdit,
  pending,
  onSave,
}: {
  policy: SlaPolicyItem;
  canEdit: boolean;
  pending: boolean;
  onSave: (patch: {
    id: string;
    name: string;
    description: string | null;
    criteria: string[];
    priority: SlaPolicyItem["priority"];
    first_response_minutes: number;
    resolution_minutes: number;
  }) => void;
}) {
  const [name, setName] = useState(policy.name);
  const [description, setDescription] = useState(policy.description ?? "");
  const [criteria, setCriteria] = useState<string[]>(
    Array.isArray(policy.criteria) ? policy.criteria : [],
  );
  const [newCriterion, setNewCriterion] = useState("");
  const [firstMin, setFirstMin] = useState(policy.first_response_minutes);
  const [resMin, setResMin] = useState(policy.resolution_minutes);

  function handleAddCriterion() {
    const clean = newCriterion.trim();
    if (!clean) return;
    if (!criteria.includes(clean)) {
      setCriteria((prev) => [...prev, clean]);
    }
    setNewCriterion("");
  }

  function handleRemoveCriterion(index: number) {
    setCriteria((prev) => prev.filter((_, i) => i !== index));
  }

  const badgeStyle = PRIORITY_BADGE_STYLE[policy.priority] ?? "bg-zinc-100 text-zinc-700 border-zinc-200";

  return (
    <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-3.5 text-xs">
      {/* Cabeçalho: nome editável + badge prioridade + botão salvar */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-[180px] flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeStyle}`}>
              {policy.priority}
            </span>
            <label className="text-[11px] font-medium text-zinc-500">Nome da política</label>
          </div>
          <input
            type="text"
            className="input w-full text-xs font-semibold text-zinc-900"
            value={name}
            disabled={!canEdit}
            onChange={(e) => setName(e.target.value)}
            placeholder={`Ex.: ${policy.priority}`}
          />
        </div>

        <div className="flex items-end gap-2">
          <label className="text-[11px] text-zinc-500">
            1ª resp. (min)
            <input
              type="number"
              min={5}
              className="input mt-0.5 w-20 text-xs"
              value={firstMin}
              disabled={!canEdit}
              onChange={(e) => setFirstMin(Number(e.target.value) || 15)}
            />
          </label>
          <label className="text-[11px] text-zinc-500">
            Resolução (min)
            <input
              type="number"
              min={15}
              className="input mt-0.5 w-20 text-xs"
              value={resMin}
              disabled={!canEdit}
              onChange={(e) => setResMin(Number(e.target.value) || 60)}
            />
          </label>
        </div>
      </div>

      {/* Descrição */}
      <div className="space-y-1">
        <label className="block text-[11px] font-medium text-zinc-500">Descrição</label>
        <textarea
          rows={2}
          className="input w-full text-xs"
          value={description}
          disabled={!canEdit}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Descreva quando esta política de SLA se aplica aos atendimentos..."
        />
      </div>

      {/* Lista de critérios */}
      <div className="space-y-2 rounded-lg border border-zinc-100 bg-zinc-50/70 p-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-700">
          <ListChecks className="h-3.5 w-3.5 text-brand-600" />
          Critérios de enquadramento ({criteria.length})
        </div>

        {criteria.length === 0 ? (
          <p className="text-[11px] text-zinc-400">
            Nenhum critério cadastrado. Adicione condições para definir quando um atendimento entra nesta prioridade.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {criteria.map((item, idx) => (
              <li
                key={`${idx}-${item}`}
                className="flex items-center justify-between gap-2 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-800"
              >
                <span className="min-w-0 flex-1 break-words">{item}</span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleRemoveCriterion(idx)}
                    title="Remover critério"
                    className="shrink-0 rounded p-0.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canEdit && (
          <div className="flex gap-2 pt-0.5">
            <input
              type="text"
              className="input flex-1 text-xs"
              value={newCriterion}
              onChange={(e) => setNewCriterion(e.target.value)}
              placeholder="Ex.: Serviço indisponível para toda a empresa"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddCriterion();
                }
              }}
            />
            <button
              type="button"
              onClick={handleAddCriterion}
              className="btn-secondary whitespace-nowrap text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Adicionar
            </button>
          </div>
        )}
      </div>

      {canEdit && (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={pending || !name.trim()}
            onClick={() =>
              onSave({
                id: policy.id,
                name: name.trim(),
                description: description.trim() || null,
                criteria,
                priority: policy.priority,
                first_response_minutes: firstMin,
                resolution_minutes: resMin,
              })
            }
            className="btn-secondary text-xs"
          >
            <Save className="h-3.5 w-3.5" /> Salvar política
          </button>
        </div>
      )}
    </div>
  );
}
