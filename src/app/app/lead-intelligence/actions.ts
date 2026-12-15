"use server";

import { revalidatePath } from "next/cache";
import { admin } from "@/lib/supabase/admin";
import { assertCan, fail, getCrmContext, type ActionResult } from "@/lib/crm/context";
import { logAudit, notify } from "@/lib/crm/audit";
import { buildLeadFeatures } from "@/lib/crm/lead-features";
import { findProhibitedRules, rankLeads, scoreLead, validateWeights, type ScoringRule, type ScoringWeights } from "@/lib/crm/lead-scoring";
import { ensureLeadScoringModel } from "@/lib/crm/defaults";
import { clearActiveScoringModelCache } from "@/lib/crm/lead-scoring-realtime";

export interface ModelInput {
  name: string;
  weights: ScoringWeights;
  rules: ScoringRule[];
  top_bucket_percent: number;
  conversion_definition?: string;
  prohibited_fields?: string[];
  notes?: string;
}

/** Cria nova versão candidata (rascunho) — produção nunca é alterada silenciosamente (PRD §11.11.1). */
export async function saveModelDraft(input: ModelInput): Promise<ActionResult<{ id: string; version: number }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "lead_intelligence", "U");
    const wErr = validateWeights(input.weights);
    if (wErr) return { ok: false, error: wErr };
    const blocked = findProhibitedRules(input.rules, input.prohibited_fields ?? []);
    if (blocked.length) return { ok: false, error: `Regras usam atributos proibidos/sensíveis: ${blocked.map((b) => b.field).join(", ")}.` };
    const db = admin();
    const { data: last } = await db.from("lead_scoring_models").select("version").eq("workspace_id", ctx.workspaceId).order("version", { ascending: false }).limit(1).maybeSingle();
    const version = (Number(last?.version) || 0) + 1;
    await db.from("lead_scoring_models").update({ status: "archived" }).eq("workspace_id", ctx.workspaceId).eq("status", "draft");
    const { data, error } = await db
      .from("lead_scoring_models")
      .insert({
        workspace_id: ctx.workspaceId,
        name: input.name.trim() || `Modelo v${version}`,
        version,
        status: "draft",
        weights: input.weights,
        rules: input.rules,
        top_bucket_percent: Math.max(1, Math.min(100, Number(input.top_bucket_percent) || 10)),
        conversion_definition: input.conversion_definition ?? null,
        prohibited_fields: input.prohibited_fields ?? [],
        notes: input.notes ?? null,
        created_by: ctx.userId,
      })
      .select("id, version")
      .single();
    if (error) throw error;
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "create", entity: "lead_scoring_model", entityId: data.id, summary: `Versão candidata v${version} criada`, after: input });
    revalidatePath("/app/lead-intelligence");
    return { ok: true, data: { id: data.id, version } };
  } catch (err) {
    return fail(err);
  }
}

/** Compara candidata x vigente no histórico (backtest simples de lift) antes de publicar. */
export async function evaluateModel(modelId: string): Promise<ActionResult<{ candidate: EvalResult; current: EvalResult | null }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "lead_intelligence", "R");
    const db = admin();
    const [{ data: cand }, { data: active }] = await Promise.all([
      db.from("lead_scoring_models").select("*").eq("id", modelId).eq("workspace_id", ctx.workspaceId).maybeSingle(),
      db.from("lead_scoring_models").select("*").eq("workspace_id", ctx.workspaceId).eq("status", "active").maybeSingle(),
    ]);
    if (!cand) return { ok: false, error: "Versão não encontrada." };
    const rows = await buildLeadFeatures(ctx.workspaceId);
    return { ok: true, data: { candidate: evalModel(rows, cand), current: active ? evalModel(rows, active) : null } };
  } catch (err) {
    return fail(err);
  }
}

interface EvalResult {
  version: number;
  total: number;
  topCount: number;
  topConversion: number;
  restConversion: number;
  lift: number;
  avgPriority: number;
}

function evalModel(rows: Awaited<ReturnType<typeof buildLeadFeatures>>, m: Record<string, unknown>): EvalResult {
  const scored = rows.map((r) => ({ ...r, priority: scoreLead(r.features, m.rules as ScoringRule[], m.weights as ScoringWeights, (m.prohibited_fields as string[]) ?? []).priority }));
  const ranked = rankLeads(scored, Number(m.top_bucket_percent) || 10);
  const top = ranked.filter((r) => r.topBucket);
  const rest = ranked.filter((r) => !r.topBucket);
  const conv = (arr: typeof ranked) => (arr.length ? arr.filter((r) => r.converted).length / arr.length : 0);
  const topConversion = conv(top);
  const restConversion = conv(rest);
  return {
    version: Number(m.version),
    total: ranked.length,
    topCount: top.length,
    topConversion: Math.round(topConversion * 1000) / 10,
    restConversion: Math.round(restConversion * 1000) / 10,
    lift: restConversion > 0 ? Math.round((topConversion / restConversion) * 100) / 100 : topConversion > 0 ? 99 : 0,
    avgPriority: ranked.length ? Math.round(ranked.reduce((s, r) => s + r.priority, 0) / ranked.length) : 0,
  };
}

export async function publishModel(modelId: string): Promise<ActionResult> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "lead_intelligence", "P");
    const db = admin();
    const { data: m } = await db.from("lead_scoring_models").select("*").eq("id", modelId).eq("workspace_id", ctx.workspaceId).maybeSingle();
    if (!m) return { ok: false, error: "Versão não encontrada." };
    const wErr = validateWeights(m.weights as ScoringWeights);
    if (wErr) return { ok: false, error: wErr };
    await db.from("lead_scoring_models").update({ status: "archived" }).eq("workspace_id", ctx.workspaceId).eq("status", "active");
    await db.from("lead_scoring_models").update({ status: "active", published_at: new Date().toISOString() }).eq("id", modelId);
    clearActiveScoringModelCache(ctx.workspaceId);
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "publish", entity: "lead_scoring_model", entityId: modelId, summary: `Modelo v${m.version} promovido para produção`, severity: "warning" });
    revalidatePath("/app/lead-intelligence");
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** Rollback: reativa uma versão anterior. */
export async function rollbackModel(modelId: string): Promise<ActionResult> {
  return publishModel(modelId);
}

/** Executa o scoring com a versão ativa, persiste score, explicação, versão e ranking. */
export async function recalculateScores(): Promise<ActionResult<{ scored: number; top: number }>> {
  try {
    const ctx = await getCrmContext();
    assertCan(ctx, "lead_intelligence", "U");
    await ensureLeadScoringModel(ctx.workspaceId);
    const db = admin();
    const { data: model } = await db.from("lead_scoring_models").select("*").eq("workspace_id", ctx.workspaceId).eq("status", "active").maybeSingle();
    if (!model) return { ok: false, error: "Publique um modelo antes de calcular os scores." };

    const rows = await buildLeadFeatures(ctx.workspaceId);
    const scored = rows.map((r) => ({ row: r, ...scoreLead(r.features, model.rules as ScoringRule[], model.weights as ScoringWeights, (model.prohibited_fields as string[]) ?? []) }));
    const ranked = rankLeads(scored, Number(model.top_bucket_percent) || 10);
    const now = new Date().toISOString();

    for (let i = 0; i < ranked.length; i += 200) {
      const chunk = ranked.slice(i, i + 200);
      await db.from("lead_scores").insert(
        chunk.map((r) => ({
          workspace_id: ctx.workspaceId,
          contact_id: r.row.contactId,
          model_id: model.id,
          model_version: model.version,
          propensity: r.propensity,
          priority_score: r.priority,
          rank: r.rank,
          top_bucket: r.topBucket,
          confidence_band: r.confidence,
          reason_codes: r.reasons.slice(0, 8),
          recommended_action: r.recommendedAction,
          scored_at: now,
        })),
      );
    }
    // Atualiza o CRM (score visível no contato) – histórico permanece em lead_scores
    await Promise.all(
      ranked.map((r) =>
        db
          .from("contacts")
          .update({ score: r.priority, score_details: { propensity: r.propensity, rank: r.rank, top: r.topBucket, confidence: r.confidence, model_version: model.version, scored_at: now } })
          .eq("id", r.row.contactId),
      ),
    );
    const top = ranked.filter((r) => r.topBucket).length;
    await notify(ctx.workspaceId, { type: "lead_scored", title: `Lead scoring atualizado (v${model.version})`, body: `${ranked.length} contatos pontuados · ${top} no grupo prioritário`, link: "/app/lead-intelligence" });
    await logAudit(ctx.workspaceId, { actorUserId: ctx.userId, actorEmail: ctx.userEmail, action: "score", entity: "lead_scoring_model", entityId: model.id, summary: `${ranked.length} leads pontuados com v${model.version}`, source: "ai" });
    revalidatePath("/app/lead-intelligence");
    return { ok: true, data: { scored: ranked.length, top } };
  } catch (err) {
    return fail(err);
  }
}
