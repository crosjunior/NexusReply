"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { requireSession } from "@/lib/supabase/server";
import { fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit, notify } from "@/lib/crm/audit";
import { normalizeBrandName, resolveDashboardRole } from "@/lib/dashboard/roles";
import { sendAgentMessage } from "./actions";

async function resolveActionAuth(previewRole?: string | null) {
  const [session, ctx] = await Promise.all([requireSession(), getCrmContext()]);
  const { role } = resolveDashboardRole({
    rawAccessProfile: session.accessProfile,
    profile: ctx.profile,
    legacyRole: session.role,
    isSuperAdmin: ctx.isSuperAdmin,
    isReadOnlyGroupViewer: ctx.isReadOnlyGroupViewer,
    previewRole,
    settings: ctx.settings,
  });
  return { session, ctx, role };
}

function getAllowedWorkspaceSet(ctx: Awaited<ReturnType<typeof getCrmContext>>) {
  const set = new Set(ctx.accessibleCompanies.map((c) => c.workspaceId));
  set.add(ctx.workspaceId);
  return set;
}

/**
 * Diretoria: Aprovar ou solicitar revisão de negócio/proposta em alçada (approval_status = 'pending_director').
 */
export async function decideDealApprovalAction(
  dealId: string,
  decision: "approved" | "revision_requested",
  notes?: string,
): Promise<ActionResult> {
  try {
    const { ctx, role } = await resolveActionAuth();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Modo somente leitura não permite aprovações." };
    }
    if (role !== "director" && !ctx.isSuperAdmin && ctx.profile !== "administrador") {
      return { ok: false, error: "Apenas a Diretoria pode aprovar ou devolver alçadas." };
    }

    const db = admin();
    const { data: deal } = await db
      .from("deals")
      .select("id, workspace_id, title, owner_user_id")
      .eq("id", dealId)
      .is("deleted_at", null)
      .maybeSingle();

    if (!deal || !getAllowedWorkspaceSet(ctx).has(String(deal.workspace_id))) {
      return { ok: false, error: "Negócio não encontrado." };
    }

    const nowIso = new Date().toISOString();
    const { error } = await db
      .from("deals")
      .update({
        approval_status: decision,
        approved_by: ctx.userId,
        approved_at: nowIso,
        approval_notes: notes?.trim() || null,
        updated_at: nowIso,
      })
      .eq("id", dealId)
      .eq("workspace_id", deal.workspace_id);

    if (error) return { ok: false, error: error.message };

    if (deal.owner_user_id) {
      await notify(String(deal.workspace_id), {
        userId: String(deal.owner_user_id),
        type: "deal_approval",
        title:
          decision === "approved"
            ? `Alçada aprovada · ${deal.title}`
            : `Revisão solicitada pela Diretoria · ${deal.title}`,
        body: notes?.trim() || (decision === "approved" ? "Proposta aprovada para fechamento." : "Revise as condições e reenvie."),
        link: `/app/deals/${deal.id}`,
        severity: decision === "approved" ? "info" : "warning",
      }).catch(() => undefined);
    }

    await logAudit(String(deal.workspace_id), {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: decision === "approved" ? "approve_deal" : "request_deal_revision",
      entity: "deal",
      entityId: dealId,
      summary: `Alçada ${decision === "approved" ? "aprovada" : "devolvida para revisão"}: ${deal.title}`,
    }).catch(() => undefined);

    revalidatePath("/app");
    revalidatePath("/dashboard");
    return {
      ok: true,
      message: decision === "approved" ? "Alçada aprovada com sucesso." : "Solicitação de revisão enviada.",
    };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Gerente Comercial: Atribuir & Confirmar reunião da Caixa de Distribuição em 1 clique.
 */
export async function assignDistributionMeetingAction(
  meetingId: string,
  executiveUserId: string,
): Promise<ActionResult> {
  try {
    const { ctx, role } = await resolveActionAuth();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Modo somente leitura não permite distribuir leads." };
    }
    if (
      role !== "commercial_manager" &&
      !ctx.isSuperAdmin &&
      ctx.profile !== "administrador"
    ) {
      return { ok: false, error: "Apenas o Gerente Comercial pode distribuir reuniões." };
    }
    if (!executiveUserId) {
      return { ok: false, error: "Selecione um Executivo Comercial." };
    }

    const db = admin();
    const { data: meeting } = await db
      .from("crmv2_meetings")
      .select("id, workspace_id, contact_id, deal_id, brand_name, scheduled_at")
      .eq("id", meetingId)
      .maybeSingle();

    if (!meeting || !getAllowedWorkspaceSet(ctx).has(String(meeting.workspace_id))) {
      return { ok: false, error: "Reunião não encontrada na caixa de distribuição." };
    }

    const nowIso = new Date().toISOString();
    const { error } = await db
      .from("crmv2_meetings")
      .update({
        assigned_user_id: executiveUserId,
        status: "confirmed",
        sla_assign_due_at: null,
        updated_at: nowIso,
      })
      .eq("id", meetingId)
      .eq("workspace_id", meeting.workspace_id);

    if (error) return { ok: false, error: error.message };

    // Vincula contato, negócio e conversas abertas ao executivo escolhido
    await Promise.all([
      db
        .from("contacts")
        .update({ owner_user_id: executiveUserId, updated_at: nowIso })
        .eq("id", meeting.contact_id)
        .eq("workspace_id", meeting.workspace_id),
      meeting.deal_id
        ? db
            .from("deals")
            .update({ owner_user_id: executiveUserId, updated_at: nowIso })
            .eq("id", meeting.deal_id)
            .eq("workspace_id", meeting.workspace_id)
        : Promise.resolve(),
      db
        .from("conversations")
        .update({ assigned_to: executiveUserId })
        .eq("workspace_id", meeting.workspace_id)
        .eq("contact_id", meeting.contact_id)
        .neq("status", "closed"),
    ]);

    await notify(String(meeting.workspace_id), {
      userId: executiveUserId,
      type: "meeting_assigned",
      title: `Nova reunião atribuída · ${meeting.brand_name || "Lead Comercial"}`,
      body: "O Gerente Comercial atribuiu esta reunião para sua agenda.",
      link: "/app",
      severity: "info",
    }).catch(() => undefined);

    revalidatePath("/app");
    revalidatePath("/dashboard");
    return { ok: true, message: "Reunião atribuída e confirmada na agenda do executivo." };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Gerente Comercial: Cadastrar ou atualizar regra na Carteira de Marcas (crmv2_brand_assignments).
 */
export async function upsertBrandAssignmentAction(
  brandName: string,
  executiveUserId: string,
): Promise<ActionResult> {
  try {
    const { ctx, role } = await resolveActionAuth();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Modo somente leitura." };
    }
    if (
      role !== "commercial_manager" &&
      !ctx.isSuperAdmin &&
      ctx.profile !== "administrador"
    ) {
      return { ok: false, error: "Apenas o Gerente Comercial pode gerenciar a Carteira de Marcas." };
    }

    const cleanBrand = brandName.trim();
    if (cleanBrand.length < 2) {
      return { ok: false, error: "Informe o nome da marca (mínimo 2 caracteres)." };
    }
    if (!executiveUserId) {
      return { ok: false, error: "Selecione o Executivo Responsável." };
    }

    const normalized = normalizeBrandName(cleanBrand);
    const db = admin();
    const { error } = await db.from("crmv2_brand_assignments").upsert(
      {
        workspace_id: ctx.workspaceId,
        brand_name: cleanBrand,
        normalized_name: normalized,
        executive_user_id: executiveUserId,
        is_active: true,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id,normalized_name" },
    );

    if (error) return { ok: false, error: error.message };

    revalidatePath("/app");
    revalidatePath("/dashboard");
    return { ok: true, message: `Regra de roteamento salva para "${cleanBrand}".` };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteBrandAssignmentAction(id: string): Promise<ActionResult> {
  try {
    const { ctx, role } = await resolveActionAuth();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Modo somente leitura." };
    }
    if (
      role !== "commercial_manager" &&
      !ctx.isSuperAdmin &&
      ctx.profile !== "administrador"
    ) {
      return { ok: false, error: "Apenas o Gerente Comercial pode remover regras da Carteira de Marcas." };
    }

    const db = admin();
    const { error } = await db
      .from("crmv2_brand_assignments")
      .delete()
      .eq("id", id)
      .in("workspace_id", Array.from(getAllowedWorkspaceSet(ctx)));

    if (error) return { ok: false, error: error.message };

    revalidatePath("/app");
    revalidatePath("/dashboard");
    return { ok: true, message: "Regra removida da carteira de marcas." };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Gerente / Diretoria / Admin: Salvar meta mensal (global ou individual).
 */
export async function upsertSalesTargetAction(
  userId: string | null,
  monthRef: string,
  targetAmount: number,
): Promise<ActionResult> {
  try {
    const { ctx, role } = await resolveActionAuth();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Modo somente leitura." };
    }
    if (
      role !== "commercial_manager" &&
      role !== "director" &&
      !ctx.isSuperAdmin &&
      ctx.profile !== "administrador"
    ) {
      return { ok: false, error: "Sem permissão para editar metas mensais." };
    }
    if (!/^\d{4}-\d{2}$/.test(monthRef)) {
      return { ok: false, error: "Mês de referência inválido (use YYYY-MM)." };
    }
    if (!Number.isFinite(targetAmount) || targetAmount < 0) {
      return { ok: false, error: "Informe um valor de meta válido." };
    }

    const db = admin();
    let existingQuery = db
      .from("crmv2_sales_targets")
      .select("id")
      .eq("workspace_id", ctx.workspaceId)
      .eq("month_ref", monthRef);
    existingQuery = userId ? existingQuery.eq("user_id", userId) : existingQuery.is("user_id", null);
    const { data: existing } = await existingQuery.maybeSingle();

    const nowIso = new Date().toISOString();
    if (existing?.id) {
      const { error } = await db
        .from("crmv2_sales_targets")
        .update({ target_amount: targetAmount, updated_at: nowIso })
        .eq("id", existing.id);
      if (error) return { ok: false, error: error.message };
    } else {
      const { error } = await db.from("crmv2_sales_targets").insert({
        workspace_id: ctx.workspaceId,
        user_id: userId,
        month_ref: monthRef,
        target_amount: targetAmount,
        updated_at: nowIso,
      });
      if (error) return { ok: false, error: error.message };
    }

    revalidatePath("/app");
    revalidatePath("/dashboard");
    return { ok: true, message: "Meta mensal atualizada." };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Executivo Comercial / Analista: Concluir tarefa/FUP em tempo real.
 * Garante no servidor que commercial_executive só conclui atividades onde owner_user_id = ctx.userId.
 */
export async function completeFupActivityAction(activityId: string): Promise<ActionResult> {
  try {
    const { ctx, role } = await resolveActionAuth();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Modo somente leitura." };
    }

    const db = admin();
    const { data: act } = await db
      .from("activities")
      .select("id, workspace_id, owner_user_id")
      .eq("id", activityId)
      .maybeSingle();

    if (!act || !getAllowedWorkspaceSet(ctx).has(String(act.workspace_id))) {
      return { ok: false, error: "Atividade não encontrada." };
    }
    if (role === "commercial_executive" && act.owner_user_id !== ctx.userId) {
      return { ok: false, error: "Acesso negado: esta atividade pertence a outro executivo." };
    }

    const nowIso = new Date().toISOString();
    const { error } = await db
      .from("activities")
      .update({ completed_at: nowIso, updated_at: nowIso })
      .eq("id", activityId)
      .eq("workspace_id", act.workspace_id);

    if (error) return { ok: false, error: error.message };

    revalidatePath("/app");
    revalidatePath("/dashboard");
    return { ok: true, message: "Atividade concluída." };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Executivo Comercial / Analista: Disparar material de aquecimento (Book Comercial / Planta 3D / Cadência).
 */
export async function sendWarmingMaterialAction(opts: {
  contactId: string;
  conversationId?: string | null;
  materialLabel?: string;
}): Promise<ActionResult> {
  try {
    const { ctx, role } = await resolveActionAuth();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Modo somente leitura." };
    }

    const db = admin();
    const { data: contact } = await db
      .from("contacts")
      .select("id, workspace_id, name, owner_user_id, tags")
      .eq("id", opts.contactId)
      .maybeSingle();

    if (!contact || !getAllowedWorkspaceSet(ctx).has(String(contact.workspace_id))) {
      return { ok: false, error: "Lead não encontrado." };
    }
    if (role === "commercial_executive" && contact.owner_user_id !== ctx.userId) {
      return { ok: false, error: "Acesso negado: este lead não pertence à sua carteira." };
    }

    const material = opts.materialLabel?.trim() || "Book Comercial e Planta 3D";
    const firstName = String(contact.name || "").split(" ")[0] || "olá";
    const messageBody = `Olá ${firstName}! Segue nosso ${material} atualizado do empreendimento. Caso queira agendar uma visita ou tirar dúvidas sobre espaços disponíveis, estou à disposição.`;

    let dispatched = false;
    if (opts.conversationId) {
      const sendRes = await sendAgentMessage(opts.conversationId, messageBody);
      if (sendRes.ok) dispatched = true;
    }

    const nowIso = new Date().toISOString();
    const currentTags = Array.isArray(contact.tags) ? (contact.tags as string[]) : [];
    const nextTags = Array.from(new Set([...currentTags, "material_enviado"]));

    await Promise.all([
      db
        .from("contacts")
        .update({ last_interaction_at: nowIso, tags: nextTags, updated_at: nowIso })
        .eq("id", contact.id)
        .eq("workspace_id", contact.workspace_id),
      db.from("activities").insert({
        workspace_id: contact.workspace_id,
        type: "message",
        title: `Envio de ${material}`,
        description: dispatched
          ? `Disparado diretamente no canal do lead: ${material}.`
          : `Registro de cadência de aquecimento (${material}).`,
        contact_id: contact.id,
        owner_user_id: ctx.userId,
        created_by: ctx.userId,
        completed_at: nowIso,
      }),
    ]);

    revalidatePath("/app");
    revalidatePath("/dashboard");
    return {
      ok: true,
      message: dispatched
        ? `${material} enviado no canal do lead.`
        : `Disparo de ${material} registrado no histórico do lead.`,
    };
  } catch (err) {
    return fail(err);
  }
}

/**
 * Analista Comercial / Gerente: Ações rápidas da Fila de Triagem & Limpeza de Base.
 */
export async function triageContactAction(
  contactId: string,
  action: "send_form" | "qualify" | "archive",
  conversationId?: string | null,
): Promise<ActionResult> {
  try {
    const { ctx, role } = await resolveActionAuth();
    if (ctx.isReadOnlyGroupViewer) {
      return { ok: false, error: "Modo somente leitura." };
    }
    if (
      role !== "commercial_analyst" &&
      role !== "commercial_manager" &&
      !ctx.isSuperAdmin &&
      ctx.profile !== "administrador"
    ) {
      return { ok: false, error: "Sem permissão para executar triagem de base." };
    }

    const db = admin();
    const { data: contact } = await db
      .from("contacts")
      .select("id, workspace_id, name, tags")
      .eq("id", contactId)
      .maybeSingle();

    if (!contact || !getAllowedWorkspaceSet(ctx).has(String(contact.workspace_id))) {
      return { ok: false, error: "Contato não encontrado." };
    }

    const nowIso = new Date().toISOString();
    const currentTags = Array.isArray(contact.tags) ? (contact.tags as string[]) : [];

    if (action === "archive") {
      const nextTags = Array.from(new Set([...currentTags, "archived", "fora_perfil"]));
      await db
        .from("contacts")
        .update({ tags: nextTags, lifecycle_stage: "inactive", updated_at: nowIso })
        .eq("id", contactId)
        .eq("workspace_id", contact.workspace_id);
      revalidatePath("/app");
      revalidatePath("/dashboard");
      return { ok: true, message: "Contato arquivado como ruído/fora de perfil." };
    }

    if (action === "qualify") {
      const nextTags = Array.from(new Set([...currentTags.filter((t) => t !== "archived"), "qualificado"]));
      await db
        .from("contacts")
        .update({ lifecycle_stage: "mql", lead_status: "qualified", tags: nextTags, updated_at: nowIso })
        .eq("id", contactId)
        .eq("workspace_id", contact.workspace_id);
      revalidatePath("/app");
      revalidatePath("/dashboard");
      return { ok: true, message: "Lead qualificado para MQL." };
    }

    // send_form
    const formUrl = `/agendar/confirmar?contact_id=${contact.id}&workspace_id=${contact.workspace_id}`;
    if (conversationId) {
      await sendAgentMessage(
        conversationId,
        `Olá ${contact.name || ""}! Para confirmar sua reunião e direcionar ao executivo ideal, preencha seus dados no formulário rápido: ${formUrl}`,
      ).catch(() => undefined);
    }
    await db
      .from("contacts")
      .update({
        tags: Array.from(new Set([...currentTags, "formulario_enviado"])),
        last_interaction_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", contactId)
      .eq("workspace_id", contact.workspace_id);

    revalidatePath("/app");
    revalidatePath("/dashboard");
    return { ok: true, message: "Link do formulário de confirmação disparado." };
  } catch (err) {
    return fail(err);
  }
}

export interface StageDealDetailItem {
  id: string;
  title: string;
  value: number;
  status: string;
  contact_name: string | null;
  company_name: string | null;
  owner_name: string | null;
  days_in_stage: number;
  is_stalled: boolean;
}

/**
 * Retorna os negócios abertos de uma etapa específica do funil para o modal de detalhes
 * do card "Saúde do Pipeline por Etapa", respeitando o escopo do perfil do usuário.
 */
export async function listDealsByStageAction(
  stageId: string,
  maxDays = 14,
): Promise<ActionResult<StageDealDetailItem[]>> {
  try {
    const { ctx, role } = await resolveActionAuth();
    if (!stageId) return { ok: true, data: [] };
    const scopeIds = ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
    const db = admin();

    let query = db
      .from("deals")
      .select("id, title, value, status, owner_user_id, stage_entered_at, created_at, contacts(name, username, phone_number), companies(name, trade_name)")
      .in("workspace_id", scopeIds)
      .eq("stage_id", stageId)
      .eq("status", "open")
      .is("deleted_at", null)
      .order("stage_entered_at", { ascending: true })
      .limit(60);

    if (role === "commercial_executive") {
      query = query.eq("owner_user_id", ctx.userId);
    }

    const [dealsRes, membersRes] = await Promise.all([
      query,
      db
        .from("workspace_members")
        .select("user_id, display_name, email")
        .in("workspace_id", scopeIds)
        .limit(300),
    ]);
    if (dealsRes.error) return { ok: false, error: dealsRes.error.message };

    const memberNames = new Map<string, string>();
    for (const m of (membersRes.data ?? []) as Array<{ user_id: string; display_name: string | null; email: string | null }>) {
      if (!memberNames.has(m.user_id)) {
        memberNames.set(m.user_id, m.display_name || m.email || "Equipe");
      }
    }

    const nowMs = Date.now();
    const items: StageDealDetailItem[] = ((dealsRes.data ?? []) as Array<Record<string, unknown>>).map((d) => {
      const refIso = String(d.stage_entered_at || d.created_at || new Date().toISOString());
      const days = Math.max(0, Math.floor((nowMs - Date.parse(refIso)) / 86_400_000));
      const contact = d.contacts as { name?: string | null; username?: string | null; phone_number?: string | null } | null;
      const company = d.companies as { name?: string | null; trade_name?: string | null } | null;
      const ownerId = d.owner_user_id ? String(d.owner_user_id) : null;
      return {
        id: String(d.id),
        title: String(d.title ?? "Negócio"),
        value: Number(d.value) || 0,
        status: String(d.status ?? "open"),
        contact_name: contact?.name || (contact?.username ? `@${contact.username}` : contact?.phone_number) || null,
        company_name: company?.trade_name || company?.name || null,
        owner_name: ownerId ? (memberNames.get(ownerId) ?? null) : null,
        days_in_stage: days,
        is_stalled: days > maxDays,
      };
    });

    return { ok: true, data: items };
  } catch (err) {
    return fail(err);
  }
}
