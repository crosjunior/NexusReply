/**
 * Helpers puros de contingência e canais alternativos do Chatbot do Site.
 * Sem dependência de "server-only" para permitir reuso no cliente e em testes unitários.
 */

export interface WebchatFallbackContact {
  unitName: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  whatsappActive: boolean;
  whatsappNumber: string | null;
  whatsappDisplay: string | null;
  whatsappUrl: string | null;
}

export function normalizePhoneDigits(raw?: string | null): string {
  return String(raw ?? "").replace(/\D/g, "");
}

/**
 * Compara dois números de telefone considerando variação com/sem DDI 55 (Brasil)
 * e dígitos finais (10 ou 11 dígitos).
 */
export function matchPhoneDigits(a?: string | null, b?: string | null): boolean {
  const da = normalizePhoneDigits(a);
  const db = normalizePhoneDigits(b);
  if (!da || !db) return false;
  if (da === db) return true;

  const stripBr = (d: string) => (d.startsWith("55") && d.length >= 12 ? d.slice(2) : d);
  const sa = stripBr(da);
  const sb = stripBr(db);
  if (sa === sb) return true;

  // Tolerância para 9º dígito quando ambos têm pelo menos 10 dígitos e mesmo DDD
  if (sa.length >= 10 && sb.length >= 10 && sa.slice(0, 2) === sb.slice(0, 2) && sa.slice(-8) === sb.slice(-8)) {
    return true;
  }

  return false;
}

export function formatPhoneDisplay(raw?: string | null): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  // Se já veio formatado com parênteses ou hífen, preserva
  if (/[()-]/.test(trimmed)) return trimmed;

  const digits = normalizePhoneDigits(trimmed);
  if (!digits) return null;

  if (digits.startsWith("55") && digits.length === 13) {
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 9)}-${digits.slice(9)}`;
  }
  if (digits.startsWith("55") && digits.length === 12) {
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 8)}-${digits.slice(8)}`;
  }
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return trimmed;
}

export function toTelHref(phone?: string | null): string | null {
  const digits = normalizePhoneDigits(phone);
  if (!digits) return null;
  return `tel:${digits.startsWith("55") ? `+${digits}` : digits}`;
}

export function buildMailtoHref(opts: {
  email?: string | null;
  subject?: string;
  body?: string;
}): string | null {
  const email = opts.email?.trim();
  if (!email || !email.includes("@")) return null;
  const params = new URLSearchParams();
  if (opts.subject?.trim()) params.set("subject", opts.subject.trim());
  if (opts.body?.trim()) params.set("body", opts.body.trim());
  const qs = params.toString();
  return qs ? `mailto:${email}?${qs}` : `mailto:${email}`;
}

/**
 * Monta uma resposta amigável e orientada a solução quando a IA está indisponível.
 * REGRA OBRIGATÓRIA: só menciona WhatsApp se `whatsappActive` for estritamente `true`.
 */
export function buildFallbackAttendanceReply(opts: {
  contact: WebchatFallbackContact;
  includeFormHint?: boolean;
}): string {
  const { contact, includeFormHint = true } = opts;
  const channels: string[] = [];

  if (contact.whatsappActive && contact.whatsappDisplay) {
    channels.push(`• WhatsApp: ${contact.whatsappDisplay}`);
  }
  if (contact.phone) {
    channels.push(`• Telefone: ${contact.phone}`);
  }
  if (contact.email) {
    channels.push(`• E-mail: ${contact.email}`);
  }

  const lines: string[] = [
    `No momento nosso assistente virtual está passando por uma instabilidade, mas não se preocupe — você pode falar diretamente com a equipe de ${contact.unitName}:`,
  ];

  if (channels.length > 0) {
    lines.push("", ...channels);
  }

  if (includeFormHint) {
    lines.push(
      "",
      "Você também pode preencher o formulário de contato logo abaixo para enviar sua mensagem diretamente ao nosso atendimento geral.",
    );
  } else {
    lines.push("", "Sua mensagem já foi registrada e nossa equipe retornará em breve.");
  }

  return lines.join("\n");
}
