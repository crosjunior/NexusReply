"use client";

import { useTransition } from "react";
import Link from "next/link";
import { BellRing, Calendar, CalendarDays, CheckCircle2, Mail, Trash2 } from "lucide-react";
import { disconnectCalendar, saveCalendarConnection } from "@/app/app/connections/actions";
import { useConfirm } from "@/context/ConfirmContext";

export interface CalendarConnectionSummary {
  id: string;
  provider: "google" | "outlook";
  account_email: string;
  status: string;
  settings?: {
    duration_minutes?: number;
    default_meeting_url?: string;
  } | null;
}

export function CalendarConnectionsCard({
  connections,
}: {
  connections: CalendarConnectionSummary[];
}) {
  const confirmDialog = useConfirm();
  const [pending, startTransition] = useTransition();

  async function handleDisconnect(c: CalendarConnectionSummary) {
    const ok = await confirmDialog({
      title: "Desconectar agenda",
      description: `Deseja desconectar a agenda "${c.account_email}"? O agente não conseguirá enviar novos convites por esta conta até que seja reconectada.`,
      confirmLabel: "Desconectar",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      await disconnectCalendar(c.id);
    });
  }

  return (
    <div className="space-y-4 pt-4 border-t border-zinc-200">
      <div>
        <h2 className="text-lg font-semibold text-zinc-900 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 text-white shadow-xs">
            <Calendar className="h-4 w-4" />
          </span>
          Agenda & E-mail para Convites de Reunião
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Conecte o e-mail (Google Calendar ou Outlook) para o agente gerar e enviar links reais de convite quando o cliente agendar uma reunião pelo WhatsApp.
        </p>
      </div>

      {/* Atalhos contextuais sem duplicar telas */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200/80 bg-brand-50/50 p-3.5 text-xs">
        <p className="text-zinc-700">
          Quer definir <strong>horários de atendimento</strong>, usar a <strong>agenda interna</strong> (por setor ou usuário), importar <strong>.ics / Excel / CSV</strong> ou configurar <strong>lembretes (24h/2h)</strong>?
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/app/calendar" className="btn-secondary py-1.5 text-xs">
            <CalendarDays className="h-3.5 w-3.5 text-brand-600" />
            Abrir Agenda &amp; Importação →
          </Link>
          <Link href="/app/automations?tab=reminders" className="btn-secondary py-1.5 text-xs">
            <BellRing className="h-3.5 w-3.5 text-brand-600" />
            Lembretes em Automações →
          </Link>
        </div>
      </div>

      {connections.length > 0 && (
        <div className="card divide-y divide-zinc-100">
          {connections.map((c) => (
            <div key={c.id} className="p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <Mail className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-zinc-900 truncate">{c.account_email}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" />
                      {c.provider === "google" ? "Google Calendar" : "Outlook"}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 truncate">
                    Duração padrão: {c.settings?.duration_minutes ?? 30} min
                    {c.settings?.default_meeting_url ? ` • Sala: ${c.settings.default_meeting_url}` : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() => void handleDisconnect(c)}
                className="text-zinc-400 hover:text-red-600 p-1.5 transition-colors disabled:opacity-50"
                title="Desconectar agenda"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <form action={saveCalendarConnection} className="card p-5 space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-zinc-700">Provedor</label>
            <select name="provider" className="input w-full text-sm">
              <option value="google">Google Calendar (Gmail / Workspace)</option>
              <option value="outlook">Microsoft Outlook / Teams</option>
            </select>
          </div>
          <div className="space-y-1 sm:col-span-2">
            <label className="text-xs font-medium text-zinc-700">E-mail conectado para os convites *</label>
            <input
              name="email"
              type="email"
              required
              placeholder="Ex: comercial@suaempresa.com.br"
              className="input w-full text-sm"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-zinc-700">Duração padrão (min)</label>
            <input
              name="duration"
              type="number"
              defaultValue={30}
              min={15}
              max={180}
              className="input w-full text-sm"
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <label className="text-xs font-medium text-zinc-700">
              Link fixo da sala de vídeo (opcional — Meet, Teams ou Zoom)
            </label>
            <input
              name="defaultMeetingUrl"
              type="url"
              placeholder="Ex: https://meet.google.com/abc-defg-hij"
              className="input w-full text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" className="btn-primary text-xs">
            Salvar E-mail / Agenda Conectada
          </button>
        </div>
      </form>
    </div>
  );
}
