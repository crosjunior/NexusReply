/**
 * Configuração e avaliação pura das regras de lembretes de agendamento.
 * Seguro para importar no cliente (UI) e no servidor (worker).
 */

export type ReminderScopeType = "all" | "pipeline_stage" | "contact_category";

export interface ReminderStep {
  key: string;
  label: string;
  hours_before: number;
  enabled: boolean;
  template: string;
}

export interface ReminderSettings {
  workspace_id?: string;
  enabled: boolean;
  quiet_hours_enabled: boolean;
  quiet_start: string;
  quiet_end: string;
  timezone: string;
  max_reminders_per_appointment: number;
  min_interval_minutes_per_contact: number;
  respect_optout: boolean;
  append_optout_footer: boolean;
  optout_footer_text: string;
  updated_at?: string;
}

export interface ReminderRule {
  id: string;
  workspace_id: string;
  name: string;
  is_active: boolean;
  priority: number;
  scope_type: ReminderScopeType;
  pipeline_stage_ids: string[];
  exclude_closed_deals: boolean;
  contact_tags: string[];
  contact_lead_statuses: string[];
  service_areas: string[];
  steps: ReminderStep[];
  max_sends_per_appointment: number;
  respect_optout: boolean;
  append_optout_footer: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface ReminderDispatchRow {
  id: string;
  workspace_id: string;
  appointment_id: string;
  rule_id: string | null;
  contact_id: string | null;
  step_key: string;
  dedupe_key: string;
  status: "claiming" | "sent" | "skipped" | "failed";
  skip_reason: string | null;
  message_text: string | null;
  wa_mid: string | null;
  error: string | null;
  sent_at: string | null;
  created_at: string;
}

export const DEFAULT_REMINDER_STEPS: ReminderStep[] = [
  {
    key: "24h",
    label: "24 horas antes",
    hours_before: 24,
    enabled: true,
    template:
      "Olá {{nome}}! Lembrando que sua reunião *{{titulo}}* está marcada para amanhã ({{data}} às {{hora}}).{{link_bloco}}",
  },
  {
    key: "2h",
    label: "2 horas antes",
    hours_before: 2,
    enabled: true,
    template:
      "Olá {{nome}}! Lembrete rápido: sua reunião *{{titulo}}* começa em 2 horas ({{hora}}).{{link_bloco}}",
  },
];

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: true,
  quiet_hours_enabled: true,
  quiet_start: "21:00",
  quiet_end: "08:00",
  timezone: "America/Sao_Paulo",
  max_reminders_per_appointment: 2,
  min_interval_minutes_per_contact: 60,
  respect_optout: true,
  append_optout_footer: true,
  optout_footer_text: "Caso não queira mais receber lembretes, responda SAIR.",
};

export const REMINDER_TEMPLATE_VARIABLES: Array<{ token: string; description: string }> = [
  { token: "{{nome}}", description: "Nome do cliente/lead" },
  { token: "{{titulo}}", description: "Título da reunião" },
  { token: "{{data}}", description: "Data (dd/mm/aaaa)" },
  { token: "{{hora}}", description: "Horário (HH:mm)" },
  { token: "{{data_hora}}", description: "Data e hora formatadas" },
  { token: "{{link_sala}}", description: "URL da sala de vídeo ou convite" },
  { token: "{{link_bloco}}", description: "Linha pronta com o link da sala (vazio se não houver link)" },
];

export const REMINDER_SCOPE_LABELS: Record<ReminderScopeType, string> = {
  all: "Toda a aplicação (padrão geral)",
  pipeline_stage: "Etapa / Status do Funil",
  contact_category: "Categoria / Tag / Status do Cliente",
};

export function normalizeReminderSteps(raw: unknown): ReminderStep[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_REMINDER_STEPS.map((s) => ({ ...s }));
  }
  const seenKeys = new Set<string>();
  const out: ReminderStep[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Partial<ReminderStep> | null | undefined;
    if (!item || typeof item !== "object") continue;
    const hours = Number(item.hours_before);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 336) continue;
    const cleanHours = Math.round(hours * 100) / 100;
    const rawKey = typeof item.key === "string" && item.key.trim() ? item.key.trim() : `${cleanHours}h`;
    const key = seenKeys.has(rawKey) ? `${rawKey}_${i + 1}` : rawKey;
    seenKeys.add(key);
    out.push({
      key,
      label:
        typeof item.label === "string" && item.label.trim()
          ? item.label.trim()
          : `${cleanHours} ${cleanHours === 1 ? "hora" : "horas"} antes`,
      hours_before: cleanHours,
      enabled: item.enabled !== false,
      template:
        typeof item.template === "string" && item.template.trim()
          ? item.template.trim()
          : DEFAULT_REMINDER_STEPS[0].template,
    });
  }
  return out.length > 0 ? out.sort((a, b) => b.hours_before - a.hours_before) : DEFAULT_REMINDER_STEPS.map((s) => ({ ...s }));
}

function parseHm(value: string | undefined, fallbackMin: number): number {
  if (!value) return fallbackMin;
  const m = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallbackMin;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallbackMin;
  return h * 60 + min;
}

/** Verifica se `now` está fora do horário de silêncio configurado no fuso da empresa. */
export function isWithinReminderAllowedHours(
  now: Date,
  opts: Pick<ReminderSettings, "quiet_hours_enabled" | "quiet_start" | "quiet_end" | "timezone">,
): boolean {
  if (!opts.quiet_hours_enabled) return true;
  const tz = opts.timezone || "America/Sao_Paulo";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const h = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  const curMin = (h === 24 ? 0 : h) * 60 + m;

  const qStart = parseHm(opts.quiet_start, 21 * 60);
  const qEnd = parseHm(opts.quiet_end, 8 * 60);
  if (qStart === qEnd) return true;
  if (qStart > qEnd) {
    return !(curMin >= qStart || curMin < qEnd);
  }
  return !(curMin >= qStart && curMin < qEnd);
}

export function buildReminderDedupeKey(appointmentId: string, stepKey: string): string {
  return `appt:${appointmentId}:step:${stepKey.trim().toLowerCase()}`;
}

export interface ReminderMatchContext {
  dealStageId?: string | null;
  dealStatus?: string | null; // "open" | "won" | "lost"
  dealIsClosed?: boolean;
  contactTags?: string[] | null;
  contactLeadStatus?: string | null;
  serviceArea?: string | null;
}

function norm(s: string | null | undefined): string {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function ruleSpecificityRank(scope: ReminderScopeType): number {
  if (scope === "pipeline_stage") return 0;
  if (scope === "contact_category") return 1;
  return 2;
}

/**
 * Seleciona NO MÁXIMO UMA regra de lembrete aplicável ao agendamento,
 * garantindo que regras sobrepostas nunca gerem envios duplicados.
 * Ordem de precedência:
 * 1) Regras mais específicas (etapa do funil / categoria) antes de "all";
 * 2) Menor `priority` numérico.
 */
export function selectMatchingReminderRule(
  rules: ReminderRule[],
  ctx: ReminderMatchContext,
): ReminderRule | null {
  const active = (rules ?? [])
    .filter((r) => r.is_active)
    .sort((a, b) => {
      const specDiff = ruleSpecificityRank(a.scope_type) - ruleSpecificityRank(b.scope_type);
      if (specDiff !== 0) return specDiff;
      return (a.priority ?? 100) - (b.priority ?? 100);
    });

  const isDealClosed = Boolean(
    ctx.dealIsClosed || ctx.dealStatus === "won" || ctx.dealStatus === "lost",
  );
  const contactTagsNorm = new Set((ctx.contactTags ?? []).map(norm).filter(Boolean));
  const leadStatusNorm = norm(ctx.contactLeadStatus);
  const areaNorm = norm(ctx.serviceArea);

  for (const rule of active) {
    if (rule.exclude_closed_deals && isDealClosed) continue;

    if (Array.isArray(rule.service_areas) && rule.service_areas.length > 0 && areaNorm) {
      const allowedAreas = rule.service_areas.map(norm);
      if (!allowedAreas.includes(areaNorm)) continue;
    }

    if (rule.scope_type === "pipeline_stage") {
      if (!ctx.dealStageId) continue;
      if (!Array.isArray(rule.pipeline_stage_ids) || rule.pipeline_stage_ids.length === 0) continue;
      if (!rule.pipeline_stage_ids.includes(ctx.dealStageId)) continue;
      return rule;
    }

    if (rule.scope_type === "contact_category") {
      const ruleTags = (rule.contact_tags ?? []).map(norm).filter(Boolean);
      const ruleStatuses = (rule.contact_lead_statuses ?? []).map(norm).filter(Boolean);
      if (ruleTags.length === 0 && ruleStatuses.length === 0) continue;

      const tagMatch = ruleTags.length === 0 || ruleTags.some((t) => contactTagsNorm.has(t));
      const statusMatch = ruleStatuses.length === 0 || (leadStatusNorm !== "" && ruleStatuses.includes(leadStatusNorm));
      if (!tagMatch || !statusMatch) continue;
      return rule;
    }

    // scope_type === "all"
    return rule;
  }

  return null;
}

/**
 * Escolhe qual passo de lembrete (ex.: 24h ou 2h) está na janela de disparo agora,
 * evitando disparar o passo de 24h tardiamente quando já estamos próximos da janela de 2h.
 */
export function pickDueReminderStep(
  rawSteps: ReminderStep[],
  diffHours: number,
  sentStepKeys: ReadonlySet<string>,
): ReminderStep | null {
  if (!Number.isFinite(diffHours) || diffHours <= 0.08) return null;

  const enabledSteps = normalizeReminderSteps(rawSteps)
    .filter((s) => s.enabled && s.hours_before > 0)
    .sort((a, b) => b.hours_before - a.hours_before);

  for (let i = 0; i < enabledSteps.length; i++) {
    const step = enabledSteps[i];
    if (sentStepKeys.has(step.key.toLowerCase())) continue;

    const upperBound = step.hours_before + 0.25; // tolerância de 15 min antes
    const nextCloser = enabledSteps[i + 1];
    const lowerBound = nextCloser
      ? Math.max(nextCloser.hours_before + 0.35, Math.min(step.hours_before * 0.5, nextCloser.hours_before + 1))
      : 0.08;

    if (diffHours <= upperBound && diffHours > lowerBound) {
      return step;
    }
  }

  return null;
}

export interface RenderReminderVars {
  contactName?: string | null;
  title: string;
  startTimeIso: string;
  meetingUrl?: string | null;
  timezone?: string;
}

export function renderReminderMessage(
  template: string,
  vars: RenderReminderVars,
  optout?: { appendFooter: boolean; footerText?: string },
): string {
  const tz = vars.timezone || "America/Sao_Paulo";
  const dt = new Date(vars.startTimeIso);
  const validDt = !Number.isNaN(dt.getTime());

  const dataStr = validDt
    ? dt.toLocaleDateString("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit", year: "numeric" })
    : "";
  const horaStr = validDt
    ? dt.toLocaleTimeString("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" })
    : "";
  const dataHoraStr = validDt ? `${dataStr} às ${horaStr}` : "";
  const cleanName = vars.contactName?.trim() || "tudo bem";
  const cleanUrl = vars.meetingUrl?.trim() || "";
  const linkBloco = cleanUrl ? `\nLink da sala: ${cleanUrl}` : "";

  const map: Record<string, string> = {
    nome: cleanName,
    titulo: vars.title.trim(),
    data: dataStr,
    hora: horaStr,
    data_hora: dataHoraStr,
    link_sala: cleanUrl,
    link_bloco: linkBloco,
  };

  let text = String(template || DEFAULT_REMINDER_STEPS[0].template).replace(
    /\{\{\s*([\w]+)\s*\}\}/g,
    (_, key: string) => map[key] ?? "",
  );

  text = text.replace(/\n{3,}/g, "\n\n").trim();

  if (optout?.appendFooter) {
    const footer = (optout.footerText || DEFAULT_REMINDER_SETTINGS.optout_footer_text).trim();
    if (footer && !/\b(sair|parar|descadastr)/i.test(text)) {
      text = `${text}\n\n_${footer}_`;
    }
  }

  return text;
}
