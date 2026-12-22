import type { DashboardRole } from "./roles";
import type { DashboardPeriod } from "./period";
import type { DemandRadarRow } from "@/lib/security/demand-radar";

export interface GoalMetric {
  month_ref: string;
  planned: number;
  realized: number;
  attainment_pct: number;
}

export interface PipelineStageMetric {
  id: string;
  name: string;
  color: string;
  position: number;
  max_days: number;
  deal_count: number;
  total_value: number;
  stalled_count: number;
}

export interface PipelineMetric {
  total_open: number;
  weighted_open: number;
  open_count: number;
  stalled_count: number;
  oldest_stalled_days: number;
  oldest_stalled_title: string | null;
  stages: PipelineStageMetric[];
}

export interface MeetingsKpiMetric {
  confirmed_count: number;
  confirmed_week_count: number;
  total_started: number;
  form_submitted_count: number;
  form_completion_pct: number;
  no_show_week_count: number;
  tomorrow_count: number;
  pending_assignment_count: number;
  pending_form_count: number;
}

export interface OmnichannelMetric {
  total_7d: number;
  total_30d: number;
  by_channel: {
    instagram: number;
    whatsapp: number;
    webchat: number;
  };
  ai_resolved_count: number;
  ai_savings_brl: number;
  handoff_alerts_count: number;
}

export interface MonthlyGoalPoint {
  month_ref: string;
  label: string;
  planned: number;
  realized: number;
}

export interface ExecutivePerformanceRow {
  user_id: string;
  name: string;
  email: string;
  focus: string;
  planned: number;
  realized: number;
  active_leads: number;
  week_meetings: number;
  overdue_fups: number;
  conversion_pct: number;
}

export interface PendingApprovalRow {
  id: string;
  workspace_id: string;
  title: string;
  amount: number;
  approval_status: string;
  approval_notes: string | null;
  owner_user_id: string | null;
  contact_name: string;
  brand_or_company: string;
  executive_name: string;
  updated_at: string;
}

export interface DistributionMeetingRow {
  id: string;
  workspace_id: string;
  contact_id: string;
  deal_id: string | null;
  scheduled_at: string;
  status: string;
  has_brand: boolean | null;
  brand_name: string | null;
  looking_for_franchise: boolean | null;
  channel: string;
  meeting_url: string | null;
  notes: string | null;
  sla_assign_due_at: string | null;
  created_at: string;
  lead_name: string;
  lead_phone: string;
  lead_email: string;
  lead_company: string;
}

export interface BrandAssignmentRow {
  id: string;
  workspace_id: string;
  brand_name: string;
  normalized_name: string;
  executive_user_id: string;
  executive_name: string;
  is_active: boolean;
  created_at: string;
}

export interface HandoffAlertRow {
  id: string;
  workspace_id: string;
  contact_id: string;
  status: string;
  channel: string;
  priority: string | null;
  assigned_to: string | null;
  unread_count: number;
  last_message_at: string;
  last_message_preview: string | null;
  handoff_required: boolean;
  ai_handoff_reason: string;
  lead_name: string;
  brand_info: string;
  phone_number: string;
  lead_score: number;
  propensity_pct: number;
  deal_stage: string;
}

export interface UnreadConversationRow {
  id: string;
  workspace_id: string;
  contact_id: string;
  status: string;
  channel: string;
  unread_count: number;
  last_message_at: string;
  last_message_preview: string | null;
  handoff_required: boolean;
  lead_name: string;
  brand_info: string;
  phone_number: string;
}

export interface FupActivityRow {
  id: string;
  workspace_id: string;
  type: string;
  title: string;
  description: string | null;
  due_at: string | null;
  priority: string | null;
  contact_id: string | null;
  deal_id: string | null;
  is_overdue: boolean;
  contact_name: string;
  contact_company: string;
  conversation_id?: string | null;
}

export interface FupSummaryMetric {
  total_overdue: number;
  total_today: number;
  total_pending: number;
}

export interface LeadIntelligenceRow {
  contact_id: string;
  workspace_id: string;
  lead_name: string;
  brand_info: string;
  channel: string;
  phone_number: string;
  priority_score: number;
  propensity_pct: number;
  reason_codes: Array<{ label?: string; code?: string; delta?: number } | string>;
  recommended_action: string;
  last_interaction_at: string | null;
  tags: string[] | null;
  conversation_id: string | null;
}

export interface ScheduledMeetingRow {
  id: string;
  workspace_id: string;
  contact_id: string;
  deal_id: string | null;
  scheduled_at: string;
  status: string;
  has_brand: boolean | null;
  brand_name: string | null;
  looking_for_franchise: boolean | null;
  assigned_user_id: string | null;
  channel: string;
  meeting_url: string | null;
  notes: string | null;
  lead_name: string;
  lead_phone: string;
  lead_email: string;
  executive_name: string;
  is_today: boolean;
}

export interface TriageContactRow {
  contact_id: string;
  workspace_id: string;
  lead_name: string;
  phone_number: string;
  email: string;
  brand_info: string;
  channel: string;
  lifecycle_stage: string;
  missing_reason: string;
  conversation_id: string | null;
  created_at: string;
}

export interface CadenceLeadRow {
  contact_id: string;
  workspace_id: string;
  lead_name: string;
  brand_info: string;
  channel: string;
  phone_number: string;
  days_since_touch: number;
  cadence_step: "D+1" | "D+3" | "D+7";
  conversation_id: string | null;
}

export interface AnalystKpisMetric {
  triage_count: number;
  meetings_tomorrow: number;
  warming_cadence_count: number;
  registration_pending_count: number;
}

export interface ExecutiveOption {
  user_id: string;
  name: string;
  email: string;
  focus: string;
  access_profile: string;
}

export interface QuickReplyTemplate {
  id: string;
  name: string;
  channel: string;
  content: string;
}

export interface ProfileDashboardData {
  role: DashboardRole;
  period?: DashboardPeriod;
  periodRangeLabel?: string;
  month_ref: string;
  generated_at: string;
  goal: GoalMetric | null;
  pipeline: PipelineMetric | null;
  meetings_kpi: MeetingsKpiMetric;
  omnichannel: OmnichannelMetric;
  monthly_series: MonthlyGoalPoint[];
  executive_performance: ExecutivePerformanceRow[];
  pending_approvals: PendingApprovalRow[];
  distribution_queue: DistributionMeetingRow[];
  brand_assignments: BrandAssignmentRow[];
  handoff_alerts: HandoffAlertRow[];
  unread_conversations: UnreadConversationRow[];
  fup_queue: FupActivityRow[];
  fup_summary: FupSummaryMetric;
  lead_intelligence: LeadIntelligenceRow[];
  meetings_schedule: ScheduledMeetingRow[];
  triage_queue: TriageContactRow[];
  cadence_queue: CadenceLeadRow[];
  analyst_kpis: AnalystKpisMetric;
  executives: ExecutiveOption[];
  demand_radar_open: DemandRadarRow[];
  demand_radar_history: DemandRadarRow[];
  quick_templates: QuickReplyTemplate[];
}

export interface ChatDrawerTarget {
  conversationId: string;
  leadName: string;
  channel: string;
  brandInfo?: string;
  leadScore?: number;
  dealStage?: string;
  handoffReason?: string | null;
}
