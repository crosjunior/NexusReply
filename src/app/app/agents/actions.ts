"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { assertCan, getCrmContext } from "@/lib/crm/context";
import { logAudit } from "@/lib/crm/audit";
import {
  normalizeAgentAreas,
  normalizeAgentModoOperacao,
  normalizeAgentPapel,
  validateLinkedChannels,
  type AgentGuardrails,
  type AgentModoOperacao,
  type AgentPapel,
  type AgentVersion,
} from "@/lib/agents/types";
import { DEFAULT_CONVERSATION_POLICY } from "@/lib/agents/conversation-policy";
import {
  computeAgentDashboard,
  type AgentDashboard,
  type InteractionRow,
  type StatusEvent,
  type SurveyRow,
} from "@/lib/agents/metrics";

function isCompanyAdmin(ctx: { profile: string; isSuperAdmin: boolean }): boolean {
  return ctx.profile === "administrador" || ctx.isSuperAdmin;
}

export async function createAgentFromWizard(data: {
  name: string;
  role?: string;
  targetAudience?: string;
  toneOfVoice?: string;
  primaryObjective?: string;
  objectiveDescription?: string;
  instructions?: string;
  knowledgeBaseIds?: string[];
  channels?: string[];
  calendarConnectionId?: string | null;
  areas?: string[];
  papel?: AgentPapel;
  empreendimentosAtendidos?: string[];
  modoOperacao?: AgentModoOperacao;
  exigeAutenticacaoChamados?: boolean;
  canaisVinculados?: string[];
  guardrails?: Record<string, unknown>;
}) {
  if ((data.knowledgeBaseIds?.length ?? 0) > 5) {
    return { ok: false, error: "Cada agente pode ter no máximo 5 bases de conhecimento vinculadas." };
  }
  const linkedChannelsCheck = validateLinkedChannels(data.canaisVinculados);
  if (!linkedChannelsCheck.ok) {
    return { ok: false, error: linkedChannelsCheck.error };
  }

  const ctx = await getCrmContext();
  if (!ctx.can("agents", "C")) {
    return { ok: false, error: "Seu perfil de acesso não permite criar agentes." };
  }
  const { workspaceId } = await requireSession();
  const db = admin();

  const areas = normalizeAgentAreas(data.areas, data.guardrails?.area);
  const papel = normalizeAgentPapel(data.papel);
  const modoOperacao = normalizeAgentModoOperacao(data.modoOperacao);
  const empreendimentosAtendidos = Array.from(
    new Set((data.empreendimentosAtendidos ?? []).map((id) => String(id).trim()).filter(Boolean)),
  );
  const exigeAutenticacaoChamados = Boolean(data.exigeAutenticacaoChamados);
  const canaisVinculados = linkedChannelsCheck.channels;

  // Se o novo agente for do tipo orquestrador e ainda não existir orquestrador padrão na empresa,
  // assume automaticamente como orquestrador padrão; caso contrário nasce como orquestrador adicional.
  let isDefaultOrchestrator = false;
  if (papel === "orquestrador") {
    const { data: existingDefault } = await db
      .from("ai_agents")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("is_default_orchestrator", true)
      .maybeSingle();
    if (!existingDefault) {
      isDefaultOrchestrator = true;
    }
  }

  const nowIso = new Date().toISOString();
  const initialVersion: AgentVersion = {
    version: 1,
    name: data.name.trim(),
    role: data.role?.trim() || null,
    target_audience: data.targetAudience?.trim() || null,
    tone_of_voice: data.toneOfVoice || "consultative",
    primary_objective: data.primaryObjective || "hybrid",
    objective_description: data.objectiveDescription?.trim() || null,
    instructions: data.instructions?.trim() || "",
    knowledge_base_ids: data.knowledgeBaseIds ?? [],
    channels: data.channels ?? ["instagram", "whatsapp"],
    calendar_connection_id: data.calendarConnectionId ?? null,
    areas,
    papel,
    empreendimentos_atendidos: empreendimentosAtendidos,
    modo_operacao: modoOperacao,
    exige_autenticacao_chamados: exigeAutenticacaoChamados,
    canais_vinculados: canaisVinculados,
    guardrails: {
      handoff_keywords: ["falar com humano", "especialista", "atendente humano"],
      conversation_policy: DEFAULT_CONVERSATION_POLICY,
      ...(data.guardrails ?? {}),
      area: areas[0],
      areas,
    },
    change_summary: "Versão inicial criada",
    published_at: nowIso,
    created_at: nowIso,
    created_by: ctx.userEmail,
    published_by: ctx.userEmail,
    status: "active",
    is_active: true,
  };

  const guardrailsData: AgentGuardrails = {
    handoff_keywords: ["falar com humano", "especialista", "atendente humano"],
    conversation_policy: DEFAULT_CONVERSATION_POLICY,
    ...(data.guardrails || {}),
    area: areas[0],
    areas,
    versions: [initialVersion],
    active_version: 1,
    draft: null,
  };

  const { data: agent, error } = await db
    .from("ai_agents")
    .insert({
      workspace_id: workspaceId,
      name: data.name.trim(),
      role: data.role?.trim() || null,
      target_audience: data.targetAudience?.trim() || null,
      tone_of_voice: data.toneOfVoice || "consultative",
      primary_objective: data.primaryObjective || "hybrid",
      objective_description: data.objectiveDescription?.trim() || null,
      instructions: data.instructions?.trim() || null,
      knowledge_base_ids: data.knowledgeBaseIds ?? [],
      channels: data.channels ?? ["instagram", "whatsapp"],
      calendar_connection_id: data.calendarConnectionId ?? null,
      area: areas[0],
      areas,
      papel,
      is_default_orchestrator: isDefaultOrchestrator,
      empreendimentos_atendidos: empreendimentosAtendidos,
      modo_operacao: modoOperacao,
      exige_autenticacao_chamados: exigeAutenticacaoChamados,
      canais_vinculados: canaisVinculados,
      guardrails: guardrailsData,
      status: "active",
    })
    .select("id")
    .single();

  if (error) return { ok: false, error: error.message };
  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "create",
    entity: "ai_agent",
    entityId: agent.id,
    summary: `Agente de IA "${data.name.trim()}" criado (${papel}${isDefaultOrchestrator ? " · Orquestrador Padrão" : ""})`,
  });
  revalidatePath("/app/agents");
  return { ok: true, id: agent.id };
}

export async function toggleAgentStatus(id: string, status: "active" | "paused") {
  const ctx = await getCrmContext();
  assertCan(ctx, "agents", "U");
  const { workspaceId } = await requireSession();
  const db = admin();

  const { data: existing } = await db
    .from("ai_agents")
    .select("id, is_default_orchestrator, name")
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  if (!existing) return;
  if (existing.is_default_orchestrator && status !== "active") {
    throw new Error("O agente orquestrador padrão é obrigatório e não pode ser pausado.");
  }

  await db
    .from("ai_agents")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("workspace_id", workspaceId);
  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: status === "active" ? "activate" : "pause",
    entity: "ai_agent",
    entityId: id,
    summary: status === "active" ? "Agente de IA ativado" : "Agente de IA pausado",
  });
  revalidatePath("/app/agents");
  revalidatePath(`/app/agents/${id}`);
}

/**
 * Salva/publica uma nova versão do Agente.
 * - Para agentes comuns: incrementa a versão, arquiva as anteriores e publica imediatamente.
 * - Para o Agente Orquestrador Padrão (`is_default_orchestrator = true`): SEMPRE gera uma nova
 *   versão sem sobrescrever a anterior e SEM publicar automaticamente (fica como `status: "pending"`
 *   até que um Administrador da empresa publique explicitamente via `publishPendingAgentVersionAction`).
 */
export async function publishAgentVersionAction(
  agentId: string,
  data: {
    name: string;
    role?: string;
    targetAudience?: string;
    toneOfVoice?: string;
    primaryObjective?: string;
    objectiveDescription?: string;
    instructions: string;
    knowledgeBaseIds: string[];
    channels: string[];
    calendarConnectionId?: string | null;
    areas?: string[];
    papel?: AgentPapel;
    empreendimentosAtendidos?: string[];
    modoOperacao?: AgentModoOperacao;
    exigeAutenticacaoChamados?: boolean;
    canaisVinculados?: string[];
    guardrails?: Record<string, unknown>;
    changeSummary?: string;
  },
) {
  if ((data.knowledgeBaseIds?.length ?? 0) > 5) {
    return { ok: false, error: "Cada agente pode ter no máximo 5 bases de conhecimento vinculadas." };
  }
  const linkedChannelsCheck = validateLinkedChannels(data.canaisVinculados);
  if (!linkedChannelsCheck.ok) {
    return { ok: false, error: linkedChannelsCheck.error };
  }

  const ctx = await getCrmContext();
  if (!ctx.can("agents", "U")) {
    return { ok: false, error: "Seu perfil de acesso não permite atualizar agentes." };
  }
  const { workspaceId } = await requireSession();
  const db = admin();

  const { data: agent, error: fetchErr } = await db
    .from("ai_agents")
    .select("*")
    .eq("id", agentId)
    .eq("workspace_id", workspaceId)
    .single();

  if (fetchErr || !agent) return { ok: false, error: "Agente não encontrado" };

  const isDefaultOrch = Boolean(agent.is_default_orchestrator);
  const nextAreas = normalizeAgentAreas(data.areas, data.guardrails?.area, agent.area);
  const nextPapel: AgentPapel = isDefaultOrch
    ? "orquestrador"
    : normalizeAgentPapel(data.papel ?? agent.papel);
  const nextModoOperacao = normalizeAgentModoOperacao(data.modoOperacao ?? agent.modo_operacao);
  const nextEmpreendimentosAtendidos =
    data.empreendimentosAtendidos !== undefined
      ? Array.from(new Set(data.empreendimentosAtendidos.map((id) => String(id).trim()).filter(Boolean)))
      : Array.isArray(agent.empreendimentos_atendidos)
        ? (agent.empreendimentos_atendidos as string[])
        : [];
  const nextExigeAutenticacaoChamados =
    data.exigeAutenticacaoChamados !== undefined
      ? Boolean(data.exigeAutenticacaoChamados)
      : Boolean(agent.exige_autenticacao_chamados);
  const nextCanaisVinculados =
    data.canaisVinculados !== undefined
      ? linkedChannelsCheck.channels
      : Array.isArray(agent.canais_vinculados)
        ? (agent.canais_vinculados as string[]).slice(0, 5)
        : [];

  const currentGuardrails = (agent.guardrails || {}) as AgentGuardrails;
  let versions: AgentVersion[] = Array.isArray(currentGuardrails.versions)
    ? [...currentGuardrails.versions]
    : [];

  // Se o agente ainda não tiver histórico de versões, cria a v1 com base no estado atual em produção
  if (versions.length === 0) {
    const legacyAreas = normalizeAgentAreas(agent.areas, agent.area, currentGuardrails.area);
    versions.push({
      version: 1,
      name: agent.name,
      role: agent.role,
      target_audience: agent.target_audience,
      tone_of_voice: agent.tone_of_voice || "consultative",
      primary_objective: agent.primary_objective || "hybrid",
      objective_description: agent.objective_description,
      instructions: agent.instructions || "",
      knowledge_base_ids: agent.knowledge_base_ids || [],
      channels: agent.channels || ["instagram", "whatsapp"],
      calendar_connection_id: agent.calendar_connection_id,
      areas: legacyAreas,
      papel: normalizeAgentPapel(agent.papel),
      guardrails: {
        ...currentGuardrails,
        area: legacyAreas[0],
        areas: legacyAreas,
      },
      change_summary: "Versão inicial",
      published_at: agent.created_at || new Date().toISOString(),
      created_at: agent.created_at || new Date().toISOString(),
      status: isDefaultOrch ? "active" : "archived",
      is_active: isDefaultOrch,
    });
  }

  const nextVerNum = Math.max(...versions.map((v) => v.version), 0) + 1;
  const nowIso = new Date().toISOString();

  // Regra de governança do Agente Orquestrador Padrão:
  // Cada atualização gera nova versão SEM substituir a anterior e SEM publicar automaticamente.
  if (isDefaultOrch) {
    const pendingVersion: AgentVersion = {
      version: nextVerNum,
      name: data.name.trim(),
      role: data.role?.trim() || null,
      target_audience: data.targetAudience?.trim() || null,
      tone_of_voice: data.toneOfVoice || "consultative",
      primary_objective: data.primaryObjective || "hybrid",
      objective_description: data.objectiveDescription?.trim() || null,
      instructions: data.instructions.trim(),
      knowledge_base_ids: data.knowledgeBaseIds ?? [],
      channels: data.channels ?? ["instagram", "whatsapp"],
      calendar_connection_id: data.calendarConnectionId ?? null,
      areas: nextAreas,
      papel: "orquestrador",
      empreendimentos_atendidos: nextEmpreendimentosAtendidos,
      modo_operacao: nextModoOperacao,
      exige_autenticacao_chamados: nextExigeAutenticacaoChamados,
      canais_vinculados: nextCanaisVinculados,
      guardrails: {
        ...(data.guardrails ?? {}),
        area: nextAreas[0],
        areas: nextAreas,
      },
      change_summary: data.changeSummary?.trim() || `Nova versão v${nextVerNum} aguardando publicação`,
      published_at: null,
      created_at: nowIso,
      created_by: ctx.userEmail,
      published_by: null,
      status: "pending",
      is_active: false,
    };

    versions.push(pendingVersion);

    const activeVersionNum =
      currentGuardrails.active_version ||
      versions.find((v) => v.is_active)?.version ||
      1;

    const updatedGuardrails: AgentGuardrails = {
      ...currentGuardrails,
      versions,
      active_version: activeVersionNum,
      draft: null,
    };

    // NÃO altera os campos em produção — apenas persiste o histórico com a nova versão pendente!
    const { error: updateErr } = await db
      .from("ai_agents")
      .update({
        guardrails: updatedGuardrails,
        updated_at: nowIso,
      })
      .eq("id", agentId)
      .eq("workspace_id", workspaceId);

    if (updateErr) return { ok: false, error: updateErr.message };

    await logAudit(workspaceId, {
      actorUserId: ctx.userId,
      actorEmail: ctx.userEmail,
      action: "update",
      entity: "ai_agent",
      entityId: agentId,
      summary: `Nova versão pendente v${nextVerNum} gerada para o Orquestrador Padrão "${agent.name}" (aguardando publicação por Administrador)`,
    });

    revalidatePath("/app/agents");
    revalidatePath(`/app/agents/${agentId}`);
    return { ok: true, version: nextVerNum, published: false, pendingApproval: true };
  }

  // Agentes regulares: desativa anteriores e publica a nova versão
  versions = versions.map((v) => ({
    ...v,
    is_active: false,
    status: v.is_active ? "archived" : v.status ?? (v.published_at ? "archived" : "pending"),
  }));

  const newVersion: AgentVersion = {
    version: nextVerNum,
    name: data.name.trim(),
    role: data.role?.trim() || null,
    target_audience: data.targetAudience?.trim() || null,
    tone_of_voice: data.toneOfVoice || "consultative",
    primary_objective: data.primaryObjective || "hybrid",
    objective_description: data.objectiveDescription?.trim() || null,
    instructions: data.instructions.trim(),
    knowledge_base_ids: data.knowledgeBaseIds ?? [],
    channels: data.channels ?? ["instagram", "whatsapp"],
    calendar_connection_id: data.calendarConnectionId ?? null,
    areas: nextAreas,
    papel: nextPapel,
    empreendimentos_atendidos: nextEmpreendimentosAtendidos,
    modo_operacao: nextModoOperacao,
    exige_autenticacao_chamados: nextExigeAutenticacaoChamados,
    canais_vinculados: nextCanaisVinculados,
    guardrails: {
      ...(data.guardrails ?? {}),
      area: nextAreas[0],
      areas: nextAreas,
    },
    change_summary: data.changeSummary?.trim() || `Publicação da Versão ${nextVerNum}`,
    published_at: nowIso,
    created_at: nowIso,
    created_by: ctx.userEmail,
    published_by: ctx.userEmail,
    status: "active",
    is_active: true,
  };

  versions.push(newVersion);

  const updatedGuardrails: AgentGuardrails = {
    ...currentGuardrails,
    ...(data.guardrails ?? {}),
    area: nextAreas[0],
    areas: nextAreas,
    versions,
    active_version: nextVerNum,
    draft: null,
  };

  const { error: updateErr } = await db
    .from("ai_agents")
    .update({
      name: data.name.trim(),
      role: data.role?.trim() || null,
      target_audience: data.targetAudience?.trim() || null,
      tone_of_voice: data.toneOfVoice || "consultative",
      primary_objective: data.primaryObjective || "hybrid",
      objective_description: data.objectiveDescription?.trim() || null,
      instructions: data.instructions.trim(),
      knowledge_base_ids: data.knowledgeBaseIds ?? [],
      channels: data.channels ?? ["instagram", "whatsapp"],
      calendar_connection_id: data.calendarConnectionId ?? null,
      area: nextAreas[0],
      areas: nextAreas,
      papel: nextPapel,
      empreendimentos_atendidos: nextEmpreendimentosAtendidos,
      modo_operacao: nextModoOperacao,
      exige_autenticacao_chamados: nextExigeAutenticacaoChamados,
      canais_vinculados: nextCanaisVinculados,
      guardrails: updatedGuardrails,
      updated_at: nowIso,
    })
    .eq("id", agentId)
    .eq("workspace_id", workspaceId);

  if (updateErr) return { ok: false, error: updateErr.message };

  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "publish",
    entity: "ai_agent",
    entityId: agentId,
    summary: `Agente "${data.name.trim()}" publicado (v${nextVerNum})`,
  });

  revalidatePath("/app/agents");
  revalidatePath(`/app/agents/${agentId}`);
  return { ok: true, version: nextVerNum, published: true, pendingApproval: false };
}

/**
 * Publica explicitamente uma versão pendente (ou arquivada) de um agente em produção.
 * Obrigatório para o Agente Orquestrador Padrão — restrito ao Administrador da empresa.
 */
export async function publishPendingAgentVersionAction(agentId: string, versionNumber: number) {
  const ctx = await getCrmContext();
  if (!isCompanyAdmin(ctx)) {
    return {
      ok: false,
      error: "Apenas o Administrador da empresa pode publicar versões em produção.",
    };
  }
  const { workspaceId } = await requireSession();
  const db = admin();

  const { data: agent, error } = await db
    .from("ai_agents")
    .select("*")
    .eq("id", agentId)
    .eq("workspace_id", workspaceId)
    .single();

  if (error || !agent) return { ok: false, error: "Agente não encontrado." };

  const currentGuardrails = (agent.guardrails || {}) as AgentGuardrails;
  const existingVersions: AgentVersion[] = Array.isArray(currentGuardrails.versions)
    ? [...currentGuardrails.versions]
    : [];

  const target = existingVersions.find((v) => v.version === versionNumber);
  if (!target) return { ok: false, error: `Versão v${versionNumber} não encontrada.` };

  const nowIso = new Date().toISOString();
  const nextAreas = normalizeAgentAreas(
    target.areas ?? (target.guardrails?.areas as unknown),
    target.guardrails?.area ?? agent.area,
  );
  const nextPapel: AgentPapel = agent.is_default_orchestrator
    ? "orquestrador"
    : normalizeAgentPapel(target.papel ?? agent.papel);

  const nextVersions: AgentVersion[] = existingVersions.map((v) => {
    if (v.version === versionNumber) {
      return {
        ...v,
        areas: nextAreas,
        papel: nextPapel,
        published_at: nowIso,
        published_by: ctx.userEmail,
        status: "active",
        is_active: true,
      };
    }
    return {
      ...v,
      is_active: false,
      status: v.is_active ? "archived" : v.status ?? (v.published_at ? "archived" : "pending"),
    };
  });

  const targetGuardrails = (target.guardrails || {}) as Record<string, unknown>;
  const updatedGuardrails: AgentGuardrails = {
    ...currentGuardrails,
    ...targetGuardrails,
    area: nextAreas[0],
    areas: nextAreas,
    versions: nextVersions,
    active_version: versionNumber,
    draft: null,
  };

  const { error: updateErr } = await db
    .from("ai_agents")
    .update({
      name: target.name,
      role: target.role ?? null,
      target_audience: target.target_audience ?? null,
      tone_of_voice: target.tone_of_voice || "consultative",
      primary_objective: target.primary_objective || "hybrid",
      objective_description: target.objective_description ?? null,
      instructions: target.instructions || "",
      knowledge_base_ids: target.knowledge_base_ids ?? [],
      channels: target.channels ?? ["instagram", "whatsapp"],
      calendar_connection_id: target.calendar_connection_id ?? null,
      area: nextAreas[0],
      areas: nextAreas,
      papel: nextPapel,
      ...(target.empreendimentos_atendidos !== undefined
        ? { empreendimentos_atendidos: target.empreendimentos_atendidos }
        : {}),
      ...(target.modo_operacao !== undefined
        ? { modo_operacao: normalizeAgentModoOperacao(target.modo_operacao) }
        : {}),
      ...(target.exige_autenticacao_chamados !== undefined
        ? { exige_autenticacao_chamados: Boolean(target.exige_autenticacao_chamados) }
        : {}),
      ...(target.canais_vinculados !== undefined
        ? { canais_vinculados: target.canais_vinculados.slice(0, 5) }
        : {}),
      status: agent.is_default_orchestrator ? "active" : agent.status,
      guardrails: updatedGuardrails,
      updated_at: nowIso,
    })
    .eq("id", agentId)
    .eq("workspace_id", workspaceId);

  if (updateErr) return { ok: false, error: updateErr.message };

  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "publish",
    entity: "ai_agent",
    entityId: agentId,
    summary: `Versão v${versionNumber} do agente "${target.name}" publicada em produção por Administrador`,
  });

  revalidatePath("/app/agents");
  revalidatePath(`/app/agents/${agentId}`);
  return { ok: true, version: versionNumber };
}

/**
 * Promove um agente do tipo `orquestrador` para ser o único Agente Orquestrador Padrão da empresa.
 * Restrito ao Administrador da empresa; garante unicidade e status ativo.
 */
export async function setDefaultOrchestratorAction(agentId: string) {
  const ctx = await getCrmContext();
  if (!isCompanyAdmin(ctx)) {
    return {
      ok: false,
      error: "Apenas o Administrador da empresa pode definir o Agente Orquestrador Padrão.",
    };
  }
  const { workspaceId } = await requireSession();
  const db = admin();

  const { data: target, error: fetchErr } = await db
    .from("ai_agents")
    .select("id, name, papel, is_default_orchestrator")
    .eq("id", agentId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  if (fetchErr || !target) return { ok: false, error: "Agente não encontrado." };
  if (target.papel !== "orquestrador") {
    return {
      ok: false,
      error: "Somente agentes configurados com o tipo Orquestrador podem ser definidos como padrão.",
    };
  }
  if (target.is_default_orchestrator) {
    return { ok: true };
  }

  const nowIso = new Date().toISOString();
  // Remove a marca de padrão do orquestrador anterior antes de promover o novo (respeita índice único)
  const { error: demoteErr } = await db
    .from("ai_agents")
    .update({ is_default_orchestrator: false, updated_at: nowIso })
    .eq("workspace_id", workspaceId)
    .eq("is_default_orchestrator", true);

  if (demoteErr) return { ok: false, error: demoteErr.message };

  const { error: promoteErr } = await db
    .from("ai_agents")
    .update({
      is_default_orchestrator: true,
      status: "active",
      papel: "orquestrador",
      updated_at: nowIso,
    })
    .eq("id", agentId)
    .eq("workspace_id", workspaceId);

  if (promoteErr) return { ok: false, error: promoteErr.message };

  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "update",
    entity: "ai_agent",
    entityId: agentId,
    summary: `Agente "${target.name}" definido como Orquestrador Padrão da empresa`,
    severity: "warning",
  });

  revalidatePath("/app/agents");
  revalidatePath(`/app/agents/${agentId}`);
  return { ok: true };
}

/**
 * Salva alterações como Rascunho sem publicar em produção.
 */
export async function saveAgentDraftAction(agentId: string, draftData: Record<string, unknown>) {
  const ctx = await getCrmContext();
  if (!ctx.can("agents", "U")) {
    return { ok: false, error: "Seu perfil de acesso não permite editar rascunhos de agentes." };
  }
  const { workspaceId } = await requireSession();
  const db = admin();

  const { data: agent, error } = await db
    .from("ai_agents")
    .select("guardrails")
    .eq("id", agentId)
    .eq("workspace_id", workspaceId)
    .single();

  if (error || !agent) return { ok: false, error: "Agente não encontrado" };

  const currentGuardrails = (agent.guardrails || {}) as AgentGuardrails;
  currentGuardrails.draft = {
    ...draftData,
    saved_at: new Date().toISOString(),
  } as Partial<AgentVersion>;

  await db
    .from("ai_agents")
    .update({ guardrails: currentGuardrails, updated_at: new Date().toISOString() })
    .eq("id", agentId)
    .eq("workspace_id", workspaceId);

  revalidatePath(`/app/agents/${agentId}`);
  return { ok: true };
}

/**
 * Restaura uma versão anterior do Agente (Rollback).
 * Gera uma nova versão ativa a partir da versão histórica escolhida.
 * No Orquestrador Padrão, exige perfil de Administrador da empresa.
 */
export async function rollbackAgentVersionAction(agentId: string, targetVersion: number) {
  const ctx = await getCrmContext();
  if (!ctx.can("agents", "U")) {
    return { ok: false, error: "Seu perfil de acesso não permite restaurar versões de agentes." };
  }
  const { workspaceId } = await requireSession();
  const db = admin();

  const { data: agent, error } = await db
    .from("ai_agents")
    .select("*")
    .eq("id", agentId)
    .eq("workspace_id", workspaceId)
    .single();

  if (error || !agent) return { ok: false, error: "Agente não encontrado" };

  if (agent.is_default_orchestrator && !isCompanyAdmin(ctx)) {
    return {
      ok: false,
      error: "Apenas o Administrador da empresa pode restaurar e publicar versões do Orquestrador Padrão.",
    };
  }

  const currentGuardrails = (agent.guardrails || {}) as AgentGuardrails;
  let versions: AgentVersion[] = Array.isArray(currentGuardrails.versions)
    ? [...currentGuardrails.versions]
    : [];

  const found = versions.find((v) => v.version === targetVersion);
  if (!found) return { ok: false, error: `Versão ${targetVersion} não encontrada` };

  const nextVerNum = Math.max(...versions.map((v) => v.version), 0) + 1;
  const nowIso = new Date().toISOString();
  const restoredAreas = normalizeAgentAreas(
    found.areas ?? (found.guardrails?.areas as unknown),
    found.guardrails?.area ?? agent.area,
  );
  const restoredPapel: AgentPapel = agent.is_default_orchestrator
    ? "orquestrador"
    : normalizeAgentPapel(found.papel ?? agent.papel);

  versions = versions.map((v) => ({
    ...v,
    is_active: false,
    status: v.is_active ? "archived" : v.status ?? (v.published_at ? "archived" : "pending"),
  }));

  const restoredVersion: AgentVersion = {
    ...found,
    version: nextVerNum,
    areas: restoredAreas,
    papel: restoredPapel,
    change_summary: `Restaurada a partir da Versão ${targetVersion}`,
    published_at: nowIso,
    created_at: nowIso,
    created_by: ctx.userEmail,
    published_by: ctx.userEmail,
    status: "active",
    is_active: true,
  };

  versions.push(restoredVersion);

  const updatedGuardrails: AgentGuardrails = {
    ...currentGuardrails,
    area: restoredAreas[0],
    areas: restoredAreas,
    versions,
    active_version: nextVerNum,
    draft: null,
  };

  await db
    .from("ai_agents")
    .update({
      name: found.name,
      role: found.role,
      target_audience: found.target_audience,
      tone_of_voice: found.tone_of_voice,
      primary_objective: found.primary_objective,
      objective_description: found.objective_description,
      instructions: found.instructions,
      knowledge_base_ids: found.knowledge_base_ids,
      channels: found.channels,
      calendar_connection_id: found.calendar_connection_id,
      area: restoredAreas[0],
      areas: restoredAreas,
      papel: restoredPapel,
      ...(found.empreendimentos_atendidos !== undefined
        ? { empreendimentos_atendidos: found.empreendimentos_atendidos }
        : {}),
      ...(found.modo_operacao !== undefined
        ? { modo_operacao: normalizeAgentModoOperacao(found.modo_operacao) }
        : {}),
      ...(found.exige_autenticacao_chamados !== undefined
        ? { exige_autenticacao_chamados: Boolean(found.exige_autenticacao_chamados) }
        : {}),
      ...(found.canais_vinculados !== undefined
        ? { canais_vinculados: found.canais_vinculados.slice(0, 5) }
        : {}),
      guardrails: updatedGuardrails,
      updated_at: nowIso,
    })
    .eq("id", agentId)
    .eq("workspace_id", workspaceId);

  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "rollback",
    entity: "ai_agent",
    entityId: agentId,
    summary: `Agente "${found.name}" restaurado para v${targetVersion} (nova v${nextVerNum})`,
    severity: "warning",
  });

  revalidatePath("/app/agents");
  revalidatePath(`/app/agents/${agentId}`);
  return { ok: true, version: nextVerNum };
}

export async function createQuickKnowledgeBaseAction(data: {
  name: string;
  category: string;
  docTitle: string;
  sourceType: string;
  content: string;
  url?: string;
}) {
  const ctx = await getCrmContext();
  if (!ctx.can("knowledge", "C")) {
    return { ok: false, error: "Seu perfil de acesso não permite criar bases de conhecimento." };
  }
  const { workspaceId } = await requireSession();
  const db = admin();

  const { data: base, error: baseErr } = await db
    .from("knowledge_bases")
    .insert({
      workspace_id: workspaceId,
      name: data.name.trim(),
      category: data.category.trim() || "Geral",
    })
    .select("id, name, category")
    .single();

  if (baseErr) throw new Error(baseErr.message);

  if (data.docTitle && (data.content || data.url)) {
    let textToParse = data.content.trim();
    if (data.sourceType === "url" && data.url) {
      try {
        const res = await fetch(data.url, {
          headers: { "User-Agent": "NexusReply-Crawler/1.0" },
          signal: AbortSignal.timeout(8000),
        });
        const html = await res.text();
        textToParse = html
          .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
          .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim();
      } catch {
        // fallback
      }
    }

    const { parseAndChunkContent } = await import("@/lib/knowledge/parser");
    const parsed = parseAndChunkContent(
      data.docTitle,
      data.sourceType as "txt" | "pdf" | "docx" | "xlsx" | "csv" | "url",
      textToParse,
      data.url ? { url: data.url } : {},
    );

    const { data: doc } = await db
      .from("knowledge_documents")
      .insert({
        workspace_id: workspaceId,
        knowledge_base_id: base.id,
        title: data.docTitle,
        source_type: data.sourceType,
        file_size: textToParse.length,
        content_json: parsed.contentJson,
        chunks_count: parsed.chunks.length,
        status: "ready",
      })
      .select("id")
      .single();

    if (doc && parsed.chunks.length) {
      await db.from("knowledge_chunks").insert(
        parsed.chunks.map((c) => ({
          workspace_id: workspaceId,
          knowledge_base_id: base.id,
          document_id: doc.id,
          content: c.content,
          metadata: c.metadata,
        })),
      );
    }
  }

  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "create",
    entity: "knowledge_base",
    entityId: base.id,
    summary: `Base de conhecimento rápida "${base.name}" criada`,
  });

  revalidatePath("/app/knowledge");
  revalidatePath("/app/agents/new");
  return {
    ok: true,
    base: {
      id: base.id,
      name: base.name,
      category: base.category,
      description: null,
      docsCount: 1,
    },
  };
}

export async function deleteAgent(id: string) {
  const ctx = await getCrmContext();
  assertCan(ctx, "agents", "D");
  const { workspaceId } = await requireSession();
  const db = admin();

  const { data: existing } = await db
    .from("ai_agents")
    .select("id, is_default_orchestrator, name")
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .maybeSingle();

  if (existing?.is_default_orchestrator) {
    throw new Error("O agente orquestrador padrão é obrigatório e não pode ser excluído.");
  }

  const { error } = await db
    .from("ai_agents")
    .delete()
    .eq("id", id)
    .eq("workspace_id", workspaceId);

  if (error) throw new Error(error.message);

  await logAudit(workspaceId, {
    actorUserId: ctx.userId,
    actorEmail: ctx.userEmail,
    action: "delete",
    entity: "ai_agent",
    entityId: id,
    summary: "Agente de IA excluído",
    severity: "warning",
  });
  revalidatePath("/app/agents");
}

/** Indicadores do agente nos últimos `days` dias (dashboard da página de agentes). */
export async function getAgentDashboardAction(
  agentId: string,
  days: number,
): Promise<{ ok: true; dashboard: AgentDashboard } | { ok: false; error: string }> {
  const ctx = await getCrmContext();
  if (!ctx.can("agents", "R")) {
    return { ok: false, error: "Seu perfil de acesso não permite ver os indicadores dos agentes." };
  }
  const { workspaceId } = await requireSession();
  const db = admin();
  const period = [7, 30, 90].includes(days) ? days : 30;
  const to = Date.now();
  const from = to - period * 86_400_000;
  const fromIso = new Date(from).toISOString();

  const { data: agent } = await db
    .from("ai_agents")
    .select("id, status, created_at")
    .eq("id", agentId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (!agent) return { ok: false, error: "Agente não encontrado." };

  const [interactions, surveys, events] = await Promise.all([
    db
      .from("agent_interactions")
      .select("conversation_id, channel, question, answer_words, unanswered, handoff, latency_ms, created_at")
      .eq("agent_id", agentId)
      .eq("workspace_id", workspaceId)
      .gte("created_at", fromIso)
      .order("created_at", { ascending: true })
      .limit(20000),
    db
      .from("agent_surveys")
      .select("status, rating, resolution")
      .eq("agent_id", agentId)
      .eq("workspace_id", workspaceId)
      .gte("sent_at", fromIso)
      .limit(20000),
    db
      .from("audit_logs")
      .select("action, created_at")
      .eq("workspace_id", workspaceId)
      .eq("entity", "ai_agent")
      .eq("entity_id", agentId)
      .in("action", ["create", "activate", "pause"])
      .order("created_at", { ascending: true })
      .limit(1000),
  ]);
  if (interactions.error || surveys.error) {
    return { ok: false, error: "Indicadores indisponíveis: aplique a migration 0041_agent_dashboard no banco." };
  }

  return {
    ok: true,
    dashboard: computeAgentDashboard({
      interactions: (interactions.data ?? []) as InteractionRow[],
      surveys: (surveys.data ?? []) as SurveyRow[],
      statusEvents: (events.data ?? []) as StatusEvent[],
      currentStatus: agent.status as string,
      createdAt: agent.created_at as string,
      from,
      to,
    }),
  };
}
