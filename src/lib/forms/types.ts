export type FormFieldType =
  | "short_text"
  | "long_text"
  | "email"
  | "phone"
  | "number"
  | "datetime"
  | "date"
  | "single_choice"
  | "multi_choice"
  | "select"
  | "boolean"
  | "scale"
  | "brand_autocomplete";

export type FormDeliveryMode = "block" | "step_by_step" | "link";

export type FormPurpose = "meeting_confirmation" | "qualification" | "custom";

export type FormTriggerType =
  | "meeting_accepted"
  | "qualification"
  | "keyword"
  | "first_contact";

export type FormConditionOperator =
  | "equals"
  | "not_equals"
  | "contains"
  | "is_empty"
  | "is_not_empty";

export interface FormFieldCondition {
  depends_on_key: string;
  operator: FormConditionOperator;
  value?: string;
}

export interface FormFieldDef {
  id: string;
  key: string;
  label: string;
  type: FormFieldType;
  placeholder?: string;
  help_text?: string;
  required: boolean;
  options?: string[];
  crm_mapping?: string;
  scale_min?: number;
  scale_max?: number;
  conditional?: FormFieldCondition | null;
}

export interface FormSettings {
  default_delivery_mode?: FormDeliveryMode;
  intro_message?: string;
  success_message?: string;
  auto_route_meeting?: boolean;
  send_confirmation_email?: boolean;
  send_ics_invite?: boolean;
  notify_managers_on_unmatched?: boolean;
  create_deal_on_submit?: boolean;
  skip_known_fields?: boolean;
}

export interface CrmFormRecord {
  id: string;
  workspace_id: string;
  slug: string;
  title: string;
  description: string | null;
  purpose: FormPurpose;
  is_active: boolean;
  deleted_at: string | null;
  fields: FormFieldDef[];
  settings: FormSettings;
  version?: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChannelFormTriggerRecord {
  id: string;
  workspace_id: string;
  channel: "whatsapp" | "instagram" | "webchat";
  account_id: string;
  form_id: string;
  trigger_type: FormTriggerType;
  trigger_keywords: string[];
  delivery_mode: FormDeliveryMode;
  is_active: boolean;
  intro_message: string | null;
  success_message: string | null;
  created_at: string;
  updated_at: string;
}

export type FormSubmissionStatus = "sent" | "in_progress" | "completed" | "abandoned";

export interface CrmFormSubmissionRecord {
  id: string;
  workspace_id: string;
  form_id: string;
  contact_id: string | null;
  conversation_id: string | null;
  meeting_id: string | null;
  channel: "whatsapp" | "instagram" | "webchat" | "web" | "dashboard";
  channel_account_id: string | null;
  delivery_mode: FormDeliveryMode;
  trigger_key: string | null;
  status: FormSubmissionStatus;
  answers: Record<string, string | string[] | boolean | number>;
  current_step_index: number;
  form_version?: number;
  fields_snapshot?: FormFieldDef[];
  metadata: Record<string, unknown>;
  sent_at: string;
  started_at: string | null;
  completed_at: string | null;
  duration_seconds: number | null;
  created_at: string;
  updated_at: string;
}

export interface FormAnalyticsSummary {
  total_sent: number;
  total_in_progress: number;
  total_completed: number;
  total_abandoned: number;
  conversion_rate_pct: number;
  avg_duration_seconds: number | null;
  by_channel: Record<string, { sent: number; completed: number }>;
  by_delivery_mode: Record<string, { sent: number; completed: number }>;
  field_stats: Array<{
    key: string;
    label: string;
    type: FormFieldType;
    answered_count: number;
    fill_rate_pct: number;
    top_values: Array<{ value: string; count: number }>;
  }>;
}

export const FIELD_TYPE_LABELS: Record<FormFieldType, string> = {
  short_text: "Texto curto",
  long_text: "Parágrafo (texto longo)",
  email: "E-mail",
  phone: "Telefone (WhatsApp)",
  number: "Número",
  datetime: "Data e Horário",
  date: "Data",
  single_choice: "Escolha única (Radio)",
  multi_choice: "Múltipla escolha (Checkbox)",
  select: "Lista suspensa (Dropdown)",
  boolean: "Sim / Não",
  scale: "Escala / NPS",
  brand_autocomplete: "Marca (Carteira CRM)",
};

export const DELIVERY_MODE_LABELS: Record<FormDeliveryMode, string> = {
  block: "Perguntas em bloco único",
  step_by_step: "Perguntas passo a passo",
  link: "Link para página do formulário",
};

export const TRIGGER_TYPE_LABELS: Record<FormTriggerType, string> = {
  meeting_accepted: "Quando lead aceitar reunião",
  qualification: "Qualificação comercial",
  keyword: "Palavra-chave na mensagem",
  first_contact: "Primeiro contato no canal",
};

export const CRM_MAPPING_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Nenhum (apenas no formulário)" },
  { value: "contact.name", label: "Contato → Nome" },
  { value: "contact.email", label: "Contato → E-mail" },
  { value: "contact.phone_number", label: "Contato → Telefone" },
  { value: "contact.company", label: "Contato → Empresa / Marca" },
  { value: "meeting.scheduled_at", label: "Reunião → Data e Horário" },
  { value: "meeting.has_brand", label: "Reunião → Possui marca própria?" },
  { value: "meeting.brand_name", label: "Reunião → Nome da Marca" },
  { value: "meeting.looking_for_franchise", label: "Reunião → Busca franquia?" },
];
