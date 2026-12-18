"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AtSign,
  CheckCircle2,
  FileText,
  Globe,
  Loader2,
  Mail,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  ShieldCheck,
} from "lucide-react";

type GovernanceChannel = "webchat" | "whatsapp" | "instagram" | "default";

interface ChannelGovernanceState {
  channel: GovernanceChannel;
  require_terms_acceptance: boolean;
  show_terms_link: boolean;
  allow_email_transcript: boolean;
  terms_version: string;
  terms_title: string;
  terms_content: string;
  email_legal_footer: string;
  updated_at: string | null;
  is_custom: boolean;
  resolved_from: GovernanceChannel | "builtin";
}

interface GovernanceConsentLogItem {
  id: string;
  channel: string;
  event_type: "terms_accepted" | "transcript_emailed";
  session_id: string | null;
  lead_name: string | null;
  lead_email: string | null;
  terms_version: string | null;
  ip_address: string | null;
  created_at: string;
}

interface GovernanceDefaults {
  terms_version: string;
  terms_title: string;
  terms_content: string;
  email_legal_footer: string;
}

const CHANNEL_TABS: Array<{
  id: GovernanceChannel;
  label: string;
  description: string;
  icon: typeof Globe;
}> = [
  {
    id: "webchat",
    label: "Webchat",
    description: "Widget de chat no site e landing pages públicas",
    icon: Globe,
  },
  {
    id: "whatsapp",
    label: "WhatsApp",
    description: "Atendimento automatizado via WhatsApp",
    icon: MessageCircle,
  },
  {
    id: "instagram",
    label: "Instagram",
    description: "Mensagens diretas (DM) no Instagram",
    icon: AtSign,
  },
  {
    id: "default",
    label: "Padrão da Empresa",
    description: "Modelo base herdado por canais sem customização própria",
    icon: ShieldCheck,
  },
];

const CHANNEL_LABEL: Record<string, string> = {
  webchat: "Webchat",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  default: "Padrão",
};

function formatDateTimePtBr(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function GovernanceTermsCard() {
  const [loading, setLoading] = useState(true);
  const [refreshingLogs, setRefreshingLogs] = useState(false);
  const [saving, setSaving] = useState(false);
  const [canEdit, setCanEdit] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [selectedChannel, setSelectedChannel] = useState<GovernanceChannel>("webchat");
  const [configs, setConfigs] = useState<Record<GovernanceChannel, ChannelGovernanceState> | null>(
    null,
  );
  const [defaults, setDefaults] = useState<GovernanceDefaults | null>(null);
  const [logs, setLogs] = useState<GovernanceConsentLogItem[]>([]);

  // Form state for active channel
  const [requireTermsAcceptance, setRequireTermsAcceptance] = useState(true);
  const [showTermsLink, setShowTermsLink] = useState(true);
  const [allowEmailTranscript, setAllowEmailTranscript] = useState(true);
  const [termsVersion, setTermsVersion] = useState("1.0");
  const [termsTitle, setTermsTitle] = useState("");
  const [termsContent, setTermsContent] = useState("");
  const [emailLegalFooter, setEmailLegalFooter] = useState("");

  const hydrateChannelForm = useCallback(
    (channel: GovernanceChannel, map: Record<GovernanceChannel, ChannelGovernanceState>) => {
      const cfg = map[channel];
      if (!cfg) return;
      setRequireTermsAcceptance(Boolean(cfg.require_terms_acceptance));
      setShowTermsLink(Boolean(cfg.show_terms_link));
      setAllowEmailTranscript(Boolean(cfg.allow_email_transcript));
      setTermsVersion(cfg.terms_version || "1.0");
      setTermsTitle(cfg.terms_title || "");
      setTermsContent(cfg.terms_content || "");
      setEmailLegalFooter(cfg.email_legal_footer || "");
    },
    [],
  );

  const loadData = useCallback(
    async (opts?: { silent?: boolean; targetChannel?: GovernanceChannel }) => {
      if (opts?.silent) {
        setRefreshingLogs(true);
      } else {
        setLoading(true);
      }
      setLoadError(null);
      try {
        const res = await fetch("/api/workspace/governance-terms?limit=100", {
          cache: "no-store",
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          configs?: Record<GovernanceChannel, ChannelGovernanceState>;
          logs?: GovernanceConsentLogItem[];
          defaults?: GovernanceDefaults;
          canEdit?: boolean;
          error?: string;
        };
        if (!res.ok || !data.configs) {
          setLoadError(data.error || "Não foi possível carregar as configurações de governança.");
          return;
        }
        setConfigs(data.configs);
        setLogs(data.logs ?? []);
        if (data.defaults) setDefaults(data.defaults);
        setCanEdit(data.canEdit !== false);
        const ch = opts?.targetChannel ?? selectedChannel;
        if (!opts?.silent) {
          hydrateChannelForm(ch, data.configs);
        }
      } catch {
        setLoadError("Erro de rede ao carregar configurações de governança e termos.");
      } finally {
        setLoading(false);
        setRefreshingLogs(false);
      }
    },
    [hydrateChannelForm, selectedChannel],
  );

  useEffect(() => {
    void loadData({ targetChannel: "webchat" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSelectChannel(ch: GovernanceChannel) {
    setSelectedChannel(ch);
    setFeedback(null);
    if (configs) {
      hydrateChannelForm(ch, configs);
    }
  }

  function handleRestoreDefaults() {
    if (!defaults) return;
    setRequireTermsAcceptance(true);
    setShowTermsLink(true);
    setAllowEmailTranscript(true);
    setTermsVersion(defaults.terms_version);
    setTermsTitle(defaults.terms_title);
    setTermsContent(defaults.terms_content);
    setEmailLegalFooter(defaults.email_legal_footer);
    setFeedback({
      ok: true,
      text: 'Modelo jurídico padrão LGPD restaurado no formulário. Clique em "Salvar configurações do canal" para aplicar.',
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch("/api/workspace/governance-terms", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: selectedChannel,
          require_terms_acceptance: requireTermsAcceptance,
          show_terms_link: showTermsLink,
          allow_email_transcript: allowEmailTranscript,
          terms_version: termsVersion.trim() || "1.0",
          terms_title: termsTitle.trim(),
          terms_content: termsContent.trim(),
          email_legal_footer: emailLegalFooter.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        configs?: Record<GovernanceChannel, ChannelGovernanceState>;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setFeedback({
          ok: false,
          text: data.error || "Não foi possível salvar as configurações do canal.",
        });
        return;
      }
      if (data.configs) {
        setConfigs(data.configs);
        hydrateChannelForm(selectedChannel, data.configs);
      }
      setFeedback({
        ok: true,
        text: `Configurações de governança salvas para o canal ${CHANNEL_LABEL[selectedChannel] || selectedChannel}.`,
      });
    } catch {
      setFeedback({ ok: false, text: "Erro de rede ao salvar configurações de governança." });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="card flex items-center gap-2 p-6 text-xs text-zinc-500">
        <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
        Carregando configurações de governança, termos e registros de aceite...
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="card flex flex-wrap items-center justify-between gap-3 border-rose-200 bg-rose-50/70 p-5 text-xs text-rose-800">
        <div className="flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{loadError}</span>
        </div>
        <button type="button" onClick={() => void loadData()} className="btn-secondary text-xs">
          <RefreshCw className="h-3.5 w-3.5" /> Tentar novamente
        </button>
      </div>
    );
  }

  const activeCfg = configs?.[selectedChannel];
  const activeChannelMeta = CHANNEL_TABS.find((c) => c.id === selectedChannel) ?? CHANNEL_TABS[0];

  return (
    <div className="space-y-6">
      <div className="card space-y-5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-200">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-zinc-900">
                Governança, Termos de Privacidade (LGPD) &amp; Transcrição por E-mail
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Configure por canal o aceite obrigatório na primeira mensagem, o texto jurídico de
                isenção de responsabilidade da IA e o rodapé legal das transcrições enviadas por
                e-mail.
              </p>
            </div>
          </div>
          {activeCfg && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                activeCfg.is_custom
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-zinc-200 bg-zinc-50 text-zinc-600"
              }`}
            >
              {activeCfg.is_custom
                ? "Personalizado neste canal"
                : activeCfg.resolved_from === "default"
                  ? "Herdando Padrão da Empresa"
                  : "Usando modelo jurídico padrão"}
            </span>
          )}
        </div>

        {/* Channel selector tabs */}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {CHANNEL_TABS.map((ch) => {
            const Icon = ch.icon;
            const isSelected = selectedChannel === ch.id;
            const chCfg = configs?.[ch.id];
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => handleSelectChannel(ch.id)}
                className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition ${
                  isSelected
                    ? "border-brand-500 bg-brand-50/60 ring-1 ring-brand-500/30"
                    : "border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                      isSelected ? "text-brand-700" : "text-zinc-800"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {ch.label}
                  </span>
                  {chCfg?.is_custom && (
                    <span className="h-2 w-2 rounded-full bg-emerald-500" title="Customizado" />
                  )}
                </div>
                <span className="text-[11px] leading-snug text-zinc-500">{ch.description}</span>
              </button>
            );
          })}
        </div>

        {feedback && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              feedback.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-5">
          {/* Toggles */}
          <div className="grid gap-3 md:grid-cols-3">
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                checked={requireTermsAcceptance}
                disabled={!canEdit || saving}
                onChange={(e) => setRequireTermsAcceptance(e.target.checked)}
              />
              <div>
                <div className="text-xs font-semibold text-zinc-900">
                  Exibir aceite obrigatório na 1ª mensagem
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-500">
                  Exige ciência e aceite LGPD/IA antes de liberar o envio da primeira mensagem.
                </div>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                checked={showTermsLink}
                disabled={!canEdit || saving}
                onChange={(e) => setShowTermsLink(e.target.checked)}
              />
              <div>
                <div className="text-xs font-semibold text-zinc-900">
                  Exibir link de Termos de Privacidade no chat
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-500">
                  Mantém acesso rápido aos termos completos durante toda a conversa.
                </div>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500"
                checked={allowEmailTranscript}
                disabled={!canEdit || saving}
                onChange={(e) => setAllowEmailTranscript(e.target.checked)}
              />
              <div>
                <div className="text-xs font-semibold text-zinc-900">
                  Permitir envio da conversa por e-mail
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-500">
                  Habilita o botão para o lead receber a transcrição completa com aviso jurídico.
                </div>
              </div>
            </label>
          </div>

          {/* Version & Title */}
          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Versão do Termo
              </label>
              <input
                type="text"
                className="input w-full text-xs"
                placeholder="1.0"
                maxLength={40}
                value={termsVersion}
                disabled={!canEdit || saving}
                onChange={(e) => setTermsVersion(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-zinc-700">
                Título do Termo
              </label>
              <input
                type="text"
                className="input w-full text-xs"
                placeholder="Termos de Privacidade, Uso de IA e Isenção de Responsabilidade"
                maxLength={240}
                value={termsTitle}
                disabled={!canEdit || saving}
                onChange={(e) => setTermsTitle(e.target.value)}
                required
              />
            </div>
          </div>

          {/* Terms Content */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-700">
              Conteúdo do Termo de Privacidade e Isenção de IA ({activeChannelMeta.label})
            </label>
            <textarea
              className="input min-h-[210px] w-full font-mono text-xs leading-relaxed"
              value={termsContent}
              disabled={!canEdit || saving}
              onChange={(e) => setTermsContent(e.target.value)}
              required
            />
          </div>

          {/* Email Legal Footer */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-zinc-700">
              Texto Jurídico no Rodapé do E-mail de Transcrição
            </label>
            <textarea
              className="input min-h-[150px] w-full font-mono text-xs leading-relaxed"
              value={emailLegalFooter}
              disabled={!canEdit || saving}
              onChange={(e) => setEmailLegalFooter(e.target.value)}
              required
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4">
            <button
              type="button"
              onClick={handleRestoreDefaults}
              disabled={!canEdit || saving || !defaults}
              className="btn-secondary text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar modelo jurídico padrão
            </button>

            <div className="flex items-center gap-3">
              {activeCfg?.updated_at && (
                <span className="text-[11px] text-zinc-400">
                  Última atualização: {formatDateTimePtBr(activeCfg.updated_at)}
                </span>
              )}
              <button
                type="submit"
                disabled={!canEdit || saving}
                className="btn-primary text-xs"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Salvar configurações do canal
              </button>
            </div>
          </div>
        </form>
      </div>

      {/* Live Governance Collection Table */}
      <div className="card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-zinc-900">
              Registros de Aceites e Envios (Coleção de Governança)
            </h3>
            <p className="text-xs text-zinc-500">
              Evidências auditáveis de aceites de termos LGPD/IA e transcrições de conversa enviadas
              por e-mail.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadData({ silent: true })}
            disabled={refreshingLogs}
            className="btn-secondary text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingLogs ? "animate-spin" : ""}`} />
            Atualizar registros
          </button>
        </div>

        {logs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50/70 px-4 py-8 text-center text-xs text-zinc-500">
            Nenhum aceite de termo ou envio de transcrição registrado ainda nesta empresa.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-zinc-200">
            <table className="min-w-full divide-y divide-zinc-200 text-left text-xs">
              <thead className="bg-zinc-50 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-3.5 py-2.5">Data / Hora</th>
                  <th className="px-3.5 py-2.5">Canal</th>
                  <th className="px-3.5 py-2.5">Evento</th>
                  <th className="px-3.5 py-2.5">Lead / Solicitante</th>
                  <th className="px-3.5 py-2.5">Versão</th>
                  <th className="px-3.5 py-2.5">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 bg-white">
                {logs.map((row) => {
                  const isTranscript = row.event_type === "transcript_emailed";
                  return (
                    <tr key={row.id} className="hover:bg-zinc-50/70">
                      <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-zinc-600">
                        {formatDateTimePtBr(row.created_at)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 font-medium text-zinc-800">
                        {CHANNEL_LABEL[row.channel] || row.channel}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            isTranscript
                              ? "border-sky-200 bg-sky-50 text-sky-700"
                              : "border-emerald-200 bg-emerald-50 text-emerald-700"
                          }`}
                        >
                          {isTranscript ? (
                            <Mail className="h-3 w-3" />
                          ) : (
                            <FileText className="h-3 w-3" />
                          )}
                          {isTranscript ? "Transcrição Enviada" : "Aceite de Termos"}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-medium text-zinc-900">
                          {row.lead_name || "Visitante anônimo"}
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          {row.lead_email || (row.session_id ? `Sessão ${row.session_id.slice(0, 12)}` : "—")}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-zinc-600">
                        v{row.terms_version || "1.0"}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[11px] text-zinc-500">
                        {row.ip_address || "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
