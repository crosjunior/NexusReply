const TZ = "America/Sao_Paulo";

const GENERIC_CONTACT_NAMES = new Set([
  "visitante",
  "cliente",
  "lead",
  "usuario",
  "usuário",
  "desconhecido",
  "contato",
  "anonimo",
  "anônimo",
]);

/** Retorna a hora atual (0..23) no fuso America/Sao_Paulo. */
export function getSaoPauloHour(refDate: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    hour: "2-digit",
    hour12: false,
  }).formatToParts(refDate);
  const raw = Number(parts.find((p) => p.type === "hour")?.value ?? "12");
  if (Number.isNaN(raw)) return 12;
  return raw === 24 ? 0 : raw;
}

/**
 * Extrai o primeiro nome limpo de `contactName`, ignorando telefones,
 * identificadores numéricos, handles (@user) sem nome humano ou placeholders genéricos.
 */
export function extractCleanFirstName(contactName?: string | null): string | null {
  if (!contactName) return null;
  const trimmed = contactName.trim();
  if (!trimmed) return null;

  // Ignora telefones / números puros ou quase puros (ex.: "+55 11 99999-0000", "5511999990000")
  const digits = trimmed.replace(/\D/g, "");
  const letters = trimmed.replace(/[^a-zA-ZÀ-ÖØ-öø-ÿ]/g, "");
  if (letters.length < 2 || digits.length >= letters.length) return null;

  // Ignora handles do Instagram (ex.: "@loja_oficial")
  if (trimmed.startsWith("@")) return null;

  const tokens = trimmed.split(/\s+/);
  for (const rawToken of tokens) {
    const cleaned = rawToken.replace(/^[^\p{L}]+|[^\p{L}-]+$/gu, "");
    if (!cleaned || cleaned.length < 2) continue;
    if (/\d/.test(cleaned)) continue;
    const lowerNorm = cleaned
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    if (GENERIC_CONTACT_NAMES.has(lowerNorm)) return null;
    if (cleaned === cleaned.toUpperCase() || cleaned === cleaned.toLowerCase()) {
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
    }
    return cleaned;
  }

  return null;
}

/**
 * Resolve a saudação adequada ("Bom dia", "Boa tarde" ou "Boa noite") em America/Sao_Paulo,
 * respeitando a saudação explicitamente enviada pelo cliente quando presente.
 */
export function resolveGreetingSalutation(opts: {
  hour?: number | null;
  userMessage?: string | null;
}): "Bom dia" | "Boa tarde" | "Boa noite" {
  const msgNorm = (opts.userMessage ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (/\bbom\s+dia\b/.test(msgNorm)) return "Bom dia";
  if (/\bboa\s+tarde\b/.test(msgNorm)) return "Boa tarde";
  if (/\bboa\s+noite\b/.test(msgNorm)) return "Boa noite";

  const h = typeof opts.hour === "number" && !Number.isNaN(opts.hour) ? opts.hour : getSaoPauloHour();
  if (h >= 5 && h < 12) return "Bom dia";
  if (h >= 12 && h < 18) return "Boa tarde";
  return "Boa noite";
}

/**
 * Gera a saudação inicial educada combinando horário de Brasília (ou saudação do cliente)
 * com o primeiro nome limpo do contato (ex.: "Boa tarde, Carlos!" ou "Boa tarde!").
 */
export function buildSessionGreeting(opts: {
  hour?: number | null;
  contactName?: string | null;
  userMessage?: string | null;
}): string {
  const salutation = resolveGreetingSalutation({
    hour: opts.hour,
    userMessage: opts.userMessage,
  });
  const firstName = extractCleanFirstName(opts.contactName);
  return firstName ? `${salutation}, ${firstName}!` : `${salutation}!`;
}
