"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Save, Trash2 } from "lucide-react";
import { useConfirm } from "@/context/ConfirmContext";
import { Field, Feedback, Modal } from "@/components/ui/Modal";
import { deleteDeal, moveDealStage, saveDeal, type DealInput } from "@/app/app/deals/actions";

type Opt = { id: string; label: string };

export function DealEditor({
  deal,
  status,
  stageId,
  stages,
  contacts,
  companies,
  members,
  canEdit,
  canDelete,
}: {
  deal: DealInput & { id: string };
  status: string;
  stageId: string;
  stages: { id: string; name: string; is_lost: boolean; position: number }[];
  contacts: Opt[];
  companies: Opt[];
  members: Opt[];
  canEdit: boolean;
  canDelete: boolean;
}) {
  const confirmDialog = useConfirm();
  const router = useRouter();
  const [form, setForm] = useState<DealInput>(deal);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [moveTo, setMoveTo] = useState(stageId);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reason, setReason] = useState("");

  function save(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveDeal(form);
      setMsg(r.ok ? { ok: true, text: "Negócio atualizado." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  }

  function move(withReason?: string) {
    const target = stages.find((s) => s.id === moveTo);
    const current = stages.find((s) => s.id === stageId);
    if (!target || target.id === stageId) return;
    const needs = target.is_lost || (current && target.position < current.position);
    if (needs && !withReason) {
      setReason("");
      setReasonOpen(true);
      return;
    }
    start(async () => {
      const r = await moveDealStage({ dealId: deal.id, toStageId: target.id, reason: withReason, lostReason: target.is_lost ? withReason : undefined });
      setMsg(r.ok ? { ok: true, text: `Movido para "${target.name}".` } : { ok: false, text: r.error });
      setReasonOpen(false);
      if (r.ok) router.refresh();
      else setMoveTo(stageId);
    });
  }

  async function remove() {
    const ok = await confirmDialog({
      title: "Excluir negócio",
      description: "Deseja excluir este negócio? A exclusão é lógica e fica registrada na auditoria.",
      confirmLabel: "Excluir negócio",
      danger: true,
    });
    if (!ok) return;
    start(async () => {
      const r = await deleteDeal(deal.id);
      if (r.ok) router.push("/app/deals");
      else setMsg({ ok: false, text: r.error });
    });
  }

  return (
    <form onSubmit={save} className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-zinc-900">Dados do negócio</h2>
        {canEdit && (
          <div className="flex items-center gap-2">
            <select className="input w-56 text-xs" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="Mover para etapa">
              {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <button type="button" className="btn-secondary text-xs" disabled={pending || moveTo === stageId} onClick={() => move()}>Mover</button>
          </div>
        )}
      </div>
      <Feedback message={msg} onClose={() => setMsg(null)} />
      <fieldset disabled={!canEdit || pending} className="grid gap-3 sm:grid-cols-2">
        <Field label="Título" required>
          <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
        </Field>
        <Field label="Valor (R$)">
          <input className="input" type="number" min={0} step="0.01" value={form.value ?? 0} onChange={(e) => setForm({ ...form, value: Number(e.target.value) })} />
        </Field>
        <Field label="Receita recorrente (R$/mês)">
          <input className="input" type="number" min={0} step="0.01" value={form.recurring_value ?? 0} onChange={(e) => setForm({ ...form, recurring_value: Number(e.target.value) })} />
        </Field>
        <Field label="Probabilidade (%)" hint="Em branco = probabilidade da etapa">
          <input className="input" type="number" min={0} max={100} value={form.probability ?? ""} onChange={(e) => setForm({ ...form, probability: e.target.value === "" ? null : Number(e.target.value) })} />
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
        <Field label="Previsão de fechamento">
          <input className="input" type="date" value={form.expected_close_date ?? ""} onChange={(e) => setForm({ ...form, expected_close_date: e.target.value || null })} />
        </Field>
        <Field label="Responsável">
          <select className="input" value={form.owner_user_id ?? ""} onChange={(e) => setForm({ ...form, owner_user_id: e.target.value || null })}>
            {members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </Field>
        <Field label="Origem">
          <input className="input" value={form.source ?? ""} onChange={(e) => setForm({ ...form, source: e.target.value })} />
        </Field>
        <Field label="Concorrente">
          <input className="input" value={form.competitor ?? ""} onChange={(e) => setForm({ ...form, competitor: e.target.value })} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Notas">
            <textarea className="input min-h-20" value={form.notes ?? ""} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
        </div>
      </fieldset>
      {canEdit && (
        <div className="flex items-center justify-between">
          {canDelete ? (
            <button type="button" className="btn-danger text-xs" onClick={remove} disabled={pending}>
              <Trash2 className="h-4 w-4" /> Excluir
            </button>
          ) : <span />}
          <button type="submit" className="btn-primary" disabled={pending}>
            <Save className="h-4 w-4" /> {pending ? "Salvando..." : "Salvar alterações"}
          </button>
        </div>
      )}
      {status !== "open" && <p className="text-[11px] text-zinc-500">Negócio encerrado ({status === "won" ? "ganho" : "perdido"}). Mova para outra etapa para reabrir.</p>}

      <Modal
        open={reasonOpen}
        onClose={() => { setReasonOpen(false); setMoveTo(stageId); }}
        title="Motivo obrigatório"
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => { setReasonOpen(false); setMoveTo(stageId); }}>Cancelar</button>
            <button type="button" className="btn-primary" disabled={!reason.trim() || pending} onClick={() => move(reason)}>Confirmar</button>
          </>
        }
      >
        <Field label="Explique o motivo (perda ou retrocesso de etapa)" required>
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
      </Modal>
    </form>
  );
}
