"use client";

import { useState, useTransition } from "react";
import {
  BarChart3,
  Bot,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  PlugZap,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Sparkles,
  Star,
  XCircle,
} from "lucide-react";
import { AI_PROVIDERS, AI_PROVIDER_MAP, type AiModelOption, type AiProviderId } from "@/lib/ai/providers";
import type { ProviderUsageTotals } from "@/lib/ai/usage";
import { formatBrl, formatTokens, formatUsd } from "@/lib/ai/pricing";
import { AiTokenUsageModal, type ActiveModelFilterOption } from "./AiTokenUsageModal";
import { Modal } from "@/components/ui/Modal";
import {
  type AiProviderState,
  fetchProviderModelsAction,
  saveAiProviderAction,
  setDefaultAiProviderAction,
  testAiProviderAction,
  toggleAiProviderEnabledAction,
} from "@/app/app/admin/ai-actions";

export function AdminAiProviders({
  initialProviders,
  migrationPending,
  usageByProvider,
  activeModels,
  currentMonth,
}: {
  initialProviders: AiProviderState[];
  migrationPending: boolean;
  usageByProvider: Record<string, ProviderUsageTotals>;
  activeModels: ActiveModelFilterOption[];
  currentMonth: string;
}) {
  const [providers, setProviders] = useState<AiProviderState[]>(initialProviders);
  const [isPending, startTransition] = useTransition();
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [usageModalTarget, setUsageModalTarget] = useState<{ provider: string; model: string } | null>(null);

  // Estado do modal de configuração guiada
  const [editingId, setEditingId] = useState<AiProviderId | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState("");
  const [customModel, setCustomModel] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const [isEnabled, setIsEnabled] = useState(true);
  const [isDefault, setIsDefault] = useState(false);

  const [testing, setTesting] = useState(false);
  const [liveModels, setLiveModels] = useState<AiModelOption[] | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    reply?: string;
    error?: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const activeDefault =
    providers.find((p) => p.isDefault && p.isEnabled && p.hasKey) ??
    providers.find((p) => p.isEnabled && p.hasKey) ??
    null;

  async function loadLiveModels(providerId: AiProviderId, keyOverride?: string, baseOverride?: string) {
    setLoadingModels(true);
    setModelsError(null);
    const res = await fetchProviderModelsAction({
      provider: providerId,
      apiKey: keyOverride,
      baseUrl: baseOverride,
    });
    setLoadingModels(false);
    if (!res.ok) {
      setModelsError(res.error);
      return;
    }
    if (res.models.length === 0) {
      setModelsError("Nenhum modelo compatível encontrado para esta chave.");
      return;
    }
    setLiveModels(res.models);
    setCustomModel(false);
    setModel((curr) => (res.models.some((m) => m.id === curr) ? curr : res.models[0].id));
  }

  function openConfig(p: AiProviderState) {
    const meta = AI_PROVIDER_MAP[p.provider];
    const inRecommended = meta.models.some((m) => m.id === p.model);
    setEditingId(p.provider);
    setApiKey("");
    setShowKey(false);
    setModel(p.model || meta.defaultModel);
    setCustomModel(!inRecommended);
    setBaseUrl(p.baseUrl || meta.defaultBaseUrl);
    setIsEnabled(p.hasKey ? p.isEnabled : true);
    setIsDefault(p.isDefault || (p.provider === "gemini" && !activeDefault));
    setLiveModels(null);
    setModelsError(null);
    setTestResult(null);
    setModalError(null);
    if (p.hasKey) {
      void loadLiveModels(p.provider, undefined, p.baseUrl || meta.defaultBaseUrl);
    }
  }

  async function handleTestConnection() {
    if (!editingId) return;
    setTesting(true);
    setTestResult(null);
    setModalError(null);
    const res = await testAiProviderAction({
      provider: editingId,
      apiKey: apiKey || undefined,
      model,
      baseUrl,
    });
    setTesting(false);
    setTestResult(res);
    if (res.ok) {
      setProviders((prev) =>
        prev.map((item) =>
          item.provider === editingId
            ? { ...item, status: "connected", lastError: null, lastValidatedAt: new Date().toISOString() }
            : item,
        ),
      );
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editingId) return;
    setSaving(true);
    setModalError(null);

    const res = await saveAiProviderAction({
      provider: editingId,
      apiKey: apiKey || undefined,
      model,
      baseUrl,
      isEnabled,
      isDefault,
      validateBeforeSave: true,
    });

    setSaving(false);
    if (!res.ok) {
      setModalError(res.error || "Não foi possível salvar a configuração.");
      return;
    }

    const meta = AI_PROVIDER_MAP[editingId];
    setProviders((prev) =>
      prev.map((item) => {
        if (item.provider === editingId) {
          return {
            ...item,
            model,
            baseUrl: baseUrl || meta.defaultBaseUrl,
            hasKey: item.hasKey || Boolean(apiKey.trim()),
            maskedKey: apiKey.trim()
              ? `${apiKey.trim().slice(0, 5)}••••${apiKey.trim().slice(-4)}`
              : item.maskedKey,
            isEnabled: isDefault ? true : isEnabled,
            isDefault,
            status: "connected",
            lastError: null,
            lastValidatedAt: new Date().toISOString(),
          };
        }
        return isDefault ? { ...item, isDefault: false } : item;
      }),
    );

    setBanner({
      type: "success",
      text: `${meta.name} (${model}) validado e salvo${isDefault ? " como padrão global" : ""}!`,
    });
    setEditingId(null);
  }

  function handleSetDefault(providerId: AiProviderId) {
    startTransition(async () => {
      const res = await setDefaultAiProviderAction(providerId);
      if (!res.ok) {
        setBanner({ type: "error", text: res.error || "Erro ao definir padrão." });
        return;
      }
      setProviders((prev) =>
        prev.map((p) => ({
          ...p,
          isDefault: p.provider === providerId,
          isEnabled: p.provider === providerId ? true : p.isEnabled,
        })),
      );
      setBanner({
        type: "success",
        text: `${AI_PROVIDER_MAP[providerId].name} definido como provedor padrão global.`,
      });
    });
  }

  function handleToggleEnabled(providerId: AiProviderId, next: boolean) {
    startTransition(async () => {
      const res = await toggleAiProviderEnabledAction(providerId, next);
      if (!res.ok) {
        setBanner({ type: "error", text: res.error || "Erro ao alterar disponibilidade." });
        return;
      }
      setProviders((prev) =>
        prev.map((p) =>
          p.provider === providerId
            ? { ...p, isEnabled: next, isDefault: next ? p.isDefault : false }
            : p,
        ),
      );
    });
  }

  const editingMeta = editingId ? AI_PROVIDER_MAP[editingId] : null;
  const editingCurrent = editingId ? providers.find((p) => p.provider === editingId) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-900">
            <Bot className="h-5 w-5 text-brand-600" />
            Provedores e Modelos de IA (Admin Global)
          </h2>
          <p className="text-xs text-zinc-500">
            Conecte, autentique, valide e disponibilize os modelos de IA para os agentes de atendimento. Padrão recomendado:{" "}
            <strong className="text-zinc-800">Google Gemini (gemini-3.5-flash-lite)</strong>.
          </p>
        </div>

        {activeDefault ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-800">
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
            Padrão Ativo: {activeDefault.displayName} ({activeDefault.model})
          </div>
        ) : (
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1.5 text-xs font-semibold text-amber-800">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
            Nenhum provedor conectado — configure o Gemini abaixo
          </div>
        )}
      </div>

      {migrationPending && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>Atenção:</strong> A tabela <code>ai_provider_configs</code> ainda não existe no Supabase. Aplique a migration{" "}
          <code>supabase/migrations/0007_ai_providers.sql</code> no SQL Editor antes de salvar as chaves.
        </div>
      )}

      {banner && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-medium ${
            banner.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="font-bold opacity-60 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {providers.map((p) => {
          const meta = AI_PROVIDER_MAP[p.provider];
          const isGemini = p.provider === "gemini";

          return (
            <div
              key={p.provider}
              className={`card flex flex-col justify-between p-5 transition ${
                p.isDefault && p.isEnabled
                  ? "border-brand-400 ring-1 ring-brand-200"
                  : isGemini && !activeDefault
                    ? "border-emerald-300"
                    : ""
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-bold text-zinc-900">{meta.name}</h3>
                      {isGemini && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">
                          Recomendado
                        </span>
                      )}
                      {p.isDefault && p.hasKey && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold text-brand-700 border border-brand-200">
                          <Star className="h-2.5 w-2.5 fill-current" /> Padrão
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-zinc-500 line-clamp-2">{meta.tagline}</p>
                  </div>
                </div>

                {/* Status */}
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {p.status === "connected" && p.hasKey ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700 border border-emerald-200">
                      <CheckCircle2 className="h-3 w-3" /> Conectado
                    </span>
                  ) : p.status === "error" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 font-semibold text-red-700 border border-red-200">
                      <XCircle className="h-3 w-3" /> Erro na validação
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-0.5 font-semibold text-zinc-600 border border-zinc-200">
                      Não configurado
                    </span>
                  )}

                  {p.hasKey && (
                    <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[10px] text-zinc-700">
                      {p.maskedKey}
                    </span>
                  )}
                </div>

                <div className="rounded-lg bg-zinc-50 px-3 py-2 text-xs border border-zinc-100 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500">Modelo:</span>
                    <span className="font-mono font-semibold text-zinc-800">{p.model}</span>
                  </div>
                  {usageByProvider[p.provider] && (
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-500">Consumo (In / Out):</span>
                      <span className="font-mono font-medium text-zinc-700">
                        {formatTokens(usageByProvider[p.provider].inputTokens)} / {formatTokens(usageByProvider[p.provider].outputTokens)} ·{" "}
                        <span className="text-emerald-700">{formatUsd(usageByProvider[p.provider].estimatedUsd)}</span>
                      </span>
                    </div>
                  )}
                  {p.lastValidatedAt && (
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Validado em:</span>
                      <span className="text-zinc-500">
                        {new Date(p.lastValidatedAt).toLocaleString("pt-BR", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  )}
                  {p.lastError && (
                    <p className="text-[11px] text-red-600 line-clamp-2 pt-0.5">{p.lastError}</p>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3">
                <button
                  type="button"
                  onClick={() => openConfig(p)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 transition"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  {p.hasKey ? "Gerenciar" : "Conectar"}
                </button>

                <button
                  type="button"
                  onClick={() => setUsageModalTarget({ provider: p.provider, model: p.model })}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 transition"
                  title="Ver consumo de entrada/saída e valor estimado de pagamento"
                >
                  <BarChart3 className="h-3.5 w-3.5 text-brand-600" /> Consumo
                </button>

                {p.hasKey && !p.isDefault && (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSetDefault(p.provider)}
                    className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100 transition disabled:opacity-50"
                  >
                    <Star className="h-3 w-3" /> Tornar padrão
                  </button>
                )}

                {p.hasKey && (
                  <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 text-xs text-zinc-600">
                    <input
                      type="checkbox"
                      checked={p.isEnabled}
                      disabled={isPending}
                      onChange={(e) => handleToggleEnabled(p.provider, e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-zinc-300 text-brand-600"
                    />
                    Ativo
                  </label>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal de Consumo e Custo Estimado por Provedor/Modelo */}
      <AiTokenUsageModal
        open={!!usageModalTarget}
        onClose={() => setUsageModalTarget(null)}
        initialProvider={usageModalTarget?.provider}
        initialModel={usageModalTarget?.model}
        activeModels={activeModels}
        currentMonth={currentMonth}
      />

      {/* Modal Guiado de Conexão do Provedor */}
      <Modal
        open={Boolean(editingId && editingMeta)}
        onClose={() => setEditingId(null)}
        title={editingMeta ? `Conectar ${editingMeta.name}` : "Conectar Provedor"}
        subtitle="Autenticação, seleção de modelo e validação em tempo real"
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setEditingId(null)} className="btn-secondary text-xs">
              Cancelar
            </button>
            <button type="submit" form="ai-provider-form" disabled={saving} className="btn-primary text-xs">
              {saving ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Validando e salvando...
                </>
              ) : (
                "Validar e Salvar"
              )}
            </button>
          </>
        }
      >
        {editingId && editingMeta && (
          <div className="space-y-3">
            {/* Passo 1: Ir até o provedor e gerar chave */}
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-700">
                  1. Obter chave de autenticação
                </span>
                <a
                  href={editingMeta.authUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-white px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50 transition"
                >
                  Abrir {editingMeta.name} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <ol className="list-decimal list-inside space-y-0.5 text-xs text-zinc-600">
                {editingMeta.authSteps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </div>

            <form id="ai-provider-form" onSubmit={handleSave} className="space-y-3">
              {/* Passo 2: Autenticação e Modelo */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    API Key {editingCurrent?.hasKey && "(deixe em branco para manter a chave atual)"}
                  </label>
                  <div className="relative">
                    <input
                      type={showKey ? "text" : "password"}
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder={
                        editingCurrent?.hasKey
                          ? `Atual: ${editingCurrent.maskedKey}`
                          : editingMeta.keyPlaceholder
                      }
                      className="input w-full pr-10 font-mono text-xs"
                      required={!editingCurrent?.hasKey}
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                    >
                      {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-zinc-700">
                      Modelo {liveModels ? `(${liveModels.length})` : ""}
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={loadingModels}
                        onClick={() => editingId && loadLiveModels(editingId, apiKey || undefined, baseUrl)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${loadingModels ? "animate-spin" : ""}`} />
                        {loadingModels ? "Buscando..." : "Buscar"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomModel((v) => !v)}
                        className="text-[11px] font-medium text-brand-600 hover:underline"
                      >
                        {customModel ? "Lista" : "Manual"}
                      </button>
                    </div>
                  </div>

                  {customModel ? (
                    <input
                      type="text"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder={editingMeta.defaultModel}
                      className="input w-full font-mono text-xs"
                      required
                    />
                  ) : (
                    <select
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      className="input w-full text-xs"
                    >
                      {(liveModels ?? editingMeta.models).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} ({m.id}){m.badge ? ` — ${m.badge}` : ""}
                        </option>
                      ))}
                    </select>
                  )}

                  {modelsError && (
                    <p className="mt-1 text-[11px] text-amber-700">{modelsError}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 mb-1">
                    Base URL (opcional)
                  </label>
                  <input
                    type="url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={editingMeta.defaultBaseUrl}
                    className="input w-full font-mono text-xs text-zinc-600"
                  />
                </div>
              </div>

              {/* Passos 3 e 4 lado a lado */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-zinc-200 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-700">
                      3. Validar Conexão
                    </span>
                    <button
                      type="button"
                      onClick={handleTestConnection}
                      disabled={testing}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
                    >
                      {testing ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Testando...
                        </>
                      ) : (
                        <>
                          <PlugZap className="h-3.5 w-3.5 text-emerald-600" /> Testar
                        </>
                      )}
                    </button>
                  </div>

                  {testResult && (
                    <div
                      className={`rounded-lg p-2 text-xs ${
                        testResult.ok
                          ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                          : "bg-red-50 text-red-800 border border-red-200"
                      }`}
                    >
                      {testResult.ok ? (
                        <span>
                          ✓ Validada em <strong>{testResult.latencyMs}ms</strong> · <code>{testResult.reply}</code>
                        </span>
                      ) : (
                        <div className="space-y-1">
                          <div>✗ {testResult.error}</div>
                          {editingId === "gemini" && /403|permission denied/i.test(testResult.error ?? "") && (
                            <div className="text-[11px] text-red-700">
                              Confirme se a <code>Generative Language API</code> está ativada nesta chave.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                  <span className="block text-[11px] font-bold uppercase tracking-wide text-zinc-700">
                    4. Disponibilização
                  </span>
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isEnabled || isDefault}
                      onChange={(e) => setIsEnabled(e.target.checked)}
                      className="h-4 w-4 rounded border-zinc-300 text-brand-600"
                    />
                    Disponibilizar este provedor
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-zinc-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isDefault}
                      onChange={(e) => {
                        setIsDefault(e.target.checked);
                        if (e.target.checked) setIsEnabled(true);
                      }}
                      className="h-4 w-4 rounded border-zinc-300 text-brand-600"
                    />
                    Definir como modelo padrão global
                  </label>
                </div>
              </div>

              {modalError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                  {modalError}
                </div>
              )}
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}
