"use client";

import { useMemo, useState, useTransition } from "react";
import {
  aggregateFormQuestionResults,
  buildFranchiseExpansionTemplateFields,
} from "@/lib/forms/engine";
import { MetricTooltip } from "@/components/ui/MetricTooltip";
import type { CrmFormSubmissionRecord } from "@/lib/forms/types";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  Plus,
  Power,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { Badge, ComponentCard, PageHeader, StatCard } from "@/components/ui/page";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/lib/cms-v2/store";
import {
  CRM_MAPPING_OPTIONS,
  DELIVERY_MODE_LABELS,
  FIELD_TYPE_LABELS,
  type ChannelFormTriggerRecord,
  type FormConditionOperator,
  type FormDeliveryMode,
  type FormFieldDef,
  type FormFieldType,
  type FormPurpose,
  type FormSettings,
} from "@/lib/forms/types";
import type { FormWithMetrics } from "@/lib/forms/server";
import {
  deleteFormAction,
  duplicateFormAction,
  saveFormAction,
  toggleFormActiveAction,
} from "@/app/app/forms/actions";

function formatDuration(sec: number | null): string {
  if (sec === null || Number.isNaN(sec)) return "—";
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s`;
}

function emptyField(index: number): FormFieldDef {
  return {
    id: `f_${Date.now()}_${index}`,
    key: `campo_${index + 1}`,
    label: "",
    type: "short_text",
    placeholder: "",
    required: true,
    options: [],
    crm_mapping: "",
    conditional: null,
  };
}

export function FormsManagerClient({
  initialForms,
  triggers,
  workspaceId,
  canWrite,
  canDelete,
}: {
  initialForms: FormWithMetrics[];
  triggers: ChannelFormTriggerRecord[];
  workspaceId: string;
  activeSlug?: string | null;
  canWrite: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [deleteTarget, setDeleteTarget] = useState<FormWithMetrics | null>(null);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<{
    id: string | null;
    title: string;
    description: string;
    purpose: FormPurpose;
    is_active: boolean;
    fields: FormFieldDef[];
    settings: FormSettings;
  } | null>(null);
  const [analyticsFormId, setAnalyticsFormId] = useState<string | null>(null);
  const [subSearch, setSubSearch] = useState("");
  const [detailSubmission, setDetailSubmission] = useState<CrmFormSubmissionRecord | null>(null);

  const filteredForms = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return initialForms;
    return initialForms.filter(
      (item) =>
        item.form.title.toLowerCase().includes(q) ||
        item.form.slug.toLowerCase().includes(q) ||
        (item.form.description ?? "").toLowerCase().includes(q),
    );
  }, [initialForms, search]);

  const totals = useMemo(() => {
    let activeCount = 0;
    let totalSent = 0;
    let totalCompleted = 0;
    const durations: number[] = [];
    for (const item of initialForms) {
      if (item.form.is_active) activeCount += 1;
      totalSent += item.analytics.total_sent;
      totalCompleted += item.analytics.total_completed;
      if (item.analytics.avg_duration_seconds !== null) {
        durations.push(item.analytics.avg_duration_seconds);
      }
    }
    const conversion = totalSent > 0 ? Math.round((totalCompleted / totalSent) * 100) : 0;
    const avgDur =
      durations.length > 0
        ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
        : null;
    return { activeCount, totalSent, totalCompleted, conversion, avgDur };
  }, [initialForms]);

  const activeAnalyticsItem = analyticsFormId
    ? initialForms.find((f) => f.form.id === analyticsFormId) ?? null
    : null;

  function openFranchiseTemplate() {
    setEditing({
      id: null,
      title: "Confirmação de Reunião Comercial (Franquia & Expansão)",
      description:
        "Identifica marca própria, interesse em franquia, franqueado em expansão ou franqueadora com perguntas condicionais.",
      purpose: "meeting_confirmation",
      is_active: true,
      fields: buildFranchiseExpansionTemplateFields(),
      settings: {
        default_delivery_mode: "link",
        intro_message: "Por favor, confirme alguns dados rápidos para prepararmos sua reunião comercial:",
        success_message: "Obrigado! Sua reunião foi registrada com sucesso.",
        auto_route_meeting: true,
        send_confirmation_email: true,
        send_ics_invite: true,
        skip_known_fields: true,
      },
    });
  }

  function openNewForm() {
    setEditing({
      id: null,
      title: "",
      description: "",
      purpose: "custom",
      is_active: true,
      fields: [emptyField(0)],
      settings: {
        default_delivery_mode: "block",
        intro_message: "Ótimo! Por favor, responda rapidamente às perguntas abaixo:",
        success_message: "Obrigado! Suas respostas foram registradas com sucesso.",
        auto_route_meeting: false,
        send_confirmation_email: false,
        send_ics_invite: false,
        skip_known_fields: true,
      },
    });
  }

  function openEditForm(item: FormWithMetrics) {
    setEditing({
      id: item.form.id,
      title: item.form.title,
      description: item.form.description ?? "",
      purpose: item.form.purpose,
      is_active: item.form.is_active,
      fields: item.form.fields.map((f) => ({ ...f })),
      settings: { ...item.form.settings },
    });
  }

  function handleSaveForm() {
    if (!editing) return;
    startTransition(async () => {
      const res = await saveFormAction({
        id: editing.id,
        title: editing.title,
        description: editing.description,
        purpose: editing.purpose,
        is_active: editing.is_active,
        fields: editing.fields,
        settings: editing.settings,
      });
      if (!res.ok) {
        toast(res.error, "error");
        return;
      }
      toast(res.message || "Formulário salvo.", "ok");
      setEditing(null);
      router.refresh();
    });
  }

  function handleToggleActive(formId: string, nextActive: boolean) {
    startTransition(async () => {
      const res = await toggleFormActiveAction(formId, nextActive);
      if (!res.ok) toast(res.error, "error");
      else {
        toast(res.message || "Status atualizado.", "ok");
        router.refresh();
      }
    });
  }

  function handleDuplicate(formId: string) {
    startTransition(async () => {
      const res = await duplicateFormAction(formId);
      if (!res.ok) toast(res.error, "error");
      else {
        toast(res.message || "Formulário duplicado.", "ok");
        router.refresh();
      }
    });
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    const item = deleteTarget;
    startTransition(async () => {
      const res = await deleteFormAction(item.form.id);
      if (!res.ok) toast(res.error, "error");
      else {
        toast(res.message || "Formulário excluído.", "ok");
        if (analyticsFormId === item.form.id) setAnalyticsFormId(null);
        setDeleteTarget(null);
        router.refresh();
      }
    });
  }

  function copyPublicLink(slug: string) {
    const url = `${window.location.origin}/f/${slug}?workspace_id=${workspaceId}`;
    void navigator.clipboard.writeText(url);
    toast("Link público copiado!", "ok");
  }

  function exportCsv(item: FormWithMetrics) {
    const headers = [
      "Data",
      "Status",
      "Canal",
      "Modo",
      "Duração (s)",
      ...item.form.fields.map((f) => f.label),
    ];
    const rows = item.recent_submissions.map((s) => [
      new Date(s.created_at).toLocaleString("pt-BR"),
      s.status,
      s.channel,
      s.delivery_mode,
      s.duration_seconds ?? "",
      ...item.form.fields.map((f) => {
        const v = s.answers?.[f.key];
        if (v === undefined || v === null) return "";
        if (typeof v === "boolean") return v ? "Sim" : "Não";
        if (Array.isArray(v)) return v.join("; ");
        return String(v);
      }),
    ]);
    const csv = [headers, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${item.form.slug}-respostas.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function moveField(idx: number, dir: -1 | 1) {
    if (!editing) return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= editing.fields.length) return;
    const next = [...editing.fields];
    const [moved] = next.splice(idx, 1);
    next.splice(nextIdx, 0, moved);
    setEditing({ ...editing, fields: next });
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <PageHeader
        icon={ClipboardList}
        title="Gestão de Formulários Omnichannel"
        description="Crie formulários personalizados com lógica condicional, vincule aos canais (texto em bloco, passo a passo ou link) e acompanhe taxas de preenchimento."
        breadcrumb={[{ label: "IA e Automação" }, { label: "Formulários" }]}
        actions={
          canWrite ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={openFranchiseTemplate} className="btn-secondary text-xs">
                Template: Franquia & Expansão
              </button>
              <button type="button" onClick={openNewForm} className="btn-navy text-xs">
                <Plus className="h-4 w-4 text-cyan-electric" />
                Novo Formulário
              </button>
            </div>
          ) : undefined
        }
      />

      {/* KPIs Consolidados */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={ClipboardList}
          tone="navy"
          label="Formulários Ativos"
          value={totals.activeCount}
          hint={`${initialForms.length} total cadastrado(s)`}
        />
        <StatCard
          icon={Send}
          tone="sky"
          label="Total de Envios"
          value={totals.totalSent.toLocaleString("pt-BR")}
          hint={`${triggers.filter((t) => t.is_active).length} gatilho(s) ativo(s) em canais`}
        />
        <StatCard
          icon={CheckCircle2}
          tone="emerald"
          highlight
          label="Preenchidos"
          value={totals.totalCompleted.toLocaleString("pt-BR")}
          hint={`Taxa de conversão: ${totals.conversion}%`}
        />
        <StatCard
          icon={BarChart3}
          tone="brand"
          label="Tempo Médio"
          value={formatDuration(totals.avgDur)}
          hint="Entre envio e conclusão"
        />
      </div>

      {/* Busca + Lista de Formulários */}
      <ComponentCard
        title="Formulários Cadastrados"
        desc="Ative, edite, duplique, copie o link público ou visualize respostas e métricas de cada formulário."
        actions={
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar formulário..."
              className="h-9 w-full rounded-xl border border-gray-200 bg-white pl-9 pr-3 text-xs dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
            />
          </div>
        }
      >
        <div className="divide-y divide-gray-100 dark:divide-white/5">
          {filteredForms.length === 0 ? (
            <p className="py-8 text-center text-xs text-gray-500">
              Nenhum formulário encontrado.
            </p>
          ) : (
            filteredForms.map((item) => (
              <div
                key={item.form.id}
                className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-navy-900 dark:text-white">
                      {item.form.title}
                    </span>
                    <Badge color={item.form.is_active ? "success" : "neutral"} variant="light">
                      {item.form.is_active ? "Ativo" : "Inativo"}
                    </Badge>
                    {item.form.purpose === "meeting_confirmation" && (
                      <Badge color="cyan" variant="light">
                        Reunião + E-mail .ICS
                      </Badge>
                    )}
                    {item.active_triggers_count > 0 && (
                      <Badge color="info" variant="light">
                        {item.active_triggers_count} canal(is)
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {item.form.description || "Sem descrição"} · {item.form.fields.length} campo(s) ·{" "}
                    {DELIVERY_MODE_LABELS[item.form.settings.default_delivery_mode ?? "block"]}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-gray-600 dark:text-gray-300">
                    <span>{item.analytics.total_sent} envio(s)</span>
                    <span>{item.analytics.total_completed} preenchido(s)</span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {item.analytics.conversion_rate_pct}% conversão
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAnalyticsFormId(item.form.id)}
                    className="btn-secondary px-2.5 py-1.5 text-[11px]"
                    title="Ver respostas e indicadores"
                  >
                    <BarChart3 className="h-3.5 w-3.5" /> Respostas
                  </button>
                  <button
                    type="button"
                    onClick={() => copyPublicLink(item.form.slug)}
                    className="btn-secondary px-2.5 py-1.5 text-[11px]"
                    title="Copiar link público"
                  >
                    <Copy className="h-3.5 w-3.5" /> Link
                  </button>
                  <a
                    href={`/f/${item.form.slug}?workspace_id=${workspaceId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary px-2.5 py-1.5 text-[11px]"
                    title="Abrir formulário público"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  {canWrite && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditForm(item)}
                        className="btn-secondary px-2.5 py-1.5 text-[11px]"
                        title="Editar campos e regras"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Editar
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => handleToggleActive(item.form.id, !item.form.is_active)}
                        className="btn-secondary px-2.5 py-1.5 text-[11px]"
                        title={item.form.is_active ? "Desativar" : "Ativar"}
                      >
                        <Power className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => handleDuplicate(item.form.id)}
                        className="btn-secondary px-2.5 py-1.5 text-[11px]"
                        title="Duplicar formulário"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setDeleteTarget(item)}
                      className="rounded-xl border border-error-200 bg-error-50 px-2.5 py-1.5 text-[11px] font-semibold text-error-700 hover:bg-error-100 dark:border-error-500/30 dark:bg-error-500/10 dark:text-error-300"
                      title="Excluir formulário"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </ComponentCard>

      {/* Painel de Respostas & Indicadores */}
      {activeAnalyticsItem && (
        <ComponentCard
          title={`Indicadores & Respostas · ${activeAnalyticsItem.form.title}`}
          desc="Desempenho por canal, modo de envio, preenchimento por campo e histórico recente."
          actions={
            <div className="flex items-center gap-2">
              {canWrite && (
                <button
                  type="button"
                  onClick={openFranchiseTemplate}
                  className="btn-secondary px-3 py-1.5 text-[11px]"
                  title="Criar usando o template pronto de Franquia e Expansão"
                >
                  Template: Franquia & Expansão
                </button>
              )}
              <button
                type="button"
                onClick={() => exportCsv(activeAnalyticsItem)}
                className="btn-secondary px-3 py-1.5 text-[11px]"
              >
                <Download className="h-3.5 w-3.5" /> Exportar CSV
              </button>
              <button
                type="button"
                onClick={() => setAnalyticsFormId(null)}
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100"
                aria-label="Fechar indicadores"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          }
        >
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5 text-xs">
              <div className="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
                <div className="text-gray-500">Enviados</div>
                <div className="mt-1 text-lg font-bold text-navy-900 dark:text-white">
                  {activeAnalyticsItem.analytics.total_sent}
                </div>
              </div>
              <div className="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
                <div className="text-gray-500">Em andamento</div>
                <div className="mt-1 text-lg font-bold text-amber-600">
                  {activeAnalyticsItem.analytics.total_in_progress}
                </div>
              </div>
              <div className="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
                <div className="text-gray-500">Concluídos</div>
                <div className="mt-1 text-lg font-bold text-emerald-600">
                  {activeAnalyticsItem.analytics.total_completed}
                </div>
              </div>
              <div className="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
                <div className="text-gray-500">Abandonados</div>
                <div className="mt-1 text-lg font-bold text-error-600">
                  {activeAnalyticsItem.analytics.total_abandoned}
                </div>
              </div>
              <div className="rounded-xl border border-gray-200 p-3 dark:border-gray-800">
                <div className="text-gray-500">Conversão</div>
                <div className="mt-1 text-lg font-bold text-brand-600 dark:text-cyan-electric">
                  {activeAnalyticsItem.analytics.conversion_rate_pct}%
                </div>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
                <h4 className="mb-2.5 text-xs font-bold text-navy-900 dark:text-white">
                  Por Canal
                </h4>
                <div className="space-y-2 text-xs">
                  {Object.entries(activeAnalyticsItem.analytics.by_channel).length === 0 ? (
                    <p className="text-gray-400">Sem envios ainda.</p>
                  ) : (
                    Object.entries(activeAnalyticsItem.analytics.by_channel).map(([ch, st]) => (
                      <div key={ch} className="flex items-center justify-between">
                        <span className="font-medium capitalize text-gray-700 dark:text-gray-200">
                          {ch}
                        </span>
                        <span className="tabular-nums text-gray-500">
                          {st.completed}/{st.sent} preenchidos
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
                <h4 className="mb-2.5 text-xs font-bold text-navy-900 dark:text-white">
                  Por Modo de Entrega
                </h4>
                <div className="space-y-2 text-xs">
                  {Object.entries(activeAnalyticsItem.analytics.by_delivery_mode).length === 0 ? (
                    <p className="text-gray-400">Sem envios ainda.</p>
                  ) : (
                    Object.entries(activeAnalyticsItem.analytics.by_delivery_mode).map(([dm, st]) => (
                      <div key={dm} className="flex items-center justify-between">
                        <span className="font-medium text-gray-700 dark:text-gray-200">
                          {DELIVERY_MODE_LABELS[dm as FormDeliveryMode] ?? dm}
                        </span>
                        <span className="tabular-nums text-gray-500">
                          {st.completed}/{st.sent} preenchidos
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Distribuição percentual por pergunta (v2) */}
            {(() => {
              const dist = aggregateFormQuestionResults(
                activeAnalyticsItem.form.fields,
                activeAnalyticsItem.recent_submissions,
              );
              if (dist.length === 0) return null;
              return (
                <div className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-gray-800">
                  <h4 className="flex items-center gap-1.5 text-xs font-bold text-navy-900 dark:text-white">
                    Resultados por Pergunta (Respostas Concluídas)
                    <MetricTooltip
                      label="Distribuição por Pergunta"
                      description="Percentual de respostas em cada opção considerando apenas submissões concluídas."
                    />
                  </h4>
                  <div className="grid gap-4 md:grid-cols-2">
                    {dist.map((q) => (
                      <div key={q.fieldKey} className="space-y-2 rounded-lg bg-gray-50 p-3 dark:bg-charcoal-950">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-gray-800 dark:text-gray-200">{q.label}</span>
                          <span className="shrink-0 text-[10px] text-gray-500">{q.totalResponses} resp.</span>
                        </div>
                        {q.options.length === 0 ? (
                          <p className="text-[11px] text-gray-400">Sem respostas ainda.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {q.options.map((opt) => (
                              <div key={opt.option} className="space-y-0.5 text-[11px]">
                                <div className="flex justify-between gap-2">
                                  <span className="truncate text-gray-700 dark:text-gray-300">{opt.option}</span>
                                  <span className="shrink-0 tabular-nums font-semibold text-navy-900 dark:text-white">
                                    {opt.count} ({opt.pct}%)
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-charcoal-800">
                                  <div
                                    className="h-full rounded-full bg-brand-500"
                                    style={{ width: `${opt.pct}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-gray-600 dark:text-gray-300">
                Histórico de submissões · Versão atual:{" "}
                <span className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-charcoal-800">
                  v{activeAnalyticsItem.form.version ?? 1}
                </span>
              </div>
              <input
                type="text"
                value={subSearch}
                onChange={(e) => setSubSearch(e.target.value)}
                placeholder="Buscar nas respostas..."
                className="input max-w-xs text-xs"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-100 text-[11px] font-semibold uppercase text-gray-500 dark:border-white/10">
                    <th className="py-2 pr-3">Data</th>
                    <th className="px-2 py-2">Versão</th>
                    <th className="px-2 py-2">Status</th>
                    <th className="px-2 py-2">Canal</th>
                    <th className="px-2 py-2">Modo</th>
                    <th className="px-2 py-2">Resumo das Respostas</th>
                    <th className="px-2 py-2 text-right">Detalhes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-white/5">
                  {activeAnalyticsItem.recent_submissions.filter((sub) => {
                    if (!subSearch.trim()) return true;
                    return JSON.stringify(sub.answers ?? {}).toLowerCase().includes(subSearch.trim().toLowerCase());
                  }).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-gray-400">
                        Nenhuma resposta registrada ainda.
                      </td>
                    </tr>
                  ) : (
                    activeAnalyticsItem.recent_submissions
                      .filter((sub) => {
                        if (!subSearch.trim()) return true;
                        return JSON.stringify(sub.answers ?? {}).toLowerCase().includes(subSearch.trim().toLowerCase());
                      })
                      .map((sub) => (
                      <tr key={sub.id}>
                        <td className="py-2.5 pr-3 whitespace-nowrap text-gray-600 dark:text-gray-300">
                          {new Date(sub.created_at).toLocaleString("pt-BR")}
                        </td>
                        <td className="px-2 py-2.5 font-mono text-[11px] text-gray-500">
                          v{sub.form_version ?? activeAnalyticsItem.form.version ?? 1}
                        </td>
                        <td className="px-2 py-2.5">
                          <Badge
                            color={
                              sub.status === "completed"
                                ? "success"
                                : sub.status === "abandoned"
                                  ? "error"
                                  : "warning"
                            }
                            variant="light"
                          >
                            {sub.status}
                          </Badge>
                        </td>
                        <td className="px-2 py-2.5 capitalize">{sub.channel}</td>
                        <td className="px-2 py-2.5">{sub.delivery_mode}</td>
                        <td className="px-2 py-2.5 text-gray-700 dark:text-gray-200">
                          {Object.entries(sub.answers ?? {})
                            .slice(0, 4)
                            .map(([k, v]) => `${k}: ${typeof v === "boolean" ? (v ? "Sim" : "Não") : String(v)}`)
                            .join(" · ") || "—"}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setDetailSubmission(sub)}
                            className="text-[11px] font-semibold text-brand-600 hover:underline"
                          >
                            Ver detalhes
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {detailSubmission && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
                onClick={() => setDetailSubmission(null)}
              >
                <div
                  className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between border-b bg-navy-900 px-5 py-3.5 text-white">
                    <div>
                      <h4 className="text-sm font-bold">Resposta Individual</h4>
                      <p className="text-[11px] text-white/75">
                        {new Date(detailSubmission.created_at).toLocaleString("pt-BR")} · Versão v{detailSubmission.form_version ?? 1}
                      </p>
                    </div>
                    <button type="button" onClick={() => setDetailSubmission(null)} className="text-white/70 hover:text-white">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="max-h-[65vh] space-y-2.5 overflow-y-auto p-5 text-xs">
                    {Object.entries(detailSubmission.answers ?? {}).map(([key, value]) => {
                      const snapFields = Array.isArray(detailSubmission.fields_snapshot) && detailSubmission.fields_snapshot.length > 0
                        ? detailSubmission.fields_snapshot
                        : activeAnalyticsItem.form.fields;
                      const label = snapFields.find((f) => f.key === key)?.label ?? key;
                      return (
                        <div key={key} className="rounded-lg border border-gray-100 bg-gray-50 p-3">
                          <div className="text-[11px] font-semibold text-gray-500">{label}</div>
                          <div className="mt-0.5 font-medium text-navy-900">
                            {Array.isArray(value)
                              ? value.join(", ")
                              : typeof value === "boolean"
                                ? value ? "Sim" : "Não"
                                : String(value ?? "—")}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </ComponentCard>
      )}

      {/* Modal Construtor de Formulários (estilo Google Forms) */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-[2px]"
          onClick={() => setEditing(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-gray-800 dark:bg-charcoal-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 dark:border-gray-800">
              <div>
                <h3 className="text-base font-bold text-navy-900 dark:text-white">
                  {editing.id ? "Editar Formulário" : "Novo Formulário Personalizado"}
                </h3>
                <p className="text-xs text-gray-500">
                  Configure campos, tipos de resposta, lógica condicional e ações pós-envio.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6 text-xs">
              <div className="grid gap-3 md:grid-cols-3">
                <label className="space-y-1 md:col-span-2">
                  <span className="font-semibold">Título do Formulário *</span>
                  <input
                    type="text"
                    value={editing.title}
                    onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    placeholder="Ex.: Confirmação de Reunião Comercial"
                    className="input w-full"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold">Finalidade</span>
                  <select
                    value={editing.purpose}
                    onChange={(e) =>
                      setEditing({ ...editing, purpose: e.target.value as FormPurpose })
                    }
                    className="input w-full"
                  >
                    <option value="meeting_confirmation">Confirmação de Reunião</option>
                    <option value="qualification">Qualificação de Lead</option>
                    <option value="custom">Personalizado</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="font-semibold">Descrição</span>
                <input
                  type="text"
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  placeholder="Explique brevemente o objetivo deste formulário..."
                  className="input w-full"
                />
              </label>

              <div className="grid gap-3 md:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-semibold">Modo padrão de envio no canal</span>
                  <select
                    value={editing.settings.default_delivery_mode ?? "block"}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        settings: {
                          ...editing.settings,
                          default_delivery_mode: e.target.value as FormDeliveryMode,
                        },
                      })
                    }
                    className="input w-full"
                  >
                    {Object.entries(DELIVERY_MODE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-wrap items-center gap-4 pt-5">
                  <label className="inline-flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={editing.settings.skip_known_fields !== false}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          settings: { ...editing.settings, skip_known_fields: e.target.checked },
                        })
                      }
                    />
                    Pular dados já conhecidos
                  </label>
                  <label className="inline-flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={Boolean(editing.settings.send_confirmation_email)}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          settings: {
                            ...editing.settings,
                            send_confirmation_email: e.target.checked,
                            send_ics_invite: e.target.checked,
                          },
                        })
                      }
                    />
                    Enviar e-mail + convite .ICS
                  </label>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wide text-gray-500">
                    Campos ({editing.fields.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({
                        ...editing,
                        fields: [...editing.fields, emptyField(editing.fields.length)],
                      })
                    }
                    className="btn-secondary px-3 py-1.5 text-[11px]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Adicionar Campo
                  </button>
                </div>

                {editing.fields.map((field, idx) => (
                  <div
                    key={field.id}
                    className="space-y-2.5 rounded-xl border border-gray-200 bg-gray-50/60 p-3.5 dark:border-gray-700 dark:bg-white/[0.02]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-navy-900 dark:text-white">
                        #{idx + 1} · {field.label || "Nova pergunta"}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveField(idx, -1)}
                          className="rounded p-1 hover:bg-gray-200"
                          title="Mover para cima"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveField(idx, 1)}
                          className="rounded p-1 hover:bg-gray-200"
                          title="Mover para baixo"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={editing.fields.length <= 1}
                          onClick={() =>
                            setEditing({
                              ...editing,
                              fields: editing.fields.filter((_, i) => i !== idx),
                            })
                          }
                          className="rounded p-1 text-error-600 hover:bg-error-50 disabled:opacity-40"
                          title="Remover campo"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-2 md:grid-cols-4">
                      <input
                        type="text"
                        value={field.label}
                        onChange={(e) => {
                          const next = [...editing.fields];
                          next[idx] = { ...field, label: e.target.value };
                          setEditing({ ...editing, fields: next });
                        }}
                        placeholder="Pergunta / Rótulo *"
                        className="input md:col-span-2"
                      />
                      <select
                        value={field.type}
                        onChange={(e) => {
                          const next = [...editing.fields];
                          next[idx] = { ...field, type: e.target.value as FormFieldType };
                          setEditing({ ...editing, fields: next });
                        }}
                        className="input"
                      >
                        {Object.entries(FIELD_TYPE_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                      <select
                        value={field.crm_mapping ?? ""}
                        onChange={(e) => {
                          const next = [...editing.fields];
                          next[idx] = { ...field, crm_mapping: e.target.value };
                          setEditing({ ...editing, fields: next });
                        }}
                        className="input"
                      >
                        {CRM_MAPPING_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid gap-2 md:grid-cols-3">
                      <input
                        type="text"
                        value={field.placeholder ?? ""}
                        onChange={(e) => {
                          const next = [...editing.fields];
                          next[idx] = { ...field, placeholder: e.target.value };
                          setEditing({ ...editing, fields: next });
                        }}
                        placeholder="Texto de exemplo (placeholder)"
                        className="input"
                      />
                      <label className="inline-flex items-center gap-2 font-medium">
                        <input
                          type="checkbox"
                          checked={field.required}
                          onChange={(e) => {
                            const next = [...editing.fields];
                            next[idx] = { ...field, required: e.target.checked };
                            setEditing({ ...editing, fields: next });
                          }}
                        />
                        Obrigatório
                      </label>
                      {idx > 0 && (
                        <select
                          value={field.conditional?.depends_on_key ?? ""}
                          onChange={(e) => {
                            const next = [...editing.fields];
                            next[idx] = {
                              ...field,
                              conditional: e.target.value
                                ? {
                                    depends_on_key: e.target.value,
                                    operator: (field.conditional?.operator ?? "equals") as FormConditionOperator,
                                    value: field.conditional?.value ?? "true",
                                  }
                                : null,
                            };
                            setEditing({ ...editing, fields: next });
                          }}
                          className="input"
                        >
                          <option value="">Sempre visível (sem condição)</option>
                          {editing.fields.slice(0, idx).map((prev) => (
                            <option key={prev.id} value={prev.key}>
                              Exibir se &ldquo;{prev.label || prev.key}&rdquo; ={" "}
                              {field.conditional?.depends_on_key === prev.key
                                ? field.conditional.value ?? "true"
                                : "..."}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {(field.type === "single_choice" ||
                      field.type === "multi_choice" ||
                      field.type === "select" ||
                      field.type === "boolean") && (
                      <input
                        type="text"
                        value={(field.options ?? []).join(", ")}
                        onChange={(e) => {
                          const next = [...editing.fields];
                          next[idx] = {
                            ...field,
                            options: e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          };
                          setEditing({ ...editing, fields: next });
                        }}
                        placeholder="Opções separadas por vírgula (ex.: Opção 1, Opção 2)"
                        className="input w-full"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-gray-100 px-6 py-4 dark:border-gray-800">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="btn-secondary text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={handleSaveForm}
                className="btn-navy text-xs"
              >
                Salvar Formulário
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Excluir formulário"
        confirmLabel="Excluir"
        danger
        pending={pending}
        onConfirm={confirmDelete}
        onClose={() => setDeleteTarget(null)}
      >
        Deseja excluir <strong>{deleteTarget?.form.title}</strong>? O histórico de respostas enviadas será preservado.
      </ConfirmDialog>
    </div>
  );
}
