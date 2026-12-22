import "server-only";
import { admin } from "@/lib/supabase/admin";
import { listImprovementRadarItems } from "@/lib/security/demand-radar";
import type { DashboardRole } from "./roles";
import {
  getDashboardPeriodRange,
  normalizeDashboardPeriod,
  type DashboardPeriod,
} from "./period";
import type { ProfileDashboardData, QuickReplyTemplate } from "./types";

const DEFAULT_MEETINGS_KPI = {
  confirmed_count: 0,
  confirmed_week_count: 0,
  total_started: 0,
  form_submitted_count: 0,
  form_completion_pct: 0,
  no_show_week_count: 0,
  tomorrow_count: 0,
  pending_assignment_count: 0,
  pending_form_count: 0,
};

const DEFAULT_OMNICHANNEL = {
  total_7d: 0,
  total_30d: 0,
  by_channel: { instagram: 0, whatsapp: 0, webchat: 0 },
  ai_resolved_count: 0,
  ai_savings_brl: 0,
  handoff_alerts_count: 0,
};

const DEFAULT_FUP_SUMMARY = {
  total_overdue: 0,
  total_today: 0,
  total_pending: 0,
};

const DEFAULT_ANALYST_KPIS = {
  triage_count: 0,
  meetings_tomorrow: 0,
  warming_cadence_count: 0,
  registration_pending_count: 0,
};

/**
 * Carrega todos os dados autorizados do painel do perfil em 1 única chamada RPC ao Postgres
 * (+ Radar de Demandas e templates rápidos em paralelo apenas quando autorizados pela Matriz).
 *
 * Segurança em profundidade: para `commercial_executive`, os dados são filtrados tanto na RPC
 * quanto sanitizados aqui para impedir qualquer vazamento de carteira ou métricas globais.
 */
export async function loadProfileDashboardData(opts: {
  workspaceIds: string[];
  role: DashboardRole;
  userId: string;
  period?: DashboardPeriod;
  monthRef?: string | null;
  empreendimentoId?: string | null;
}): Promise<ProfileDashboardData> {
  const scopeIds = Array.from(new Set(opts.workspaceIds.filter(Boolean)));
  const db = admin();
  const activePeriod = normalizeDashboardPeriod(opts.period);
  const periodRange = getDashboardPeriodRange(activePeriod);

  const needsRadar = opts.role === "commercial_analyst" || opts.role === "commercial_manager";

  const [rpcRes, radarRes, templatesRes] = await Promise.all([
    db.rpc("get_profile_dashboard_data", {
      p_workspace_ids: scopeIds,
      p_role: opts.role,
      p_user_id: opts.userId,
      p_month_ref: opts.monthRef ?? periodRange.monthRef,
    }),
    needsRadar
      ? listImprovementRadarItems({
          workspaceIds: scopeIds,
          empreendimentoId: opts.empreendimentoId ?? null,
          limitOpen: 10,
          limitHistory: 10,
        }).catch(() => ({ openItems: [], historyItems: [] }))
      : Promise.resolve({ openItems: [], historyItems: [] }),
    db
      .from("message_templates")
      .select("id, name, channel, content")
      .in("workspace_id", scopeIds)
      .order("name", { ascending: true })
      .limit(12),
  ]);

  if (rpcRes.error) {
    console.error("[loadProfileDashboardData] RPC error:", rpcRes.error.message);
  }

  const raw = (rpcRes.data && typeof rpcRes.data === "object" ? rpcRes.data : {}) as Partial<ProfileDashboardData>;
  const isExec = opts.role === "commercial_executive";

  const quickTemplates: QuickReplyTemplate[] = (templatesRes.data ?? []).map((t) => ({
    id: String(t.id),
    name: String(t.name ?? "Template"),
    channel: String(t.channel ?? "all"),
    content: String(t.content ?? ""),
  }));

  const data: ProfileDashboardData = {
    role: opts.role,
    period: activePeriod,
    periodRangeLabel: periodRange.label,
    month_ref: raw.month_ref ?? periodRange.monthRef,
    generated_at: raw.generated_at ?? new Date().toISOString(),
    goal: opts.role === "commercial_analyst" ? null : (raw.goal ?? null),
    pipeline: opts.role === "commercial_analyst" ? null : (raw.pipeline ?? null),
    meetings_kpi: { ...DEFAULT_MEETINGS_KPI, ...(raw.meetings_kpi ?? {}) },
    omnichannel: {
      ...DEFAULT_OMNICHANNEL,
      ...(raw.omnichannel ?? {}),
      by_channel: {
        ...DEFAULT_OMNICHANNEL.by_channel,
        ...(raw.omnichannel?.by_channel ?? {}),
      },
    },
    monthly_series: opts.role === "director" ? (raw.monthly_series ?? []) : [],
    executive_performance:
      opts.role === "director" || opts.role === "commercial_manager"
        ? (raw.executive_performance ?? [])
        : [],
    pending_approvals:
      opts.role === "director" || opts.role === "commercial_manager"
        ? (raw.pending_approvals ?? [])
        : [],
    distribution_queue: isExec ? [] : (raw.distribution_queue ?? []),
    brand_assignments:
      opts.role === "director" || opts.role === "commercial_manager"
        ? (raw.brand_assignments ?? [])
        : [],
    handoff_alerts: isExec
      ? (raw.handoff_alerts ?? []).filter((h) => h.assigned_to === opts.userId)
      : (raw.handoff_alerts ?? []),
    unread_conversations:
      opts.role === "commercial_executive" || opts.role === "commercial_analyst"
        ? (raw.unread_conversations ?? [])
        : [],
    fup_queue:
      opts.role === "commercial_executive" || opts.role === "commercial_analyst"
        ? (raw.fup_queue ?? [])
        : [],
    fup_summary: { ...DEFAULT_FUP_SUMMARY, ...(raw.fup_summary ?? {}) },
    lead_intelligence:
      opts.role === "director" ? [] : (raw.lead_intelligence ?? []),
    meetings_schedule: isExec
      ? (raw.meetings_schedule ?? []).filter((m) => m.assigned_user_id === opts.userId)
      : (raw.meetings_schedule ?? []),
    triage_queue:
      opts.role === "commercial_analyst" || opts.role === "commercial_manager"
        ? (raw.triage_queue ?? [])
        : [],
    cadence_queue:
      opts.role === "commercial_analyst" ? (raw.cadence_queue ?? []) : [],
    analyst_kpis: { ...DEFAULT_ANALYST_KPIS, ...(raw.analyst_kpis ?? {}) },
    executives: isExec ? [] : (raw.executives ?? []),
    demand_radar_open: needsRadar ? radarRes.openItems : [],
    demand_radar_history: needsRadar ? radarRes.historyItems : [],
    quick_templates: quickTemplates,
  };

  return data;
}
