import "server-only";
import { admin } from "../supabase/admin";
import { ensureLeadScoringModel } from "./defaults";
import {
  scoreLead,
  type LeadFeatures,
  type ScoringRule,
  type ScoringWeights,
} from "./lead-scoring";

interface CachedScoringModel {
  id: string;
  version: number;
  rules: ScoringRule[];
  weights: ScoringWeights;
  prohibited_fields: string[] | null;
}

const MODEL_TTL_MS = 60_000;
const UPSERT_WINDOW_MS = 10 * 60_000;
const modelCache = new Map<string, { at: number; model: CachedScoringModel | null }>();

/** Limpa cache do modelo de scoring em memória (chamado ao publicar/rollback). */
export function clearActiveScoringModelCache(workspaceId?: string) {
  if (workspaceId) modelCache.delete(workspaceId);
  else modelCache.clear();
}

async function loadActiveScoringModel(workspaceId: string): Promise<CachedScoringModel | null> {
  const cached = modelCache.get(workspaceId);
  if (cached && Date.now() - cached.at < MODEL_TTL_MS) {
    return cached.model;
  }

  const db = admin();
  const queryActive = () =>
    db
      .from("lead_scoring_models")
      .select("id, version, rules, weights, prohibited_fields")
      .eq("workspace_id", workspaceId)
      .eq("status", "active")
      .maybeSingle();

  let { data } = await queryActive();
  if (!data) {
    await ensureLeadScoringModel(workspaceId);
    const retry = await queryActive();
    data = retry.data;
  }

  const model = data
    ? {
        id: String(data.id),
        version: Number(data.version) || 1,
        rules: (data.rules as ScoringRule[]) ?? [],
        weights: data.weights as ScoringWeights,
        prohibited_fields: (data.prohibited_fields as string[] | null) ?? [],
      }
    : null;

  modelCache.set(workspaceId, { at: Date.now(), model });
  return model;
}

/**
 * Recalcula em tempo real e com baixo custo o score de 1 único contato após
 * nova interação ou atualização de qualificação. Nunca propaga exceção.
 */
export async function refreshContactLeadScore(
  workspaceId: string,
  contactId: string,
): Promise<{ scored: boolean; priority?: number }> {
  try {
    if (!workspaceId || !contactId) return { scored: false };

    const model = await loadActiveScoringModel(workspaceId);
    if (!model) return { scored: false };

    const db = admin();
    const [contactRes, dealsRes, ticketsRes, convRes] = await Promise.all([
      db
        .from("contacts")
        .select(
          "id, name, username, phone_number, email, channel, lead_source, interest, tags, company_id, job_title, lifecycle_stage, consent_marketing, last_interaction_at, created_at, score_details",
        )
        .eq("workspace_id", workspaceId)
        .eq("id", contactId)
        .is("deleted_at", null)
        .maybeSingle(),
      db
        .from("deals")
        .select("value, status")
        .eq("workspace_id", workspaceId)
        .eq("contact_id", contactId)
        .is("deleted_at", null),
      db
        .from("tickets")
        .select("status")
        .eq("workspace_id", workspaceId)
        .eq("contact_id", contactId),
      db
        .from("conversations")
        .select("id")
        .eq("workspace_id", workspaceId)
        .eq("contact_id", contactId),
    ]);

    const c = contactRes.data;
    if (!c) return { scored: false };

    const convIds = (convRes.data ?? []).map((row) => String(row.id));

    const [msgCountRes, companyRes, latestScoreRes] = await Promise.all([
      convIds.length > 0
        ? db
            .from("messages")
            .select("id", { count: "exact", head: true })
            .in("conversation_id", convIds)
            .eq("direction", "in")
        : Promise.resolve({ count: 0 }),
      c.company_id
        ? db
            .from("companies")
            .select("segment, size")
            .eq("workspace_id", workspaceId)
            .eq("id", String(c.company_id))
            .maybeSingle()
        : Promise.resolve({ data: null }),
      db
        .from("lead_scores")
        .select("id, scored_at")
        .eq("workspace_id", workspaceId)
        .eq("contact_id", contactId)
        .order("scored_at", { ascending: false })
        .limit(1),
    ]);

    let openDeals = 0;
    let maxDealValue = 0;
    for (const d of dealsRes.data ?? []) {
      if (d.status === "open") openDeals += 1;
      maxDealValue = Math.max(maxDealValue, Number(d.value) || 0);
    }

    let openTickets = 0;
    for (const t of ticketsRes.data ?? []) {
      if (!["resolved", "closed", "cancelled"].includes(String(t.status ?? ""))) {
        openTickets += 1;
      }
    }

    const last = (c.last_interaction_at as string | null) ?? (c.created_at as string | null);
    const features: LeadFeatures = {
      channel: c.channel as string | null,
      lead_source: c.lead_source as string | null,
      interest: c.interest as string | null,
      tags: (c.tags as string[]) ?? [],
      has_email: !!c.email,
      has_phone: !!c.phone_number,
      has_company: !!c.company_id,
      job_title: c.job_title as string | null,
      lifecycle_stage: c.lifecycle_stage as string | null,
      consent_marketing: !!c.consent_marketing,
      open_deals: openDeals,
      max_deal_value: maxDealValue,
      messages_in: msgCountRes.count ?? 0,
      days_since_interaction: last ? Math.floor((Date.now() - new Date(last).getTime()) / 86_400_000) : null,
      open_tickets: openTickets,
      company_segment: (companyRes.data?.segment as string | null) ?? null,
      company_size: (companyRes.data?.size as string | null) ?? null,
    };

    const result = scoreLead(
      features,
      model.rules,
      model.weights,
      model.prohibited_fields ?? [],
    );

    const prevDetails = (c.score_details as { top?: boolean; rank?: number } | null) ?? null;
    const top = (prevDetails?.top === true && result.priority >= 50) || result.priority >= 60;
    const nowIso = new Date().toISOString();

    const scoreDetails: Record<string, unknown> = {
      propensity: result.propensity,
      top,
      confidence: result.confidence,
      model_version: model.version,
      scored_at: nowIso,
    };
    if (typeof prevDetails?.rank === "number") {
      scoreDetails.rank = prevDetails.rank;
    }

    await db
      .from("contacts")
      .update({
        score: result.priority,
        score_details: scoreDetails,
      })
      .eq("id", contactId)
      .eq("workspace_id", workspaceId);

    const latest = latestScoreRes.data?.[0];
    const latestMs = latest?.scored_at ? Date.parse(String(latest.scored_at)) : 0;
    const scorePayload = {
      model_id: model.id,
      model_version: model.version,
      propensity: result.propensity,
      priority_score: result.priority,
      rank: null,
      top_bucket: top,
      confidence_band: result.confidence,
      reason_codes: result.reasons.slice(0, 8),
      recommended_action: result.recommendedAction,
      scored_at: nowIso,
    };

    if (latest?.id && Number.isFinite(latestMs) && Date.now() - latestMs < UPSERT_WINDOW_MS) {
      await db
        .from("lead_scores")
        .update(scorePayload)
        .eq("id", String(latest.id))
        .eq("workspace_id", workspaceId);
    } else {
      await db.from("lead_scores").insert({
        workspace_id: workspaceId,
        contact_id: contactId,
        ...scorePayload,
      });
    }

    return { scored: true, priority: result.priority };
  } catch (err) {
    console.warn("[lead-scoring-realtime] falha isolada ao recalcular score:", err);
    return { scored: false };
  }
}
