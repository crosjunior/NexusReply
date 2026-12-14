"use client";

import { useEffect, useState, useTransition } from "react";
import { ClipboardCheck, Plus, Save, Trash2, UserCheck, UserX } from "lucide-react";
import {
  loadQualificationAdminDataAction,
  saveQualificationConfigAction,
  toggleMemberAbsenceAction,
  type QualificationMemberRow,
} from "@/app/app/company/qualification-actions";
import {
  DEFAULT_EXAMPLE_QUALIFICATION_CONFIG,
  type QualificationCriterion,
} from "@/lib/crm/qualification";
import { Badge } from "@/components/ui/page";
import { Feedback } from "@/components/ui/Modal";

export function QualificationConfigCard({ canEdit }: { canEdit: boolean }) {
  const [loaded, setLoaded] = useState(false);
  const [isExample, setIsExample] = useState(true);
  const [schemaReady, setSchemaReady] = useState(true);
  const [criteria, setCriteria] = useState<QualificationCriterion[]>(
    DEFAULT_EXAMPLE_QUALIFICATION_CONFIG.criteria,
  );
  const [minScore, setMinScore] = useState<number>(DEFAULT_EXAMPLE_QUALIFICATION_CONFIG.min_handoff_score);
  const [criticalQueueId, setCriticalQueueId] = useState<string>("");
  const [queues, setQueues] = useState<{ id: string; name: string }[]>([]);
  const [members, setMembers] = useState<QualificationMemberRow[]>([]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let active = true;
    loadQualificationAdminDataAction()
      .then((res) => {
        if (!active) return;
        if (res.ok && res.data) {
          setCriteria(res.data.config.criteria);
          setMinScore(res.data.config.min_handoff_score);
          setCriticalQueueId(res.data.config.critical_queue_id ?? "");
          setIsExample(Boolean(res.data.config.is_example));
          setQueues(res.data.queues);
          setMembers(res.data.members);
          setSchemaReady(res.data.schemaReady);
        }
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  function updateCriterion(index: number, patch: Partial<QualificationCriterion>) {
    setCriteria((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }

  function addCriterion() {
    setCriteria((prev) => [
      ...prev,
      {
        key: `criterio_${prev.length + 1}`,
        label: "Novo critério",
        question: "Qual informação deseja coletar?",
        weight: 20,
      },
    ]);
  }

  function removeCriterion(index: number) {
    setCriteria((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  }

  function handleSaveConfig() {
    setFeedback(null);
    startTransition(async () => {
      const res = await saveQualificationConfigAction({
        criteria,
        min_handoff_score: minScore,
        critical_queue_id: criticalQueueId || null,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setIsExample(false);
      setFeedback({ ok: true, text: "Critérios de qualificação salvos com sucesso." });
    });
  }

  function handleToggleAbsence(m: QualificationMemberRow) {
    if (!canEdit) return;
    setFeedback(null);
    const nextAbsent = !m.is_absent;
    startTransition(async () => {
      const res = await toggleMemberAbsenceAction({ userId: m.user_id, isAbsent: nextAbsent });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setMembers((prev) =>
        prev.map((row) => (row.user_id === m.user_id ? { ...row, is_absent: nextAbsent } : row)),
      );
      setFeedback({
        ok: true,
        text: `${m.name} marcado como ${nextAbsent ? "ausente" : "disponível"} no rodízio.`,
      });
    });
  }

  if (!loaded) {
    return (
      <div className="card p-5 text-xs text-zinc-500">
        Carregando critérios de qualificação e disponibilidade do rodízio...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="card space-y-4 p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <ClipboardCheck className="h-4 w-4 text-brand-600" />
              Critérios de Qualificação (P7)
              {isExample && <Badge className="bg-amber-50 text-amber-700">Valores de exemplo</Badge>}
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              Perguntas e pesos usados pelo agente quando &ldquo;Qualificação estruturada&rdquo; estiver ligada. Não altera o Lead Intelligence atual.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              disabled={pending || !schemaReady}
              onClick={handleSaveConfig}
              className="btn-primary text-xs"
            >
              <Save className="h-4 w-4" />
              {pending ? "Salvando..." : "Salvar critérios"}
            </button>
          )}
        </div>

        <Feedback message={feedback} onClose={() => setFeedback(null)} />

        {!schemaReady && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Migration 0030 ainda não aplicada neste ambiente. Exibindo valores de exemplo em modo leitura.
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="qual-min-score" className="block text-xs font-semibold text-zinc-700">
              Nota mínima para transferência (0–100)
            </label>
            <input
              id="qual-min-score"
              type="number"
              min={1}
              max={100}
              disabled={!canEdit || pending}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value) || 70)}
              className="input mt-1 text-xs"
            />
          </div>
          <div>
            <label htmlFor="qual-critical-queue" className="block text-xs font-semibold text-zinc-700">
              Fila para casos críticos (reclamação / jurídico)
            </label>
            <select
              id="qual-critical-queue"
              disabled={!canEdit || pending}
              value={criticalQueueId}
              onChange={(e) => setCriticalQueueId(e.target.value)}
              className="input mt-1 text-xs"
            >
              <option value="">Usar fila padrão da conversa</option>
              {queues.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          {criteria.map((c, idx) => (
            <div
              key={`${idx}-${c.key}`}
              className="grid gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 sm:grid-cols-12"
            >
              <input
                className="input bg-white text-xs sm:col-span-2"
                placeholder="chave"
                disabled={!canEdit || pending}
                value={c.key}
                onChange={(e) => updateCriterion(idx, { key: e.target.value })}
              />
              <input
                className="input bg-white text-xs sm:col-span-3"
                placeholder="Rótulo"
                disabled={!canEdit || pending}
                value={c.label}
                onChange={(e) => updateCriterion(idx, { label: e.target.value })}
              />
              <input
                className="input bg-white text-xs sm:col-span-5"
                placeholder="Pergunta orientativa para a IA"
                disabled={!canEdit || pending}
                value={c.question}
                onChange={(e) => updateCriterion(idx, { question: e.target.value })}
              />
              <div className="flex items-center gap-1 sm:col-span-2">
                <input
                  type="number"
                  min={1}
                  max={100}
                  className="input bg-white text-xs"
                  disabled={!canEdit || pending}
                  value={c.weight}
                  onChange={(e) => updateCriterion(idx, { weight: Number(e.target.value) || 1 })}
                  aria-label="Peso"
                />
                {canEdit && criteria.length > 1 && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => removeCriterion(idx)}
                    className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                    title="Remover critério"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {canEdit && (
          <button
            type="button"
            disabled={pending || criteria.length >= 15}
            onClick={addCriterion}
            className="btn-secondary text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar critério
          </button>
        )}
      </div>

      <div className="card space-y-3 p-5">
        <div>
          <h3 className="text-sm font-bold text-zinc-900">Disponibilidade no Rodízio (Round-Robin)</h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            Membros marcados como ausentes são pulados automaticamente na distribuição de leads.
          </p>
        </div>

        <div className="divide-y divide-zinc-100">
          {members.map((m) => (
            <div key={m.user_id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-zinc-900">{m.name}</p>
                <p className="truncate text-[11px] text-zinc-500">{m.email}</p>
              </div>
              <button
                type="button"
                disabled={!canEdit || pending || !schemaReady}
                onClick={() => handleToggleAbsence(m)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition disabled:opacity-50 ${
                  m.is_absent
                    ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                    : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                }`}
              >
                {m.is_absent ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                {m.is_absent ? "Ausente" : "Disponível"}
              </button>
            </div>
          ))}
          {members.length === 0 && (
            <p className="py-2 text-xs text-zinc-500">Nenhum membro cadastrado nesta empresa.</p>
          )}
        </div>
      </div>
    </div>
  );
}
