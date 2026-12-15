"use client";

import { useEffect, useState, useTransition } from "react";
import { Plus, Power, Radio, ShieldAlert, Trash2 } from "lucide-react";
import {
  addProactiveAllowlistAction,
  loadProactiveAdminDataAction,
  removeProactiveAllowlistAction,
  saveProactiveRuleAction,
  toggleProactiveRuleAction,
  type ProactiveAllowlistItem,
  type ProactiveDispatchItem,
} from "@/app/app/agents/proactive-actions";
import type { ProactiveRuleRow, ProactiveRuleType } from "@/lib/runtime/proactive";
import { Badge } from "@/components/ui/page";
import { Feedback } from "@/components/ui/Modal";
import { useConfirm } from "@/context/ConfirmContext";

const RULE_TYPE_LABELS: Record<ProactiveRuleType, string> = {
  follow_up: "Follow-up",
  reactivation: "Reativação",
  warmup: "Aquecimento pré-reunião",
  post_meeting: "Pós-reunião",
};

export function ProactiveRulesManager({
  agents,
}: {
  agents: { id: string; name: string }[];
}) {
  const confirmDialog = useConfirm();
  const [loaded, setLoaded] = useState(false);
  const [schemaReady, setSchemaReady] = useState(true);
  const [rules, setRules] = useState<ProactiveRuleRow[]>([]);
  const [allowlist, setAllowlist] = useState<ProactiveAllowlistItem[]>([]);
  const [dispatches, setDispatches] = useState<ProactiveDispatchItem[]>([]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState("");
  const [ruleType, setRuleType] = useState<ProactiveRuleType>("follow_up");
  const [agentId, setAgentId] = useState<string>("");
  const [triggerHours, setTriggerHours] = useState(24);
  const [maxAttempts, setMaxAttempts] = useState(2);
  const [objective, setObjective] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [allowInput, setAllowInput] = useState("");

  useEffect(() => {
    let active = true;
    loadProactiveAdminDataAction()
      .then((res) => {
        if (!active) return;
        if (res.ok && res.data) {
          setRules(res.data.rules);
          setAllowlist(res.data.allowlist);
          setDispatches(res.data.dispatches);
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

  function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await saveProactiveRuleAction({
        name,
        rule_type: ruleType,
        agent_id: agentId || null,
        trigger_hours: triggerHours,
        max_attempts: maxAttempts,
        objective,
        template_name: templateName,
        is_active: false,
      });
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Falha ao criar régua." : res.error });
        return;
      }
      setRules((prev) => [res.data!, ...prev]);
      setName("");
      setObjective("");
      setTemplateName("");
      setFeedback({ ok: true, text: "Régua criada (pausada por padrão)." });
    });
  }

  function handleToggleRule(r: ProactiveRuleRow) {
    startTransition(async () => {
      const next = !r.is_active;
      const res = await toggleProactiveRuleAction(r.id, next);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setRules((prev) => prev.map((row) => (row.id === r.id ? { ...row, is_active: next } : row)));
    });
  }

  function handleAddAllowlist(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await addProactiveAllowlistAction(allowInput);
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Falha ao adicionar contato." : res.error });
        return;
      }
      setAllowlist((prev) => [res.data!, ...prev]);
      setAllowInput("");
      setFeedback({ ok: true, text: "Contato adicionado à lista de teste (allowlist)." });
    });
  }

  async function handleRemoveAllowlist(id: string, label?: string) {
    const ok = await confirmDialog({
      title: "Remover contato da allowlist",
      description: `Deseja remover ${label ? `"${label}"` : "este contato"} da lista de teste (allowlist)?`,
      confirmLabel: "Remover",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await removeProactiveAllowlistAction(id);
      if (res.ok) setAllowlist((prev) => prev.filter((a) => a.id !== id));
    });
  }

  if (!loaded) return null;

  return (
    <section className="space-y-4 border-t border-zinc-200 pt-8">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
            <Radio className="h-5 w-5 text-brand-600" />
            Réguas Proativas, Lista de Teste e Simulação (P9)
          </h2>
          <p className="text-xs text-zinc-500">
            Configure réguas de follow-up, aquecimento, reativação e pós-reunião. Por segurança, o módulo nasce desligado e em modo simulação (dry-run) em Administração da Empresa → Recursos e IA.
          </p>
        </div>
      </div>

      <Feedback message={feedback} onClose={() => setFeedback(null)} />

      {!schemaReady ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <ShieldAlert className="mr-1.5 inline h-4 w-4" />
          Aplique a migration 0033 para habilitar o gerenciamento de réguas proativas e relatório de simulação.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="card space-y-4 p-5 lg:col-span-2">
            <h3 className="text-sm font-bold text-zinc-900">Réguas configuradas</h3>
            <form onSubmit={handleCreateRule} className="grid gap-2 rounded-xl border border-zinc-200 bg-zinc-50/80 p-3 sm:grid-cols-6">
              <input
                className="input bg-white text-xs sm:col-span-2"
                placeholder="Nome da régua (ex.: Follow-up 24h)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <select
                className="input bg-white text-xs sm:col-span-2"
                value={ruleType}
                onChange={(e) => setRuleType(e.target.value as ProactiveRuleType)}
              >
                <option value="follow_up">Follow-up (sem resposta)</option>
                <option value="reactivation">Reativação</option>
                <option value="warmup">Aquecimento pré-reunião</option>
                <option value="post_meeting">Pós-reunião</option>
              </select>
              <input
                type="number"
                min={1}
                max={2160}
                className="input bg-white text-xs"
                value={triggerHours}
                onChange={(e) => setTriggerHours(Number(e.target.value) || 24)}
                title="Aguardar (horas)"
              />
              <input
                type="number"
                min={1}
                max={10}
                className="input bg-white text-xs"
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(Number(e.target.value) || 2)}
                title="Máx. tentativas"
              />
              <select
                className="input bg-white text-xs sm:col-span-2"
                value={agentId}
                onChange={(e) => setAgentId(e.target.value)}
              >
                <option value="">Agente padrão da conversa</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <input
                className="input bg-white text-xs sm:col-span-2"
                placeholder="Objetivo da mensagem"
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
              />
              <input
                className="input bg-white text-xs"
                placeholder="Template Meta (opcional)"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
              />
              <button type="submit" disabled={pending} className="btn-primary text-xs">
                <Plus className="h-3.5 w-3.5" /> Criar
              </button>
            </form>

            <div className="divide-y divide-zinc-100">
              {rules.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-zinc-900">{r.name}</span>
                      <Badge className="bg-zinc-100 text-zinc-600">{RULE_TYPE_LABELS[r.rule_type]}</Badge>
                      <Badge className={r.is_active ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"}>
                        {r.is_active ? "Ativa" : "Pausada"}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      Disparo após {r.trigger_hours}h · máx. {r.max_attempts} tentativa(s)
                      {r.template_name ? ` · template: ${r.template_name}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => handleToggleRule(r)}
                    className="btn-secondary text-xs"
                  >
                    <Power className="h-3.5 w-3.5" /> {r.is_active ? "Pausar" : "Ativar"}
                  </button>
                </div>
              ))}
              {rules.length === 0 && (
                <p className="py-2 text-xs text-zinc-500">Nenhuma régua proativa cadastrada ainda.</p>
              )}
            </div>
          </div>

          <div className="card space-y-3 p-5">
            <h3 className="text-sm font-bold text-zinc-900">Lista de teste (Allowlist)</h3>
            <p className="text-[11px] text-zinc-500">
              Enquanto a allowlist estiver ativa, somente estes telefones/@usuários podem receber disparos reais.
            </p>
            <form onSubmit={handleAddAllowlist} className="flex gap-2">
              <input
                className="input flex-1 text-xs"
                placeholder="5511999999999 ou @handle"
                value={allowInput}
                onChange={(e) => setAllowInput(e.target.value)}
                required
              />
              <button type="submit" disabled={pending} className="btn-primary text-xs">
                Adicionar
              </button>
            </form>
            <div className="divide-y divide-zinc-100">
              {allowlist.map((a) => (
                <div key={a.id} className="flex items-center justify-between py-2 text-xs">
                  <span className="font-mono text-zinc-800">{a.phone_or_handle}</span>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void handleRemoveAllowlist(a.id, a.phone_or_handle)}
                    className="rounded p-1 text-zinc-400 hover:text-red-600"
                    title="Remover da lista de teste"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {allowlist.length === 0 && (
                <p className="py-2 text-xs text-zinc-500">Lista vazia (nenhum disparo real será enviado).</p>
              )}
            </div>
          </div>

          <div className="card space-y-3 p-5 lg:col-span-3">
            <h3 className="text-sm font-bold text-zinc-900">Relatório recente de simulação (dry-run) e disparos</h3>
            {dispatches.length === 0 ? (
              <p className="text-xs text-zinc-500">Nenhum registro de simulação ou disparo ainda.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 text-[11px] text-zinc-500">
                    <tr>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Mensagem</th>
                      <th className="py-2 pr-3">Agendado em</th>
                      <th className="py-2">Observação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {dispatches.map((d) => (
                      <tr key={d.id}>
                        <td className="py-2 pr-3">
                          <Badge
                            className={
                              d.status === "dry_run"
                                ? "bg-amber-50 text-amber-800"
                                : d.status === "sent"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-zinc-100 text-zinc-600"
                            }
                          >
                            {d.status === "dry_run" ? "Simulação" : d.status}
                          </Badge>
                        </td>
                        <td className="max-w-md truncate py-2 pr-3 text-zinc-800">{d.message_text || "—"}</td>
                        <td className="py-2 pr-3 text-zinc-500">
                          {new Date(d.scheduled_for).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                        </td>
                        <td className="py-2 text-zinc-500">{d.error || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
