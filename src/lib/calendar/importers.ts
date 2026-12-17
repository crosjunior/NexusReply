import { createHash } from "node:crypto";
import { parseCsv } from "../crm/import";
import { zonedTimeToUtc } from "./slots";
import type { CalendarBlockKind, CalendarBlockSource } from "./schedule-config";

export interface ImportedCalendarEntry {
  title: string;
  notes: string | null;
  start_time: string; // ISO 8601 UTC
  end_time: string; // ISO 8601 UTC
  all_day: boolean;
  kind: CalendarBlockKind;
  source: CalendarBlockSource;
  external_uid: string;
}

export interface CalendarImportResult {
  source: CalendarBlockSource;
  entries: ImportedCalendarEntry[];
  warnings: string[];
}

const WINDOWS_TZ_MAP: Record<string, string> = {
  "e. south america standard time": "America/Sao_Paulo",
  "sao paulo": "America/Sao_Paulo",
  "america/sao_paulo": "America/Sao_Paulo",
  "utc": "UTC",
  "gmt": "UTC",
};

function resolveIanaTz(rawTz: string | undefined, fallbackTz: string): string {
  if (!rawTz) return fallbackTz;
  const clean = rawTz.replace(/^["']|["']$/g, "").trim();
  const mapped = WINDOWS_TZ_MAP[clean.toLowerCase()];
  if (mapped) return mapped;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: clean });
    return clean;
  } catch {
    return fallbackTz;
  }
}

function makeUid(prefix: string, parts: string[]): string {
  const hash = createHash("sha1").update(parts.join("|")).digest("hex").slice(0, 16);
  return `${prefix}:${hash}`;
}

function unescapeIcsText(raw: string): string {
  return raw
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

function parseIcsDateTime(
  value: string,
  params: string,
  fallbackTz: string,
): { date: Date; allDay: boolean } | null {
  const clean = value.trim();
  const tzMatch = params.match(/TZID=([^;:]+)/i);
  const tz = resolveIanaTz(tzMatch?.[1], fallbackTz);

  // YYYYMMDD (all-day)
  const dateOnly = clean.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    return {
      date: zonedTimeToUtc(Number(y), Number(m), Number(d), 0, 0, tz),
      allDay: true,
    };
  }

  // YYYYMMDDTHHMMSS(Z?)
  const dtMatch = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i);
  if (!dtMatch) return null;
  const [, y, m, d, hh, mm, ss = "00", z] = dtMatch;
  if (z) {
    return {
      date: new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss))),
      allDay: false,
    };
  }
  return {
    date: zonedTimeToUtc(Number(y), Number(m), Number(d), Number(hh), Number(mm), tz),
    allDay: false,
  };
}

function parseIcsDurationMs(raw: string): number | null {
  const m = raw.trim().match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) return null;
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0);
  const mins = Number(m[3] || 0);
  const secs = Number(m[4] || 0);
  const total = (((days * 24 + hours) * 60 + mins) * 60 + secs) * 1000;
  return total > 0 ? total : null;
}

/**
 * Parser RFC 5545 para arquivos .ics exportados do Google Agenda ou Outlook.
 */
export function parseIcsCalendar(
  icsText: string,
  opts?: { timezone?: string; defaultKind?: CalendarBlockKind; defaultDurationMinutes?: number },
): CalendarImportResult {
  const tz = opts?.timezone || "America/Sao_Paulo";
  const defaultKind: CalendarBlockKind = opts?.defaultKind ?? "busy";
  const defaultDurationMs = (opts?.defaultDurationMinutes ?? 60) * 60_000;

  // Unfold RFC 5545 folded lines
  const unfolded = icsText.replace(/^\uFEFF/, "").replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  const entries: ImportedCalendarEntry[] = [];
  const warnings: string[] = [];

  let inEvent = false;
  let props: Record<string, { value: string; params: string }> = {};

  const flushEvent = () => {
    const status = (props.STATUS?.value ?? "").toUpperCase();
    if (status === "CANCELLED") return;

    const transp = (props.TRANSP?.value ?? "").toUpperCase();
    if (transp === "TRANSPARENT" && defaultKind === "busy") {
      return; // evento marcado como "Livre" no Google/Outlook não bloqueia agenda
    }

    const startProp = props.DTSTART;
    if (!startProp) {
      warnings.push("Evento sem DTSTART ignorado.");
      return;
    }
    const parsedStart = parseIcsDateTime(startProp.value, startProp.params, tz);
    if (!parsedStart || Number.isNaN(parsedStart.date.getTime())) {
      warnings.push(`Data inicial inválida no .ics: ${startProp.value}`);
      return;
    }

    let endDate: Date;
    if (props.DTEND) {
      const parsedEnd = parseIcsDateTime(props.DTEND.value, props.DTEND.params, tz);
      endDate = parsedEnd && parsedEnd.date.getTime() > parsedStart.date.getTime()
        ? parsedEnd.date
        : new Date(parsedStart.date.getTime() + (parsedStart.allDay ? 86_400_000 : defaultDurationMs));
    } else if (props.DURATION) {
      const durMs = parseIcsDurationMs(props.DURATION.value) ?? defaultDurationMs;
      endDate = new Date(parsedStart.date.getTime() + durMs);
    } else {
      endDate = new Date(parsedStart.date.getTime() + (parsedStart.allDay ? 86_400_000 : defaultDurationMs));
    }

    const title = unescapeIcsText(props.SUMMARY?.value || "Compromisso importado (.ics)").slice(0, 140);
    const notes = props.DESCRIPTION?.value ? unescapeIcsText(props.DESCRIPTION.value).slice(0, 500) : null;
    const rawUid = props.UID?.value?.trim();
    const externalUid = rawUid
      ? `ics:${rawUid.slice(0, 120)}:${parsedStart.date.toISOString()}`
      : makeUid("ics", [title, parsedStart.date.toISOString(), endDate.toISOString()]);

    entries.push({
      title,
      notes,
      start_time: parsedStart.date.toISOString(),
      end_time: endDate.toISOString(),
      all_day: parsedStart.allDay,
      kind: defaultKind,
      source: "ics_import",
      external_uid: externalUid,
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.toUpperCase() === "BEGIN:VEVENT") {
      inEvent = true;
      props = {};
      continue;
    }
    if (line.toUpperCase() === "END:VEVENT") {
      if (inEvent) flushEvent();
      inEvent = false;
      props = {};
      continue;
    }
    if (!inEvent) continue;
    const colonIdx = line.indexOf(":");
    if (colonIdx <= 0) continue;
    const left = line.slice(0, colonIdx);
    const value = line.slice(colonIdx + 1);
    const semiIdx = left.indexOf(";");
    const propName = (semiIdx >= 0 ? left.slice(0, semiIdx) : left).toUpperCase();
    const params = semiIdx >= 0 ? left.slice(semiIdx + 1) : "";
    props[propName] = { value, params };
  }

  return { source: "ics_import", entries, warnings };
}

function normHeader(h: unknown): string {
  return String(h ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function parseDateParts(raw: unknown): { y: number; m: number; d: number; hh?: number; mm?: number } | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return {
      y: raw.getUTCFullYear(),
      m: raw.getUTCMonth() + 1,
      d: raw.getUTCDate(),
      hh: raw.getUTCHours(),
      mm: raw.getUTCMinutes(),
    };
  }
  const s = String(raw ?? "").trim();
  if (!s) return null;

  // DD/MM/YYYY [HH:MM]
  const br = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?:[\sT]+(\d{1,2})[:h](\d{2}))?/i);
  if (br) {
    let year = Number(br[3]);
    if (year < 100) year += 2000;
    return {
      y: year,
      m: Number(br[2]),
      d: Number(br[1]),
      hh: br[4] !== undefined ? Number(br[4]) : undefined,
      mm: br[5] !== undefined ? Number(br[5]) : undefined,
    };
  }

  // YYYY-MM-DD [HH:MM]
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[\sT]+(\d{1,2}):(\d{2}))?/);
  if (iso) {
    return {
      y: Number(iso[1]),
      m: Number(iso[2]),
      d: Number(iso[3]),
      hh: iso[4] !== undefined ? Number(iso[4]) : undefined,
      mm: iso[5] !== undefined ? Number(iso[5]) : undefined,
    };
  }

  return null;
}

function parseTimeParts(raw: unknown): { hh: number; mm: number } | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return { hh: raw.getUTCHours(), mm: raw.getUTCMinutes() };
  }
  if (typeof raw === "number" && raw >= 0 && raw < 1) {
    const totalMin = Math.round(raw * 24 * 60);
    return { hh: Math.floor(totalMin / 60) % 24, mm: totalMin % 60 };
  }
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const m = s.match(/(\d{1,2})(?:[:h](\d{2}))?(?::\d{2})?/i);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2] ?? "0");
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return { hh, mm };
}

function classifyKind(raw: unknown, fallback: CalendarBlockKind): CalendarBlockKind {
  const s = normHeader(raw);
  if (!s) return fallback;
  if (/(livre|disponiv|abert|available|free|vaga|plantao)/.test(s)) return "available";
  if (/(ocupad|bloque|busy|reuniao|compromisso|indisponiv|ferias|folga)/.test(s)) return "busy";
  return fallback;
}

/**
 * Converte linhas tabulares (CSV ou XLSX) em entradas de agenda padronizadas.
 */
export function parseSpreadsheetCalendarRows(
  rawRows: unknown[][],
  opts: {
    source: "xlsx_import" | "csv_import";
    timezone?: string;
    defaultKind?: CalendarBlockKind;
    defaultDurationMinutes?: number;
  },
): CalendarImportResult {
  const tz = opts.timezone || "America/Sao_Paulo";
  const defaultKind: CalendarBlockKind = opts.defaultKind ?? "busy";
  const defaultDurationMs = (opts.defaultDurationMinutes ?? 60) * 60_000;
  const entries: ImportedCalendarEntry[] = [];
  const warnings: string[] = [];

  if (!rawRows || rawRows.length < 2) {
    return { source: opts.source, entries: [], warnings: ["Planilha vazia ou sem linhas de dados."] };
  }

  const headers = rawRows[0].map(normHeader);
  const findCol = (patterns: RegExp[]) => headers.findIndex((h) => patterns.some((p) => p.test(h)));

  const colDate = findCol([/^data$/, /^date$/, /^dia$/, /data_inicio/, /start_date/]);
  const colStart = findCol([/^inicio$/, /^hora_inicio$/, /^start$/, /^start_time$/, /^horario$/, /^de$/, /inicio/]);
  const colEnd = findCol([/^fim$/, /^termino$/, /^hora_fim$/, /^end$/, /^end_time$/, /^ate$/, /fim|termino/]);
  const colTitle = findCol([/^titulo$/, /^evento$/, /^assunto$/, /^descricao$/, /^summary$/, /^subject$/, /^title$/, /^nome$/]);
  const colKind = findCol([/^tipo$/, /^status$/, /^kind$/, /disponib/]);
  const colNotes = findCol([/^observacoes$/, /^observacao$/, /^notas$/, /^notes$/, /^detalhes$/]);

  if (colDate < 0 && colStart < 0) {
    return {
      source: opts.source,
      entries: [],
      warnings: [
        "Não encontramos colunas de data/horário. Use cabeçalhos como: data, inicio, fim, titulo, tipo, observacoes.",
      ],
    };
  }

  for (let i = 1; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!Array.isArray(row) || row.every((c) => c === null || c === undefined || String(c).trim() === "")) {
      continue;
    }

    const rawDate = colDate >= 0 ? row[colDate] : row[colStart];
    const dParts = parseDateParts(rawDate);
    if (!dParts) {
      warnings.push(`Linha ${i + 1}: data inválida ("${String(rawDate ?? "")}").`);
      continue;
    }

    const startTimeCell = colStart >= 0 && colStart !== colDate ? row[colStart] : null;
    const endTimeCell = colEnd >= 0 ? row[colEnd] : null;

    const startHm = startTimeCell !== null && startTimeCell !== undefined && String(startTimeCell).trim() !== ""
      ? parseTimeParts(startTimeCell)
      : dParts.hh !== undefined
        ? { hh: dParts.hh, mm: dParts.mm ?? 0 }
        : null;

    let startDate: Date;
    let endDate: Date;
    let allDay = false;

    if (!startHm) {
      // Dia inteiro
      startDate = zonedTimeToUtc(dParts.y, dParts.m, dParts.d, 0, 0, tz);
      endDate = zonedTimeToUtc(dParts.y, dParts.m, dParts.d, 23, 59, tz);
      allDay = true;
    } else {
      startDate = zonedTimeToUtc(dParts.y, dParts.m, dParts.d, startHm.hh, startHm.mm, tz);
      const endDateFull = endTimeCell ? parseDateParts(endTimeCell) : null;
      const endHm = endTimeCell ? parseTimeParts(endTimeCell) : null;

      if (endDateFull && endDateFull.hh !== undefined) {
        endDate = zonedTimeToUtc(endDateFull.y, endDateFull.m, endDateFull.d, endDateFull.hh, endDateFull.mm ?? 0, tz);
      } else if (endHm) {
        endDate = zonedTimeToUtc(dParts.y, dParts.m, dParts.d, endHm.hh, endHm.mm, tz);
      } else {
        endDate = new Date(startDate.getTime() + defaultDurationMs);
      }

      if (endDate.getTime() <= startDate.getTime()) {
        endDate = new Date(startDate.getTime() + defaultDurationMs);
      }
    }

    const kind = colKind >= 0 ? classifyKind(row[colKind], defaultKind) : defaultKind;
    const rawTitle = colTitle >= 0 ? String(row[colTitle] ?? "").trim() : "";
    const title = (
      rawTitle || (kind === "available" ? "Horário disponível importado" : "Bloqueio importado")
    ).slice(0, 140);
    const notes = colNotes >= 0 && String(row[colNotes] ?? "").trim()
      ? String(row[colNotes]).trim().slice(0, 500)
      : null;

    const externalUid = makeUid(opts.source === "xlsx_import" ? "xlsx" : "csv", [
      title,
      kind,
      startDate.toISOString(),
      endDate.toISOString(),
    ]);

    entries.push({
      title,
      notes,
      start_time: startDate.toISOString(),
      end_time: endDate.toISOString(),
      all_day: allDay,
      kind,
      source: opts.source,
      external_uid: externalUid,
    });
  }

  return { source: opts.source, entries, warnings };
}

/**
 * Ponto único para importar arquivos .ics (Google/Outlook), .xlsx (Excel) ou .csv.
 */
export async function parseCalendarImportFile(
  buffer: Buffer,
  fileName: string,
  opts?: { timezone?: string; defaultKind?: CalendarBlockKind; defaultDurationMinutes?: number },
): Promise<CalendarImportResult> {
  const lower = fileName.trim().toLowerCase();

  if (lower.endsWith(".ics") || lower.endsWith(".ical")) {
    return parseIcsCalendar(buffer.toString("utf8"), opts);
  }

  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    const parsed = parseCsv(buffer.toString("utf8"));
    const rows: unknown[][] = [];
    if (parsed.headers.length > 0) rows.push(parsed.headers);
    for (const r of parsed.rows) rows.push(r);
    return parseSpreadsheetCalendarRows(rows, { ...opts, source: "csv_import" });
  }

  if (lower.endsWith(".xlsx")) {
    const mod = await import("read-excel-file/node");
    const readXlsxFile = mod.default;
    const sheets = await readXlsxFile(buffer);
    const allEntries: ImportedCalendarEntry[] = [];
    const allWarnings: string[] = [];

    for (const sheet of sheets) {
      const res = parseSpreadsheetCalendarRows(sheet.data as unknown[][], {
        ...opts,
        source: "xlsx_import",
      });
      allEntries.push(...res.entries);
      if (sheets.length > 1 && res.warnings.length > 0) {
        allWarnings.push(...res.warnings.map((w) => `[${sheet.sheet}] ${w}`));
      } else {
        allWarnings.push(...res.warnings);
      }
    }

    return { source: "xlsx_import", entries: allEntries, warnings: allWarnings };
  }

  return {
    source: "csv_import",
    entries: [],
    warnings: ["Formato não suportado. Envie um arquivo .ics (Google/Outlook), .xlsx (Excel) ou .csv."],
  };
}
