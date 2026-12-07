import "server-only";
import { admin } from "../supabase/admin";
import { PIPELINE_TEMPLATES, type PipelineTemplate } from "./pipelines";
import { DEFAULT_SLA_POLICIES, DEFAULT_BUSINESS_HOURS, type BusinessHours } from "./sla";
import { DEFAULT_RULES, DEFAULT_WEIGHTS } from "./lead-scoring";

/** Cria um funil a partir de um template (PRD §8.2–8.4). */
export async function createPipelineFromTemplate(workspaceId: string, tpl: PipelineTemplate, isDefault = false) {
  const db = admin();
  const { data: pipe, error } = await db
    .from("pipelines")
    .insert({
      workspace_id: workspaceId,
      name: tpl.name,
      objective: tpl.objective,
      kind: tpl.key,
      customer_type: tpl.customer_type,
      is_default: isDefault,
    })
    .select("id")
    .single();
  if (error || !pipe) throw new Error(error?.message ?? "Falha ao criar funil");

  await db.from("pipeline_stages").insert(
    tpl.stages.map((s, i) => ({
      workspace_id: workspaceId,
      pipeline_id: pipe.id,
      name: s.name,
      position: i,
      probability: s.probability,
      color: s.color,
      max_days: s.max_days,
      entry_criteria: s.entry_criteria ?? null,
      exit_criteria: s.exit_criteria ?? null,
      required_fields: s.required_fields ?? [],
      is_won: !!s.is_won,
      is_lost: !!s.is_lost,
    })),
  );
  return pipe.id as string;
}

const g = globalThis as unknown as {
  __nxEnsuredCrm?: Set<string>;
  __nxEnsuredScoring?: Set<string>;
};
const ensuredCrm = (g.__nxEnsuredCrm ??= new Set<string>());
const ensuredScoring = (g.__nxEnsuredScoring ??= new Set<string>());

/** Garante a configuração mínima dos módulos CRM/Chamados para a empresa. */
export async function ensureCrmDefaults(workspaceId: string) {
  if (ensuredCrm.has(workspaceId)) return;
  const db = admin();
  const [pipes, slas, queues] = await Promise.all([
    db.from("pipelines").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
    db.from("sla_policies").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
    db.from("queues").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
  ]);

  if (!pipes.error && (pipes.count ?? 0) === 0) {
    await createPipelineFromTemplate(workspaceId, PIPELINE_TEMPLATES[0], true);
  }
  if (!slas.error && (slas.count ?? 0) === 0) {
    await db.from("sla_policies").insert(DEFAULT_SLA_POLICIES.map((p) => ({ ...p, workspace_id: workspaceId, is_default: true })));
  }
  if (!queues.error && (queues.count ?? 0) === 0) {
    await db.from("queues").insert([
      { workspace_id: workspaceId, name: "Suporte Geral", description: "Fila padrão de chamados", channels: ["whatsapp", "instagram", "portal", "manual"], is_default: true },
      { workspace_id: workspaceId, name: "Comercial", description: "Dúvidas comerciais e propostas", channels: ["whatsapp", "instagram"] },
    ]);
  }
  if (!pipes.error && !slas.error && !queues.error) {
    ensuredCrm.add(workspaceId);
  }
}

export async function ensureLeadScoringModel(workspaceId: string) {
  if (ensuredScoring.has(workspaceId)) return;
  const db = admin();
  const { data, error } = await db
    .from("lead_scoring_models")
    .select("id")
    .eq("workspace_id", workspaceId)
    .limit(1);
  if (data && data.length) {
    ensuredScoring.add(workspaceId);
    return;
  }
  await db.from("lead_scoring_models").insert({
    workspace_id: workspaceId,
    name: "Modelo padrão de Lead Scoring",
    version: 1,
    status: "active",
    weights: DEFAULT_WEIGHTS,
    rules: DEFAULT_RULES,
    top_bucket_percent: 10,
    conversion_definition: "Negócio movido para etapa de ganho em até 30 dias",
    published_at: new Date().toISOString(),
  });
  if (!error) ensuredScoring.add(workspaceId);
}

export function businessHoursFrom(settings: Record<string, unknown> | null | undefined): BusinessHours {
  const bh = (settings?.business_hours ?? {}) as Partial<BusinessHours>;
  return {
    days: Array.isArray(bh.days) && bh.days.length ? bh.days.map(Number) : DEFAULT_BUSINESS_HOURS.days,
    start: bh.start || DEFAULT_BUSINESS_HOURS.start,
    end: bh.end || DEFAULT_BUSINESS_HOURS.end,
    holidays: Array.isArray(bh.holidays) ? bh.holidays : [],
    tzOffsetMinutes: DEFAULT_BUSINESS_HOURS.tzOffsetMinutes,
  };
}
