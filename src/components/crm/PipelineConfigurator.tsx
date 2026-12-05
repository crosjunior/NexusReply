"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, ArrowUp, ArrowDown, Trash2, Save, Star } from "lucide-react";
import { Feedback, Field } from "@/components/ui/Modal";
import { createPipeline, saveStages, updatePipeline, type StageInput } from "@/app/app/deals/actions";
import { FIELD_LABELS, PIPELINE_TEMPLATES } from "@/lib/crm/pipelines";

export interface PipelineWithStages {
  id: string;
  name: string;
  objective: string | null;
  kind: string;
  is_default: boolean;
  archived: boolean;
  pipeline_stages: (StageInput & { id: string; position: number })[];
}

export function PipelineConfigurator({ pipelines, canEdit }: { pipelines: PipelineWithStages[]; canEdit: boolean }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(pipelines[0]?.id ?? "");
  const selected = pipelines.find((p) => p.id === selectedId);
  const [stages, setStages] = useState<StageInput[]>(selected?.pipeline_stages ?? []);
  const [meta, setMeta] = useState({ name: selected?.name ?? "", objective: selected?.objective ?? "", is_default: !!selected?.is_default, archived: !!selected?.archived });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [tpl, setTpl] = useState("products");
  const [newName, setNewName] = useState("");

  function select(id: string) {
    const p = pipelines.find((x) => x.id === id);
    setSelectedId(id);
    setStages(p?.pipeline_stages ?? []);
    setMeta({ name: p?.name ?? "", objective: p?.objective ?? "", is_default: !!p?.is_default, archived: !!p?.archived });
    setMsg(null);
  }

  function update(i: number, patch: Partial<StageInput>) {
    setStages((cur) => cur.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  }
  function moveStage(i: number, dir: -1 | 1) {
    setStages((cur) => {
      const next = [...cur];
      const j = i + dir;
      if (j < 0 || j >= next.length) return cur;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  function saveAll() {
    if (!selected) return;
    start(async () => {
      const a = await updatePipeline({ id: selected.id, ...meta });
      const b = await saveStages(selected.id, stages);
      const err = !a.ok ? a.error : !b.ok ? b.error : null;
      setMsg(err ? { ok: false, text: err } : { ok: true, text: "Funil salvo e publicado." });
      if (!err) router.refresh();
    });
  }

  function create() {
    start(async () => {
      const r = await createPipeline({ template: tpl === "blank" ? undefined : tpl, name: newName });
      if (r.ok && r.data) {
        setNewName("");
        router.refresh();
        setMsg({ ok: true, text: "Funil criado. Selecione-o na lista para editar." });
      } else if (!r.ok) setMsg({ ok: false, text: r.error });
    });
  }

  return (
    <div className="grid gap-4 lg:grid-cols-4">
      <aside className="space-y-3 lg:col-span-1">
        <div className="card divide-y divide-zinc-100">
          {pipelines.map((p) => (
            <button key={p.id} type="button" onClick={() => select(p.id)} className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-sm ${p.id === selectedId ? "bg-brand-50 font-medium text-brand-700" : "hover:bg-zinc-50"}`}>
              <span className="truncate">{p.name}{p.archived ? " (arquivado)" : ""}</span>
              {p.is_default && <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
            </button>
          ))}
        </div>
        {canEdit && (
          <div className="card space-y-2 p-3">
            <div className="text-xs font-semibold">Novo funil</div>
            <select className="input text-xs" value={tpl} onChange={(e) => setTpl(e.target.value)}>
              {PIPELINE_TEMPLATES.map((t) => <option key={t.key} value={t.key}>Template: {t.name}</option>)}
              <option value="blank">Em branco</option>
            </select>
            <input className="input text-xs" placeholder="Nome (opcional)" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <button type="button" onClick={create} disabled={pending} className="btn-primary w-full text-xs"><Plus className="h-4 w-4" /> Criar funil</button>
          </div>
        )}
      </aside>

      {selected && (
        <section className="space-y-4 lg:col-span-3">
          <Feedback message={msg} onClose={() => setMsg(null)} />
          <div className="card grid gap-3 p-4 sm:grid-cols-2">
            <Field label="Nome do funil">
              <input className="input" value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} disabled={!canEdit} />
            </Field>
            <Field label="Objetivo">
              <input className="input" value={meta.objective} onChange={(e) => setMeta({ ...meta, objective: e.target.value })} disabled={!canEdit} />
            </Field>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={meta.is_default} onChange={(e) => setMeta({ ...meta, is_default: e.target.checked })} disabled={!canEdit} /> Funil padrão</label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={meta.archived} onChange={(e) => setMeta({ ...meta, archived: e.target.checked })} disabled={!canEdit} /> Arquivado (oculto no Kanban)</label>
          </div>

          <div className="space-y-2">
            {stages.map((s, i) => (
              <div key={s.id ?? `new-${i}`} className="card space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-zinc-100 text-[11px] font-bold">{i + 1}</span>
                  <input type="color" value={s.color} onChange={(e) => update(i, { color: e.target.value })} className="h-8 w-8 cursor-pointer rounded border border-zinc-200" aria-label="Cor da etapa" disabled={!canEdit} />
                  <input className="input max-w-xs flex-1" value={s.name} onChange={(e) => update(i, { name: e.target.value })} aria-label="Nome da etapa" disabled={!canEdit} />
                  <label className="flex items-center gap-1 text-xs">Prob.<input className="input w-20" type="number" min={0} max={100} value={s.probability} onChange={(e) => update(i, { probability: Number(e.target.value) })} disabled={!canEdit} />%</label>
                  <label className="flex items-center gap-1 text-xs">Limite<input className="input w-20" type="number" min={0} value={s.max_days ?? ""} onChange={(e) => update(i, { max_days: e.target.value ? Number(e.target.value) : null })} disabled={!canEdit} />dias</label>
                  {canEdit && (
                    <span className="ml-auto flex gap-1">
                      <button type="button" onClick={() => moveStage(i, -1)} className="rounded border border-zinc-200 p-1.5 hover:bg-zinc-100" aria-label="Subir"><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => moveStage(i, 1)} className="rounded border border-zinc-200 p-1.5 hover:bg-zinc-100" aria-label="Descer"><ArrowDown className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => setStages((cur) => cur.filter((_, idx) => idx !== i))} className="rounded border border-red-200 bg-red-50 p-1.5 text-red-600" aria-label="Remover etapa"><Trash2 className="h-3.5 w-3.5" /></button>
                    </span>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input className="input text-xs" placeholder="Critério de entrada" value={s.entry_criteria ?? ""} onChange={(e) => update(i, { entry_criteria: e.target.value })} disabled={!canEdit} />
                  <input className="input text-xs" placeholder="Critério para avançar" value={s.exit_criteria ?? ""} onChange={(e) => update(i, { exit_criteria: e.target.value })} disabled={!canEdit} />
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-zinc-500">Obrigatórios:</span>
                  {Object.entries(FIELD_LABELS).map(([k, label]) => (
                    <label key={k} className="flex items-center gap-1">
                      <input type="checkbox" checked={(s.required_fields ?? []).includes(k)} disabled={!canEdit} onChange={(e) => update(i, { required_fields: e.target.checked ? [...(s.required_fields ?? []), k] : (s.required_fields ?? []).filter((f) => f !== k) })} />
                      {label}
                    </label>
                  ))}
                  <span className="mx-2 h-4 border-l border-zinc-200" />
                  <label className="flex items-center gap-1"><input type="checkbox" checked={!!s.requires_approval} onChange={(e) => update(i, { requires_approval: e.target.checked })} disabled={!canEdit} /> Exige aprovação</label>
                  <label className="flex items-center gap-1"><input type="checkbox" checked={!!s.is_won} onChange={(e) => update(i, { is_won: e.target.checked, is_lost: e.target.checked ? false : s.is_lost })} disabled={!canEdit} /> Etapa de ganho</label>
                  <label className="flex items-center gap-1"><input type="checkbox" checked={!!s.is_lost} onChange={(e) => update(i, { is_lost: e.target.checked, is_won: e.target.checked ? false : s.is_won })} disabled={!canEdit} /> Etapa de perda</label>
                </div>
              </div>
            ))}
          </div>

          {canEdit && (
            <div className="flex justify-between">
              <button type="button" className="btn-secondary text-xs" onClick={() => setStages((cur) => [...cur, { name: "Nova etapa", probability: 50, color: "#a78bfa", max_days: 7, required_fields: [] }])}>
                <Plus className="h-4 w-4" /> Adicionar etapa
              </button>
              <button type="button" className="btn-primary" disabled={pending} onClick={saveAll}>
                <Save className="h-4 w-4" /> {pending ? "Salvando..." : "Salvar e publicar"}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
