"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  HelpCircle,
  Info,
  Plus,
  Power,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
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
  follow_up: "Follow-up (sem resposta)",
  reactivation: "Reativação de lead/cliente",
  warmup: "Aquecimento pré-reunião",
  post_meeting: "Pós-reunião",
};

const RULE_TYPE_HELP: Record<ProactiveRuleType, string> = {
  follow_up:
    "Acionada quando o cliente fica sem responder após a última mensagem da equipe ou IA pelo tempo definido.",
  reactivation:
    "Retoma conversas antigas ou oportunidades paradas há mais tempo (ex.: 72h, 168h / 7 dias) para recuperar interesse.",
  warmup:
    "Aquecimento comercial por IA em conversas inativas. Para lembretes de reuniões agendadas (24h/2h), utilize a aba dedicada 'Lembretes de Agendamento' para evitar envios duplicados.",
  post_meeting:
    "Envia agradecimento, resumo ou próximos passos após a conclusão de uma reunião ou visita agendada.",
};

const DISPATCH_STATUS_LABELS: Record<string, { label: string; className: string }> = {
  dry_run: { label: "Simulação (dry-run)", className: "bg-indigo-50 text-indigo-700" },
  sent: { label: "Enviado", className: "bg-emerald-50 text-emerald-700" },
  skipped: { label: "Ignorado (proteção)", className: "bg-amber-50 text-amber-800" },
  failed: { label: "Falha no envio", className: "bg-red-50 text-red-700" },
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
  const [showGuide, setShowGuide] = useState(true);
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
      setFeedback({
        ok: true,
        text: "Régua criada com sucesso (pausada por padrão para você revisar antes de ativar).",
      });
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
      setFeedback({
        ok: true,
        text: next ? `Régua "${r.name}" ativada.` : `Régua "${r.name}" pausada.`,
      });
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
      title: "Remover contato da lista de teste",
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

  if (!loaded) {
    return (
      <div className="card p-6 text-xs text-zinc-500">
        Carregando réguas proativas, lista de teste e histórico de simulações...
      </div>
    );
  }

  return (
    <section className="space-y-6">
      {/* Cabeçalho da aba */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
            <Radio className="h-5 w-5 text-brand-600" />
            Réguas Proativas, Lista de Teste e Simulação
          </h2>
          <p className="mt-1 text-xs text-zinc-500 max-w-3xl leading-relaxed">
            Automatize mensagens de acompanhamento (follow-up, reativação, aquecimento pré-reunião e pós-reunião) geradas pela IA no momento certo — com travas de segurança para nunca disparar sem controle.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowGuide((v) => !v)}
          className="btn-secondary shrink-0 text-xs"
        >
          <HelpCircle className="h-3.5 w-3.5" />
          {showGuide ? "Ocultar guia" : "Como funciona?"}
        </button>
      </div>

      {/* Explicação completa de como funciona */}
      {showGuide && (
        <div className="rounded-2xl border border-brand-200/70 bg-gradient-to-br from-brand-50/60 via-white to-indigo-50/40 p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700">
              <Info className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-900">Como funcionam as Réguas Proativas?</h3>
              <p className="mt-0.5 text-xs text-zinc-600 leading-relaxed">
                O motor de réguas analisa periodicamente conversas e agendamentos da empresa e, quando uma condição de tempo é atingida, prepara uma abordagem personalizada usando o agente de IA escolhido (ou um template aprovado na Meta para janelas acima de 24h no WhatsApp Oficial).
              </p>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3 text-xs">
            <div className="rounded-xl border border-zinc-200/80 bg-white p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-zinc-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                1. Modo Simulação (Dry-Run)
              </div>
              <p className="text-zinc-600 leading-relaxed">
                Por padrão o módulo nasce em <strong>simulação</strong>. Ele calcula quem receberia a mensagem e exibe no relatório abaixo, <strong>sem enviar nada ao cliente</strong> até você liberar.
              </p>
            </div>

            <div className="rounded-xl border border-zinc-200/80 bg-white p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-zinc-900">
                <CheckCircle2 className="h-4 w-4 text-brand-600" />
                2. Lista de Teste (Allowlist)
              </div>
              <p className="text-zinc-600 leading-relaxed">
                Antes de liberar para toda a base, cadastre apenas telefones ou @usuários da sua equipe na <strong>Allowlist</strong> para validar o texto real recebido no WhatsApp ou Instagram.
              </p>
            </div>

            <div className="rounded-xl border border-zinc-200/80 bg-white p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-zinc-900">
                <Clock className="h-4 w-4 text-amber-600" />
                3. Horário de Silêncio &amp; LGPD
              </div>
              <p className="text-zinc-600 leading-relaxed">
                Nenhum envio ocorre durante o <strong>horário de silêncio</strong>, acima do limite/hora ou para contatos que solicitaram <strong>opt-out</strong>. Ajuste os limites em{" "}
                <Link href="/app/company" className="font-semibold text-brand-700 hover:underline">
                  Administração da Empresa → Recursos e IA
                </Link>
                .
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-white/90 border border-zinc-200/70 px-3.5 py-2.5 text-[11px] text-zinc-600">
            <strong className="text-zinc-800">Roteiro recomendado:</strong> (1) Crie a régua abaixo → (2) Adicione seu próprio número na Lista de Teste → (3) Ative a régua e acompanhe no Relatório de Simulação → (4) Quando aprovar o tom das mensagens, desligue o Dry-Run em Administração da Empresa.
          </div>
        </div>
      )}

      <Feedback message={feedback} onClose={() => setFeedback(null)} />

      {!schemaReady ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <ShieldAlert className="mr-1.5 inline h-4 w-4" />
          Aplique a migration 0033 para habilitar o gerenciamento de réguas proativas e relatório de simulação.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Coluna principal: Criar e gerenciar réguas */}
          <div className="card space-y-5 p-5 lg:col-span-2">
            <div>
              <h3 className="text-sm font-bold text-zinc-900">Criar nova régua proativa</h3>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Toda nova régua nasce <strong>pausada</strong> para que você revise antes de ativá-la.
              </p>
            </div>

            <form
              onSubmit={handleCreateRule}
              className="grid gap-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 sm:grid-cols-2"
            >
              <div>
                <label className="label text-xs" htmlFor="proactive-rule-name">
                  Nome da régua *
                </label>
                <input
                  id="proactive-rule-name"
                  className="input w-full bg-white text-xs"
                  placeholder="Ex.: Follow-up Comercial 24h"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
                <p className="mt-1 text-[11px] text-zinc-500">
                  Identificação interna exibida na lista e nos relatórios de disparo.
                </p>
              </div>

              <div>
                <label className="label text-xs" htmlFor="proactive-rule-type">
                  Tipo de régua (gatilho) *
                </label>
                <select
                  id="proactive-rule-type"
                  className="input w-full bg-white text-xs"
                  value={ruleType}
                  onChange={(e) => setRuleType(e.target.value as ProactiveRuleType)}
                >
                  <option value="follow_up">Follow-up (sem resposta)</option>
                  <option value="reactivation">Reativação de lead/cliente</option>
                  <option value="warmup">Aquecimento pré-reunião</option>
                  <option value="post_meeting">Pós-reunião</option>
                </select>
                <p className="mt-1 text-[11px] text-zinc-500">{RULE_TYPE_HELP[ruleType]}</p>
              </div>

              <div>
                <label className="label text-xs" htmlFor="proactive-trigger-hours">
                  Tempo de espera antes do disparo (horas) *
                </label>
                <input
                  id="proactive-trigger-hours"
                  type="number"
                  min={1}
                  max={2160}
                  className="input w-full bg-white text-xs"
                  value={triggerHours}
                  onChange={(e) => setTriggerHours(Number(e.target.value) || 24)}
                />
                <p className="mt-1 text-[11px] text-zinc-500">
                  Ex.: <strong>24</strong> para 1 dia sem resposta, <strong>72</strong> para 3 dias, ou <strong>2</strong> horas antes/depois da reunião.
                </p>
              </div>

              <div>
                <label className="label text-xs" htmlFor="proactive-max-attempts">
                  Máximo de tentativas por contato *
                </label>
                <input
                  id="proactive-max-attempts"
                  type="number"
                  min={1}
                  max={10}
                  className="input w-full bg-white text-xs"
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(Number(e.target.value) || 2)}
                />
                <p className="mt-1 text-[11px] text-zinc-500">
                  Limite de mensagens proativas que esta régua pode enviar ao mesmo contato sem resposta (1 a 10).
                </p>
              </div>

              <div>
                <label className="label text-xs" htmlFor="proactive-agent">
                  Agente IA responsável pela redação
                </label>
                <select
                  id="proactive-agent"
                  className="input w-full bg-white text-xs"
                  value={agentId}
                  onChange={(e) => setAgentId(e.target.value)}
                >
                  <option value="">Usar o agente padrão da conversa / canal</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Define a persona, o tom de voz e a base de conhecimento usados para redigir o acompanhamento.
                </p>
              </div>

              <div>
                <label className="label text-xs" htmlFor="proactive-template">
                  Nome do Template Meta (opcional — WhatsApp Oficial)
                </label>
                <input
                  id="proactive-template"
                  className="input w-full bg-white text-xs"
                  placeholder="Ex.: followup_comercial_v1"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                />
                <p className="mt-1 text-[11px] text-zinc-500">
                  Obrigatório na API Oficial da Meta quando já se passaram mais de 24h da última mensagem do cliente.
                </p>
              </div>

              <div className="sm:col-span-2">
                <label className="label text-xs" htmlFor="proactive-objective">
                  Objetivo e instrução da mensagem
                </label>
                <textarea
                  id="proactive-objective"
                  rows={2}
                  className="input w-full bg-white text-xs"
                  placeholder="Ex.: Retomar contato de forma educada perguntando se ficou alguma dúvida sobre a proposta enviada e oferecer agendamento de visita."
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                />
                <p className="mt-1 text-[11px] text-zinc-500">
                  Orientação direta para a IA saber qual abordagem usar nesta etapa da régua.
                </p>
              </div>

              <div className="sm:col-span-2 flex items-center justify-end">
                <button type="submit" disabled={pending} className="btn-primary text-xs">
                  <Plus className="h-3.5 w-3.5" /> Criar régua proativa
                </button>
              </div>
            </form>

            {/* Lista de réguas cadastradas */}
            <div className="space-y-2 pt-2">
              <h3 className="text-sm font-bold text-zinc-900">
                Réguas configuradas ({rules.length})
              </h3>
              <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200/80">
                {rules.map((r) => {
                  const agentName = agents.find((a) => a.id === r.agent_id)?.name;
                  return (
                    <div
                      key={r.id}
                      className="flex flex-col gap-3 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-zinc-900">{r.name}</span>
                          <Badge className="bg-zinc-100 text-zinc-700">
                            {RULE_TYPE_LABELS[r.rule_type]}
                          </Badge>
                          <Badge
                            className={
                              r.is_active
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-zinc-100 text-zinc-500"
                            }
                          >
                            {r.is_active ? "Ativa" : "Pausada"}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-zinc-500">
                          Disparo após <strong>{r.trigger_hours}h</strong> · máx.{" "}
                          <strong>{r.max_attempts}</strong> tentativa(s)
                          {agentName ? ` · Agente: ${agentName}` : " · Agente padrão da conversa"}
                          {r.template_name ? ` · Template Meta: ${r.template_name}` : ""}
                        </p>
                        {r.objective && (
                          <p className="text-[11px] text-zinc-600 line-clamp-2">
                            Objetivo: {r.objective}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => handleToggleRule(r)}
                        className="btn-secondary shrink-0 text-xs"
                      >
                        <Power className="h-3.5 w-3.5" /> {r.is_active ? "Pausar" : "Ativar"}
                      </button>
                    </div>
                  );
                })}
                {rules.length === 0 && (
                  <p className="p-4 text-center text-xs text-zinc-500">
                    Nenhuma régua proativa cadastrada ainda. Use o formulário acima para criar sua primeira régua.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Coluna lateral: Lista de teste (Allowlist) */}
          <div className="card space-y-4 p-5 h-fit">
            <div>
              <h3 className="text-sm font-bold text-zinc-900">Lista de teste (Allowlist)</h3>
              <p className="mt-1 text-[11px] text-zinc-500 leading-relaxed">
                Enquanto a proteção de allowlist estiver ativa em <em>Recursos e IA</em>, <strong>somente</strong> os telefones ou @usuários cadastrados abaixo podem receber disparos reais.
              </p>
            </div>

            <form onSubmit={handleAddAllowlist} className="space-y-2">
              <label className="label text-xs" htmlFor="proactive-allowlist-input">
                Telefone (DDI+DDD+Número) ou @usuário
              </label>
              <div className="flex gap-2">
                <input
                  id="proactive-allowlist-input"
                  className="input flex-1 text-xs"
                  placeholder="Ex.: 5511999999999 ou @sua_conta"
                  value={allowInput}
                  onChange={(e) => setAllowInput(e.target.value)}
                  required
                />
                <button type="submit" disabled={pending} className="btn-primary text-xs shrink-0">
                  Adicionar
                </button>
              </div>
              <p className="text-[11px] text-zinc-400">
                Informe números sem espaços ou traços (com código do país, ex.: 5513999998888).
              </p>
            </form>

            <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200/80">
              {allowlist.map((a) => (
                <div key={a.id} className="flex items-center justify-between px-3 py-2 text-xs">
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
                <p className="p-3 text-xs text-zinc-500">
                  Lista vazia — com allowlist ativa, nenhum disparo real será enviado.
                </p>
              )}
            </div>
          </div>

          {/* Relatório de simulação / disparos */}
          <div className="card space-y-3 p-5 lg:col-span-3">
            <div>
              <h3 className="text-sm font-bold text-zinc-900">
                Relatório recente de simulação (dry-run) e disparos
              </h3>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Acompanhe todas as mensagens simuladas, enviadas ou bloqueadas por regras de segurança (horário de silêncio, opt-out ou allowlist).
              </p>
            </div>
            {dispatches.length === 0 ? (
              <p className="rounded-xl border border-dashed border-zinc-200 p-4 text-center text-xs text-zinc-500">
                Nenhum registro de simulação ou disparo ainda.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 text-[11px] text-zinc-500">
                    <tr>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Mensagem gerada</th>
                      <th className="py-2 pr-3">Agendado em</th>
                      <th className="py-2">Motivo / Observação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {dispatches.map((d) => {
                      const st = DISPATCH_STATUS_LABELS[d.status] ?? {
                        label: d.status,
                        className: "bg-zinc-100 text-zinc-700",
                      };
                      return (
                        <tr key={d.id}>
                          <td className="py-2 pr-3">
                            <Badge className={st.className}>{st.label}</Badge>
                          </td>
                          <td className="max-w-md truncate py-2 pr-3 text-zinc-800">
                            {d.message_text || "—"}
                          </td>
                          <td className="py-2 pr-3 text-zinc-500">
                            {new Date(d.scheduled_for).toLocaleString("pt-BR")}
                          </td>
                          <td className="py-2 text-zinc-500">{d.error || "—"}</td>
                        </tr>
                      );
                    })}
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
