/**
 * Tipos e padrões da Agenda Híbrida Nativa (por setor geral ou por usuário).
 * Seguro para importar no cliente (UI) e no servidor.
 */

export type CalendarScopeType = "sector" | "user";
export type CalendarArea = "commercial" | "relationship" | "public";
export type CalendarBlockKind = "busy" | "available";
export type CalendarBlockSource = "manual" | "ics_import" | "xlsx_import" | "csv_import";

export interface DayBreak {
  start: string; // "12:00"
  end: string; // "13:00"
}

export interface DaySchedule {
  enabled: boolean;
  start: string; // "09:00"
  end: string; // "18:00"
  breaks: DayBreak[];
}

export type WeeklyHoursMap = Record<string, DaySchedule>;

export interface CalendarScheduleRow {
  id: string;
  workspace_id: string;
  scope_type: CalendarScopeType;
  area: CalendarArea;
  user_id: string | null;
  label: string;
  timezone: string;
  slot_duration_minutes: number;
  buffer_minutes: number;
  min_notice_hours: number;
  max_days_ahead: number;
  default_meeting_url: string | null;
  weekly_hours: WeeklyHoursMap;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CalendarBlockRow {
  id: string;
  workspace_id: string;
  scope_type: CalendarScopeType;
  area: CalendarArea;
  user_id: string | null;
  kind: CalendarBlockKind;
  source: CalendarBlockSource;
  external_uid: string | null;
  title: string;
  notes: string | null;
  start_time: string;
  end_time: string;
  all_day: boolean;
  created_by: string | null;
  created_at?: string;
}

export const WEEKDAY_META: Array<{ key: string; day: number; short: string; label: string }> = [
  { key: "1", day: 1, short: "Seg", label: "Segunda-feira" },
  { key: "2", day: 2, short: "Ter", label: "Terça-feira" },
  { key: "3", day: 3, short: "Qua", label: "Quarta-feira" },
  { key: "4", day: 4, short: "Qui", label: "Quinta-feira" },
  { key: "5", day: 5, short: "Sex", label: "Sexta-feira" },
  { key: "6", day: 6, short: "Sáb", label: "Sábado" },
  { key: "0", day: 0, short: "Dom", label: "Domingo" },
];

export const CALENDAR_AREA_LABELS: Record<CalendarArea, string> = {
  commercial: "Comercial",
  relationship: "Relacionamento B2B",
  public: "Atendimento Geral / Visitantes",
};

export const DEFAULT_WEEKLY_HOURS: WeeklyHoursMap = {
  "0": { enabled: false, start: "09:00", end: "18:00", breaks: [] },
  "1": { enabled: true, start: "09:00", end: "18:00", breaks: [{ start: "12:00", end: "13:00" }] },
  "2": { enabled: true, start: "09:00", end: "18:00", breaks: [{ start: "12:00", end: "13:00" }] },
  "3": { enabled: true, start: "09:00", end: "18:00", breaks: [{ start: "12:00", end: "13:00" }] },
  "4": { enabled: true, start: "09:00", end: "18:00", breaks: [{ start: "12:00", end: "13:00" }] },
  "5": { enabled: true, start: "09:00", end: "18:00", breaks: [{ start: "12:00", end: "13:00" }] },
  "6": { enabled: false, start: "09:00", end: "13:00", breaks: [] },
};

export function cloneDefaultWeeklyHours(): WeeklyHoursMap {
  return Object.fromEntries(
    Object.entries(DEFAULT_WEEKLY_HOURS).map(([k, v]) => [
      k,
      { ...v, breaks: v.breaks.map((b) => ({ ...b })) },
    ]),
  );
}

export function normalizeWeeklyHours(raw: unknown): WeeklyHoursMap {
  const base = cloneDefaultWeeklyHours();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  for (const key of ["0", "1", "2", "3", "4", "5", "6"]) {
    const entry = obj[key] as Partial<DaySchedule> | undefined;
    if (!entry || typeof entry !== "object") continue;
    const breaks = Array.isArray(entry.breaks)
      ? entry.breaks
          .filter(
            (b): b is DayBreak =>
              Boolean(b && typeof b === "object" && typeof b.start === "string" && typeof b.end === "string"),
          )
          .map((b) => ({ start: b.start.trim(), end: b.end.trim() }))
          .slice(0, 3)
      : base[key].breaks;
    base[key] = {
      enabled: typeof entry.enabled === "boolean" ? entry.enabled : base[key].enabled,
      start: typeof entry.start === "string" && /^\d{1,2}:\d{2}$/.test(entry.start) ? entry.start : base[key].start,
      end: typeof entry.end === "string" && /^\d{1,2}:\d{2}$/.test(entry.end) ? entry.end : base[key].end,
      breaks,
    };
  }
  return base;
}

export const CALENDAR_CSV_TEMPLATE = [
  "data,inicio,fim,titulo,tipo,observacoes",
  "20/12/2026,09:00,10:00,Reunião interna de alinhamento,ocupado,Equipe comercial",
  "20/12/2026,14:00,15:30,Visita técnica externa,ocupado,Fora do escritório",
  "21/12/2026,10:00,12:00,Plantão extra de atendimento,disponivel,Horário extra liberado",
].join("\n");
