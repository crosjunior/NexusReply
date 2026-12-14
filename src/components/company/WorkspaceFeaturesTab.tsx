"use client";

import { useEffect, useState, useTransition } from "react";
import { Lock, Save, Sparkles } from "lucide-react";
import {
  listWorkspacePipelinesForFeaturesAction,
  saveWorkspaceFeaturesAction,
  type FeaturePipelineOption,
} from "@/app/app/company/features-actions";
import {
  WORKSPACE_FEATURES,
  getFeatureConfig,
  isFeatureEnabled,
  type WorkspaceFeatureKey,
} from "@/lib/workspace/feature-keys";
import { AREA_META, SERVICE_AREAS, type ServiceArea } from "@/lib/crm/areas";
import { Badge } from "@/components/ui/page";
import { Feedback } from "@/components/ui/Modal";

export function WorkspaceFeaturesTab({
  initialSettings,
  canEdit,
  isAdmin,
}: {
  initialSettings: Record<string, unknown> | null | undefined;
  canEdit: boolean;
  isAdmin: boolean;
}) {
  const initialCfg = getFeatureConfig(initialSettings);
  const [features, setFeatures] = useState<Record<WorkspaceFeatureKey, boolean>>(() =>
    Object.fromEntries(
      WORKSPACE_FEATURES.map((f) => [f.key, isFeatureEnabled(initialSettings, f.key)]),
    ) as Record<WorkspaceFeatureKey, boolean>,
  );
  const [autoDealPipelineId, setAutoDealPipelineId] = useState<string>(
    initialCfg.auto_deal_pipeline_id ?? "",
  );
  const [autoDealAreas, setAutoDealAreas] = useState<ServiceArea[]>(() => {
    const valid = initialCfg.auto_deal_areas.filter(
      (a): a is ServiceArea => a === "commercial" || a === "relationship" || a === "public",
    );
    return valid.length > 0 ? valid : ["commercial"];
  });
  const [botPauseHours, setBotPauseHours] = useState<number>(initialCfg.bot_pause_hours);
  const [optoutKeywordsText, setOptoutKeywordsText] = useState<string>(
    initialCfg.optout_keywords.join(", "),
  );
  const [batchDelaySec, setBatchDelaySec] = useState<number>(initialCfg.message_batching_delay_sec);
  const [batchMaxSec, setBatchMaxSec] = useState<number>(initialCfg.message_batching_max_sec);
  const [transcriptionProvider, setTranscriptionProvider] = useState<"gemini" | "openai">(
    initialCfg.transcription_provider,
  );
  const [radarMinutes, setRadarMinutes] = useState<number>(initialCfg.no_reply_radar_minutes);
  const [radarMaxAlerts, setRadarMaxAlerts] = useState<number>(initialCfg.no_reply_radar_max_alerts);
  const [proactiveDryRun, setProactiveDryRun] = useState<boolean>(initialCfg.proactive_dry_run);
  const [proactiveAllowlist, setProactiveAllowlist] = useState<boolean>(initialCfg.proactive_enforce_allowlist);
  const [proactiveMaxPerHour, setProactiveMaxPerHour] = useState<number>(initialCfg.proactive_max_per_hour);
  const [proactiveQuietStart, setProactiveQuietStart] = useState<string>(initialCfg.proactive_quiet_start);
  const [proactiveQuietEnd, setProactiveQuietEnd] = useState<string>(initialCfg.proactive_quiet_end);
  const [pipelines, setPipelines] = useState<FeaturePipelineOption[]>([]);
  const [pipelinesLoaded, setPipelinesLoaded] = useState(false);
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const hasAnyAvailable = WORKSPACE_FEATURES.some((f) => f.available);
  const autoDealEnabled = Boolean(features.auto_deal_from_conversation);

  useEffect(() => {
    if (!autoDealEnabled || pipelinesLoaded) return;
    let active = true;
    listWorkspacePipelinesForFeaturesAction()
      .then((res) => {
        if (!active) return;
        if (res.ok && res.data) setPipelines(res.data);
        setPipelinesLoaded(true);
      })
      .catch(() => {
        if (active) setPipelinesLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [autoDealEnabled, pipelinesLoaded]);

  function toggleFeature(key: WorkspaceFeatureKey, available: boolean, adminOnly: boolean) {
    if (!available || !canEdit || (adminOnly && !isAdmin)) return;
    setFeatures((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function toggleAutoDealArea(area: ServiceArea) {
    if (!canEdit) return;
    setAutoDealAreas((prev) => {
      const has = prev.includes(area);
      if (has && prev.length === 1) return prev; // mantém ao menos 1 área
      return has ? prev.filter((a) => a !== area) : [...prev, area];
    });
  }

  function handleSave() {
    setFeedback(null);
    const availablePayload = Object.fromEntries(
      WORKSPACE_FEATURES.filter((f) => f.available && (!f.adminOnly || isAdmin)).map((f) => [
        f.key,
        Boolean(features[f.key]),
      ]),
    ) as Partial<Record<WorkspaceFeatureKey, boolean>>;

    const parsedKeywords = optoutKeywordsText
      .split(/[,\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
      .slice(0, 30);

    const safePauseHours = Number.isFinite(botPauseHours)
      ? Math.min(720, Math.max(1, Math.round(botPauseHours)))
      : 12;
    const safeBatchDelay = Number.isFinite(batchDelaySec)
      ? Math.min(60, Math.max(1, Math.round(batchDelaySec)))
      : 8;
    const safeBatchMaxRaw = Number.isFinite(batchMaxSec)
      ? Math.min(300, Math.max(1, Math.round(batchMaxSec)))
      : 30;
    const safeBatchMax = Math.max(safeBatchDelay, safeBatchMaxRaw);
    const safeRadarMin = Number.isFinite(radarMinutes)
      ? Math.min(1440, Math.max(5, Math.round(radarMinutes)))
      : 30;
    const safeRadarMax = Number.isFinite(radarMaxAlerts)
      ? Math.min(10, Math.max(1, Math.round(radarMaxAlerts)))
      : 3;

    startTransition(async () => {
      const res = await saveWorkspaceFeaturesAction({
        features: availablePayload,
        feature_config: {
          auto_deal_pipeline_id: autoDealPipelineId || null,
          auto_deal_areas: autoDealAreas,
          bot_pause_hours: safePauseHours,
          ...(parsedKeywords.length > 0 ? { optout_keywords: parsedKeywords } : {}),
          message_batching_delay_sec: safeBatchDelay,
          message_batching_max_sec: safeBatchMax,
          transcription_provider: transcriptionProvider,
          no_reply_radar_minutes: safeRadarMin,
          no_reply_radar_max_alerts: safeRadarMax,
          proactive_dry_run: proactiveDryRun,
          proactive_enforce_allowlist: proactiveAllowlist,
          proactive_max_per_hour: Number.isFinite(proactiveMaxPerHour)
            ? Math.min(500, Math.max(1, Math.round(proactiveMaxPerHour)))
            : 30,
          proactive_quiet_start: /^\d{2}:\d{2}$/.test(proactiveQuietStart) ? proactiveQuietStart : "21:00",
          proactive_quiet_end: /^\d{2}:\d{2}$/.test(proactiveQuietEnd) ? proactiveQuietEnd : "08:00",
        },
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setFeedback({ ok: true, text: "Configurações de recursos da empresa salvas com sucesso." });
    });
  }

  return (
    <div className="space-y-4">
      <div className="card space-y-4 p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-zinc-900">
              <Sparkles className="h-4 w-4 text-brand-600" />
              Recursos e IA por Empresa
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Cada módulo nasce desligado por padrão e só afeta esta empresa quando ativado.
            </p>
          </div>
          {canEdit && hasAnyAvailable && (
            <button
              type="button"
              disabled={pending}
              onClick={handleSave}
              className="btn-primary text-xs"
            >
              <Save className="h-4 w-4" />
              {pending ? "Salvando..." : "Salvar recursos"}
            </button>
          )}
        </div>

        <Feedback message={feedback} onClose={() => setFeedback(null)} />

        {!canEdit && (
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
            Visualização somente leitura. Apenas usuários com permissão de administração da empresa podem alterar estes recursos.
          </div>
        )}

        <div className="divide-y divide-zinc-100">
          {WORKSPACE_FEATURES.map((f) => {
            const enabled = Boolean(features[f.key]);
            const lockedByRole = f.adminOnly && !isAdmin;
            const disabled = pending || !f.available || !canEdit || lockedByRole;

            return (
              <div key={f.key} className="space-y-3 py-4 first:pt-1 last:pb-1">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-900">{f.label}</span>
                      <Badge className="bg-zinc-100 text-zinc-600">{f.package}</Badge>
                      {!f.available ? (
                        <Badge className="bg-amber-50 text-amber-700">Em breve</Badge>
                      ) : enabled ? (
                        <Badge className="bg-emerald-50 text-emerald-700">Ativo</Badge>
                      ) : (
                        <Badge className="bg-zinc-100 text-zinc-500">Desligado</Badge>
                      )}
                      {f.adminOnly && (
                        <Badge className="bg-brand-50 text-brand-700">
                          <Lock className="h-3 w-3" /> Administrador
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500">{f.description}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={f.label}
                      disabled={disabled}
                      onClick={() => toggleFeature(f.key, f.available, f.adminOnly)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:opacity-50 ${
                        enabled
                          ? "border-brand-600 bg-brand-600"
                          : "border-zinc-300 bg-zinc-200"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition ${
                          enabled ? "translate-x-5" : "translate-x-1"
                        }`}
                      />
                    </button>
                    <span className="w-16 text-xs font-medium text-zinc-600">
                      {!f.available ? "Em breve" : enabled ? "Ligado" : "Desligado"}
                    </span>
                  </div>
                </div>

                {f.key === "auto_deal_from_conversation" && f.available && enabled && (
                  <div className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="auto-deal-pipeline"
                        className="block text-xs font-semibold text-zinc-700"
                      >
                        Funil de destino
                      </label>
                      <select
                        id="auto-deal-pipeline"
                        className="input mt-1 bg-white text-xs"
                        disabled={!canEdit || pending}
                        value={autoDealPipelineId}
                        onChange={(e) => setAutoDealPipelineId(e.target.value)}
                      >
                        <option value="">Funil padrão da empresa</option>
                        {pipelines.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}{p.is_default ? " (Padrão)" : ""}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Novos contatos vindos de conversa entram na primeira etapa deste funil.
                      </p>
                    </div>

                    <div>
                      <span className="block text-xs font-semibold text-zinc-700">
                        Áreas que geram card automático
                      </span>
                      <div className="mt-1.5 flex flex-wrap gap-3">
                        {SERVICE_AREAS.map((ak) => {
                          const checked = autoDealAreas.includes(ak);
                          return (
                            <label
                              key={ak}
                              className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-700"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!canEdit || pending}
                                onChange={() => toggleAutoDealArea(ak)}
                                className="rounded text-brand-600 focus:ring-brand-500"
                              />
                              <span>{AREA_META[ak].shortLabel}</span>
                            </label>
                          );
                        })}
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Padrão: somente área Comercial.
                      </p>
                    </div>
                  </div>
                )}

                {f.key === "bot_control_v2" && f.available && enabled && (
                  <div className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="bot-pause-hours"
                        className="block text-xs font-semibold text-zinc-700"
                      >
                        Horas de pausa automática ao atender pelo humano
                      </label>
                      <input
                        id="bot-pause-hours"
                        type="number"
                        min={1}
                        max={720}
                        className="input mt-1 bg-white text-xs"
                        disabled={!canEdit || pending}
                        value={botPauseHours}
                        onChange={(e) => setBotPauseHours(Number(e.target.value) || 12)}
                      />
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Após esse prazo sem resposta humana, o bot retoma o atendimento automaticamente (1 a 720 horas).
                      </p>
                    </div>
                    <div className="flex flex-col justify-center text-[11px] text-zinc-600">
                      <span className="font-semibold text-zinc-700">Comandos internos da equipe</span>
                      <p className="mt-1">
                        Envie <code>#off</code> no WhatsApp/Instagram ou na Inbox para pausar indefinidamente, ou{" "}
                        <code>#on</code> para reativar o bot na hora. Os comandos nunca são encaminhados como texto no painel.
                      </p>
                    </div>
                  </div>
                )}

                {f.key === "optout_lgpd" && f.available && enabled && (
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5">
                    <label
                      htmlFor="optout-keywords"
                      className="block text-xs font-semibold text-zinc-700"
                    >
                      Palavras-chave de descadastro LGPD (separadas por vírgula)
                    </label>
                    <input
                      id="optout-keywords"
                      type="text"
                      className="input mt-1 bg-white text-xs"
                      disabled={!canEdit || pending}
                      value={optoutKeywordsText}
                      onChange={(e) => setOptoutKeywordsText(e.target.value)}
                      placeholder="SAIR, PARAR, CANCELAR, NÃO QUERO MAIS RECEBER"
                    />
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Quando o contato enviar um comando correspondente, o sistema registra a revogação de consentimento, envia uma única confirmação e bloqueia disparos automáticos futuros.
                    </p>
                  </div>
                )}

                {f.key === "message_batching" && f.available && enabled && (
                  <div className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="batch-delay-sec"
                        className="block text-xs font-semibold text-zinc-700"
                      >
                        Janela de espera inicial (segundos)
                      </label>
                      <input
                        id="batch-delay-sec"
                        type="number"
                        min={1}
                        max={60}
                        className="input mt-1 bg-white text-xs"
                        disabled={!canEdit || pending}
                        value={batchDelaySec}
                        onChange={(e) => setBatchDelaySec(Number(e.target.value) || 8)}
                      />
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Tempo aguardado após a última mensagem antes de responder (padrão: 8s).
                      </p>
                    </div>
                    <div>
                      <label
                        htmlFor="batch-max-sec"
                        className="block text-xs font-semibold text-zinc-700"
                      >
                        Limite máximo de agrupamento (segundos)
                      </label>
                      <input
                        id="batch-max-sec"
                        type="number"
                        min={1}
                        max={300}
                        className="input mt-1 bg-white text-xs"
                        disabled={!canEdit || pending}
                        value={batchMaxSec}
                        onChange={(e) => setBatchMaxSec(Number(e.target.value) || 30)}
                      />
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Teto máximo mesmo se o contato continuar digitando em sequência (padrão: 30s).
                      </p>
                    </div>
                  </div>
                )}

                {f.key === "audio_transcription" && f.available && enabled && (
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5">
                    <label
                      htmlFor="transcription-provider"
                      className="block text-xs font-semibold text-zinc-700"
                    >
                      Provedor para transcrição de áudio
                    </label>
                    <select
                      id="transcription-provider"
                      className="input mt-1 bg-white text-xs sm:max-w-xs"
                      disabled={!canEdit || pending}
                      value={transcriptionProvider}
                      onChange={(e) =>
                        setTranscriptionProvider(e.target.value === "openai" ? "openai" : "gemini")
                      }
                    >
                      <option value="gemini">Google Gemini (padrão multimodal)</option>
                      <option value="openai">OpenAI Whisper</option>
                    </select>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Transcreve áudios recebidos antes de acionar a IA. Se o provedor escolhido não tiver chave configurada, usa o outro disponível como fallback.
                    </p>
                  </div>
                )}

                {f.key === "no_reply_radar" && f.available && enabled && (
                  <div className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50/80 p-3.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="radar-minutes"
                        className="block text-xs font-semibold text-zinc-700"
                      >
                        Prazo sem resposta (minutos úteis)
                      </label>
                      <input
                        id="radar-minutes"
                        type="number"
                        min={5}
                        max={1440}
                        className="input mt-1 bg-white text-xs"
                        disabled={!canEdit || pending}
                        value={radarMinutes}
                        onChange={(e) => setRadarMinutes(Number(e.target.value) || 30)}
                      />
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Notifica o executivo após este prazo e escala ao gestor no dobro (padrão: 30 min).
                      </p>
                    </div>
                    <div>
                      <label
                        htmlFor="radar-max-alerts"
                        className="block text-xs font-semibold text-zinc-700"
                      >
                        Limite máximo de alertas por conversa
                      </label>
                      <input
                        id="radar-max-alerts"
                        type="number"
                        min={1}
                        max={10}
                        className="input mt-1 bg-white text-xs"
                        disabled={!canEdit || pending}
                        value={radarMaxAlerts}
                        onChange={(e) => setRadarMaxAlerts(Number(e.target.value) || 3)}
                      />
                      <p className="mt-1 text-[11px] text-zinc-500">
                        Evita excesso de notificações enquanto a conversa aguarda retorno (padrão: 3).
                      </p>
                    </div>
                  </div>
                )}

                {f.key === "proactive_agents" && f.available && enabled && (
                  <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
                    <div className="flex flex-wrap gap-4">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-800">
                        <input
                          type="checkbox"
                          disabled={!canEdit || pending}
                          checked={proactiveDryRun}
                          onChange={(e) => setProactiveDryRun(e.target.checked)}
                        />
                        Modo simulação (dry-run) — registra sem enviar mensagens reais
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-800">
                        <input
                          type="checkbox"
                          disabled={!canEdit || pending}
                          checked={proactiveAllowlist}
                          onChange={(e) => setProactiveAllowlist(e.target.checked)}
                        />
                        Exigir lista de teste (allowlist)
                      </label>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <label htmlFor="proactive-max-hour" className="block text-xs font-semibold text-zinc-700">
                          Limite global / hora
                        </label>
                        <input
                          id="proactive-max-hour"
                          type="number"
                          min={1}
                          max={500}
                          className="input mt-1 bg-white text-xs"
                          disabled={!canEdit || pending}
                          value={proactiveMaxPerHour}
                          onChange={(e) => setProactiveMaxPerHour(Number(e.target.value) || 30)}
                        />
                      </div>
                      <div>
                        <label htmlFor="proactive-q-start" className="block text-xs font-semibold text-zinc-700">
                          Início do silêncio
                        </label>
                        <input
                          id="proactive-q-start"
                          type="time"
                          className="input mt-1 bg-white text-xs"
                          disabled={!canEdit || pending}
                          value={proactiveQuietStart}
                          onChange={(e) => setProactiveQuietStart(e.target.value)}
                        />
                      </div>
                      <div>
                        <label htmlFor="proactive-q-end" className="block text-xs font-semibold text-zinc-700">
                          Fim do silêncio
                        </label>
                        <input
                          id="proactive-q-end"
                          type="time"
                          className="input mt-1 bg-white text-xs"
                          disabled={!canEdit || pending}
                          value={proactiveQuietEnd}
                          onChange={(e) => setProactiveQuietEnd(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
