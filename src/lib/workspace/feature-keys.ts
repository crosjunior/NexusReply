export type WorkspaceFeatureKey =
  | "auto_deal_from_conversation"
  | "bot_control_v2"
  | "optout_lgpd"
  | "message_batching"
  | "audio_transcription"
  | "instagram_ai_agent"
  | "mfa_required_roles"
  | "qualification_v2"
  | "round_robin"
  | "no_reply_radar"
  | "proposals"
  | "calendar_integration"
  | "proactive_agents"
  | "brand_routing";

export interface WorkspaceFeatureMeta {
  key: WorkspaceFeatureKey;
  label: string;
  description: string;
  package: string;
  available: boolean;
  adminOnly: boolean;
}

export interface WorkspaceFeatureConfig {
  auto_deal_pipeline_id: string | null;
  auto_deal_areas: string[];
  bot_pause_hours: number;
  optout_keywords: string[];
  message_batching_delay_sec: number;
  message_batching_max_sec: number;
  transcription_provider: "gemini" | "openai";
  mfa_required_profiles: "all" | "admins_and_managers";
  no_reply_radar_minutes: number;
  no_reply_radar_max_alerts: number;
  proactive_dry_run: boolean;
  proactive_enforce_allowlist: boolean;
  proactive_max_per_hour: number;
  proactive_quiet_start: string;
  proactive_quiet_end: string;
}

export const DEFAULT_FEATURE_CONFIG: WorkspaceFeatureConfig = {
  auto_deal_pipeline_id: null,
  auto_deal_areas: ["commercial"],
  bot_pause_hours: 12,
  optout_keywords: ["SAIR", "PARAR", "CANCELAR", "NÃO QUERO MAIS RECEBER"],
  message_batching_delay_sec: 8,
  message_batching_max_sec: 30,
  transcription_provider: "gemini",
  mfa_required_profiles: "all",
  no_reply_radar_minutes: 30,
  no_reply_radar_max_alerts: 3,
  proactive_dry_run: true,
  proactive_enforce_allowlist: true,
  proactive_max_per_hour: 30,
  proactive_quiet_start: "21:00",
  proactive_quiet_end: "08:00",
};

export const WORKSPACE_FEATURES: WorkspaceFeatureMeta[] = [
  {
    key: "auto_deal_from_conversation",
    label: "Card automático no funil",
    description: "Cria automaticamente um negócio na etapa inicial do funil quando um contato inicia conversa sem negócio aberto.",
    package: "P2",
    available: true,
    adminOnly: false,
  },
  {
    key: "bot_control_v2",
    label: "Pausa automática e comandos #off/#on",
    description: "Pausa o agente automaticamente quando a equipe responde pelo celular conectado e habilita comandos #off e #on.",
    package: "P3",
    available: true,
    adminOnly: false,
  },
  {
    key: "optout_lgpd",
    label: "Opt-out LGPD automático",
    description: "Reconhece solicitações de saída do contato, registra a revogação de consentimento e interrompe disparos automáticos.",
    package: "P3",
    available: true,
    adminOnly: false,
  },
  {
    key: "message_batching",
    label: "Agrupamento de mensagens seguidas",
    description: "Aguarda alguns segundos para consolidar mensagens enviadas em sequência antes de gerar uma única resposta da IA.",
    package: "P4",
    available: true,
    adminOnly: false,
  },
  {
    key: "audio_transcription",
    label: "Transcrição automática de áudio",
    description: "Converte áudios recebidos em texto para que o agente de IA compreenda e responda normalmente.",
    package: "P4",
    available: true,
    adminOnly: false,
  },
  {
    key: "instagram_ai_agent",
    label: "Agente de IA no Instagram Direct",
    description: "Permite que o agente de IA responda mensagens diretas do Instagram quando nenhum fluxo ou gatilho responder antes.",
    package: "P5",
    available: true,
    adminOnly: false,
  },
  {
    key: "mfa_required_roles",
    label: "Exigir MFA (TOTP) no acesso à empresa",
    description: "Exige verificação em duas etapas por aplicativo autenticador para os usuários deste workspace.",
    package: "P6",
    available: true,
    adminOnly: true,
  },
  {
    key: "qualification_v2",
    label: "Qualificação estruturada e handoff com resumo",
    description: "Coleta respostas de qualificação durante a conversa, calcula nota adicional no card e gera resumo IA na transferência para o executivo.",
    package: "P7",
    available: true,
    adminOnly: false,
  },
  {
    key: "round_robin",
    label: "Distribuição por rodízio (Round-Robin)",
    description: "Distribui leads e conversas qualificadas automaticamente entre os executivos ativos da área, pulando membros ausentes.",
    package: "P7",
    available: true,
    adminOnly: false,
  },
  {
    key: "no_reply_radar",
    label: "Radar de conversas sem resposta",
    description: "Monitora conversas em atendimento humano sem retorno no horário comercial, alertando o responsável e escalando ao gestor no dobro do prazo.",
    package: "P7",
    available: true,
    adminOnly: false,
  },
  {
    key: "proposals",
    label: "Propostas comerciais em PDF",
    description: "Gera propostas comerciais numeradas e versionadas em PDF a partir do catálogo e permite envio direto pelo WhatsApp.",
    package: "P11",
    available: true,
    adminOnly: false,
  },
  {
    key: "calendar_integration",
    label: "Agenda real Google e Microsoft com sala e lembretes",
    description: "Conecta Google Calendar e Microsoft Outlook por executivo para horários livres reais, links Meet/Teams e lembretes 24h/1h no WhatsApp.",
    package: "P8",
    available: true,
    adminOnly: false,
  },
  {
    key: "proactive_agents",
    label: "Agentes proativos (follow-up, aquecimento e reativação)",
    description: "Executa réguas proativas com modo simulação (dry-run) e lista de teste (allowlist) obrigatórios por padrão, respeitando opt-out e horário de silêncio.",
    package: "P9",
    available: true,
    adminOnly: true,
  },
  {
    key: "brand_routing",
    label: "Direcionamento de atendimento por marca",
    description: "Identifica a marca informada pelo lead via [[BRAND:...]] e direciona automaticamente ao executivo responsável ou à fila do Gerente Comercial.",
    package: "P14",
    available: true,
    adminOnly: true,
  },
];

export const WORKSPACE_FEATURE_MAP: Record<WorkspaceFeatureKey, WorkspaceFeatureMeta> = Object.fromEntries(
  WORKSPACE_FEATURES.map((f) => [f.key, f]),
) as Record<WorkspaceFeatureKey, WorkspaceFeatureMeta>;

export function isWorkspaceFeatureKey(value: string): value is WorkspaceFeatureKey {
  return Object.prototype.hasOwnProperty.call(WORKSPACE_FEATURE_MAP, value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Retorna true somente quando `settings.features[key] === true`. Padrão sempre desligado. */
export function isFeatureEnabled(
  settings: Record<string, unknown> | null | undefined,
  key: WorkspaceFeatureKey,
): boolean {
  if (!isPlainObject(settings)) return false;
  const features = settings.features;
  if (!isPlainObject(features)) return false;
  return features[key] === true;
}

function positiveInt(value: unknown, fallback: number, min = 1, max = 10_000): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const n = Math.round(value);
  if (n < min || n > max) return fallback;
  return n;
}

function stringList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const clean = value
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim())
    .filter(Boolean);
  return clean.length > 0 ? Array.from(new Set(clean)) : [...fallback];
}

/** Lê `settings.feature_config` aplicando defaults seguros caso algum campo esteja ausente ou inválido. */
export function getFeatureConfig(settings: Record<string, unknown> | null | undefined): WorkspaceFeatureConfig {
  const raw = isPlainObject(settings) && isPlainObject(settings.feature_config) ? settings.feature_config : {};

  const pipelineId =
    typeof raw.auto_deal_pipeline_id === "string" && raw.auto_deal_pipeline_id.trim().length > 0
      ? raw.auto_deal_pipeline_id.trim()
      : DEFAULT_FEATURE_CONFIG.auto_deal_pipeline_id;

  const delaySec = positiveInt(raw.message_batching_delay_sec, DEFAULT_FEATURE_CONFIG.message_batching_delay_sec, 1, 60);
  const maxSecRaw = positiveInt(raw.message_batching_max_sec, DEFAULT_FEATURE_CONFIG.message_batching_max_sec, 1, 300);
  const maxSec = maxSecRaw >= delaySec ? maxSecRaw : Math.max(delaySec, DEFAULT_FEATURE_CONFIG.message_batching_max_sec);

  const transcriptionProvider =
    raw.transcription_provider === "openai" || raw.transcription_provider === "gemini"
      ? raw.transcription_provider
      : DEFAULT_FEATURE_CONFIG.transcription_provider;

  const mfaRequiredProfiles =
    raw.mfa_required_profiles === "all" || raw.mfa_required_profiles === "admins_and_managers"
      ? raw.mfa_required_profiles
      : DEFAULT_FEATURE_CONFIG.mfa_required_profiles;

  return {
    auto_deal_pipeline_id: pipelineId,
    auto_deal_areas: stringList(raw.auto_deal_areas, DEFAULT_FEATURE_CONFIG.auto_deal_areas),
    bot_pause_hours: positiveInt(raw.bot_pause_hours, DEFAULT_FEATURE_CONFIG.bot_pause_hours, 1, 720),
    optout_keywords: stringList(raw.optout_keywords, DEFAULT_FEATURE_CONFIG.optout_keywords),
    message_batching_delay_sec: delaySec,
    message_batching_max_sec: maxSec,
    transcription_provider: transcriptionProvider,
    mfa_required_profiles: mfaRequiredProfiles,
    no_reply_radar_minutes: positiveInt(
      raw.no_reply_radar_minutes,
      DEFAULT_FEATURE_CONFIG.no_reply_radar_minutes,
      5,
      1440,
    ),
    no_reply_radar_max_alerts: positiveInt(
      raw.no_reply_radar_max_alerts,
      DEFAULT_FEATURE_CONFIG.no_reply_radar_max_alerts,
      1,
      10,
    ),
    proactive_dry_run:
      typeof raw.proactive_dry_run === "boolean"
        ? raw.proactive_dry_run
        : DEFAULT_FEATURE_CONFIG.proactive_dry_run,
    proactive_enforce_allowlist:
      typeof raw.proactive_enforce_allowlist === "boolean"
        ? raw.proactive_enforce_allowlist
        : DEFAULT_FEATURE_CONFIG.proactive_enforce_allowlist,
    proactive_max_per_hour: positiveInt(
      raw.proactive_max_per_hour,
      DEFAULT_FEATURE_CONFIG.proactive_max_per_hour,
      1,
      500,
    ),
    proactive_quiet_start:
      typeof raw.proactive_quiet_start === "string" && /^\d{2}:\d{2}$/.test(raw.proactive_quiet_start)
        ? raw.proactive_quiet_start
        : DEFAULT_FEATURE_CONFIG.proactive_quiet_start,
    proactive_quiet_end:
      typeof raw.proactive_quiet_end === "string" && /^\d{2}:\d{2}$/.test(raw.proactive_quiet_end)
        ? raw.proactive_quiet_end
        : DEFAULT_FEATURE_CONFIG.proactive_quiet_end,
  };
}
