"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowUpRight,
  Bot,
  CheckCheck,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Globe,
  Inbox as InboxIcon,
  Kanban,
  Layers,
  LayoutGrid,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Send,
  Ticket,
  Trash2,
  User,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  listWorkspaceConversationsAction,
  listWorkspaceMessagesAction,
  markRead,
  sendAgentMessage,
  setConversationStatus,
} from "@/app/app/actions";
import {
  archiveConversationAction,
  deleteConversationAction,
  loadInboxCrmContext,
  quickDealFromInbox,
  quickTicketFromInbox,
  updateConversationRouting,
  type InboxCrmContext,
} from "@/app/app/inbox/context-actions";
import { applyTemplateVariables } from "@/lib/contacts/constants";
import { fmtMoney } from "@/lib/crm/format";
import { AREA_META, SERVICE_AREAS, resolveConversationArea, type ServiceArea } from "@/lib/crm/areas";
import { useConfirm } from "@/context/ConfirmContext";
import { useSidebar } from "@/context/SidebarContext";
import { InstagramIcon, WhatsAppIcon } from "@/components/icons/ChannelIcons";
import { FormattedChatText } from "@/components/chat/FormattedChatText";

export { InstagramIcon, WhatsAppIcon };

export interface InboxQueue {
  id: string;
  name: string;
  area?: string | null;
  description?: string | null;
}

export interface InboxConv {
  id: string;
  workspace_id?: string;
  status: "bot" | "human" | "closed";
  bot_paused_until?: string | null;
  channel?: "instagram" | "whatsapp" | "site";
  area?: string | null;
  queue_id?: string | null;
  conv_tags?: string[] | null;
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
    channel?: "instagram" | "whatsapp" | "manual" | "site";
    profile_pic: string | null;
    tags: string[];
    last_interaction_at: string | null;
    opted_out_at?: string | null;
  } | null;
}

type Conv = InboxConv;

export interface InboxMsg {
  id: string;
  conversation_id: string;
  direction: "in" | "out";
  source: string;
  kind: string;
  text: string | null;
  payload: { buttons?: { title: string }[]; quickReplies?: { title: string }[] } | null;
  created_at: string;
}

type Msg = InboxMsg;

export interface InboxTemplate {
  id: string;
  name: string;
  channel: string;
  content: string;
}

type QuickTemplate = InboxTemplate;

const FILTERS = [
  { key: "all", label: "Todas" },
  { key: "human", label: "Humano" },
  { key: "no_reply", label: "Sem resposta" },
  { key: "bot", label: "Bot" },
  { key: "closed", label: "Fechadas" },
  { key: "archived", label: "Arquivadas" },
] as const;

function isArchivedConversation(c: Conv) {
  return Array.isArray(c.conv_tags) && c.conv_tags.includes("archived");
}

const CHANNEL_FILTERS = [
  { key: "all", label: "Todos os canais" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "instagram", label: "Instagram" },
  { key: "site", label: "Chatbot do Site" },
] as const;

function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "agora";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function isWaConversation(c: Conv) {
  return c.channel === "whatsapp" || c.contacts?.channel === "whatsapp";
}

function isSiteConversation(c: Conv) {
  return c.channel === "site" || c.contacts?.channel === "site";
}

function formatBotPauseRemaining(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const diffMs = Date.parse(iso) - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return null;
  const totalMin = Math.ceil(diffMs / 60_000);
  if (totalMin < 60) return `${totalMin}min`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hours}h${mins}m` : `${hours}h`;
}

export function Inbox({
  workspaceId,
  workspaceIds,
  viewMode = "company",
  companyNameById = {},
  initialArea = "all",
  initialQueueId = null,
  initialConversationId = null,
  queues = [],
  initialConversations,
  initialTemplates,
  initialMessages,
  isAdmin = false,
  relationshipEnabled = true,
}: {
  workspaceId: string;
  workspaceIds?: string[];
  viewMode?: "company" | "workspace";
  companyNameById?: Record<string, string>;
  initialArea?: ServiceArea | "all";
  initialQueueId?: string | null;
  initialConversationId?: string | null;
  queues?: InboxQueue[];
  initialConversations?: InboxConv[];
  initialTemplates?: InboxTemplate[];
  initialMessages?: InboxMsg[];
  isAdmin?: boolean;
  relationshipEnabled?: boolean;
}) {
  const availableAreas: readonly ServiceArea[] = relationshipEnabled ? SERVICE_AREAS : ["commercial"];
  const effectiveWorkspaceIds = useMemo(
    () => (workspaceIds && workspaceIds.length > 0 ? workspaceIds : [workspaceId]),
    [workspaceIds, workspaceId],
  );
  const useServerWorkspaceLoader = viewMode === "workspace" || effectiveWorkspaceIds.length > 1;
  const confirmDialog = useConfirm();
  const { setSidebarExpanded } = useSidebar();
  const supabase = useMemo(() => createClient(), []);
  const [convs, setConvs] = useState<Conv[]>(() => initialConversations ?? []);
  const [areaFilter, setAreaFilter] = useState<ServiceArea | "all">(initialArea);
  const [queueFilter, setQueueFilter] = useState<string>(initialQueueId ?? "all");
  const [pageLimit, setPageLimit] = useState(150);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const [channelFilter, setChannelFilter] = useState<(typeof CHANNEL_FILTERS)[number]["key"]>("all");
  const [activeId, setActiveId] = useState<string | null>(initialConversationId ?? null);
  const [leadsCollapsed, setLeadsCollapsed] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>(() => initialMessages ?? []);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<QuickTemplate[]>(() => initialTemplates ?? []);
  const hydratedConvsRef = useRef(initialConversations !== undefined);
  const hydratedTemplatesRef = useRef(initialTemplates !== undefined);
  const hydratedMsgsConvIdRef = useRef<string | null>(
    initialConversationId && initialMessages && initialMessages.length > 0 ? initialConversationId : null,
  );
  const realtimeRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showContext, setShowContext] = useState(false);
  const contextHoverRef = useRef(false);
  const contextPinnedRef = useRef(false);
  const contextAutoCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [crmCtx, setCrmCtx] = useState<InboxCrmContext | null>(null);
  const [quickMode, setQuickMode] = useState<"deal" | "ticket" | null>(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickValue, setQuickValue] = useState("0");
  const [quickMsg, setQuickMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  const activeRef = useRef<string | null>(null);
  const hasAreaColRef = useRef(true);
  const hasP3ColsRef = useRef(true);
  activeRef.current = activeId;

  // Ao entrar no Inbox, recolhe o menu lateral esquerdo para ampliar a área de atendimento
  useEffect(() => {
    setSidebarExpanded(false, false);
  }, [setSidebarExpanded]);

  const clearContextAutoClose = useCallback(() => {
    if (contextAutoCloseTimerRef.current) {
      clearTimeout(contextAutoCloseTimerRef.current);
      contextAutoCloseTimerRef.current = null;
    }
  }, []);

  const scheduleContextAutoClose = useCallback(() => {
    clearContextAutoClose();
    if (contextHoverRef.current || contextPinnedRef.current) return;
    contextAutoCloseTimerRef.current = setTimeout(() => {
      if (!contextHoverRef.current && !contextPinnedRef.current) {
        setShowContext(false);
      }
    }, 3000);
  }, [clearContextAutoClose]);

  const handleToggleContext = useCallback(() => {
    clearContextAutoClose();
    setShowContext((prev) => {
      const next = !prev;
      contextPinnedRef.current = next;
      return next;
    });
  }, [clearContextAutoClose]);

  useEffect(() => {
    setAreaFilter(initialArea);
    setQueueFilter(initialQueueId ?? "all");
    const urlConv =
      initialConversationId ??
      (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("conversation") : null);
    setActiveId(urlConv || null);
  }, [initialArea, initialQueueId, initialConversationId]);

  const loadConvs = useCallback(async () => {
    if (useServerWorkspaceLoader) {
      const res = await listWorkspaceConversationsAction({
        workspaceIds: effectiveWorkspaceIds,
        filter: "all",
        queueId: queueFilter,
        limit: pageLimit,
        targetConversationId: activeRef.current,
      });
      if (res.ok) {
        setConvs((res.data as unknown as Conv[]) ?? []);
      }
      return;
    }

    const buildCols = (withArea: boolean, withP3: boolean) => {
      const convParts = [
        "id",
        "workspace_id",
        "status",
        ...(withP3 ? ["bot_paused_until"] : []),
        "channel",
        ...(withArea ? ["area"] : []),
        "queue_id",
        "conv_tags",
        "last_message_at",
        "last_message_preview",
        "unread_count",
      ];
      const contactParts = [
        "id",
        "username",
        "name",
        "phone_number",
        "channel",
        "profile_pic",
        "tags",
        "last_interaction_at",
        ...(withP3 ? ["opted_out_at"] : []),
      ];
      return `${convParts.join(", ")}, contacts(${contactParts.join(", ")})`;
    };

    const buildQuery = (withArea: boolean, withP3: boolean) => {
      const cols = buildCols(withArea, withP3);
      let q = supabase
        .from("conversations")
        .select(cols)
        .eq("workspace_id", workspaceId)
        .order("last_message_at", { ascending: false })
        .limit(pageLimit);
      if (queueFilter !== "all") q = q.eq("queue_id", queueFilter);
      return q;
    };

    let res = await buildQuery(hasAreaColRef.current, hasP3ColsRef.current);
    if (res.error && (hasAreaColRef.current || hasP3ColsRef.current)) {
      const errMsg = res.error.message ?? "";
      if (hasP3ColsRef.current && /(bot_paused_until|opted_out_at)/i.test(errMsg)) {
        hasP3ColsRef.current = false;
      } else if (hasAreaColRef.current && /\barea\b/i.test(errMsg)) {
        hasAreaColRef.current = false;
      } else {
        hasP3ColsRef.current = false;
        hasAreaColRef.current = false;
      }
      res = await buildQuery(hasAreaColRef.current, hasP3ColsRef.current);
      if (res.error && (hasAreaColRef.current || hasP3ColsRef.current)) {
        hasAreaColRef.current = false;
        hasP3ColsRef.current = false;
        res = await buildQuery(false, false);
      }
    }
    let list = (res.data as unknown as Conv[]) ?? [];

    const targetId = activeRef.current;
    if (targetId && !list.some((c) => c.id === targetId)) {
      const cols = buildCols(hasAreaColRef.current, hasP3ColsRef.current);
      const { data: targeted } = await supabase
        .from("conversations")
        .select(cols)
        .eq("workspace_id", workspaceId)
        .eq("id", targetId)
        .maybeSingle();
      if (targeted) {
        list = [targeted as unknown as Conv, ...list];
      }
    }

    setConvs(list);
  }, [supabase, workspaceId, queueFilter, pageLimit, useServerWorkspaceLoader, effectiveWorkspaceIds]);

  const loadMsgs = useCallback(
    async (id: string) => {
      if (useServerWorkspaceLoader) {
        const res = await listWorkspaceMessagesAction(id);
        if (res.ok) {
          setMsgs((res.data as Msg[]) ?? []);
        }
        return;
      }
      const { data } = await supabase
        .from("messages")
        .select("id, conversation_id, direction, source, kind, text, payload, created_at")
        .eq("conversation_id", id)
        .order("created_at", { ascending: true })
        .limit(300);
      setMsgs((data as Msg[]) ?? []);
    },
    [supabase, useServerWorkspaceLoader],
  );

  useEffect(() => {
    if (hydratedConvsRef.current) {
      hydratedConvsRef.current = false;
      return;
    }
    loadConvs();
  }, [loadConvs]);

  useEffect(() => {
    if (hydratedTemplatesRef.current) {
      hydratedTemplatesRef.current = false;
      return;
    }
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
    if (hydratedMsgsConvIdRef.current === activeId) {
      hydratedMsgsConvIdRef.current = null;
      markRead(activeId);
      return;
    }
    loadMsgs(activeId);
    markRead(activeId);
  }, [activeId, loadMsgs]);

  // Realtime: novas mensagens e mudanças nas conversas (com debounce de 350ms para evitar tempestade de reloads)
  useEffect(() => {
    const scheduleConvsReload = () => {
      if (realtimeRefreshTimerRef.current) clearTimeout(realtimeRefreshTimerRef.current);
      realtimeRefreshTimerRef.current = setTimeout(() => {
        loadConvs();
      }, 350);
    };

    const ch = supabase
      .channel(`inbox:${workspaceId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `workspace_id=eq.${workspaceId}` }, (p) => {
        const m = p.new as Msg;
        if (m.conversation_id === activeRef.current) setMsgs((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
        scheduleConvsReload();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "conversations", filter: `workspace_id=eq.${workspaceId}` }, () => scheduleConvsReload())
      .subscribe();

    return () => {
      if (realtimeRefreshTimerRef.current) {
        clearTimeout(realtimeRefreshTimerRef.current);
        realtimeRefreshTimerRef.current = null;
      }
      supabase.removeChannel(ch);
    };
  }, [supabase, workspaceId, loadConvs]);

  useEffect(() => {
    end.current?.scrollIntoView();
  }, [msgs]);

  const queueMap = useMemo(() => new Map(queues.map((q) => [q.id, q])), [queues]);

  // Conversas filtradas por canal (respeitando se a aba atual é arquivadas ou ativas)
  const channelCountBase = useMemo(() => {
    const byArchive = filter === "archived"
      ? convs.filter((c) => isArchivedConversation(c))
      : convs.filter((c) => !isArchivedConversation(c));
    if (areaFilter === "all") return byArchive;
    return byArchive.filter((c) => resolveConversationArea(c) === areaFilter);
  }, [convs, filter, areaFilter]);

  const channelCounts = useMemo(() => {
    let whatsapp = 0;
    let site = 0;
    let instagram = 0;
    for (const c of channelCountBase) {
      if (isWaConversation(c)) whatsapp++;
      else if (isSiteConversation(c)) site++;
      else instagram++;
    }
    return {
      all: channelCountBase.length,
      whatsapp,
      instagram,
      site,
    };
  }, [channelCountBase]);

  // Conversas filtradas por canal e área (base para contagem exata de cada tipo de atendimento)
  const scopedByChannelAndArea = useMemo(() => {
    return convs.filter((c) => {
      if (channelFilter === "whatsapp" && !isWaConversation(c)) return false;
      if (channelFilter === "site" && !isSiteConversation(c)) return false;
      if (channelFilter === "instagram" && (isWaConversation(c) || isSiteConversation(c))) return false;
      if (areaFilter !== "all" && resolveConversationArea(c) !== areaFilter) return false;
      return true;
    });
  }, [convs, channelFilter, areaFilter]);

  const statusCounts = useMemo(() => {
    const counts: Record<(typeof FILTERS)[number]["key"], number> = {
      all: 0,
      human: 0,
      no_reply: 0,
      bot: 0,
      closed: 0,
      archived: 0,
    };
    for (const c of scopedByChannelAndArea) {
      if (isArchivedConversation(c)) {
        counts.archived++;
        continue;
      }
      counts.all++;
      if (c.status === "human") {
        counts.human++;
        if (c.unread_count > 0) counts.no_reply++;
      } else if (c.status === "bot") {
        counts.bot++;
      } else if (c.status === "closed") {
        counts.closed++;
      }
    }
    return counts;
  }, [scopedByChannelAndArea]);

  const filteredConvs = useMemo(() => {
    return scopedByChannelAndArea.filter((c) => {
      const archived = isArchivedConversation(c);
      if (filter === "archived") return archived;
      if (archived) return false;
      if (filter === "all") return true;
      if (filter === "no_reply") return c.status === "human" && c.unread_count > 0;
      return c.status === filter;
    });
  }, [scopedByChannelAndArea, filter]);

  const active = convs.find((c) => c.id === activeId);
  const activeArea: ServiceArea = active ? resolveConversationArea(active) : areaFilter === "all" ? "commercial" : areaFilter;
  const isWa = active ? isWaConversation(active) : false;

  // Painel Visão 360°: vem aberto no desktop ao abrir/trocar de conversa e fecha em 3s se o mouse não estiver sobre ele
  useEffect(() => {
    clearContextAutoClose();
    contextPinnedRef.current = false;
    contextHoverRef.current = false;
    if (!active?.id) {
      setShowContext(false);
      return;
    }
    if (typeof window !== "undefined" && window.innerWidth >= 1024) {
      setShowContext(true);
      scheduleContextAutoClose();
    } else {
      setShowContext(false);
    }
    return () => {
      clearContextAutoClose();
    };
  }, [active?.id, clearContextAutoClose, scheduleContextAutoClose]);

  const refreshCrmContext = useCallback(async (contactId?: string, area?: ServiceArea) => {
    if (!contactId) {
      setCrmCtx(null);
      return;
    }
    const res = await loadInboxCrmContext(contactId, area);
    if (res.ok && res.data) setCrmCtx(res.data);
  }, []);

  const activeContactId = active?.contacts?.id;
  const activeResolvedArea = active ? resolveConversationArea(active) : undefined;
  useEffect(() => {
    setQuickMode(null);
    setQuickMsg(null);
    refreshCrmContext(activeContactId, activeResolvedArea);
  }, [active?.id, activeContactId, activeResolvedArea, refreshCrmContext]);
  const isSite = active ? isSiteConversation(active) : false;
  const lastUser = active?.contacts?.last_interaction_at ? new Date(active.contacts.last_interaction_at).getTime() : 0;
  const windowState = isWa || isSite
    ? "open"
    : Date.now() - lastUser < 24 * 3600_000
      ? "open"
      : Date.now() - lastUser < 7 * 86400_000
        ? "agent"
        : "closed";

  const channelTemplates = useMemo(
    () =>
      templates.filter(
        (t) =>
          t.channel === "all" ||
          (isSite ? t.channel === "site" : t.channel === (isWa ? "whatsapp" : "instagram")),
      ),
    [templates, isWa, isSite],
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
      } else {
        loadConvs();
      }
      loadMsgs(activeId);
    });
  }

  function getContactDisplay(c: Conv) {
    if (isWaConversation(c)) {
      return c.contacts?.name || c.contacts?.phone_number || "WhatsApp";
    }
    if (isSiteConversation(c)) {
      return c.contacts?.name || "Visitante do Site";
    }
    return c.contacts?.username ? `@${c.contacts.username}` : (c.contacts?.name ?? "Usuário");
  }

  async function handleArchiveConv(conv: Conv, archived: boolean) {
    const ok = await confirmDialog(
      archived
        ? {
            title: "Arquivar conversa",
            description: `Deseja arquivar a conversa com ${getContactDisplay(conv)}?\nEla será movida para a aba Arquivadas e poderá ser restaurada quando precisar.`,
            confirmLabel: "Arquivar conversa",
            cancelLabel: "Cancelar",
            danger: false,
          }
        : {
            title: "Restaurar conversa",
            description: `Deseja restaurar a conversa com ${getContactDisplay(conv)} para a caixa principal?`,
            confirmLabel: "Restaurar conversa",
            cancelLabel: "Cancelar",
            danger: false,
          },
    );
    if (!ok) return;
    setError(null);
    start(async () => {
      const res = await archiveConversationAction(conv.id, archived);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (activeId === conv.id) setActiveId(null);
      await loadConvs();
    });
  }

  async function handleDeleteConv(conv: Conv) {
    if (!isAdmin) return;
    const ok = await confirmDialog({
      title: "Excluir conversa permanentemente",
      description: `Excluir permanentemente a conversa com ${getContactDisplay(conv)}?\nEsta ação não pode ser desfeita.`,
      confirmLabel: "Excluir conversa",
      danger: true,
    });
    if (!ok) return;
    setError(null);
    start(async () => {
      const res = await deleteConversationAction(conv.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (activeId === conv.id) setActiveId(null);
      await loadConvs();
    });
  }

  return (
    <div className="relative flex h-[calc(100dvh-7.5rem)] overflow-hidden md:h-[calc(100dvh-3.5rem)]">
      {/* Rail recolhido do painel de leads (Desktop) */}
      {leadsCollapsed && (
        <aside className="hidden w-12 shrink-0 flex-col items-center gap-3 border-r border-zinc-200 bg-white py-3 md:flex">
          <button
            type="button"
            onClick={() => setLeadsCollapsed(false)}
            title="Expandir lista de leads"
            aria-label="Expandir lista de leads"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand-300 bg-brand-50 text-brand-700 shadow-2xs transition hover:bg-brand-100"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
          <span
            title={`${filteredConvs.length} conversas`}
            className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-bold text-zinc-700"
          >
            {filteredConvs.length}
          </span>
        </aside>
      )}

      {/* Lista de leads / conversas */}
      <section
        className={`w-full flex-col border-r border-zinc-200 bg-white ${
          leadsCollapsed
            ? activeId
              ? "hidden"
              : "flex md:hidden"
            : activeId
              ? "hidden md:flex md:w-84"
              : "flex md:w-84"
        }`}
      >
        <div className="space-y-2.5 border-b border-zinc-200 p-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="truncate text-lg font-semibold">
              {areaFilter === "all" ? "Inbox" : `Inbox · ${AREA_META[areaFilter].shortLabel}`}
            </h1>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="text-[11px] text-zinc-400">{filteredConvs.length} conversas</span>
              <button
                type="button"
                onClick={() => setLeadsCollapsed(true)}
                title="Recolher lista de leads"
                aria-label="Recolher lista de leads"
                className="hidden h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-600 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 md:inline-flex"
              >
                <PanelLeftClose className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Filtro por Fila Operacional */}
          {relationshipEnabled && queues.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <select
                value={queueFilter}
                onChange={(e) => setQueueFilter(e.target.value)}
                aria-label="Filtrar por fila"
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-medium text-zinc-700"
              >
                <option value="all">Todas as filas / equipes</option>
                {queues
                  .filter((q) => areaFilter === "all" || !q.area || q.area === areaFilter)
                  .map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.name}
                    </option>
                  ))}
              </select>
            </div>
          )}

          {/* Seletor de Canal: somente ícones + tooltip com nome do canal */}
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-zinc-100 p-1">
            {CHANNEL_FILTERS.map((cf, idx) => {
              const activeCh = channelFilter === cf.key;
              const count = channelCounts[cf.key];
              const tooltipText = `${cf.label} (${count})`;
              const tipPos =
                idx === 0
                  ? "left-0"
                  : idx === CHANNEL_FILTERS.length - 1
                    ? "right-0"
                    : "left-1/2 -translate-x-1/2";
              return (
                <button
                  key={cf.key}
                  type="button"
                  onClick={() => setChannelFilter(cf.key)}
                  title={tooltipText}
                  aria-label={tooltipText}
                  className={`group/tip relative flex items-center justify-center rounded-md py-1.5 transition ${
                    activeCh
                      ? "bg-white text-zinc-900 shadow-xs ring-1 ring-zinc-200/80"
                      : "text-zinc-500 hover:bg-white/60 hover:text-zinc-900"
                  }`}
                >
                  {cf.key === "all" && <LayoutGrid className="h-4 w-4" />}
                  {cf.key === "whatsapp" && <WhatsAppIcon className="h-4 w-4 text-emerald-600" />}
                  {cf.key === "instagram" && <InstagramIcon className="h-4 w-4 text-pink-600" />}
                  {cf.key === "site" && <Globe className="h-4 w-4 text-indigo-600" />}
                  <span
                    className={`pointer-events-none absolute -bottom-8 z-30 whitespace-nowrap rounded-md bg-zinc-900 px-2 py-1 text-[10px] font-medium text-white opacity-0 shadow-md transition-opacity group-hover/tip:opacity-100 ${tipPos}`}
                  >
                    {tooltipText}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Seletor de Área abaixo dos canais (oculto quando módulo Relacionamento estiver desativado) */}
          {relationshipEnabled && (
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1">
            <button
              type="button"
              onClick={() => setAreaFilter("all")}
              className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-[11px] font-semibold transition ${
                areaFilter === "all"
                  ? "bg-white text-zinc-900 shadow-xs ring-1 ring-zinc-200/80"
                  : "text-zinc-600 hover:bg-white/60 hover:text-zinc-900"
              }`}
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-400" />
              <span>Todas as áreas</span>
            </button>
            {availableAreas.map((ak) => {
              const meta = AREA_META[ak];
              const isSelected = areaFilter === ak;
              return (
                <button
                  key={ak}
                  type="button"
                  onClick={() => setAreaFilter(ak)}
                  className={`flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1.5 text-[11px] font-semibold transition ${
                    isSelected
                      ? "bg-white text-zinc-900 shadow-xs ring-1 ring-zinc-200/80"
                      : "text-zinc-600 hover:bg-white/60 hover:text-zinc-900"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotClass}`} />
                  <span>{meta.shortLabel}</span>
                </button>
              );
            })}
          </div>
          )}

          {/* Filtro por Tipo de Atendimento: ícone contextual + quantidade total (sem texto) + tooltip */}
          <div className="grid grid-cols-6 gap-1">
            {FILTERS.map((f, idx) => {
              const isSelected = filter === f.key;
              const count = statusCounts[f.key];
              const tooltipText = `${f.label} (${count})`;
              const tipPos =
                idx === 0
                  ? "left-0"
                  : idx === FILTERS.length - 1
                    ? "right-0"
                    : "left-1/2 -translate-x-1/2";
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilter(f.key)}
                  title={tooltipText}
                  aria-label={tooltipText}
                  className={`group/tip relative flex flex-col items-center justify-center gap-0.5 rounded-lg border py-1.5 text-[10px] font-bold transition ${
                    isSelected
                      ? "border-zinc-900 bg-zinc-900 text-white shadow-xs"
                      : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 hover:bg-white hover:text-zinc-900"
                  }`}
                >
                  {f.key === "all" && <InboxIcon className="h-3.5 w-3.5" />}
                  {f.key === "human" && <User className="h-3.5 w-3.5" />}
                  {f.key === "no_reply" && <Clock className="h-3.5 w-3.5" />}
                  {f.key === "bot" && <Bot className="h-3.5 w-3.5" />}
                  {f.key === "closed" && <CheckCircle2 className="h-3.5 w-3.5" />}
                  {f.key === "archived" && <Archive className="h-3.5 w-3.5" />}
                  <span className="leading-none">{count}</span>
                  <span
                    className={`pointer-events-none absolute -top-8 z-30 whitespace-nowrap rounded-md bg-zinc-900 px-2 py-1 text-[10px] font-medium text-white opacity-0 shadow-md transition-opacity group-hover/tip:opacity-100 ${tipPos}`}
                  >
                    {tooltipText}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <ul className="flex-1 overflow-y-auto">
          {filteredConvs.length === 0 && <li className="p-6 text-center text-sm text-zinc-500">Nenhuma conversa.</li>}
          {filteredConvs.map((c) => {
            const isContactWa = isWaConversation(c);
            const isContactSite = isSiteConversation(c);
            const isSelected = activeId === c.id;
            const convArea = resolveConversationArea(c);
            const areaMeta = AREA_META[convArea];
            const convQueue = c.queue_id ? queueMap.get(c.queue_id) : undefined;
            const archived = isArchivedConversation(c);
            return (
              <li key={c.id} className="group relative border-b border-zinc-100">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveId(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveId(c.id);
                    }
                  }}
                  className={`flex w-full cursor-pointer items-center gap-3 px-3 py-3 text-left hover:bg-zinc-50 ${isSelected ? "bg-brand-50" : ""}`}
                >
                  <Avatar src={c.contacts?.profile_pic} name={getContactDisplay(c)} isWa={isContactWa} isSite={isContactSite} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        title={isContactWa ? "WhatsApp" : isContactSite ? "Chatbot do Site" : "Instagram"}
                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                          isContactWa
                            ? "bg-emerald-100 text-emerald-700"
                            : isContactSite
                              ? "bg-indigo-100 text-indigo-700"
                              : "bg-pink-100 text-pink-600"
                        }`}
                      >
                        {isContactWa ? (
                          <WhatsAppIcon className="h-2.5 w-2.5" />
                        ) : isContactSite ? (
                          <Globe className="h-2.5 w-2.5" />
                        ) : (
                          <InstagramIcon className="h-2.5 w-2.5" />
                        )}
                      </span>
                      <span className="truncate text-sm font-medium">{getContactDisplay(c)}</span>
                      <span className="ml-auto shrink-0 text-[11px] text-zinc-400">{timeAgo(c.last_message_at)}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      {viewMode === "workspace" && c.workspace_id && companyNameById[c.workspace_id] && (
                        <span className="truncate rounded bg-sky-50 px-1.5 py-0.2 text-[9px] font-semibold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                          {companyNameById[c.workspace_id]}
                        </span>
                      )}
                      <span className={`shrink-0 rounded border px-1.5 py-0.2 text-[9px] font-semibold ${areaMeta.badgeClass}`}>
                        {areaMeta.tagLabel}
                      </span>
                      {convQueue && (
                        <span className="truncate rounded bg-zinc-100 px-1.5 py-0.2 text-[9px] font-medium text-zinc-600">
                          {convQueue.name}
                        </span>
                      )}
                      {c.contacts?.opted_out_at && (
                        <span className="shrink-0 rounded bg-red-100 px-1 text-[10px] font-semibold text-red-700">
                          Saiu (LGPD)
                        </span>
                      )}
                      {c.status === "human" && !c.contacts?.opted_out_at && (
                        <span className="shrink-0 rounded bg-amber-100 px-1 text-[10px] text-amber-800">
                          {formatBotPauseRemaining(c.bot_paused_until)
                            ? `Pausado · ${formatBotPauseRemaining(c.bot_paused_until)}`
                            : "humano"}
                        </span>
                      )}
                      {c.unread_count > 0 && (
                        <span className="ml-auto shrink-0 rounded-full bg-brand-600 px-1.5 text-[10px] text-white">{c.unread_count}</span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-zinc-500">{c.last_message_preview}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={pending}
                          title={archived ? "Restaurar conversa" : "Arquivar conversa"}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleArchiveConv(c, !archived);
                          }}
                          className="rounded border border-zinc-200 bg-white p-1 text-zinc-500 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700"
                        >
                          {archived ? <ArchiveRestore className="h-3 w-3" /> : <Archive className="h-3 w-3" />}
                        </button>
                        {isAdmin && isSelected && (
                          <button
                            type="button"
                            disabled={pending}
                            title="Excluir conversa permanentemente"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteConv(c);
                            }}
                            className="rounded border border-red-200 bg-red-50 p-1 text-red-600 hover:bg-red-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
          {convs.length >= pageLimit && (
            <li className="p-3 text-center">
              <button
                type="button"
                onClick={() => setPageLimit((p) => p + 50)}
                className="btn-secondary w-full justify-center text-xs"
              >
                Carregar mais conversas (+50)
              </button>
            </li>
          )}
        </ul>
      </section>

      {/* Conversa */}
      <section className={`min-w-0 flex-1 flex-col bg-zinc-50 ${activeId ? "flex" : "hidden md:flex"}`}>
        {!active ? (
          <div className="m-auto flex flex-col items-center gap-2 text-sm text-zinc-500">
            <span>Selecione uma conversa</span>
            {leadsCollapsed && (
              <button
                type="button"
                onClick={() => setLeadsCollapsed(false)}
                className="btn-secondary hidden text-xs md:inline-flex"
              >
                <PanelLeftOpen className="h-3.5 w-3.5" /> Expandir lista de leads
              </button>
            )}
          </div>
        ) : (
          <>
            <header className="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-white px-3 py-2">
              <button className="btn-ghost px-2 md:hidden" onClick={() => setActiveId(null)} aria-label="Voltar">
                <ArrowLeft className="h-4 w-4" />
              </button>
              {leadsCollapsed && (
                <button
                  type="button"
                  onClick={() => setLeadsCollapsed(false)}
                  title="Expandir lista de leads"
                  aria-label="Expandir lista de leads"
                  className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 md:inline-flex"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
              )}
              <Avatar src={active.contacts?.profile_pic} name={getContactDisplay(active)} isWa={isWa} isSite={isSite} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-medium">{getContactDisplay(active)}</span>
                  <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${AREA_META[activeArea].badgeClass}`}>
                    {AREA_META[activeArea].tagLabel}
                  </span>
                  {isWa ? (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                      <WhatsAppIcon className="h-3 w-3" /> WhatsApp
                    </span>
                  ) : isSite ? (
                    <span className="inline-flex items-center gap-1 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                      <Globe className="h-3 w-3" /> Site
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-pink-100 px-1.5 py-0.5 text-[10px] font-semibold text-pink-800">
                      <InstagramIcon className="h-3 w-3" /> Instagram
                    </span>
                  )}
                  {active.contacts?.opted_out_at && (
                    <span className="inline-flex items-center rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                      Saiu (LGPD)
                    </span>
                  )}
                  {active.status === "human" && !active.contacts?.opted_out_at && (
                    <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                      {formatBotPauseRemaining(active.bot_paused_until)
                        ? `Bot pausado · ${formatBotPauseRemaining(active.bot_paused_until)}`
                        : "Bot pausado (humano)"}
                    </span>
                  )}
                </div>
                <div className="truncate text-[11px] text-zinc-500">
                  {[
                    isWa && active.contacts?.phone_number ? active.contacts.phone_number : null,
                    active.contacts?.company ? active.contacts.company : null,
                    active.contacts?.email ? active.contacts.email : null,
                    active.contacts?.tags?.length ? active.contacts.tags.join(" · ") : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || (active.contacts?.name ?? "")}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {active.status === "bot" ? (
                  <button className="btn-secondary text-xs" disabled={pending} onClick={() => start(() => setConversationStatus(active.id, "human").then(loadConvs))}>
                    <User className="h-4 w-4" /> <span className="hidden sm:inline">Assumir</span>
                  </button>
                ) : (
                  <button className="btn-secondary text-xs" disabled={pending} onClick={() => start(() => setConversationStatus(active.id, "bot").then(loadConvs))}>
                    <Bot className="h-4 w-4" /> <span className="hidden sm:inline">Devolver ao bot</span>
                  </button>
                )}
                {active.status !== "closed" && (
                  <button className="btn-ghost px-2" title="Fechar conversa" onClick={() => start(() => setConversationStatus(active.id, "closed").then(loadConvs))}>
                    <CheckCheck className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  className="btn-ghost px-2"
                  disabled={pending}
                  title={isArchivedConversation(active) ? "Restaurar conversa" : "Arquivar conversa"}
                  onClick={() => void handleArchiveConv(active, !isArchivedConversation(active))}
                >
                  {isArchivedConversation(active) ? <ArchiveRestore className="h-4 w-4 text-amber-700" /> : <Archive className="h-4 w-4" />}
                </button>
                {active.contacts && (
                  <button
                    type="button"
                    onClick={handleToggleContext}
                    title={showContext ? "Recolher Visão 360°" : "Expandir Visão 360°"}
                    aria-label={showContext ? "Recolher Visão 360°" : "Expandir Visão 360°"}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                      showContext
                        ? "border-brand-600 bg-brand-600 text-white shadow-sm ring-2 ring-brand-200 hover:bg-brand-700"
                        : "border-brand-400 bg-brand-50 text-brand-700 shadow-xs ring-1 ring-brand-200 hover:bg-brand-100"
                    }`}
                  >
                    {showContext ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
                    <span className="hidden sm:inline">Visão 360°</span>
                    <span className="sm:hidden">360°</span>
                  </button>
                )}
              </div>
            </header>

            <div className="flex-1 space-y-2 overflow-y-auto p-4">
              {msgs.map((m) =>
                m.source === "system" ? (
                  <p key={m.id} className="text-center text-[11px] text-zinc-500">{m.text}</p>
                ) : (
                  <div key={m.id} className={`flex ${m.direction === "out" ? "justify-end" : ""}`}>
                    <div className="max-w-[75%]">
                      <div
                        className={`rounded-2xl px-3 py-2 text-sm ${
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
                        {m.text ? (
                          <FormattedChatText
                            text={m.text}
                            contactName={active.contacts?.name}
                            variant={m.direction === "out" ? "dark" : "light"}
                          />
                        ) : (
                          `[${m.kind}]`
                        )}
                        {m.payload?.buttons?.map((b, i) => (
                          <span key={i} className="mt-1 block rounded-md bg-white/15 px-2 py-0.5 text-center text-xs">{b.title}</span>
                        ))}
                      </div>
                      <div className={`mt-0.5 text-[10px] text-zinc-400 ${m.direction === "out" ? "text-right" : ""}`}>
                        {m.direction === "out"
                          ? m.source === "system"
                            ? "sistema · "
                            : m.source === "agent"
                              ? "equipe · "
                              : "bot · "
                          : ""}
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
                  placeholder={
                    isWa
                      ? "Responder no WhatsApp como equipe..."
                      : isSite
                        ? "Responder no chat do site como equipe..."
                        : "Responder no Instagram como equipe..."
                  }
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

      {active && showContext && active.contacts && (
        <>
          <div
            onClick={handleToggleContext}
            className="fixed inset-0 z-30 bg-black/30 lg:hidden"
            aria-hidden="true"
          />
          <aside
            onMouseEnter={() => {
              contextHoverRef.current = true;
              clearContextAutoClose();
            }}
            onMouseLeave={() => {
              contextHoverRef.current = false;
              if (!contextPinnedRef.current && typeof window !== "undefined" && window.innerWidth >= 1024) {
                scheduleContextAutoClose();
              }
            }}
            className="fixed inset-y-0 right-0 z-40 flex w-[min(20rem,90vw)] shrink-0 flex-col overflow-y-auto border-l border-zinc-200 bg-white p-4 shadow-2xl lg:static lg:z-auto lg:w-80 lg:shadow-none"
          >
            <div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-3">
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase text-zinc-400">
                  {activeArea === "public"
                    ? "Contexto do Visitante"
                    : activeArea === "relationship"
                      ? "Relacionamento B2B"
                      : "Visão CRM 360°"}
                </div>
                <div className="truncate text-sm font-bold text-zinc-900">{getContactDisplay(active)}</div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <a
                  href={`/app/contacts/${active.contacts.id}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-50"
                >
                  360° <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={handleToggleContext}
                  title="Recolher Visão 360°"
                  aria-label="Recolher Visão 360°"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

          <div className="space-y-4 py-3 text-xs">
            {/* Roteamento: Área + Fila Operacional */}
            <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[10px] font-bold uppercase text-zinc-500">Classificação & Fila</div>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={activeArea}
                  disabled={pending}
                  onChange={(e) => {
                    const nextArea = e.target.value as ServiceArea;
                    start(async () => {
                      await updateConversationRouting({
                        conversationId: active.id,
                        area: nextArea,
                        queueId: active.queue_id ?? null,
                      });
                      await loadConvs();
                    });
                  }}
                  aria-label="Área do atendimento"
                  className="rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-[11px] font-medium text-zinc-800"
                >
                  {SERVICE_AREAS.map((ak) => (
                    <option key={ak} value={ak}>
                      {AREA_META[ak].shortLabel}
                    </option>
                  ))}
                </select>
                <select
                  value={active.queue_id ?? ""}
                  disabled={pending}
                  onChange={(e) => {
                    const nextQueue = e.target.value || null;
                    start(async () => {
                      await updateConversationRouting({
                        conversationId: active.id,
                        area: activeArea,
                        queueId: nextQueue,
                      });
                      await loadConvs();
                    });
                  }}
                  aria-label="Fila operacional"
                  className="rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-[11px] font-medium text-zinc-800"
                >
                  <option value="">Sem fila</option>
                  {queues.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.name}
                    </option>
                  ))}
                </select>
              </div>
              {activeArea !== "commercial" && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const res = await updateConversationRouting({
                        conversationId: active.id,
                        area: "commercial",
                        queueId: null,
                        promoteToLead: true,
                      });
                      if (res.ok) {
                        setQuickMsg("Atendimento promovido para Lead Comercial!");
                        await Promise.all([loadConvs(), loadMsgs(active.id)]);
                      }
                    })
                  }
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" /> Promover para Lead Comercial
                </button>
              )}
            </div>
            <div className="space-y-1 rounded-xl bg-zinc-50 p-3">
              <div>
                <span className="text-zinc-500">Telefone:</span>{" "}
                <span className="font-medium text-zinc-800">{crmCtx?.contact?.phone_number || active.contacts.phone_number || "—"}</span>
              </div>
              <div>
                <span className="text-zinc-500">E-mail:</span>{" "}
                <span className="font-medium text-zinc-800">{crmCtx?.contact?.email || active.contacts.email || "—"}</span>
              </div>
              <div>
                <span className="text-zinc-500">Empresa:</span>{" "}
                <span className="font-medium text-zinc-800">{crmCtx?.contact?.company || active.contacts.company || "—"}</span>
              </div>
              <div>
                <span className="text-zinc-500">Score IA:</span>{" "}
                <span className="font-bold text-brand-700">{crmCtx?.contact?.score ?? 0}/100</span>
              </div>
            </div>

            <div className={`grid gap-2 ${activeArea === "public" ? "grid-cols-1" : "grid-cols-2"}`}>
              {activeArea !== "public" && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickMode(quickMode === "deal" ? null : "deal");
                    setQuickTitle(`Negócio — ${getContactDisplay(active)}`);
                    setQuickMsg(null);
                  }}
                  className="btn-secondary justify-center text-[11px]"
                >
                  <Plus className="h-3.5 w-3.5" /> Negócio
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setQuickMode(quickMode === "ticket" ? null : "ticket");
                  setQuickTitle(`Atendimento — ${getContactDisplay(active)}`);
                  setQuickMsg(null);
                }}
                className="btn-secondary justify-center text-[11px]"
              >
                <Plus className="h-3.5 w-3.5" /> Chamado
              </button>
            </div>

            {quickMode && (
              <div className="space-y-2 rounded-xl border border-brand-200 bg-brand-50/40 p-3">
                <div className="font-bold text-zinc-900">
                  {quickMode === "deal" ? "Criar Negócio no Funil" : "Abrir Chamado com SLA"}
                </div>
                <input
                  className="input bg-white text-xs"
                  value={quickTitle}
                  onChange={(e) => setQuickTitle(e.target.value)}
                  placeholder={quickMode === "deal" ? "Título do negócio" : "Assunto do chamado"}
                />
                {quickMode === "deal" && (
                  <input
                    type="number"
                    className="input bg-white text-xs"
                    value={quickValue}
                    onChange={(e) => setQuickValue(e.target.value)}
                    placeholder="Valor estimado (R$)"
                  />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      const contactId = active.contacts?.id;
                      if (!contactId || !quickTitle.trim()) return;
                      start(async () => {
                        if (quickMode === "deal") {
                          if (!crmCtx?.defaultPipelineId) return setQuickMsg("Nenhum funil ativo encontrado.");
                          const res = await quickDealFromInbox({
                            title: quickTitle,
                            value: Number(quickValue) || 0,
                            pipelineId: crmCtx.defaultPipelineId,
                            contactId,
                            conversationId: active.id,
                          });
                          if (!res.ok) return setQuickMsg(res.error);
                          setQuickMsg("Negócio criado!");
                        } else {
                          const res = await quickTicketFromInbox({
                            subject: quickTitle,
                            contactId,
                            conversationId: active.id,
                            channel: isWa ? "whatsapp" : "instagram",
                          });
                          if (!res.ok) return setQuickMsg(res.error);
                          setQuickMsg(`Chamado #${res.data?.number} aberto!`);
                        }
                        setQuickMode(null);
                        refreshCrmContext(contactId);
                      });
                    }}
                    className="btn-primary flex-1 justify-center text-xs"
                  >
                    Salvar
                  </button>
                  <button type="button" onClick={() => setQuickMode(null)} className="btn-ghost text-xs">
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            {quickMsg && <div className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-700">{quickMsg}</div>}

            {activeArea !== "public" && (
              <div>
                <div className="mb-1.5 flex items-center gap-1.5 font-bold text-zinc-700">
                  <Kanban className="h-3.5 w-3.5 text-brand-600" /> Negócios ({crmCtx?.deals.length ?? 0})
                </div>
                <div className="space-y-1.5">
                  {(crmCtx?.deals ?? []).map((d) => (
                    <a
                      key={d.id}
                      href={`/app/deals/${d.id}`}
                      className="block rounded-lg border border-zinc-200 p-2 hover:border-brand-300"
                    >
                      <div className="truncate font-semibold text-zinc-800">{d.title}</div>
                      <div className="text-[11px] text-zinc-500">
                        {fmtMoney(Number(d.value) || 0)} · {d.status}
                      </div>
                    </a>
                  ))}
                  {(crmCtx?.deals.length ?? 0) === 0 && <p className="text-[11px] text-zinc-400">Nenhum negócio vinculado.</p>}
                </div>
              </div>
            )}

            <div>
              <div className="mb-1.5 flex items-center gap-1.5 font-bold text-zinc-700">
                <Ticket className="h-3.5 w-3.5 text-brand-600" /> Chamados ({crmCtx?.tickets.length ?? 0})
              </div>
              <div className="space-y-1.5">
                {(crmCtx?.tickets ?? []).map((t) => (
                  <a
                    key={t.id}
                    href={`/app/tickets/${t.id}`}
                    className="block rounded-lg border border-zinc-200 p-2 hover:border-brand-300"
                  >
                    <div className="truncate font-semibold text-zinc-800">
                      #{t.number} · {t.subject}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      {t.priority} · {t.status}
                    </div>
                  </a>
                ))}
                {(crmCtx?.tickets.length ?? 0) === 0 && <p className="text-[11px] text-zinc-400">Nenhum chamado vinculado.</p>}
              </div>
            </div>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}

function Avatar({ src, name, isWa, isSite }: { src?: string | null; name?: string | null; isWa?: boolean; isSite?: boolean }) {
  return (
    <div className="relative shrink-0">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-9 w-9 rounded-full object-cover" />
      ) : (
        <div
          className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold ${
            isWa
              ? "bg-emerald-100 text-emerald-700"
              : isSite
                ? "bg-indigo-100 text-indigo-700"
                : "bg-purple-100 text-purple-700"
          }`}
        >
          {(name ?? "?").slice(0, 1).toUpperCase()}
        </div>
      )}
      <span
        className={`absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-white ${
          isWa
            ? "bg-emerald-500 text-white"
            : isSite
              ? "bg-indigo-600 text-white"
              : "bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 text-white"
        }`}
      >
        {isWa ? (
          <WhatsAppIcon className="h-2.5 w-2.5" />
        ) : isSite ? (
          <Globe className="h-2.5 w-2.5" />
        ) : (
          <InstagramIcon className="h-2.5 w-2.5" />
        )}
      </span>
    </div>
  );
}
