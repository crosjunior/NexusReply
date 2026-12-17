"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import {
  BellRing,
  Calendar,
  Clock,
  Edit3,
  Eye,
  Filter,
  Plus,
  Power,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  deleteReminderRuleAction,
  loadReminderAdminDataAction,
  saveReminderRuleAction,
  saveReminderSettingsAction,
  toggleReminderRuleAction,
  type ReminderDispatchView,
  type ReminderPipelineStageOption,
} from "@/app/app/automations/reminder-actions";
import {
  DEFAULT_REMINDER_SETTINGS,
  DEFAULT_REMINDER_STEPS,
  REMINDER_SCOPE_LABELS,
  REMINDER_TEMPLATE_VARIABLES,
  renderReminderMessage,
  type ReminderRule,
  type ReminderScopeType,
  type ReminderSettings,
  type ReminderStep,
} from "@/lib/calendar/reminder-config";
import { Badge } from "@/components/ui/page";
import { Feedback } from "@/components/ui/Modal";
import { useConfirm } from "@/context/ConfirmContext";

const AREA_OPTIONS: Array<{ key: "commercial" | "relationship" | "public"; label: string }> = [
  { key: "commercial", label: "Comercial" },
  { key: "relationship", label: "Relacionamento B2B" },
  { key: "public", label: "Visitantes" },
];

const DISPATCH_BADGES: Record<string, { label: string; className: string }> = {
  sent: { label: "Enviado", className: "bg-emerald-50 text-emerald-700" },
  claiming: { label: "Processando", className: "bg-sky-50 text-sky-700" },
  skipped: { label: "Ignorado", className: "bg-amber-50 text-amber-800" },
  failed: { label: "Falhou", className: "bg-red-50 text-red-700" },
};

export function AppointmentRemindersManager({ canEdit = true }: { canEdit?: boolean }) {
  const confirmDialog = useConfirm();
  const [loaded, setLoaded] = useState(false);
  const [schemaReady, setSchemaReady] = useState(true);
  const [settings, setSettings] = useState<ReminderSettings>(DEFAULT_REMINDER_SETTINGS);
  const [rules, setRules] = useState<ReminderRule[]>([]);
  const [dispatches, setDispatches] = useState<ReminderDispatchView[]>([]);
  const [pipelineStages, setPipelineStages] = useState<ReminderPipelineStageOption[]>([]);
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [availableLeadStatuses, setAvailableLeadStatuses] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  // Editor de regra
  const [editingOpen, setEditingOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [ruleName, setRuleName] = useState("");
  const [ruleActive, setRuleActive] = useState(true);
  const [rulePriority, setRulePriority] = useState(100);
  const [scopeType, setScopeType] = useState<ReminderScopeType>("all");
  const [selectedStages, setSelectedStages] = useState<string[]>([]);
  const [excludeClosedDeals, setExcludeClosedDeals] = useState(true);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [customTagInput, setCustomTagInput] = useState("");
  const [selectedLeadStatuses, setSelectedLeadStatuses] = useState<string[]>([]);
  const [selectedAreas, setSelectedAreas] = useState<Array<"commercial" | "relationship" | "public">>([]);
  const [steps, setSteps] = useState<ReminderStep[]>(DEFAULT_REMINDER_STEPS.map((s) => ({ ...s })));
  const [maxSends, setMaxSends] = useState(2);
  const [ruleRespectOptout, setRuleRespectOptout] = useState(true);
  const [ruleAppendFooter, setRuleAppendFooter] = useState(true);
  const [previewStepIndex, setPreviewStepIndex] = useState(0);

  useEffect(() => {
    let active = true;
    loadReminderAdminDataAction()
      .then((res) => {
        if (!active) return;
        if (res.ok && res.data) {
          setSettings(res.data.settings);
          setRules(res.data.rules);
          setDispatches(res.data.dispatches);
          setPipelineStages(res.data.pipelineStages);
          setAvailableTags(res.data.availableTags);
          setAvailableLeadStatuses(res.data.availableLeadStatuses);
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

  function openNewRule(presetDefault = false) {
    setEditingId(undefined);
    setRuleName(presetDefault ? "Lembrete Padrão de Reunião (24h e 2h)" : "");
    setRuleActive(true);
    setRulePriority(presetDefault ? 100 : 50);
    setScopeType("all");
    setSelectedStages([]);
    setExcludeClosedDeals(true);
    setSelectedTags([]);
    setCustomTagInput("");
    setSelectedLeadStatuses([]);
    setSelectedAreas([]);
    setSteps(DEFAULT_REMINDER_STEPS.map((s) => ({ ...s })));
    setMaxSends(2);
    setRuleRespectOptout(true);
    setRuleAppendFooter(true);
    setPreviewStepIndex(0);
    setEditingOpen(true);
  }

  function openEditRule(rule: ReminderRule) {
    setEditingId(rule.id);
    setRuleName(rule.name);
    setRuleActive(rule.is_active);
    setRulePriority(rule.priority ?? 100);
    setScopeType(rule.scope_type);
    setSelectedStages(rule.pipeline_stage_ids ?? []);
    setExcludeClosedDeals(rule.exclude_closed_deals !== false);
    setSelectedTags(rule.contact_tags ?? []);
    setCustomTagInput("");
    setSelectedLeadStatuses(rule.contact_lead_statuses ?? []);
    setSelectedAreas(
      (rule.service_areas ?? []).filter(
        (a): a is "commercial" | "relationship" | "public" =>
          a === "commercial" || a === "relationship" || a === "public",
      ),
    );
    setSteps(rule.steps.map((s) => ({ ...s })));
    setMaxSends(rule.max_sends_per_appointment ?? 2);
    setRuleRespectOptout(rule.respect_optout !== false);
    setRuleAppendFooter(rule.append_optout_footer !== false);
    setPreviewStepIndex(0);
    setEditingOpen(true);
  }

  function handleSaveSettings(nextSettings?: ReminderSettings) {
    const payload = nextSettings ?? settings;
    setFeedback(null);
    startTransition(async () => {
      const res = await saveReminderSettingsAction(payload);
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Falha ao salvar configurações." : res.error });
        return;
      }
      setSettings(res.data);
      setFeedback({
        ok: true,
        text: res.data.enabled
          ? "Configurações globais de lembretes salvas (envios ativos)."
          : "Lembretes desativados globalmente para toda a aplicação.",
      });
    });
  }

  function handleToggleGlobalMaster() {
    if (!canEdit) return;
    const next = { ...settings, enabled: !settings.enabled };
    setSettings(next);
    handleSaveSettings(next);
  }

  function handleSaveRule(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await saveReminderRuleAction({
        id: editingId,
        name: ruleName,
        is_active: ruleActive,
        priority: rulePriority,
        scope_type: scopeType,
        pipeline_stage_ids: selectedStages,
        exclude_closed_deals: excludeClosedDeals,
        contact_tags: selectedTags,
        contact_lead_statuses: selectedLeadStatuses,
        service_areas: selectedAreas,
        steps,
        max_sends_per_appointment: maxSends,
        respect_optout: ruleRespectOptout,
        append_optout_footer: ruleAppendFooter,
      });
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Falha ao salvar regra." : res.error });
        return;
      }
      setRules((prev) => {
        const exists = prev.some((r) => r.id === res.data!.id);
        return exists ? prev.map((r) => (r.id === res.data!.id ? res.data! : r)) : [res.data!, ...prev];
      });
      setEditingOpen(false);
      setFeedback({ ok: true, text: `Regra "${res.data.name}" salva com sucesso.` });
    });
  }

  function handleToggleRule(rule: ReminderRule) {
    setFeedback(null);
    startTransition(async () => {
      const next = !rule.is_active;
      const res = await toggleReminderRuleAction(rule.id, next);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, is_active: next } : r)));
      setFeedback({ ok: true, text: next ? `Regra "${rule.name}" ativada.` : `Regra "${rule.name}" pausada.` });
    });
  }

  async function handleDeleteRule(rule: ReminderRule) {
    const ok = await confirmDialog({
      title: "Excluir regra de lembrete",
      description: `Deseja excluir a regra "${rule.name}"? Esta ação não pode ser desfeita.`,
      confirmLabel: "Excluir",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await deleteReminderRuleAction(rule.id);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setRules((prev) => prev.filter((r) => r.id !== rule.id));
      setFeedback({ ok: true, text: `Regra "${rule.name}" excluída.` });
    });
  }

  function updateStep(index: number, patch: Partial<ReminderStep>) {
    setSteps((prev) =>
      prev.map((s, idx) => {
        if (idx !== index) return s;
        const next = { ...s, ...patch };
        if (patch.hours_before !== undefined && !patch.key) {
          next.key = `${patch.hours_before}h`;
        }
        return next;
      }),
    );
  }

  function addStep() {
    if (steps.length >= 6) return;
    const nextHours = steps.some((s) => s.hours_before === 48) ? 1 : 48;
    setSteps((prev) => [
      ...prev,
      {
        key: `${nextHours}h_${prev.length + 1}`,
        label: `${nextHours} ${nextHours === 1 ? "hora" : "horas"} antes`,
        hours_before: nextHours,
        enabled: true,
        template:
          "Olá {{nome}}! Lembrando da nossa reunião *{{titulo}}* em {{data}} às {{hora}}.{{link_bloco}}",
      },
    ]);
  }

  function removeStep(index: number) {
    if (steps.length <= 1) return;
    setSteps((prev) => prev.filter((_, i) => i !== index));
    setPreviewStepIndex(0);
  }

  function addCustomTag() {
    const clean = customTagInput.trim();
    if (!clean) return;
    if (!selectedTags.includes(clean)) {
      setSelectedTags((prev) => [...prev, clean]);
    }
    setCustomTagInput("");
  }

  function toggleArrayValue<T extends string>(list: T[], val: T, setter: (v: T[]) => void) {
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  }

  const activePreviewStep = steps[previewStepIndex] ?? steps[0];
  const samplePreviewText = activePreviewStep
    ? renderReminderMessage(
        activePreviewStep.template,
        {
          contactName: "Mariana",
          title: "Reunião Comercial — Apresentação",
          startTimeIso: new Date(Date.now() + 24 * 3600_000).toISOString(),
          meetingUrl: "https://meet.google.com/abc-defg-hij",
          timezone: settings.timezone,
        },
        {
          appendFooter: settings.append_optout_footer && ruleAppendFooter,
          footerText: settings.optout_footer_text,
        },
      )
    : "";

  if (!loaded) {
    return (
      <div className="card p-6 text-xs text-zinc-500">
        Carregando configurações e regras de lembretes de agendamento...
      </div>
    );
  }

  return (
    <section className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
            <BellRing className="h-5 w-5 text-brand-600" />
            Lembretes Automáticos de Agendamento
          </h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-zinc-500">
            Fonte única de configuração para lembretes de reuniões (ex.: 24h antes e 2h antes). Defina o texto,
            limites anti-repetição, horário de silêncio, regra de saída (opt-out) e filtros por funil ou categoria de cliente.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/app/calendar" className="btn-secondary text-xs">
            <Calendar className="h-3.5 w-3.5" />
            Abrir Agenda &amp; Horários
          </Link>
          {canEdit && (
            <button type="button" onClick={() => openNewRule(rules.length === 0)} className="btn-primary text-xs">
              <Plus className="h-3.5 w-3.5" />
              Nova regra de lembrete
            </button>
          )}
        </div>
      </div>

      {!schemaReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <p className="font-semibold flex items-center gap-1.5">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            Migration 0052 pendente no banco de dados
          </p>
          <p className="mt-1 text-amber-800">
            Aplique <code className="rounded bg-amber-100 px-1 py-0.5">supabase/migrations/0052_appointment_reminders_and_native_calendar.sql</code>{" "}
            para ativar a persistência das regras personalizadas e do histórico de disparos. Enquanto isso, a trava anti-duplicidade 24h/2h já está ativa no worker.
          </p>
        </div>
      )}

      <Feedback message={feedback} onClose={() => setFeedback(null)} />

      {/* 1. Chave Mestra Global & Salvaguardas */}
      <div className="card space-y-5 p-5">
        <div className="flex flex-col gap-3 border-b border-zinc-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                settings.enabled ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-500"
              }`}
            >
              {settings.enabled ? <ShieldCheck className="h-5 w-5" /> : <Power className="h-5 w-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-zinc-900">Chave Geral de Lembretes (Toda a Aplicação)</h3>
                <Badge color={settings.enabled ? "success" : "neutral"}>
                  {settings.enabled ? "Ativo" : "Pausado globalmente"}
                </Badge>
              </div>
              <p className="mt-0.5 text-xs text-zinc-500">
                Liga ou desliga todos os disparos de lembrete de reunião sem afetar a criação de eventos na agenda.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!canEdit || pending}
            onClick={handleToggleGlobalMaster}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition disabled:opacity-50 ${
              settings.enabled
                ? "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                : "bg-emerald-600 text-white hover:bg-emerald-700"
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            {settings.enabled ? "Desativar lembretes globalmente" : "Ativar lembretes globalmente"}
          </button>
        </div>

        {/* Limites Globais, Horário de Silêncio e Opt-out */}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="label text-xs">Máximo de lembretes por reunião</label>
            <input
              type="number"
              min={1}
              max={10}
              disabled={!canEdit}
              value={settings.max_reminders_per_appointment}
              onChange={(e) =>
                setSettings((s) => ({ ...s, max_reminders_per_appointment: Math.max(1, Number(e.target.value) || 2) }))
              }
              className="input mt-1 w-full text-xs"
            />
            <p className="mt-1 text-[11px] text-zinc-500">Trava dura por agendamento (padrão: 2).</p>
          </div>

          <div>
            <label className="label text-xs">Intervalo mínimo por contato (min)</label>
            <input
              type="number"
              min={0}
              max={10080}
              disabled={!canEdit}
              value={settings.min_interval_minutes_per_contact}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  min_interval_minutes_per_contact: Math.max(0, Number(e.target.value) || 0),
                }))
              }
              className="input mt-1 w-full text-xs"
            />
            <p className="mt-1 text-[11px] text-zinc-500">Evita rajada seguida ao mesmo cliente.</p>
          </div>

          <div>
            <label className="label flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={settings.quiet_hours_enabled}
                onChange={(e) => setSettings((s) => ({ ...s, quiet_hours_enabled: e.target.checked }))}
              />
              Horário de silêncio (não enviar)
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="time"
                disabled={!canEdit || !settings.quiet_hours_enabled}
                value={settings.quiet_start}
                onChange={(e) => setSettings((s) => ({ ...s, quiet_start: e.target.value }))}
                className="input w-full text-xs"
              />
              <span className="text-xs text-zinc-400">até</span>
              <input
                type="time"
                disabled={!canEdit || !settings.quiet_hours_enabled}
                value={settings.quiet_end}
                onChange={(e) => setSettings((s) => ({ ...s, quiet_end: e.target.value }))}
                className="input w-full text-xs"
              />
            </div>
            <p className="mt-1 text-[11px] text-zinc-500">Ex.: 21:00 às 08:00 (Horário de Brasília).</p>
          </div>

          <div className="space-y-2">
            <label className="label text-xs">Regra de Saída (Opt-out LGPD)</label>
            <label className="flex items-start gap-2 text-xs text-zinc-700">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={settings.respect_optout}
                onChange={(e) => setSettings((s) => ({ ...s, respect_optout: e.target.checked }))}
                className="mt-0.5"
              />
              <span>Nunca enviar se o cliente pediu para sair (SAIR / PARAR / opt-out)</span>
            </label>
            <label className="flex items-start gap-2 text-xs text-zinc-700">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={settings.append_optout_footer}
                onChange={(e) => setSettings((s) => ({ ...s, append_optout_footer: e.target.checked }))}
                className="mt-0.5"
              />
              <span>Incluir aviso de saída no rodapé</span>
            </label>
          </div>
        </div>

        {settings.append_optout_footer && (
          <div>
            <label className="label text-xs">Texto do rodapé de saída (Opt-out)</label>
            <input
              type="text"
              disabled={!canEdit}
              value={settings.optout_footer_text}
              onChange={(e) => setSettings((s) => ({ ...s, optout_footer_text: e.target.value }))}
              placeholder="Caso não queira mais receber lembretes, responda SAIR."
              className="input mt-1 w-full text-xs"
            />
          </div>
        )}

        {canEdit && (
          <div className="flex justify-end">
            <button
              type="button"
              disabled={pending}
              onClick={() => handleSaveSettings()}
              className="btn-primary text-xs"
            >
              <Save className="h-3.5 w-3.5" />
              Salvar proteções globais
            </button>
          </div>
        )}
      </div>

      {/* 2. Regras por Escopo (Sem sobreposição) */}
      <div className="card space-y-4 p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <Filter className="h-4 w-4 text-brand-600" />
              Regras de Lembrete ({rules.length})
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              Regra anti-duplicidade: se um agendamento combinar com mais de uma regra, apenas a mais específica
              (Etapa do Funil &gt; Categoria do Cliente &gt; Padrão Geral) é aplicada — nunca dispara repetido.
            </p>
          </div>
          {canEdit && rules.length === 0 && (
            <button type="button" onClick={() => openNewRule(true)} className="btn-secondary text-xs">
              <Sparkles className="h-3.5 w-3.5" />
              Criar regra padrão (24h e 2h)
            </button>
          )}
        </div>

        {rules.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50/70 p-6 text-center">
            <p className="text-xs font-medium text-zinc-700">
              Nenhuma regra personalizada criada ainda.
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Crie uma regra padrão para personalizar o texto, escolher os horários (24h e 2h antes) e filtrar por etapa do funil ou categoria de cliente.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
            {rules.map((r) => {
              const activeSteps = r.steps.filter((s) => s.enabled);
              const stageNames = (r.pipeline_stage_ids ?? [])
                .map((id) => pipelineStages.find((st) => st.id === id)?.name)
                .filter(Boolean);
              return (
                <div key={r.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-900">{r.name}</span>
                      <Badge color={r.is_active ? "success" : "neutral"}>{r.is_active ? "Ativa" : "Pausada"}</Badge>
                      <Badge color="info">{REMINDER_SCOPE_LABELS[r.scope_type]}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
                      <span className="inline-flex items-center gap-1 font-medium text-zinc-700">
                        <Clock className="h-3.5 w-3.5 text-brand-600" />
                        {activeSteps.map((s) => `${s.hours_before}h antes`).join(" → ") || "Sem passos ativos"}
                      </span>
                      <span className="text-zinc-300">•</span>
                      <span>Máx. {r.max_sends_per_appointment} envios/reunião</span>
                      {stageNames.length > 0 && (
                        <>
                          <span className="text-zinc-300">•</span>
                          <span>Etapas: {stageNames.join(", ")}</span>
                        </>
                      )}
                      {r.contact_tags.length > 0 && (
                        <>
                          <span className="text-zinc-300">•</span>
                          <span>Tags: {r.contact_tags.join(", ")}</span>
                        </>
                      )}
                      {r.contact_lead_statuses.length > 0 && (
                        <>
                          <span className="text-zinc-300">•</span>
                          <span>Status: {r.contact_lead_statuses.join(", ")}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {canEdit && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => openEditRule(r)}
                        className="btn-secondary px-2.5 py-1.5 text-xs"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Editar
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => handleToggleRule(r)}
                        className="btn-secondary px-2.5 py-1.5 text-xs"
                      >
                        <Power className="h-3.5 w-3.5" />
                        {r.is_active ? "Pausar" : "Ativar"}
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => void handleDeleteRule(r)}
                        className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                        title="Excluir regra"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal / Formulário de Criação/Edição de Regra */}
      {editingOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-zinc-200 bg-navy-900 px-6 py-4 text-white">
              <div>
                <h3 className="text-sm font-bold">
                  {editingId ? "Editar regra de lembrete de agendamento" : "Nova regra de lembrete de agendamento"}
                </h3>
                <p className="text-[11px] text-white/70">
                  Configure escopo (toda aplicação, etapa do funil ou categoria), momentos (ex.: 24h e 2h), texto e limites.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOpen(false)}
                className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="space-y-6 p-6">
              {/* Nome, Status e Escopo */}
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="label text-xs">Nome da regra *</label>
                  <input
                    type="text"
                    required
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    placeholder="Ex.: Lembrete Comercial (24h e 2h antes)"
                    className="input mt-1 w-full text-xs"
                  />
                </div>
                <div>
                  <label className="label text-xs">Status</label>
                  <select
                    value={ruleActive ? "active" : "paused"}
                    onChange={(e) => setRuleActive(e.target.value === "active")}
                    className="input mt-1 w-full text-xs"
                  >
                    <option value="active">Ativa</option>
                    <option value="paused">Pausada (rascunho)</option>
                  </select>
                </div>
              </div>

              {/* 1. Onde aplicar (Escopo) */}
              <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
                <p className="text-xs font-bold text-zinc-900">1. Para quem enviar (Escopo)</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(["all", "pipeline_stage", "contact_category"] as ReminderScopeType[]).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => setScopeType(sc)}
                      className={`rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                        scopeType === sc
                          ? "border-brand-600 bg-brand-50 font-semibold text-brand-900"
                          : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                      }`}
                    >
                      {REMINDER_SCOPE_LABELS[sc]}
                    </button>
                  ))}
                </div>

                {scopeType === "pipeline_stage" && (
                  <div className="space-y-2 pt-2">
                    <label className="label text-xs">Etapas do Funil que ativam este lembrete:</label>
                    {pipelineStages.length === 0 ? (
                      <p className="text-xs text-zinc-500">Nenhuma etapa de funil cadastrada no workspace.</p>
                    ) : (
                      <div className="grid max-h-40 gap-2 overflow-y-auto rounded-lg border border-zinc-200 bg-white p-3 sm:grid-cols-2">
                        {pipelineStages.map((st) => (
                          <label key={st.id} className="flex items-center gap-2 text-xs text-zinc-700">
                            <input
                              type="checkbox"
                              checked={selectedStages.includes(st.id)}
                              onChange={() => toggleArrayValue(selectedStages, st.id, setSelectedStages)}
                            />
                            <span className="truncate">
                              <strong>{st.name}</strong> <span className="text-zinc-400">({st.pipelineName})</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {scopeType === "contact_category" && (
                  <div className="space-y-3 pt-2">
                    <div>
                      <label className="label text-xs">Categorias / Tags do cliente</label>
                      <div className="mt-1 flex gap-2">
                        <input
                          type="text"
                          value={customTagInput}
                          onChange={(e) => setCustomTagInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addCustomTag();
                            }
                          }}
                          placeholder="Digite uma tag/categoria (ex.: cliente-vip, lojista) e clique em Adicionar"
                          className="input flex-1 text-xs"
                        />
                        <button type="button" onClick={addCustomTag} className="btn-secondary text-xs">
                          Adicionar
                        </button>
                      </div>
                      {availableTags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {availableTags.slice(0, 20).map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => toggleArrayValue(selectedTags, tag, setSelectedTags)}
                              className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                                selectedTags.includes(tag)
                                  ? "bg-brand-600 text-white"
                                  : "bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-100"
                              }`}
                            >
                              {tag}
                            </button>
                          ))}
                        </div>
                      )}
                      {selectedTags.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {selectedTags.map((tag) => (
                            <span
                              key={tag}
                              className="inline-flex items-center gap-1 rounded-full bg-navy-900 px-2.5 py-0.5 text-[11px] font-medium text-white"
                            >
                              {tag}
                              <button
                                type="button"
                                onClick={() => setSelectedTags((p) => p.filter((t) => t !== tag))}
                                className="hover:text-amber-300"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {availableLeadStatuses.length > 0 && (
                      <div>
                        <label className="label text-xs">Status do Lead/Cliente (opcional)</label>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {availableLeadStatuses.map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => toggleArrayValue(selectedLeadStatuses, st, setSelectedLeadStatuses)}
                              className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                                selectedLeadStatuses.includes(st)
                                  ? "bg-emerald-600 text-white"
                                  : "bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-100"
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-zinc-200/70">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-zinc-700">Setores (vazio = todos):</span>
                    {AREA_OPTIONS.map((a) => (
                      <label key={a.key} className="inline-flex items-center gap-1 text-zinc-600">
                        <input
                          type="checkbox"
                          checked={selectedAreas.includes(a.key)}
                          onChange={() => toggleArrayValue(selectedAreas, a.key, setSelectedAreas)}
                        />
                        {a.label}
                      </label>
                    ))}
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700">
                    <input
                      type="checkbox"
                      checked={excludeClosedDeals}
                      onChange={(e) => setExcludeClosedDeals(e.target.checked)}
                    />
                    Não enviar se o negócio já estiver Ganho ou Perdido
                  </label>
                </div>
              </div>

              {/* 2. Frequência, Passos e Mensagens */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-zinc-900">2. Quando e qual mensagem enviar</p>
                    <p className="text-[11px] text-zinc-500">
                      Padrão recomendado: 1 lembrete 24 horas antes e outro 2 horas antes.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={steps.length >= 6}
                    onClick={addStep}
                    className="btn-secondary text-xs disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Adicionar lembrete
                  </button>
                </div>

                <div className="space-y-3">
                  {steps.map((step, idx) => (
                    <div key={`${step.key}-${idx}`} className="rounded-xl border border-zinc-200 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                            <input
                              type="checkbox"
                              checked={step.enabled}
                              onChange={(e) => updateStep(idx, { enabled: e.target.checked })}
                            />
                            Lembrete #{idx + 1}
                          </label>
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="text-zinc-500">Enviar</span>
                            <input
                              type="number"
                              step="0.5"
                              min={0.5}
                              max={336}
                              value={step.hours_before}
                              onChange={(e) => {
                                const h = Math.max(0.5, Number(e.target.value) || 1);
                                updateStep(idx, {
                                  hours_before: h,
                                  label: `${h} ${h === 1 ? "hora" : "horas"} antes`,
                                });
                              }}
                              className="input w-20 py-1 text-xs"
                            />
                            <span className="text-zinc-500">horas antes da reunião</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewStepIndex(idx)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium ${
                              previewStepIndex === idx
                                ? "bg-brand-50 text-brand-700"
                                : "text-zinc-500 hover:bg-zinc-100"
                            }`}
                          >
                            <Eye className="h-3 w-3" />
                            Prévia
                          </button>
                          {steps.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeStep(idx)}
                              className="rounded-lg p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <textarea
                        rows={3}
                        required
                        value={step.template}
                        onChange={(e) => updateStep(idx, { template: e.target.value })}
                        className="input w-full text-xs leading-relaxed"
                      />

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-zinc-500">Variáveis:</span>
                        {REMINDER_TEMPLATE_VARIABLES.map((v) => (
                          <button
                            key={v.token}
                            type="button"
                            title={v.description}
                            onClick={() => updateStep(idx, { template: `${step.template} ${v.token}`.trim() })}
                            className="rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[10px] text-zinc-700 hover:bg-brand-50 hover:text-brand-700"
                          >
                            {v.token}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 3. Limites, Opt-out e Prévia */}
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-3 rounded-xl border border-zinc-200 p-4">
                  <p className="text-xs font-bold text-zinc-900">3. Limites &amp; Regra de Saída</p>
                  <div>
                    <label className="label text-xs">Limite máximo de envios por agendamento</label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={maxSends}
                      onChange={(e) => setMaxSends(Math.max(1, Number(e.target.value) || 2))}
                      className="input mt-1 w-28 text-xs"
                    />
                  </div>
                  <label className="flex items-start gap-2 text-xs text-zinc-700">
                    <input
                      type="checkbox"
                      checked={ruleRespectOptout}
                      onChange={(e) => setRuleRespectOptout(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>Parar imediatamente se o cliente/lead pedir para sair (SAIR, PARAR, opt-out)</span>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-zinc-700">
                    <input
                      type="checkbox"
                      checked={ruleAppendFooter}
                      onChange={(e) => setRuleAppendFooter(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>Adicionar rodapé automático informando como sair dos lembretes</span>
                  </label>
                </div>

                <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                    <Eye className="h-3.5 w-3.5" />
                    Prévia no WhatsApp (Lembrete #{previewStepIndex + 1})
                  </p>
                  <div className="whitespace-pre-wrap rounded-xl border border-emerald-200 bg-white p-3 text-xs leading-relaxed text-zinc-800 shadow-2xs">
                    {samplePreviewText}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-zinc-100 pt-4">
                <button type="button" onClick={() => setEditingOpen(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={pending} className="btn-primary text-xs">
                  <Save className="h-3.5 w-3.5" />
                  {pending ? "Salvando..." : "Salvar regra"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. Histórico de Disparos */}
      <div className="card space-y-3 p-5">
        <h3 className="text-sm font-bold text-zinc-900">Histórico recente de lembretes ({dispatches.length})</h3>
        {dispatches.length === 0 ? (
          <p className="text-xs text-zinc-500">Nenhum disparo registrado ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 text-[11px] uppercase text-zinc-500">
                <tr>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Passo</th>
                  <th className="py-2 pr-3">Contato / Reunião</th>
                  <th className="py-2 pr-3">Data</th>
                  <th className="py-2">Mensagem / Detalhe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {dispatches.map((d) => {
                  const badge = DISPATCH_BADGES[d.status] ?? { label: d.status, className: "bg-zinc-100 text-zinc-700" };
                  return (
                    <tr key={d.id} className="align-top">
                      <td className="py-2.5 pr-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-zinc-700">{d.step_key}</td>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-zinc-900">{d.contact_name || "Contato"}</div>
                        <div className="text-[11px] text-zinc-500">{d.appointment_title || d.appointment_id.slice(0, 8)}</div>
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap text-zinc-500">
                        {new Date(d.sent_at || d.created_at).toLocaleString("pt-BR", {
                          timeZone: "America/Sao_Paulo",
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </td>
                      <td className="py-2.5 max-w-md text-zinc-600">
                        <p className="line-clamp-2">{d.error || d.skip_reason || d.message_text || "—"}</p>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
