import "server-only";
import { admin } from "../supabase/admin";
import { resolveCmsEffectiveRole } from "../cms/permissions";
import type { CmsPapel } from "../cms/types";
import { businessHoursFrom } from "./defaults";
import { computeDueDates, computePriority, type Impact, type Priority, type Urgency, DEFAULT_PRIORITY_MATRIX } from "./sla";
import { logAudit, notify } from "./audit";

export interface TicketEmpreendimentoScope {
  isUnrestricted: boolean;
  empreendimentosPermitidos: string[];
}

/**
 * Resolve se o usuário tem visão irrestrita de chamados (`admin_geral` / workspace owner / superAdmin)
 * ou se deve ser filtrado pelos seus `empreendimentos_permitidos`.
 */
export async function getTicketEmpreendimentoScope(
  workspaceId: string,
  userId: string,
  opts: {
    isSuperAdmin?: boolean;
    accessProfile?: string | null;
    role?: string | null;
    isReadOnlyGroupViewer?: boolean;
  } = {},
): Promise<TicketEmpreendimentoScope> {
  if (opts.isSuperAdmin || opts.role === "owner") {
    return { isUnrestricted: true, empreendimentosPermitidos: [] };
  }

  const { data: row } = await admin()
    .from("workspace_members")
    .select("cms_papel, empreendimentos_permitidos, access_profile, role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId)
    .maybeSingle();

  const rawPapel = row?.cms_papel as string | null | undefined;
  const cmsPapelDb: CmsPapel | null =
    rawPapel === "admin_geral" || rawPapel === "gestor_unidade" || rawPapel === "editor_conteudo"
      ? rawPapel
      : null;

  const permitidos: string[] = Array.isArray(row?.empreendimentos_permitidos)
    ? (row.empreendimentos_permitidos as unknown[]).map((id) => String(id).trim()).filter(Boolean)
    : [];

  const { cmsPapel } = resolveCmsEffectiveRole({
    isReadOnlyGroupViewer: opts.isReadOnlyGroupViewer,
    isSuperAdmin: opts.isSuperAdmin,
    accessProfile: opts.accessProfile ?? (row?.access_profile as string | null | undefined),
    role: opts.role ?? (row?.role as string | null | undefined),
    cmsPapelDb,
  });

  const isOwnerRow = row?.role === "owner";
  if (isOwnerRow || cmsPapel === "admin_geral") {
    return { isUnrestricted: true, empreendimentosPermitidos: [] };
  }

  return {
    isUnrestricted: false,
    empreendimentosPermitidos: permitidos,
  };
}

/**
 * Verifica se o usuário pode visualizar/alterar um chamado com base no `empreendimento_id`.
 * Chamados gerais (`empreendimento_id == null`) permanecem acessíveis; chamados vinculados
 * a um empreendimento exigem `isUnrestricted` ou inclusão em `empreendimentosPermitidos`.
 */
export function canAccessTicketEmpreendimento(
  scope: TicketEmpreendimentoScope,
  ticketEmpreendimentoId?: string | null,
): boolean {
  if (scope.isUnrestricted) return true;
  if (!ticketEmpreendimentoId) return true;
  return scope.empreendimentosPermitidos.includes(ticketEmpreendimentoId);
}

export interface NewTicketInput {
  subject: string;
  description?: string | null;
  category?: string | null;
  type?: string;
  impact?: Impact;
  urgency?: Urgency;
  priority?: Priority | null; // se informado, sobrepõe a matriz
  channel?: string;
  contactId?: string | null;
  companyId?: string | null;
  productId?: string | null;
  queueId?: string | null;
  assigneeUserId?: string | null;
  conversationId?: string | null;
  empreendimentoId?: string | null;
  requesterName?: string | null;
  requesterEmail?: string | null;
  tags?: string[];
}

/**
 * Cria chamado aplicando matriz de prioridade, política de SLA mais específica,
 * horário útil da empresa, numeração sequencial, evento inicial, auditoria e automações.
 */
export async function createTicketRecord(
  workspaceId: string,
  input: NewTicketInput,
  actor: { userId?: string | null; email?: string | null; source?: "ui" | "portal" | "automation" | "ai" | "system" } = {},
  depth = 0,
) {
  const db = admin();
  const { data: ws } = await db.from("workspaces").select("settings").eq("id", workspaceId).maybeSingle();
  const settings = (ws?.settings as Record<string, unknown>) ?? {};
  const matrix = (settings.priority_matrix as typeof DEFAULT_PRIORITY_MATRIX) ?? DEFAULT_PRIORITY_MATRIX;

  const impact: Impact = input.impact ?? "individual";
  const urgency: Urgency = input.urgency ?? "medium";
  const priority: Priority = input.priority ?? computePriority(impact, urgency, matrix);

  const [{ data: policy }, { data: rpcNextNumber, error: rpcNumErr }, { data: defQueue }] = await Promise.all([
    db
      .from("sla_policies")
      .select("id, first_response_minutes, resolution_minutes, business_hours_only")
      .eq("workspace_id", workspaceId)
      .eq("priority", priority)
      .order("is_default", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db.rpc("next_ticket_number", { p_workspace_id: workspaceId }),
    input.queueId
      ? Promise.resolve({ data: null })
      : db.from("queues").select("id").eq("workspace_id", workspaceId).eq("is_default", true).limit(1).maybeSingle(),
  ]);

  let nextNumber = typeof rpcNextNumber === "number" && rpcNextNumber > 0 ? rpcNextNumber : 0;
  if (rpcNumErr || nextNumber === 0) {
    const { data: last } = await db
      .from("tickets")
      .select("number")
      .eq("workspace_id", workspaceId)
      .order("number", { ascending: false })
      .limit(1)
      .maybeSingle();
    nextNumber = (Number(last?.number) || 0) + 1;
  }

  const now = new Date();
  const due = policy ? computeDueDates(now, policy, businessHoursFrom(settings)) : null;

  const { data: ticket, error } = await db
    .from("tickets")
    .insert({
      workspace_id: workspaceId,
      number: nextNumber,
      subject: input.subject.slice(0, 300),
      description: input.description ?? null,
      category: input.category ?? null,
      type: input.type ?? "incident",
      impact,
      urgency,
      priority,
      status: "new",
      channel: input.channel ?? "manual",
      contact_id: input.contactId ?? null,
      company_id: input.companyId ?? null,
      product_id: input.productId ?? null,
      queue_id: input.queueId ?? (defQueue as { id?: string } | null)?.id ?? null,
      assignee_user_id: input.assigneeUserId ?? null,
      conversation_id: input.conversationId ?? null,
      ...(input.empreendimentoId !== undefined ? { empreendimento_id: input.empreendimentoId } : {}),
      sla_policy_id: policy?.id ?? null,
      first_response_due_at: due?.firstResponseDueAt.toISOString() ?? null,
      resolution_due_at: due?.resolutionDueAt.toISOString() ?? null,
      requester_name: input.requesterName ?? null,
      requester_email: input.requesterEmail ?? null,
      tags: input.tags ?? [],
      created_by: actor.userId ?? null,
    })
    .select("*")
    .single();

  if (error || !ticket) throw new Error(error?.message ?? "Falha ao criar chamado");

  await db.from("ticket_events").insert({
    workspace_id: workspaceId,
    ticket_id: ticket.id,
    type: "created",
    content: `Chamado criado via ${input.channel ?? "manual"} com prioridade ${priority}.`,
    author_user_id: actor.userId ?? null,
    author_name: actor.email ?? (actor.source === "portal" ? input.requesterName ?? "Portal" : "Sistema"),
    is_public: true,
  });

  if (input.conversationId) {
    await db.from("conversations").update({ ticket_id: ticket.id }).eq("id", input.conversationId).eq("workspace_id", workspaceId);
  }

  await logAudit(workspaceId, {
    actorUserId: actor.userId,
    actorEmail: actor.email,
    action: "create",
    entity: "ticket",
    entityId: ticket.id,
    summary: `Chamado #${ticket.number} criado: ${ticket.subject}`,
    source: actor.source ?? "ui",
  });

  if (priority === "P1") {
    await notify(workspaceId, {
      type: "ticket_p1",
      title: `Chamado crítico P1 #${ticket.number}`,
      body: ticket.subject,
      link: `/app/tickets/${ticket.id}`,
      severity: "critical",
    });
  }

  const { runAutomations } = await import("./automation-runner");
  await runAutomations(workspaceId, "ticket_created", { ...ticket }, { entityType: "ticket", entityId: ticket.id, depth });

  return ticket as { id: string; number: number; subject: string; priority: Priority; [k: string]: unknown };
}
