"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BellRing,
  Calendar as CalendarIcon,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  User,
  Users,
  Video,
  X,
} from "lucide-react";
import {
  commitCalendarImportAction,
  createCalendarBlockAction,
  createManualAppointmentAction,
  deleteCalendarBlockAction,
  loadCalendarWorkspaceAction,
  previewCalendarImportAction,
  saveCalendarScheduleAction,
  updateAppointmentStatusAction,
  type CalendarAppointmentView,
  type CalendarWorkspacePayload,
} from "@/app/app/calendar/actions";
import { disconnectCalendar, saveCalendarConnection } from "@/app/app/connections/actions";
import {
  CALENDAR_AREA_LABELS,
  CALENDAR_CSV_TEMPLATE,
  cloneDefaultWeeklyHours,
  WEEKDAY_META,
  type CalendarArea,
  type CalendarBlockKind,
  type CalendarBlockRow,
  type CalendarScopeType,
  type WeeklyHoursMap,
} from "@/lib/calendar/schedule-config";
import {
  APPOINTMENT_CANCEL_REASONS,
  getCancelReasonLabel,
} from "@/lib/calendar/cancel-reasons";
import type { CalendarImportResult } from "@/lib/calendar/importers";
import { Badge } from "@/components/ui/page";
import { Feedback } from "@/components/ui/Modal";
import { useConfirm } from "@/context/ConfirmContext";

type CalendarTab = "agenda" | "hours" | "integrations";

const SOURCE_LABELS: Record<string, { label: string; className: string }> = {
  agent: { label: "Agente IA", className: "bg-indigo-50 text-indigo-700" },
  manual: { label: "Agenda Interna", className: "bg-emerald-50 text-emerald-700" },
  ics_import: { label: "Importado .ics", className: "bg-sky-50 text-sky-700" },
  xlsx_import: { label: "Importado Excel", className: "bg-teal-50 text-teal-700" },
  csv_import: { label: "Importado CSV", className: "bg-amber-50 text-amber-800" },
};

function formatDateBr(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function formatTimeBr(iso: string) {
  return new Date(iso).toLocaleTimeString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toDayKeyBr(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export function NativeCalendarWorkspace({
  initialData,
  initialTab = "agenda",
}: {
  initialData: CalendarWorkspacePayload;
  initialTab?: CalendarTab;
}) {
  const confirmDialog = useConfirm();
  const [data, setData] = useState<CalendarWorkspacePayload>(initialData);
  const [tab, setTab] = useState<CalendarTab>(initialTab);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  // Escopo ativo (Setor Geral vs Por Usuário)
  const [scopeType, setScopeType] = useState<CalendarScopeType>(initialData.isAdmin ? "sector" : "user");
  const [selectedArea, setSelectedArea] = useState<CalendarArea>("commercial");
  const [selectedUserId, setSelectedUserId] = useState<string>(initialData.currentUserId);
  const [showCancelled, setShowCancelled] = useState(false);
  const [cancelReasonFilter, setCancelReasonFilter] = useState<string>("all");

  // Modais
  const [apptModalOpen, setApptModalOpen] = useState(false);
  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<CalendarAppointmentView | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelNotes, setCancelNotes] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Form: Novo agendamento manual
  const [apptTitle, setApptTitle] = useState("Reunião Comercial");
  const [apptDate, setApptDate] = useState(() => toDayKeyBr(new Date(Date.now() + 86_400_000).toISOString()));
  const [apptTime, setApptTime] = useState("10:00");
  const [apptDuration, setApptDuration] = useState(30);
  const [apptContactId, setApptContactId] = useState("");
  const [apptEmail, setApptEmail] = useState("");
  const [apptNotes, setApptNotes] = useState("");
  const [apptCheckConflict, setApptCheckConflict] = useState(true);

  // Form: Novo bloqueio / horário extra
  const [blockKind, setBlockKind] = useState<CalendarBlockKind>("busy");
  const [blockTitle, setBlockTitle] = useState("Bloqueio interno");
  const [blockDate, setBlockDate] = useState(() => toDayKeyBr(new Date(Date.now() + 86_400_000).toISOString()));
  const [blockStartTime, setBlockStartTime] = useState("14:00");
  const [blockEndTime, setBlockEndTime] = useState("15:00");
  const [blockNotes, setBlockNotes] = useState("");

  // Form: Grade de horários de atendimento
  const [schedLabel, setSchedLabel] = useState("Agenda Comercial");
  const [schedDuration, setSchedDuration] = useState(30);
  const [schedBuffer, setSchedBuffer] = useState(15);
  const [schedMinNotice, setSchedMinNotice] = useState(2);
  const [schedMaxDays, setSchedMaxDays] = useState(14);
  const [schedRoomUrl, setSchedRoomUrl] = useState("");
  const [weeklyHours, setWeeklyHours] = useState<WeeklyHoursMap>(cloneDefaultWeeklyHours());

  // Importação (.ics / .xlsx / .csv)
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importDefaultKind, setImportDefaultKind] = useState<CalendarBlockKind>("busy");
  const [importPreview, setImportPreview] = useState<CalendarImportResult | null>(null);

  const canEditCurrentScope =
    data.isAdmin || (scopeType === "user" && selectedUserId === data.currentUserId);

  const selectedMemberName = useMemo(() => {
    const found = data.members.find((m) => m.user_id === selectedUserId);
    return found ? found.name : "Minha Agenda";
  }, [data.members, selectedUserId]);

  // Sincroniza formulário de horários quando muda o escopo selecionado
  useEffect(() => {
    const match =
      scopeType === "user"
        ? data.schedules.find((s) => s.scope_type === "user" && s.user_id === selectedUserId)
        : data.schedules.find((s) => s.scope_type === "sector" && s.area === selectedArea);

    if (match) {
      setSchedLabel(match.label);
      setSchedDuration(match.slot_duration_minutes);
      setSchedBuffer(match.buffer_minutes);
      setSchedMinNotice(match.min_notice_hours);
      setSchedMaxDays(match.max_days_ahead);
      setSchedRoomUrl(match.default_meeting_url ?? "");
      setWeeklyHours(match.weekly_hours);
    } else {
      setSchedLabel(
        scopeType === "user"
          ? `Agenda de ${selectedMemberName}`
          : `Agenda Geral — ${CALENDAR_AREA_LABELS[selectedArea]}`,
      );
      setSchedDuration(30);
      setSchedBuffer(15);
      setSchedMinNotice(2);
      setSchedMaxDays(14);
      setSchedRoomUrl("");
      setWeeklyHours(cloneDefaultWeeklyHours());
    }
  }, [data.schedules, scopeType, selectedArea, selectedUserId, selectedMemberName]);

  function reloadWorkspace(nextScope?: { area?: CalendarArea; userId?: string | null }) {
    startTransition(async () => {
      const res = await loadCalendarWorkspaceAction({
        previewArea: nextScope?.area ?? selectedArea,
        previewUserId:
          nextScope !== undefined
            ? nextScope.userId
            : scopeType === "user"
              ? selectedUserId
              : null,
      });
      if (res.ok && res.data) {
        setData(res.data);
      }
    });
  }

  // Itens filtrados pelo escopo selecionado
  const visibleAppointments = useMemo(() => {
    return data.appointments.filter((a) => {
      if (!showCancelled && a.status === "cancelled") return false;
      if (showCancelled && cancelReasonFilter !== "all") {
        if (a.status !== "cancelled") return false;
        if ((a.cancel_reason ?? "") !== cancelReasonFilter) return false;
      }
      if (scopeType === "user") {
        return a.user_id === selectedUserId || a.user_id === null;
      }
      return (a.area ?? "commercial") === selectedArea;
    });
  }, [data.appointments, scopeType, selectedArea, selectedUserId, showCancelled, cancelReasonFilter]);

  const visibleBlocks = useMemo(() => {
    return data.blocks.filter((b) => {
      if (scopeType === "user") {
        return b.user_id === selectedUserId || (b.scope_type === "sector" && b.area === selectedArea);
      }
      return b.scope_type === "sector" && b.area === selectedArea;
    });
  }, [data.blocks, scopeType, selectedArea, selectedUserId]);

  // Timeline unificada agrupada por dia
  const groupedDays = useMemo(() => {
    type TimelineItem =
      | { kind: "appointment"; sortMs: number; dayKey: string; item: CalendarAppointmentView }
      | { kind: "block"; sortMs: number; dayKey: string; item: CalendarBlockRow };

    const items: TimelineItem[] = [
      ...visibleAppointments.map((a) => ({
        kind: "appointment" as const,
        sortMs: Date.parse(a.start_time),
        dayKey: toDayKeyBr(a.start_time),
        item: a,
      })),
      ...visibleBlocks.map((b) => ({
        kind: "block" as const,
        sortMs: Date.parse(b.start_time),
        dayKey: toDayKeyBr(b.start_time),
        item: b,
      })),
    ].sort((a, b) => a.sortMs - b.sortMs);

    const map = new Map<string, TimelineItem[]>();
    for (const it of items) {
      const arr = map.get(it.dayKey) ?? [];
      arr.push(it);
      map.set(it.dayKey, arr);
    }
    return Array.from(map.entries());
  }, [visibleAppointments, visibleBlocks]);

  function handleSaveSchedule(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await saveCalendarScheduleAction({
        scope_type: scopeType,
        area: selectedArea,
        user_id: scopeType === "user" ? selectedUserId : null,
        label: schedLabel,
        timezone: "America/Sao_Paulo",
        slot_duration_minutes: schedDuration,
        buffer_minutes: schedBuffer,
        min_notice_hours: schedMinNotice,
        max_days_ahead: schedMaxDays,
        default_meeting_url: schedRoomUrl || null,
        weekly_hours: weeklyHours,
        is_active: true,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setFeedback({ ok: true, text: `Grade de horários "${schedLabel}" salva! O agente IA já usa essa disponibilidade.` });
      reloadWorkspace();
    });
  }

  function handleCreateAppointment(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const startIso = `${apptDate}T${apptTime}:00-03:00`;
    startTransition(async () => {
      const res = await createManualAppointmentAction({
        title: apptTitle,
        start_time: startIso,
        duration_minutes: apptDuration,
        contact_id: apptContactId || null,
        attendee_email: apptEmail || null,
        area: selectedArea,
        user_id: scopeType === "user" ? selectedUserId : null,
        description: apptNotes || undefined,
        enforce_availability: apptCheckConflict,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setApptModalOpen(false);
      setApptNotes("");
      setFeedback({ ok: true, text: "Agendamento reservado na agenda interna." });
      reloadWorkspace();
    });
  }

  function handleCreateBlock(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const startIso = `${blockDate}T${blockStartTime}:00-03:00`;
    const endIso = `${blockDate}T${blockEndTime}:00-03:00`;
    startTransition(async () => {
      const res = await createCalendarBlockAction({
        scope_type: scopeType,
        area: selectedArea,
        user_id: scopeType === "user" ? selectedUserId : null,
        kind: blockKind,
        title: blockTitle,
        notes: blockNotes || undefined,
        start_time: startIso,
        end_time: endIso,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setBlockModalOpen(false);
      setBlockNotes("");
      setFeedback({
        ok: true,
        text: blockKind === "busy" ? "Horário bloqueado na agenda." : "Janela extra liberada na agenda.",
      });
      reloadWorkspace();
    });
  }

  function handleCancelAppointment(a: CalendarAppointmentView) {
    setCancelTarget(a);
    setCancelReason("");
    setCancelNotes("");
    setCancelError(null);
  }

  function handleConfirmCancelAppointment(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelTarget) return;
    if (!cancelReason) {
      setCancelError("Selecione um motivo de cancelamento.");
      return;
    }
    const trimmedNotes = cancelNotes.trim();
    if (trimmedNotes.length < 5) {
      setCancelError("Descreva a justificativa do cancelamento (mínimo 5 caracteres).");
      return;
    }
    setCancelError(null);
    const targetId = cancelTarget.id;
    startTransition(async () => {
      const res = await updateAppointmentStatusAction({
        appointmentId: targetId,
        action: "cancel",
        cancelReason,
        cancelNotes: trimmedNotes,
      });
      if (!res.ok) {
        setCancelError(res.error);
        return;
      }
      setCancelTarget(null);
      setCancelReason("");
      setCancelNotes("");
      setFeedback({ ok: true, text: "Agendamento cancelado com motivo registrado e horário liberado." });
      reloadWorkspace();
    });
  }

  async function handleDeleteBlock(b: CalendarBlockRow) {
    const ok = await confirmDialog({
      title: "Remover item da agenda",
      description: `Deseja remover "${b.title}" (${formatDateBr(b.start_time)})?`,
      confirmLabel: "Remover",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await deleteCalendarBlockAction(b.id);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setFeedback({ ok: true, text: "Bloqueio/evento removido da agenda." });
      reloadWorkspace();
    });
  }

  function handlePreviewImport(e: React.FormEvent) {
    e.preventDefault();
    if (!importFile) {
      setFeedback({ ok: false, text: "Selecione um arquivo .ics, .xlsx ou .csv primeiro." });
      return;
    }
    setFeedback(null);
    const fd = new FormData();
    fd.append("file", importFile);
    fd.append("default_kind", importDefaultKind);
    startTransition(async () => {
      const res = await previewCalendarImportAction(fd);
      if (!res.ok || !res.data) {
        setImportPreview(null);
        setFeedback({ ok: false, text: res.ok ? "Não foi possível ler o arquivo." : res.error });
        return;
      }
      setImportPreview(res.data);
      setFeedback({
        ok: true,
        text: `${res.data.entries.length} evento(s) identificados no arquivo. Revise a prévia e clique em Confirmar Importação.`,
      });
    });
  }

  function handleCommitImport() {
    if (!importPreview || importPreview.entries.length === 0) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await commitCalendarImportAction({
        scope_type: scopeType,
        area: selectedArea,
        user_id: scopeType === "user" ? selectedUserId : null,
        entries: importPreview.entries,
      });
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Falha ao gravar importação." : res.error });
        return;
      }
      setImportPreview(null);
      setImportFile(null);
      setFeedback({
        ok: true,
        text: `Importação concluída: ${res.data.imported} evento(s) adicionados (${res.data.skippedDuplicates} duplicado(s) ignorados). O agente já respeita essa disponibilidade.`,
      });
      reloadWorkspace();
    });
  }

  function downloadCsvTemplate() {
    const blob = new Blob(["\uFEFF" + CALENDAR_CSV_TEMPLATE], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "modelo-agenda-nexusreply.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function updateDaySchedule(dayKey: string, patch: Partial<WeeklyHoursMap[string]>) {
    setWeeklyHours((prev) => ({
      ...prev,
      [dayKey]: { ...prev[dayKey], ...patch },
    }));
  }

  return (
    <div className="space-y-6">
      {!data.schemaReady && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <p className="font-semibold flex items-center gap-1.5">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            Migration 0052 pendente no Supabase
          </p>
          <p className="mt-1 text-amber-800">
            Aplique <code className="rounded bg-amber-100 px-1 py-0.5">supabase/migrations/0052_appointment_reminders_and_native_calendar.sql</code>{" "}
            para habilitar a persistência de grades de atendimento, bloqueios internos e importações de arquivo (.ics/.xlsx/.csv).
          </p>
        </div>
      )}

      {/* Barra Superior: Seletor de Escopo (Setor Geral vs Usuário) + Atalho de Lembretes */}
      <div className="card flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-50 p-1">
            <button
              type="button"
              onClick={() => {
                setScopeType("sector");
                reloadWorkspace({ area: selectedArea, userId: null });
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                scopeType === "sector" ? "bg-navy-900 text-white shadow-2xs" : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Agenda Geral do Setor
            </button>
            <button
              type="button"
              onClick={() => {
                setScopeType("user");
                reloadWorkspace({ area: selectedArea, userId: selectedUserId });
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                scopeType === "user" ? "bg-navy-900 text-white shadow-2xs" : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              <User className="h-3.5 w-3.5" />
              Agenda por Usuário
            </button>
          </div>

          {scopeType === "sector" ? (
            <select
              value={selectedArea}
              onChange={(e) => {
                const area = e.target.value as CalendarArea;
                setSelectedArea(area);
                reloadWorkspace({ area, userId: null });
              }}
              className="input py-1.5 text-xs font-medium"
            >
              {(Object.keys(CALENDAR_AREA_LABELS) as CalendarArea[]).map((a) => (
                <option key={a} value={a}>
                  {CALENDAR_AREA_LABELS[a]}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={selectedUserId}
              disabled={!data.isAdmin}
              onChange={(e) => {
                setSelectedUserId(e.target.value);
                reloadWorkspace({ area: selectedArea, userId: e.target.value });
              }}
              className="input py-1.5 text-xs font-medium disabled:bg-zinc-50"
            >
              {data.members.length === 0 ? (
                <option value={data.currentUserId}>Minha Agenda</option>
              ) : (
                data.members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.name} {m.user_id === data.currentUserId ? "(Você)" : ""}
                  </option>
                ))
              )}
            </select>
          )}

          {!canEditCurrentScope && (
            <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] text-zinc-600">
              <Lock className="h-3 w-3" /> Somente leitura (apenas administradores editam o setor)
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/app/automations?tab=reminders"
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            <BellRing className={`h-3.5 w-3.5 ${data.reminderEnabled ? "text-emerald-600" : "text-zinc-400"}`} />
            <span>Lembretes: {data.reminderEnabled ? "Ativos" : "Pausados"}</span>
            <span className="text-brand-600">Configurar →</span>
          </Link>
          <button
            type="button"
            disabled={pending}
            onClick={() => reloadWorkspace()}
            className="btn-secondary py-1.5 text-xs"
            title="Atualizar agenda"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${pending ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Abas da Agenda */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-2xs">
        <button
          type="button"
          onClick={() => setTab("agenda")}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === "agenda" ? "bg-navy-900 text-white shadow-sm" : "text-zinc-600 hover:bg-zinc-100"
          }`}
        >
          <CalendarIcon className="h-4 w-4" />
          Agenda &amp; Compromissos
          <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${tab === "agenda" ? "bg-white/20 text-white" : "bg-zinc-100 text-zinc-600"}`}>
            {visibleAppointments.length + visibleBlocks.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setTab("hours")}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === "hours" ? "bg-navy-900 text-white shadow-sm" : "text-zinc-600 hover:bg-zinc-100"
          }`}
        >
          <Clock className="h-4 w-4" />
          Horários de Atendimento
        </button>

        <button
          type="button"
          onClick={() => setTab("integrations")}
          className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === "integrations" ? "bg-navy-900 text-white shadow-sm" : "text-zinc-600 hover:bg-zinc-100"
          }`}
        >
          <Upload className="h-4 w-4" />
          Google / Outlook &amp; Importação (.ics / Excel / CSV)
        </button>
      </div>

      <Feedback message={feedback} onClose={() => setFeedback(null)} />

      {/* ABA 1: AGENDA & COMPROMISSOS */}
      {tab === "agenda" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <h2 className="text-sm font-bold text-zinc-900">
                  {scopeType === "user"
                    ? `Compromissos de ${selectedMemberName}`
                    : `Agenda Geral — ${CALENDAR_AREA_LABELS[selectedArea]}`}
                </h2>
                <label className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
                  <input
                    type="checkbox"
                    checked={showCancelled}
                    onChange={(e) => {
                      setShowCancelled(e.target.checked);
                      if (!e.target.checked) setCancelReasonFilter("all");
                    }}
                  />
                  Mostrar cancelados
                </label>
                {showCancelled && (
                  <select
                    value={cancelReasonFilter}
                    onChange={(e) => setCancelReasonFilter(e.target.value)}
                    aria-label="Filtrar por motivo de cancelamento"
                    className="input h-8 py-1 text-xs"
                  >
                    <option value="all">Todos os motivos</option>
                    {APPOINTMENT_CANCEL_REASONS.map((r) => (
                      <option key={r.key} value={r.key}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {canEditCurrentScope && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBlockKind("busy");
                      setBlockTitle("Bloqueio interno");
                      setBlockModalOpen(true);
                    }}
                    className="btn-secondary text-xs"
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    Bloquear / Liberar Horário
                  </button>
                  <button type="button" onClick={() => setApptModalOpen(true)} className="btn-primary text-xs">
                    <Plus className="h-3.5 w-3.5" />
                    Novo Agendamento
                  </button>
                </div>
              )}
            </div>

            {groupedDays.length === 0 ? (
              <div className="card p-8 text-center">
                <CalendarIcon className="mx-auto h-8 w-8 text-zinc-300" />
                <p className="mt-2 text-sm font-semibold text-zinc-800">Nenhum compromisso neste recorte</p>
                <p className="mt-1 text-xs text-zinc-500">
                  Adicione compromissos manualmente, importe sua agenda (.ics / Excel / CSV) ou conecte o Google/Outlook. Quando o agente confirmar uma reunião com um cliente, ela aparecerá reservada aqui automaticamente.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {groupedDays.map(([dayKey, entries]) => (
                  <div key={dayKey} className="card overflow-hidden">
                    <div className="border-b border-zinc-100 bg-zinc-50/80 px-4 py-2 text-xs font-bold uppercase tracking-wide text-zinc-600">
                      {formatDateBr(entries[0].item.start_time)}
                    </div>
                    <div className="divide-y divide-zinc-100">
                      {entries.map((entry) => {
                        if (entry.kind === "appointment") {
                          const a = entry.item;
                          const src = SOURCE_LABELS[a.source ?? "agent"] ?? SOURCE_LABELS.agent;
                          return (
                            <div key={`appt-${a.id}`} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-bold text-navy-900">
                                    {formatTimeBr(a.start_time)} – {formatTimeBr(a.end_time)}
                                  </span>
                                  <span className={`text-sm font-semibold ${a.status === "cancelled" ? "line-through text-zinc-400" : "text-zinc-900"}`}>
                                    {a.title}
                                  </span>
                                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${src.className}`}>
                                    {src.label}
                                  </span>
                                  {a.status === "cancelled" && <Badge color="error">Cancelado</Badge>}
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                                  {(a.contact_name || a.contact_phone) && (
                                    <span>Cliente: {a.contact_name || a.contact_phone}</span>
                                  )}
                                  {a.meeting_url && (
                                    <a
                                      href={a.meeting_url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline"
                                    >
                                      <Video className="h-3 w-3" /> Link da sala / convite
                                    </a>
                                  )}
                                </div>
                                {a.status === "cancelled" && (a.cancel_reason || a.cancel_notes) && (
                                  <div className="mt-1.5 rounded-lg border border-red-100 bg-red-50/70 px-2.5 py-1.5 text-xs text-red-900">
                                    <span className="font-semibold">
                                      Motivo: {getCancelReasonLabel(a.cancel_reason)}
                                    </span>
                                    {a.cancel_notes && (
                                      <span className="ml-1 text-red-800">— {a.cancel_notes}</span>
                                    )}
                                  </div>
                                )}
                              </div>
                              {canEditCurrentScope && a.status === "scheduled" && (
                                <button
                                  type="button"
                                  disabled={pending}
                                  onClick={() => void handleCancelAppointment(a)}
                                  className="btn-secondary shrink-0 px-2.5 py-1 text-xs text-red-600 hover:bg-red-50"
                                >
                                  Cancelar
                                </button>
                              )}
                            </div>
                          );
                        }

                        const b = entry.item;
                        const src = SOURCE_LABELS[b.source] ?? SOURCE_LABELS.manual;
                        return (
                          <div key={`block-${b.id}`} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between bg-zinc-50/40">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-bold text-zinc-700">
                                  {b.all_day ? "Dia inteiro" : `${formatTimeBr(b.start_time)} – ${formatTimeBr(b.end_time)}`}
                                </span>
                                <span className="text-sm font-medium text-zinc-800">{b.title}</span>
                                <Badge color={b.kind === "available" ? "success" : "warning"}>
                                  {b.kind === "available" ? "Horário Extra Livre" : "Ocupado / Bloqueio"}
                                </Badge>
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${src.className}`}>
                                  {src.label}
                                </span>
                              </div>
                              {b.notes && <p className="text-xs text-zinc-500">{b.notes}</p>}
                            </div>
                            {canEditCurrentScope && (
                              <button
                                type="button"
                                disabled={pending}
                                onClick={() => void handleDeleteBlock(b)}
                                className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                                title="Remover"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Coluna direita: Prévia em tempo real do que o Agente IA vai oferecer */}
          <div className="space-y-4">
            <div className="card space-y-3 p-5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-brand-600" />
                <h3 className="text-sm font-bold text-zinc-900">Próximos horários livres (Agente IA)</h3>
              </div>
              <p className="text-xs text-zinc-500 leading-relaxed">
                Estes são os horários reais calculados agora descontando compromissos internos, bloqueios, arquivos importados e Google/Outlook.
              </p>
              {data.nextSlots.length === 0 ? (
                <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                  Nenhum horário livre encontrado nos próximos dias com a grade atual. Verifique a aba <strong>Horários de Atendimento</strong>.
                </p>
              ) : (
                <ul className="space-y-2">
                  {data.nextSlots.map((slot) => (
                    <li
                      key={slot.start}
                      className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-emerald-950">{slot.label}</span>
                      <span className="text-[11px] text-emerald-700">Livre</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="card space-y-2 p-5 text-xs text-zinc-600">
              <h4 className="font-bold text-zinc-900">Como o Agente IA usa esta agenda</h4>
              <ul className="list-disc space-y-1.5 pl-4 leading-relaxed">
                <li>Antes de sugerir datas, consulta a grade de atendimento e desconta todos os compromissos e bloqueios.</li>
                <li>Quando o cliente confirma, revalida a disponibilidade em tempo real para evitar conflito simultâneo.</li>
                <li>Reserva automaticamente aqui na agenda interna (e sincroniza no Google/Outlook se conectado).</li>
                <li>Dispara lembretes conforme as regras configuradas em <strong>Automações → Lembretes</strong>.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: HORÁRIOS DE ATENDIMENTO */}
      {tab === "hours" && (
        <form onSubmit={handleSaveSchedule} className="card space-y-6 p-6">
          <div className="flex flex-col gap-2 border-b border-zinc-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-zinc-900">
                Grade de Atendimento —{" "}
                {scopeType === "user" ? selectedMemberName : CALENDAR_AREA_LABELS[selectedArea]}
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                {scopeType === "user"
                  ? "Horários individuais deste usuário (quando ativos, têm prioridade sobre a grade geral do setor)."
                  : "Horário padrão do setor quando nenhum usuário específico tiver grade própria."}
              </p>
            </div>
            {canEditCurrentScope && (
              <button type="submit" disabled={pending} className="btn-primary text-xs">
                <Save className="h-3.5 w-3.5" />
                {pending ? "Salvando..." : "Salvar horários de atendimento"}
              </button>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <label className="label text-xs">Nome desta agenda</label>
              <input
                type="text"
                required
                disabled={!canEditCurrentScope}
                value={schedLabel}
                onChange={(e) => setSchedLabel(e.target.value)}
                className="input mt-1 w-full text-xs"
              />
            </div>
            <div>
              <label className="label text-xs">Duração padrão (min)</label>
              <input
                type="number"
                min={15}
                max={240}
                step={5}
                disabled={!canEditCurrentScope}
                value={schedDuration}
                onChange={(e) => setSchedDuration(Math.max(15, Number(e.target.value) || 30))}
                className="input mt-1 w-full text-xs"
              />
            </div>
            <div>
              <label className="label text-xs">Intervalo entre reuniões (min)</label>
              <input
                type="number"
                min={0}
                max={120}
                step={5}
                disabled={!canEditCurrentScope}
                value={schedBuffer}
                onChange={(e) => setSchedBuffer(Math.max(0, Number(e.target.value) || 0))}
                className="input mt-1 w-full text-xs"
              />
            </div>
            <div>
              <label className="label text-xs">Antecedência mínima (h)</label>
              <input
                type="number"
                min={0}
                max={168}
                disabled={!canEditCurrentScope}
                value={schedMinNotice}
                onChange={(e) => setSchedMinNotice(Math.max(0, Number(e.target.value) || 0))}
                className="input mt-1 w-full text-xs"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="label text-xs">Horizonte máximo para agendar (dias)</label>
              <input
                type="number"
                min={1}
                max={90}
                disabled={!canEditCurrentScope}
                value={schedMaxDays}
                onChange={(e) => setSchedMaxDays(Math.max(1, Number(e.target.value) || 14))}
                className="input mt-1 w-full text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label text-xs">Link fixo da sala de vídeo (opcional — Meet, Teams ou Zoom)</label>
              <input
                type="url"
                disabled={!canEditCurrentScope}
                value={schedRoomUrl}
                onChange={(e) => setSchedRoomUrl(e.target.value)}
                placeholder="https://meet.google.com/abc-defg-hij"
                className="input mt-1 w-full text-xs"
              />
            </div>
          </div>

          {/* Dias da semana */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-zinc-900">Dias e horários disponíveis (com pausa/almoço opcional)</p>
            <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
              {WEEKDAY_META.map((day) => {
                const cfg = weeklyHours[day.key] ?? { enabled: false, start: "09:00", end: "18:00", breaks: [] };
                const firstBreak = cfg.breaks[0];
                return (
                  <div key={day.key} className="flex flex-wrap items-center gap-3 px-4 py-3 text-xs">
                    <label className="flex w-36 items-center gap-2 font-semibold text-zinc-800">
                      <input
                        type="checkbox"
                        disabled={!canEditCurrentScope}
                        checked={cfg.enabled}
                        onChange={(e) => updateDaySchedule(day.key, { enabled: e.target.checked })}
                      />
                      {day.label}
                    </label>

                    {cfg.enabled ? (
                      <>
                        <div className="flex items-center gap-1.5">
                          <span className="text-zinc-500">Das</span>
                          <input
                            type="time"
                            disabled={!canEditCurrentScope}
                            value={cfg.start}
                            onChange={(e) => updateDaySchedule(day.key, { start: e.target.value })}
                            className="input py-1 text-xs"
                          />
                          <span className="text-zinc-500">às</span>
                          <input
                            type="time"
                            disabled={!canEditCurrentScope}
                            value={cfg.end}
                            onChange={(e) => updateDaySchedule(day.key, { end: e.target.value })}
                            className="input py-1 text-xs"
                          />
                        </div>

                        <div className="flex items-center gap-1.5 pl-2 border-l border-zinc-200">
                          <label className="inline-flex items-center gap-1 text-zinc-500">
                            <input
                              type="checkbox"
                              disabled={!canEditCurrentScope}
                              checked={Boolean(firstBreak)}
                              onChange={(e) =>
                                updateDaySchedule(day.key, {
                                  breaks: e.target.checked ? [{ start: "12:00", end: "13:00" }] : [],
                                })
                              }
                            />
                            Pausa/Almoço:
                          </label>
                          {firstBreak && (
                            <>
                              <input
                                type="time"
                                disabled={!canEditCurrentScope}
                                value={firstBreak.start}
                                onChange={(e) =>
                                  updateDaySchedule(day.key, {
                                    breaks: [{ start: e.target.value, end: firstBreak.end }],
                                  })
                                }
                                className="input py-1 text-xs"
                              />
                              <span className="text-zinc-400">–</span>
                              <input
                                type="time"
                                disabled={!canEditCurrentScope}
                                value={firstBreak.end}
                                onChange={(e) =>
                                  updateDaySchedule(day.key, {
                                    breaks: [{ start: firstBreak.start, end: e.target.value }],
                                  })
                                }
                                className="input py-1 text-xs"
                              />
                            </>
                          )}
                        </div>
                      </>
                    ) : (
                      <span className="text-zinc-400">Sem atendimento neste dia</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </form>
      )}

      {/* ABA 3: GOOGLE / OUTLOOK & IMPORTAÇÃO (.ics / Excel / CSV) */}
      {tab === "integrations" && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Importação de Arquivos (.ics, .xlsx, .csv) */}
          <div className="card space-y-4 p-6">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                  <FileSpreadsheet className="h-4 w-4 text-brand-600" />
                  Importar Agenda (.ics, Excel .xlsx ou CSV)
                </h3>
                <p className="mt-1 text-xs text-zinc-500 leading-relaxed">
                  Envie um arquivo <strong>.ics</strong> exportado do Google Agenda ou Outlook, ou uma planilha{" "}
                  <strong>Excel (.xlsx) / CSV</strong> para atualizar a disponibilidade de{" "}
                  <strong>{scopeType === "user" ? selectedMemberName : CALENDAR_AREA_LABELS[selectedArea]}</strong>.
                </p>
              </div>
              <button type="button" onClick={downloadCsvTemplate} className="btn-secondary shrink-0 text-xs">
                <Download className="h-3.5 w-3.5" />
                Modelo CSV
              </button>
            </div>

            <form onSubmit={handlePreviewImport} className="space-y-4">
              <div>
                <label className="label text-xs">Como interpretar os itens (se a coluna &quot;tipo&quot; não vier preenchida)</label>
                <select
                  value={importDefaultKind}
                  onChange={(e) => setImportDefaultKind(e.target.value as CalendarBlockKind)}
                  className="input mt-1 w-full text-xs"
                >
                  <option value="busy">Compromissos ocupados / bloqueios (descontar da disponibilidade)</option>
                  <option value="available">Horários extras disponíveis (liberar para o agente agendar)</option>
                </select>
              </div>

              <div>
                <label className="label text-xs">Arquivo (.ics, .xlsx ou .csv — até 5 MB)</label>
                <input
                  type="file"
                  accept=".ics,.ical,.xlsx,.csv,.txt"
                  disabled={!canEditCurrentScope}
                  onChange={(e) => {
                    setImportFile(e.target.files?.[0] ?? null);
                    setImportPreview(null);
                  }}
                  className="input mt-1 w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-brand-700"
                />
              </div>

              <button
                type="submit"
                disabled={!canEditCurrentScope || !importFile || pending}
                className="btn-secondary w-full justify-center text-xs disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                {pending ? "Analisando arquivo..." : "1. Analisar arquivo e ver prévia"}
              </button>
            </form>

            {importPreview && (
              <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-emerald-950">
                    Prévia: {importPreview.entries.length} evento(s) prontos para importar
                  </p>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={handleCommitImport}
                    className="btn-primary text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    2. Confirmar importação
                  </button>
                </div>

                {importPreview.warnings.length > 0 && (
                  <div className="rounded-lg bg-amber-50 p-2.5 text-[11px] text-amber-800">
                    {importPreview.warnings.slice(0, 4).map((w, i) => (
                      <p key={i}>• {w}</p>
                    ))}
                  </div>
                )}

                <div className="max-h-56 overflow-y-auto rounded-lg border border-zinc-200 bg-white">
                  <table className="w-full text-left text-[11px]">
                    <thead className="border-b border-zinc-100 bg-zinc-50 text-zinc-500">
                      <tr>
                        <th className="px-2.5 py-1.5">Data / Hora</th>
                        <th className="px-2.5 py-1.5">Título</th>
                        <th className="px-2.5 py-1.5">Tipo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {importPreview.entries.slice(0, 30).map((ev, idx) => (
                        <tr key={idx}>
                          <td className="px-2.5 py-1.5 whitespace-nowrap font-mono text-zinc-700">
                            {formatDateBr(ev.start_time)} {ev.all_day ? "(Dia)" : `${formatTimeBr(ev.start_time)}–${formatTimeBr(ev.end_time)}`}
                          </td>
                          <td className="px-2.5 py-1.5 text-zinc-900">{ev.title}</td>
                          <td className="px-2.5 py-1.5">
                            <Badge color={ev.kind === "available" ? "success" : "warning"}>
                              {ev.kind === "available" ? "Disponível" : "Ocupado"}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Integração ao vivo Google Calendar & Microsoft Outlook */}
          <div className="card space-y-5 p-6">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <CalendarIcon className="h-4 w-4 text-brand-600" />
                Conectar Google Calendar ou Microsoft Outlook
              </h3>
              <p className="mt-1 text-xs text-zinc-500 leading-relaxed">
                Opcional: conecte sua conta via OAuth para leitura de horários ocupados em tempo real e criação automática de convites com Google Meet ou Teams.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href="/api/calendar/google/connect"
                className={`btn-secondary text-xs ${!data.googleConfigured ? "opacity-60" : ""}`}
                title={data.googleConfigured ? "Conectar Google Calendar via OAuth" : "Configure GOOGLE_CALENDAR_CLIENT_ID no servidor"}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Conectar Google Calendar (OAuth)
              </a>
              <a
                href="/api/calendar/microsoft/connect"
                className={`btn-secondary text-xs ${!data.microsoftConfigured ? "opacity-60" : ""}`}
                title={data.microsoftConfigured ? "Conectar Outlook / Microsoft 365 via OAuth" : "Configure MICROSOFT_CALENDAR_CLIENT_ID no servidor"}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Conectar Microsoft Outlook (OAuth)
              </a>
            </div>

            {data.connections.length > 0 && (
              <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
                {data.connections.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 p-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                        <Mail className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-zinc-900">{c.account_email}</p>
                        <p className="text-[11px] text-zinc-500">
                          {c.provider === "google" ? "Google Calendar" : "Microsoft Outlook"}
                          {c.settings?.default_meeting_url ? ` • ${c.settings.default_meeting_url}` : ""}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        startTransition(async () => {
                          await disconnectCalendar(c.id);
                          reloadWorkspace();
                        });
                      }}
                      className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                      title="Desconectar"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Conexão rápida por e-mail/sala fixa (fallback sem OAuth) */}
            <form action={saveCalendarConnection} className="space-y-3 border-t border-zinc-100 pt-4">
              <p className="text-xs font-semibold text-zinc-800">Ou vincular e-mail organizador &amp; sala fixa (sem OAuth)</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label text-xs">Provedor</label>
                  <select name="provider" className="input mt-1 w-full text-xs">
                    <option value="google">Google Calendar</option>
                    <option value="outlook">Microsoft Outlook</option>
                  </select>
                </div>
                <div>
                  <label className="label text-xs">E-mail para convites *</label>
                  <input
                    name="account_email"
                    type="email"
                    required
                    placeholder="comercial@suaempresa.com.br"
                    className="input mt-1 w-full text-xs"
                  />
                </div>
                <div>
                  <label className="label text-xs">Duração padrão (min)</label>
                  <input name="duration_minutes" type="number" defaultValue={30} min={15} max={180} className="input mt-1 w-full text-xs" />
                </div>
                <div>
                  <label className="label text-xs">Link fixo da sala (opcional)</label>
                  <input name="default_meeting_url" type="url" placeholder="https://meet.google.com/..." className="input mt-1 w-full text-xs" />
                </div>
              </div>
              <div className="flex justify-end">
                <button type="submit" className="btn-secondary text-xs">
                  Salvar e-mail / sala fixa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Novo Agendamento Manual */}
      {apptModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-200 bg-navy-900 px-5 py-3.5 text-white rounded-t-2xl">
              <h3 className="text-sm font-bold">Novo Agendamento na Agenda Interna</h3>
              <button type="button" onClick={() => setApptModalOpen(false)} className="rounded p-1 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateAppointment} className="space-y-4 p-5">
              <div>
                <label className="label text-xs">Título da reunião *</label>
                <input
                  type="text"
                  required
                  value={apptTitle}
                  onChange={(e) => setApptTitle(e.target.value)}
                  className="input mt-1 w-full text-xs"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="label text-xs">Data *</label>
                  <input type="date" required value={apptDate} onChange={(e) => setApptDate(e.target.value)} className="input mt-1 w-full text-xs" />
                </div>
                <div>
                  <label className="label text-xs">Horário *</label>
                  <input type="time" required value={apptTime} onChange={(e) => setApptTime(e.target.value)} className="input mt-1 w-full text-xs" />
                </div>
                <div>
                  <label className="label text-xs">Duração (min)</label>
                  <input type="number" min={15} max={360} value={apptDuration} onChange={(e) => setApptDuration(Number(e.target.value) || 30)} className="input mt-1 w-full text-xs" />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label text-xs">Contato vinculado (opcional)</label>
                  <select
                    value={apptContactId}
                    onChange={(e) => {
                      setApptContactId(e.target.value);
                      const c = data.contacts.find((x) => x.id === e.target.value);
                      if (c?.email && !apptEmail) setApptEmail(c.email);
                    }}
                    className="input mt-1 w-full text-xs"
                  >
                    <option value="">Sem contato vinculado</option>
                    {data.contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label text-xs">E-mail do convidado (opcional)</label>
                  <input type="email" value={apptEmail} onChange={(e) => setApptEmail(e.target.value)} className="input mt-1 w-full text-xs" />
                </div>
              </div>
              <div>
                <label className="label text-xs">Observações</label>
                <textarea rows={2} value={apptNotes} onChange={(e) => setApptNotes(e.target.value)} className="input mt-1 w-full text-xs" />
              </div>
              <label className="flex items-center gap-2 text-xs text-zinc-700">
                <input
                  type="checkbox"
                  checked={apptCheckConflict}
                  onChange={(e) => setApptCheckConflict(e.target.checked)}
                />
                Bloquear se já houver conflito neste horário
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setApptModalOpen(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={pending} className="btn-primary text-xs">
                  {pending ? "Reservando..." : "Reservar na agenda"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Novo Bloqueio ou Horário Extra Livre */}
      {blockModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-200 bg-navy-900 px-5 py-3.5 text-white rounded-t-2xl">
              <h3 className="text-sm font-bold">Bloquear ou Liberar Horário</h3>
              <button type="button" onClick={() => setBlockModalOpen(false)} className="rounded p-1 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateBlock} className="space-y-4 p-5">
              <div>
                <label className="label text-xs">Tipo</label>
                <select value={blockKind} onChange={(e) => setBlockKind(e.target.value as CalendarBlockKind)} className="input mt-1 w-full text-xs">
                  <option value="busy">Bloqueio (horário ocupado / indisponível)</option>
                  <option value="available">Plantão extra (horário adicional disponível)</option>
                </select>
              </div>
              <div>
                <label className="label text-xs">Título *</label>
                <input type="text" required value={blockTitle} onChange={(e) => setBlockTitle(e.target.value)} className="input mt-1 w-full text-xs" />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="label text-xs">Data *</label>
                  <input type="date" required value={blockDate} onChange={(e) => setBlockDate(e.target.value)} className="input mt-1 w-full text-xs" />
                </div>
                <div>
                  <label className="label text-xs">Início *</label>
                  <input type="time" required value={blockStartTime} onChange={(e) => setBlockStartTime(e.target.value)} className="input mt-1 w-full text-xs" />
                </div>
                <div>
                  <label className="label text-xs">Fim *</label>
                  <input type="time" required value={blockEndTime} onChange={(e) => setBlockEndTime(e.target.value)} className="input mt-1 w-full text-xs" />
                </div>
              </div>
              <div>
                <label className="label text-xs">Observações (opcional)</label>
                <input type="text" value={blockNotes} onChange={(e) => setBlockNotes(e.target.value)} className="input mt-1 w-full text-xs" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setBlockModalOpen(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={pending} className="btn-primary text-xs">
                  {pending ? "Salvando..." : "Salvar na agenda"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CANCELAR AGENDAMENTO (MOTIVO + JUSTIFICATIVA OBRIGATÓRIOS) */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-appt-title"
          onClick={() => {
            if (!pending) setCancelTarget(null);
          }}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between bg-navy-950 px-5 py-4 text-white">
              <div>
                <h3 id="cancel-appt-title" className="text-base font-bold">
                  Cancelar agendamento
                </h3>
                <p className="mt-0.5 text-xs text-slate-300">
                  Confirmação e justificativa obrigatórias
                </p>
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() => setCancelTarget(null)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                aria-label="Fechar modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmCancelAppointment} className="space-y-4 p-5">
              <div className="flex items-start gap-3 rounded-xl border border-red-100 bg-red-50/70 p-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-red-600 shadow-xs">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <p className="text-xs leading-relaxed text-zinc-700">
                  Deseja cancelar{" "}
                  <strong className="text-zinc-900">&quot;{cancelTarget.title}&quot;</strong> (
                  {formatDateBr(cancelTarget.start_time)} às {formatTimeBr(cancelTarget.start_time)})?
                  O horário voltará a ficar disponível para o agente.
                </p>
              </div>

              <div>
                <label htmlFor="cancel-reason-select" className="label text-xs">
                  Motivo do cancelamento *
                </label>
                <select
                  id="cancel-reason-select"
                  required
                  value={cancelReason}
                  onChange={(e) => {
                    setCancelReason(e.target.value);
                    if (cancelError) setCancelError(null);
                  }}
                  className="input mt-1 w-full text-xs"
                >
                  <option value="">Selecione um motivo pré-cadastrado...</option>
                  {APPOINTMENT_CANCEL_REASONS.map((r) => (
                    <option key={r.key} value={r.key}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="cancel-notes-textarea" className="label text-xs">
                    Descrição / justificativa *
                  </label>
                  <span className="text-[11px] text-zinc-400">
                    {cancelNotes.trim().length}/1000
                  </span>
                </div>
                <textarea
                  id="cancel-notes-textarea"
                  required
                  rows={3}
                  minLength={5}
                  maxLength={1000}
                  value={cancelNotes}
                  onChange={(e) => {
                    setCancelNotes(e.target.value);
                    if (cancelError) setCancelError(null);
                  }}
                  placeholder="Descreva detalhadamente a justificativa do cancelamento (mínimo 5 caracteres)..."
                  className="input mt-1 w-full resize-none text-xs"
                />
              </div>

              {cancelError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {cancelError}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setCancelTarget(null)}
                  className="btn-secondary text-xs"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  disabled={pending || !cancelReason || cancelNotes.trim().length < 5}
                  className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {pending ? "Cancelando..." : "Cancelar reunião"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
