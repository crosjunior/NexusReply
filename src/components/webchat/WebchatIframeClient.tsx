"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ImagePlus,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Phone,
  Send,
  X,
} from "lucide-react";
import {
  buildMailtoHref,
  toTelHref,
  type WebchatFallbackContact,
} from "@/lib/webchat/fallback-helpers";
import { FormattedChatText } from "@/components/chat/FormattedChatText";
import {
  buildWelcomeBackText,
  DEFAULT_WEBCHAT_GOVERNANCE,
  extractLeadFromMessages,
  formatChatTimestamp,
  getWebchatStorageKey,
  isRatingPromptMessage,
  isValidIdentifiedLead,
  isWelcomeBackText,
  loadPersistedWebchatState,
  savePersistedWebchatState,
  type ChatMsg,
  type IdentifiedLead,
  type QuickActionChip,
  type TermsAcceptanceRecord,
  type WebchatGovernanceConfig,
} from "./webchat-helpers";
import {
  AgentAvatarLightbox,
  SendTranscriptModal,
  StarRatingBar,
  TermsConsentGate,
  TermsModal,
  WhatsAppIcon,
  type TranscriptMessagePayload,
} from "./WebchatUiExtras";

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
  governance?: Partial<WebchatGovernanceConfig> | null;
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
  const [identifiedLead, setIdentifiedLead] = useState<IdentifiedLead | null>(null);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [showContactForm, setShowContactForm] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [showTranscriptModal, setShowTranscriptModal] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState<TermsAcceptanceRecord | null>(null);
  const [pendingConsentSend, setPendingConsentSend] = useState<{
    text: string;
    photo: { dataUrl: string; name: string; mime: string } | null;
  } | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [consentSubmitting, setConsentSubmitting] = useState(false);
  const [greetingCreatedAt] = useState<string>(() => new Date().toISOString());
  const [lastUserMessage, setLastUserMessage] = useState("");
  const [pendingPhoto, setPendingPhoto] = useState<{
    dataUrl: string;
    name: string;
    mime: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const storageHydratedRef = useRef(false);
  const restoredLocalCountRef = useRef(0);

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
    storageHydratedRef.current = false;
    restoredLocalCountRef.current = 0;

    const storageKey = getWebchatStorageKey(publicKey);
    const saved = loadPersistedWebchatState(storageKey);

    let vid: string;
    if (saved?.sessionId) {
      vid = saved.sessionId;
      try {
        window.localStorage.setItem(`nx_webchat_vid_${publicKey}`, vid);
      } catch {
        // ignore
      }
    } else {
      vid = createVisitorId(publicKey);
    }
    setVisitorId(vid);

    let restoredLead: IdentifiedLead | null = saved?.identifiedLead ?? null;
    if (saved) {
      if (saved.termsAccepted) {
        setTermsAccepted(saved.termsAccepted);
      }
      const restoredMessages: ChatMsg[] = [...saved.messages];
      if (!restoredLead && restoredMessages.length > 0) {
        restoredLead = extractLeadFromMessages(restoredMessages, null, null);
      }
      if (restoredLead) {
        setIdentifiedLead(restoredLead);
        setContactName(restoredLead.name);
      }
      if (restoredMessages.length > 0 && restoredLead?.name) {
        const lastMsg = restoredMessages[restoredMessages.length - 1];
        if (!lastMsg?.isWelcomeBack && !isWelcomeBackText(lastMsg?.text || "")) {
          restoredMessages.push({
            id: `welcome-back-${Date.now()}`,
            direction: "out",
            text: buildWelcomeBackText(restoredLead.name),
            createdAt: new Date().toISOString(),
            isWelcomeBack: true,
          });
        }
      }
      if (restoredMessages.length > 0) {
        restoredLocalCountRef.current = saved.messages.length;
        setMsgs(restoredMessages);
      }
    }
    storageHydratedRef.current = true;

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
          identifiedLead?: { name?: string | null; email?: string | null } | null;
          messages?: Array<{
            id: string;
            direction: "in" | "out";
            text?: string | null;
            created_at?: string | null;
            createdAt?: string | null;
          }>;
        }>(r),
      )
      .then((data) => {
        if (data?.contactName) setContactName(data.contactName);
        if (isValidIdentifiedLead(data?.identifiedLead)) {
          const validLead = {
            name: data.identifiedLead.name.trim(),
            email: data.identifiedLead.email.trim().toLowerCase(),
          };
          setIdentifiedLead(validLead);
          setContactName(validLead.name);
        }
        if (Array.isArray(data?.messages) && data.messages.length > 0) {
          const fallbackIso = new Date().toISOString();
          const serverMsgs: ChatMsg[] = data.messages
            .filter((m) => m.text)
            .map((m) => ({
              id: m.id,
              direction: m.direction,
              text: String(m.text),
              createdAt: m.created_at || m.createdAt || fallbackIso,
              isRatingPrompt: m.direction === "out" ? isRatingPromptMessage({ text: String(m.text) }) : undefined,
            }));

          const detectedLead = extractLeadFromMessages(
            serverMsgs,
            isValidIdentifiedLead(data?.identifiedLead)
              ? { name: data.identifiedLead.name.trim(), email: data.identifiedLead.email.trim().toLowerCase() }
              : restoredLead,
            data?.contactName ?? restoredLead?.name ?? null,
          );
          if (detectedLead) {
            setIdentifiedLead(detectedLead);
            setContactName(detectedLead.name);
          }

          if (restoredLocalCountRef.current === 0) {
            const finalMsgs = [...serverMsgs];
            const leadName = detectedLead?.name || restoredLead?.name;
            if (leadName && finalMsgs.length > 0) {
              const last = finalMsgs[finalMsgs.length - 1];
              if (!last?.isWelcomeBack && !isWelcomeBackText(last?.text || "")) {
                finalMsgs.push({
                  id: `welcome-back-${Date.now()}`,
                  direction: "out",
                  text: buildWelcomeBackText(leadName),
                  createdAt: new Date().toISOString(),
                  isWelcomeBack: true,
                });
              }
            }
            setMsgs(finalMsgs);
          }
        }
      })
      .catch(() => {});
  }, [publicKey]);

  useEffect(() => {
    if (!publicKey || !storageHydratedRef.current || !visitorId) return;
    const detected = extractLeadFromMessages(msgs, identifiedLead, contactName);
    if (
      detected &&
      (!identifiedLead ||
        identifiedLead.name !== detected.name ||
        identifiedLead.email !== detected.email)
    ) {
      setIdentifiedLead(detected);
      if (!contactName) setContactName(detected.name);
    }
    savePersistedWebchatState(getWebchatStorageKey(publicKey), {
      sessionId: visitorId,
      messages: msgs,
      identifiedLead: detected ?? identifiedLead,
      termsAccepted,
      updatedAt: new Date().toISOString(),
    });
  }, [publicKey, visitorId, msgs, identifiedLead, contactName, termsAccepted]);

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

  const isLeadIdentified = isValidIdentifiedLead(identifiedLead);

  const governance: WebchatGovernanceConfig = {
    requireTermsAcceptance: Boolean(cfg?.governance?.requireTermsAcceptance),
    showTermsLink: cfg?.governance?.showTermsLink !== false,
    allowEmailTranscript: cfg?.governance?.allowEmailTranscript !== false,
    termsVersion: cfg?.governance?.termsVersion?.trim() || DEFAULT_WEBCHAT_GOVERNANCE.termsVersion,
    termsTitle: cfg?.governance?.termsTitle?.trim() || DEFAULT_WEBCHAT_GOVERNANCE.termsTitle,
    termsContent: cfg?.governance?.termsContent?.trim() || DEFAULT_WEBCHAT_GOVERNANCE.termsContent,
  };

  const hasAcceptedCurrentTerms = Boolean(
    termsAccepted?.accepted && termsAccepted.version === governance.termsVersion,
  );
  const needsTermsAcceptance = governance.requireTermsAcceptance && !hasAcceptedCurrentTerms;

  function processImageFile(file: File) {
    if (!file.type.startsWith("image/")) {
      setError("Apenas arquivos de imagem são suportados.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("A foto deve ter no máximo 5 MB.");
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPendingPhoto({
        dataUrl: String(reader.result || ""),
        name: file.name || "imagem-colada.png",
        mime: file.type || "image/png",
      });
      setError(null);
    };
    reader.readAsDataURL(file);
  }

  function handlePhotoSelected(e: React.ChangeEvent<HTMLInputElement>) {
    if (!isLeadIdentified) return;
    const file = e.target.files?.[0];
    if (!file) return;
    processImageFile(file);
  }

  function handlePaste(e: React.ClipboardEvent) {
    if (!isLeadIdentified || sending) return;
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item && item.type && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          processImageFile(file);
          return;
        }
      }
    }
  }

  function handleStarRating(messageId: string, rating: number) {
    if (sending) return;
    setMsgs((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, selectedRating: rating } : m)),
    );
    void sendPayload(`${rating} ⭐`);
  }

  async function executeSendPayload(
    rawText: string,
    photoOverride?: { dataUrl: string; name: string; mime: string } | null,
  ) {
    const text = rawText.trim();
    const photo = photoOverride !== undefined ? photoOverride : pendingPhoto;
    if ((!text && !photo) || sending || !publicKey) return;
    const activeVisitorId = visitorId || createVisitorId(publicKey);
    if (!visitorId) setVisitorId(activeVisitorId);

    setDraft("");
    setPendingPhoto(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setError(null);
    if (text) setLastUserMessage(text);
    setSending(true);
    const sentAt = new Date().toISOString();
    setMsgs((prev) => [
      ...prev.map((m) => (m.quickActions ? { ...m, quickActions: undefined } : m)),
      {
        id: `tmp-${Date.now()}`,
        direction: "in",
        text: text || "Foto anexada",
        createdAt: sentAt,
        attachmentUrl: photo?.dataUrl ?? null,
      },
    ]);

    try {
      const res = await fetch("/api/public/webchat/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: publicKey,
          visitorId: activeVisitorId,
          text: text || "Enviei uma foto.",
          ...(photo
            ? {
                attachmentDataUrl: photo.dataUrl,
                attachmentName: photo.name,
                attachmentMime: photo.mime,
              }
            : {}),
        }),
      });
      const json = await parseJsonSafe<{
        ok?: boolean;
        reply?: string | null;
        quickActions?: QuickActionChip[];
        visitorId?: string;
        contactName?: string | null;
        identifiedLead?: { name?: string | null; email?: string | null } | null;
        isRatingPrompt?: boolean;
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
        if (isValidIdentifiedLead(json?.identifiedLead)) {
          const validLead = {
            name: json.identifiedLead.name.trim(),
            email: json.identifiedLead.email.trim().toLowerCase(),
          };
          setIdentifiedLead(validLead);
          setContactName(validLead.name);
        }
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
          const ratingPrompt = Boolean(json.isRatingPrompt) || isRatingPromptMessage({ text: json.reply });
          setMsgs((prev) => [
            ...prev,
            {
              id: `bot-${Date.now()}`,
              direction: "out",
              text: json.reply!,
              createdAt: new Date().toISOString(),
              isFallback: Boolean(json.aiFallback || json.aiUnavailable),
              quickActions: Array.isArray(json.quickActions) ? json.quickActions : undefined,
              isRatingPrompt: ratingPrompt || undefined,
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

  async function sendPayload(rawText: string) {
    const text = rawText.trim();
    const photo = pendingPhoto;
    if ((!text && !photo) || sending || !publicKey) return;

    if (needsTermsAcceptance) {
      setPendingConsentSend({ text, photo });
      setConsentChecked(false);
      return;
    }

    await executeSendPayload(text, photo);
  }

  async function handleAcceptTermsAndSend() {
    if (!pendingConsentSend || !consentChecked || consentSubmitting || !publicKey) return;
    const pending = pendingConsentSend;
    const activeVisitorId = visitorId || createVisitorId(publicKey);
    if (!visitorId) setVisitorId(activeVisitorId);

    setConsentSubmitting(true);
    let resolvedAcceptedAt = new Date().toISOString();
    let resolvedVersion = governance.termsVersion;

    try {
      const res = await fetch("/api/public/webchat/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publicKey,
          sessionId: activeVisitorId,
          channel: "webchat",
          ...(identifiedLead?.name ? { leadName: identifiedLead.name } : {}),
          ...(identifiedLead?.email ? { leadEmail: identifiedLead.email } : {}),
          termsVersion: governance.termsVersion,
        }),
      });
      const json = await parseJsonSafe<{
        ok?: boolean;
        acceptedAt?: string;
        termsVersion?: string;
      }>(res);
      if (json?.acceptedAt) resolvedAcceptedAt = json.acceptedAt;
      if (json?.termsVersion) resolvedVersion = json.termsVersion;
    } catch {
      // Continua com registro local para não bloquear o envio do cliente
    }

    const record: TermsAcceptanceRecord = {
      accepted: true,
      version: resolvedVersion,
      acceptedAt: resolvedAcceptedAt,
    };
    setTermsAccepted(record);
    savePersistedWebchatState(getWebchatStorageKey(publicKey), {
      sessionId: activeVisitorId,
      messages: msgs,
      identifiedLead,
      termsAccepted: record,
      updatedAt: new Date().toISOString(),
    });
    setPendingConsentSend(null);
    setConsentChecked(false);
    setConsentSubmitting(false);

    await executeSendPayload(pending.text, pending.photo);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    await sendPayload(draft);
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
      if (isValidIdentifiedLead({ name, email })) {
        setIdentifiedLead({ name, email: email.toLowerCase() });
        setContactName(name);
      }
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

  const agentTitle = cfg?.title || "Atendimento Online";
  const agentSubtitle =
    fallback?.unitName && fallback.unitName.trim().toLowerCase() !== agentTitle.trim().toLowerCase()
      ? fallback.unitName
      : showContactForm || cfg?.aiAvailable === false
        ? "Central de Atendimento"
        : "Atendimento Oficial";

  const showGreetingBubble = Boolean(
    cfg?.greeting &&
      !(msgs[0]?.direction === "out" && msgs[0]?.text.trim() === cfg.greeting.trim()),
  );

  const transcriptMessages: TranscriptMessagePayload[] = [
    ...(showGreetingBubble && cfg?.greeting
      ? [{ role: "assistant" as const, text: cfg.greeting, createdAt: greetingCreatedAt }]
      : []),
    ...msgs.map((m) => ({
      role: (m.direction === "in" ? "user" : "assistant") as "user" | "assistant",
      text: m.text,
      createdAt: m.createdAt,
    })),
  ];

  return (
    <div className="flex h-screen flex-col bg-white" onPaste={handlePaste}>
      <header className="flex items-center justify-between gap-2 px-3.5 py-3 text-white" style={{ backgroundColor: color }}>
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowAvatarModal(true)}
            aria-label="Ver foto do agente"
            title="Ver foto do agente"
            className="group relative shrink-0 cursor-pointer rounded-full focus:outline-none focus:ring-2 focus:ring-white/75"
          >
            {cfg?.avatarUrl && !avatarBroken ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={cfg.avatarUrl}
                alt={agentTitle}
                onError={() => setAvatarBroken(true)}
                className="h-9 w-9 aspect-square rounded-full bg-white/15 object-cover ring-2 ring-white/35 transition-transform duration-150 group-hover:scale-105 group-hover:ring-white/80"
              />
            ) : (
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 ring-2 ring-white/25 transition-transform duration-150 group-hover:scale-105 group-hover:ring-white/70">
                <MessageSquare className="h-4 w-4" />
              </span>
            )}
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-bold leading-tight">{agentTitle}</h1>
            <p className="truncate text-[11px] text-white/85">
              {showContactForm || cfg?.aiAvailable === false ? "Central de Atendimento" : "Online agora"}
            </p>
          </div>
        </div>
        {(governance.allowEmailTranscript || whatsappVerifiedActive) && (
          <div className="flex shrink-0 items-center gap-1.5">
            {governance.allowEmailTranscript && (
              <button
                type="button"
                onClick={() => setShowTranscriptModal(true)}
                title="Enviar conversa por e-mail"
                aria-label="Enviar conversa por e-mail"
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/20 text-white shadow-xs transition hover:scale-105 hover:bg-white/30 focus:outline-none focus:ring-2 focus:ring-white/75"
              >
                <Mail className="h-4 w-4" />
              </button>
            )}
            {whatsappVerifiedActive && (
              <button
                type="button"
                onClick={handleWhatsappBridge}
                title="Continuar no WhatsApp"
                aria-label="Continuar no WhatsApp"
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#25D366] text-white shadow-xs transition hover:scale-105 hover:bg-[#1ebe5d] focus:outline-none focus:ring-2 focus:ring-white/75"
              >
                <WhatsAppIcon className="h-5 w-5" />
              </button>
            )}
          </div>
        )}
      </header>

      <AgentAvatarLightbox
        open={showAvatarModal}
        onClose={() => setShowAvatarModal(false)}
        avatarUrl={cfg?.avatarUrl ?? null}
        avatarBroken={avatarBroken}
        title={agentTitle}
        subtitle={agentSubtitle}
        primaryColor={color}
      />

      <SendTranscriptModal
        open={showTranscriptModal}
        onClose={() => setShowTranscriptModal(false)}
        primaryColor={color}
        identifiedLead={identifiedLead}
        publicKey={publicKey}
        sessionId={visitorId || createVisitorId(publicKey)}
        messages={transcriptMessages}
        termsAccepted={termsAccepted}
        onLeadUpdated={(lead) => {
          setIdentifiedLead(lead);
          setContactName(lead.name);
        }}
      />

      <TermsConsentGate
        open={Boolean(pendingConsentSend)}
        checked={consentChecked}
        submitting={consentSubmitting}
        primaryColor={color}
        onCheckedChange={setConsentChecked}
        onOpenTerms={() => setShowTermsModal(true)}
        onAcceptAndSend={handleAcceptTermsAndSend}
        onCancel={() => {
          setPendingConsentSend(null);
          setConsentChecked(false);
        }}
      />

      <TermsModal
        open={showTermsModal}
        onClose={() => setShowTermsModal(false)}
        title={governance.termsTitle}
        version={governance.termsVersion}
        content={governance.termsContent}
        primaryColor={color}
        acceptedAt={hasAcceptedCurrentTerms ? termsAccepted?.acceptedAt : null}
      />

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
            {showGreetingBubble && cfg?.greeting && (
              <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-zinc-800 shadow-xs">
                <FormattedChatText
                  text={cfg.greeting}
                  contactName={contactName}
                  highlightKeywords={cfg.highlightKeywords}
                  variant="light"
                />
                <div className="mt-1 text-left text-[10px] leading-none tabular-nums text-zinc-400">
                  {formatChatTimestamp(greetingCreatedAt)}
                </div>
              </div>
            )}
            {msgs.map((m, msgIdx) => {
              const showRatingBar =
                m.direction === "out" &&
                (isRatingPromptMessage(m) || typeof m.selectedRating === "number");
              let inferredRating: number | null =
                typeof m.selectedRating === "number" ? m.selectedRating : null;
              let answeredAfter = false;
              if (showRatingBar && inferredRating === null) {
                const nextUserMsg = msgs.slice(msgIdx + 1).find((next) => next.direction === "in");
                if (nextUserMsg) {
                  answeredAfter = true;
                  const match = nextUserMsg.text.trim().match(/^([1-5])(?:\s*(?:⭐|estrelas?))?$/i);
                  if (match) inferredRating = Number(match[1]);
                }
              }

              return (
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
                        <>
                          {m.text}
                          {m.attachmentUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={m.attachmentUrl}
                              alt="Foto anexada"
                              className="mt-1.5 max-h-40 max-w-[200px] rounded-lg object-cover"
                            />
                          )}
                        </>
                      ) : (
                        <>
                          <FormattedChatText
                            text={m.text}
                            contactName={contactName}
                            highlightKeywords={cfg?.highlightKeywords}
                            variant="light"
                          />
                          {showRatingBar && (
                            <StarRatingBar
                              selectedRating={inferredRating}
                              disabled={sending || answeredAfter}
                              onSelect={(rating) => handleStarRating(m.id, rating)}
                            />
                          )}
                        </>
                      )}
                      {m.createdAt && (
                        <div
                          className={`mt-1 text-[10px] leading-none tabular-nums ${
                            m.direction === "in" ? "text-right text-white/75" : "text-left text-zinc-400"
                          }`}
                        >
                          {formatChatTimestamp(m.createdAt)}
                        </div>
                      )}
                    </div>
                  </div>
                {m.direction === "out" && m.quickActions && m.quickActions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {m.quickActions.map((qa, idx) => (
                      <button
                        key={`${m.id}-qa-${idx}`}
                        type="button"
                        disabled={sending}
                        onClick={() => sendPayload(qa.payload)}
                        className="rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 shadow-2xs transition hover:border-zinc-400 hover:bg-zinc-50 disabled:opacity-50"
                      >
                        {qa.label}
                      </button>
                    ))}
                  </div>
                )}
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
              );
            })}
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

          {pendingPhoto && (
            <div className="flex items-center gap-2 border-t border-zinc-200 bg-zinc-50 px-3 py-1.5 text-[11px] text-zinc-700">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={pendingPhoto.dataUrl}
                alt="Prévia da foto"
                className="h-8 w-8 rounded-md border border-zinc-200 object-cover"
              />
              <span className="min-w-0 flex-1 truncate">{pendingPhoto.name}</span>
              <button
                type="button"
                onClick={() => {
                  setPendingPhoto(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                aria-label="Remover foto"
                className="rounded p-1 text-zinc-500 hover:bg-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-zinc-200 bg-white p-2.5">
            {isLeadIdentified && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handlePhotoSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-600 transition hover:bg-zinc-100 disabled:opacity-50"
                  aria-label="Anexar foto"
                  title="Anexar foto (ou cole com Ctrl+V)"
                >
                  <ImagePlus className="h-4 w-4" />
                </button>
              </>
            )}
            <input
              className="flex-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-400"
              placeholder={
                isLeadIdentified
                  ? "Digite sua mensagem ou cole uma imagem..."
                  : "Digite sua mensagem..."
              }
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={sending}
            />
            <button
              type="submit"
              disabled={sending || (!draft.trim() && !pendingPhoto)}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-white disabled:opacity-50"
              style={{ backgroundColor: color }}
              aria-label="Enviar mensagem"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </>
      )}

      {governance.showTermsLink && (
        <div className="border-t border-zinc-100 bg-zinc-50/90 px-3 py-1.5 text-center">
          <button
            type="button"
            onClick={() => setShowTermsModal(true)}
            className="cursor-pointer text-[10.5px] font-medium text-zinc-500 underline underline-offset-2 transition hover:text-zinc-800"
          >
            Termos de Privacidade e Aviso de IA
          </button>
        </div>
      )}
    </div>
  );
}
