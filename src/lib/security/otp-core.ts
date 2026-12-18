import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Alfabeto maiúsculo sem O, I, L para evitar erro de leitura humana.
 */
export const OTP_SAFE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ";
export const OTP_INPUT_REGEX = /\b([0-9]{6}[A-Za-z]{2})\b/;
export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutos
export const OTP_MAX_ATTEMPTS = 3;
export const OTP_RATE_LIMIT_MAX = 3;
export const OTP_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutos
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 segundos entre reenvios
export const OTP_TRUST_WHATSAPP_MS = 7 * 24 * 60 * 60 * 1000; // +7 dias no WhatsApp
export const OTP_TRUST_WEBCHAT_MS = 24 * 60 * 60 * 1000; // +24 horas no Webchat
/** Alias retrocompatível (24h). */
export const OTP_TRUST_DURATION_MS = OTP_TRUST_WEBCHAT_MS;

export type OtpChannelOrigin = "whatsapp" | "webchat" | "instagram";

export function getTrustDurationMs(channel: string | null | undefined): number {
  return (channel ?? "").toLowerCase() === "whatsapp"
    ? OTP_TRUST_WHATSAPP_MS
    : OTP_TRUST_WEBCHAT_MS;
}

/**
 * Gera código criptográfico no formato: 6 números + 2 letras maiúsculas (sem O, I, L).
 * Ex.: "482915KP"
 */
export function generateOtpCode(): string {
  let digits = "";
  for (let i = 0; i < 6; i++) {
    digits += String(randomInt(0, 10));
  }
  const l1 = OTP_SAFE_LETTERS[randomInt(0, OTP_SAFE_LETTERS.length)];
  const l2 = OTP_SAFE_LETTERS[randomInt(0, OTP_SAFE_LETTERS.length)];
  return `${digits}${l1}${l2}`;
}

export function normalizeOtpInput(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

export function isValidOtpFormat(code: string): boolean {
  return /^[0-9]{6}[ABCDEFGHJKMNPQRSTUVWXYZ]{2}$/.test(normalizeOtpInput(code));
}

/**
 * Extrai determinísticamente um código OTP (6 dígitos + 2 letras) de qualquer mensagem do usuário,
 * preservando 100% do histórico da conversa.
 */
export function extractOtpCodeFromText(text: string | null | undefined): string | null {
  if (!text) return null;
  const match = text.match(OTP_INPUT_REGEX);
  if (!match) return null;
  const candidate = match[1].toUpperCase();
  return isValidOtpFormat(candidate) ? candidate : null;
}

export function hashOtpCode(
  code: string,
  workspaceId: string,
  contactId: string,
  secret: string,
): string {
  const normalized = normalizeOtpInput(code);
  return createHmac("sha256", secret)
    .update(`${workspaceId}:${contactId}:${normalized}`)
    .digest("hex");
}

/**
 * Gera assinatura única SHA-256 (salted) para `otp_validacoes.codigo_assinatura_unica`,
 * garantindo unicidade global sem nunca persistir o código em texto puro.
 */
export function buildOtpUniqueSignature(
  code: string,
  empreendimentoId: string,
  contatoAutenticadoId: string,
  secret: string,
): string {
  const normalized = normalizeOtpInput(code);
  return createHash("sha256")
    .update(`otp-sig:${secret}:${empreendimentoId}:${contatoAutenticadoId}:${normalized}`)
    .digest("hex");
}

export function verifyOtpHashMatch(
  inputCode: string,
  storedHash: string,
  workspaceId: string,
  contactId: string,
  secret: string,
): boolean {
  const candidateHash = hashOtpCode(inputCode, workspaceId, contactId, secret);
  const a = Buffer.from(candidateHash, "hex");
  const b = Buffer.from(storedHash, "hex");
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function isCooldownActive(
  lastCreatedAtIso: string | null | undefined,
  nowMs: number = Date.now(),
): { active: boolean; remainingSec: number } {
  if (!lastCreatedAtIso) return { active: false, remainingSec: 0 };
  const ts = Date.parse(lastCreatedAtIso);
  if (Number.isNaN(ts)) return { active: false, remainingSec: 0 };
  const elapsed = nowMs - ts;
  if (elapsed >= OTP_RESEND_COOLDOWN_MS) {
    return { active: false, remainingSec: 0 };
  }
  const remainingSec = Math.max(1, Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000));
  return { active: true, remainingSec };
}

export function isOtpExpired(expiresAtIso: string, nowMs: number = Date.now()): boolean {
  const ts = Date.parse(expiresAtIso);
  if (Number.isNaN(ts)) return true;
  return nowMs >= ts;
}

/**
 * Mascara telefone mantendo apenas os 4 últimos dígitos (anti-enumeração).
 * Nunca expõe o número completo.
 */
export function maskPhoneLast4(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 4) return "***-****";
  return `***-${digits.slice(-4)}`;
}

// =============================================================================
// Copy oficial — Seções 5A, 5B, 5C e 5D
// =============================================================================

/** Seção 5A — Solicitação de e-mail para autenticação de chamados. */
export function buildOtpEmailRequestCopy(empreendimentoNome?: string | null): string {
  const unidadeLabel = empreendimentoNome ? ` do *${empreendimentoNome}*` : "";
  return (
    `Para abrir ou consultar chamados${unidadeLabel}, preciso confirmar sua identidade rapidamente.\n\n` +
    `Por favor, informe o *e-mail corporativo ou cadastrado* na administração.`
  );
}

/**
 * Seção 5A / 5C — Mensagem neutra anti-enumeração: nunca confirma se o e-mail existe ou não,
 * nem expõe o telefone completo.
 */
export function buildAntiEnumerationOtpMessage(maskedPhone?: string | null): string {
  const suffix =
    maskedPhone && maskedPhone !== "***-****" ? ` (final ${maskedPhone})` : "";
  return (
    `Se este e-mail estiver autorizado, enviamos um código de verificação para o WhatsApp cadastrado${suffix}.\n\n` +
    `Digite o código recebido aqui (6 números + 2 letras, ex.: *482915KP*). ` +
    `Ele vale por *10 minutos* (até 3 tentativas).\n\n` +
    `Se ainda não possui acesso liberado, responda *SOLICITAR LIBERAÇÃO* para pedir aprovação ao responsável da sua unidade.`
  );
}

/**
 * Seção 5B — Copy de envio do código OTP via WhatsApp (Meta Cloud API ou Evolution API).
 */
export function buildOtpWhatsappDispatchMessage(opts: {
  code: string;
  empreendimentoNome?: string | null;
  provider?: "meta" | "evolution";
}): string {
  const unit = opts.empreendimentoNome || "Central de Atendimento";
  if (opts.provider === "meta") {
    return (
      `*${unit} — Código de Verificação*\n\n` +
      `Seu código de acesso é: *${opts.code}*\n\n` +
      `Válido por 10 minutos (máximo de 3 tentativas). Não compartilhe este código com terceiros.`
    );
  }
  return (
    `🔐 *${unit} — Verificação de Segurança*\n\n` +
    `Seu código para acessar a Central de Chamados é: *${opts.code}*\n\n` +
    `• Validade: *10 minutos*\n` +
    `• Tentativas: até *3*\n\n` +
    `Volte à conversa e digite apenas o código para continuar. Não compartilhe este código.`
  );
}

/** Seção 5C — Código incorreto com tentativas restantes. */
export function buildOtpWrongCodeMessage(remainingAttempts: number): string {
  const safe = Math.max(1, remainingAttempts);
  return (
    `Código incorreto. Você ainda tem *${safe}* tentativa${safe === 1 ? "" : "s"}.\n` +
    `Confira os 6 números e as 2 letras recebidos no WhatsApp e tente novamente.`
  );
}

/** Seção 5C — Código bloqueado após 3 erros. */
export function buildOtpBlockedMessage(): string {
  return (
    `Este código foi bloqueado após 3 tentativas incorretas.\n\n` +
    `Envie novamente o seu e-mail cadastrado para receber um novo código de verificação.`
  );
}

/** Seção 5C — Código expirado (> 10 minutos). */
export function buildOtpExpiredMessage(): string {
  return (
    `Este código expirou (validade de 10 minutos).\n\n` +
    `Envie novamente o seu e-mail cadastrado para receber um novo código.`
  );
}

/** Seção 5C — Cooldown de 60 segundos entre reenvios. */
export function buildOtpCooldownMessage(remainingSec: number): string {
  return `Aguarde *${Math.max(1, remainingSec)} segundos* antes de solicitar um novo código de verificação.`;
}

/** Seção 5C — Acesso revogado pela administração. */
export function buildOtpRevokedMessage(): string {
  return (
    `Seu acesso para abrir ou consultar chamados foi revogado pela administração.\n\n` +
    `Para revalidar, envie *verificar seuemail@empresa.com* ou responda *SOLICITAR LIBERAÇÃO*.`
  );
}

export const WEBCHAT_AUTH_MENU_CHIPS: ReadonlyArray<{ label: string; payload: string }> = [
  { label: "Abrir novo chamado", payload: "Abrir novo chamado" },
  { label: "Meus chamados", payload: "Meus chamados" },
  { label: "Promoções e avisos", payload: "Promoções e avisos" },
];

/**
 * Seção 5D — Menu pós-autenticação:
 * - WhatsApp: menu numerado limpo (1, 2, 3)
 * - Webchat: chips `Abrir novo chamado` · `Meus chamados` · `Promoções e avisos`
 */
export function buildAuthenticatedMenuMessage(opts: {
  channel: OtpChannelOrigin;
  nome?: string | null;
  unidade?: string | null;
  empreendimentoNome?: string | null;
}): string {
  const firstName = opts.nome?.trim().split(/\s+/)[0] || null;
  const greeting = firstName ? `Identidade confirmada, *${firstName}*!` : "Identidade confirmada!";
  const unitInfo = [opts.unidade, opts.empreendimentoNome].filter(Boolean).join(" — ");
  const header = unitInfo ? `${greeting} (${unitInfo})` : greeting;

  if (opts.channel === "webchat") {
    return (
      `${header}\n\n` +
      `Como posso te ajudar agora?\n` +
      `Abrir novo chamado · Meus chamados · Promoções e avisos`
    );
  }

  return (
    `${header}\n\n` +
    `Como posso te ajudar agora? Responda com o número da opção:\n\n` +
    `1. Abrir novo chamado\n` +
    `2. Meus chamados\n` +
    `3. Promoções e avisos`
  );
}

export function isContactSessionTrusted(contact: {
  sessao_confiavel_ate?: string | null;
  revogado_em?: string | null;
  autorizado_chamados?: boolean | null;
  wa_trusted_until?: string | null;
  wa_revoked_at?: string | null;
}): boolean {
  if (contact.autorizado_chamados === false) return false;

  const trustedUntil = contact.sessao_confiavel_ate ?? contact.wa_trusted_until ?? null;
  const revokedAt = contact.revogado_em ?? contact.wa_revoked_at ?? null;

  if (revokedAt) {
    if (!trustedUntil) return false;
    const trustedMs = new Date(trustedUntil).getTime();
    const revokedMs = new Date(revokedAt).getTime();
    if (!Number.isFinite(trustedMs) || trustedMs <= revokedMs) return false;
  }
  if (!trustedUntil) return false;
  return new Date(trustedUntil).getTime() > Date.now();
}
