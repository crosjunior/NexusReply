import "server-only";
import { admin } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { logAudit, notify } from "@/lib/crm/audit";
import {
  OTP_MAX_ATTEMPTS,
  OTP_RATE_LIMIT_MAX,
  OTP_RATE_LIMIT_WINDOW_MS,
  OTP_TRUST_DURATION_MS,
  OTP_TTL_MS,
  buildAntiEnumerationOtpMessage,
  generateOtpCode,
  hashOtpCode,
  isContactSessionTrusted,
  isValidOtpFormat,
  maskPhoneLast4,
  normalizeOtpInput,
  verifyOtpHashMatch,
} from "./otp-core";

function getOtpSecret(): string {
  return env.supabaseServiceKey || env.supabaseAnonKey || "nexus-otp-fallback-secret";
}

export interface IssueOtpResult {
  ok: boolean;
  rateLimited?: boolean;
  publicMessage: string;
  /** Código em memória apenas para envio imediato ao WhatsApp autorizado; nunca é gravado em texto puro no banco */
  dispatchedCode?: string;
  authorizedContactId?: string;
  authorizedPhone?: string | null;
}

/**
 * Emite código OTP salvo apenas como hash, com índice único, TTL de 10 min e limite de 3 códigos/15 min por contato.
 * Em caso de e-mail não autorizado, retorna exatamente a mesma resposta neutra (anti-enumeração).
 */
export async function issueContactOtp(opts: {
  workspaceId: string;
  requesterContactId: string;
  email: string;
}): Promise<IssueOtpResult> {
  const db = admin();
  const cleanEmail = opts.email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    return {
      ok: true,
      publicMessage: buildAntiEnumerationOtpMessage(),
    };
  }

  // 1. Limite de abuso: máximo 3 códigos a cada 15 min por contato
  const windowStart = new Date(Date.now() - OTP_RATE_LIMIT_WINDOW_MS).toISOString();
  const { count: recentCount } = await db
    .from("contact_otp_codes")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", opts.workspaceId)
    .eq("contact_id", opts.requesterContactId)
    .gte("created_at", windowStart);

  if ((recentCount ?? 0) >= OTP_RATE_LIMIT_MAX) {
    return {
      ok: false,
      rateLimited: true,
      publicMessage:
        "Limite de solicitações atingido (máximo de 3 códigos a cada 15 minutos). Aguarde alguns minutos antes de tentar novamente ou responda *SOLICITAR LIBERAÇÃO*.",
    };
  }

  // 2. Busca contato autorizado pelo e-mail no workspace (sem nunca revelar ao usuário se existe ou não)
  const { data: authorized } = await db
    .from("contacts")
    .select("id, phone_number, wa_revoked_at, wa_trusted_until")
    .eq("workspace_id", opts.workspaceId)
    .ilike("email", cleanEmail)
    .is("deleted_at", null)
    .limit(1)
    .maybeSingle();

  if (!authorized || !authorized.phone_number) {
    // Anti-enumeração: resposta idêntica sem vazar inexistência
    return {
      ok: true,
      publicMessage: buildAntiEnumerationOtpMessage(),
    };
  }

  // 3. Gera código criptográfico (6 dígitos + 2 letras sem O/I/L) e grava APENAS o hash com índice único
  const secret = getOtpSecret();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

  let generatedCode = "";
  let inserted = false;
  for (let attempt = 0; attempt < 5; attempt++) {
    generatedCode = generateOtpCode();
    const codeHash = hashOtpCode(generatedCode, opts.workspaceId, opts.requesterContactId, secret);
    const { error } = await db.from("contact_otp_codes").insert({
      workspace_id: opts.workspaceId,
      contact_id: opts.requesterContactId,
      email: cleanEmail,
      code_hash: codeHash,
      attempts: 0,
      expires_at: expiresAt,
    });
    if (!error) {
      inserted = true;
      break;
    }
    // Se colidir índice único (23505), tenta outro código
    if (error.code !== "23505") {
      throw new Error(`Falha ao registrar código de verificação: ${error.message}`);
    }
  }

  if (!inserted) {
    throw new Error("Não foi possível gerar um código único no momento.");
  }

  const masked = maskPhoneLast4(authorized.phone_number as string);
  return {
    ok: true,
    publicMessage: buildAntiEnumerationOtpMessage(masked),
    dispatchedCode: generatedCode,
    authorizedContactId: authorized.id as string,
    authorizedPhone: authorized.phone_number as string,
  };
}

export interface VerifyOtpResult {
  ok: boolean;
  message: string;
  trustedUntil?: string;
}

/**
 * Valida código OTP informado pelo usuário contra o hash salvo.
 * Máximo 3 tentativas e validade de 10 minutos.
 */
export async function verifyContactOtp(opts: {
  workspaceId: string;
  contactId: string;
  code: string;
}): Promise<VerifyOtpResult> {
  const cleanCode = normalizeOtpInput(opts.code);
  if (!isValidOtpFormat(cleanCode)) {
    return {
      ok: false,
      message: "Código inválido. Informe os 6 números e as 2 letras maiúsculas enviados (ex.: 123456AB).",
    };
  }

  const db = admin();
  const nowIso = new Date().toISOString();
  const { data: activeOtp } = await db
    .from("contact_otp_codes")
    .select("id, code_hash, attempts, expires_at")
    .eq("workspace_id", opts.workspaceId)
    .eq("contact_id", opts.contactId)
    .is("used_at", null)
    .is("revoked_at", null)
    .gt("expires_at", nowIso)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!activeOtp) {
    return {
      ok: false,
      message: "Nenhum código ativo encontrado ou o código expirou (validade de 10 minutos). Solicite um novo código.",
    };
  }

  const currentAttempts = Number(activeOtp.attempts ?? 0);
  if (currentAttempts >= OTP_MAX_ATTEMPTS) {
    await db
      .from("contact_otp_codes")
      .update({ revoked_at: nowIso })
      .eq("id", activeOtp.id);
    return {
      ok: false,
      message: "Limite de 3 tentativas atingido para este código. Solicite um novo código.",
    };
  }

  const matched = verifyOtpHashMatch(
    cleanCode,
    String(activeOtp.code_hash),
    opts.workspaceId,
    opts.contactId,
    getOtpSecret(),
  );

  if (!matched) {
    const nextAttempts = currentAttempts + 1;
    const exhausted = nextAttempts >= OTP_MAX_ATTEMPTS;
    await db
      .from("contact_otp_codes")
      .update({
        attempts: nextAttempts,
        ...(exhausted ? { revoked_at: nowIso } : {}),
      })
      .eq("id", activeOtp.id);

    const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
    return {
      ok: false,
      message: exhausted
        ? "Código incorreto. Limite de 3 tentativas atingido; solicite um novo código."
        : `Código incorreto. Você ainda tem ${remaining} tentativa(s).`,
    };
  }

  const trustedUntil = new Date(Date.now() + OTP_TRUST_DURATION_MS).toISOString();
  await Promise.all([
    db.from("contact_otp_codes").update({ used_at: nowIso }).eq("id", activeOtp.id),
    db
      .from("contacts")
      .update({ wa_trusted_until: trustedUntil, wa_revoked_at: null })
      .eq("id", opts.contactId)
      .eq("workspace_id", opts.workspaceId),
  ]);

  return {
    ok: true,
    trustedUntil,
    message: "Identidade verificada com sucesso! Seu acesso confiável foi liberado por 24 horas.",
  };
}

/**
 * Revoga imediatamente a sessão confiável de WhatsApp de um contato (1 clique no CMS/Contatos).
 */
export async function revokeContactWhatsappAccess(opts: {
  workspaceId: string;
  contactId: string;
  actorUserId?: string | null;
  actorEmail?: string | null;
}): Promise<{ ok: boolean; revokedAt?: string; error?: string }> {
  const db = admin();
  const nowIso = new Date().toISOString();

  const { data: contact, error: findErr } = await db
    .from("contacts")
    .select("id, name, phone_number")
    .eq("id", opts.contactId)
    .eq("workspace_id", opts.workspaceId)
    .maybeSingle();

  if (findErr || !contact) {
    return { ok: false, error: "Contato não encontrado nesta empresa." };
  }

  const [{ error: updErr }] = await Promise.all([
    db
      .from("contacts")
      .update({
        wa_trusted_until: null,
        wa_revoked_at: nowIso,
      })
      .eq("id", opts.contactId)
      .eq("workspace_id", opts.workspaceId),
    db
      .from("contact_otp_codes")
      .update({ revoked_at: nowIso })
      .eq("workspace_id", opts.workspaceId)
      .eq("contact_id", opts.contactId)
      .is("used_at", null)
      .is("revoked_at", null),
  ]);

  if (updErr) {
    return { ok: false, error: updErr.message };
  }

  await logAudit(opts.workspaceId, {
    actorUserId: opts.actorUserId,
    actorEmail: opts.actorEmail,
    action: "revoke_whatsapp_access",
    entity: "contact",
    entityId: opts.contactId,
    summary: `Acesso confiável via WhatsApp revogado imediatamente para ${contact.name || contact.phone_number || opts.contactId}.`,
    severity: "warning",
  });

  return { ok: true, revokedAt: nowIso };
}

/**
 * Fluxo rápido para o usuário solicitar liberação de acesso à administração sem revelar status de cadastro.
 */
export async function requestWhatsappAccessLiberation(opts: {
  workspaceId: string;
  contactId: string;
  contactLabel: string;
  email?: string | null;
}): Promise<string> {
  const db = admin();
  const nowIso = new Date().toISOString();
  await db
    .from("contacts")
    .update({ wa_access_requested_at: nowIso })
    .eq("id", opts.contactId)
    .eq("workspace_id", opts.workspaceId);

  await notify(opts.workspaceId, {
    type: "whatsapp_access_request",
    title: "Solicitação de liberação de acesso WhatsApp",
    body: `${opts.contactLabel}${opts.email ? ` (${opts.email})` : ""} solicitou liberação para abrir/consultar chamados via WhatsApp.`,
    link: `/app/contacts/${opts.contactId}`,
    severity: "warning",
  });

  return (
    "Registramos sua solicitação de liberação junto à administração. " +
    "Assim que o cadastro for validado pela equipe responsável, você receberá a confirmação por aqui."
  );
}

/**
 * Verifica se o contato pode consultar/abrir chamados pelo WhatsApp pessoal:
 * - Se foi explicitamente revogado (e não revalidou via OTP após a revogação), bloqueia imediatamente!
 */
export async function checkContactWhatsappTicketAccess(
  workspaceId: string,
  contactId: string,
): Promise<{ allowed: boolean; revoked: boolean; trusted: boolean }> {
  const db = admin();
  const { data, error } = await db
    .from("contacts")
    .select("wa_trusted_until, wa_revoked_at")
    .eq("id", contactId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  // Fallback seguro se migration 0056 ainda não tiver sido aplicada
  if (error && /column .* does not exist|schema cache/i.test(error.message ?? "")) {
    return { allowed: true, revoked: false, trusted: false };
  }

  if (!data) return { allowed: false, revoked: false, trusted: false };

  const trusted = isContactSessionTrusted(data);
  const revoked = Boolean(data.wa_revoked_at) && !trusted;
  return {
    allowed: !revoked,
    revoked,
    trusted,
  };
}
