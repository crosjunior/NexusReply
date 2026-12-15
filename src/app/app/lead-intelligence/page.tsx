import { Gauge } from "lucide-react";
import { getCrmContext } from "@/lib/crm/context";
import { ensureLeadScoringModel } from "@/lib/crm/defaults";
import { admin } from "@/lib/supabase/admin";
import { PageHeader } from "@/components/ui/page";
import {
  LeadIntelligenceManager,
  type ModelRow,
  type RankedContactRow,
} from "@/components/lead-intelligence/LeadIntelligenceManager";

export const dynamic = "force-dynamic";

export default async function LeadIntelligencePage() {
  const ctx = await getCrmContext();
  const scopeIds = ctx.selectedWorkspaceIds.length > 0 ? ctx.selectedWorkspaceIds : [ctx.workspaceId];
  const isWorkspaceMode = ctx.viewMode === "workspace";
  await ensureLeadScoringModel(ctx.workspaceId);
  const db = admin();

  const [modelsRes, contactsRes, latestScoresRes, qualRes] = await Promise.all([
    db
      .from("lead_scoring_models")
      .select("id, name, version, status, weights, rules, top_bucket_percent, conversion_definition, prohibited_fields, notes, published_at, created_at")
      .eq("workspace_id", ctx.workspaceId)
      .order("version", { ascending: false }),
    db
      .from("contacts")
      .select("id, workspace_id, name, username, phone_number, email, channel, score, score_details, last_interaction_at")
      .in("workspace_id", scopeIds)
      .is("deleted_at", null)
      .order("score", { ascending: false, nullsFirst: false })
      .order("last_interaction_at", { ascending: false, nullsFirst: false })
      .limit(200),
    db
      .from("lead_scores")
      .select("contact_id, reason_codes, recommended_action, scored_at")
      .in("workspace_id", scopeIds)
      .order("scored_at", { ascending: false })
      .limit(400),
    db
      .from("qualification_responses")
      .select("contact_id, score, summary")
      .in("workspace_id", scopeIds)
      .order("updated_at", { ascending: false })
      .limit(400)
      .then(
        (res) => (res.error ? { data: [] as { contact_id: string; score: number | null; summary: string | null }[] } : res),
        () => ({ data: [] as { contact_id: string; score: number | null; summary: string | null }[] }),
      ),
  ]);

  const reasonByContact = new Map<string, { reasons: RankedContactRow["reasons"]; recommended_action: string | null }>();
  for (const s of latestScoresRes.data ?? []) {
    const cid = s.contact_id as string;
    if (!reasonByContact.has(cid)) {
      reasonByContact.set(cid, {
        reasons: (s.reason_codes as RankedContactRow["reasons"]) ?? [],
        recommended_action: (s.recommended_action as string) ?? null,
      });
    }
  }

  const qualByContact = new Map<string, { score: number | null; summary: string | null }>();
  for (const q of qualRes.data ?? []) {
    const cid = q.contact_id as string;
    if (cid && !qualByContact.has(cid)) {
      qualByContact.set(cid, {
        score: typeof q.score === "number" ? q.score : null,
        summary: (q.summary as string | null) ?? null,
      });
    }
  }

  const leads: RankedContactRow[] = (contactsRes.data ?? []).map((c) => {
    const extra = reasonByContact.get(c.id as string);
    const qual = qualByContact.get(c.id as string);
    const wsId = (c.workspace_id as string | null) ?? ctx.workspaceId;
    return {
      id: c.id as string,
      company_name: isWorkspaceMode ? ctx.companyNameById[wsId] || null : null,
      name: (c.name as string) ?? null,
      username: (c.username as string) ?? null,
      phone_number: (c.phone_number as string) ?? null,
      email: (c.email as string) ?? null,
      channel: (c.channel as string) ?? "manual",
      score: (c.score as number) ?? null,
      score_details: (c.score_details as RankedContactRow["score_details"]) ?? null,
      last_interaction_at: (c.last_interaction_at as string | null) ?? null,
      qualification_score: qual?.score ?? null,
      qualification_summary: qual?.summary ?? null,
      reasons: extra?.reasons ?? [],
      recommended_action: extra?.recommended_action ?? null,
    };
  });

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <PageHeader
        icon={Gauge}
        title="Lead Intelligence"
        description="Priorização comercial explicável, pesos configuráveis por empresa, simulação de backtest e versionamento com rollback."
        breadcrumb={[{ label: "IA e Automação" }, { label: "Lead Intelligence" }]}
      />
      <LeadIntelligenceManager
        models={(modelsRes.data ?? []) as ModelRow[]}
        leads={leads}
        canEdit={ctx.can("lead_intelligence", "U")}
        canPublish={ctx.can("lead_intelligence", "P")}
      />
    </div>
  );
}
