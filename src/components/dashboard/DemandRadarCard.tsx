"use client";

import { useState, useTransition } from "react";
import {
  Radar,
  Check,
  EyeOff,
  MessageSquareWarning,
  Loader2,
  Eye,
  Sparkles,
  History,
  User,
  Clock,
  HelpCircle,
  Bot,
  AlertCircle,
  ShieldCheck,
  ShieldX,
  RefreshCw,
  RotateCcw,
  X,
  Plus,
} from "lucide-react";
import type { DemandHistoryActionType, DemandRadarRow } from "@/lib/security/demand-radar";
import {
  addDemandSolutionNoteAction,
  authorizeDemandAiSuggestionAction,
  generateDemandAiSuggestionAction,
  getDemandDetailAction,
  resolveDemandWithNoteAction,
  updateDemandStatusAction,
} from "@/app/app/demand-radar/actions";

const HISTORY_ACTION_LABELS: Record<DemandHistoryActionType, string> = {
  resolved: "Resolvido",
  reopened: "Reaberto",
  ignored: "Ignorado",
  ai_suggestion_generated: "Sugestão da IA gerada",
  ai_suggestion_authorized: "Sugestão da IA autorizada",
  ai_suggestion_rejected: "Sugestão da IA não autorizada",
  note_added: "Atualização de solução registrada",
};

function fmtDateTimeBr(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR");
  } catch {
    return iso;
  }
}

export function DemandRadarCard({
  initialItems = [],
  initialHistoryItems = [],
  canWrite = true,
}: {
  initialItems?: DemandRadarRow[];
  initialHistoryItems?: DemandRadarRow[];
  canWrite?: boolean;
}) {
  const [openItems, setOpenItems] = useState<DemandRadarRow[]>(initialItems);
  const [historyItems, setHistoryItems] = useState<DemandRadarRow[]>(initialHistoryItems);
  const [activeTab, setActiveTab] = useState<"open" | "history">("open");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Modal de Detalhamento
  const [detailItem, setDetailItem] = useState<DemandRadarRow | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [authorizingAi, setAuthorizingAi] = useState(false);
  const [newHistoryNote, setNewHistoryNote] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  // Modal de Resolução
  const [resolveItem, setResolveItem] = useState<DemandRadarRow | null>(null);
  const [resolutionText, setResolutionText] = useState("");
  const [aiAuthChoice, setAiAuthChoice] = useState<"approve" | "reject" | "undecided">("undecided");
  const [resolving, setResolving] = useState(false);

  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const syncItemAcrossLists = (updated: DemandRadarRow) => {
    if (updated.status === "open") {
      setOpenItems((prev) => {
        const exists = prev.some((i) => i.id === updated.id);
        return exists ? prev.map((i) => (i.id === updated.id ? updated : i)) : [updated, ...prev];
      });
      setHistoryItems((prev) => prev.filter((i) => i.id !== updated.id));
    } else {
      setOpenItems((prev) => prev.filter((i) => i.id !== updated.id));
      setHistoryItems((prev) => {
        const exists = prev.some((i) => i.id === updated.id);
        return exists ? prev.map((i) => (i.id === updated.id ? updated : i)) : [updated, ...prev];
      });
    }
    setDetailItem((cur) => (cur && cur.id === updated.id ? updated : cur));
    setResolveItem((cur) => (cur && cur.id === updated.id ? updated : cur));
  };

  const ensureAiSuggestion = async (item: DemandRadarRow, forceRefresh = false) => {
    if (item.ai_suggestion && !forceRefresh) return;
    setGeneratingAi(true);
    try {
      const res = await generateDemandAiSuggestionAction(item.id, forceRefresh);
      if (res.ok) {
        syncItemAcrossLists(res.item);
      }
    } finally {
      setGeneratingAi(false);
    }
  };

  const openDetailModal = async (item: DemandRadarRow) => {
    setFeedback(null);
    setDetailItem(item);
    setNewHistoryNote("");
    setLoadingDetail(true);
    try {
      const res = await getDemandDetailAction(item.id);
      const fresh = res.ok ? res.item : item;
      setDetailItem(fresh);
      syncItemAcrossLists(fresh);
      if (!fresh.ai_suggestion) {
        void ensureAiSuggestion(fresh, false);
      }
    } finally {
      setLoadingDetail(false);
    }
  };

  const openResolveModal = async (item: DemandRadarRow) => {
    setFeedback(null);
    setResolveItem(item);
    setResolutionText(item.resolution_note ?? "");
    setAiAuthChoice(
      item.ai_suggestion_authorized === true
        ? "approve"
        : item.ai_suggestion_authorized === false
          ? "reject"
          : "undecided",
    );

    const detailRes = await getDemandDetailAction(item.id);
    const fresh = detailRes.ok ? detailRes.item : item;
    setResolveItem(fresh);
    syncItemAcrossLists(fresh);
    setAiAuthChoice(
      fresh.ai_suggestion_authorized === true
        ? "approve"
        : fresh.ai_suggestion_authorized === false
          ? "reject"
          : "undecided",
    );
    if (!fresh.ai_suggestion) {
      void ensureAiSuggestion(fresh, false);
    }
  };

  const handleAuthorizeAi = async (item: DemandRadarRow, authorized: boolean) => {
    setAuthorizingAi(true);
    setFeedback(null);
    try {
      const res = await authorizeDemandAiSuggestionAction(item.id, authorized);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      syncItemAcrossLists(res.item);
      setFeedback({
        ok: true,
        text: authorized
          ? "Sugestão de melhoria da IA autorizada e registrada no histórico."
          : "Decisão de não autorização registrada no histórico.",
      });
    } finally {
      setAuthorizingAi(false);
    }
  };

  const handleSubmitResolve = async () => {
    if (!resolveItem) return;
    const clean = resolutionText.trim();
    if (clean.length < 3) {
      setFeedback({
        ok: false,
        text: "Descreva como resolveu ou como vai resolver este item.",
      });
      return;
    }

    setResolving(true);
    setFeedback(null);
    try {
      const res = await resolveDemandWithNoteAction({
        id: resolveItem.id,
        resolutionNote: clean,
        aiSuggestion: resolveItem.ai_suggestion,
        aiSuggestionAuthorized:
          aiAuthChoice === "approve" ? true : aiAuthChoice === "reject" ? false : null,
      });

      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }

      syncItemAcrossLists(res.item);
      setResolveItem(null);
      setDetailItem(null);
      setResolutionText("");
      setFeedback({
        ok: true,
        text: "Solução registrada com sucesso e salva no histórico do Radar de Melhorias.",
      });
    } finally {
      setResolving(false);
    }
  };

  const handleAddFollowUpNote = async () => {
    if (!detailItem) return;
    const clean = newHistoryNote.trim();
    if (clean.length < 3) return;
    setSavingNote(true);
    setFeedback(null);
    try {
      const res = await addDemandSolutionNoteAction({
        id: detailItem.id,
        resolutionNote: clean,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error });
        return;
      }
      syncItemAcrossLists(res.item);
      setNewHistoryNote("");
      setFeedback({ ok: true, text: "Atualização adicionada ao histórico de soluções." });
    } finally {
      setSavingNote(false);
    }
  };

  const handleStatusChange = (id: string, status: "open" | "ignored") => {
    setPendingId(id);
    setFeedback(null);
    startTransition(async () => {
      const res = await updateDemandStatusAction(id, status);
      setPendingId(null);
      if (res.ok && res.item) {
        syncItemAcrossLists(res.item);
      } else if (res.ok) {
        setOpenItems((prev) => prev.filter((item) => item.id !== id));
      } else if (res.error) {
        setFeedback({ ok: false, text: res.error });
      }
    });
  };

  const visibleList = activeTab === "open" ? openItems : historyItems;

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-theme-xs dark:border-white/10 dark:bg-navy-900/60">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400">
            <Radar className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-navy-900 dark:text-white">
              Radar de Melhorias (Perguntas Sem Resposta)
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Dúvidas sobre lojas, serviços ou informações que a IA não encontrou na Base de Conhecimento — com sugestões da IA e histórico permanente de soluções.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs dark:border-white/10 dark:bg-white/5">
            <button
              type="button"
              onClick={() => setActiveTab("open")}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition ${
                activeTab === "open"
                  ? "bg-white text-amber-700 shadow-xs dark:bg-navy-800 dark:text-amber-300"
                  : "text-gray-500 hover:text-gray-800 dark:text-gray-400"
              }`}
            >
              Em aberto ({openItems.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                activeTab === "history"
                  ? "bg-white text-emerald-700 shadow-xs dark:bg-navy-800 dark:text-emerald-300"
                  : "text-gray-500 hover:text-gray-800 dark:text-gray-400"
              }`}
            >
              <History className="h-3 w-3" />
              Histórico de soluções ({historyItems.length})
            </button>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`mb-3 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current opacity-70 hover:opacity-100"
            aria-label="Fechar aviso"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {visibleList.length === 0 ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-gray-200 px-4 py-5 text-xs text-gray-500 dark:border-white/10 dark:text-gray-400">
          <MessageSquareWarning className="h-4 w-4 shrink-0 text-gray-400" />
          {activeTab === "open"
            ? "Nenhuma pergunta sem resposta em aberto no momento. Conforme visitantes perguntarem algo fora da base, aparecerá aqui."
            : "Nenhuma solução registrada no histórico ainda."}
        </div>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-white/5">
          {visibleList.map((item) => {
            const busy = isPending && pendingId === item.id;
            return (
              <li
                key={item.id}
                className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => void openDetailModal(item)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      void openDetailModal(item);
                    }
                  }}
                  className="min-w-0 flex-1 cursor-pointer space-y-1 rounded-lg p-1 -m-1 transition hover:bg-gray-50 dark:hover:bg-white/[0.03]"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold text-navy-900 dark:text-gray-100 break-words">
                      “{item.question}”
                    </p>
                    {item.status === "resolved" && (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30">
                        Resolvido
                      </span>
                    )}
                    {item.status === "ignored" && (
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-600 dark:bg-white/10 dark:text-gray-300">
                        Ignorado
                      </span>
                    )}
                    {item.ai_suggestion_authorized === true && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-cyan-electric">
                        <ShieldCheck className="h-3 w-3" /> Melhoria IA autorizada
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400">
                    <span className="inline-flex items-center rounded-full bg-brand-50 px-2 py-0.5 font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-cyan-electric">
                      {item.occurrences}x solicitada
                    </span>
                    <span className="uppercase">{item.channel}</span>
                    {item.visitor_name && (
                      <span className="inline-flex items-center gap-1">
                        · <User className="h-3 w-3" /> {item.visitor_name}
                      </span>
                    )}
                    <span>
                      · Não encontrado: <strong className="text-gray-700 dark:text-gray-200">{item.missing_item}</strong>
                    </span>
                    {item.intent && <span>· {item.intent}</span>}
                    <span>· {fmtDateTimeBr(item.last_asked_at)}</span>
                  </div>

                  {item.resolution_note && (
                    <p className="line-clamp-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                      <strong>Solução:</strong> {item.resolution_note}
                      {item.resolved_by_name ? ` — por ${item.resolved_by_name}` : ""}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openDetailModal(item)}
                    title="Abrir detalhamento, resposta do agente, sugestão da IA e histórico"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-brand-200 bg-brand-50/70 px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-100 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-cyan-electric"
                  >
                    <Eye className="h-3 w-3" />
                    Detalhar
                  </button>

                  {activeTab === "open" && canWrite && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void openResolveModal(item)}
                        title="Informar solução e resolver"
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                      >
                        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                        Resolver
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStatusChange(item.id, "ignored")}
                        title="Ignorar pergunta"
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:bg-white/5 dark:text-gray-300"
                      >
                        <EyeOff className="h-3 w-3" />
                        Ignorar
                      </button>
                    </>
                  )}

                  {activeTab === "history" && canWrite && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleStatusChange(item.id, "open")}
                      title="Reabrir mantendo todo o histórico anterior"
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:bg-white/5 dark:text-gray-300"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reabrir
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Modal 1: Detalhamento Completo do Item */}
      {detailItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setDetailItem(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-4 dark:border-gray-800">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 border border-amber-200">
                    <Radar className="h-3 w-3" /> Radar de Melhorias
                  </span>
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold uppercase text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                    {detailItem.channel}
                  </span>
                  <span className="text-[11px] text-gray-500">
                    {detailItem.occurrences}x solicitada
                  </span>
                </div>
                <h3 className="mt-2 text-base font-bold text-gray-900 dark:text-white">
                  Detalhamento da Pergunta Sem Resposta
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800"
                aria-label="Fechar detalhamento"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {loadingDetail ? (
              <div className="flex items-center justify-center gap-2 py-10 text-xs text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Carregando detalhes da interação...
              </div>
            ) : (
              <div className="mt-4 space-y-4 text-xs">
                {/* Grade: Visitante + Data/Hora */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase">
                      <User className="h-3.5 w-3.5 text-brand-500" />
                      Usuário / Visitante
                    </div>
                    <p className="mt-1 font-semibold text-gray-900 dark:text-white">
                      {detailItem.visitor_name || "Visitante não identificado"}
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      {detailItem.visitor_identifier
                        ? `${detailItem.visitor_identifier} · Canal ${detailItem.channel.toUpperCase()}`
                        : `Canal ${detailItem.channel.toUpperCase()}`}
                    </p>
                  </div>

                  <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-800 dark:bg-gray-800/40">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase">
                      <Clock className="h-3.5 w-3.5 text-brand-500" />
                      Data e Hora
                    </div>
                    <p className="mt-1 font-semibold text-gray-900 dark:text-white">
                      {fmtDateTimeBr(detailItem.last_asked_at)}
                    </p>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      Primeiro registro: {fmtDateTimeBr(detailItem.created_at)}
                      {detailItem.empreendimento_nome ? ` · ${detailItem.empreendimento_nome}` : ""}
                    </p>
                  </div>
                </div>

                {/* Pergunta + Item não encontrado */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-gray-200 p-3.5 dark:border-gray-800">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase">
                      <HelpCircle className="h-3.5 w-3.5 text-amber-500" />
                      Qual foi a pergunta
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-gray-900 dark:text-white break-words">
                      “{detailItem.question}”
                    </p>
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 dark:border-amber-500/30 dark:bg-amber-950/20">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 uppercase dark:text-amber-300">
                      <AlertCircle className="h-3.5 w-3.5" />
                      Item não encontrado
                    </div>
                    <p className="mt-1.5 text-sm font-semibold text-amber-950 dark:text-amber-100 break-words">
                      {detailItem.missing_item}
                    </p>
                    {detailItem.intent && (
                      <p className="mt-1 text-[11px] text-amber-800/80 dark:text-amber-200/75">
                        Categoria/Intenção: {detailItem.intent}
                      </p>
                    )}
                  </div>
                </div>

                {/* O que o agente respondeu */}
                <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3.5 dark:border-gray-800 dark:bg-gray-800/40">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 uppercase">
                    <Bot className="h-3.5 w-3.5 text-brand-500" />
                    O que o agente respondeu
                  </div>
                  {detailItem.agent_reply ? (
                    <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-gray-800 dark:text-gray-200">
                      {detailItem.agent_reply}
                    </p>
                  ) : (
                    <p className="mt-1.5 italic text-gray-400">
                      Resposta do agente não capturada para este registro anterior.
                    </p>
                  )}
                </div>

                {/* Sugestão da IA de Melhorias + Autorização do Usuário/Admin */}
                <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-4 dark:border-brand-500/30 dark:bg-brand-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-brand-700 uppercase dark:text-cyan-electric">
                      <Sparkles className="h-3.5 w-3.5" />
                      Sugestão da IA de Melhorias
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        disabled={generatingAi}
                        onClick={() => void ensureAiSuggestion(detailItem, true)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-brand-200 bg-white px-2 py-0.5 text-[11px] font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-50 dark:border-brand-500/30 dark:bg-gray-900 dark:text-cyan-electric"
                      >
                        <RefreshCw className={`h-3 w-3 ${generatingAi ? "animate-spin" : ""}`} />
                        {generatingAi ? "Analisando..." : "Atualizar sugestão"}
                      </button>
                    )}
                  </div>

                  {generatingAi && !detailItem.ai_suggestion ? (
                    <div className="mt-2 flex items-center gap-2 text-gray-600 dark:text-gray-300">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" />
                      Gerando sugestão de melhoria com IA...
                    </div>
                  ) : (
                    <p className="mt-2 whitespace-pre-wrap leading-relaxed text-gray-800 dark:text-gray-100">
                      {detailItem.ai_suggestion || "Clique em Atualizar sugestão para gerar uma recomendação da IA."}
                    </p>
                  )}

                  {/* Autorização do usuário / admin da empresa */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-brand-200/70 pt-3 dark:border-brand-500/20">
                    <div className="text-[11px]">
                      <span className="font-semibold text-gray-700 dark:text-gray-200">
                        Autorização da empresa:{" "}
                      </span>
                      {detailItem.ai_suggestion_authorized === true ? (
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          Autorizada
                          {detailItem.ai_suggestion_authorized_by_name
                            ? ` por ${detailItem.ai_suggestion_authorized_by_name}`
                            : ""}
                          {detailItem.ai_suggestion_authorized_at
                            ? ` em ${fmtDateTimeBr(detailItem.ai_suggestion_authorized_at)}`
                            : ""}
                        </span>
                      ) : detailItem.ai_suggestion_authorized === false ? (
                        <span className="font-semibold text-red-600 dark:text-red-400">
                          Não autorizada
                          {detailItem.ai_suggestion_authorized_by_name
                            ? ` por ${detailItem.ai_suggestion_authorized_by_name}`
                            : ""}
                          {detailItem.ai_suggestion_authorized_at
                            ? ` em ${fmtDateTimeBr(detailItem.ai_suggestion_authorized_at)}`
                            : ""}
                        </span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-300">
                          Aguardando decisão do usuário/admin
                        </span>
                      )}
                    </div>

                    {canWrite && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={authorizingAi}
                          onClick={() => void handleAuthorizeAi(detailItem, true)}
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                            detailItem.ai_suggestion_authorized === true
                              ? "border-emerald-500 bg-emerald-600 text-white"
                              : "border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50 dark:bg-gray-900 dark:text-emerald-400"
                          }`}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Autorizar
                        </button>
                        <button
                          type="button"
                          disabled={authorizingAi}
                          onClick={() => void handleAuthorizeAi(detailItem, false)}
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                            detailItem.ai_suggestion_authorized === false
                              ? "border-red-500 bg-red-600 text-white"
                              : "border-red-200 bg-white text-red-600 hover:bg-red-50 dark:bg-gray-900 dark:text-red-400"
                          }`}
                        >
                          <ShieldX className="h-3.5 w-3.5" />
                          Não autorizar
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Histórico Permanente das Soluções */}
                <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-800">
                  <div className="mb-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-gray-700 uppercase dark:text-gray-200">
                      <History className="h-3.5 w-3.5 text-brand-500" />
                      Histórico das Soluções ({detailItem.history.length})
                    </div>
                  </div>

                  {detailItem.history.length === 0 ? (
                    <p className="text-[11px] text-gray-400">
                      Nenhuma solução registrada no histórico ainda.
                    </p>
                  ) : (
                    <ol className="space-y-2.5 border-l-2 border-gray-200 pl-3.5 dark:border-gray-700">
                      {detailItem.history.map((h) => (
                        <li key={h.id} className="relative space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="font-semibold text-gray-900 dark:text-white">
                              {HISTORY_ACTION_LABELS[h.action] ?? h.action}
                            </span>
                            {h.actor_name && (
                              <span className="text-gray-500">· por {h.actor_name}</span>
                            )}
                            <span className="text-gray-400">· {fmtDateTimeBr(h.created_at)}</span>
                            {h.ai_suggestion_authorized === true && (
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                IA autorizada
                              </span>
                            )}
                            {h.ai_suggestion_authorized === false && (
                              <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600">
                                IA não autorizada
                              </span>
                            )}
                          </div>
                          {h.resolution_note && (
                            <p className="whitespace-pre-wrap rounded-lg bg-gray-50 p-2 text-xs text-gray-700 dark:bg-gray-800/70 dark:text-gray-200">
                              {h.resolution_note}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}

                  {canWrite && (
                    <div className="mt-3 flex gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
                      <input
                        type="text"
                        value={newHistoryNote}
                        onChange={(e) => setNewHistoryNote(e.target.value)}
                        placeholder="Adicionar atualização ou registro ao histórico de soluções..."
                        className="h-9 flex-1 rounded-lg border border-gray-300 bg-white px-3 text-xs text-gray-800 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                      />
                      <button
                        type="button"
                        disabled={savingNote || newHistoryNote.trim().length < 3}
                        onClick={() => void handleAddFollowUpNote()}
                        className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {savingNote ? "Salvando..." : "Registrar"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2 border-t border-gray-100 pt-4 dark:border-gray-800">
              <button
                type="button"
                onClick={() => setDetailItem(null)}
                className="cursor-pointer rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
              >
                Fechar
              </button>
              {detailItem.status === "open" && canWrite && (
                <button
                  type="button"
                  onClick={() => {
                    const current = detailItem;
                    setDetailItem(null);
                    void openResolveModal(current);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Check className="h-3.5 w-3.5" />
                  Resolver item
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Resolver Item (com texto da solução + sugestão IA + autorização + histórico) */}
      {resolveItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
          onClick={() => setResolveItem(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white">
                  Resolver Item do Radar de Melhorias
                </h3>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  Pergunta: “{resolveItem.question}” · Não encontrado:{" "}
                  <strong className="text-gray-700 dark:text-gray-200">{resolveItem.missing_item}</strong>
                </p>
                <p className="mt-0.5 text-[11px] text-gray-400">
                  {resolveItem.visitor_name ? `Visitante: ${resolveItem.visitor_name} · ` : ""}
                  {fmtDateTimeBr(resolveItem.last_asked_at)} · Canal {resolveItem.channel.toUpperCase()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResolveItem(null)}
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800"
                aria-label="Fechar modal de resolução"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Bloco de Sugestão da IA + Autorização */}
            <div className="mt-4 rounded-xl border border-brand-200 bg-brand-50/50 p-3.5 text-xs dark:border-brand-500/30 dark:bg-brand-950/20">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-brand-700 uppercase dark:text-cyan-electric">
                  <Sparkles className="h-3.5 w-3.5" />
                  Sugestão da IA de Melhorias
                </span>
                <button
                  type="button"
                  disabled={generatingAi}
                  onClick={() => void ensureAiSuggestion(resolveItem, true)}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-brand-700 hover:underline disabled:opacity-50 dark:text-cyan-electric"
                >
                  <RefreshCw className={`h-3 w-3 ${generatingAi ? "animate-spin" : ""}`} />
                  {generatingAi ? "Gerando..." : "Regerar"}
                </button>
              </div>

              {generatingAi && !resolveItem.ai_suggestion ? (
                <div className="mt-2 flex items-center gap-2 text-gray-600 dark:text-gray-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" />
                  Gerando sugestão da IA...
                </div>
              ) : (
                <p className="mt-2 whitespace-pre-wrap leading-relaxed text-gray-800 dark:text-gray-100">
                  {resolveItem.ai_suggestion || "Sugestão sendo preparada..."}
                </p>
              )}

              <div className="mt-3 border-t border-brand-200/70 pt-2.5 dark:border-brand-500/20">
                <p className="mb-1.5 text-[11px] font-semibold text-gray-700 dark:text-gray-200">
                  O usuário/administrador da empresa autoriza esta sugestão de melhoria da IA?
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setAiAuthChoice("approve")}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                      aiAuthChoice === "approve"
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-gray-300 bg-white text-gray-700 hover:bg-emerald-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Sim, autorizo
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiAuthChoice("reject")}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                      aiAuthChoice === "reject"
                        ? "border-red-600 bg-red-600 text-white"
                        : "border-gray-300 bg-white text-gray-700 hover:bg-red-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
                    }`}
                  >
                    <ShieldX className="h-3.5 w-3.5" />
                    Não autorizo
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiAuthChoice("undecided")}
                    className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      aiAuthChoice === "undecided"
                        ? "border-brand-500 bg-brand-100 text-brand-800 dark:bg-brand-500/20 dark:text-cyan-electric"
                        : "border-gray-300 bg-white text-gray-500 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400"
                    }`}
                  >
                    Decidir depois
                  </button>
                </div>
              </div>
            </div>

            {/* Campo obrigatório de como resolveu ou como vai resolver */}
            <div className="mt-4">
              <label
                htmlFor="radar-resolution-note"
                className="mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-200"
              >
                Como você resolveu isso ou como vai resolver? <span className="text-red-500">*</span>
              </label>
              <textarea
                id="radar-resolution-note"
                rows={4}
                value={resolutionText}
                onChange={(e) => setResolutionText(e.target.value)}
                placeholder="Descreva a ação tomada ou planejada (ex.: cadastramos a loja/serviço na Base de Conhecimento, adicionamos sinônimos no diretório, atualizamos o FAQ oficial...)."
                className="w-full rounded-xl border border-gray-300 bg-white p-3 text-xs text-gray-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
              />
              <p className="mt-1 text-[11px] text-gray-400">
                Esta solução ficará registrada permanentemente no histórico do Radar de Melhorias.
              </p>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResolveItem(null)}
                className="cursor-pointer rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={resolving || resolutionText.trim().length < 3}
                onClick={() => void handleSubmitResolve()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {resolving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                {resolving ? "Salvando solução..." : "Salvar Solução e Resolver"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
