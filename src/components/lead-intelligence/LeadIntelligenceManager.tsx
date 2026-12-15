"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Gauge,
  History,
  Plus,
  RefreshCw,
  Rocket,
  Save,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
} from "lucide-react";
import {
  evaluateModel,
  publishModel,
  recalculateScores,
  rollbackModel,
  saveModelDraft,
} from "@/app/app/lead-intelligence/actions";
import {
  AVAILABLE_FEATURES,
  DEFAULT_RULES,
  DEFAULT_WEIGHTS,
  SENSITIVE_FIELDS,
  validateWeights,
  type Dimension,
  type RuleOp,
  type ScoringRule,
  type ScoringWeights,
} from "@/lib/crm/lead-scoring";
import { fmtDateTime } from "@/lib/crm/format";
import { Badge, EmptyState, StatCard } from "@/components/ui/page";
import { Feedback, Field } from "@/components/ui/Modal";

export interface ModelRow {
  id: string;
  name: string;
  version: number;
  status: "active" | "draft" | "archived";
  weights: ScoringWeights;
  rules: ScoringRule[];
  top_bucket_percent: number;
  conversion_definition: string | null;
  prohibited_fields: string[] | null;
  notes: string | null;
  published_at: string | null;
  created_at: string;
}

export interface RankedContactRow {
  id: string;
  company_name?: string | null;
  name: string | null;
  username: string | null;
  phone_number: string | null;
  email: string | null;
  channel: string;
  score: number | null;
  score_details: {
    propensity?: number;
    rank?: number;
    top?: boolean;
    confidence?: string;
    model_version?: number;
    scored_at?: string;
  } | null;
  last_interaction_at?: string | null;
  qualification_score?: number | null;
  qualification_summary?: string | null;
  reasons: { label: string; points: number; dimension: Dimension }[];
  recommended_action: string | null;
}

type ChannelFilter = "all" | "whatsapp" | "instagram" | "site" | "manual";

const CHANNEL_META: Record<Exclude<ChannelFilter, "all">, { label: string; cls: string }> = {
  whatsapp: { label: "WhatsApp", cls: "bg-emerald-50 text-emerald-700" },
  instagram: { label: "Instagram", cls: "bg-pink-50 text-pink-700" },
  site: { label: "Site", cls: "bg-sky-50 text-sky-700" },
  manual: { label: "Manual", cls: "bg-zinc-100 text-zinc-600" },
};

const CHANNEL_FILTERS: { id: ChannelFilter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "instagram", label: "Instagram" },
  { id: "site", label: "Site" },
  { id: "manual", label: "Manual" },
];

interface EvalComparison {
  candidate: {
    version: number;
    total: number;
    topCount: number;
    topConversion: number;
    restConversion: number;
    lift: number;
    avgPriority: number;
  };
  current: {
    version: number;
    total: number;
    topCount: number;
    topConversion: number;
    restConversion: number;
    lift: number;
    avgPriority: number;
  } | null;
}

const OP_LABELS: Record<RuleOp, string> = {
  eq: "igual a",
  neq: "diferente de",
  contains: "contém",
  exists: "preenchido",
  not_exists: "vazio",
  gt: "maior que",
  lt: "menor que",
  in: "está na lista (,)",
};

const DIM_LABELS: Record<Dimension, string> = {
  propensity: "Propensão",
  value: "Valor",
  urgency: "Urgência",
  fit: "Aderência (Fit)",
};

const STATUS_BADGE: Record<ModelRow["status"], { label: string; cls: string }> = {
  active: { label: "Em produção", cls: "bg-emerald-50 text-emerald-700" },
  draft: { label: "Candidata (rascunho)", cls: "bg-amber-50 text-amber-700" },
  archived: { label: "Arquivada", cls: "bg-zinc-100 text-zinc-600" },
};

const CONFIDENCE_CLS: Record<string, string> = {
  alta: "bg-emerald-50 text-emerald-700",
  "média": "bg-sky-50 text-sky-700",
  baixa: "bg-amber-50 text-amber-700",
  insuficiente: "bg-zinc-100 text-zinc-600",
};

export function LeadIntelligenceManager({
  models,
  leads,
  canEdit,
  canPublish,
}: {
  models: ModelRow[];
  leads: RankedContactRow[];
  canEdit: boolean;
  canPublish: boolean;
}) {
  const [tab, setTab] = useState<"ranking" | "model" | "versions">("ranking");
  const [pending, start] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [onlyTop, setOnlyTop] = useState(false);
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("all");

  const activeModel = models.find((m) => m.status === "active") ?? models[0];
  const draftModel = models.find((m) => m.status === "draft") ?? null;
  const seed = draftModel ?? activeModel;

  const [name, setName] = useState(seed ? `${seed.name.replace(/\s*\(v\d+\)$/, "")}` : "Modelo comercial");
  const [weights, setWeights] = useState<ScoringWeights>(seed?.weights ?? DEFAULT_WEIGHTS);
  const [rules, setRules] = useState<ScoringRule[]>(seed?.rules ?? DEFAULT_RULES);
  const [topPercent, setTopPercent] = useState<number>(seed?.top_bucket_percent ?? 10);
  const [convDef, setConvDef] = useState<string>(seed?.conversion_definition ?? "Negócio ganho em até 30 dias");
  const [prohibited, setProhibited] = useState<string>((seed?.prohibited_fields ?? []).join(", "));
  const [notes, setNotes] = useState<string>(seed?.notes ?? "");
  const [evalRes, setEvalRes] = useState<EvalComparison | null>(null);

  const weightErr = validateWeights(weights);
  const weightSum = (weights.propensity || 0) + (weights.value || 0) + (weights.urgency || 0) + (weights.fit || 0);

  const channelCounts = CHANNEL_FILTERS.reduce(
    (acc, opt) => {
      acc[opt.id] =
        opt.id === "all"
          ? leads.length
          : leads.filter((l) => (l.channel || "manual").toLowerCase() === opt.id).length;
      return acc;
    },
    {} as Record<ChannelFilter, number>,
  );

  const filteredLeads = leads.filter((l) => {
    const ch = (l.channel || "manual").toLowerCase();
    if (channelFilter !== "all" && ch !== channelFilter) return false;
    if (onlyTop && !l.score_details?.top) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return [l.name, l.username, l.phone_number, l.email, l.channel, l.recommended_action].some((v) =>
      (v ?? "").toLowerCase().includes(q),
    );
  });

  const hasUnscoredLeads = leads.some((l) => l.score === null);

  const topCount = leads.filter((l) => l.score_details?.top).length;
  const avgScore = leads.length ? Math.round(leads.reduce((s, l) => s + (l.score ?? 0), 0) / leads.length) : 0;

  function addRule() {
    setRules((prev) => [
      ...prev,
      {
        id: `r-${Date.now()}`,
        label: "Nova regra de pontuação",
        field: "messages_in",
        op: "gt",
        value: 3,
        points: 15,
        dimension: "propensity",
      },
    ]);
  }

  function updateRule(idx: number, patch: Partial<ScoringRule>) {
    setRules((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  function removeRule(idx: number) {
    setRules((prev) => prev.filter((_, i) => i !== idx));
  }

  function loadModelIntoEditor(m: ModelRow) {
    setName(m.name);
    setWeights(m.weights);
    setRules(m.rules);
    setTopPercent(m.top_bucket_percent);
    setConvDef(m.conversion_definition ?? "");
    setProhibited((m.prohibited_fields ?? []).join(", "));
    setNotes(m.notes ?? "");
    setEvalRes(null);
    setTab("model");
  }

  function handleRecalculate() {
    setFeedback(null);
    start(async () => {
      const res = await recalculateScores();
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      setFeedback({
        ok: true,
        text: `${res.data?.scored ?? 0} leads pontuados (${res.data?.top ?? 0} no grupo prioritário).`,
      });
    });
  }

  function handleSaveDraft() {
    setFeedback(null);
    start(async () => {
      const res = await saveModelDraft({
        name,
        weights,
        rules,
        top_bucket_percent: topPercent,
        conversion_definition: convDef,
        prohibited_fields: prohibited
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        notes,
      });
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      setFeedback({ ok: true, text: `Versão candidata v${res.data?.version} salva em rascunho. Avalie antes de publicar.` });
    });
  }

  function handleEvaluate(modelId: string) {
    setFeedback(null);
    start(async () => {
      const res = await evaluateModel(modelId);
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      if (res.data) setEvalRes(res.data);
    });
  }

  function handlePublish(modelId: string, version: number) {
    setFeedback(null);
    start(async () => {
      const res = await publishModel(modelId);
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      setFeedback({ ok: true, text: `Modelo v${version} publicado em produção.` });
    });
  }

  function handleRollback(modelId: string, version: number) {
    setFeedback(null);
    start(async () => {
      const res = await rollbackModel(modelId);
      if (!res.ok) return setFeedback({ ok: false, text: res.error });
      setFeedback({ ok: true, text: `Rollback executado: v${version} reativada em produção.` });
    });
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard
          icon={Gauge}
          label="Versão ativa"
          value={activeModel ? `v${activeModel.version}` : "—"}
          hint={activeModel ? activeModel.name : "Sem modelo publicado"}
          tone="brand"
        />
        <StatCard
          icon={Star}
          label={`Grupo prioritário (Top ${activeModel?.top_bucket_percent ?? 10}%)`}
          value={topCount}
          hint={`de ${leads.length} contatos avaliados`}
          tone="amber"
        />
        <StatCard
          icon={TrendingUp}
          label="Prioridade média"
          value={avgScore}
          hint="Escala explicável 0–100"
          tone="emerald"
        />
        <StatCard
          icon={History}
          label="Versões registradas"
          value={models.length}
          hint={draftModel ? `v${draftModel.version} em avaliação` : "Pronto para nova versão"}
          tone="sky"
        />
      </div>

      <Feedback message={feedback} onClose={() => setFeedback(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl border border-zinc-200 bg-white p-1">
          {[
            { id: "ranking" as const, label: `Ranking de Leads (${leads.length})`, icon: Sparkles },
            { id: "model" as const, label: "Pesos e Regras (Candidata)", icon: FlaskConical },
            { id: "versions" as const, label: `Versões e Governança (${models.length})`, icon: History },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tab === t.id ? "bg-brand-600 text-white" : "text-zinc-600 hover:bg-zinc-100"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {canEdit && (
          <button onClick={handleRecalculate} disabled={pending} className="btn-primary text-xs">
            <RefreshCw className={`h-4 w-4 ${pending ? "animate-spin" : ""}`} />
            Recalcular scores agora
          </button>
        )}
      </div>

      {tab === "ranking" && (
        <div className="space-y-4">
          {hasUnscoredLeads && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
              <span>
                Novas conversas passam a ser pontuadas automaticamente. Existem contatos históricos ainda pendentes de avaliação inicial.
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={handleRecalculate}
                  disabled={pending}
                  className="font-semibold text-amber-950 underline hover:no-underline"
                >
                  Recalcular scores agora
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            {CHANNEL_FILTERS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setChannelFilter(opt.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  channelFilter === opt.id
                    ? "bg-brand-600 text-white"
                    : "border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                }`}
              >
                {opt.label} ({channelCounts[opt.id] ?? 0})
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              className="input max-w-sm text-sm"
              placeholder="Buscar contato por nome, telefone, e-mail..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <label className="flex items-center gap-2 text-xs font-medium text-zinc-700">
              <input type="checkbox" checked={onlyTop} onChange={(e) => setOnlyTop(e.target.checked)} />
              Mostrar apenas grupo prioritário (Top {activeModel?.top_bucket_percent ?? 10}%)
            </label>
          </div>

          {filteredLeads.length === 0 ? (
            <EmptyState
              title="Nenhum lead pontuado encontrado"
              description="Clique em 'Recalcular scores agora' para aplicar o modelo ativo sobre sua base de contatos."
              action={
                canEdit ? (
                  <button onClick={handleRecalculate} disabled={pending} className="btn-primary text-xs">
                    <RefreshCw className="h-4 w-4" /> Calcular primeira fila prioritária
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-2.5">
              {filteredLeads.map((l, idx) => {
                const displayName = l.name || (l.username ? `@${l.username}` : l.phone_number) || "Contato";
                const rank = idx + 1;
                const prop = Math.round((l.score_details?.propensity ?? 0) * 100);
                const conf = l.score_details?.confidence ?? "baixa";
                const chKey = (l.channel || "manual").toLowerCase() as Exclude<ChannelFilter, "all">;
                const chMeta = CHANNEL_META[chKey] ?? { label: l.channel || "Manual", cls: "bg-zinc-100 text-zinc-600" };
                const contactDetails = [
                  [l.phone_number, l.email].filter(Boolean).join(" · ") || "Sem telefone/e-mail cadastrado",
                  l.last_interaction_at ? `Última interação: ${fmtDateTime(l.last_interaction_at)}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <div key={l.id} className="card p-4 transition hover:border-zinc-300">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-zinc-100 px-1.5 text-xs font-bold text-zinc-700">
                            #{rank}
                          </span>
                          <Link href={`/app/contacts/${l.id}`} className="text-sm font-bold text-zinc-900 hover:text-brand-700 hover:underline">
                            {displayName}
                          </Link>
                          {l.score_details?.top && (
                            <Badge className="bg-amber-50 text-amber-700">
                              <Star className="h-3 w-3 fill-amber-500 text-amber-500" /> Prioridade máxima
                            </Badge>
                          )}
                          <Badge className={CONFIDENCE_CLS[conf] ?? "bg-zinc-100 text-zinc-600"}>Confiança {conf}</Badge>
                          <Badge className={chMeta.cls}>{chMeta.label}</Badge>
                          {l.company_name && (
                            <Badge className="bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                              {l.company_name}
                            </Badge>
                          )}
                          {l.qualification_score != null && (
                            <Badge className="bg-indigo-50 text-indigo-700">
                              Qualificação IA: {l.qualification_score}/100
                            </Badge>
                          )}
                        </div>

                        <p className="text-xs text-zinc-500">{contactDetails}</p>

                        {l.reasons.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {l.reasons.slice(0, 5).map((r, i) => (
                              <span
                                key={i}
                                className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                  r.points >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
                                }`}
                              >
                                {r.label} ({r.points >= 0 ? `+${r.points}` : r.points})
                              </span>
                            ))}
                          </div>
                        )}

                        {l.recommended_action && (
                          <p className="text-xs font-medium text-brand-700">Próxima ação: {l.recommended_action}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-4 text-right">
                        <div>
                          <div className="text-[11px] text-zinc-500">Propensão</div>
                          <div className="text-sm font-bold text-zinc-800">{prop}%</div>
                        </div>
                        <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2">
                          <div className="text-[10px] font-medium uppercase text-zinc-500">Prioridade</div>
                          <div className="text-xl font-extrabold text-brand-700">{l.score ?? 0}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === "model" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <div className="card space-y-4 p-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-zinc-900">Configuração da versão candidata</h2>
                  <p className="text-xs text-zinc-500">
                    Alterações salvam uma versão candidata sem afetar o modelo em produção até você avaliar e publicar.
                  </p>
                </div>
                {draftModel && <Badge className="bg-amber-50 text-amber-700">Rascunho v{draftModel.version}</Badge>}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nome do modelo">
                  <input className="input text-sm" value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} />
                </Field>
                <Field label="Grupo prioritário (Top %)" hint="Leads destacados no topo da fila">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    className="input text-sm"
                    value={topPercent}
                    onChange={(e) => setTopPercent(Number(e.target.value) || 10)}
                    disabled={!canEdit}
                  />
                </Field>
              </div>

              <Field label="Definição de conversão (para backtest e comparação entre versões)">
                <input
                  className="input text-sm"
                  value={convDef}
                  onChange={(e) => setConvDef(e.target.value)}
                  disabled={!canEdit}
                  placeholder="Ex.: Negócio ganho ou reunião realizada em até 14 dias"
                />
              </Field>

              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-zinc-700">Pesos das 4 dimensões (devem somar 100%)</span>
                  <span className={`text-xs font-bold ${weightErr ? "text-red-600" : "text-emerald-700"}`}>
                    Soma: {weightSum}%
                  </span>
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  {(["propensity", "value", "urgency", "fit"] as Dimension[]).map((d) => (
                    <Field key={d} label={`${DIM_LABELS[d]} (%)`}>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        className="input bg-white text-sm"
                        value={weights[d]}
                        disabled={!canEdit}
                        onChange={(e) => setWeights((w) => ({ ...w, [d]: Number(e.target.value) || 0 }))}
                      />
                    </Field>
                  ))}
                </div>
                {weightErr && <p className="mt-2 text-xs text-red-600">{weightErr}</p>}
              </div>
            </div>

            <div className="card space-y-3 p-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-zinc-900">Regras explicáveis por empresa</h3>
                  <p className="text-xs text-zinc-500">Cada regra ativa soma ou subtrai pontos na dimensão escolhida e gera o motivo no CRM.</p>
                </div>
                {canEdit && (
                  <button onClick={addRule} className="btn-secondary text-xs">
                    <Plus className="h-3.5 w-3.5" /> Nova regra
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {rules.map((r, i) => (
                  <div key={r.id} className="grid gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 sm:grid-cols-12">
                    <input
                      className="input bg-white text-xs sm:col-span-4"
                      placeholder="Descrição explicável"
                      value={r.label}
                      disabled={!canEdit}
                      onChange={(e) => updateRule(i, { label: e.target.value })}
                    />
                    <select
                      className="input bg-white text-xs sm:col-span-3"
                      value={r.field}
                      disabled={!canEdit}
                      onChange={(e) => updateRule(i, { field: e.target.value })}
                    >
                      {AVAILABLE_FEATURES.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                    <select
                      className="input bg-white text-xs sm:col-span-2"
                      value={r.op}
                      disabled={!canEdit}
                      onChange={(e) => updateRule(i, { op: e.target.value as RuleOp })}
                    >
                      {(Object.keys(OP_LABELS) as RuleOp[]).map((op) => (
                        <option key={op} value={op}>
                          {OP_LABELS[op]}
                        </option>
                      ))}
                    </select>
                    <input
                      className="input bg-white text-xs sm:col-span-1"
                      placeholder="Valor"
                      disabled={!canEdit || r.op === "exists" || r.op === "not_exists"}
                      value={r.value ?? ""}
                      onChange={(e) => updateRule(i, { value: e.target.value })}
                    />
                    <select
                      className="input bg-white text-xs sm:col-span-1"
                      value={r.dimension}
                      disabled={!canEdit}
                      onChange={(e) => updateRule(i, { dimension: e.target.value as Dimension })}
                    >
                      {(Object.keys(DIM_LABELS) as Dimension[]).map((d) => (
                        <option key={d} value={d}>
                          {DIM_LABELS[d]}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1 sm:col-span-1">
                      <input
                        type="number"
                        className="input bg-white text-xs"
                        value={r.points}
                        disabled={!canEdit}
                        onChange={(e) => updateRule(i, { points: Number(e.target.value) || 0 })}
                      />
                      {canEdit && (
                        <button
                          onClick={() => removeRule(i)}
                          className="rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                          title="Remover regra"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="card space-y-3 p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <ShieldCheck className="h-4 w-4 text-emerald-600" /> Guardrails LGPD & Ética
              </div>
              <p className="text-xs text-zinc-500">
                Campos sensíveis padrão bloqueados automaticamente: {SENSITIVE_FIELDS.slice(0, 6).join(", ")}...
              </p>
              <Field label="Campos extras proibidos pela empresa (separados por vírgula)">
                <input
                  className="input text-xs"
                  value={prohibited}
                  disabled={!canEdit}
                  onChange={(e) => setProhibited(e.target.value)}
                  placeholder="Ex.: bairro, genero"
                />
              </Field>
              <Field label="Notas desta versão">
                <textarea
                  rows={3}
                  className="input text-xs"
                  value={notes}
                  disabled={!canEdit}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Motivo da calibração de pesos/regras..."
                />
              </Field>
              {canEdit && (
                <button onClick={handleSaveDraft} disabled={pending || !!weightErr} className="btn-primary w-full text-xs">
                  <Save className="h-4 w-4" /> Salvar como versão candidata
                </button>
              )}
            </div>

            {draftModel && (
              <div className="card space-y-3 p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-zinc-900">Avaliar & Publicar v{draftModel.version}</h3>
                  <Badge className="bg-amber-50 text-amber-700">Candidata</Badge>
                </div>
                <div className="flex flex-col gap-2">
                  <button
                    onClick={() => handleEvaluate(draftModel.id)}
                    disabled={pending}
                    className="btn-secondary w-full text-xs"
                  >
                    <FlaskConical className="h-4 w-4" /> Simular contra versão em produção
                  </button>
                  {canPublish && (
                    <button
                      onClick={() => handlePublish(draftModel.id, draftModel.version)}
                      disabled={pending}
                      className="btn-primary w-full text-xs"
                    >
                      <Rocket className="h-4 w-4" /> Promover v{draftModel.version} para produção
                    </button>
                  )}
                </div>

                {evalRes && (
                  <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs">
                    <div className="font-bold text-zinc-800">Comparação de Backtest ({evalRes.candidate.total} leads)</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-lg bg-white p-2">
                        <div className="text-[10px] font-semibold uppercase text-brand-700">
                          Candidata v{evalRes.candidate.version}
                        </div>
                        <div>Conv. Top: {evalRes.candidate.topConversion}%</div>
                        <div>Conv. Resto: {evalRes.candidate.restConversion}%</div>
                        <div className="font-bold">Lift: {evalRes.candidate.lift}x</div>
                      </div>
                      {evalRes.current ? (
                        <div className="rounded-lg bg-white p-2">
                          <div className="text-[10px] font-semibold uppercase text-zinc-600">
                            Vigente v{evalRes.current.version}
                          </div>
                          <div>Conv. Top: {evalRes.current.topConversion}%</div>
                          <div>Conv. Resto: {evalRes.current.restConversion}%</div>
                          <div className="font-bold">Lift: {evalRes.current.lift}x</div>
                        </div>
                      ) : (
                        <div className="flex items-center text-zinc-500">Sem versão anterior ativa.</div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "versions" && (
        <div className="space-y-3">
          {models.length === 0 ? (
            <EmptyState title="Nenhuma versão de modelo encontrada" />
          ) : (
            models.map((m) => {
              const badge = STATUS_BADGE[m.status];
              return (
                <div key={m.id} className="card flex flex-wrap items-center justify-between gap-4 p-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-zinc-900">
                        v{m.version} · {m.name}
                      </span>
                      <Badge className={badge.cls}>{badge.label}</Badge>
                      <Badge className="bg-zinc-100 text-zinc-600">Top {m.top_bucket_percent}%</Badge>
                    </div>
                    <p className="text-xs text-zinc-500">
                      Pesos: Propensão {m.weights.propensity}% · Valor {m.weights.value}% · Urgência {m.weights.urgency}% · Fit{" "}
                      {m.weights.fit}% · {m.rules?.length ?? 0} regras
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      Criada em {fmtDateTime(m.created_at)}
                      {m.published_at ? ` · Publicada em ${fmtDateTime(m.published_at)}` : ""}
                    </p>
                    {m.notes && <p className="text-xs text-zinc-600">{m.notes}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => loadModelIntoEditor(m)} className="btn-secondary text-xs">
                      Carregar no editor
                    </button>
                    <button onClick={() => handleEvaluate(m.id)} disabled={pending} className="btn-secondary text-xs">
                      <FlaskConical className="h-3.5 w-3.5" /> Avaliar
                    </button>
                    {canPublish && m.status === "draft" && (
                      <button onClick={() => handlePublish(m.id, m.version)} disabled={pending} className="btn-primary text-xs">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Publicar
                      </button>
                    )}
                    {canPublish && m.status === "archived" && (
                      <button onClick={() => handleRollback(m.id, m.version)} disabled={pending} className="btn-secondary text-xs">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> Rollback para v{m.version}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
