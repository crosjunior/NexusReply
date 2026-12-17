import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Alfabeto maiúsculo sem O, I, L para evitar erro de leitura humana.
 */
export const OTP_SAFE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ";
export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutos
export const OTP_MAX_ATTEMPTS = 3;
export const OTP_RATE_LIMIT_MAX = 3;
export const OTP_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutos
export const OTP_TRUST_DURATION_MS = 24 * 60 * 60 * 1000; // 24 horas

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

/**
 * Mascara telefone mantendo apenas os 4 últimos dígitos (anti-enumeração).
 * Nunca expõe o número completo.
 */
export function maskPhoneLast4(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 4) return "***-****";
  return `***-${digits.slice(-4)}`;
}

/**
 * Mensagem neutra anti-enumeração: nunca confirma se o e-mail existe ou não,
 * nem vaza o telefone completo.
 */
export function buildAntiEnumerationOtpMessage(maskedPhone?: string | null): string {
  const suffix = maskedPhone && maskedPhone !== "***-****" ? ` final ${maskedPhone}` : " cadastrado";
  return (
    `Se este e-mail estiver autorizado, enviamos o código de verificação para o WhatsApp cadastrado${suffix}. ` +
    `O código vale por 10 minutos (até 3 tentativas).\n\n` +
    `Caso ainda não tenha acesso liberado ou não reconheça o número, responda *SOLICITAR LIBERAÇÃO* para avisar a administração.`
  );
}

export function isContactSessionTrusted(contact: {
  wa_trusted_until?: string | null;
  wa_revoked_at?: string | null;
}): boolean {
  if (contact.wa_revoked_at) {
    // Se foi revogado e não houve re-confiança posterior à revogação, bloqueia imediatamente
    if (!contact.wa_trusted_until) return false;
    const trustedMs = new Date(contact.wa_trusted_until).getTime();
    const revokedMs = new Date(contact.wa_revoked_at).getTime();
    if (!Number.isFinite(trustedMs) || trustedMs <= revokedMs) return false;
  }
  if (!contact.wa_trusted_until) return false;
  return new Date(contact.wa_trusted_until).getTime() > Date.now();
}
