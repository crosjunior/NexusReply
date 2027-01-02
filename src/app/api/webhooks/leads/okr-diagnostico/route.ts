import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ensureCrmDefaults } from "@/lib/crm/defaults";
import { runAutomations } from "@/lib/crm/automation-runner";
import { refreshContactLeadScore } from "@/lib/crm/lead-scoring-realtime";
import {
  classificarMaturidadeOkr,
  escapeIlikePattern,
  mergeLeadTags,
  normalizeLeadEmail,
  OkrDiagnosticoPayloadSchema,
  verifyWebhookSecretHeader,
  type OkrClassificacao,
} from "@/lib/crm/okr-diagnostico";
import { getOkrWebhookConfig } from "@/lib/platform/okr-webhook";
import { admin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UuidSchema = z.string().trim().uuid();

type DbClient = ReturnType<typeof admin>;

async function resolveWorkspaceId(
  db: DbClient,
  payloadWorkspaceId: string | undefined,
  headerWorkspaceId: string | null,
): Promise<{ ok: true; workspaceId: string } | { ok: false; status: number; error: string }> {
  const trimmedHeader = headerWorkspaceId?.trim() || "";
  if (trimmedHeader && !UuidSchema.safeParse(trimmedHeader).success) {
    return { ok: false, status: 400, error: "Header 'x-workspace-id' deve ser um UUID válido." };
  }

  const explicitWorkspaceId = payloadWorkspaceId || trimmedHeader || "";
  if (explicitWorkspaceId) {
    const { data: ws, error } = await db
      .from("workspaces")
      .select("id")
      .eq("id", explicitWorkspaceId)
      .maybeSingle();

    if (error) {
      console.error("[webhooks/okr-diagnostico] erro ao validar workspace:", error.message);
      return { ok: false, status: 500, error: "Falha ao validar workspace." };
    }
    if (!ws?.id) {
      return { ok: false, status: 400, error: "Workspace informado não encontrado." };
    }
    return { ok: true, workspaceId: String(ws.id) };
  }

  // 2. Workspace padrão configurado no Painel Master de Administração Global (/app/admin)
  const platformConfig = await getOkrWebhookConfig();
  if (platformConfig.defaultWorkspaceId) {
    const { data: ws, error } = await db
      .from("workspaces")
      .select("id")
      .eq("id", platformConfig.defaultWorkspaceId)
      .maybeSingle();

    if (error) {
      console.error("[webhooks/okr-diagnostico] erro ao validar workspace padrão:", error.message);
      return { ok: false, status: 500, error: "Falha ao validar workspace padrão." };
    }
    if (ws?.id) {
      return { ok: true, workspaceId: String(ws.id) };
    }
    console.warn(
      "[webhooks/okr-diagnostico] workspace padrão do Admin Global não encontrado:",
      platformConfig.defaultWorkspaceId,
    );
  }

  // 3. Fallback via variável de ambiente NEXUSCRM_OKR_WORKSPACE_ID
  const envWorkspaceId = process.env.NEXUSCRM_OKR_WORKSPACE_ID?.trim() || "";
  if (envWorkspaceId) {
    if (!UuidSchema.safeParse(envWorkspaceId).success) {
      return {
        ok: false,
        status: 500,
        error: "Variável NEXUSCRM_OKR_WORKSPACE_ID está configurada com UUID inválido.",
      };
    }

    const { data: ws, error } = await db
      .from("workspaces")
      .select("id")
      .eq("id", envWorkspaceId)
      .maybeSingle();

    if (error) {
      console.error("[webhooks/okr-diagnostico] erro ao validar workspace de ambiente:", error.message);
      return { ok: false, status: 500, error: "Falha ao validar workspace." };
    }
    if (!ws?.id) {
      return { ok: false, status: 400, error: "Workspace informado não encontrado." };
    }
    return { ok: true, workspaceId: String(ws.id) };
  }

  // 4. Fallback automático quando existe apenas 1 workspace na instalação
  const { data: workspaces, error } = await db
    .from("workspaces")
    .select("id")
    .order("created_at", { ascending: true })
    .limit(2);

  if (error) {
    console.error("[webhooks/okr-diagnostico] erro ao listar workspaces:", error.message);
    return { ok: false, status: 500, error: "Falha ao resolver workspace." };
  }

  const rows = workspaces ?? [];
  if (rows.length === 0) {
    return { ok: false, status: 500, error: "Nenhum workspace encontrado no NexusCRM." };
  }
  if (rows.length > 1) {
    return {
      ok: false,
      status: 400,
      error:
        "Múltiplos workspaces encontrados. Defina o workspace padrão no Painel Master de Administração (/app/admin), configure NEXUSCRM_OKR_WORKSPACE_ID ou envie workspace_id.",
    };
  }

  return { ok: true, workspaceId: String(rows[0].id) };
}

function buildDiagnosisNote(params: {
  classificacao: OkrClassificacao;
  origem: string;
  tamanho: string | null;
  nowIso: string;
}): string {
  const parts = [
    `Diagnóstico de OKRs (${params.origem}) — ${params.nowIso}`,
    `Score: ${params.classificacao.score_maturidade}/15`,
    `Nível: ${params.classificacao.nivel_maturidade}`,
    `Oferta sugerida: ${params.classificacao.oferta_sugerida}`,
    `Prioridade: ${params.classificacao.prioridade}`,
  ];
  if (params.tamanho) {
    parts.push(`Tamanho do time: ${params.tamanho}`);
  }
  return parts.join("\n");
}

function logContactsDbError(context: string, err: { code?: string; message?: string }) {
  if (err.code === "42703") {
    console.error(
      `[webhooks/okr-diagnostico] ${context}: coluna ausente (migration 0078_contacts_okr_diagnostico.sql pendente?):`,
      err.message,
    );
    return;
  }
  console.error(`[webhooks/okr-diagnostico] ${context}:`, err.message);
}

async function placeLeadInExistingFunnel(params: {
  db: DbClient;
  workspaceId: string;
  leadId: string;
  nome: string;
  empresa: string | null;
  origem: string;
  okrMeta: Record<string, unknown>;
  dealNote: string;
  nowIso: string;
}) {
  const { db, workspaceId, leadId, nome, empresa, origem, okrMeta, dealNote, nowIso } = params;

  const { data: existingDeal, error: dealLookupErr } = await db
    .from("deals")
    .select("id, custom_fields")
    .eq("workspace_id", workspaceId)
    .eq("contact_id", leadId)
    .eq("status", "open")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (dealLookupErr) {
    console.warn("[webhooks/okr-diagnostico] falha ao consultar deal existente:", dealLookupErr.message);
    return;
  }

  if (existingDeal?.id) {
    const prevCustomFields =
      existingDeal.custom_fields && typeof existingDeal.custom_fields === "object"
        ? (existingDeal.custom_fields as Record<string, unknown>)
        : {};
    const { error: updErr } = await db
      .from("deals")
      .update({
        custom_fields: {
          ...prevCustomFields,
          okr_diagnostico: okrMeta,
        },
        notes: dealNote,
        updated_at: nowIso,
      })
      .eq("id", existingDeal.id)
      .eq("workspace_id", workspaceId);
    if (updErr) {
      console.warn("[webhooks/okr-diagnostico] falha ao atualizar deal existente:", updErr.message);
    }
    return;
  }

  const findDefaultPipeline = () =>
    db
      .from("pipelines")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("archived", false)
      .order("is_default", { ascending: false })
      .order("position", { ascending: true })
      .limit(1)
      .maybeSingle();

  let { data: pipeline } = await findDefaultPipeline();
  if (!pipeline?.id) {
    await ensureCrmDefaults(workspaceId);
    const retry = await findDefaultPipeline();
    pipeline = retry.data;
  }

  if (!pipeline?.id) {
    console.warn("[webhooks/okr-diagnostico] nenhum funil ativo encontrado para o workspace", workspaceId);
    return;
  }

  const { data: firstStage } = await db
    .from("pipeline_stages")
    .select("id")
    .eq("pipeline_id", pipeline.id)
    .eq("workspace_id", workspaceId)
    .eq("is_won", false)
    .eq("is_lost", false)
    .order("position", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!firstStage?.id) {
    console.warn("[webhooks/okr-diagnostico] funil sem etapa inicial aberta:", pipeline.id);
    return;
  }

  const title = `${nome}${empresa ? ` — ${empresa}` : ""} (Diagnóstico OKR)`;
  const { data: createdDeal, error: insDealErr } = await db
    .from("deals")
    .insert({
      workspace_id: workspaceId,
      pipeline_id: pipeline.id,
      stage_id: firstStage.id,
      title,
      value: 0,
      contact_id: leadId,
      source: origem,
      status: "open",
      custom_fields: { okr_diagnostico: okrMeta },
      notes: dealNote,
      updated_at: nowIso,
    })
    .select("id")
    .single();

  if (insDealErr || !createdDeal?.id) {
    console.warn("[webhooks/okr-diagnostico] falha ao criar deal:", insDealErr?.message);
    return;
  }

  const { error: histErr } = await db.from("deal_stage_history").insert({
    workspace_id: workspaceId,
    deal_id: createdDeal.id,
    to_stage_id: firstStage.id,
    to_value: 0,
    reason: `Lead recebido via Diagnóstico de OKRs (${origem})`,
  });
  if (histErr) {
    console.warn("[webhooks/okr-diagnostico] falha ao registrar histórico de etapa:", histErr.message);
  }
}

export async function POST(req: NextRequest) {
  const expectedSecret = process.env.NEXUSCRM_WEBHOOK_SECRET;
  const providedSecret = req.headers.get("x-webhook-secret");
  if (!verifyWebhookSecretHeader(providedSecret, expectedSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = OkrDiagnosticoPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || "Payload inválido.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 },
    );
  }

  const db = admin();
  const workspaceRes = await resolveWorkspaceId(
    db,
    parsed.data.workspace_id,
    req.headers.get("x-workspace-id"),
  );
  if (!workspaceRes.ok) {
    return NextResponse.json({ error: workspaceRes.error }, { status: workspaceRes.status });
  }
  const { workspaceId } = workspaceRes;

  const email = normalizeLeadEmail(parsed.data.email);
  const classificacao = classificarMaturidadeOkr(parsed.data.maturityScore);
  const nowIso = new Date().toISOString();

  const okrMeta: Record<string, unknown> = {
    score_maturidade: classificacao.score_maturidade,
    nivel_maturidade: classificacao.nivel_maturidade,
    oferta_sugerida: classificacao.oferta_sugerida,
    prioridade: classificacao.prioridade,
    tag: classificacao.tag,
    origem: parsed.data.origem,
    ...(parsed.data.tamanho !== null ? { tamanho_time: parsed.data.tamanho } : {}),
    updated_at: nowIso,
  };

  const { data: existingContact, error: lookupErr } = await db
    .from("contacts")
    .select("id, tags, fields, company, name")
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .ilike("email", escapeIlikePattern(email))
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (lookupErr) {
    logContactsDbError("falha ao buscar contato existente", lookupErr);
    return NextResponse.json({ error: "Falha ao consultar contato." }, { status: 500 });
  }

  let leadId: string;
  let isNew = false;

  if (existingContact?.id) {
    leadId = String(existingContact.id);
    const prevFields =
      existingContact.fields && typeof existingContact.fields === "object"
        ? (existingContact.fields as Record<string, unknown>)
        : {};
    const mergedTags = mergeLeadTags(existingContact.tags as string[] | null, [classificacao.tag]);

    const updatePayload: Record<string, unknown> = {
      name: parsed.data.nome,
      email,
      ...(parsed.data.empresa !== null ? { company: parsed.data.empresa } : {}),
      lead_source: parsed.data.origem,
      interest: classificacao.oferta_sugerida,
      score_maturidade: classificacao.score_maturidade,
      nivel_maturidade: classificacao.nivel_maturidade,
      oferta_sugerida: classificacao.oferta_sugerida,
      ...(parsed.data.tamanho !== null ? { tamanho_time: parsed.data.tamanho } : {}),
      prioridade: classificacao.prioridade,
      tags: mergedTags,
      fields: {
        ...prevFields,
        ...(parsed.data.empresa !== null ? { empresa: parsed.data.empresa } : {}),
        ...(parsed.data.tamanho !== null ? { tamanho_time: parsed.data.tamanho } : {}),
        okr_diagnostico: okrMeta,
      },
      last_interaction_at: nowIso,
      updated_at: nowIso,
    };

    const { error: updateErr } = await db
      .from("contacts")
      .update(updatePayload)
      .eq("id", leadId)
      .eq("workspace_id", workspaceId);

    if (updateErr) {
      logContactsDbError("falha ao atualizar contato", updateErr);
      return NextResponse.json({ error: "Falha ao atualizar lead." }, { status: 500 });
    }
  } else {
    const insertPayload: Record<string, unknown> = {
      workspace_id: workspaceId,
      channel: "site",
      origin: "site",
      lifecycle_stage: "lead",
      name: parsed.data.nome,
      email,
      company: parsed.data.empresa,
      lead_source: parsed.data.origem,
      interest: classificacao.oferta_sugerida,
      score_maturidade: classificacao.score_maturidade,
      nivel_maturidade: classificacao.nivel_maturidade,
      oferta_sugerida: classificacao.oferta_sugerida,
      tamanho_time: parsed.data.tamanho,
      prioridade: classificacao.prioridade,
      tags: [classificacao.tag],
      fields: {
        ...(parsed.data.empresa !== null ? { empresa: parsed.data.empresa } : {}),
        ...(parsed.data.tamanho !== null ? { tamanho_time: parsed.data.tamanho } : {}),
        okr_diagnostico: okrMeta,
      },
      last_interaction_at: nowIso,
      updated_at: nowIso,
    };

    const { data: created, error: insertErr } = await db
      .from("contacts")
      .insert(insertPayload)
      .select("id")
      .single();

    if (insertErr || !created?.id) {
      logContactsDbError("falha ao inserir contato", insertErr ?? { message: "sem retorno de id" });
      return NextResponse.json({ error: "Falha ao registrar lead." }, { status: 500 });
    }

    leadId = String(created.id);
    isNew = true;
  }

  const dealNote = buildDiagnosisNote({
    classificacao,
    origem: parsed.data.origem,
    tamanho: parsed.data.tamanho,
    nowIso,
  });

  try {
    await placeLeadInExistingFunnel({
      db,
      workspaceId,
      leadId,
      nome: parsed.data.nome,
      empresa: parsed.data.empresa,
      origem: parsed.data.origem,
      okrMeta,
      dealNote,
      nowIso,
    });
  } catch (err) {
    console.warn("[webhooks/okr-diagnostico] erro isolado ao encaixar lead no funil:", err);
  }

  try {
    await refreshContactLeadScore(workspaceId, leadId);
  } catch (err) {
    console.warn("[webhooks/okr-diagnostico] erro isolado em refreshContactLeadScore:", err);
  }

  if (isNew) {
    try {
      await runAutomations(
        workspaceId,
        "contact_created",
        {
          id: leadId,
          name: parsed.data.nome,
          email,
          company: parsed.data.empresa,
          channel: "site",
          origin: "site",
          lead_source: parsed.data.origem,
          interest: classificacao.oferta_sugerida,
          score_maturidade: classificacao.score_maturidade,
          nivel_maturidade: classificacao.nivel_maturidade,
          prioridade: classificacao.prioridade,
        },
        { entityType: "contact", entityId: leadId },
      );
    } catch (err) {
      console.warn("[webhooks/okr-diagnostico] erro isolado em contact_created:", err);
    }
  }

  return NextResponse.json(
    {
      status: "ok",
      lead_id: leadId,
      is_new: isNew,
      classificacao,
    },
    { status: 200 },
  );
}
