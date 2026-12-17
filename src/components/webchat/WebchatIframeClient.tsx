"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Send,
} from "lucide-react";
import {
  buildMailtoHref,
  toTelHref,
  type WebchatFallbackContact,
} from "@/lib/webchat/fallback-helpers";
import { FormattedChatText } from "@/components/chat/FormattedChatText";

interface ChatMsg {
  id: string;
  direction: "in" | "out";
  text: string;
  isFallback?: boolean;
}

interface WidgetCfg {
  enabled: boolean;
  title: string;
  greeting: string;
  primaryColor: string;
  avatarUrl: string | null;
  whatsappBridgeEnabled: boolean;
  aiAvailable?: boolean;
  fallbackContact?: WebchatFallbackContact | null;
  highlightKeywords?: string[];
}

interface ContactSubmitResult {
  emailed: boolean;
  recipientEmail: string | null;
  contactPhone: string | null;
  unitName: string;
  submittedMessage: string;
  submittedName: string;
  submittedEmail: string;
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    const raw = await res.text();
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function createVisitorId(publicKey: string): string {
  const storageKey = `nx_webchat_vid_${publicKey}`;
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing && existing.length >= 6) return existing;
    const generated = Math.random().toString(36).slice(2) + Date.now().toString(36);
    window.localStorage.setItem(storageKey, generated);
    return generated;
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

export function WebchatIframeClient({ publicKey }: { publicKey: string }) {
  const [cfg, setCfg] = useState<WidgetCfg | null>(null);
  const [visitorId, setVisitorId] = useState<string>("");
  const [contactName, setContactName] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [showContactForm, setShowContactForm] = useState(false);
  const [lastUserMessage, setLastUserMessage] = useState("");

  // Estado do formulário de contato de contingência
  const [formName, setFormName] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const [formSending, setFormSending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSent, setFormSent] = useState<ContactSubmitResult | null>(null);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!publicKey) return;
    const vid = createVisitorId(publicKey);
    setVisitorId(vid);

    fetch(`/api/public/webchat/config?key=${encodeURIComponent(publicKey)}`)
      .then((r) => parseJsonSafe<WidgetCfg>(r))
      .then((data) => {
        if (data) {
          setCfg(data);
          if (data.enabled && data.aiAvailable === false) {
            setShowContactForm(true);
          }
        } else {
          setCfg({
            enabled: true,
            title: "Central de Atendimento",
            greeting: "",
            primaryColor: "#4f46e5",
            avatarUrl: null,
            whatsappBridgeEnabled: false,
            aiAvailable: false,
            fallbackContact: null,
          });
          setShowContactForm(true);
        }
      })
      .catch(() => {
        setCfg({
          enabled: true,
          title: "Central de Atendimento",
          greeting: "",
          primaryColor: "#4f46e5",
          avatarUrl: null,
          whatsappBridgeEnabled: false,
          aiAvailable: false,
          fallbackContact: null,
        });
        setShowContactForm(true);
      });

    fetch(`/api/public/webchat/message?key=${encodeURIComponent(publicKey)}&visitorId=${encodeURIComponent(vid)}`)
      .then((r) =>
        parseJsonSafe<{
          contactName?: string | null;
          messages?: Array<{ id: string; direction: "in" | "out"; text?: string | null }>;
        }>(r),
      )
      .then((data) => {
        if (data?.contactName) setContactName(data.contactName);
        if (Array.isArray(data?.messages)) {
          setMsgs(
            data.messages
              .filter((m) => m.text)
              .map((m) => ({ id: m.id, direction: m.direction, text: String(m.text) })),
          );
        }
      })
      .catch(() => {});
  }, [publicKey]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, sending, showContactForm]);

  function openContactFormWithDraft(prefill?: string) {
    const candidate = (prefill ?? lastUserMessage).trim();
    if (candidate && !formMessage.trim()) {
      setFormMessage(candidate);
    }
    setFormError(null);
    setShowContactForm(true);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending || !publicKey) return;
    const activeVisitorId = visitorId || createVisitorId(publicKey);
    if (!visitorId) setVisitorId(activeVisitorId);

    setDraft("");
    setError(null);
    setLastUserMessage(text);
    setSending(true);
    setMsgs((prev) => [...prev, { id: `tmp-${Date.now()}`, direction: "in", text }]);

    try {
      const res = await fetch("/api/public/webchat/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: publicKey, visitorId: activeVisitorId, text }),
      });
      const json = await parseJsonSafe<{
        ok?: boolean;
        reply?: string | null;
        visitorId?: string;
        contactName?: string | null;
        error?: string;
        aiFallback?: boolean;
        aiUnavailable?: boolean;
        whatsappBridgeEnabled?: boolean;
        fallbackContact?: WebchatFallbackContact;
      }>(res);

      if (!res.ok) {
        setError(json?.error || "Nosso assistente está instável no momento. Use o formulário de contato abaixo.");
        setCfg((prev) => (prev ? { ...prev, aiAvailable: false } : prev));
        openContactFormWithDraft(text);
      } else {
        if (json?.visitorId) setVisitorId(json.visitorId);
        if (json?.contactName) setContactName(json.contactName);
        if (json?.fallbackContact) {
          setCfg((prev) =>
            prev
              ? {
                  ...prev,
                  aiAvailable: json.aiUnavailable ? false : prev.aiAvailable,
                  whatsappBridgeEnabled:
                    typeof json.whatsappBridgeEnabled === "boolean"
                      ? json.whatsappBridgeEnabled
                      : prev.whatsappBridgeEnabled,
                  fallbackContact: json.fallbackContact,
                }
              : prev,
          );
        }
        if (json?.reply) {
          setMsgs((prev) => [
            ...prev,
            {
              id: `bot-${Date.now()}`,
              direction: "out",
              text: json.reply!,
              isFallback: Boolean(json.aiFallback || json.aiUnavailable),
            },
          ]);
        }
      }
    } catch {
      setError("Não foi possível falar com o assistente agora. Envie sua mensagem pelo formulário de contato.");
      setCfg((prev) => (prev ? { ...prev, aiAvailable: false } : prev));
      openContactFormWithDraft(text);
    } finally {
      setSending(false);
    }
  }

  async function handleWhatsappBridge() {
    if (!publicKey) return;
    const activeVisitorId = visitorId || createVisitorId(publicKey);
    if (!visitorId) setVisitorId(activeVisitorId);
    setError(null);
    try {
      const res = await fetch("/api/public/webchat/bridge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: publicKey,
          visitorId: activeVisitorId,
          chatbotOffline: cfg?.aiAvailable === false || showContactForm,
        }),
      });
      const json = await parseJsonSafe<{
        whatsappUrl?: string;
        error?: string;
        whatsappUnavailable?: boolean;
      }>(res);
      if (!res.ok || !json?.whatsappUrl) {
        if (json?.whatsappUnavailable) {
          // Serviço do WhatsApp inativo: oculta o botão imediatamente e oferece o formulário
          setCfg((prev) =>
            prev
              ? {
                  ...prev,
                  whatsappBridgeEnabled: false,
                  fallbackContact: prev.fallbackContact
                    ? { ...prev.fallbackContact, whatsappActive: false, whatsappUrl: null }
                    : prev.fallbackContact,
                }
              : prev,
          );
          openContactFormWithDraft();
        }
        setError(json?.error || "Atendimento via WhatsApp indisponível no momento.");
        return;
      }
      window.open(json.whatsappUrl, "_blank", "noopener,noreferrer");
    } catch {
      setError("Não foi possível conectar ao WhatsApp agora. Utilize o formulário de contato.");
    }
  }

  async function handleContactSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!publicKey || formSending) return;

    const name = formName.trim();
    const email = formEmail.trim();
    const message = formMessage.trim();
    if (name.length < 2) {
      setFormError("Por favor, informe seu nome.");
      return;
    }
    if (!email.includes("@")) {
      setFormError("Por favor, informe um e-mail válido.");
      return;
    }
    if (message.length < 5) {
      setFormError("Por favor, escreva sua dúvida ou solicitação.");
      return;
    }

    const activeVisitorId = visitorId || createVisitorId(publicKey);
    if (!visitorId) setVisitorId(activeVisitorId);

    setFormError(null);
    setFormSending(true);
    try {
      const res = await fetch("/api/public/webchat/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: publicKey,
          visitorId: activeVisitorId,
          name,
          email,
          phone: formPhone.trim() || undefined,
          message,
          sourceUrl: document.referrer || undefined,
        }),
      });
      const json = await parseJsonSafe<{
        ok?: boolean;
        emailed?: boolean;
        recipientEmail?: string | null;
        contactPhone?: string | null;
        unitName?: string;
        visitorId?: string;
        error?: string;
      }>(res);

      if (!res.ok || !json?.ok) {
        setFormError(json?.error || "Não foi possível enviar sua mensagem agora. Utilize o telefone ou e-mail acima.");
        return;
      }

      if (json.visitorId) setVisitorId(json.visitorId);
      setFormSent({
        emailed: Boolean(json.emailed),
        recipientEmail: json.recipientEmail ?? cfg?.fallbackContact?.email ?? null,
        contactPhone: json.contactPhone ?? cfg?.fallbackContact?.phone ?? null,
        unitName: json.unitName ?? cfg?.fallbackContact?.unitName ?? cfg?.title ?? "Atendimento",
        submittedMessage: message,
        submittedName: name,
        submittedEmail: email,
      });
      setFormMessage("");
    } catch {
      setFormError("Falha de conexão ao enviar o formulário. Utilize o telefone ou e-mail exibidos acima.");
    } finally {
      setFormSending(false);
    }
  }

  if (!publicKey || (cfg && !cfg.enabled)) {
    return (
      <div className="flex h-screen items-center justify-center bg-zinc-50 p-6 text-center text-xs text-zinc-500">
        Chat temporariamente indisponível.
      </div>
    );
  }

  const color = cfg?.primaryColor || "#4f46e5";
  const fallback = cfg?.fallbackContact ?? null;
  const whatsappVerifiedActive = Boolean(
    cfg?.whatsappBridgeEnabled && fallback?.whatsappActive !== false,
  );
  const telHref = toTelHref(fallback?.phone);
  const directMailtoHref = buildMailtoHref({
    email: fallback?.email,
    subject: `Contato pelo site — ${fallback?.unitName || cfg?.title || "Atendimento"}`,
  });

  return (
    <div className="flex h-screen flex-col bg-white">
      <header className="flex items-center justify-between gap-2 px-4 py-3 text-white" style={{ backgroundColor: color }}>
        <div className="flex items-center gap-2.5 min-w-0">
          {cfg?.avatarUrl && !avatarBroken ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cfg.avatarUrl}
              alt={cfg.title || "Avatar do atendimento"}
              onError={() => setAvatarBroken(true)}
              className="h-9 w-9 shrink-0 aspect-square rounded-full bg-white/15 object-cover ring-2 ring-white/30"
            />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20">
              <MessageSquare className="h-4 w-4" />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold">{cfg?.title || "Atendimento Online"}</h1>
            <p className="text-[11px] text-white/85">
              {showContactForm || cfg?.aiAvailable === false ? "Central de Atendimento" : "Online agora"}
            </p>
          </div>
        </div>
        {whatsappVerifiedActive && (
          <button
            type="button"
            onClick={handleWhatsappBridge}
            className="shrink-0 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-600"
          >
            Continuar no WhatsApp
          </button>
        )}
      </header>

      {showContactForm ? (
        <div className="flex-1 space-y-3 overflow-y-auto bg-zinc-50 p-3.5 text-xs">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="space-y-1">
                <p className="font-semibold">
                  {cfg?.aiAvailable === false
                    ? "Nosso assistente virtual está temporariamente indisponível"
                    : "Fale diretamente com nossa equipe"}
                </p>
                <p className="text-[11px] leading-relaxed text-amber-900/90">
                  Você não fica sem atendimento: fale conosco pelos canais oficiais abaixo ou envie sua mensagem pelo
                  formulário para o atendimento geral.
                </p>
              </div>
            </div>
          </div>

          {(fallback?.phone || fallback?.email || (whatsappVerifiedActive && fallback?.whatsappUrl)) && (
            <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-3 shadow-2xs">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                Canais diretos {fallback?.unitName ? `• ${fallback.unitName}` : ""}
              </p>

              <div className="flex flex-col gap-1.5">
                {fallback?.phone && (
                  <a
                    href={telHref ?? undefined}
                    className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 font-medium text-zinc-800 hover:bg-zinc-100"
                  >
                    <Phone className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                    <span className="truncate">{fallback.phone}</span>
                  </a>
                )}

                {fallback?.email && (
                  <a
                    href={directMailtoHref ?? `mailto:${fallback.email}`}
                    className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 font-medium text-zinc-800 hover:bg-zinc-100"
                  >
                    <Mail className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                    <span className="truncate">{fallback.email}</span>
                  </a>
                )}

                {whatsappVerifiedActive && fallback?.whatsappUrl && (
                  <button
                    type="button"
                    onClick={handleWhatsappBridge}
                    className="flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 font-semibold text-white hover:bg-emerald-700"
                  >
                    <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>Falar no WhatsApp{fallback.whatsappDisplay ? ` (${fallback.whatsappDisplay})` : ""}</span>
                  </button>
                )}

                {fallback?.address && (
                  <p className="flex items-start gap-1.5 pt-1 text-[11px] text-zinc-500">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    <span>{fallback.address}</span>
                  </p>
                )}
              </div>
            </div>
          )}

          {formSent ? (
            <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-950">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div className="space-y-1">
                  <p className="font-semibold">Mensagem enviada com sucesso!</p>
                  <p className="text-[11px] leading-relaxed text-emerald-900">
                    {formSent.emailed && formSent.recipientEmail
                      ? `Sua mensagem foi encaminhada para ${formSent.recipientEmail} e registrada na nossa central de atendimento. Retornaremos em breve.`
                      : "Sua solicitação foi registrada na nossa central de atendimento e nossa equipe responderá no e-mail informado."}
                  </p>
                </div>
              </div>

              {!formSent.emailed && formSent.recipientEmail && (
                <a
                  href={
                    buildMailtoHref({
                      email: formSent.recipientEmail,
                      subject: `Atendimento pelo site — ${formSent.unitName}`,
                      body: `Nome: ${formSent.submittedName}\nE-mail: ${formSent.submittedEmail}\n\n${formSent.submittedMessage}`,
                    }) ?? `mailto:${formSent.recipientEmail}`
                  }
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100/60"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Enviar cópia pelo meu e-mail ({formSent.recipientEmail})
                </a>
              )}

              <button
                type="button"
                onClick={() => setFormSent(null)}
                className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Enviar outra mensagem
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleContactSubmit}
              className="space-y-2.5 rounded-xl border border-zinc-200 bg-white p-3 shadow-2xs"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                Enviar mensagem para o atendimento geral
              </p>

              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-zinc-700" htmlFor="wc-contact-name">
                  Nome completo *
                </label>
                <input
                  id="wc-contact-name"
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Seu nome"
                  disabled={formSending}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-400"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-zinc-700" htmlFor="wc-contact-email">
                  E-mail *
                </label>
                <input
                  id="wc-contact-email"
                  type="email"
                  required
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="voce@exemplo.com"
                  disabled={formSending}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-400"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-zinc-700" htmlFor="wc-contact-phone">
                  Telefone / WhatsApp (opcional)
                </label>
                <input
                  id="wc-contact-phone"
                  type="tel"
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="(13) 99999-9999"
                  disabled={formSending}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-400"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-zinc-700" htmlFor="wc-contact-msg">
                  Mensagem *
                </label>
                <textarea
                  id="wc-contact-msg"
                  required
                  rows={3}
                  value={formMessage}
                  onChange={(e) => setFormMessage(e.target.value)}
                  placeholder="Como podemos ajudar você?"
                  disabled={formSending}
                  className="w-full resize-none rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-400"
                />
              </div>

              {formError && <p className="text-[11px] font-medium text-red-600">{formError}</p>}

              <button
                type="submit"
                disabled={formSending}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:opacity-60"
                style={{ backgroundColor: color }}
              >
                <Send className="h-3.5 w-3.5" />
                {formSending ? "Enviando..." : "Enviar mensagem"}
              </button>
            </form>
          )}

          {cfg?.aiAvailable !== false && (
            <button
              type="button"
              onClick={() => setShowContactForm(false)}
              className="w-full py-1 text-center text-[11px] font-medium text-zinc-500 underline hover:text-zinc-800"
            >
              Voltar para o chat
            </button>
          )}
          <div ref={endRef} />
        </div>
      ) : (
        <>
          <div className="flex-1 space-y-2.5 overflow-y-auto bg-zinc-50 p-3 text-xs">
            {cfg?.greeting &&
              !(msgs[0]?.direction === "out" && msgs[0]?.text.trim() === cfg.greeting.trim()) && (
                <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-zinc-800 shadow-xs">
                  <FormattedChatText
                    text={cfg.greeting}
                    contactName={contactName}
                    highlightKeywords={cfg.highlightKeywords}
                    variant="light"
                  />
                </div>
              )}
            {msgs.map((m) => (
              <div key={m.id} className="space-y-2">
                <div className={`flex ${m.direction === "in" ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3 py-2 shadow-xs ${
                      m.direction === "in"
                        ? "whitespace-pre-wrap rounded-tr-sm text-white"
                        : "rounded-tl-sm bg-white text-zinc-800"
                    }`}
                    style={m.direction === "in" ? { backgroundColor: color } : undefined}
                  >
                    {m.direction === "in" ? (
                      m.text
                    ) : (
                      <FormattedChatText
                        text={m.text}
                        contactName={contactName}
                        highlightKeywords={cfg?.highlightKeywords}
                        variant="light"
                      />
                    )}
                  </div>
                </div>
                {m.isFallback && (
                  <div className="max-w-[92%] space-y-2 rounded-xl border border-amber-200 bg-white p-2.5 shadow-2xs">
                    <div className="flex flex-wrap gap-1.5">
                      {fallback?.phone && (
                        <a
                          href={telHref ?? undefined}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-medium text-zinc-800 hover:bg-zinc-100"
                        >
                          <Phone className="h-3 w-3" />
                          {fallback.phone}
                        </a>
                      )}
                      {fallback?.email && (
                        <a
                          href={directMailtoHref ?? `mailto:${fallback.email}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-medium text-zinc-800 hover:bg-zinc-100"
                        >
                          <Mail className="h-3 w-3" />
                          {fallback.email}
                        </a>
                      )}
                      {whatsappVerifiedActive && fallback?.whatsappUrl && (
                        <button
                          type="button"
                          onClick={handleWhatsappBridge}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          <MessageCircle className="h-3 w-3" />
                          WhatsApp
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => openContactFormWithDraft()}
                      className="w-full rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white hover:opacity-95"
                      style={{ backgroundColor: color }}
                    >
                      Abrir formulário de contato
                    </button>
                  </div>
                )}
              </div>
            ))}
            {sending && (
              <div className="flex justify-start">
                <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-zinc-400 shadow-xs">
                  Digitando...
                </div>
              </div>
            )}
            {error && (
              <div className="space-y-1.5 rounded-xl border border-red-200 bg-red-50 p-2.5 text-center text-[11px] text-red-700">
                <p>{error}</p>
                <button
                  type="button"
                  onClick={() => openContactFormWithDraft()}
                  className="font-semibold underline"
                >
                  Enviar mensagem pelo formulário de contato
                </button>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-zinc-200 bg-white p-2.5">
            <input
              className="flex-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-400"
              placeholder="Digite sua mensagem..."
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={sending}
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-white disabled:opacity-50"
              style={{ backgroundColor: color }}
              aria-label="Enviar mensagem"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </>
      )}
    </div>
  );
}
