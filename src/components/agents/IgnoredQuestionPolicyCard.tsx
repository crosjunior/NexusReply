"use client";

import { useState } from "react";
import {
  BellOff,
  CalendarOff,
  DollarSign,
  Calendar,
  UserRound,
  Sparkles,
  Plus,
  X,
  RotateCcw,
  Eye,
  Wand2,
  CheckCircle2,
} from "lucide-react";
import {
  DEFAULT_IGNORED_QUESTION_POLICY,
  buildIgnoredQuestionInstructionBlock,
  type AgentIgnoredQuestionPolicy,
  type IgnoredQuestionBehaviorMode,
} from "@/lib/agents/conversation-policy";

interface TriggerGroupConfig {
  key:
    | "reactivationValueKeywords"
    | "reactivationScheduleKeywords"
    | "reactivationHumanKeywords"
    | "customReactivationKeywords";
  title: string;
  description: string;
  placeholder: string;
  badgeClass: string;
  icon: "values" | "schedule" | "human" | "custom";
}

const TRIGGER_GROUPS: TriggerGroupConfig[] = [
  {
    key: "reactivationValueKeywords",
    title: "Valores, preços e condições",
    description: "Reativa a oferta de agenda quando o cliente perguntar sobre valores, aluguel ou investimento.",
    placeholder: "Ex.: tabela, mensalidade, entrada...",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    icon: "values",
  },
  {
    key: "reactivationScheduleKeywords",
    title: "Agenda, reunião e horários",
    description: "Reativa quando o próprio cliente mencionar agenda, marcar reunião ou visita.",
    placeholder: "Ex.: visita guiada, marcar call...",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
    icon: "schedule",
  },
  {
    key: "reactivationHumanKeywords",
    title: "Conversar com alguém / equipe",
    description: "Reativa quando o cliente pedir para falar com consultor, vendedor ou equipe comercial.",
    placeholder: "Ex.: gerente, corretor, representante...",
    badgeClass: "bg-violet-50 text-violet-800 border-violet-200",
    icon: "human",
  },
  {
    key: "customReactivationKeywords",
    title: "Gatilhos personalizados (opcional)",
    description: "Adicione termos específicos do seu negócio que devam liberar a retomada da agenda.",
    placeholder: "Ex.: planta baixa, estande, franquia...",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    icon: "custom",
  },
];

const MODE_OPTIONS: Array<{
  value: IgnoredQuestionBehaviorMode;
  title: string;
  badge?: string;
  description: string;
}> = [
  {
    value: "pause_until_trigger",
    title: "Pausar até o cliente acionar gatilho",
    badge: "Recomendado",
    description:
      "Se o cliente ignorar a oferta de agenda e fizer outras perguntas, o agente para de mencionar agenda imediatamente e só retoma quando algum gatilho abaixo for citado.",
  },
  {
    value: "retry_once_then_pause",
    title: "Lembrar 1 vez com leveza e pausar",
    description:
      "Permite no máximo 1 lembrete gentil adicional; se o visitante continuar mudando de assunto, pausa a agenda até um gatilho ser acionado.",
  },
  {
    value: "soft_contextual_nudge",
    title: "Seguir apenas o novo assunto",
    description:
      "Nunca repete perguntas ignoradas nem insiste na agenda; mantém a conversa 100% focada nas novas dúvidas do visitante.",
  },
];

function GroupIcon({ icon }: { icon: TriggerGroupConfig["icon"] }) {
  switch (icon) {
    case "values":
      return <DollarSign className="h-3.5 w-3.5 text-emerald-600" />;
    case "schedule":
      return <Calendar className="h-3.5 w-3.5 text-sky-600" />;
    case "human":
      return <UserRound className="h-3.5 w-3.5 text-violet-600" />;
    case "custom":
      return <Sparkles className="h-3.5 w-3.5 text-amber-600" />;
  }
}

export function IgnoredQuestionPolicyCard({
  value,
  onChange,
  onInsertIntoInstructions,
}: {
  value: AgentIgnoredQuestionPolicy;
  onChange: (next: AgentIgnoredQuestionPolicy) => void;
  onInsertIntoInstructions?: (ruleBlock: string) => void;
}) {
  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({});
  const [showPreview, setShowPreview] = useState(false);

  const previewText = buildIgnoredQuestionInstructionBlock(value);

  function updateField<K extends keyof AgentIgnoredQuestionPolicy>(
    field: K,
    nextVal: AgentIgnoredQuestionPolicy[K],
  ) {
    onChange({
      ...value,
      [field]: nextVal,
    });
  }

  function addKeywords(groupKey: TriggerGroupConfig["key"]) {
    const raw = (draftInputs[groupKey] ?? "").trim();
    if (!raw) return;
    const incoming = raw
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (incoming.length === 0) return;

    const current = value[groupKey];
    const existingLower = new Set(current.map((k) => k.toLowerCase()));
    const merged = [...current];
    for (const kw of incoming) {
      if (!existingLower.has(kw.toLowerCase())) {
        merged.push(kw);
        existingLower.add(kw.toLowerCase());
      }
    }
    updateField(groupKey, merged);
    setDraftInputs((prev) => ({ ...prev, [groupKey]: "" }));
  }

  function removeKeyword(groupKey: TriggerGroupConfig["key"], kwToRemove: string) {
    updateField(
      groupKey,
      value[groupKey].filter((item) => item !== kwToRemove),
    );
  }

  function resetGroupDefaults(groupKey: TriggerGroupConfig["key"]) {
    updateField(groupKey, [...DEFAULT_IGNORED_QUESTION_POLICY[groupKey]]);
  }

  function handleResetAll() {
    onChange({
      ...DEFAULT_IGNORED_QUESTION_POLICY,
      reactivationValueKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.reactivationValueKeywords],
      reactivationScheduleKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.reactivationScheduleKeywords],
      reactivationHumanKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.reactivationHumanKeywords],
      customReactivationKeywords: [...DEFAULT_IGNORED_QUESTION_POLICY.customReactivationKeywords],
    });
  }

  return (
    <div className="space-y-4 rounded-xl border-2 border-indigo-200/80 bg-gradient-to-br from-indigo-50/40 via-white to-sky-50/30 p-4">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-indigo-100 pb-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
            <CalendarOff className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-bold text-zinc-900">
                Comportamento quando o cliente ignora uma pergunta (Anti-insistência &amp; Agenda)
              </p>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  value.enabled
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-zinc-200 text-zinc-600"
                }`}
              >
                {value.enabled ? "Proteção ativa" : "Desativada"}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-600 leading-relaxed">
              Evita que o bot fique repetindo convites de agenda ou perguntas ignoradas quando o lead/visitante muda de assunto.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-800 shadow-2xs">
            <input
              type="checkbox"
              checked={value.enabled}
              onChange={(e) => updateField("enabled", e.target.checked)}
              className="rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
            />
            Ativar anti-insistência
          </label>
          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50"
            title="Restaurar comportamento e gatilhos padrão"
          >
            <RotateCcw className="h-3 w-3" /> Restaurar
          </button>
        </div>
      </div>

      {!value.enabled ? (
        <div className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600">
          <BellOff className="h-4 w-4 shrink-0 text-zinc-400" />
          <span>
            A proteção anti-insistência está desativada. Ative acima para pausar automaticamente ofertas de agenda quando o cliente fizer outras perguntas.
          </span>
        </div>
      ) : (
        <div className="space-y-4">
          {/* 1. Estratégia principal (3 cards clicáveis) */}
          <div className="space-y-2">
            <label className="label text-xs">
              1. Como o agente deve agir quando o cliente ignorar uma pergunta ou oferta de agenda?
            </label>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {MODE_OPTIONS.map((opt) => {
                const selected = value.mode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updateField("mode", opt.value)}
                    className={`rounded-xl border p-3 text-left transition ${
                      selected
                        ? "border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500 shadow-xs"
                        : "border-zinc-200 bg-white hover:border-indigo-300 hover:bg-zinc-50/60"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <span className="text-xs font-bold text-zinc-900 leading-snug">
                        {opt.title}
                      </span>
                      {selected && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600" />
                      )}
                    </div>
                    {opt.badge && (
                      <span className="mt-1 inline-block rounded-full bg-indigo-100 px-2 py-0.5 text-[9px] font-bold text-indigo-800">
                        {opt.badge}
                      </span>
                    )}
                    <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-600">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Controles rápidos */}
          <div className="grid gap-3 rounded-xl border border-zinc-200 bg-white p-3.5 sm:grid-cols-3">
            <label className="flex cursor-pointer items-start gap-2 text-xs text-zinc-700">
              <input
                type="checkbox"
                checked={value.pauseSchedulingOnTopicShift}
                onChange={(e) => updateField("pauseSchedulingOnTopicShift", e.target.checked)}
                className="mt-0.5 rounded border-zinc-300 text-indigo-600"
              />
              <span>
                <strong className="block text-zinc-900">Pausar agenda ao mudar de assunto</strong>
                <span className="text-[11px] text-zinc-500">
                  Oculta os horários disponíveis do prompt enquanto o cliente estiver tirando outras dúvidas.
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2 text-xs text-zinc-700">
              <input
                type="checkbox"
                checked={value.avoidRepeatingIgnoredQuestions}
                onChange={(e) => updateField("avoidRepeatingIgnoredQuestions", e.target.checked)}
                className="mt-0.5 rounded border-zinc-300 text-indigo-600"
              />
              <span>
                <strong className="block text-zinc-900">Não repetir perguntas ignoradas</strong>
                <span className="text-[11px] text-zinc-500">
                  Evita cobrar respostas anteriores quando o visitante iniciar uma nova pergunta.
                </span>
              </span>
            </label>

            <div>
              <label className="label text-xs">Ofertas de agenda antes de pausar</label>
              <select
                value={value.maxConsecutiveOffers}
                onChange={(e) =>
                  updateField("maxConsecutiveOffers", Math.min(3, Math.max(1, Number(e.target.value) || 1)))
                }
                className="input mt-1 w-full text-xs font-medium"
              >
                <option value={1}>1 oferta (pausa imediatamente se ignorada)</option>
                <option value={2}>Até 2 ofertas seguidas</option>
                <option value={3}>Até 3 ofertas seguidas</option>
              </select>
            </div>
          </div>

          {/* 3. Gatilhos de retomada por categoria (chips fáceis de editar) */}
          <div className="space-y-2">
            <div>
              <label className="label text-xs">
                2. Gatilhos que liberam retomar a oferta de agenda
              </label>
              <p className="text-[11px] text-zinc-500">
                Enquanto a agenda estiver pausada, o agente só volta a mencionar reunião/horários se o visitante citar alguma palavra ou expressão abaixo (ou responder diretamente escolhendo um horário).
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {TRIGGER_GROUPS.map((group) => {
                const items = value[group.key];
                const inputVal = draftInputs[group.key] ?? "";
                return (
                  <div
                    key={group.key}
                    className="flex flex-col justify-between space-y-2.5 rounded-xl border border-zinc-200 bg-white p-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <GroupIcon icon={group.icon} />
                          <span className="text-xs font-bold text-zinc-900">{group.title}</span>
                          <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-500">
                            {items.length}
                          </span>
                        </div>
                        {group.key !== "customReactivationKeywords" && (
                          <button
                            type="button"
                            onClick={() => resetGroupDefaults(group.key)}
                            className="text-[10px] font-medium text-zinc-400 hover:text-zinc-700"
                            title="Restaurar gatilhos padrão desta categoria"
                          >
                            Padrão
                          </button>
                        )}
                      </div>

                      <p className="text-[11px] text-zinc-500 leading-snug">{group.description}</p>

                      {items.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-0.5">
                          {items.map((kw) => (
                            <span
                              key={kw}
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${group.badgeClass}`}
                            >
                              {kw}
                              <button
                                type="button"
                                onClick={() => removeKeyword(group.key, kw)}
                                className="rounded-full p-0.5 opacity-60 hover:opacity-100"
                                aria-label={`Remover gatilho ${kw}`}
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] italic text-zinc-400">
                          Nenhum gatilho adicionado nesta categoria.
                        </p>
                      )}
                    </div>

                    <div className="flex gap-1.5 pt-1">
                      <input
                        type="text"
                        value={inputVal}
                        onChange={(e) =>
                          setDraftInputs((prev) => ({ ...prev, [group.key]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addKeywords(group.key);
                          }
                        }}
                        placeholder={group.placeholder}
                        className="input flex-1 text-[11px] py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => addKeywords(group.key)}
                        disabled={!inputVal.trim()}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-40"
                      >
                        <Plus className="h-3 w-3" /> Adicionar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Orientação extra personalizada */}
          <div>
            <label className="label text-xs">
              3. Orientação adicional personalizada (opcional)
            </label>
            <textarea
              rows={2}
              value={value.customInstruction}
              onChange={(e) => updateField("customInstruction", e.target.value)}
              placeholder="Ex.: Se o cliente só estiver tirando dúvidas gerais sobre inauguração, vagas ou lojas, responda sem oferecer reunião até que ele demonstre interesse comercial."
              className="input mt-1 w-full text-xs"
            />
          </div>

          {/* 5. Prévia da regra e sincronização 1-clique com o prompt */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-indigo-100 pt-3">
            <button
              type="button"
              onClick={() => setShowPreview((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 hover:text-indigo-900"
            >
              <Eye className="h-3.5 w-3.5" />
              {showPreview ? "Ocultar prévia da regra no prompt" : "Ver prévia da regra aplicada ao agente"}
            </button>

            {onInsertIntoInstructions && (
              <button
                type="button"
                onClick={() => onInsertIntoInstructions(previewText)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white shadow-2xs hover:bg-indigo-500 transition"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Aplicar regra nas Instruções do Agente
              </button>
            )}
          </div>

          {showPreview && (
            <pre className="whitespace-pre-wrap rounded-xl border border-indigo-200 bg-zinc-900 p-3.5 font-mono text-[11px] leading-relaxed text-zinc-100">
              {previewText}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
