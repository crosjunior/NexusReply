"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Rocket,
  Save,
  Send,
} from "lucide-react";
import { saveWizardStep, type OnboardingState } from "@/app/app/wizard/actions";
import { updateCompanyProfile } from "@/app/app/company/actions";
import { Badge, StatCard } from "@/components/ui/page";
import { Feedback, Field } from "@/components/ui/Modal";

export interface WizardStepStatus {
  step: number;
  title: string;
  subtitle: string;
  autoDetectedDone: boolean;
  manualDone: boolean;
  summary: string;
  href: string;
  hrefLabel: string;
}

export function WizardClient({
  steps,
  onboarding,
  workspace,
  canEdit,
}: {
  steps: WizardStepStatus[];
  onboarding: OnboardingState;
  workspace: {
    id: string;
    name: string;
    cnpj: string | null;
    segment: string | null;
    company_size: string | null;
    timezone: string;
    dpo_email: string | null;
  };
  canEdit: boolean;
}) {
  const [active, setActive] = useState<number>(() => {
    const firstPending = steps.find((s) => !(s.autoDetectedDone || s.manualDone));
    return firstPending?.step ?? 1;
  });
  const [pending, start] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [orgForm, setOrgForm] = useState({
    name: workspace.name || "",
    cnpj: workspace.cnpj || "",
    segment: workspace.segment || "",
    company_size: workspace.company_size || "",
    timezone: workspace.timezone || "America/Sao_Paulo",
    dpo_email: workspace.dpo_email || "",
  });

  const [objectives, setObjectives] = useState<NonNullable<OnboardingState["objectives"]>>({
    sales: onboarding.objectives?.sales ?? true,
    support: onboarding.objectives?.support ?? true,
    customer_success: onboarding.objectives?.customer_success ?? false,
    b2b: onboarding.objectives?.b2b ?? true,
    b2c: onboarding.objectives?.b2c ?? true,
    expected_volume: onboarding.objectives?.expected_volume ?? "100 a 1.000 atendimentos/mês",
  });

  const [delegateInput, setDelegateInput] = useState(onboarding.delegated_steps?.[String(active)] ?? "");

  const completedCount = steps.filter((s) => s.autoDetectedDone || s.manualDone).length;
  const percent = Math.round((completedCount / steps.length) * 100);
  const current = steps.find((s) => s.step === active) ?? steps[0];
  const isDone = current.autoDetectedDone || current.manualDone;

  function selectStep(n: number) {
    setActive(n);
    setDelegateInput(onboarding.delegated_steps?.[String(n)] ?? "");
    setFeedback(null);
  }

  function handleMark(stepNum: number, completed: boolean) {
    setFeedback(null);
    start(async () => {
      const res = await saveWizardStep({ step: stepNum, completed });
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      setFeedback({ ok: true, text: completed ? `Etapa ${stepNum} concluída.` : `Etapa ${stepNum} reaberta.` });
    });
  }

  function handleDelegate() {
    setFeedback(null);
    start(async () => {
      const res = await saveWizardStep({ step: current.step, delegateEmail: delegateInput });
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      setFeedback({
        ok: true,
        text: delegateInput.trim()
          ? `Etapa ${current.step} atribuída para ${delegateInput.trim()}.`
          : `Delegação da etapa ${current.step} removida.`,
      });
    });
  }

  function handleSaveOrg() {
    setFeedback(null);
    start(async () => {
      const r1 = await updateCompanyProfile(orgForm);
      if (!r1.ok) return setFeedback({ ok: false, text: r1.error });
      const r2 = await saveWizardStep({ step: 1, completed: true });
      if (!r2.ok) return setFeedback({ ok: false, text: r2.error });
      setFeedback({ ok: true, text: "Dados da organização salvos e Etapa 1 marcada como concluída." });
    });
  }

  function handleSaveObjectives() {
    setFeedback(null);
    start(async () => {
      const res = await saveWizardStep({ step: 2, completed: true, objectives });
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      setFeedback({ ok: true, text: "Objetivos operacionais salvos e Etapa 2 concluída." });
    });
  }

  function handleGoLive() {
    setFeedback(null);
    start(async () => {
      const res = await saveWizardStep({ step: 12, completed: true, goLiveApproved: true });
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      setFeedback({ ok: true, text: "Go-live aprovado e registrado na trilha de auditoria!" });
    });
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          icon={Rocket}
          label="Progresso real da implantação"
          value={`${percent}%`}
          hint={`${completedCount} de ${steps.length} etapas prontas`}
          tone="brand"
        />
        <StatCard
          icon={CheckCircle2}
          label="Validações automáticas"
          value={`${steps.filter((s) => s.autoDetectedDone).length}/12`}
          hint="Detectadas diretamente no banco de dados"
          tone="emerald"
        />
        <StatCard
          icon={Save}
          label="Status Go-Live"
          value={onboarding.go_live_approved ? "Publicado" : "Em implantação"}
          hint={onboarding.go_live_at ? `Desde ${new Date(onboarding.go_live_at).toLocaleDateString("pt-BR")}` : "Conclua as etapas críticas"}
          tone={onboarding.go_live_approved ? "emerald" : "amber"}
        />
      </div>

      <div className="h-2.5 overflow-hidden rounded-full bg-zinc-200">
        <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${percent}%` }} />
      </div>

      <Feedback message={feedback} onClose={() => setFeedback(null)} />

      <div className="grid gap-6 lg:grid-cols-12">
        <aside className="space-y-1.5 lg:col-span-4">
          {steps.map((s) => {
            const done = s.autoDetectedDone || s.manualDone;
            const isActive = s.step === active;
            const delegated = onboarding.delegated_steps?.[String(s.step)];
            return (
              <button
                key={s.step}
                onClick={() => selectStep(s.step)}
                className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left text-xs transition ${
                  isActive
                    ? "border-brand-500 bg-brand-50/70"
                    : "border-zinc-200 bg-white hover:border-zinc-300"
                }`}
              >
                {done ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <Circle className="h-4 w-4 shrink-0 text-zinc-300" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-zinc-900">
                      {s.step}. {s.title}
                    </span>
                    {delegated && <Badge className="bg-sky-50 text-sky-700">Delegada</Badge>}
                  </div>
                  <div className="truncate text-[11px] text-zinc-500">{s.summary}</div>
                </div>
              </button>
            );
          })}
        </aside>

        <section className="card flex flex-col justify-between space-y-5 p-6 lg:col-span-8">
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase text-brand-700">Etapa {current.step} de 12</div>
                <h2 className="text-xl font-bold text-zinc-900">{current.title}</h2>
                <p className="mt-1 text-sm text-zinc-500">{current.subtitle}</p>
              </div>
              <Badge className={isDone ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}>
                {isDone ? "Pronta" : "Pendente"}
              </Badge>
            </div>

            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-xs text-zinc-700">
              <span className="font-bold">Diagnóstico atual no ambiente:</span> {current.summary}
            </div>

            {current.step === 1 && (
              <div className="grid gap-3 rounded-xl border border-zinc-200 p-4 sm:grid-cols-2">
                <Field label="Nome da empresa">
                  <input className="input text-sm" value={orgForm.name} onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} disabled={!canEdit} />
                </Field>
                <Field label="CNPJ (opcional)">
                  <input className="input text-sm" value={orgForm.cnpj} onChange={(e) => setOrgForm({ ...orgForm, cnpj: e.target.value })} disabled={!canEdit} placeholder="00.000.000/0001-00" />
                </Field>
                <Field label="Segmento">
                  <input className="input text-sm" value={orgForm.segment} onChange={(e) => setOrgForm({ ...orgForm, segment: e.target.value })} disabled={!canEdit} />
                </Field>
                <Field label="Porte">
                  <select className="input text-sm" value={orgForm.company_size} onChange={(e) => setOrgForm({ ...orgForm, company_size: e.target.value })} disabled={!canEdit}>
                    <option value="">Selecionar</option>
                    <option value="MEI">MEI</option>
                    <option value="Pequena">Pequena</option>
                    <option value="Média">Média</option>
                    <option value="Grande">Grande</option>
                  </select>
                </Field>
                {canEdit && (
                  <div className="sm:col-span-2">
                    <button onClick={handleSaveOrg} disabled={pending} className="btn-primary text-xs">
                      <Save className="h-4 w-4" /> Salvar organização e concluir etapa 1
                    </button>
                  </div>
                )}
              </div>
            )}

            {current.step === 2 && (
              <div className="space-y-3 rounded-xl border border-zinc-200 p-4 text-xs">
                <div className="font-bold text-zinc-800">Frentes e modelo de operação</div>
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={!!objectives.sales} onChange={(e) => setObjectives({ ...objectives, sales: e.target.checked })} />
                    Vendas / Funil Comercial
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={!!objectives.support} onChange={(e) => setObjectives({ ...objectives, support: e.target.checked })} />
                    Suporte & Chamados com SLA
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={!!objectives.customer_success} onChange={(e) => setObjectives({ ...objectives, customer_success: e.target.checked })} />
                    Sucesso do Cliente / Onboarding
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={!!objectives.b2b} onChange={(e) => setObjectives({ ...objectives, b2b: e.target.checked })} />
                    B2B (Empresas)
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={!!objectives.b2c} onChange={(e) => setObjectives({ ...objectives, b2c: e.target.checked })} />
                    B2C (Pessoa Física)
                  </label>
                </div>
                <Field label="Volume esperado de atendimentos">
                  <input className="input text-xs" value={objectives.expected_volume} onChange={(e) => setObjectives({ ...objectives, expected_volume: e.target.value })} />
                </Field>
                {canEdit && (
                  <button onClick={handleSaveObjectives} disabled={pending} className="btn-primary text-xs">
                    <Save className="h-4 w-4" /> Salvar objetivos e concluir etapa 2
                  </button>
                )}
              </div>
            )}

            {current.step === 12 && (
              <div className="space-y-3 rounded-xl border border-zinc-200 p-4 text-xs">
                <div className="font-bold text-zinc-900">Checklist final antes de virar a chave em produção</div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {steps.slice(0, 11).map((s) => {
                    const ok = s.autoDetectedDone || s.manualDone;
                    return (
                      <div key={s.step} className="flex items-center gap-2">
                        <CheckCircle2 className={`h-3.5 w-3.5 ${ok ? "text-emerald-600" : "text-zinc-300"}`} />
                        <span className={ok ? "text-zinc-800" : "text-zinc-500"}>
                          {s.step}. {s.title}
                        </span>
                      </div>
                    );
                  })}
                </div>
                {canEdit && (
                  <button onClick={handleGoLive} disabled={pending} className="btn-primary text-xs">
                    <Rocket className="h-4 w-4" /> {onboarding.go_live_approved ? "Go-live já aprovado (atualizar)" : "Aprovar Go-live agora"}
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link href={current.href} className="btn-secondary text-xs">
                {current.hrefLabel} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              {canEdit && current.step !== 1 && current.step !== 2 && current.step !== 12 && (
                <button
                  onClick={() => handleMark(current.step, !current.manualDone)}
                  disabled={pending}
                  className={current.manualDone ? "btn-secondary text-xs" : "btn-primary text-xs"}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {current.manualDone ? "Desmarcar etapa" : "Marcar etapa como concluída"}
                </button>
              )}
            </div>
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-4 text-xs">
              <div className="flex flex-1 items-center gap-2">
                <input
                  className="input max-w-xs text-xs"
                  placeholder="Delegar etapa por e-mail (ex.: gestor@empresa.com)"
                  value={delegateInput}
                  onChange={(e) => setDelegateInput(e.target.value)}
                />
                <button onClick={handleDelegate} disabled={pending} className="btn-secondary text-xs">
                  <Send className="h-3.5 w-3.5" /> Delegar
                </button>
              </div>
              <div className="flex gap-2">
                {active > 1 && (
                  <button onClick={() => selectStep(active - 1)} className="btn-ghost text-xs">
                    ← Anterior
                  </button>
                )}
                {active < 12 && (
                  <button onClick={() => selectStep(active + 1)} className="btn-secondary text-xs">
                    Próxima etapa →
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
