"use client";

import { useMemo, useState } from "react";
import {
  CalendarPlus,
  Download,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { fetchNationalHolidaysAction } from "@/app/app/company/actions";
import type { HolidayEntry } from "@/lib/crm/sla";
import { Field } from "@/components/ui/Modal";

const WEEK_DAYS = [
  { n: 1, label: "Seg" },
  { n: 2, label: "Ter" },
  { n: 3, label: "Qua" },
  { n: 4, label: "Qui" },
  { n: 5, label: "Sex" },
  { n: 6, label: "Sáb" },
  { n: 0, label: "Dom" },
];

const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatDateBr(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getWeekdayLabel(iso: string): string {
  if (!ISO_DATE_RE.test(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAY_SHORT[dt.getUTCDay()] ?? "";
}

function mergeInitialHolidays(
  dates: string[] | undefined,
  details: HolidayEntry[] | undefined,
): HolidayEntry[] {
  const map = new Map<string, HolidayEntry>();
  for (const d of details ?? []) {
    const clean = String(d?.date ?? "").trim();
    if (!ISO_DATE_RE.test(clean)) continue;
    map.set(clean, {
      date: clean,
      name: d.name ? String(d.name).trim() : undefined,
      type: d.type ? String(d.type).trim() : undefined,
    });
  }
  for (const raw of dates ?? []) {
    const clean = String(raw ?? "").trim();
    if (!ISO_DATE_RE.test(clean)) continue;
    if (!map.has(clean)) {
      map.set(clean, { date: clean, type: "custom" });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}

function typeBadgeLabel(type?: string): { label: string; className: string } {
  if (type === "national") {
    return { label: "Nacional", className: "bg-blue-50 text-blue-700 border-blue-200" };
  }
  return { label: "Manual", className: "bg-zinc-100 text-zinc-600 border-zinc-200" };
}

export function BusinessHoursHolidaysCard({
  initialDays,
  initialStart,
  initialEnd,
  initialHolidays,
  initialHolidayDetails,
  canEdit,
  pending,
  onSave,
}: {
  initialDays: number[];
  initialStart: string;
  initialEnd: string;
  initialHolidays?: string[];
  initialHolidayDetails?: HolidayEntry[];
  canEdit: boolean;
  pending: boolean;
  onSave: (payload: {
    days: number[];
    start: string;
    end: string;
    holidays: string[];
    holiday_details: HolidayEntry[];
  }) => void;
}) {
  const currentYear = new Date().getFullYear();
  const yearOptions = useMemo(() => {
    const years: number[] = [];
    for (let y = currentYear - 1; y <= currentYear + 5; y++) {
      years.push(y);
    }
    return years;
  }, [currentYear]);

  const [days, setDays] = useState<number[]>(initialDays.length ? initialDays : [1, 2, 3, 4, 5]);
  const [bhStart, setBhStart] = useState(initialStart || "09:00");
  const [bhEnd, setBhEnd] = useState(initialEnd || "18:00");
  const [holidays, setHolidays] = useState<HolidayEntry[]>(() =>
    mergeInitialHolidays(initialHolidays, initialHolidayDetails),
  );

  // Cadastro manual
  const [manualDate, setManualDate] = useState("");
  const [manualName, setManualName] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);

  // Busca de feriados nacionais
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [previewSource, setPreviewSource] = useState<string | null>(null);
  const [previewYear, setPreviewYear] = useState<number | null>(null);
  const [originalPreview, setOriginalPreview] = useState<HolidayEntry[] | null>(null);
  const [previewHolidays, setPreviewHolidays] = useState<HolidayEntry[] | null>(null);

  const savedDatesSet = useMemo(() => new Set(holidays.map((h) => h.date)), [holidays]);

  function handleAddManual() {
    setManualError(null);
    const cleanDate = manualDate.trim();
    if (!ISO_DATE_RE.test(cleanDate)) {
      setManualError("Selecione uma data válida.");
      return;
    }
    const cleanName = manualName.trim() || "Feriado personalizado";
    setHolidays((prev) => {
      const next = prev.filter((h) => h.date !== cleanDate);
      next.push({ date: cleanDate, name: cleanName, type: "custom" });
      return next.sort((a, b) => a.date.localeCompare(b.date));
    });
    setManualDate("");
    setManualName("");
  }

  function handleRemoveHoliday(date: string) {
    setHolidays((prev) => prev.filter((h) => h.date !== date));
  }

  async function handleFetchNationalHolidays() {
    setFetchError(null);
    setFetching(true);
    try {
      const res = await fetchNationalHolidaysAction(selectedYear);
      if (!res.ok) {
        setFetchError(res.error ?? "Erro ao buscar feriados nacionais.");
        setPreviewHolidays(null);
        setOriginalPreview(null);
        return;
      }
      const list = (res.data?.holidays ?? []).map((h) => ({
        date: h.date,
        name: h.name,
        type: h.type || "national",
      }));
      setPreviewSource(res.data?.source ?? "BrasilAPI");
      setPreviewYear(res.data?.year ?? selectedYear);
      setOriginalPreview(list);
      setPreviewHolidays(list);
    } catch {
      setFetchError("Não foi possível buscar os feriados nacionais agora.");
    } finally {
      setFetching(false);
    }
  }

  function handleRemoveFromPreview(date: string) {
    setPreviewHolidays((prev) => (prev ? prev.filter((h) => h.date !== date) : null));
  }

  function handleRestorePreview() {
    if (originalPreview) {
      setPreviewHolidays([...originalPreview]);
    }
  }

  function handleCancelPreview() {
    setPreviewHolidays(null);
    setOriginalPreview(null);
    setPreviewSource(null);
    setPreviewYear(null);
    setFetchError(null);
  }

  function mergeWithPreview(entries: HolidayEntry[]): HolidayEntry[] {
    const map = new Map<string, HolidayEntry>();
    for (const h of holidays) map.set(h.date, h);
    for (const p of entries) map.set(p.date, p);
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }

  function handleApplyPreview(andSave: boolean) {
    if (!previewHolidays || previewHolidays.length === 0) return;
    const merged = mergeWithPreview(previewHolidays);
    setHolidays(merged);
    handleCancelPreview();
    if (andSave) {
      onSave({
        days,
        start: bhStart,
        end: bhEnd,
        holidays: merged.map((h) => h.date),
        holiday_details: merged,
      });
    }
  }

  return (
    <div className="card space-y-5 p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-zinc-900">Expediente e Feriados (cálculo de SLA)</h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Configure os dias úteis, horário comercial e feriados desconsiderados no cálculo de SLA.
          </p>
        </div>
      </div>

      {/* Dias da semana */}
      <div className="flex flex-wrap gap-2">
        {WEEK_DAYS.map((d) => {
          const active = days.includes(d.n);
          return (
            <button
              key={d.n}
              type="button"
              disabled={!canEdit}
              onClick={() =>
                setDays((prev) => (active ? prev.filter((x) => x !== d.n) : [...prev, d.n].sort()))
              }
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                active ? "bg-brand-600 text-white" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
              }`}
            >
              {d.label}
            </button>
          );
        })}
      </div>

      {/* Horário */}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Início do expediente">
          <input
            type="time"
            className="input text-sm"
            value={bhStart}
            disabled={!canEdit}
            onChange={(e) => setBhStart(e.target.value)}
          />
        </Field>
        <Field label="Fim do expediente">
          <input
            type="time"
            className="input text-sm"
            value={bhEnd}
            disabled={!canEdit}
            onChange={(e) => setBhEnd(e.target.value)}
          />
        </Field>
      </div>

      {/* Cadastro manual de feriado */}
      {canEdit && (
        <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
            <CalendarPlus className="h-3.5 w-3.5 text-brand-600" />
            Cadastrar feriado manualmente
          </div>
          <div className="grid gap-2 sm:grid-cols-[150px_1fr_auto]">
            <input
              type="date"
              className="input text-xs"
              value={manualDate}
              onChange={(e) => {
                setManualDate(e.target.value);
                setManualError(null);
              }}
              aria-label="Data do feriado"
            />
            <input
              type="text"
              className="input text-xs"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="Nome do feriado (ex.: Aniversário da cidade)"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddManual();
                }
              }}
            />
            <button
              type="button"
              onClick={handleAddManual}
              className="btn-secondary whitespace-nowrap text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Adicionar
            </button>
          </div>
          {manualError && <p className="text-[11px] font-medium text-red-600">{manualError}</p>}
        </div>
      )}

      {/* Buscar feriados nacionais */}
      {canEdit && (
        <div className="space-y-3 rounded-xl border border-blue-200/80 bg-blue-50/40 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-950">
                <Download className="h-3.5 w-3.5 text-blue-600" />
                Buscar feriados nacionais
              </div>
              <p className="text-[11px] text-blue-800/80">
                Consulta oficial via BrasilAPI. Revise e remova os que não se aplicam antes de salvar.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              className="input w-28 text-xs font-medium"
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              aria-label="Selecionar ano"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={fetching}
              onClick={handleFetchNationalHolidays}
              className="btn-secondary border-blue-200 bg-white text-xs text-blue-800 hover:bg-blue-50"
            >
              {fetching ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando...
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" /> Buscar feriados de {selectedYear}
                </>
              )}
            </button>
          </div>

          {fetchError && <p className="text-[11px] font-medium text-red-600">{fetchError}</p>}

          {previewHolidays && (
            <div className="space-y-2.5 rounded-xl border border-blue-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-zinc-900">
                  {previewHolidays.length} feriado(s) selecionado(s) para {previewYear}
                  {previewSource && (
                    <span className="ml-1.5 font-normal text-zinc-500">(Fonte: {previewSource})</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {originalPreview && previewHolidays.length < originalPreview.length && (
                    <button
                      type="button"
                      onClick={handleRestorePreview}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" /> Restaurar todos
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCancelPreview}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-800"
                  >
                    <X className="h-3 w-3" /> Fechar
                  </button>
                </div>
              </div>

              {previewHolidays.length === 0 ? (
                <p className="py-3 text-center text-xs text-zinc-500">
                  Todos os feriados da pré-visualização foram removidos.
                </p>
              ) : (
                <ul className="max-h-56 divide-y divide-zinc-100 overflow-y-auto rounded-lg border border-zinc-200">
                  {previewHolidays.map((h) => {
                    const alreadySaved = savedDatesSet.has(h.date);
                    return (
                      <li
                        key={h.date}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-zinc-50"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-zinc-700">
                              {formatDateBr(h.date)}
                            </span>
                            <span className="text-[11px] text-zinc-400">
                              ({getWeekdayLabel(h.date)})
                            </span>
                            <span className="truncate font-medium text-zinc-900">{h.name}</span>
                            {alreadySaved && (
                              <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                                Já cadastrado
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveFromPreview(h.date)}
                          title={`Remover ${h.name}`}
                          className="shrink-0 rounded-md p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={previewHolidays.length === 0 || pending}
                  onClick={() => handleApplyPreview(false)}
                  className="btn-secondary text-xs"
                >
                  Adicionar à lista
                </button>
                <button
                  type="button"
                  disabled={previewHolidays.length === 0 || pending}
                  onClick={() => handleApplyPreview(true)}
                  className="btn-primary text-xs"
                >
                  <Save className="h-3.5 w-3.5" /> Adicionar e salvar agora
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Lista de feriados cadastrados */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-700">
            Feriados cadastrados ({holidays.length})
          </span>
          {canEdit && holidays.length > 0 && (
            <button
              type="button"
              onClick={() => setHolidays([])}
              className="text-[11px] font-medium text-red-600 hover:underline"
            >
              Limpar todos
            </button>
          )}
        </div>

        {holidays.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-200 px-3 py-4 text-center text-xs text-zinc-500">
            Nenhum feriado cadastrado. Adicione manualmente ou busque os feriados nacionais acima.
          </div>
        ) : (
          <ul className="max-h-60 divide-y divide-zinc-100 overflow-y-auto rounded-xl border border-zinc-200 bg-white">
            {holidays.map((h) => {
              const badge = typeBadgeLabel(h.type);
              return (
                <li
                  key={h.date}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-zinc-50"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-zinc-800">
                        {formatDateBr(h.date)}
                      </span>
                      <span className="text-[11px] text-zinc-400">({getWeekdayLabel(h.date)})</span>
                      <span className="truncate text-zinc-900">
                        {h.name || "Feriado"}
                      </span>
                      <span
                        className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => handleRemoveHoliday(h.date)}
                      title={`Remover ${h.date}`}
                      className="shrink-0 rounded-md p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {canEdit && (
        <button
          type="button"
          onClick={() =>
            onSave({
              days,
              start: bhStart,
              end: bhEnd,
              holidays: holidays.map((h) => h.date),
              holiday_details: holidays,
            })
          }
          disabled={pending}
          className="btn-primary text-xs"
        >
          <Save className="h-4 w-4" /> Salvar expediente
        </button>
      )}
    </div>
  );
}
