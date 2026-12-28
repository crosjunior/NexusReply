"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { decrypt } from "@/lib/crypto";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import { isWorkspaceFeatureEnabled } from "@/lib/workspace/features";
import { waSendDocument } from "@/lib/runtime/wa-send";
import type { ContactRow, ConversationRow, RunContext, WaAccountRow } from "@/lib/runtime/types";
import { moveDealStage } from "./actions";
import { generateProposalPdfBytes } from "@/lib/crm/proposals-pdf";
import {
  DEFAULT_PROPOSAL_TEMPLATE,
  PROPOSAL_STATUS_LABELS,
  buildProposalStoragePath,
  calculateProposalTotals,
  formatBrl,
  isMissingProposalsTableError,
  isStoragePathOwnedByWorkspace,
  nextProposalNumber,
  nextProposalVersion,
  renderProposalTemplate,
  resolveTargetStageForProposalStatus,
  type ProposalItem,
  type ProposalRow,
  type ProposalStatus,
  type ProposalTemplateRow,
  type StageCandidate,
} from "@/lib/crm/proposals";

function fmtDateBr(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function fmtDateIso(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${yyyy}-${mm}-${dd}`;
}

async function assertProposalsEnabled(workspaceId: string): Promise<string | null> {
  const enabled = await isWorkspaceFeatureEnabled(workspaceId, "proposals");
  if (!enabled) {
    return "O recurso de propostas comerciais não está habilitado para esta empresa.";
  }
  return null;
}

export async function generateProposalAction(input: {
  dealId: string;
  templateId?: string | null;
  items: ProposalItem[];
  validityDays?: number;
  notes?: string | null;
  newSequence?: boolean;
}): Promise<ActionResult<{ id: string; number: string; version: number; total_amount: number }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "deals", "U");

    const disabledErr = await assertProposalsEnabled(ctx.workspaceId);
    if (disabledErr) return { ok: false, error: disabledErr };

    const totals = calculateProposalTotals(input.items ?? []);
    if (totals.itemsCount === 0) {
      return { ok: false, error: "Selecione pelo menos um item do catálogo para gerar a proposta." };
    }

    const db = admin();

    const [dealRes, wsRes, dealPropsRes, tplRes] = await Promise.all([
      db
        .from("deals")
        .select("id, title, contact_id, company_id, contacts(id, name, email, phone_number), companies(id, name, trade_name)")
        .eq("id", input.dealId)
        .eq("workspace_id", ctx.workspaceId)
        .is("deleted_at", null)
        .maybeSingle(),
      db
        .from("workspaces")
        .select("name, trade_name, legal_name, cnpj, contact_email, phone")
        .eq("id", ctx.workspaceId)
        .maybeSingle(),
      db
        .from("proposals")
        .select("id, number, version")
        .eq("workspace_id", ctx.workspaceId)
        .eq("deal_id", input.dealId)
        .order("created_at", { ascending: false })
        .limit(50),
      input.templateId
        ? db
            .from("proposal_templates")
            .select("*")
            .eq("id", input.templateId)
            .eq("workspace_id", ctx.workspaceId)
            .maybeSingle<ProposalTemplateRow>()
        : db
            .from("proposal_templates")
            .select("*")
            .eq("workspace_id", ctx.workspaceId)
            .order("is_default", { ascending: false })
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle<ProposalTemplateRow>(),
    ]);

    if (dealPropsRes.error && isMissingProposalsTableError(dealPropsRes.error)) {
      return {
        ok: false,
        error: "As tabelas de propostas (migration 0031) ainda não foram aplicadas no banco de dados.",
      };
    }

    const deal = dealRes.data;
    if (!deal) return { ok: false, error: "Negócio não encontrado." };

    const dealProposals = (dealPropsRes.data ?? []) as Array<{ id: string; number: string; version: number }>;
    const year = new Date().getUTCFullYear();

    let proposalNumber: string;
    let version: number;

    if (!input.newSequence && dealProposals.length > 0) {
      proposalNumber = dealProposals[0].number;
      const sameNumberVersions = dealProposals
        .filter((p) => p.number === proposalNumber)
        .map((p) => Number(p.version) || 1);
      version = nextProposalVersion(sameNumberVersions);
    } else {
      const { data: rpcPropNum, error: rpcPropErr } = await db.rpc("next_proposal_number", {
        p_workspace_id: ctx.workspaceId,
        p_year: year,
      });
      if (!rpcPropErr && typeof rpcPropNum === "string" && rpcPropNum.trim()) {
        proposalNumber = rpcPropNum.trim();
      } else {
        const { data: wsProps } = await db
          .from("proposals")
          .select("number")
          .eq("workspace_id", ctx.workspaceId)
          .order("created_at", { ascending: false })
          .limit(500);
        proposalNumber = nextProposalNumber(
          ((wsProps ?? []) as Array<{ number: string }>).map((p) => p.number),
          year,
        );
      }
      version = 1;
    }

    const template = tplRes.data ?? null;
    const validityDays = Math.max(
      1,
      Math.min(365, Number(input.validityDays) || template?.validity_days || DEFAULT_PROPOSAL_TEMPLATE.validity_days),
    );
    const now = new Date();
    const validUntil = new Date(now.getTime() + validityDays * 86_400_000);

    const contact = deal.contacts as unknown as {
      id: string;
      name: string | null;
      email: string | null;
      phone_number: string | null;
    } | null;
    const company = deal.companies as unknown as {
      id: string;
      name: string;
      trade_name: string | null;
    } | null;
    const ws = wsRes.data as {
      name?: string | null;
      trade_name?: string | null;
      legal_name?: string | null;
      cnpj?: string | null;
      contact_email?: string | null;
      phone?: string | null;
    } | null;

    const companyDisplayName = ws?.trade_name || ws?.legal_name || ws?.name || "Proposta Comercial";
    const companyContact = [ws?.contact_email, ws?.phone].filter(Boolean).join(" · ") || null;

    const renderedBody = renderProposalTemplate(
      template?.body_template || DEFAULT_PROPOSAL_TEMPLATE.body_template,
      {
        contato: contact?.name || "Cliente",
        empresa: company?.trade_name || company?.name || companyDisplayName,
        negocio: deal.title,
        validade: fmtDateBr(validUntil),
        total: formatBrl(totals.totalAmount),
        recorrente: formatBrl(totals.recurringAmount),
        numero: proposalNumber,
        versao: version,
      },
    );

    const pdfBytes = await generateProposalPdfBytes({
      companyName: companyDisplayName,
      companyDocument: ws?.cnpj ? `CNPJ ${ws.cnpj}` : null,
      companyContact,
      number: proposalNumber,
      version,
      issueDate: fmtDateBr(now),
      validityDate: fmtDateBr(validUntil),
      dealTitle: deal.title,
      contactName: contact?.name ?? null,
      contactCompany: company?.trade_name || company?.name || null,
      contactEmail: contact?.email ?? null,
      contactPhone: contact?.phone_number ?? null,
      headerText: template?.header_text || DEFAULT_PROPOSAL_TEMPLATE.header_text,
      bodyText: renderedBody,
      termsText: template?.terms_text || DEFAULT_PROPOSAL_TEMPLATE.terms_text,
      notes: input.notes?.trim() || null,
      items: totals.normalizedItems,
    });

    const storagePath = buildProposalStoragePath(ctx.workspaceId, deal.id, proposalNumber, version);
    const { error: uploadErr } = await db.storage
      .from("proposals")
      .upload(storagePath, Buffer.from(pdfBytes), {
        contentType: "application/pdf",
        upsert: true,
      });
    if (uploadErr) {
      return { ok: false, error: `Falha ao salvar o PDF da proposta no armazenamento: ${uploadErr.message}` };
    }

    const { data: created, error: insertErr } = await db
      .from("proposals")
      .insert({
        workspace_id: ctx.workspaceId,
        deal_id: deal.id,
        template_id: template?.id ?? null,
        number: proposalNumber,
        version,
        status: "draft",
        storage_path: storagePath,
        total_amount: totals.totalAmount,
        recurring_amount: totals.recurringAmount,
        validity_date: fmtDateIso(validUntil),
        items: totals.normalizedItems,
        notes: input.notes?.trim() || null,
        created_by: ctx.userId,
      })
      .select("id, number, version, total_amount")
      .single();

    if (insertErr) throw insertErr;

    try {
      await db.from("activities").insert({
        workspace_id: ctx.workspaceId,
        type: "note",
        title: `Proposta ${proposalNumber} (v${version}) gerada`,
        description: `${totals.itemsCount} item(ns) · Total: ${formatBrl(totals.totalAmount)}${
          totals.recurringAmount > 0 ? ` · Recorrente: ${formatBrl(totals.recurringAmount)}/mês` : ""
        }`,
        deal_id: deal.id,
        contact_id: deal.contact_id ?? null,
        company_id: deal.company_id ?? null,
        owner_user_id: ctx.userId,
        created_by: ctx.userId,
        completed_at: now.toISOString(),
      });
    } catch (actErr) {
      console.warn("[proposals] falha ao registrar atividade da proposta:", actErr);
    }

    try {
      await logAudit(ctx.workspaceId, {
        actorUserId: ctx.userId,
        actorEmail: ctx.userEmail,
        action: "create",
        entity: "proposal",
        entityId: created.id,
        summary: `Proposta ${proposalNumber} v${version} gerada (${formatBrl(totals.totalAmount)})`,
      });
    } catch {
      /* auditoria isolada */
    }

    revalidatePath(`/app/deals/${deal.id}`);
    return {
      ok: true,
      data: {
        id: created.id,
        number: created.number,
        version: Number(created.version),
        total_amount: Number(created.total_amount),
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function getProposalDownloadUrlAction(proposalId: string): Promise<ActionResult<{ url: string; filename: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "deals", "R");
    const db = admin();

    const { data: proposal, error } = await db
      .from("proposals")
      .select("id, number, version, storage_path")
      .eq("id", proposalId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();

    if (error && isMissingProposalsTableError(error)) {
      return { ok: false, error: "Tabela de propostas não encontrada." };
    }
    if (!proposal || !proposal.storage_path) {
      return { ok: false, error: "Arquivo PDF da proposta não encontrado." };
    }
    if (!isStoragePathOwnedByWorkspace(proposal.storage_path, ctx.workspaceId)) {
      return { ok: false, error: "Acesso negado ao arquivo solicitado." };
    }

    const { data: signed, error: signErr } = await db.storage
      .from("proposals")
      .createSignedUrl(proposal.storage_path, 900);
    if (signErr || !signed?.signedUrl) {
      return { ok: false, error: signErr?.message || "Não foi possível gerar o link de download." };
    }

    return {
      ok: true,
      data: {
        url: signed.signedUrl,
        filename: `${proposal.number}-v${proposal.version}.pdf`,
      },
    };
  } catch (err) {
    return fail(err);
  }
}

export async function sendProposalWhatsappAction(input: {
  proposalId: string;
  caption?: string | null;
}): Promise<ActionResult<{ mid?: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "deals", "U");

    const disabledErr = await assertProposalsEnabled(ctx.workspaceId);
    if (disabledErr) return { ok: false, error: disabledErr };

    const db = admin();
    const { data: proposal } = await db
      .from("proposals")
      .select("*")
      .eq("id", input.proposalId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle<ProposalRow>();

    if (!proposal || !proposal.storage_path) {
      return { ok: false, error: "Proposta ou PDF não encontrado." };
    }
    if (!isStoragePathOwnedByWorkspace(proposal.storage_path, ctx.workspaceId)) {
      return { ok: false, error: "Acesso negado ao arquivo da proposta." };
    }

    const { data: deal } = await db
      .from("deals")
      .select("id, title, pipeline_id, stage_id, contact_id, company_id, conversation_id")
      .eq("id", proposal.deal_id)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (!deal) return { ok: false, error: "Negócio vinculado não encontrado." };

    let conv: ConversationRow | null = null;
    if (deal.conversation_id) {
      const { data } = await db
        .from("conversations")
        .select("id, workspace_id, contact_id, channel, wa_account_id, ig_account_id, status")
        .eq("id", deal.conversation_id)
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle<ConversationRow>();
      if (data?.channel === "whatsapp") conv = data;
    }

    if (!conv && deal.contact_id) {
      const { data } = await db
        .from("conversations")
        .select("id, workspace_id, contact_id, channel, wa_account_id, ig_account_id, status")
        .eq("workspace_id", ctx.workspaceId)
        .eq("contact_id", deal.contact_id)
        .eq("channel", "whatsapp")
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle<ConversationRow>();
      conv = data ?? null;
    }

    if (!conv) {
      return { ok: false, error: "Nenhuma conversa de WhatsApp vinculada a este negócio ou contato." };
    }

    const { data: contact } = await db
      .from("contacts")
      .select("*")
      .eq("id", conv.contact_id)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle<ContactRow>();
    if (!contact || (!contact.phone_number && !contact.wa_jid)) {
      return { ok: false, error: "Contato não possui telefone de WhatsApp válido." };
    }

    const waAccountId = conv.wa_account_id || contact.wa_account_id;
    let waAccount: WaAccountRow | null = null;
    if (waAccountId) {
      const { data } = await db
        .from("whatsapp_accounts")
        .select("*")
        .eq("id", waAccountId)
        .eq("workspace_id", ctx.workspaceId)
        .eq("status", "active")
        .maybeSingle<WaAccountRow>();
      waAccount = data ?? null;
    }
    if (!waAccount) {
      const { data } = await db
        .from("whatsapp_accounts")
        .select("*")
        .eq("workspace_id", ctx.workspaceId)
        .eq("status", "active")
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle<WaAccountRow>();
      waAccount = data ?? null;
    }
    if (!waAccount) {
      return { ok: false, error: "Nenhuma conta de WhatsApp ativa encontrada nesta empresa." };
    }

    const { data: signed, error: signErr } = await db.storage
      .from("proposals")
      .createSignedUrl(proposal.storage_path, 3600);
    if (signErr || !signed?.signedUrl) {
      return { ok: false, error: signErr?.message || "Falha ao gerar link temporário do PDF." };
    }

    const filename = `${proposal.number}-v${proposal.version}.pdf`;
    const caption =
      input.caption?.trim() ||
      `Olá! Segue a proposta comercial ${proposal.number} (v${proposal.version}) referente a "${deal.title}".`;

    const runCtx: RunContext = {
      channel: "whatsapp",
      account: waAccount,
      token: decrypt(waAccount.access_token_enc),
      contact,
      conversation: conv,
    };

    const mid = await waSendDocument(runCtx, {
      url: signed.signedUrl,
      filename,
      caption,
      source: "agent",
    });

    const nowIso = new Date().toISOString();
    const nextStatus: ProposalStatus = proposal.status === "draft" ? "sent" : proposal.status;
    await db
      .from("proposals")
      .update({
        status: nextStatus,
        sent_at: proposal.sent_at ?? nowIso,
        updated_at: nowIso,
      })
      .eq("id", proposal.id)
      .eq("workspace_id", ctx.workspaceId);

    // Move etapa para "Proposta" (se existir etapa compatível à frente) sem criar etapas novas
    try {
      const { data: stages } = await db
        .from("pipeline_stages")
        .select("id, name, position, is_won, is_lost")
        .eq("pipeline_id", deal.pipeline_id)
        .order("position");
      const targetStage = resolveTargetStageForProposalStatus(
        (stages ?? []) as StageCandidate[],
        deal.stage_id,
        "sent",
      );
      if (targetStage) {
        await moveDealStage({
          dealId: deal.id,
          toStageId: targetStage.id,
          reason: `Proposta ${proposal.number} (v${proposal.version}) enviada via WhatsApp`,
        });
      }
    } catch (stageErr) {
      console.warn("[proposals] falha ao refletir envio no funil:", stageErr);
    }

    try {
      await db.from("activities").insert({
        workspace_id: ctx.workspaceId,
        type: "message",
        title: `Proposta ${proposal.number} (v${proposal.version}) enviada via WhatsApp`,
        description: caption,
        deal_id: deal.id,
        contact_id: deal.contact_id ?? null,
        company_id: deal.company_id ?? null,
        owner_user_id: ctx.userId,
        created_by: ctx.userId,
        completed_at: nowIso,
      });
    } catch {
      /* atividade isolada */
    }

    try {
      await logAudit(ctx.workspaceId, {
        actorUserId: ctx.userId,
        actorEmail: ctx.userEmail,
        action: "send_whatsapp",
        entity: "proposal",
        entityId: proposal.id,
        summary: `Proposta ${proposal.number} v${proposal.version} enviada via WhatsApp`,
      });
    } catch {
      /* auditoria isolada */
    }

    revalidatePath(`/app/deals/${deal.id}`);
    return { ok: true, data: { mid } };
  } catch (err) {
    return fail(err);
  }
}

export async function updateProposalStatusAction(input: {
  proposalId: string;
  status: "sent" | "accepted" | "rejected";
  lossReason?: string | null;
}): Promise<ActionResult<{ stageMovedTo?: string | null }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "deals", "U");

    const disabledErr = await assertProposalsEnabled(ctx.workspaceId);
    if (disabledErr) return { ok: false, error: disabledErr };

    if (!["sent", "accepted", "rejected"].includes(input.status)) {
      return { ok: false, error: "Status de proposta inválido." };
    }
    const cleanLossReason = input.lossReason?.trim() || null;
    if (input.status === "rejected" && !cleanLossReason) {
      return { ok: false, error: "Informe o motivo da recusa da proposta." };
    }

    const db = admin();
    const { data: proposal } = await db
      .from("proposals")
      .select("id, deal_id, number, version, status, sent_at")
      .eq("id", input.proposalId)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (!proposal) return { ok: false, error: "Proposta não encontrada." };

    const { data: deal } = await db
      .from("deals")
      .select("id, pipeline_id, stage_id, contact_id, company_id")
      .eq("id", proposal.deal_id)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (!deal) return { ok: false, error: "Negócio não encontrado." };

    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = {
      status: input.status,
      updated_at: nowIso,
    };
    if (input.status === "sent") {
      patch.sent_at = proposal.sent_at ?? nowIso;
    } else {
      patch.responded_at = nowIso;
    }
    if (input.status === "rejected") {
      patch.loss_reason = cleanLossReason;
    }

    const { error: updErr } = await db
      .from("proposals")
      .update(patch)
      .eq("id", proposal.id)
      .eq("workspace_id", ctx.workspaceId);
    if (updErr) throw updErr;

    let stageMovedTo: string | null = null;
    try {
      const { data: stages } = await db
        .from("pipeline_stages")
        .select("id, name, position, is_won, is_lost")
        .eq("pipeline_id", deal.pipeline_id)
        .order("position");
      const targetStage = resolveTargetStageForProposalStatus(
        (stages ?? []) as StageCandidate[],
        deal.stage_id,
        input.status,
      );
      if (targetStage) {
        const moveRes = await moveDealStage({
          dealId: deal.id,
          toStageId: targetStage.id,
          reason: `Proposta ${proposal.number} (v${proposal.version}) marcada como ${PROPOSAL_STATUS_LABELS[input.status]}`,
          lostReason: input.status === "rejected" ? cleanLossReason ?? undefined : undefined,
        });
        if (moveRes.ok) stageMovedTo = targetStage.name;
      }
    } catch (stageErr) {
      console.warn("[proposals] falha ao mover etapa do funil:", stageErr);
    }

    try {
      await db.from("activities").insert({
        workspace_id: ctx.workspaceId,
        type: "note",
        title: `Proposta ${proposal.number} (v${proposal.version}): ${PROPOSAL_STATUS_LABELS[input.status]}`,
        description: cleanLossReason ? `Motivo: ${cleanLossReason}` : null,
        deal_id: deal.id,
        contact_id: deal.contact_id ?? null,
        company_id: deal.company_id ?? null,
        owner_user_id: ctx.userId,
        created_by: ctx.userId,
        completed_at: nowIso,
      });
    } catch {
      /* atividade isolada */
    }

    try {
      await logAudit(ctx.workspaceId, {
        actorUserId: ctx.userId,
        actorEmail: ctx.userEmail,
        action: "status_change",
        entity: "proposal",
        entityId: proposal.id,
        summary: `Proposta ${proposal.number} v${proposal.version} → ${PROPOSAL_STATUS_LABELS[input.status]}`,
      });
    } catch {
      /* auditoria isolada */
    }

    revalidatePath(`/app/deals/${deal.id}`);
    return { ok: true, data: { stageMovedTo } };
  } catch (err) {
    return fail(err);
  }
}

export async function saveProposalTemplateAction(input: {
  id?: string;
  name: string;
  header_text?: string | null;
  body_template?: string | null;
  terms_text?: string | null;
  validity_days?: number;
  is_default?: boolean;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "deals", "U");

    const disabledErr = await assertProposalsEnabled(ctx.workspaceId);
    if (disabledErr) return { ok: false, error: disabledErr };

    const name = input.name.trim();
    if (!name) return { ok: false, error: "Informe o nome do modelo de proposta." };

    const db = admin();
    const validityDays = Math.max(1, Math.min(365, Number(input.validity_days) || 15));

    if (input.is_default) {
      await db
        .from("proposal_templates")
        .update({ is_default: false })
        .eq("workspace_id", ctx.workspaceId);
    }

    const payload = {
      workspace_id: ctx.workspaceId,
      name,
      header_text: input.header_text?.trim() || DEFAULT_PROPOSAL_TEMPLATE.header_text,
      body_template: input.body_template?.trim() || DEFAULT_PROPOSAL_TEMPLATE.body_template,
      terms_text: input.terms_text?.trim() || DEFAULT_PROPOSAL_TEMPLATE.terms_text,
      validity_days: validityDays,
      is_default: Boolean(input.is_default),
      updated_at: new Date().toISOString(),
    };

    let savedId: string;
    if (input.id) {
      const { data, error } = await db
        .from("proposal_templates")
        .update(payload)
        .eq("id", input.id)
        .eq("workspace_id", ctx.workspaceId)
        .select("id")
        .single();
      if (error) throw error;
      savedId = data.id;
    } else {
      const { data, error } = await db
        .from("proposal_templates")
        .insert(payload)
        .select("id")
        .single();
      if (error) throw error;
      savedId = data.id;
    }

    try {
      await logAudit(ctx.workspaceId, {
        actorUserId: ctx.userId,
        actorEmail: ctx.userEmail,
        action: input.id ? "update" : "create",
        entity: "proposal_template",
        entityId: savedId,
        summary: `Modelo de proposta "${name}" salvo`,
      });
    } catch {
      /* auditoria isolada */
    }

    revalidatePath("/app/deals");
    return { ok: true, data: { id: savedId } };
  } catch (err) {
    return fail(err);
  }
}
