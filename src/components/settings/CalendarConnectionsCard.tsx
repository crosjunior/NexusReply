"use client";

import { useTransition } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BellRing,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  Mail,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { disconnectCalendar, saveCalendarConnection } from "@/app/app/connections/actions";
import { useConfirm } from "@/context/ConfirmContext";

export interface CalendarConnectionSummary {
  id: string;
  provider: "google" | "outlook";
  account_email: string;
  status: string;
  hasOAuth?: boolean;
  settings?: {
    duration_minutes?: number;
    default_meeting_url?: string;
  } | null;
}

export function CalendarConnectionsCard({
  connections,
  googleOAuthConfigured = false,
  microsoftOAuthConfigured = false,
}: {
  connections: CalendarConnectionSummary[];
  googleOAuthConfigured?: boolean;
  microsoftOAuthConfigured?: boolean;
}) {
  const confirmDialog = useConfirm();
  const [pending, startTransition] = useTransition();

  const googleConns = connections.filter((c) => c.provider === "google");
  const microsoftConns = connections.filter((c) => c.provider === "outlook");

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
          Agenda &amp; OAuth (Google Calendar e Microsoft Outlook)
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Conecte sua conta via OAuth oficial (Google Calendar ou Microsoft Outlook/Teams) para sincronizar disponibilidade em tempo real, criar eventos e disparar convites oficiais com link de videoconferência.
        </p>
      </div>

      {/* Cards OAuth: Google Calendar e Microsoft Outlook */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* Google Calendar OAuth */}
        <div className="card p-4 flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700 border border-blue-200 font-bold text-xs">
                  G
                </span>
                <div>
                  <div className="text-sm font-semibold text-zinc-900">Google Calendar</div>
                  <div className="text-[11px] text-zinc-500">Google Workspace / Gmail + Meet</div>
                </div>
              </div>
              {googleOAuthConfigured ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                  <ShieldCheck className="h-3 w-3" /> OAuth ativo
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                  <AlertCircle className="h-3 w-3" /> OAuth pendente
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-500">
              {googleConns.length > 0
                ? `${googleConns.length} conta(s) Google conectada(s).`
                : "Permite ler horários ocupados e enviar convites oficiais do Google Calendar."}
            </p>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            {googleOAuthConfigured ? (
              <a
                href="/api/calendar/google/connect?returnTo=connections"
                className="btn-primary text-xs w-full justify-center"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {googleConns.some((c) => c.hasOAuth)
                  ? "Reconectar / Adicionar Google Calendar"
                  : "Conectar Google Calendar (OAuth)"}
              </a>
            ) : (
              <p className="text-[11px] text-amber-700">
                Defina <code className="rounded bg-amber-100 px-1">GOOGLE_CALENDAR_CLIENT_ID</code> e{" "}
                <code className="rounded bg-amber-100 px-1">GOOGLE_CALENDAR_CLIENT_SECRET</code> no servidor.
              </p>
            )}
          </div>
        </div>

        {/* Microsoft Outlook / Teams OAuth */}
        <div className="card p-4 flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-700 border border-sky-200 font-bold text-xs">
                  M
                </span>
                <div>
                  <div className="text-sm font-semibold text-zinc-900">Microsoft Outlook / 365</div>
                  <div className="text-[11px] text-zinc-500">Outlook Calendar + Microsoft Teams</div>
                </div>
              </div>
              {microsoftOAuthConfigured ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                  <ShieldCheck className="h-3 w-3" /> OAuth ativo
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                  <AlertCircle className="h-3 w-3" /> OAuth pendente
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-500">
              {microsoftConns.length > 0
                ? `${microsoftConns.length} conta(s) Microsoft conectada(s).`
                : "Permite sincronizar agenda corporativa e gerar links de reunião do Teams."}
            </p>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            {microsoftOAuthConfigured ? (
              <a
                href="/api/calendar/microsoft/connect?returnTo=connections"
                className="btn-primary text-xs w-full justify-center"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {microsoftConns.some((c) => c.hasOAuth)
                  ? "Reconectar / Adicionar Outlook"
                  : "Conectar Microsoft Outlook (OAuth)"}
              </a>
            ) : (
              <p className="text-[11px] text-amber-700">
                Defina <code className="rounded bg-amber-100 px-1">MICROSOFT_CALENDAR_CLIENT_ID</code> e{" "}
                <code className="rounded bg-amber-100 px-1">MICROSOFT_CALENDAR_CLIENT_SECRET</code> no servidor.
              </p>
            )}
          </div>
        </div>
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
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-zinc-900 truncate">{c.account_email}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" />
                      {c.provider === "google" ? "Google Calendar" : "Outlook"}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        c.hasOAuth
                          ? "bg-blue-50 text-blue-700 border border-blue-200"
                          : "bg-zinc-100 text-zinc-600 border border-zinc-200"
                      }`}
                    >
                      {c.hasOAuth ? "OAuth Sincronizado" : "Convite .ics por e-mail"}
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
        <div>
          <h3 className="text-sm font-semibold text-zinc-900">
            Cadastro manual de e-mail organizador (fallback .ics)
          </h3>
          <p className="text-xs text-zinc-500">
            Opcional quando não houver OAuth conectado: o agente enviará o convite .ics oficial usando o SMTP da empresa ou o provedor de e-mail ativo abaixo.
          </p>
        </div>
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
