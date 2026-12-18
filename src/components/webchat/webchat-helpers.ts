export interface IdentifiedLead {
  name: string;
  email: string;
}

export interface WebchatGovernanceConfig {
  requireTermsAcceptance: boolean;
  showTermsLink: boolean;
  allowEmailTranscript: boolean;
  termsVersion: string;
  termsTitle: string;
  termsContent: string;
}

export interface TermsAcceptanceRecord {
  accepted: boolean;
  version: string;
  acceptedAt: string;
}

export const DEFAULT_WEBCHAT_GOVERNANCE: WebchatGovernanceConfig = {
  requireTermsAcceptance: false,
  showTermsLink: true,
  allowEmailTranscript: true,
  termsVersion: "1.0",
  termsTitle: "Termos de Privacidade e Aviso de IA",
  termsContent:
    "Este canal de atendimento utiliza um assistente virtual autônomo baseado em inteligência artificial para agilizar o suporte inicial.\n\n" +
    "1. Aviso de Inteligência Artificial: As respostas fornecidas podem conter imprecisões e estão sujeitas a revisão e validação por nossa equipe humana. Informações contratuais, financeiras ou clínicas definitivas devem ser confirmadas diretamente com um atendente.\n\n" +
    "2. Privacidade e Proteção de Dados (LGPD): Os dados informados neste chat (como nome, e-mail, telefone e histórico da conversa) são utilizados exclusivamente para atendimento, registro de solicitações e melhoria da experiência de suporte.",
};

export interface QuickActionChip {
  label: string;
  payload: string;
}

export interface ChatMsg {
  id: string;
  direction: "in" | "out";
  text: string;
  createdAt: string;
  isFallback?: boolean;
  attachmentUrl?: string | null;
  quickActions?: QuickActionChip[];
  isRatingPrompt?: boolean;
  selectedRating?: number | null;
  isWelcomeBack?: boolean;
}

export interface PersistedWebchatState {
  sessionId: string;
  messages: ChatMsg[];
  identifiedLead: IdentifiedLead | null;
  termsAccepted?: TermsAcceptanceRecord | null;
  updatedAt: string;
}

export function formatChatTimestamp(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const RATING_PROMPT_RE =
  /avaliar.*estrelas|1 a 5 estrelas|nota de 1 a 5|avalie.*atendimento.*1.*5|de 1 a 5/i;
const ASK_NAME_RE =
  /qual\s+(?:é\s+|o\s+)?seu\s+nome|como\s+posso\s+te\s+chamar|informe\s+seu\s+nome|seu\s+nome\s+completo|me\s+diga\s+seu\s+nome/i;
const GENERIC_NAMES = new Set([
  "visitante",
  "visitante do site",
  "lead",
  "cliente",
  "usuario",
  "usuário",
  "anonimo",
  "anônimo",
  "contato",
  "teste",
]);

export function isRatingPromptMessage(msg: { isRatingPrompt?: boolean; text?: string }): boolean {
  if (msg.isRatingPrompt) return true;
  return RATING_PROMPT_RE.test(msg.text || "");
}

export function isValidEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return EMAIL_RE.test(email.trim());
}

export function isValidLeadName(name: string | null | undefined): boolean {
  if (!name) return false;
  const clean = name.trim();
  if (clean.length < 2 || clean.length > 80) return false;
  if (EMAIL_RE.test(clean) || /\d{3,}/.test(clean)) return false;
  const normalized = clean
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return !GENERIC_NAMES.has(normalized);
}

export function isValidIdentifiedLead(
  lead: { name?: string | null; email?: string | null } | null | undefined,
): lead is IdentifiedLead {
  if (!lead) return false;
  return isValidLeadName(lead.name) && isValidEmail(lead.email);
}

function cleanExtractedName(raw: string): string | null {
  const trimmed = raw
    .replace(/^(?:ol[aá]|oi|bom dia|boa tarde|boa noite)[,!.\s-]*/i, "")
    .replace(/^(?:meu nome [eé]|me chamo|sou o|sou a|sou|nome:?)\s+/i, "")
    .replace(/[,.;:!?-]+$/g, "")
    .trim();
  if (!trimmed) return null;
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 5) return null;
  // Rejeita frases comuns que não são nomes
  if (/^(sim|n[aã]o|ok|obrigado|obrigada|quero|preciso|gostaria|qual|onde|quando)\b/i.test(trimmed)) {
    return null;
  }
  const candidate = words.join(" ");
  return isValidLeadName(candidate) ? candidate : null;
}

export function extractLeadFromMessages(
  messages: Array<{ direction: "in" | "out"; text: string }>,
  existingLead?: IdentifiedLead | null,
  knownContactName?: string | null,
): IdentifiedLead | null {
  let name: string | null = isValidLeadName(existingLead?.name)
    ? existingLead!.name.trim()
    : isValidLeadName(knownContactName)
      ? knownContactName!.trim()
      : null;
  let email: string | null = isValidEmail(existingLead?.email)
    ? existingLead!.email.trim().toLowerCase()
    : null;

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.direction !== "in") continue;
    const text = (m.text || "").trim();
    if (!text) continue;

    const emailMatch = text.match(EMAIL_RE);
    if (emailMatch) {
      email = emailMatch[0].toLowerCase();
      // Se o usuário enviou "Nome, email@..." ou "Nome - email@..." na mesma mensagem
      if (!name) {
        const beforeEmail = text.slice(0, emailMatch.index).replace(/\b(?:e-?mail|contato)\s*:?\s*$/i, "").trim();
        const extracted = cleanExtractedName(beforeEmail);
        if (extracted) name = extracted;
      }
    }

    if (!name) {
      const explicitName = text.match(
        /(?:meu nome [eé]|me chamo|sou o|sou a|nome\s*:)\s*([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ\s'-]{1,50})/i,
      );
      if (explicitName?.[1]) {
        const beforeStop = explicitName[1].split(/[,.;!?\n]|(?:\s+(?:e\s+meu|meu\s+e-?mail|e-?mail|telefone|whatsapp)\b)/i)[0] ?? "";
        const extracted = cleanExtractedName(beforeStop);
        if (extracted) name = extracted;
      }
    }

    if (!name && i > 0) {
      const prev = messages[i - 1];
      if (prev?.direction === "out" && ASK_NAME_RE.test(prev.text || "") && !emailMatch) {
        const extracted = cleanExtractedName(text);
        if (extracted) name = extracted;
      }
    }
  }

  if (name && email && isValidLeadName(name) && isValidEmail(email)) {
    return { name, email };
  }
  return null;
}

export function getWebchatStorageKey(identifier: string): string {
  return `nexus_webchat_v1_${identifier}`;
}

export function loadPersistedWebchatState(storageKey: string): PersistedWebchatState | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedWebchatState>;
    if (!parsed || typeof parsed !== "object") return null;
    const sessionId = typeof parsed.sessionId === "string" && parsed.sessionId.length >= 6 ? parsed.sessionId : "";
    const fallbackUpdatedAt = typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString();
    const messages = Array.isArray(parsed.messages)
      ? parsed.messages
          .filter(
            (m): m is ChatMsg =>
              Boolean(m) &&
              typeof m.id === "string" &&
              (m.direction === "in" || m.direction === "out") &&
              typeof m.text === "string",
          )
          .map((m) => ({
            ...m,
            createdAt:
              typeof m.createdAt === "string" && m.createdAt.trim()
                ? m.createdAt
                : fallbackUpdatedAt,
          }))
      : [];
    const identifiedLead = isValidIdentifiedLead(parsed.identifiedLead)
      ? { name: parsed.identifiedLead.name.trim(), email: parsed.identifiedLead.email.trim().toLowerCase() }
      : null;
    const rawTerms = parsed.termsAccepted;
    const termsAccepted: TermsAcceptanceRecord | null =
      rawTerms &&
      typeof rawTerms === "object" &&
      rawTerms.accepted === true &&
      typeof rawTerms.version === "string" &&
      rawTerms.version.trim().length > 0 &&
      typeof rawTerms.acceptedAt === "string" &&
      rawTerms.acceptedAt.trim().length > 0
        ? {
            accepted: true,
            version: rawTerms.version.trim(),
            acceptedAt: rawTerms.acceptedAt.trim(),
          }
        : null;
    if (!sessionId && messages.length === 0 && !identifiedLead && !termsAccepted) return null;
    return {
      sessionId,
      messages,
      identifiedLead,
      termsAccepted,
      updatedAt: fallbackUpdatedAt,
    };
  } catch {
    return null;
  }
}

export function savePersistedWebchatState(storageKey: string, state: PersistedWebchatState): void {
  try {
    const trimmedMessages = state.messages.slice(-60).map((m) => ({
      ...m,
      createdAt: m.createdAt || new Date().toISOString(),
      // Evita estourar quota do localStorage com data URLs gigantes
      attachmentUrl: m.attachmentUrl && m.attachmentUrl.startsWith("data:") ? null : m.attachmentUrl ?? null,
    }));
    const payload: PersistedWebchatState = {
      sessionId: state.sessionId,
      messages: trimmedMessages,
      identifiedLead: state.identifiedLead,
      termsAccepted: state.termsAccepted ?? null,
      updatedAt: state.updatedAt || new Date().toISOString(),
    };
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // Silencioso em navegação privada / quota excedida
  }
}

export function buildWelcomeBackText(fullName: string): string {
  const firstName = fullName.trim().split(/\s+/)[0] || fullName.trim();
  return `Olá novamente, **${firstName}**! Que bom ter você de volta 🤝 Como posso te ajudar hoje?`;
}

export function isWelcomeBackText(text: string): boolean {
  return /^Ol[aá]\s+novamente,/i.test((text || "").trim());
}
