"use client";

import { useEffect, useState } from "react";
import { CalendarCheck2, CheckCircle2, Clock, Loader2, X, Mail, Phone, Download, UserRound } from "lucide-react";

export interface ExecutiveCardData {
  full_name: string;
  job_title: string | null;
  department: string | null;
  avatar_url: string | null;
  bio_html: string | null;
  phone: string | null;
  email: string | null;
  consent_public: boolean;
}

function downloadIcsInvite(opts: {
  title: string;
  scheduledAtIso: string;
  description: string;
}) {
  const start = new Date(opts.scheduledAtIso);
  if (Number.isNaN(start.getTime())) return;
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const safeDesc = opts.description.replace(/\n/g, "\\n");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NexusCRM//Agendamento Comercial//PT-BR",
    "BEGIN:VEVENT",
    `UID:${Date.now()}@nexuscrm`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${opts.title}`,
    `DESCRIPTION:${safeDesc}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "reuniao-comercial.ics";
  a.click();
  URL.revokeObjectURL(url);
}

interface MeetingConfirmFormProps {
  workspaceId?: string;
  workspaceSlug?: string;
  contactId?: string;
  meetingId?: string;
  initialBrands?: string[];
  onSuccess?: (result: {
    route: "matched_executive" | "manager_distribution_box";
    status: string;
    tag_label: string;
  }) => void;
  onClose?: () => void;
  embedded?: boolean;
}

function defaultScheduledAtLocal(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

/**
 * Formulário de Confirmação de Reunião (Seção 5.1) conectado ao POST /api/v1/meetings/confirm.
 * Pode ser usado como modal no painel ou na página pública /agendar/confirmar.
 */
export function MeetingConfirmForm({
  workspaceId,
  workspaceSlug,
  contactId,
  meetingId,
  initialBrands = [],
  onSuccess,
  onClose,
  embedded = false,
}: MeetingConfirmFormProps) {
  const [brands, setBrands] = useState<string[]>(initialBrands);
  const [scheduledAt, setScheduledAt] = useState(defaultScheduledAtLocal);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [hasBrand, setHasBrand] = useState<boolean>(true);
  const [brandName, setBrandName] = useState("");
  const [lookingForFranchise, setLookingForFranchise] = useState<boolean>(true);
  const [channel, setChannel] = useState("whatsapp");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    route: "matched_executive" | "manager_distribution_box";
    status: string;
    tag_label: string;
    scheduled_at?: string;
    executive?: ExecutiveCardData | null;
  } | null>(null);
  const [preloadedExecutive, setPreloadedExecutive] = useState<ExecutiveCardData | null>(null);

  useEffect(() => {
    if (initialBrands.length > 0) return;
    const params = new URLSearchParams();
    if (workspaceId) params.set("workspace_id", workspaceId);
    if (workspaceSlug) params.set("slug", workspaceSlug);
    if (meetingId) params.set("meeting_id", meetingId);

    fetch(`/api/v1/meetings/confirm?${params.toString()}`)
      .then((r) => r.json())
      .then((json: { ok?: boolean; brands?: string[]; executive?: ExecutiveCardData | null }) => {
        if (json.ok && Array.isArray(json.brands)) setBrands(json.brands);
        if (json.ok && json.executive) setPreloadedExecutive(json.executive);
      })
      .catch(() => undefined);
  }, [initialBrands.length, workspaceId, workspaceSlug, meetingId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const isoDate = new Date(scheduledAt).toISOString();
      const res = await fetch("/api/v1/meetings/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspace_id: workspaceId || undefined,
          workspace_slug: workspaceSlug || undefined,
          contact_id: contactId || undefined,
          meeting_id: meetingId || undefined,
          scheduled_at: isoDate,
          full_name: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          has_brand: hasBrand,
          brand_name: hasBrand ? brandName.trim() : null,
          looking_for_franchise: hasBrand ? null : lookingForFranchise,
          channel,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        meeting?: {
          route: "matched_executive" | "manager_distribution_box";
          status: string;
          tag_label: string;
          scheduled_at?: string;
          executive?: ExecutiveCardData | null;
        };
      };
      if (!res.ok || !json.ok || !json.meeting) {
        setError(json.error || "Não foi possível confirmar a reunião.");
        return;
      }
      setResult(json.meeting);
      onSuccess?.(json.meeting);
    } catch {
      setError("Erro de conexão ao confirmar reunião.");
    } finally {
      setSubmitting(false);
    }
  };

  const content = (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-cyan-electric">
            <CalendarCheck2 className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-base font-bold text-navy-900 dark:text-white">
              Confirmação de Reunião Comercial
            </h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Roteamento automático por marca ou distribuição prioritária (SLA 2h).
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {result ? (
        <div className="space-y-3 rounded-2xl border border-success-200 bg-success-50/70 p-4 dark:border-success-500/30 dark:bg-success-500/10">
          <div className="flex items-center gap-2 text-sm font-bold text-success-700 dark:text-success-300">
            <CheckCircle2 className="h-5 w-5" />
            {result.route === "matched_executive"
              ? "Reunião confirmada na agenda do Executivo!"
              : "Reunião enviada à Caixa de Distribuição (SLA 2h)"}
          </div>
          <p className="text-xs text-gray-700 dark:text-gray-300">
            Classificação: <strong>{result.tag_label}</strong>
          </p>
          {result.executive && (
            <div className="rounded-xl border border-gray-200 bg-white p-3.5 shadow-xs dark:border-gray-700 dark:bg-charcoal-950">
              <div className="text-[10px] font-bold uppercase tracking-wider text-brand-600 dark:text-cyan-electric">
                Você será atendido(a) por
              </div>
              <div className="mt-2 flex items-start gap-3">
                {result.executive.avatar_url ? (
                  <img
                    src={result.executive.avatar_url}
                    alt={result.executive.full_name}
                    className="h-14 w-14 shrink-0 rounded-xl object-cover ring-1 ring-gray-200"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-sm font-bold text-white">
                    {result.executive.full_name
                      .split(" ")
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((p) => p[0]?.toUpperCase())
                      .join("") || <UserRound className="h-6 w-6" />}
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1 text-xs">
                  <div className="font-bold text-navy-900 dark:text-white">{result.executive.full_name}</div>
                  {(result.executive.job_title || result.executive.department) && (
                    <div className="text-[11px] font-medium text-gray-600 dark:text-gray-300">
                      {[result.executive.job_title, result.executive.department].filter(Boolean).join(" · ")}
                    </div>
                  )}
                  {result.executive.bio_html && (
                    <div
                      className="line-clamp-3 text-[11px] text-gray-500 dark:text-gray-400"
                      dangerouslySetInnerHTML={{ __html: result.executive.bio_html }}
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {result.executive.phone && (
                      <a
                        href={`https://wa.me/${result.executive.phone.replace(/\D/g, "")}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <Phone className="h-3 w-3" /> WhatsApp
                      </a>
                    )}
                    {result.executive.email && (
                      <a
                        href={`mailto:${result.executive.email}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-gray-100 px-2 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-200 dark:bg-charcoal-800 dark:text-gray-200"
                      >
                        <Mail className="h-3 w-3" /> E-mail
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
          {result.scheduled_at && (
            <button
              type="button"
              onClick={() =>
                downloadIcsInvite({
                  title: `Reunião Comercial${result.executive ? ` · ${result.executive.full_name}` : ""}`,
                  scheduledAtIso: result.scheduled_at!,
                  description: [
                    `Classificação: ${result.tag_label}`,
                    result.executive ? `Executivo: ${result.executive.full_name}` : "",
                    result.executive?.job_title ? `Cargo: ${result.executive.job_title}` : "",
                    result.executive?.phone ? `WhatsApp: ${result.executive.phone}` : "",
                  ]
                    .filter(Boolean)
                    .join("\n"),
                })
              }
              className="btn-secondary inline-flex items-center gap-1.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Adicionar ao calendário (.ics)
            </button>
          )}
          {result.route === "manager_distribution_box" && (
            <p className="flex items-center gap-1.5 text-xs text-warning-700 dark:text-warning-300">
              <Clock className="h-3.5 w-3.5" />
              O Gerente Comercial já foi notificado para atribuir o executivo em até 2 horas.
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setFullName("");
                setEmail("");
                setPhone("");
                setBrandName("");
              }}
              className="btn-secondary text-xs"
            >
              Novo agendamento
            </button>
            {onClose && (
              <button type="button" onClick={onClose} className="btn-navy text-xs">
                Concluir
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {preloadedExecutive && (
            <div className="flex items-center gap-3 rounded-xl border border-brand-200 bg-brand-50/40 p-3 dark:border-brand-500/30 dark:bg-brand-500/10">
              {preloadedExecutive.avatar_url ? (
                <img
                  src={preloadedExecutive.avatar_url}
                  alt={preloadedExecutive.full_name}
                  className="h-11 w-11 shrink-0 rounded-xl object-cover"
                />
              ) : (
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-xs font-bold text-white">
                  {preloadedExecutive.full_name
                    .split(" ")
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((p) => p[0]?.toUpperCase())
                    .join("")}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-brand-600 dark:text-cyan-electric">
                  Executivo responsável
                </div>
                <div className="truncate font-bold text-navy-900 dark:text-white">
                  {preloadedExecutive.full_name}
                </div>
                {(preloadedExecutive.job_title || preloadedExecutive.department) && (
                  <div className="truncate text-[11px] text-gray-600 dark:text-gray-300">
                    {[preloadedExecutive.job_title, preloadedExecutive.department].filter(Boolean).join(" · ")}
                  </div>
                )}
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-semibold text-gray-700 dark:text-gray-200">Data e Horário *</span>
              <input
                type="datetime-local"
                required
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-navy-900 dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-gray-700 dark:text-gray-200">Canal de Origem</span>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-navy-900 dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="instagram">Instagram</option>
                <option value="webchat">Site / Webchat</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="font-semibold text-gray-700 dark:text-gray-200">Nome Completo *</span>
            <input
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ex.: Mariana Albuquerque"
              className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-navy-900 dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
            />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-semibold text-gray-700 dark:text-gray-200">E-mail *</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nome@empresa.com.br"
                className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-navy-900 dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-gray-700 dark:text-gray-200">Telefone (WhatsApp) *</span>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(13) 99999-9999"
                className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-navy-900 dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
              />
            </label>
          </div>

          <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3.5 dark:border-gray-800 dark:bg-white/[0.02]">
            <span className="block font-semibold text-navy-900 dark:text-white">
              Você já possui uma marca / operação própria? *
            </span>
            <div className="mt-2 flex gap-4">
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-gray-700 dark:text-gray-200">
                <input
                  type="radio"
                  name="has_brand"
                  checked={hasBrand}
                  onChange={() => setHasBrand(true)}
                  className="accent-brand-500"
                />
                Sim, possuo marca
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-gray-700 dark:text-gray-200">
                <input
                  type="radio"
                  name="has_brand"
                  checked={!hasBrand}
                  onChange={() => setHasBrand(false)}
                  className="accent-brand-500"
                />
                Não possuo marca ainda
              </label>
            </div>

            {hasBrand ? (
              <div className="mt-3 space-y-1">
                <label className="block font-semibold text-gray-700 dark:text-gray-200">
                  Nome da Marca *
                </label>
                <input
                  type="text"
                  required
                  list="nexuscrm-brand-suggestions"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="Digite ou selecione na carteira de marcas..."
                  className="h-10 w-full rounded-xl border border-gray-300 bg-white px-3 text-xs text-navy-900 dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
                />
                <datalist id="nexuscrm-brand-suggestions">
                  {brands.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </div>
            ) : (
              <div className="mt-3 space-y-1.5">
                <span className="block font-semibold text-gray-700 dark:text-gray-200">
                  Está buscando uma franquia para investir? *
                </span>
                <div className="flex gap-4">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-gray-700 dark:text-gray-200">
                    <input
                      type="radio"
                      name="looking_for_franchise"
                      checked={lookingForFranchise}
                      onChange={() => setLookingForFranchise(true)}
                      className="accent-brand-500"
                    />
                    Sim, busco franquia
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-gray-700 dark:text-gray-200">
                    <input
                      type="radio"
                      name="looking_for_franchise"
                      checked={!lookingForFranchise}
                      onChange={() => setLookingForFranchise(false)}
                      className="accent-brand-500"
                    />
                    Não, projeto independente
                  </label>
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-error-200 bg-error-50 px-3 py-2 text-xs font-medium text-error-700 dark:border-error-500/30 dark:bg-error-500/15 dark:text-error-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            {onClose && (
              <button type="button" onClick={onClose} className="btn-secondary text-xs">
                Cancelar
              </button>
            )}
            <button type="submit" disabled={submitting} className="btn-navy text-xs disabled:opacity-50">
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Confirmar Reunião
            </button>
          </div>
        </form>
      )}
    </div>
  );

  if (embedded) return content;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-charcoal-900"
        onClick={(e) => e.stopPropagation()}
      >
        {content}
      </div>
    </div>
  );
}
