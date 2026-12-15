"use client";

import { useEffect, useState, useTransition } from "react";
import { Calendar, CheckCircle2, ExternalLink, Plus, Trash2 } from "lucide-react";
import {
  deleteAppointmentTypeAction,
  disconnectUserCalendarAction,
  loadUserCalendarDataAction,
  saveAppointmentTypeAction,
  type UserCalendarSummary,
} from "@/app/app/connections/calendar-actions";
import type { AppointmentTypeRow } from "@/lib/calendar/types";
import { Feedback } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/page";
import { useConfirm } from "@/context/ConfirmContext";

export function UserCalendarConnectCard() {
  const confirmDialog = useConfirm();
  const [loaded, setLoaded] = useState(false);
  const [connections, setConnections] = useState<UserCalendarSummary[]>([]);
  const [types, setTypes] = useState<AppointmentTypeRow[]>([]);
  const [googleOk, setGoogleOk] = useState(false);
  const [msOk, setMsOk] = useState(false);
  const [schemaReady, setSchemaReady] = useState(true);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState("Reunião Comercial");
  const [duration, setDuration] = useState(30);
  const [buffer, setBuffer] = useState(15);
  const [minNotice, setMinNotice] = useState(2);
  const [mode, setMode] = useState<"online" | "presencial">("online");
  const [startHour, setStartHour] = useState("09:00");
  const [endHour, setEndHour] = useState("18:00");

  useEffect(() => {
    let active = true;
    loadUserCalendarDataAction()
      .then((res) => {
        if (!active) return;
        if (res.ok && res.data) {
          setConnections(res.data.connections);
          setTypes(res.data.appointmentTypes);
          setGoogleOk(res.data.googleConfigured);
          setMsOk(res.data.microsoftConfigured);
          setSchemaReady(res.data.schemaReady);
        }
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleDisconnect(id: string, label?: string) {
    const ok = await confirmDialog({
      title: "Desconectar agenda",
      description: `Deseja desconectar ${label ? `a agenda "${label}"` : "esta agenda"}? O agente deixará de consultar horários nesta conta até nova conexão.`,
      confirmLabel: "Desconectar",
      danger: true,
    });
    if (!ok) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await disconnectUserCalendarAction(id);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setConnections((prev) => prev.filter((c) => c.id !== id));
      setFeedback({ ok: true, text: "Agenda desconectada." });
    });
  }

  function handleAddType(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await saveAppointmentTypeAction({
        name,
        duration_minutes: duration,
        buffer_minutes: buffer,
        min_notice_hours: minNotice,
        mode,
        start_hour: startHour,
        end_hour: endHour,
      });
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Falha ao salvar tipo." : res.error });
        return;
      }
      setTypes((prev) => [...prev, res.data!]);
      setName("");
      setFeedback({ ok: true, text: "Tipo de agendamento adicionado." });
    });
  }

  async function handleDeleteType(id: string, typeName?: string) {
    const ok = await confirmDialog({
      title: "Excluir tipo de agendamento",
      description: `Tem certeza que deseja excluir o tipo de agendamento ${typeName ? `"${typeName}"` : "selecionado"}? Esta ação não pode ser desfeita.`,
      confirmLabel: "Excluir",
      danger: true,
    });
    if (!ok) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteAppointmentTypeAction(id);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      setTypes((prev) => prev.filter((t) => t.id !== id));
    });
  }

  if (!loaded) {
    return (
      <div className="card p-5 text-xs text-zinc-500">
        Carregando conexão de agenda...
      </div>
    );
  }

  return (
    <div className="card space-y-4 p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
            <Calendar className="h-4 w-4 text-brand-600" />
            Conectar Agenda (Google / Microsoft)
          </h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            Conecte sua agenda real para o agente oferecer horários livres, gerar sala Meet/Teams e enviar lembretes automáticos.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/calendar/google/connect"
            className={`btn-secondary text-xs ${!googleOk ? "opacity-60" : ""}`}
            title={googleOk ? "Conectar Google Calendar" : "Configure GOOGLE_CALENDAR_CLIENT_ID no servidor"}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Conectar Google
          </a>
          <a
            href="/api/calendar/microsoft/connect"
            className={`btn-secondary text-xs ${!msOk ? "opacity-60" : ""}`}
            title={msOk ? "Conectar Microsoft Outlook" : "Configure MICROSOFT_CALENDAR_CLIENT_ID no servidor"}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Conectar Microsoft
          </a>
        </div>
      </div>

      <Feedback message={feedback} onClose={() => setFeedback(null)} />

      {!googleOk && !msOk && (
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
          Credenciais OAuth de agenda ainda não configuradas no ambiente. Sem conexão real, o sistema usa o link de convite como fallback.
        </div>
      )}

      {connections.length > 0 && (
        <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
          {connections.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="truncate text-xs font-semibold text-zinc-900">{c.account_email}</span>
                <Badge className="bg-emerald-50 text-emerald-700">
                  {c.provider === "google" ? "Google Calendar" : "Microsoft Outlook"}
                </Badge>
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() => void handleDisconnect(c.id, c.account_email)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                title="Desconectar agenda"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {schemaReady && (
        <div className="space-y-3 border-t border-zinc-100 pt-3">
          <h4 className="text-xs font-bold text-zinc-800">Tipos de agendamento da empresa</h4>
          {types.length > 0 && (
            <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
              {types.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div>
                    <span className="font-semibold text-zinc-900">{t.name}</span>
                    <span className="ml-2 text-zinc-500">
                      {t.duration_minutes}min · intervalo {t.buffer_minutes}min · antecedência {t.min_notice_hours}h · {t.mode}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void handleDeleteType(t.id, t.name)}
                    className="rounded p-1 text-zinc-400 hover:text-red-600"
                    title="Remover tipo"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleAddType} className="grid gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 sm:grid-cols-6">
            <input
              className="input bg-white text-xs sm:col-span-2"
              placeholder="Nome (ex.: Reunião de Diagnóstico)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <input
              type="number"
              min={15}
              max={240}
              className="input bg-white text-xs"
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value) || 30)}
              title="Duração (min)"
            />
            <input
              type="number"
              min={0}
              max={120}
              className="input bg-white text-xs"
              value={buffer}
              onChange={(e) => setBuffer(Number(e.target.value) || 0)}
              title="Intervalo (min)"
            />
            <select
              className="input bg-white text-xs"
              value={mode}
              onChange={(e) => setMode(e.target.value === "presencial" ? "presencial" : "online")}
            >
              <option value="online">Online (Meet/Teams)</option>
              <option value="presencial">Presencial</option>
            </select>
            <button type="submit" disabled={pending} className="btn-primary text-xs">
              <Plus className="h-3.5 w-3.5" /> Adicionar
            </button>
            <div className="flex items-center gap-2 text-[11px] text-zinc-500 sm:col-span-6">
              <span>Antecedência mín. (h):</span>
              <input
                type="number"
                min={0}
                max={168}
                className="input w-16 bg-white py-1 text-xs"
                value={minNotice}
                onChange={(e) => setMinNotice(Number(e.target.value) || 0)}
              />
              <span>Horário comercial:</span>
              <input
                type="time"
                className="input w-24 bg-white py-1 text-xs"
                value={startHour}
                onChange={(e) => setStartHour(e.target.value)}
              />
              <span>às</span>
              <input
                type="time"
                className="input w-24 bg-white py-1 text-xs"
                value={endHour}
                onChange={(e) => setEndHour(e.target.value)}
              />
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
