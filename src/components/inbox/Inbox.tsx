"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowLeft, Bot, Send, User, CheckCheck, FileText } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { markRead, sendAgentMessage, setConversationStatus } from "@/app/app/actions";
import { applyTemplateVariables } from "@/lib/contacts/constants";

interface Conv {
  id: string;
  status: "bot" | "human" | "closed";
  channel?: "instagram" | "whatsapp";
  last_message_at: string;
  last_message_preview: string | null;
  unread_count: number;
  contacts: {
    id: string;
    username: string | null;
    name: string | null;
    phone_number?: string | null;
    email?: string | null;
    company?: string | null;
    channel?: "instagram" | "whatsapp" | "manual";
    profile_pic: string | null;
    tags: string[];
    last_interaction_at: string | null;
  } | null;
}

interface Msg {
  id: string;
  conversation_id: string;
  direction: "in" | "out";
  source: string;
  kind: string;
  text: string | null;
  payload: { buttons?: { title: string }[]; quickReplies?: { title: string }[] } | null;
  created_at: string;
}

interface QuickTemplate {
  id: string;
  name: string;
  channel: string;
  content: string;
}

const FILTERS = [
  { key: "all", label: "Todas" },
  { key: "human", label: "Humano" },
  { key: "bot", label: "Bot" },
  { key: "closed", label: "Fechadas" },
] as const;

const CHANNEL_FILTERS = [
  { key: "all", label: "Todos" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "instagram", label: "Instagram" },
] as const;

function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "agora";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

export function WhatsAppIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-label="WhatsApp">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2zm5.79 14.12c-.24.68-1.41 1.3-1.95 1.38-.52.08-1.18.11-1.91-.12-.44-.14-1-.33-1.72-.64-3.03-1.31-5.01-4.37-5.16-4.57-.15-.2-1.23-1.64-1.23-3.13 0-1.49.78-2.22 1.05-2.52.27-.3.6-.38.8-.38h.58c.19 0 .44-.07.69.52.25.6.86 2.1.94 2.25.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.17-.31.39-.45.52-.15.15-.3.31-.13.61.18.3.78 1.29 1.68 2.09 1.15 1.03 2.13 1.35 2.43 1.5.3.15.48.13.66-.08.18-.2.76-.88.96-1.18.2-.3.4-.25.68-.15.28.1 1.76.83 2.06.98.3.15.5.22.58.35.07.12.07.72-.17 1.4z" />
    </svg>
  );
}

export function InstagramIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className={className} aria-label="Instagram">
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
    </svg>
  );
}

function isWaConversation(c: Conv) {
  return c.channel === "whatsapp" || c.contacts?.channel === "whatsapp";
}

export function Inbox({ workspaceId }: { workspaceId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [convs, setConvs] = useState<Conv[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const [channelFilter, setChannelFilter] = useState<(typeof CHANNEL_FILTERS)[number]["key"]>("all");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<QuickTemplate[]>([]);
  const [showTemplates, setShowTemplates] = useState(false);
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  const activeRef = useRef<string | null>(null);
  activeRef.current = activeId;

  const loadConvs = useCallback(async () => {
    let q = supabase
      .from("conversations")
      .select("id, status, channel, last_message_at, last_message_preview, unread_count, contacts(id, username, name, phone_number, channel, profile_pic, tags, last_interaction_at)")
      .eq("workspace_id", workspaceId)
      .order("last_message_at", { ascending: false })
      .limit(150);
    if (filter !== "all") q = q.eq("status", filter);
    const { data } = await q;
    setConvs((data as unknown as Conv[]) ?? []);
  }, [supabase, workspaceId, filter]);

  const loadMsgs = useCallback(
    async (id: string) => {
      const { data } = await supabase
        .from("messages")
        .select("id, conversation_id, direction, source, kind, text, payload, created_at")
        .eq("conversation_id", id)
        .order("created_at", { ascending: true })
        .limit(300);
      setMsgs((data as Msg[]) ?? []);
    },
    [supabase],
  );

  useEffect(() => {
    loadConvs();
  }, [loadConvs]);

  useEffect(() => {
    supabase
      .from("message_templates")
      .select("id, name, channel, content")
      .eq("workspace_id", workspaceId)
      .order("name", { ascending: true })
      .then(({ data, error: tplErr }) => {
        if (!tplErr && data) setTemplates(data as QuickTemplate[]);
      });
  }, [supabase, workspaceId]);

  useEffect(() => {
    if (!activeId) return;
    loadMsgs(activeId);
    markRead(activeId);
  }, [activeId, loadMsgs]);

  // Realtime: novas mensagens e mudanças nas conversas
  useEffect(() => {
    const ch = supabase
      .channel(`inbox:${workspaceId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `workspace_id=eq.${workspaceId}` }, (p) => {
        const m = p.new as Msg;
        if (m.conversation_id === activeRef.current) setMsgs((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
        loadConvs();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "conversations", filter: `workspace_id=eq.${workspaceId}` }, () => loadConvs())
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, workspaceId, loadConvs]);

  useEffect(() => {
    end.current?.scrollIntoView();
  }, [msgs]);

  const filteredConvs = useMemo(() => {
    if (channelFilter === "all") return convs;
    return convs.filter((c) => (channelFilter === "whatsapp" ? isWaConversation(c) : !isWaConversation(c)));
  }, [convs, channelFilter]);

  const waCount = useMemo(() => convs.filter((c) => isWaConversation(c)).length, [convs]);
  const igCount = convs.length - waCount;

  const active = convs.find((c) => c.id === activeId);
  const isWa = active ? isWaConversation(active) : false;
  const lastUser = active?.contacts?.last_interaction_at ? new Date(active.contacts.last_interaction_at).getTime() : 0;
  const windowState = isWa
    ? "open"
    : Date.now() - lastUser < 24 * 3600_000
      ? "open"
      : Date.now() - lastUser < 7 * 86400_000
        ? "agent"
        : "closed";

  const channelTemplates = useMemo(
    () => templates.filter((t) => t.channel === "all" || t.channel === (isWa ? "whatsapp" : "instagram")),
    [templates, isWa],
  );

  function send() {
    if (!activeId || !draft.trim()) return;
    const text = draft;
    setDraft("");
    setError(null);
    start(async () => {
      const r = await sendAgentMessage(activeId, text);
      if (!r.ok) {
        setError(r.error ?? "Erro ao enviar mensagem");
        setDraft(text);
      }
      loadMsgs(activeId);
    });
  }

  function getContactDisplay(c: Conv) {
    if (isWaConversation(c)) {
      return c.contacts?.name || c.contacts?.phone_number || "WhatsApp";
    }
    return c.contacts?.username ? `@${c.contacts.username}` : (c.contacts?.name ?? "Usuário");
  }

  return (
    <div className="flex h-[calc(100dvh-4rem)] md:h-full">
      {/* Lista */}
      <section className={`w-full flex-col border-r border-zinc-200 bg-white md:flex md:w-84 ${activeId ? "hidden" : "flex"}`}>
        <div className="border-b border-zinc-200 p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-semibold">Inbox</h1>
            <span className="text-[11px] text-zinc-400">{filteredConvs.length} conversas</span>
          </div>

          {/* Seletor de Canal: Todos / WhatsApp / Instagram */}
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-1">
            {CHANNEL_FILTERS.map((cf) => {
              const activeCh = channelFilter === cf.key;
              const count = cf.key === "all" ? convs.length : cf.key === "whatsapp" ? waCount : igCount;
              return (
                <button
                  key={cf.key}
                  type="button"
                  onClick={() => setChannelFilter(cf.key)}
                  className={`flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition ${
                    activeCh ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-600 hover:text-zinc-900"
                  }`}
                >
                  {cf.key === "whatsapp" && <WhatsAppIcon className="h-3.5 w-3.5 text-emerald-600" />}
                  {cf.key === "instagram" && <InstagramIcon className="h-3.5 w-3.5 text-pink-600" />}
                  <span>{cf.label}</span>
                  <span className="text-[10px] opacity-60">({count})</span>
                </button>
              );
            })}
          </div>

          {/* Filtro por Status */}
          <div className="flex gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={`rounded-full px-2.5 py-1 text-xs ${filter === f.key ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-600"}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <ul className="flex-1 overflow-y-auto">
          {filteredConvs.length === 0 && <li className="p-6 text-center text-sm text-zinc-500">Nenhuma conversa.</li>}
          {filteredConvs.map((c) => {
            const isContactWa = isWaConversation(c);
            return (
              <li key={c.id}>
                <button
                  onClick={() => setActiveId(c.id)}
                  className={`flex w-full items-center gap-3 border-b border-zinc-100 px-3 py-3 text-left hover:bg-zinc-50 ${activeId === c.id ? "bg-brand-50" : ""}`}
                >
                  <Avatar src={c.contacts?.profile_pic} name={getContactDisplay(c)} isWa={isContactWa} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        title={isContactWa ? "WhatsApp" : "Instagram"}
                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                          isContactWa ? "bg-emerald-100 text-emerald-700" : "bg-pink-100 text-pink-600"
                        }`}
                      >
                        {isContactWa ? <WhatsAppIcon className="h-2.5 w-2.5" /> : <InstagramIcon className="h-2.5 w-2.5" />}
                      </span>
                      <span className="truncate text-sm font-medium">{getContactDisplay(c)}</span>
                      <span className="ml-auto shrink-0 text-[11px] text-zinc-400">{timeAgo(c.last_message_at)}</span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="truncate text-xs text-zinc-500">{c.last_message_preview}</span>
                      {c.status === "human" && <span className="shrink-0 rounded bg-amber-100 px-1 text-[10px] text-amber-800">humano</span>}
                      {c.unread_count > 0 && (
                        <span className="ml-auto shrink-0 rounded-full bg-brand-600 px-1.5 text-[10px] text-white">{c.unread_count}</span>
                      )}
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Conversa */}
      <section className={`min-w-0 flex-1 flex-col bg-zinc-50 ${activeId ? "flex" : "hidden md:flex"}`}>
        {!active ? (
          <div className="m-auto text-sm text-zinc-500">Selecione uma conversa</div>
        ) : (
          <>
            <header className="flex items-center gap-2 border-b border-zinc-200 bg-white px-3 py-2">
              <button className="btn-ghost px-2 md:hidden" onClick={() => setActiveId(null)} aria-label="Voltar">
                <ArrowLeft className="h-4 w-4" />
              </button>
              <Avatar src={active.contacts?.profile_pic} name={getContactDisplay(active)} isWa={isWa} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{getContactDisplay(active)}</span>
                  {isWa ? (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                      <WhatsAppIcon className="h-3 w-3" /> WhatsApp
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-pink-100 px-1.5 py-0.5 text-[10px] font-semibold text-pink-800">
                      <InstagramIcon className="h-3 w-3" /> Instagram
                    </span>
                  )}
                </div>
                <div className="truncate text-[11px] text-zinc-500">
                  {isWa && active.contacts?.phone_number && `${active.contacts.phone_number} · `}
                  {active.contacts?.tags?.length ? active.contacts.tags.join(" · ") : (active.contacts?.name ?? "")}
                </div>
              </div>
              {active.status === "bot" ? (
                <button className="btn-secondary text-xs" disabled={pending} onClick={() => start(() => setConversationStatus(active.id, "human").then(loadConvs))}>
                  <User className="h-4 w-4" /> Assumir
                </button>
              ) : (
                <button className="btn-secondary text-xs" disabled={pending} onClick={() => start(() => setConversationStatus(active.id, "bot").then(loadConvs))}>
                  <Bot className="h-4 w-4" /> Devolver ao bot
                </button>
              )}
              {active.status !== "closed" && (
                <button className="btn-ghost px-2" title="Fechar conversa" onClick={() => start(() => setConversationStatus(active.id, "closed").then(loadConvs))}>
                  <CheckCheck className="h-4 w-4" />
                </button>
              )}
            </header>

            <div className="flex-1 space-y-2 overflow-y-auto p-4">
              {msgs.map((m) =>
                m.source === "system" ? (
                  <p key={m.id} className="text-center text-[11px] text-zinc-500">{m.text}</p>
                ) : (
                  <div key={m.id} className={`flex ${m.direction === "out" ? "justify-end" : ""}`}>
                    <div className="max-w-[75%]">
                      <div
                        className={`whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${
                          m.direction === "out"
                            ? m.source === "agent"
                              ? "rounded-br-sm bg-zinc-900 text-white"
                              : isWa
                              ? "rounded-br-sm bg-emerald-600 text-white"
                              : "rounded-br-sm bg-brand-600 text-white"
                            : m.kind === "comment"
                              ? "rounded-bl-sm border border-dashed border-zinc-300 bg-white"
                              : "rounded-bl-sm bg-white shadow-sm"
                        }`}
                      >
                        {m.kind === "comment" && <span className="mb-0.5 block text-[10px] text-zinc-400">comentou no post</span>}
                        {m.text || `[${m.kind}]`}
                        {m.payload?.buttons?.map((b, i) => (
                          <span key={i} className="mt-1 block rounded-md bg-white/15 px-2 py-0.5 text-center text-xs">{b.title}</span>
                        ))}
                      </div>
                      <div className={`mt-0.5 text-[10px] text-zinc-400 ${m.direction === "out" ? "text-right" : ""}`}>
                        {m.direction === "out" ? (m.source === "agent" ? "equipe · " : "bot · ") : ""}
                        {new Date(m.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                      </div>
                    </div>
                  </div>
                ),
              )}
              <div ref={end} />
            </div>

            <div className="border-t border-zinc-200 bg-white p-3">
              {windowState !== "open" && (
                <p className="mb-2 rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                  {windowState === "agent"
                    ? "Fora da janela de 24h: envio só como atendimento humano (até 7 dias)."
                    : "Mais de 7 dias sem interação: o canal não permite envio sem template oficial."}
                </p>
              )}

              {showTemplates && channelTemplates.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 p-2">
                  {channelTemplates.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setDraft(applyTemplateVariables(t.content, active.contacts ?? {}));
                        setShowTemplates(false);
                      }}
                      className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:border-brand-300 hover:bg-brand-50"
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
              )}

              {error && <p className="mb-2 text-xs text-red-600">{error}</p>}
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  send();
                }}
              >
                {channelTemplates.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowTemplates((v) => !v)}
                    title="Templates rápidos"
                    className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                      showTemplates ? "border-brand-400 bg-brand-50 text-brand-700" : "border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50"
                    }`}
                  >
                    <FileText className="h-4 w-4" />
                  </button>
                )}
                <input
                  className="input flex-1"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={isWa ? "Responder no WhatsApp como equipe..." : "Responder no Instagram como equipe..."}
                  disabled={windowState === "closed"}
                />
                <button
                  className={`px-3 py-2 rounded-lg text-white font-medium text-sm flex items-center justify-center transition-colors ${
                    isWa ? "bg-emerald-600 hover:bg-emerald-700" : "btn-primary"
                  }`}
                  disabled={pending || windowState === "closed"}
                  aria-label="Enviar"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function Avatar({ src, name, isWa }: { src?: string | null; name?: string | null; isWa?: boolean }) {
  return (
    <div className="relative shrink-0">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-9 w-9 rounded-full object-cover" />
      ) : (
        <div
          className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold ${
            isWa ? "bg-emerald-100 text-emerald-700" : "bg-purple-100 text-purple-700"
          }`}
        >
          {(name ?? "?").slice(0, 1).toUpperCase()}
        </div>
      )}
      <span
        className={`absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-white ${
          isWa ? "bg-emerald-500 text-white" : "bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 text-white"
        }`}
      >
        {isWa ? <WhatsAppIcon className="h-2.5 w-2.5" /> : <InstagramIcon className="h-2.5 w-2.5" />}
      </span>
    </div>
  );
}
