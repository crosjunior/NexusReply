import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { admin } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import { env } from "@/lib/env";
import { notify } from "@/lib/crm/audit";
import { maskPhoneLast4 } from "./otp-core";
import { waSendText } from "@/lib/runtime/wa-send";
import type { ContactRow, ConversationRow, RunContext, WaAccountRow } from "@/lib/runtime/types";

const APPROVAL_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas

export function hashApprovalToken(rawToken: string): string {
  return createHash("sha256").update(`access-approval:${rawToken.trim()}`).digest("hex");
}

function generateApprovalToken(): { rawToken: string; tokenHash: string; expiresAt: string } {
  const rawToken = randomBytes(32).toString("hex");
  return {
    rawToken,
    tokenHash: hashApprovalToken(rawToken),
    expiresAt: new Date(Date.now() + APPROVAL_TOKEN_TTL_MS).toISOString(),
  };
}

/**
 * Envia mensagem WhatsApp best-effort usando a conta ativa do workspace (Meta Cloud API ou Evolution).
 */
async function sendWorkspaceWhatsAppBestEffort(
  workspaceId: string,
  targetPhone: string,
  text: string,
): Promise<boolean> {
  const digits = targetPhone.replace(/\D/g, "");
  if (!digits) return false;

  try {
    const db = admin();
    const { data: acc } = await db
      .from("whatsapp_accounts")
      .select(
        "id, workspace_id, phone_number_id, waba_id, display_phone_number, name, access_token_enc, status, provider, instance_name, api_url",
      )
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .limit(1)
      .maybeSingle<WaAccountRow>();

    if (!acc || !acc.access_token_enc) return false;

    const token = decrypt(acc.access_token_enc);
    const fakeContact = {
      id: "system",
      workspace_id: workspaceId,
      phone_number: digits,
      wa_jid: `${digits}@s.whatsapp.net`,
      name: null,
    } as unknown as ContactRow;
    const fakeConv = {
      id: "system",
      workspace_id: workspaceId,
      contact_id: "system",
      status: "bot",
    } as ConversationRow;

    const ctx: RunContext = {
      channel: "whatsapp",
      account: acc,
      contact: fakeContact,
      conversation: fakeConv,
      token,
    };

    await waSendText(ctx, text);
    return true;
  } catch (err) {
    console.warn("[access-approval] falha best-effort ao enviar WhatsApp:", err);
    return false;
  }
}

/**
 * Envia e-mail best-effort via Resend se `RESEND_API_KEY` estiver configurada no ambiente.
 */
async function sendApprovalEmailBestEffort(opts: {
  to: string;
  subject: string;
  text: string;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL || "noreply@nexusreply.com.br";
  if (!apiKey || !opts.to) return false;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [opts.to],
        subject: opts.subject,
        text: opts.text,
      }),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok;
  } catch (err) {
    console.warn("[access-approval] falha best-effort ao enviar e-mail:", err);
    return false;
  }
}

export interface CreateAccessRequestInput {
  workspaceId: string;
  empreendimentoId: string;
  nome: string;
  email: string;
  telefone: string;
  unidadeIdentificacao: string;
  perfilSolicitado?: "lojista" | "proprietario_sala" | "gerente" | "administracao";
  sessaoChatId?: string | null;
  canalOrigem?: "whatsapp" | "webchat" | "instagram";
}

export interface CreateAccessRequestResult {
  id: string;
  status: "pendente";
  notifiedResponsavel: boolean;
  responsavelNome?: string | null;
  magicLinkUrl?: string;
  publicMessage: string;
}

/**
 * Cria solicitação em `solicitacoes_acesso_chamados`, localiza o `responsavel_principal` da unidade,
 * gera token 24h (salvo como SHA-256 em `token_hash`) e envia magic link de aprovação em 1 clique.
 * Caso não haja `responsavel_principal`, mantém `pendente` para o card do `gestor_unidade` no Dashboard.
 */
export async function createAccessRequest(
  input: CreateAccessRequestInput,
): Promise<CreateAccessRequestResult> {
  const db = admin();
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanUnidade = input.unidadeIdentificacao.trim();
  const cleanNome = input.nome.trim();
  const cleanTel = input.telefone.trim();
  const perfil = input.perfilSolicitado ?? "lojista";

  // 1. Busca `responsavel_principal` para `(empreendimento_id, unidade_identificacao)`
  const [{ data: responsavel }, { data: emp }] = await Promise.all([
    db
      .from("contatos_autenticados")
      .select("id, nome, email, telefone")
      .eq("empreendimento_id", input.empreendimentoId)
      .ilike("unidade_identificacao", cleanUnidade)
      .eq("perfil", "responsavel_principal")
      .eq("autorizado_chamados", true)
      .is("revogado_em", null)
      .limit(1)
      .maybeSingle(),
    db
      .from("empreendimentos")
      .select("nome")
      .eq("id", input.empreendimentoId)
      .maybeSingle(),
  ]);

  const empNome = (emp?.nome as string | null) ?? "Empreendimento";
  const { rawToken, tokenHash, expiresAt } = generateApprovalToken();
  const magicLinkUrl = `${env.appUrl}/acesso/aprovar/${rawToken}`;

  const { data: created, error } = await db
    .from("solicitacoes_acesso_chamados")
    .insert({
      workspace_id: input.workspaceId,
      empreendimento_id: input.empreendimentoId,
      nome: cleanNome,
      email: cleanEmail,
      telefone: cleanTel,
      unidade_identificacao: cleanUnidade,
      perfil_solicitado: perfil,
      status: "pendente",
      responsavel_principal_id: responsavel?.id ?? null,
      token_hash: tokenHash,
      token_expira_em: expiresAt,
      sessao_chat_id: input.sessaoChatId ?? null,
      canal_origem: input.canalOrigem ?? "whatsapp",
    })
    .select("id")
    .single();

  if (error || !created) {
    throw new Error(`Falha ao criar solicitação de acesso: ${error?.message ?? "erro desconhecido"}`);
  }

  let notifiedResponsavel = false;
  if (responsavel?.telefone) {
    const waText =
      `🔐 *Solicitação de acesso a chamados — ${empNome}*\n\n` +
      `• Solicitante: *${cleanNome}*\n` +
      `• E-mail: ${cleanEmail}\n` +
      `• Telefone: ${maskPhoneLast4(cleanTel)}\n` +
      `• Unidade: *${cleanUnidade}*\n\n` +
      `Aprove ou recuse em 1 clique (válido por 24h):\n${magicLinkUrl}`;

    notifiedResponsavel = await sendWorkspaceWhatsAppBestEffort(
      input.workspaceId,
      String(responsavel.telefone),
      waText,
    );

    if (responsavel.email) {
      await sendApprovalEmailBestEffort({
        to: String(responsavel.email),
        subject: `[${empNome}] Solicitação de acesso para chamados — ${cleanUnidade}`,
        text: waText.replace(/\*/g, ""),
      });
    }
  } else {
    // Sem responsável principal: notifica o gestor da unidade no Dashboard
    await notify(input.workspaceId, {
      type: "access_request_pending",
      title: `Nova solicitação de acesso — ${empNome}`,
      body: `${cleanNome} (${cleanEmail}) solicitou acesso à unidade ${cleanUnidade}.`,
      link: "/app/dashboard",
      severity: "warning",
    });
  }

  const publicMessage = notifiedResponsavel
    ? `Registramos sua solicitação de acesso para *${cleanUnidade}* (${empNome}) e enviamos um link de aprovação rápida ao responsável principal da unidade. Assim que for aprovado, avisaremos por aqui.`
    : `Registramos sua solicitação de acesso para *${cleanUnidade}* (${empNome}) junto à administração. Assim que a equipe aprovar seu cadastro, você receberá a confirmação por aqui.`;

  return {
    id: String(created.id),
    status: "pendente",
    notifiedResponsavel,
    responsavelNome: (responsavel?.nome as string | null) ?? null,
    magicLinkUrl,
    publicMessage,
  };
}

export interface AccessRequestPreview {
  id: string;
  empreendimentoNome: string;
  nome: string;
  email: string;
  telefoneMascarado: string;
  unidadeIdentificacao: string;
  perfilSolicitado: string;
  status: "pendente" | "aprovada" | "recusada" | "expirada";
  expirado: boolean;
  criadoEm: string;
}

export async function getAccessRequestPreviewByToken(
  rawToken: string,
): Promise<AccessRequestPreview | null> {
  if (!rawToken || rawToken.trim().length < 16) return null;
  const db = admin();
  const tokenHash = hashApprovalToken(rawToken);

  const { data: reqRow } = await db
    .from("solicitacoes_acesso_chamados")
    .select(
      "id, empreendimento_id, nome, email, telefone, unidade_identificacao, perfil_solicitado, status, token_expira_em, criado_em",
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!reqRow) return null;

  const { data: emp } = await db
    .from("empreendimentos")
    .select("nome")
    .eq("id", reqRow.empreendimento_id)
    .maybeSingle();

  const expired =
    Boolean(reqRow.token_expira_em) && Date.parse(String(reqRow.token_expira_em)) < Date.now();
  const effectiveStatus =
    reqRow.status === "pendente" && expired
      ? "expirada"
      : (reqRow.status as AccessRequestPreview["status"]);

  return {
    id: String(reqRow.id),
    empreendimentoNome: (emp?.nome as string | null) ?? "Empreendimento",
    nome: String(reqRow.nome),
    email: String(reqRow.email),
    telefoneMascarado: maskPhoneLast4(String(reqRow.telefone ?? "")),
    unidadeIdentificacao: String(reqRow.unidade_identificacao),
    perfilSolicitado: String(reqRow.perfil_solicitado ?? "lojista"),
    status: effectiveStatus,
    expirado: expired,
    criadoEm: String(reqRow.criado_em),
  };
}

export interface DecideAccessRequestResult {
  ok: boolean;
  status?: "aprovada" | "recusada";
  error?: string;
}

async function applyAccessRequestDecision(
  reqRow: {
    id: string;
    workspace_id: string | null;
    empreendimento_id: string;
    nome: string;
    email: string;
    telefone: string;
    unidade_identificacao: string;
    perfil_solicitado: string;
    status: string;
    token_expira_em?: string | null;
  },
  action: "approve" | "reject",
  decidedBy: string,
  checkTokenExpiry: boolean,
): Promise<DecideAccessRequestResult> {
  const db = admin();
  const nowIso = new Date().toISOString();

  if (reqRow.status !== "pendente") {
    return { ok: false, error: `Esta solicitação já foi finalizada (${reqRow.status}).` };
  }

  if (
    checkTokenExpiry &&
    reqRow.token_expira_em &&
    Date.parse(String(reqRow.token_expira_em)) < Date.now()
  ) {
    await db
      .from("solicitacoes_acesso_chamados")
      .update({ status: "expirada", decidido_em: nowIso })
      .eq("id", reqRow.id);
    return { ok: false, error: "Este link de aprovação expirou (validade de 24 horas)." };
  }

  if (action === "reject") {
    const { error } = await db
      .from("solicitacoes_acesso_chamados")
      .update({
        status: "recusada",
        aprovado_por: decidedBy,
        decidido_em: nowIso,
      })
      .eq("id", reqRow.id);
    if (error) return { ok: false, error: error.message };
    return { ok: true, status: "recusada" };
  }

  // Approve: upsert em `contatos_autenticados` com `autorizado_chamados = true`
  const cleanEmail = reqRow.email.trim().toLowerCase();
  const cleanPhone = reqRow.telefone.trim();
  const validPerfis = new Set([
    "responsavel_principal",
    "lojista",
    "proprietario_sala",
    "gerente",
    "administracao",
  ]);
  const perfil = validPerfis.has(reqRow.perfil_solicitado)
    ? reqRow.perfil_solicitado
    : "lojista";

  const { data: existingAuth } = await db
    .from("contatos_autenticados")
    .select("id")
    .eq("empreendimento_id", reqRow.empreendimento_id)
    .ilike("email", cleanEmail)
    .eq("telefone", cleanPhone)
    .maybeSingle();

  if (existingAuth?.id) {
    const { error: upErr } = await db
      .from("contatos_autenticados")
      .update({
        nome: reqRow.nome,
        unidade_identificacao: reqRow.unidade_identificacao,
        perfil,
        autorizado_chamados: true,
        revogado_em: null,
        atualizado_em: nowIso,
      })
      .eq("id", existingAuth.id);
    if (upErr) return { ok: false, error: upErr.message };
  } else {
    const { error: insErr } = await db.from("contatos_autenticados").insert({
      workspace_id: reqRow.workspace_id,
      empreendimento_id: reqRow.empreendimento_id,
      nome: reqRow.nome,
      email: cleanEmail,
      telefone: cleanPhone,
      perfil,
      unidade_identificacao: reqRow.unidade_identificacao,
      autorizado_chamados: true,
      atualizado_em: nowIso,
    });
    if (insErr) return { ok: false, error: insErr.message };
  }

  const { error: updReqErr } = await db
    .from("solicitacoes_acesso_chamados")
    .update({
      status: "aprovada",
      aprovado_por: decidedBy,
      decidido_em: nowIso,
    })
    .eq("id", reqRow.id);
  if (updReqErr) return { ok: false, error: updReqErr.message };

  // Notifica solicitante via WhatsApp (best-effort)
  if (reqRow.workspace_id && cleanPhone) {
    const { data: emp } = await db
      .from("empreendimentos")
      .select("nome")
      .eq("id", reqRow.empreendimento_id)
      .maybeSingle();
    const empNome = (emp?.nome as string | null) ?? "Empreendimento";
    await sendWorkspaceWhatsAppBestEffort(
      reqRow.workspace_id,
      cleanPhone,
      `✅ *Acesso aprovado — ${empNome}*\n\nOlá, *${reqRow.nome}*! Seu cadastro para a unidade *${reqRow.unidade_identificacao}* foi liberado.\n\nAgora você já pode abrir e consultar chamados informando seu e-mail (*${cleanEmail}*) aqui no chat.`,
    );
  }

  return { ok: true, status: "aprovada" };
}

export async function decideAccessRequestByToken(
  token: string,
  action: "approve" | "reject",
): Promise<DecideAccessRequestResult> {
  if (!token || token.trim().length < 16) {
    return { ok: false, error: "Token inválido." };
  }
  const db = admin();
  const tokenHash = hashApprovalToken(token);

  const { data: reqRow } = await db
    .from("solicitacoes_acesso_chamados")
    .select(
      "id, workspace_id, empreendimento_id, nome, email, telefone, unidade_identificacao, perfil_solicitado, status, token_expira_em",
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (!reqRow) {
    return { ok: false, error: "Solicitação não encontrada ou link inválido." };
  }

  return applyAccessRequestDecision(reqRow, action, "responsavel_principal:magic_link", true);
}

export async function decideAccessRequestById(
  id: string,
  action: "approve" | "reject",
  decidedBy: string,
): Promise<DecideAccessRequestResult> {
  if (!id) return { ok: false, error: "ID obrigatório." };
  const db = admin();

  const { data: reqRow } = await db
    .from("solicitacoes_acesso_chamados")
    .select(
      "id, workspace_id, empreendimento_id, nome, email, telefone, unidade_identificacao, perfil_solicitado, status",
    )
    .eq("id", id)
    .maybeSingle();

  if (!reqRow) {
    return { ok: false, error: "Solicitação não encontrada." };
  }

  return applyAccessRequestDecision(reqRow, action, decidedBy, false);
}
