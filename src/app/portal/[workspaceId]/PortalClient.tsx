"use client";

import { useState, useTransition } from "react";
import { LifeBuoy, Search, Send, CheckCircle2, Lock, LogOut, Ticket } from "lucide-react";
import {
  portalCreateTicket,
  portalLoginAction,
  portalLogoutAction,
  portalTrackTicket,
  type PortalSessionData,
  type PortalTicketSummary,
} from "./actions";

type Track = { number: number; subject: string; status: string; priority: string; created_at: string; updates: { content: string; created_at: string }[] };

export function PortalClient({
  workspaceId,
  companyName,
  primaryColor,
  logoUrl,
  greeting,
  privacyUrl,
  initialSession,
  initialTickets,
}: {
  workspaceId: string;
  companyName: string;
  primaryColor: string;
  logoUrl: string | null;
  greeting: string;
  privacyUrl: string | null;
  initialSession: PortalSessionData | null;
  initialTickets: PortalTicketSummary[];
}) {
  const [session, setSession] = useState<PortalSessionData | null>(initialSession);
  const [myTickets, setMyTickets] = useState<PortalTicketSummary[]>(initialTickets);
  const [tab, setTab] = useState<"new" | "my" | "track">(initialSession ? "my" : "new");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ number: number; queueName: string } | null>(null);

  // Login form
  const [loginForm, setLoginForm] = useState({ email: "", verification: "", name: "", isSignup: false });

  // Novo chamado
  const [form, setForm] = useState({
    name: initialSession?.name ?? "",
    email: initialSession?.email ?? "",
    subject: "",
    description: "",
    urgency: "medium" as "low" | "medium" | "high" | "critical",
    website: "",
  });
  const [trackForm, setTrackForm] = useState({ number: "", email: "" });
  const [tracked, setTracked] = useState<Track | null>(null);
  const [accepted, setAccepted] = useState(false);

  function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await portalLoginAction(workspaceId, loginForm);
      if (r.ok) {
        setSession(r.session);
        setMyTickets(r.tickets);
        setForm((prev) => ({ ...prev, name: r.session.name, email: r.session.email }));
        setTab("my");
      } else {
        setError(r.error);
      }
    });
  }

  function handleLogout() {
    start(async () => {
      await portalLogoutAction();
      setSession(null);
      setMyTickets([]);
      setTab("new");
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await portalCreateTicket(workspaceId, form);
      if (r.ok) {
        setCreated({ number: r.number, queueName: r.queueName });
        if (session) {
          const loginRefresh = await portalLoginAction(workspaceId, {
            email: session.email,
            verification: "0000",
          });
          if (loginRefresh.ok) setMyTickets(loginRefresh.tickets);
        }
      } else setError(r.error);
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
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4">
          <div className="flex items-center gap-3">
            {logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoUrl} alt={companyName} className="h-9 w-9 rounded-lg object-contain" />
            ) : (
              <span className="flex h-9 w-9 items-center justify-center rounded-lg text-white" style={{ backgroundColor: primaryColor }}>
                <LifeBuoy className="h-5 w-5" />
              </span>
            )}
            <div>
              <div className="text-base font-bold text-zinc-900">{companyName}</div>
              <div className="text-xs text-zinc-500">Portal do cliente</div>
            </div>
          </div>

          {session && (
            <div className="flex items-center gap-2 text-xs">
              <div className="text-right hidden sm:block">
                <div className="font-semibold text-zinc-900">{session.name}</div>
                <div className="text-[11px] text-zinc-500">{session.companyName || session.email}</div>
              </div>
              <button type="button" onClick={handleLogout} className="btn-secondary px-2.5 py-1.5 text-xs">
                <LogOut className="h-3.5 w-3.5" /> Sair
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 px-4 py-8">
        <p className="text-sm text-zinc-600">{greeting}</p>

        {/* Card de Autenticação quando não logado */}
        {!session && (
          <form onSubmit={handleLogin} className="card space-y-3 border-brand-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <Lock className="h-4 w-4 text-brand-600" /> Identifique-se para abrir e acompanhar suas demandas
              </div>
              <label className="flex items-center gap-1.5 text-xs text-zinc-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={loginForm.isSignup}
                  onChange={(e) => setLoginForm({ ...loginForm, isSignup: e.target.checked })}
                />
                Primeiro acesso
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {loginForm.isSignup && (
                <input
                  required
                  className="input text-sm"
                  placeholder="Seu nome completo *"
                  value={loginForm.name}
                  onChange={(e) => setLoginForm({ ...loginForm, name: e.target.value })}
                />
              )}
              <input
                type="email"
                required
                className="input text-sm"
                placeholder="Seu e-mail cadastrado *"
                value={loginForm.email}
                onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
              />
              <input
                required
                className="input text-sm"
                placeholder="Telefone (últimos 4+ dígitos) ou CPF/CNPJ *"
                value={loginForm.verification}
                onChange={(e) => setLoginForm({ ...loginForm, verification: e.target.value })}
              />
              <button type="submit" disabled={pending} className="btn-primary justify-center text-xs sm:col-span-3 sm:w-fit">
                {pending ? "Validando..." : "Entrar no Portal"}
              </button>
            </div>
          </form>
        )}

        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1" role="tablist">
          {session && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === "my"}
              onClick={() => { setTab("my"); setError(null); }}
              className={`flex-1 rounded-md px-3 py-2 text-sm ${tab === "my" ? "bg-white font-medium shadow-xs" : "text-zinc-600"}`}
            >
              Meus chamados ({myTickets.length})
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={tab === "new"}
            onClick={() => { setTab("new"); setError(null); }}
            className={`flex-1 rounded-md px-3 py-2 text-sm ${tab === "new" ? "bg-white font-medium shadow-xs" : "text-zinc-600"}`}
          >
            Abrir solicitação
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "track"}
            onClick={() => { setTab("track"); setError(null); }}
            className={`flex-1 rounded-md px-3 py-2 text-sm ${tab === "track" ? "bg-white font-medium shadow-xs" : "text-zinc-600"}`}
          >
            Acompanhar por protocolo
          </button>
        </div>

        {error && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

        {tab === "my" && session && (
          <div className="space-y-3">
            {myTickets.length === 0 ? (
              <div className="card p-8 text-center text-sm text-zinc-500">
                Você ainda não possui chamados registrados. Clique em <strong>Abrir solicitação</strong>.
              </div>
            ) : (
              myTickets.map((t) => (
                <div key={t.id} className="card space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Ticket className="h-4 w-4 text-brand-600" />
                      <span className="text-sm font-bold text-zinc-900">#{t.number} · {t.subject}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      {t.queueName && (
                        <span className="rounded bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700">{t.queueName}</span>
                      )}
                      <span className="rounded bg-brand-50 px-2 py-0.5 font-semibold text-brand-700">{t.statusLabel}</span>
                      <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-zinc-600">{t.priority}</span>
                    </div>
                  </div>
                  {t.updates.length > 0 && (
                    <div className="space-y-1 border-t border-zinc-100 pt-2 text-xs text-zinc-600">
                      {t.updates.slice(-3).map((u, idx) => (
                        <div key={idx} className="flex justify-between gap-2">
                          <span>{u.content}</span>
                          <span className="shrink-0 text-[10px] text-zinc-400">
                            {new Date(u.created_at).toLocaleDateString("pt-BR")}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === "new" && (created ? (
          <div className="card space-y-2 p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
            <h2 className="text-lg font-semibold">Solicitação registrada!</h2>
            <p className="text-sm text-zinc-600">
              Seu chamado é o <strong>#{created.number}</strong> e foi direcionado automaticamente para a equipe{" "}
              <strong>{created.queueName}</strong>.
            </p>
            <button
              type="button"
              className="btn-secondary mt-2"
              onClick={() => {
                setCreated(null);
                setForm((prev) => ({ ...prev, subject: "", description: "" }));
              }}
            >
              Abrir outra solicitação
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="card space-y-3 p-6">
            {!session && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block"><span className="label">Seu nome *</span><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
                <label className="block"><span className="label">Seu e-mail *</span><input type="email" className="input" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
              </div>
            )}
            <label className="block"><span className="label">Assunto *</span><input className="input" required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Ex.: Lâmpada queimada, vazamento de água, ar-condicionado..." /></label>
            <label className="block"><span className="label">Descrição detalhada *</span><textarea rows={4} className="input" required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Informe o local/loja e o que está ocorrendo para direcionarmos à equipe técnica correta..." /></label>
            <label className="block">
              <span className="label">Urgência</span>
              <select className="input" value={form.urgency} onChange={(e) => setForm({ ...form, urgency: e.target.value as "low" | "medium" | "high" | "critical" })}>
                <option value="low">Baixa</option>
                <option value="medium">Média</option>
                <option value="high">Alta</option>
                <option value="critical">Crítica (emergência)</option>
              </select>
            </label>
            <input type="text" name="website" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
            <label className="flex items-start gap-2 text-xs text-zinc-600">
              <input type="checkbox" required checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5" />
              <span>
                Concordo com o uso dos meus dados para atendimento desta solicitação{privacyUrl ? <> conforme a <a href={privacyUrl} target="_blank" rel="noreferrer" className="underline">Política de Privacidade</a></> : ""}.
              </span>
            </label>
            <button type="submit" disabled={pending || !accepted} className="btn-primary"><Send className="h-4 w-4" /> Enviar solicitação</button>
          </form>
        ))}

        {tab === "track" && (
          <div className="space-y-4">
            <form onSubmit={track} className="card grid gap-3 p-5 sm:grid-cols-3">
              <label className="block"><span className="label">Número do chamado</span><input type="number" className="input" required value={trackForm.number} onChange={(e) => setTrackForm({ ...trackForm, number: e.target.value })} /></label>
              <label className="block"><span className="label">E-mail de abertura</span><input type="email" className="input" required value={trackForm.email} onChange={(e) => setTrackForm({ ...trackForm, email: e.target.value })} /></label>
              <div className="flex items-end"><button type="submit" disabled={pending} className="btn-primary w-full"><Search className="h-4 w-4" /> Consultar</button></div>
            </form>
            {tracked && (
              <div className="card space-y-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-zinc-900">#{tracked.number} — {tracked.subject}</h2>
                  <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">{tracked.status}</span>
                </div>
                <div className="space-y-2 border-t border-zinc-100 pt-3">
                  {tracked.updates.map((u, i) => (
                    <div key={i} className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-700">
                      <div>{u.content}</div>
                      <div className="mt-1 text-[11px] text-zinc-400">{new Date(u.created_at).toLocaleString("pt-BR")}</div>
                    </div>
                  ))}
                  {tracked.updates.length === 0 && <p className="text-xs text-zinc-400">Sem atualizações públicas ainda.</p>}
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
