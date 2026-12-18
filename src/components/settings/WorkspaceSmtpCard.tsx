"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Lock,
  Mail,
  Save,
  Send,
  Server,
  ShieldCheck,
} from "lucide-react";

type ProviderKind = "workspace_smtp" | "resend" | "smtp" | "none";

interface PublicSmtpState {
  enabled: boolean;
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  has_password: boolean;
  smtp_from: string;
  smtp_secure: boolean;
  updated_at: string | null;
  active_provider: ProviderKind;
  env_resend_configured: boolean;
  env_smtp_configured: boolean;
}

const PROVIDER_BADGE: Record<
  ProviderKind,
  { label: string; className: string }
> = {
  workspace_smtp: {
    label: "SMTP da Empresa",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  resend: {
    label: "Resend (Global)",
    className: "bg-sky-50 text-sky-700 border-sky-200",
  },
  smtp: {
    label: "SMTP Global",
    className: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  none: {
    label: "Não configurado",
    className: "bg-amber-50 text-amber-800 border-amber-200",
  },
};

export function WorkspaceSmtpCard({
  compact = false,
}: {
  compact?: boolean;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [canEdit, setCanEdit] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState("587");
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPass, setSmtpPass] = useState("");
  const [hasPassword, setHasPassword] = useState(false);
  const [smtpFrom, setSmtpFrom] = useState("");
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [activeProvider, setActiveProvider] = useState<ProviderKind>("none");
  const [envResendConfigured, setEnvResendConfigured] = useState(false);
  const [envSmtpConfigured, setEnvSmtpConfigured] = useState(false);

  const [saveFeedback, setSaveFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const [testEmail, setTestEmail] = useState("");
  const [testFeedback, setTestFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  function applyConfig(cfg: PublicSmtpState) {
    setEnabled(cfg.enabled);
    setSmtpHost(cfg.smtp_host || "");
    setSmtpPort(String(cfg.smtp_port || 587));
    setSmtpUser(cfg.smtp_user || "");
    setHasPassword(cfg.has_password);
    setSmtpPass("");
    setSmtpFrom(cfg.smtp_from || "");
    setSmtpSecure(cfg.smtp_secure);
    setActiveProvider(cfg.active_provider);
    setEnvResendConfigured(cfg.env_resend_configured);
    setEnvSmtpConfigured(cfg.env_smtp_configured);
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await fetch("/api/workspace/email-settings", {
          cache: "no-store",
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          config?: PublicSmtpState;
          canEdit?: boolean;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok || !data.config) {
          setLoadError(data.error || "Não foi possível carregar as configurações de SMTP.");
        } else {
          applyConfig(data.config);
          setCanEdit(data.canEdit !== false);
        }
      } catch {
        if (!cancelled) {
          setLoadError("Erro de rede ao carregar configurações de e-mail.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaveFeedback(null);
    setSaving(true);
    try {
      const res = await fetch("/api/workspace/email-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled,
          smtp_host: smtpHost.trim(),
          smtp_port: Number(smtpPort) || 587,
          smtp_user: smtpUser.trim(),
          smtp_pass: smtpPass.trim() ? smtpPass : undefined,
          smtp_from: smtpFrom.trim(),
          smtp_secure: smtpSecure,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        config?: PublicSmtpState;
        error?: string;
      };
      if (!res.ok || !data.config) {
        setSaveFeedback({
          ok: false,
          text: data.error || "Falha ao salvar configuração SMTP.",
        });
      } else {
        applyConfig(data.config);
        setSaveFeedback({
          ok: true,
          text: data.config.enabled
            ? "SMTP da empresa salvo e ativado com sucesso."
            : "Configurações salvas (SMTP da empresa desativado).",
        });
      }
    } catch {
      setSaveFeedback({ ok: false, text: "Erro de rede ao salvar SMTP." });
    } finally {
      setSaving(false);
    }
  }

  async function handleSendTest() {
    setTestFeedback(null);
    const to = testEmail.trim();
    if (!to || !to.includes("@")) {
      setTestFeedback({
        ok: false,
        text: "Informe um e-mail válido para enviar o teste.",
      });
      return;
    }
    setTesting(true);
    try {
      const res = await fetch("/api/workspace/email-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", to }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sent?: boolean;
        provider?: ProviderKind;
        error?: string;
      };
      if (!res.ok || !data.sent) {
        setTestFeedback({
          ok: false,
          text: data.error || "Falha ao disparar e-mail de teste.",
        });
      } else {
        const provLabel = data.provider
          ? PROVIDER_BADGE[data.provider].label
          : "Provedor ativo";
        setTestFeedback({
          ok: true,
          text: `E-mail de teste enviado para ${to} via ${provLabel}.`,
        });
      }
    } catch {
      setTestFeedback({ ok: false, text: "Erro de rede ao enviar teste." });
    } finally {
      setTesting(false);
    }
  }

  const badge = PROVIDER_BADGE[activeProvider];

  return (
    <div className={compact ? "space-y-4 pt-4 border-t border-zinc-200" : "space-y-4"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-zinc-900 flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
              <Server className="h-4 w-4" />
            </span>
            E-mail Corporativo / SMTP da Empresa
          </h2>
          <p className="mt-1 text-xs text-zinc-500">
            Configure o servidor SMTP próprio desta empresa para disparar convites de reunião (.ics), links de aprovação de acesso e formulários com seu domínio. A senha é armazenada criptografada (AES-256-GCM).
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${badge.className}`}
        >
          <Mail className="h-3.5 w-3.5" />
          Provedor ativo: {badge.label}
        </span>
      </div>

      {loading ? (
        <div className="card p-6 flex items-center gap-2 text-xs text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
          Carregando configurações de e-mail da empresa...
        </div>
      ) : loadError ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {loadError}
        </div>
      ) : (
        <div className="space-y-4">
          <form onSubmit={handleSave} className="card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 px-4 py-3">
              <div>
                <div className="text-sm font-semibold text-zinc-900">
                  Ativar SMTP da Empresa
                </div>
                <p className="text-xs text-zinc-500">
                  Quando ativo, tem prioridade máxima sobre o provedor global da plataforma.
                  {!enabled && (envResendConfigured || envSmtpConfigured)
                    ? ` Fallback global disponível (${envResendConfigured ? "Resend" : "SMTP Global"}).`
                    : ""}
                </p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enabled}
                  disabled={!canEdit || saving}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                />
                <span className="text-xs font-semibold text-zinc-700">
                  {enabled ? "Ativo" : "Desativado"}
                </span>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-medium text-zinc-700">
                  Servidor SMTP (SMTP_HOST)
                </label>
                <input
                  type="text"
                  value={smtpHost}
                  disabled={!canEdit || saving}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  placeholder="Ex: smtp.gmail.com, smtp.office365.com ou mail.suaempresa.com.br"
                  className="input w-full text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-700">
                  Porta (SMTP_PORT)
                </label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={smtpPort}
                  disabled={!canEdit || saving}
                  onChange={(e) => {
                    setSmtpPort(e.target.value);
                    if (e.target.value === "465") setSmtpSecure(true);
                  }}
                  placeholder="587"
                  className="input w-full text-sm"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-700">
                  Usuário SMTP (SMTP_USER)
                </label>
                <input
                  type="text"
                  value={smtpUser}
                  disabled={!canEdit || saving}
                  onChange={(e) => setSmtpUser(e.target.value)}
                  placeholder="Ex: agenda@suaempresa.com.br"
                  className="input w-full text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                  <Lock className="h-3 w-3 text-zinc-400" />
                  Senha / App Password (SMTP_PASS)
                  {hasPassword && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                      Salva
                    </span>
                  )}
                </label>
                <input
                  type="password"
                  value={smtpPass}
                  disabled={!canEdit || saving}
                  onChange={(e) => setSmtpPass(e.target.value)}
                  placeholder={hasPassword ? "Manter senha atual" : "Digite a senha SMTP"}
                  autoComplete="new-password"
                  className="input w-full text-sm"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 items-end">
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-medium text-zinc-700">
                  Remetente padrão (SMTP_FROM)
                </label>
                <input
                  type="text"
                  value={smtpFrom}
                  disabled={!canEdit || saving}
                  onChange={(e) => setSmtpFrom(e.target.value)}
                  placeholder="Ex: Comercial <comercial@suaempresa.com.br> ou comercial@suaempresa.com.br"
                  className="input w-full text-sm"
                />
              </div>
              <div className="flex items-center h-10">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none text-xs font-medium text-zinc-700">
                  <input
                    type="checkbox"
                    checked={smtpSecure}
                    disabled={!canEdit || saving}
                    onChange={(e) => setSmtpSecure(e.target.checked)}
                    className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                  />
                  TLS/SSL direto (porta 465)
                </label>
              </div>
            </div>

            {saveFeedback && (
              <div
                className={`rounded-lg px-3 py-2 text-xs flex items-center gap-2 ${
                  saveFeedback.ok
                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                    : "bg-red-50 text-red-800 border border-red-200"
                }`}
              >
                {saveFeedback.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{saveFeedback.text}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-zinc-400 flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Prioridade: SMTP da Empresa → Resend Global → SMTP Global
              </span>
              {canEdit && (
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-primary text-xs"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Salvar configuração SMTP
                </button>
              )}
            </div>
          </form>

          {/* Envio de e-mail de teste */}
          <div className="card p-5 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">
                Enviar e-mail de teste
              </h3>
              <p className="text-xs text-zinc-500">
                Valide o disparo imediato usando o provedor ativo acima ({badge.label}).
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={testEmail}
                disabled={!canEdit || testing}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="Ex: seuemail@empresa.com.br"
                className="input flex-1 text-sm"
              />
              <button
                type="button"
                disabled={!canEdit || testing}
                onClick={() => void handleSendTest()}
                className="btn-secondary text-xs shrink-0"
              >
                {testing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5 text-brand-600" />
                )}
                Enviar e-mail de teste
              </button>
            </div>
            {testFeedback && (
              <div
                className={`rounded-lg px-3 py-2 text-xs flex items-center gap-2 ${
                  testFeedback.ok
                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                    : "bg-red-50 text-red-800 border border-red-200"
                }`}
              >
                {testFeedback.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{testFeedback.text}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
