import "server-only";
import { admin } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import { logAudit, notify } from "@/lib/crm/audit";
import {
  OTP_MAX_ATTEMPTS,
  OTP_RATE_LIMIT_MAX,
  OTP_RATE_LIMIT_WINDOW_MS,
  OTP_TTL_MS,
  buildAntiEnumerationOtpMessage,
  buildAuthenticatedMenuMessage,
  buildOtpBlockedMessage,
  buildOtpCooldownMessage,
  buildOtpExpiredMessage,
  buildOtpUniqueSignature,
  buildOtpWhatsappDispatchMessage,
  buildOtpWrongCodeMessage,
  generateOtpCode,
  getTrustDurationMs,
  hashOtpCode,
  isContactSessionTrusted,
  isCooldownActive,
  isOtpExpired,
  isValidOtpFormat,
  maskPhoneLast4,
  normalizeOtpInput,
  verifyOtpHashMatch,
  type OtpChannelOrigin,
} from "./otp-core";

function getOtpSecret(): string {
  return env.supabaseServiceKey || env.supabaseAnonKey || "nexus-otp-fallback-secret";
}

function isMissingTableOrColError(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "42703" || err.code === "PGRST204" || err.code === "PGRST205") {
    return true;
  }
  return /does not exist|schema cache/i.test(err.message ?? "");
}

export interface IssueOtpResult {
  ok: boolean;
  rateLimited?: boolean;
  cooldownActive?: boolean;
  cooldownRemainingSec?: number;
  unrecognizedEmail?: boolean;
  publicMessage: string;
  /** Código em memória apenas para envio imediato ao WhatsApp autorizado; nunca é gravado em texto puro no banco */
  dispatchedCode?: string;
  dispatchMessageMeta?: string;
  dispatchMessageEvolution?: string;
  authorizedContactId?: string;
  contatoAutenticadoId?: string;
  empreendimentoId?: string;
  empreendimentoNome?: string | null;
  authorizedPhone?: string | null;
}

/**
 * Emite código OTP salvo apenas como hash + assinatura única em `otp_validacoes`,
 * buscando exclusivamente em `contatos_autenticados` (com fallback retrocompatível para `contacts`).
 * Regras:
 * - TTL 10 min, máx 3 tentativas
 * - Rate limit: máx 3 envios / 15 min por contato
 * - Cooldown de reenvio: 60s
 * - Envio EXCLUSIVO para o `telefone` cadastrado vinculado ao `email` em `contatos_autenticados`
 * - Anti-enumeração: resposta neutra quando o e-mail não está cadastrado/autorizado
 */
export async function issueContactOtp(opts: {
  workspaceId: string;
  requesterContactId: string;
  email: string;
  empreendimentoId?: string | null;
  sessaoChatId?: string | null;
  canalOrigem?: OtpChannelOrigin;
}): Promise<IssueOtpResult> {
  const db = admin();
  const cleanEmail = opts.email.trim().toLowerCase();
  const canal: OtpChannelOrigin = opts.canalOrigem ?? "whatsapp";
  const sessaoChatId = opts.sessaoChatId ?? opts.requesterContactId;

  if (!cleanEmail || !cleanEmail.includes("@")) {
    return {
      ok: true,
      unrecognizedEmail: true,
      publicMessage: buildAntiEnumerationOtpMessage(),
    };
  }

  // 1. Busca em `contatos_autenticados` (prioridade absoluta)
  let authContactQuery = db
    .from("contatos_autenticados")
    .select(
      "id, workspace_id, empreendimento_id, contact_id, nome, email, telefone, perfil, unidade_identificacao, autorizado_chamados, revogado_em, sessao_confiavel_ate",
    )
    .eq("workspace_id", opts.workspaceId)
    .ilike("email", cleanEmail)
    .eq("autorizado_chamados", true)
    .is("revogado_em", null);

  if (opts.empreendimentoId) {
    authContactQuery = authContactQuery.eq("empreendimento_id", opts.empreendimentoId);
  }

  const { data: authContact, error: authContactErr } = await authContactQuery.limit(1).maybeSingle();

  if (!authContactErr && authContact && authContact.telefone) {
    const contatoAutenticadoId = String(authContact.id);
    const empId = String(authContact.empreendimento_id);
    const authorizedPhone = String(authContact.telefone);

    // 1a. Cooldown de 60s e Rate limit (máx 3 códigos / 15 min) em `otp_validacoes`
    const windowStart = new Date(Date.now() - OTP_RATE_LIMIT_WINDOW_MS).toISOString();
    const { data: recentRows } = await db
      .from("otp_validacoes")
      .select("id, criado_em")
      .eq("contato_autenticado_id", contatoAutenticadoId)
      .gte("criado_em", windowStart)
      .order("criado_em", { ascending: false })
      .limit(OTP_RATE_LIMIT_MAX + 1);

    const recent = recentRows ?? [];
    if (recent.length > 0) {
      const cd = isCooldownActive(String(recent[0].criado_em));
      if (cd.active) {
        return {
          ok: false,
          cooldownActive: true,
          cooldownRemainingSec: cd.remainingSec,
          publicMessage: buildOtpCooldownMessage(cd.remainingSec),
        };
      }
    }

    if (recent.length >= OTP_RATE_LIMIT_MAX) {
      return {
        ok: false,
        rateLimited: true,
        publicMessage:
          "Limite de solicitações atingido (máximo de 3 códigos a cada 15 minutos). Aguarde alguns minutos antes de tentar novamente ou responda *SOLICITAR LIBERAÇÃO*.",
      };
    }

    // Carrega nome do empreendimento para copy personalizada da Seção 5B
    const { data: empRow } = await db
      .from("empreendimentos")
      .select("nome")
      .eq("id", empId)
      .maybeSingle();
    const empreendimentoNome = (empRow?.nome as string | null) ?? null;

    // 1b. Gera código criptográfico (6 dígitos + 2 letras sem O/I/L) e grava apenas hash + assinatura única
    const secret = getOtpSecret();
    const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

    let generatedCode = "";
    let inserted = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      generatedCode = generateOtpCode();
      const codigoHash = hashOtpCode(generatedCode, opts.workspaceId, contatoAutenticadoId, secret);
      const assinaturaUnica = buildOtpUniqueSignature(generatedCode, empId, contatoAutenticadoId, secret);

      const { error: insErr } = await db.from("otp_validacoes").insert({
        workspace_id: opts.workspaceId,
        contato_autenticado_id: contatoAutenticadoId,
        empreendimento_id: empId,
        email: cleanEmail,
        telefone_destino: authorizedPhone,
        sessao_chat_id: sessaoChatId,
        canal_origem: canal,
        codigo_hash: codigoHash,
        codigo_assinatura_unica: assinaturaUnica,
        tentativas: 0,
        status: "pendente",
        expira_em: expiresAt,
      });

      if (!insErr) {
        inserted = true;
        break;
      }
      if (insErr.code !== "23505") {
        throw new Error(`Falha ao registrar código de verificação: ${insErr.message}`);
      }
    }

    if (!inserted) {
      throw new Error("Não foi possível gerar um código único no momento.");
    }

    const masked = maskPhoneLast4(authorizedPhone);
    return {
      ok: true,
      publicMessage: buildAntiEnumerationOtpMessage(masked),
      dispatchedCode: generatedCode,
      dispatchMessageMeta: buildOtpWhatsappDispatchMessage({
        code: generatedCode,
        empreendimentoNome,
        provider: "meta",
      }),
      dispatchMessageEvolution: buildOtpWhatsappDispatchMessage({
        code: generatedCode,
        empreendimentoNome,
        provider: "evolution",
      }),
      authorizedContactId: (authContact.contact_id as string | null) ?? opts.requesterContactId,
      contatoAutenticadoId,
      empreendimentoId: empId,
      empreendimentoNome,
      authorizedPhone,
    };
  }

  // 2. Fallback retrocompatível para tabela legada `contacts` / `contact_otp_codes` se `contatos_autenticados` não existir ou não tiver match
  if (authContactErr && !isMissingTableOrColError(authContactErr)) {
    console.warn("[otp-service] erro ao consultar contatos_autenticados:", authContactErr.message);
  }

  const windowStart = new Date(Date.now() - OTP_RATE_LIMIT_WINDOW_MS).toISOString();
  const { data: legacyRecent } = await db
    .from("contact_otp_codes")
    .select("id, created_at")
    .eq("workspace_id", opts.workspaceId)
    .eq("contact_id", opts.requesterContactId)
    .gte("created_at", windowStart)
    .order("created_at", { ascending: false })
    .limit(OTP_RATE_LIMIT_MAX + 1);

  const legList = legacyRecent ?? [];
  if (legList.length > 0) {
    const cd = isCooldownActive(String(legList[0].created_at));
    if (cd.active) {
      return {
        ok: false,
        cooldownActive: true,
        cooldownRemainingSec: cd.remainingSec,
        publicMessage: buildOtpCooldownMessage(cd.remainingSec),
      };
    }
  }
  if (legList.length >= OTP_RATE_LIMIT_MAX) {
    return {
      ok: false,
      rateLimited: true,
      publicMessage:
        "Limite de solicitações atingido (máximo de 3 códigos a cada 15 minutos). Aguarde alguns minutos antes de tentar novamente ou responda *SOLICITAR LIBERAÇÃO*.",
    };
  }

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
      unrecognizedEmail: true,
      publicMessage: buildAntiEnumerationOtpMessage(),
    };
  }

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
    dispatchMessageMeta: buildOtpWhatsappDispatchMessage({
      code: generatedCode,
      provider: "meta",
    }),
    dispatchMessageEvolution: buildOtpWhatsappDispatchMessage({
      code: generatedCode,
      provider: "evolution",
    }),
    authorizedContactId: authorized.id as string,
    authorizedPhone: authorized.phone_number as string,
  };
}

export interface VerifyOtpResult {
  ok: boolean;
  message: string;
  trustedUntil?: string;
  contatoAutenticadoId?: string;
  empreendimentoId?: string;
  empreendimentoNome?: string | null;
  nome?: string | null;
  unidadeIdentificacao?: string | null;
  status?: "validado" | "incorreto" | "bloqueado" | "expirado" | "nao_encontrado";
}

/**
 * Valida código OTP informado pelo usuário contra o hash salvo em `otp_validacoes` (e fallback legado).
 * Máximo 3 tentativas, validade de 10 minutos, sessão confiável: +7d WhatsApp / +24h Webchat.
 */
export async function verifyContactOtp(opts: {
  workspaceId: string;
  contactId: string;
  code: string;
  sessaoChatId?: string | null;
  canalOrigem?: OtpChannelOrigin;
}): Promise<VerifyOtpResult> {
  const cleanCode = normalizeOtpInput(opts.code);
  const canal: OtpChannelOrigin = opts.canalOrigem ?? "whatsapp";
  const sessaoChatId = opts.sessaoChatId ?? opts.contactId;

  if (!isValidOtpFormat(cleanCode)) {
    return {
      ok: false,
      status: "incorreto",
      message: "Código inválido. Informe os 6 números e as 2 letras maiúsculas enviados (ex.: 482915KP).",
    };
  }

  const db = admin();
  const nowIso = new Date().toISOString();

  // 1. Tenta validar na tabela nova `otp_validacoes`
  const { data: otpRow, error: otpRowErr } = await db
    .from("otp_validacoes")
    .select(
      "id, contato_autenticado_id, empreendimento_id, codigo_hash, tentativas, status, expira_em, canal_origem",
    )
    .eq("workspace_id", opts.workspaceId)
    .eq("sessao_chat_id", sessaoChatId)
    .eq("status", "pendente")
    .order("criado_em", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!otpRowErr && otpRow) {
    const contatoAutenticadoId = String(otpRow.contato_autenticado_id);
    const empId = String(otpRow.empreendimento_id);

    if (isOtpExpired(String(otpRow.expira_em))) {
      await db.from("otp_validacoes").update({ status: "expirado" }).eq("id", otpRow.id);
      return {
        ok: false,
        status: "expirado",
        message: buildOtpExpiredMessage(),
      };
    }

    const currentAttempts = Number(otpRow.tentativas ?? 0);
    if (currentAttempts >= OTP_MAX_ATTEMPTS) {
      await db.from("otp_validacoes").update({ status: "bloqueado" }).eq("id", otpRow.id);
      return {
        ok: false,
        status: "bloqueado",
        message: buildOtpBlockedMessage(),
      };
    }

    const matched = verifyOtpHashMatch(
      cleanCode,
      String(otpRow.codigo_hash),
      opts.workspaceId,
      contatoAutenticadoId,
      getOtpSecret(),
    );

    if (!matched) {
      const nextAttempts = currentAttempts + 1;
      const exhausted = nextAttempts >= OTP_MAX_ATTEMPTS;
      await db
        .from("otp_validacoes")
        .update({
          tentativas: nextAttempts,
          ...(exhausted ? { status: "bloqueado" } : {}),
        })
        .eq("id", otpRow.id);

      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
      return {
        ok: false,
        status: exhausted ? "bloqueado" : "incorreto",
        message: exhausted ? buildOtpBlockedMessage() : buildOtpWrongCodeMessage(remaining),
      };
    }

    const effectiveChannel = (otpRow.canal_origem as OtpChannelOrigin | null) ?? canal;
    const trustMs = getTrustDurationMs(effectiveChannel);
    const trustedUntil = new Date(Date.now() + trustMs).toISOString();

    const [{ data: contatoData }, { data: empData }] = await Promise.all([
      db
        .from("contatos_autenticados")
        .update({
          contact_id: opts.contactId,
          ultima_validacao_otp_em: nowIso,
          sessao_confiavel_ate: trustedUntil,
          revogado_em: null,
          atualizado_em: nowIso,
        })
        .eq("id", contatoAutenticadoId)
        .select("nome, unidade_identificacao")
        .maybeSingle(),
      db.from("empreendimentos").select("nome").eq("id", empId).maybeSingle(),
      db
        .from("otp_validacoes")
        .update({ status: "validado", validado_em: nowIso })
        .eq("id", otpRow.id),
      db
        .from("contacts")
        .update({ wa_trusted_until: trustedUntil, wa_revoked_at: null })
        .eq("id", opts.contactId)
        .eq("workspace_id", opts.workspaceId),
    ]);

    const nome = (contatoData?.nome as string | null) ?? null;
    const unidade = (contatoData?.unidade_identificacao as string | null) ?? null;
    const empNome = (empData?.nome as string | null) ?? null;

    return {
      ok: true,
      status: "validado",
      trustedUntil,
      contatoAutenticadoId,
      empreendimentoId: empId,
      empreendimentoNome: empNome,
      nome,
      unidadeIdentificacao: unidade,
      message: buildAuthenticatedMenuMessage({
        channel: effectiveChannel,
        nome,
        unidade,
        empreendimentoNome: empNome,
      }),
    };
  }

  // 2. Fallback legado: `contact_otp_codes`
  const { data: activeOtp } = await db
    .from("contact_otp_codes")
    .select("id, code_hash, attempts, expires_at")
    .eq("workspace_id", opts.workspaceId)
    .eq("contact_id", opts.contactId)
    .is("used_at", null)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!activeOtp) {
    return {
      ok: false,
      status: "nao_encontrado",
      message: buildOtpExpiredMessage(),
    };
  }

  if (isOtpExpired(String(activeOtp.expires_at))) {
    await db.from("contact_otp_codes").update({ revoked_at: nowIso }).eq("id", activeOtp.id);
    return {
      ok: false,
      status: "expirado",
      message: buildOtpExpiredMessage(),
    };
  }

  const currentAttempts = Number(activeOtp.attempts ?? 0);
  if (currentAttempts >= OTP_MAX_ATTEMPTS) {
    await db.from("contact_otp_codes").update({ revoked_at: nowIso }).eq("id", activeOtp.id);
    return {
      ok: false,
      status: "bloqueado",
      message: buildOtpBlockedMessage(),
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
      status: exhausted ? "bloqueado" : "incorreto",
      message: exhausted ? buildOtpBlockedMessage() : buildOtpWrongCodeMessage(remaining),
    };
  }

  const trustedUntil = new Date(Date.now() + getTrustDurationMs(canal)).toISOString();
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
    status: "validado",
    trustedUntil,
    message: buildAuthenticatedMenuMessage({ channel: canal }),
  };
}

/**
 * Revoga imediatamente a sessão confiável de um contato (1 clique no CMS/Contatos),
 * sincronizando `contacts` e `contatos_autenticados`.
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
    db
      .from("contatos_autenticados")
      .update({
        sessao_confiavel_ate: null,
        revogado_em: nowIso,
        autorizado_chamados: false,
        atualizado_em: nowIso,
      })
      .eq("workspace_id", opts.workspaceId)
      .eq("contact_id", opts.contactId),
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

export interface ContactTicketAccessStatus {
  allowed: boolean;
  revoked: boolean;
  trusted: boolean;
  contatoAutenticadoId?: string | null;
  empreendimentoId?: string | null;
  nome?: string | null;
  unidadeIdentificacao?: string | null;
}

/**
 * Verifica se o contato possui sessão confiável ativa em `contatos_autenticados` (ou `contacts`)
 * e se não foi revogado pela administração.
 */
export async function checkContactWhatsappTicketAccess(
  workspaceId: string,
  contactId: string,
  empreendimentoId?: string | null,
): Promise<ContactTicketAccessStatus> {
  const db = admin();

  // 1. Verifica primeiro em `contatos_autenticados` (try/catch defensivo para compatibilidade com stubs/schema antigo)
  try {
    let authQ = db
      .from("contatos_autenticados")
      .select(
        "id, empreendimento_id, nome, unidade_identificacao, autorizado_chamados, sessao_confiavel_ate, revogado_em",
      )
      .eq("workspace_id", workspaceId)
      .eq("contact_id", contactId)
      .order("atualizado_em", { ascending: false })
      .limit(1);

    if (empreendimentoId) {
      authQ = authQ.eq("empreendimento_id", empreendimentoId);
    }

    const { data: authRow, error: authErr } = await authQ.maybeSingle();
    if (!authErr && authRow) {
      const trusted = isContactSessionTrusted(authRow);
      const revoked = (Boolean(authRow.revogado_em) || authRow.autorizado_chamados === false) && !trusted;
      return {
        allowed: !revoked,
        revoked,
        trusted,
        contatoAutenticadoId: String(authRow.id),
        empreendimentoId: String(authRow.empreendimento_id),
        nome: (authRow.nome as string | null) ?? null,
        unidadeIdentificacao: (authRow.unidade_identificacao as string | null) ?? null,
      };
    }
  } catch {
    // fallback seguro para tabela `contacts`
  }

  // 2. Fallback para tabela `contacts`
  try {
    const { data, error } = await db
      .from("contacts")
      .select("wa_trusted_until, wa_revoked_at")
      .eq("id", contactId)
      .eq("workspace_id", workspaceId)
      .maybeSingle();

    if (error && isMissingTableOrColError(error)) {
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
  } catch {
    return { allowed: true, revoked: false, trusted: false };
  }
}
