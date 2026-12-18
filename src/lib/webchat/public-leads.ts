import { z } from "zod";

export const PublicLeadPayloadSchema = z
  .object({
    publicKey: z.string().trim().min(8).max(120).optional(),
    name: z.string().trim().min(2, "Informe seu nome.").max(120),
    phone: z.string().trim().max(30).optional().or(z.literal("")),
    email: z.string().trim().email("E-mail inválido.").max(160).optional().or(z.literal("")),
    company: z.string().trim().max(160).optional().or(z.literal("")),
    empresa: z.string().trim().max(160).optional().or(z.literal("")),
    interest: z.string().trim().min(2, "Informe seu interesse.").max(200),
    unit: z.string().trim().max(120).optional().or(z.literal("")),
    empreendimento_slug: z.string().trim().max(120).optional().or(z.literal("")),
    empreendimento_id: z.string().trim().max(64).optional().or(z.literal("")),
    source: z.string().trim().min(2).max(60).default("site"),
    lgpdConsent: z.literal(true, { message: "O consentimento LGPD é obrigatório." }),
    recaptchaToken: z.string().trim().optional(),
    utm_source: z.string().trim().max(120).optional(),
    utm_medium: z.string().trim().max(120).optional(),
    utm_campaign: z.string().trim().max(120).optional(),
    utm_content: z.string().trim().max(120).optional(),
    ad_id: z.string().trim().max(120).optional(),
  })
  .refine(
    (data) => {
      const cleanPhone = (data.phone || "").replace(/\D/g, "");
      const hasEmail = Boolean(data.email && data.email.includes("@"));
      return cleanPhone.length >= 8 || hasEmail;
    },
    { message: "Informe um telefone válido ou e-mail.", path: ["phone"] },
  );

export type PublicLeadPayload = z.infer<typeof PublicLeadPayloadSchema>;

/** Valida origem CORS contra a lista `allowedOrigins` cadastrada no workspace. */
export function resolveCorsOrigin(requestOrigin: string | null, allowedOrigins: string[]): string | null {
  if (!requestOrigin) return null;
  const cleanOrigin = requestOrigin.trim().replace(/\/+$/, "").toLowerCase();
  const normalizedAllowed = (allowedOrigins ?? [])
    .map((o) => o.trim().replace(/\/+$/, "").toLowerCase())
    .filter(Boolean);

  if (normalizedAllowed.length === 0) return null;
  if (normalizedAllowed.includes("*")) return requestOrigin;
  if (normalizedAllowed.includes(cleanOrigin)) return requestOrigin;
  return null;
}

export function buildPublicCorsHeaders(allowedOrigin: string | null): Record<string, string> {
  return {
    ...(allowedOrigin ? { "Access-Control-Allow-Origin": allowedOrigin, Vary: "Origin" } : {}),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Workspace-Key",
  };
}

/** Valida token reCAPTCHA v3 no servidor quando `RECAPTCHA_V3_SECRET_KEY` está configurada. */
export async function verifyRecaptchaV3(
  token: string | undefined,
  opts?: {
    secret?: string;
    minScore?: number;
    fetchImpl?: typeof fetch;
  },
): Promise<{ ok: boolean; score?: number; reason?: string }> {
  const secret = (opts?.secret ?? process.env.RECAPTCHA_V3_SECRET_KEY ?? "").trim();
  if (!secret) {
    return { ok: true, reason: "recaptcha_not_configured" };
  }
  if (!token?.trim()) {
    return { ok: false, reason: "missing_recaptcha_token" };
  }

  const minScore = opts?.minScore ?? 0.5;
  const fetchFn = opts?.fetchImpl ?? fetch;

  try {
    const res = await fetchFn("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token.trim() }),
      cache: "no-store",
    });
    if (!res.ok) return { ok: false, reason: `recaptcha_http_${res.status}` };
    const json = (await res.json()) as { success?: boolean; score?: number };
    if (!json.success) return { ok: false, reason: "recaptcha_failed" };
    if (typeof json.score === "number" && json.score < minScore) {
      return { ok: false, score: json.score, reason: "recaptcha_low_score" };
    }
    return { ok: true, score: json.score };
  } catch {
    return { ok: false, reason: "recaptcha_network_error" };
  }
}

/** Extrai o código curto da ponte Site -> WhatsApp no formato `[REF:XXXXXX]`. */
export function extractSiteBridgeCode(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = text.match(/\[REF:([A-Z0-9]{6,12})\]/i);
  return m ? m[1].toUpperCase() : null;
}

/** Gera código curto alfanumérico de 6 caracteres para ponte Site -> WhatsApp. */
export function generateBridgeCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Gera código curto único de lead no formato `LD-XXXX`
 * (4 caracteres maiúsculos excluindo O, I e L para evitar ambiguidade visual).
 */
export function generateLeadCode(): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let suffix = "";
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `LD-${suffix}`;
}

/** Monta a mensagem exata da Seção 5F para o botão wa.me iniciado pelo próprio lead. */
export function buildSection5FWhatsappMessage(
  nomeEmpreendimento: string,
  leadCodigo: string,
): string {
  const cleanName = (nomeEmpreendimento || "Empreendimento").trim();
  const cleanCode = (leadCodigo || "").replace(/^#/, "").trim();
  return `Olá! Acabei de enviar meus dados no site do ${cleanName} e gostaria de receber as informações solicitadas pelo WhatsApp. (Ref: #${cleanCode})`;
}

/** Formata número brasileiro de WhatsApp e gera URL `https://wa.me/...` com texto pré-preenchido. */
export function buildSection5FWhatsappUrl(
  whatsappNumber: string | null | undefined,
  message: string,
): string | null {
  const digits = String(whatsappNumber || "").replace(/\D/g, "");
  if (digits.length < 10) return null;
  const full = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${full}?text=${encodeURIComponent(message)}`;
}

const INTERNAL_HOST_RE = /^(?:0\.0\.0\.0|127\.0\.0\.1|\[::1\]|::1|localhost)(?::\d+)?$/i;

/**
 * Resolve a origem pública do widget mesmo atrás de proxy reverso / Docker standalone
 * (evitando vazar `https://0.0.0.0:3000` em `req.nextUrl.origin`).
 */
export function resolveWidgetPublicOrigin(
  headers: Pick<Headers, "get">,
  requestOrigin: string,
  configuredAppUrl: string,
): string {
  const configured = configuredAppUrl.replace(/\/+$/, "");
  const fwdHost = headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = fwdHost || headers.get("host")?.split(",")[0]?.trim() || "";
  const fwdProto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim();

  if (host && !INTERNAL_HOST_RE.test(host)) {
    let fallbackProto = "https";
    try {
      const parsedReq = new URL(requestOrigin);
      fallbackProto = parsedReq.protocol.replace(/:$/, "") || "https";
    } catch {
      fallbackProto = "https";
    }
    const proto = fwdProto || fallbackProto;
    return `${proto}://${host}`.replace(/\/+$/, "");
  }

  const reqOrigin = requestOrigin.replace(/\/+$/, "");
  try {
    const parsed = new URL(reqOrigin);
    if (!INTERNAL_HOST_RE.test(parsed.host)) {
      return reqOrigin;
    }
  } catch {
    // segue para fallback configurado
  }

  return configured;
}
