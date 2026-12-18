"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, FileText, Loader2, Mail, MessageSquare, ShieldCheck, X } from "lucide-react";
import {
  formatChatTimestamp,
  isValidEmail,
  isValidIdentifiedLead,
  isValidLeadName,
  type IdentifiedLead,
  type TermsAcceptanceRecord,
} from "./webchat-helpers";

export function WhatsAppIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M16.004 3.2c-7.058 0-12.8 5.742-12.8 12.8 0 2.256.59 4.458 1.71 6.394L3.2 28.8l6.586-1.726a12.75 12.75 0 0 0 6.218 1.61h.006c7.056 0 12.796-5.744 12.796-12.804 0-3.42-1.332-6.634-3.75-9.052A12.716 12.716 0 0 0 16.004 3.2Zm0 23.324h-.005a10.6 10.6 0 0 1-5.402-1.48l-.388-.23-3.908 1.024 1.044-3.81-.252-.402a10.576 10.576 0 0 1-1.625-5.616c0-5.858 4.766-10.624 10.63-10.624 2.838 0 5.506 1.106 7.512 3.114a10.557 10.557 0 0 1 3.112 7.514c0 5.858-4.768 10.62-10.624 10.62Zm5.826-7.958c-.318-.16-1.886-.93-2.178-1.036-.292-.106-.504-.16-.716.16-.212.318-.822 1.036-1.008 1.248-.186.212-.372.238-.69.08-.318-.16-1.346-.496-2.562-1.582-.948-.846-1.588-1.89-1.774-2.208-.186-.318-.02-.49.14-.648.144-.144.318-.372.478-.558.16-.186.212-.318.318-.53.106-.212.054-.398-.026-.558-.08-.16-.716-1.726-.982-2.364-.258-.622-.522-.538-.716-.548-.186-.01-.398-.012-.61-.012s-.558.08-.85.398c-.292.318-1.114 1.088-1.114 2.654s1.14 3.078 1.3 3.29c.16.212 2.244 3.428 5.436 4.806.76.328 1.352.524 1.814.67.762.242 1.456.208 2.004.126.612-.092 1.886-.77 2.152-1.514.266-.744.266-1.382.186-1.514-.08-.132-.292-.212-.61-.372Z" />
    </svg>
  );
}

interface StarRatingBarProps {
  selectedRating?: number | null;
  disabled?: boolean;
  onSelect: (rating: number) => void;
}

export function StarRatingBar({ selectedRating, disabled, onSelect }: StarRatingBarProps) {
  const [hovered, setHovered] = useState(0);
  const locked = typeof selectedRating === "number" && selectedRating >= 1 && selectedRating <= 5;
  const activeUpTo = locked ? selectedRating : hovered;

  return (
    <div
      className="mt-2 flex items-center gap-1 rounded-xl border border-amber-200/80 bg-amber-50/70 px-2.5 py-1.5"
      role="group"
      aria-label="Avaliação de 1 a 5 estrelas"
      onMouseLeave={() => {
        if (!locked) setHovered(0);
      }}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= activeUpTo;
        const label = star === 1 ? "1 estrela" : `${star} estrelas`;
        return (
          <button
            key={star}
            type="button"
            disabled={locked || disabled}
            title={label}
            aria-label={`Avaliar com ${label}`}
            onMouseEnter={() => {
              if (!locked && !disabled) setHovered(star);
            }}
            onFocus={() => {
              if (!locked && !disabled) setHovered(star);
            }}
            onBlur={() => {
              if (!locked) setHovered(0);
            }}
            onClick={() => {
              if (!locked && !disabled) onSelect(star);
            }}
            className={`rounded-md p-1 transition-transform focus:outline-none focus:ring-2 focus:ring-amber-400 ${
              locked || disabled
                ? "cursor-default"
                : "cursor-pointer hover:scale-115 active:scale-95"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5 transition-colors"
              fill={filled ? "#f59e0b" : "none"}
              stroke={filled ? "#d97706" : "#a1a1aa"}
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
          </button>
        );
      })}
      <span className="ml-1.5 text-[11px] font-medium text-amber-900/80">
        {locked
          ? `Nota ${selectedRating}/5 enviada`
          : hovered > 0
            ? `${hovered} de 5`
            : "Toque para avaliar"}
      </span>
    </div>
  );
}

interface AgentAvatarLightboxProps {
  open: boolean;
  onClose: () => void;
  avatarUrl: string | null;
  avatarBroken: boolean;
  title: string;
  subtitle?: string | null;
  primaryColor: string;
}

export function AgentAvatarLightbox({
  open,
  onClose,
  avatarUrl,
  avatarBroken,
  title,
  subtitle,
  primaryColor,
}: AgentAvatarLightboxProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Foto de ${title}`}
      onClick={onClose}
    >
      <div
        className="relative flex w-full max-w-[270px] flex-col items-center rounded-2xl bg-white p-5 text-center shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar visualização da foto"
          className="absolute top-2.5 right-2.5 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-300"
        >
          <X className="h-4 w-4" />
        </button>

        {avatarUrl && !avatarBroken ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatarUrl}
            alt={title}
            className="h-48 w-48 rounded-full bg-zinc-100 object-cover shadow-md ring-4 ring-zinc-100"
          />
        ) : (
          <div
            className="flex h-44 w-44 items-center justify-center rounded-full text-white shadow-md ring-4 ring-zinc-100"
            style={{ backgroundColor: primaryColor }}
          >
            <MessageSquare className="h-16 w-16" />
          </div>
        )}

        <h2 className="mt-3.5 text-base font-bold text-zinc-900">{title}</h2>
        {subtitle && (
          <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>
        )}
      </div>
    </div>
  );
}

export interface TranscriptMessagePayload {
  role: "user" | "assistant";
  text: string;
  createdAt?: string;
}

interface SendTranscriptModalProps {
  open: boolean;
  onClose: () => void;
  primaryColor: string;
  identifiedLead: IdentifiedLead | null;
  publicKey: string;
  sessionId: string;
  messages: TranscriptMessagePayload[];
  termsAccepted: TermsAcceptanceRecord | null;
  onLeadUpdated: (lead: IdentifiedLead) => void;
}

export function SendTranscriptModal({
  open,
  onClose,
  primaryColor,
  identifiedLead,
  publicKey,
  sessionId,
  messages,
  termsAccepted,
  onLeadUpdated,
}: SendTranscriptModalProps) {
  const hasValidLead = isValidIdentifiedLead(identifiedLead);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setEditing(!isValidIdentifiedLead(identifiedLead));
    setName(identifiedLead?.name ?? "");
    setEmail(identifiedLead?.email ?? "");
    setError(null);
    setSentToEmail(null);
    setSubmitting(false);
  }, [open, identifiedLead]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const cleanName = (editing || !hasValidLead ? name : identifiedLead!.name).trim();
    const cleanEmail = (editing || !hasValidLead ? email : identifiedLead!.email).trim().toLowerCase();

    if (!isValidLeadName(cleanName)) {
      setError("Por favor, informe seu nome completo.");
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setError("Por favor, informe um e-mail válido.");
      return;
    }
    if (messages.length === 0) {
      setError("Ainda não há mensagens nesta conversa para enviar.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/public/webchat/send-transcript", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publicKey,
          sessionId,
          leadName: cleanName,
          leadEmail: cleanEmail,
          messages,
          ...(termsAccepted?.acceptedAt ? { acceptedAt: termsAccepted.acceptedAt } : {}),
          ...(termsAccepted?.version ? { termsVersion: termsAccepted.version } : {}),
        }),
      });
      let json: { ok?: boolean; error?: string } | null = null;
      try {
        const raw = await res.text();
        json = raw.trim() ? (JSON.parse(raw) as { ok?: boolean; error?: string }) : null;
      } catch {
        json = null;
      }

      if (!res.ok || !json?.ok) {
        setError(json?.error || "Não foi possível enviar a conversa por e-mail agora. Tente novamente.");
        return;
      }

      onLeadUpdated({ name: cleanName, email: cleanEmail });
      setSentToEmail(cleanEmail);
    } catch {
      setError("Falha de conexão ao enviar o e-mail. Tente novamente em instantes.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-3 backdrop-blur-[1.5px]"
      role="dialog"
      aria-modal="true"
      aria-label="Enviar conversa por e-mail"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="relative w-full max-w-[340px] rounded-2xl bg-white p-4 text-left shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: primaryColor }}
            >
              <Mail className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-zinc-900">Enviar conversa por e-mail</h2>
              <p className="text-[11px] text-zinc-500">Receba a transcrição completa com data e hora</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {sentToEmail ? (
          <div className="mt-4 space-y-3">
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-950">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div className="min-w-0 space-y-0.5 text-xs">
                <p className="font-semibold">Conversa enviada para {sentToEmail}!</p>
                <p className="text-[11px] text-emerald-900/90">
                  Verifique também sua caixa de spam ou promoções caso não apareça em alguns minutos.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold text-white transition hover:opacity-95"
              style={{ backgroundColor: primaryColor }}
            >
              Fechar
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-3.5 space-y-3">
            {hasValidLead && !editing ? (
              <div className="space-y-2.5">
                <p className="text-xs leading-relaxed text-zinc-600">
                  Confirme os dados para receber o registro completo desta conversa:
                </p>
                <div className="space-y-1.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-zinc-500">Nome</span>
                    <span className="truncate font-semibold text-zinc-900">{identifiedLead!.name}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-zinc-500">E-mail</span>
                    <span className="truncate font-semibold text-zinc-900">{identifiedLead!.email}</span>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setName(identifiedLead!.name);
                      setEmail(identifiedLead!.email);
                      setError(null);
                      setEditing(true);
                    }}
                    className="cursor-pointer text-[11px] font-medium text-zinc-500 underline underline-offset-2 hover:text-zinc-800"
                  >
                    Alterar dados
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs leading-relaxed text-zinc-600">
                  Informe seu nome e e-mail para receber o registro completo desta conversa:
                </p>
                <div className="space-y-1">
                  <label htmlFor="wc-transcript-name" className="block text-[11px] font-medium text-zinc-700">
                    Nome
                  </label>
                  <input
                    id="wc-transcript-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Seu nome completo"
                    disabled={submitting}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-400"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="wc-transcript-email" className="block text-[11px] font-medium text-zinc-700">
                    E-mail
                  </label>
                  <input
                    id="wc-transcript-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    disabled={submitting}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-400"
                  />
                </div>
                {hasValidLead && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setError(null);
                        setEditing(false);
                      }}
                      className="cursor-pointer text-[11px] font-medium text-zinc-500 underline underline-offset-2 hover:text-zinc-800"
                    >
                      Usar dados salvos
                    </button>
                  </div>
                )}
              </div>
            )}

            {error && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-medium text-red-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
              style={{ backgroundColor: primaryColor }}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Enviando...
                </>
              ) : (
                <>
                  <Mail className="h-3.5 w-3.5" />
                  {hasValidLead && !editing
                    ? "Confirmar e enviar por e-mail"
                    : "Enviar conversa por e-mail"}
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

interface TermsModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  version: string;
  content: string;
  primaryColor: string;
  acceptedAt?: string | null;
}

export function TermsModal({
  open,
  onClose,
  title,
  version,
  content,
  primaryColor,
  acceptedAt,
}: TermsModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const formattedAccepted = acceptedAt ? formatChatTimestamp(acceptedAt) : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[85vh] w-full max-w-[350px] flex-col rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-zinc-100 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <FileText className="h-4 w-4 shrink-0 text-zinc-600" />
              <h2 className="truncate text-sm font-bold text-zinc-900">{title}</h2>
            </div>
            <span className="mt-1 inline-flex items-center rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600">
              Versão {version}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar termos"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 text-xs leading-relaxed text-zinc-700">
          <div className="whitespace-pre-wrap">{content}</div>
        </div>

        <div className="space-y-2 border-t border-zinc-100 px-4 py-3">
          {formattedAccepted && (
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              Aceito em {formattedAccepted}
            </p>
          )}
          <button
            type="button"
            onClick={onClose}
            className="w-full cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold text-white transition hover:opacity-95"
            style={{ backgroundColor: primaryColor }}
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

interface TermsConsentGateProps {
  open: boolean;
  checked: boolean;
  submitting: boolean;
  primaryColor: string;
  onCheckedChange: (checked: boolean) => void;
  onOpenTerms: () => void;
  onAcceptAndSend: () => void;
  onCancel: () => void;
}

export function TermsConsentGate({
  open,
  checked,
  submitting,
  primaryColor,
  onCheckedChange,
  onOpenTerms,
  onAcceptAndSend,
  onCancel,
}: TermsConsentGateProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 p-3 backdrop-blur-[1.5px] sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Aceite dos Termos de Privacidade e Isenção de IA"
      onClick={() => {
        if (!submitting) onCancel();
      }}
    >
      <div
        className="relative w-full max-w-[344px] rounded-2xl bg-white p-4 text-left shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: primaryColor }}
            >
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-zinc-900">Antes de iniciar o chat</h2>
              <p className="text-[11px] text-zinc-500">Confirme ciência dos termos para enviar</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            aria-label="Cancelar"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-zinc-600">
          Para prosseguir com sua primeira mensagem, confirme que está de acordo com nossa política de privacidade e
          uso de inteligência artificial.{" "}
          <button
            type="button"
            onClick={onOpenTerms}
            className="cursor-pointer font-semibold underline underline-offset-2 hover:opacity-80"
            style={{ color: primaryColor }}
          >
            Ler Termos de Privacidade e Isenção de IA
          </button>
        </p>

        <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 text-[11px] leading-relaxed text-zinc-800">
          <input
            type="checkbox"
            checked={checked}
            disabled={submitting}
            onChange={(e) => onCheckedChange(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-zinc-300 accent-indigo-600"
            style={{ accentColor: primaryColor }}
          />
          <span>
            Li e aceito os Termos de Privacidade, compartilhamento de dados e ciência de que este chat é um agente
            autônomo sujeito a erros e validação humana.
          </span>
        </label>

        <div className="mt-3.5 flex flex-col gap-1.5">
          <button
            type="button"
            disabled={!checked || submitting}
            onClick={onAcceptAndSend}
            className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ backgroundColor: primaryColor }}
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Confirmando e enviando...
              </>
            ) : (
              "Aceitar e enviar mensagem"
            )}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="w-full cursor-pointer rounded-lg py-1.5 text-[11px] font-medium text-zinc-500 transition hover:text-zinc-800 disabled:opacity-50"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}
