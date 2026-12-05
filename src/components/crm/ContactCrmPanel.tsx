"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Save, ShieldCheck } from "lucide-react";
import { Field, Feedback } from "@/components/ui/Modal";
import { updateContactCrm } from "@/app/app/crm/actions";
import { LIFECYCLE_LABELS, fmtDateTime } from "@/lib/crm/format";

type Opt = { id: string; label: string };

export function ContactCrmPanel({
  contactId,
  initial,
  consentUpdatedAt,
  companies,
  members,
  canEdit,
}: {
  contactId: string;
  initial: {
    company_id: string | null;
    lifecycle_stage: string;
    job_title: string;
    document: string;
    consent_marketing: boolean;
    consent_whatsapp: boolean;
    owner_user_id: string | null;
  };
  consentUpdatedAt: string | null;
  companies: Opt[];
  members: Opt[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  function save(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await updateContactCrm({ contactId, ...form });
      setMsg(r.ok ? { ok: true, text: "Dados do CRM atualizados." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="card space-y-3 p-5">
      <h2 className="text-sm font-semibold text-zinc-900">CRM e consentimentos</h2>
      <Feedback message={msg} onClose={() => setMsg(null)} />
      <fieldset disabled={!canEdit || pending} className="space-y-3">
        <Field label="Empresa / conta">
          <select className="input" value={form.company_id ?? ""} onChange={(e) => setForm({ ...form, company_id: e.target.value || null })}>
            <option value="">—</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </Field>
        <Field label="Estágio do ciclo de vida">
          <select className="input" value={form.lifecycle_stage} onChange={(e) => setForm({ ...form, lifecycle_stage: e.target.value })}>
            {Object.entries(LIFECYCLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Cargo">
            <input className="input" value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })} />
          </Field>
          <Field label="CPF/Documento">
            <input className="input" value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} />
          </Field>
        </div>
        <Field label="Responsável (carteira)">
          <select className="input" value={form.owner_user_id ?? ""} onChange={(e) => setForm({ ...form, owner_user_id: e.target.value || null })}>
            <option value="">—</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </Field>
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-700"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Consentimentos (LGPD)</div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.consent_whatsapp} onChange={(e) => setForm({ ...form, consent_whatsapp: e.target.checked })} /> Aceita comunicação pelo WhatsApp</label>
          <label className="mt-1 flex items-center gap-2 text-xs"><input type="checkbox" checked={form.consent_marketing} onChange={(e) => setForm({ ...form, consent_marketing: e.target.checked })} /> Aceita comunicações de marketing</label>
          <p className="mt-1 text-[10px] text-zinc-400">Última alteração: {consentUpdatedAt ? fmtDateTime(consentUpdatedAt) : "nunca"} (registrada na auditoria)</p>
        </div>
      </fieldset>
      {canEdit && (
        <button type="submit" className="btn-primary w-full" disabled={pending}>
          <Save className="h-4 w-4" /> {pending ? "Salvando..." : "Salvar"}
        </button>
      )}
    </form>
  );
}
