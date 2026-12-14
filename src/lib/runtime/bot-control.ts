import { DEFAULT_FEATURE_CONFIG } from "../workspace/feature-keys";

export type ControlCommand = "off" | "on";

export interface OutgoingEchoClassification {
  kind: "bot_echo" | "already_recorded" | "command_off" | "command_on" | "human_message";
  shouldRecord: boolean;
  shouldPauseBot: boolean;
  shouldResumeBot: boolean;
}

/**
 * Normaliza texto para comparação de comandos e frases de opt-out:
 * remove acentos, pontuação e espaços extras em minúsculas.
 */
function normalizePhrase(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Interpreta comandos internos de controle do bot (`#off` / `#on`).
 * Aceita apenas o comando isolado (case-insensitive, ignorando espaços).
 */
export function parseControlCommand(text: string | null | undefined): ControlCommand | null {
  if (!text) return null;
  const normalized = text.trim().toLowerCase();
  if (normalized === "#off") return "off";
  if (normalized === "#on") return "on";
  return null;
}

/**
 * Detecta intenção clara de opt-out LGPD sem falsos positivos em frases comuns.
 * Palavras curtas (1-2 termos, ex.: "SAIR", "PARAR", "CANCELAR") exigem que a
 * mensagem inteira corresponda ao comando; frases longas (3+ termos, ex.:
 * "NÃO QUERO MAIS RECEBER") aceitam correspondência exata ou prefixo de frase inteira.
 */
export function matchesOptOutPhrase(
  text: string | null | undefined,
  keywords?: readonly string[] | null,
): boolean {
  if (!text) return false;
  const normText = normalizePhrase(text);
  if (!normText) return false;

  const list =
    keywords && keywords.length > 0
      ? keywords
      : DEFAULT_FEATURE_CONFIG.optout_keywords;

  for (const rawKw of list) {
    const normKw = normalizePhrase(rawKw);
    if (!normKw) continue;
    if (normText === normKw) return true;

    const wordCount = normKw.split(" ").length;
    if (wordCount >= 3 && normText.startsWith(`${normKw} `)) {
      return true;
    }
  }
  return false;
}

/**
 * Indica se o atendimento automatizado está pausado para a conversa.
 * - `closed`: nunca está pausado por humano (nova mensagem reabre conforme regras).
 * - `bot_paused_until` preenchido: pausado somente enquanto timestamp > `now`.
 * - `human` sem `bot_paused_until`: pausado indefinidamente (ex.: `#off` ou handoff manual).
 */
export function isBotPaused(
  conv: { status?: string | null; bot_paused_until?: string | null } | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!conv) return false;
  if (conv.status === "closed") return false;
  if (conv.bot_paused_until) {
    const untilMs = Date.parse(conv.bot_paused_until);
    if (!Number.isNaN(untilMs)) {
      return untilMs > now.getTime();
    }
  }
  return conv.status === "human";
}

/** Indica se o contato possui registro ativo de opt-out LGPD. */
export function isContactOptedOut(
  contact: { opted_out_at?: string | null } | null | undefined,
): boolean {
  return Boolean(contact?.opted_out_at);
}

/**
 * Classifica um evento de saída (`fromMe` no WhatsApp / `isEcho` no Instagram)
 * distinguindo eco do próprio bot, mensagem já gravada pela Inbox, comandos `#off`/`#on`
 * e intervenção humana real pelo aparelho/app conectado.
 */
export function classifyOutgoingEcho(opts: {
  existingMessageSource?: string | null;
  text?: string | null;
  botControlEnabled: boolean;
}): OutgoingEchoClassification {
  if (opts.existingMessageSource === "bot") {
    return {
      kind: "bot_echo",
      shouldRecord: false,
      shouldPauseBot: false,
      shouldResumeBot: false,
    };
  }

  if (opts.existingMessageSource === "agent" || opts.existingMessageSource === "system") {
    return {
      kind: "already_recorded",
      shouldRecord: false,
      shouldPauseBot: false,
      shouldResumeBot: false,
    };
  }

  if (!opts.botControlEnabled) {
    return {
      kind: "human_message",
      shouldRecord: true,
      shouldPauseBot: false,
      shouldResumeBot: false,
    };
  }

  const cmd = parseControlCommand(opts.text);
  if (cmd === "off") {
    return {
      kind: "command_off",
      shouldRecord: true,
      shouldPauseBot: true,
      shouldResumeBot: false,
    };
  }
  if (cmd === "on") {
    return {
      kind: "command_on",
      shouldRecord: true,
      shouldPauseBot: false,
      shouldResumeBot: true,
    };
  }

  return {
    kind: "human_message",
    shouldRecord: true,
    shouldPauseBot: true,
    shouldResumeBot: false,
  };
}

/** Calcula o timestamp ISO futuro de pausa automática do bot. */
export function computePauseUntilIso(pauseHours: number, now: Date = new Date()): string {
  const safeHours =
    Number.isFinite(pauseHours) && pauseHours >= 1 && pauseHours <= 720 ? Math.floor(pauseHours) : 12;
  return new Date(now.getTime() + safeHours * 3600_000).toISOString();
}

/** Detecta erro de schema ausente para colunas da migration 0026 (rollout seguro). */
export function isMissingP3ColumnError(err: { message?: string | null } | null | undefined): boolean {
  const msg = err?.message ?? "";
  return (
    /(bot_paused_until|opted_out_at)/i.test(msg) &&
    /(column|schema cache|does not exist)/i.test(msg)
  );
}
