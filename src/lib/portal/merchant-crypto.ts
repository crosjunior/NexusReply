import crypto from "crypto";

export const MERCHANT_SESSION_COOKIE = "nexus_merchant_session";
export const MERCHANT_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 dias

export interface MerchantSession {
  merchantId: string;
  storeItemId: string;
  siteSlug: string;
  email: string;
  name: string | null;
  exp: number;
}

function getSigningKey(): Buffer {
  const raw =
    process.env.MERCHANT_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "nexus-merchant-dev-fallback-key";
  return crypto.createHash("sha256").update(`nexus-merchant-v1:${raw}`).digest();
}

export function hashMerchantPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyMerchantPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function createMerchantSessionToken(
  payload: Omit<MerchantSession, "exp">,
  ttlSeconds = MERCHANT_SESSION_TTL_SECONDS,
): string {
  const full: MerchantSession = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = Buffer.from(JSON.stringify(full), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningKey()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyMerchantSessionToken(token: string | null | undefined): MerchantSession | null {
  if (!token || typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return null;

  const expected = crypto.createHmac("sha256", getSigningKey()).update(body).digest("base64url");
  try {
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as MerchantSession;
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.merchantId || !parsed.storeItemId || !parsed.email) return null;
    if (typeof parsed.exp !== "number" || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}
