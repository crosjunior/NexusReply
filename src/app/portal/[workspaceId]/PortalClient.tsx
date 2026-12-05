"use client";

import { useState, useTransition } from "react";
import { LifeBuoy, Search, Send, CheckCircle2 } from "lucide-react";
import { portalCreateTicket, portalTrackTicket } from "./actions";

type Track = { number: number; subject: string; status: string; priority: string; created_at: string; updates: { content: string; created_at: string }[] };

export function PortalClient({
  workspaceId,
  companyName,
  primaryColor,
  logoUrl,
  greeting,
  privacyUrl,
}: {
  workspaceId: string;
  companyName: string;
  primaryColor: string;
  logoUrl: string | null;
  greeting: string;
  privacyUrl: string | null;
}) {
  const [tab, setTab] = useState<"new" | "track">("new");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<number | null>(null);
  const [form, setForm] = useState({ name: "", email: "", subject: "", description: "", urgency: "medium" as "low" | "medium" | "high" | "critical", website: "" });
  const [trackForm, setTrackForm] = useState({ number: "", email: "" });
  const [tracked, setTracked] = useState<Track | null>(null);
  const [accepted, setAccepted] = useState(false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await portalCreateTicket(workspaceId, form);
      if (r.ok) setCreated(r.number);
      else setError(r.error);
    });
  }

  function track(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setTracked(null);
    start(async () => {
      const r = await portalTrackTicket(workspaceId, { number: Number(trackForm.number), email: trackForm.email });
      if (r.ok) setTracked(r.ticket);
      else setError(r.error);
    });
  }

  return (
    <div className="min-h-full bg-zinc-50">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt={companyName} className="h-9 w-9 rounded-lg object-contain" />
          ) : (
            <span className="flex h-9 w-9 items-center justify-center rounded-lg text-white" style={{ backgroundColor: primaryColor }}><LifeBuoy className="h-5 w-5" /></span>
          )}
          <div>
            <div className="text-base font-bold text-zinc-900">{companyName}</div>
            <div className="text-xs text-zinc-500">Portal do cliente</div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
        <p className="text-sm text-zinc-600">{greeting}</p>
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "new"} onClick={() => { setTab("new"); setError(null); }} className={`flex-1 rounded-md px-3 py-2 text-sm ${tab === "new" ? "bg-white font-medium shadow-xs" : "text-zinc-600"}`}>Abrir solicitação</button>
          <button type="button" role="tab" aria-selected={tab === "track"} onClick={() => { setTab("track"); setError(null); }} className={`flex-1 rounded-md px-3 py-2 text-sm ${tab === "track" ? "bg-white font-medium shadow-xs" : "text-zinc-600"}`}>Acompanhar chamado</button>
        </div>

        {error && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

        {tab === "new" && (created ? (
          <div className="card space-y-2 p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
            <h2 className="text-lg font-semibold">Solicitação registrada!</h2>
            <p className="text-sm text-zinc-600">Seu chamado é o <strong>#{created}</strong>. Guarde este número e use o mesmo e-mail para acompanhar.</p>
            <button type="button" className="btn-secondary mt-2" onClick={() => { setCreated(null); setForm({ name: "", email: "", subject: "", description: "", urgency: "medium", website: "" }); }}>Abrir outra solicitação</button>
          </div>
        ) : (
          <form onSubmit={submit} className="card space-y-3 p-6">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="label">Seu nome *</span><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              <label className="block"><span className="label">E-mail *</span><input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            </div>
            <label className="block"><span className="label">Assunto *</span><input className="input" required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></label>
            <label className="block"><span className="label">Descreva sua solicitação</span><textarea className="input min-h-28" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
            <label className="block"><span className="label">Urgência</span>
              <select className="input" value={form.urgency} onChange={(e) => setForm({ ...form, urgency: e.target.value as typeof form.urgency })}>
                <option value="low">Baixa</option><option value="medium">Média</option><option value="high">Alta</option><option value="critical">Crítica (serviço parado)</option>
              </select>
            </label>
            {/* honeypot anti-bot */}
            <input type="text" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            <label className="flex items-start gap-2 text-xs text-zinc-600">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} required className="mt-0.5" />
              <span>Concordo com o tratamento dos meus dados para atendimento desta solicitação{privacyUrl ? <> conforme a <a href={privacyUrl} target="_blank" rel="noreferrer" className="underline">política de privacidade</a></> : null}.</span>
            </label>
            <button type="submit" disabled={pending || !accepted} className="btn w-full text-white disabled:opacity-60" style={{ backgroundColor: primaryColor }}>
              <Send className="h-4 w-4" /> {pending ? "Enviando..." : "Enviar solicitação"}
            </button>
          </form>
        ))}

        {tab === "track" && (
          <div className="space-y-4">
            <form onSubmit={track} className="card grid gap-3 p-6 sm:grid-cols-3">
              <label className="block"><span className="label">Nº do chamado</span><input className="input" inputMode="numeric" required value={trackForm.number} onChange={(e) => setTrackForm({ ...trackForm, number: e.target.value.replace(/\D/g, "") })} /></label>
              <label className="block sm:col-span-2"><span className="label">E-mail usado na abertura</span><input className="input" type="email" required value={trackForm.email} onChange={(e) => setTrackForm({ ...trackForm, email: e.target.value })} /></label>
              <button type="submit" disabled={pending} className="btn text-white sm:col-span-3" style={{ backgroundColor: primaryColor }}><Search className="h-4 w-4" /> {pending ? "Consultando..." : "Consultar"}</button>
            </form>
            {tracked && (
              <div className="card space-y-3 p-6">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold">#{tracked.number} · {tracked.subject}</h2>
                  <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium">{tracked.status}</span>
                </div>
                <p className="text-xs text-zinc-500">Aberto em {new Date(tracked.created_at).toLocaleString("pt-BR")}</p>
                <ol className="space-y-2">
                  {tracked.updates.map((u, i) => (
                    <li key={i} className="rounded-lg bg-zinc-50 px-3 py-2 text-sm">
                      <div className="whitespace-pre-wrap">{u.content}</div>
                      <div className="mt-0.5 text-[10px] text-zinc-400">{new Date(u.created_at).toLocaleString("pt-BR")}</div>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
