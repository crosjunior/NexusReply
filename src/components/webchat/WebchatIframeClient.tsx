"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquare, Send } from "lucide-react";

interface ChatMsg {
  id: string;
  direction: "in" | "out";
  text: string;
}

interface WidgetCfg {
  enabled: boolean;
  title: string;
  greeting: string;
  primaryColor: string;
  avatarUrl: string | null;
  whatsappBridgeEnabled: boolean;
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    const raw = await res.text();
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function createVisitorId(publicKey: string): string {
  const storageKey = `nx_webchat_vid_${publicKey}`;
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing && existing.length >= 6) return existing;
    const generated = Math.random().toString(36).slice(2) + Date.now().toString(36);
    window.localStorage.setItem(storageKey, generated);
    return generated;
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

export function WebchatIframeClient({ publicKey }: { publicKey: string }) {
  const [cfg, setCfg] = useState<WidgetCfg | null>(null);
  const [visitorId, setVisitorId] = useState<string>("");
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!publicKey) return;
    const vid = createVisitorId(publicKey);
    setVisitorId(vid);

    fetch(`/api/public/webchat/config?key=${encodeURIComponent(publicKey)}`)
      .then((r) => parseJsonSafe<WidgetCfg>(r))
      .then((data) => {
        if (data) setCfg(data);
        else setCfg({ enabled: false, title: "Chat", greeting: "", primaryColor: "#4f46e5", avatarUrl: null, whatsappBridgeEnabled: false });
      })
      .catch(() => setCfg({ enabled: false, title: "Chat", greeting: "", primaryColor: "#4f46e5", avatarUrl: null, whatsappBridgeEnabled: false }));

    fetch(`/api/public/webchat/message?key=${encodeURIComponent(publicKey)}&visitorId=${encodeURIComponent(vid)}`)
      .then((r) => parseJsonSafe<{ messages?: Array<{ id: string; direction: "in" | "out"; text?: string | null }> }>(r))
      .then((data) => {
        if (Array.isArray(data?.messages)) {
          setMsgs(
            data.messages
              .filter((m) => m.text)
              .map((m) => ({ id: m.id, direction: m.direction, text: String(m.text) })),
          );
        }
      })
      .catch(() => {});
  }, [publicKey]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, sending]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending || !publicKey) return;
    const activeVisitorId = visitorId || createVisitorId(publicKey);
    if (!visitorId) setVisitorId(activeVisitorId);

    setDraft("");
    setError(null);
    setSending(true);
    setMsgs((prev) => [...prev, { id: `tmp-${Date.now()}`, direction: "in", text }]);

    try {
      const res = await fetch("/api/public/webchat/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: publicKey, visitorId: activeVisitorId, text }),
      });
      const json = await parseJsonSafe<{ ok?: boolean; reply?: string | null; visitorId?: string; error?: string }>(res);
      if (!res.ok) {
        setError(json?.error || "O servidor não conseguiu responder agora. Tente novamente em instantes.");
      } else {
        if (json?.visitorId) setVisitorId(json.visitorId);
        if (json?.reply) {
          setMsgs((prev) => [...prev, { id: `bot-${Date.now()}`, direction: "out", text: json.reply! }]);
        }
      }
    } catch {
      setError("Sem conexão com o servidor. Verifique sua internet e tente novamente.");
    } finally {
      setSending(false);
    }
  }

  async function handleWhatsappBridge() {
    if (!publicKey || !visitorId) return;
    setError(null);
    try {
      const res = await fetch("/api/public/webchat/bridge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: publicKey, visitorId }),
      });
      const json = await parseJsonSafe<{ whatsappUrl?: string; error?: string }>(res);
      if (!res.ok || !json?.whatsappUrl) {
        setError(json?.error || "Envie uma mensagem primeiro para continuar no WhatsApp.");
        return;
      }
      window.open(json.whatsappUrl, "_blank", "noopener,noreferrer");
    } catch {
      setError("Não foi possível gerar o link do WhatsApp.");
    }
  }

  if (!publicKey || (cfg && !cfg.enabled)) {
    return (
      <div className="flex h-screen items-center justify-center bg-zinc-50 p-6 text-center text-xs text-zinc-500">
        Chat temporariamente indisponível.
      </div>
    );
  }

  const color = cfg?.primaryColor || "#4f46e5";

  return (
    <div className="flex h-screen flex-col bg-white">
      <header className="flex items-center justify-between gap-2 px-4 py-3 text-white" style={{ backgroundColor: color }}>
        <div className="flex items-center gap-2 min-w-0">
          {cfg?.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cfg.avatarUrl} alt="" className="h-8 w-8 rounded-full object-cover" />
          ) : (
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20">
              <MessageSquare className="h-4 w-4" />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold">{cfg?.title || "Atendimento Online"}</h1>
            <p className="text-[11px] text-white/80">Online agora</p>
          </div>
        </div>
        {cfg?.whatsappBridgeEnabled && (
          <button
            type="button"
            onClick={handleWhatsappBridge}
            className="shrink-0 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-600"
          >
            Continuar no WhatsApp
          </button>
        )}
      </header>

      <div className="flex-1 space-y-2.5 overflow-y-auto bg-zinc-50 p-3 text-xs">
        {cfg?.greeting && (
          <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-zinc-800 shadow-xs">
            {cfg.greeting}
          </div>
        )}
        {msgs.map((m) => (
          <div key={m.id} className={`flex ${m.direction === "in" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 shadow-xs ${
                m.direction === "in" ? "rounded-tr-sm text-white" : "rounded-tl-sm bg-white text-zinc-800"
              }`}
              style={m.direction === "in" ? { backgroundColor: color } : undefined}
            >
              {m.text}
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-zinc-400 shadow-xs">
              Digitando...
            </div>
          </div>
        )}
        {error && <p className="text-center text-[11px] text-red-600">{error}</p>}
        <div ref={endRef} />
      </div>

      <form onSubmit={handleSend} className="flex items-center gap-2 border-t border-zinc-200 bg-white p-2.5">
        <input
          className="flex-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-400"
          placeholder="Digite sua mensagem..."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={sending}
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-white disabled:opacity-50"
          style={{ backgroundColor: color }}
          aria-label="Enviar mensagem"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
