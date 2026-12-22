"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Bot,
  ExternalLink,
  Globe,
  Loader2,
  Lock,
  Send,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  listWorkspaceMessagesAction,
  markRead,
  sendAgentMessage,
} from "@/app/app/actions";
import { FormattedChatText } from "@/components/chat/FormattedChatText";
import { InstagramIcon, WhatsAppIcon } from "@/components/icons/ChannelIcons";
import type { ChatDrawerTarget, QuickReplyTemplate } from "@/lib/dashboard/types";

interface DrawerMessage {
  id: string;
  conversation_id: string;
  direction: "in" | "out";
  source: string;
  kind: string;
  text: string | null;
  created_at: string;
}

const DEFAULT_QUICK_REPLIES = [
  {
    id: "qr-book",
    label: "+ Enviar Book Comercial",
    content:
      "Olá! Segue nosso Book Comercial atualizado com todas as opções de áreas, plantas e mix do empreendimento. Qual metragem ideal você busca?",
  },
  {
    id: "qr-meeting-form",
    label: "+ Link Formulário Reunião",
    content:
      "Perfeito! Para confirmar sua reunião e direcionar ao executivo ideal da sua marca, preencha este formulário rápido: /agendar/confirmar",
  },
];

function ChannelPill({ channel }: { channel: string }) {
  const ch = channel.toLowerCase();
  if (ch === "whatsapp") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
        <WhatsAppIcon className="h-3 w-3" /> WhatsApp
      </span>
    );
  }
  if (ch === "instagram") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-pink-50 px-2 py-0.5 text-[11px] font-semibold text-pink-700 dark:bg-pink-500/15 dark:text-pink-300">
        <InstagramIcon className="h-3 w-3" /> Instagram
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-cyan-electric">
      <Globe className="h-3 w-3" /> Site
    </span>
  );
}

/**
 * Drawer Lateral de Chat Omnichannel (Seção 4).
 * Reutiliza as actions de Inbox existentes (listWorkspaceMessagesAction, sendAgentMessage, markRead),
 * FormattedChatText e Supabase Realtime para responder sem sair do dashboard.
 */
export function OmnichannelChatDrawer({
  target,
  readOnly = false,
  quickTemplates = [],
  inboxHref = "/app/inbox",
  onClose,
  onMessageSent,
}: {
  target: ChatDrawerTarget | null;
  readOnly?: boolean;
  quickTemplates?: QuickReplyTemplate[];
  inboxHref?: string;
  onClose: () => void;
  onMessageSent?: () => void;
}) {
  const [messages, setMessages] = useState<DrawerMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadMessages = useCallback(async (convId: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await listWorkspaceMessagesAction(convId);
      if (res.ok) {
        setMessages(res.data as DrawerMessage[]);
      } else {
        setError(res.error);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!target) {
      setMessages([]);
      setDraft("");
      setError(null);
      return;
    }

    void loadMessages(target.conversationId);
    if (!readOnly) {
      void markRead(target.conversationId).catch(() => undefined);
    }

    const supabase = createClient();
    const channel = supabase
      .channel(`drawer-conv-${target.conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${target.conversationId}`,
        },
        (payload) => {
          const next = payload.new as DrawerMessage;
          setMessages((prev) => (prev.some((m) => m.id === next.id) ? prev : [...prev, next]));
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [target, readOnly, loadMessages]);

  useEffect(() => {
    if (bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length]);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [target, onClose]);

  if (!target) return null;

  const handleSend = async (customText?: string) => {
    if (readOnly || sending) return;
    const body = (customText ?? draft).trim();
    if (!body) return;
    setSending(true);
    setError(null);
    try {
      const res = await sendAgentMessage(target.conversationId, body);
      if (!res.ok) {
        setError(res.error || "Não foi possível enviar a mensagem.");
        return;
      }
      if (!customText) setDraft("");
      await loadMessages(target.conversationId);
      onMessageSent?.();
    } finally {
      setSending(false);
    }
  };

  const initials = target.leadName
    .split(" ")
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-navy-950/50 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-lg flex-col border-l border-gray-200 bg-white shadow-2xl dark:border-gray-800 dark:bg-charcoal-950"
        onClick={(e) => e.stopPropagation()}
        aria-label="Drawer de Chat Omnichannel"
      >
        {/* Cabeçalho */}
        <div className="border-b border-gray-200 bg-gray-50/70 px-5 py-4 dark:border-gray-800 dark:bg-navy-950/60">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-navy-900 text-sm font-bold text-cyan-electric">
                {initials || <User className="h-5 w-5" />}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate text-sm font-bold text-navy-900 dark:text-white">
                    {target.leadName}
                  </h3>
                  <ChannelPill channel={target.channel} />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400">
                  {target.brandInfo && <span className="font-medium text-gray-700 dark:text-gray-300">{target.brandInfo}</span>}
                  {typeof target.leadScore === "number" && target.leadScore > 0 && (
                    <span className="rounded bg-brand-50 px-1.5 py-0.5 font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-cyan-electric">
                      Score {target.leadScore}
                    </span>
                  )}
                  {target.dealStage && (
                    <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium text-gray-600 dark:bg-white/10 dark:text-gray-300">
                      {target.dealStage}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <Link
                href={`${inboxHref}?conv=${target.conversationId}`}
                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 transition hover:border-brand-300 hover:text-brand-600 dark:border-gray-700 dark:bg-charcoal-900 dark:text-gray-300"
                title="Abrir conversa completa no Inbox"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Inbox
              </Link>
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-200/70 hover:text-gray-700 dark:hover:bg-white/10 dark:hover:text-white"
                aria-label="Fechar chat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {target.handoffReason && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-warning-200 bg-warning-50/80 px-3 py-2 text-xs text-warning-800 dark:border-warning-500/30 dark:bg-warning-500/10 dark:text-warning-300">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div className="min-w-0">
                <span className="font-semibold">Resumo Milla IA: </span>
                <span>{target.handoffReason}</span>
              </div>
            </div>
          )}
        </div>

        {/* Timeline de Mensagens */}
        <div className="flex-1 space-y-3 overflow-y-auto bg-gray-50/50 px-5 py-4 dark:bg-charcoal-950">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2 text-xs text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin text-brand-500" />
              Carregando histórico da conversa...
            </div>
          ) : messages.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-gray-400">
              Nenhuma mensagem registrada nesta conversa ainda.
            </div>
          ) : (
            messages.map((m) => {
              const isSystem = m.source === "system" || m.kind === "system";
              if (isSystem) {
                return (
                  <div key={m.id} className="flex justify-center">
                    <div className="max-w-[90%] rounded-full border border-warning-200 bg-warning-50 px-3 py-1 text-center text-[11px] font-medium text-warning-800 dark:border-warning-500/30 dark:bg-warning-500/15 dark:text-warning-300">
                      {m.text || "Alerta de sistema"}
                    </div>
                  </div>
                );
              }

              const isLead = m.direction === "in";
              const isHumanAgent = m.direction === "out" && m.source === "agent";
              const isAiBot = m.direction === "out" && !isHumanAgent;
              const timeStr = new Date(m.created_at).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
              });

              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${isLead ? "items-start" : "items-end"}`}
                >
                  <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                    {isLead && <span>{target.leadName}</span>}
                    {isAiBot && (
                      <span className="inline-flex items-center gap-1 text-brand-600 dark:text-cyan-electric">
                        <Bot className="h-3 w-3" /> Milla IA
                      </span>
                    )}
                    {isHumanAgent && (
                      <span className="text-navy-700 dark:text-gray-300">Atendente Humano</span>
                    )}
                    <span>· {timeStr}</span>
                  </div>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs shadow-theme-xs ${
                      isLead
                        ? "rounded-tl-sm border border-gray-200 bg-white text-gray-800 dark:border-gray-800 dark:bg-charcoal-900 dark:text-gray-100"
                        : isAiBot
                          ? "rounded-tr-sm border border-brand-200 bg-brand-50 text-navy-900 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-gray-100"
                          : "rounded-tr-sm bg-navy-900 text-white dark:bg-brand-600"
                    }`}
                  >
                    <FormattedChatText
                      text={m.text || "[Mídia / Anexo]"}
                      contactName={target.leadName}
                      variant={isHumanAgent ? "dark" : "light"}
                    />
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Erro */}
        {error && (
          <div className="border-t border-error-200 bg-error-50 px-5 py-2 text-xs font-medium text-error-700 dark:border-error-500/30 dark:bg-error-500/15 dark:text-error-300">
            {error}
          </div>
        )}

        {/* Respostas Rápidas + Composer */}
        {readOnly ? (
          <div className="flex items-center gap-2 border-t border-gray-200 bg-gray-50 px-5 py-3.5 text-xs text-gray-500 dark:border-gray-800 dark:bg-navy-950/60 dark:text-gray-400">
            <Lock className="h-4 w-4 shrink-0 text-gray-400" />
            <span>Visualização em modo somente leitura (Diretoria).</span>
          </div>
        ) : (
          <div className="border-t border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-charcoal-900">
            {/* Botões de 1 clique */}
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {DEFAULT_QUICK_REPLIES.map((qr) => (
                <button
                  key={qr.id}
                  type="button"
                  disabled={sending}
                  onClick={() => setDraft(qr.content)}
                  className="cursor-pointer rounded-full border border-brand-200 bg-brand-50/70 px-2.5 py-1 text-[11px] font-semibold text-brand-700 transition hover:bg-brand-100 disabled:opacity-50 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-cyan-electric"
                >
                  {qr.label}
                </button>
              ))}
              {quickTemplates.slice(0, 3).map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={sending}
                  onClick={() => setDraft(tpl.content)}
                  className="cursor-pointer rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-[11px] font-medium text-gray-700 transition hover:border-brand-300 hover:text-brand-600 disabled:opacity-50 dark:border-gray-700 dark:bg-charcoal-800 dark:text-gray-300"
                >
                  + {tpl.name}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="flex items-end gap-2"
            >
              <textarea
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="Digite sua resposta humana (limpa o alerta da IA automaticamente)..."
                className="flex-1 resize-none rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs text-navy-900 focus:border-brand-500 focus:outline-none dark:border-gray-700 dark:bg-charcoal-950 dark:text-white"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="btn-navy h-10 shrink-0 px-4 text-xs disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4 text-cyan-electric" />}
                Enviar
              </button>
            </form>
          </div>
        )}
      </aside>
    </div>
  );
}
