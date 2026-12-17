"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bot,
  Sparkles,
  ArrowLeft,
  Save,
  Rocket,
  History,
  RotateCcw,
  CheckCircle2,
  BookOpen,
  Calendar,
  Layers,
  AlertCircle,
  Clock,
  Eye,
  X,
  HelpCircle,
  FileText,
  ShieldCheck,
  Lock,
  Crown,
} from "lucide-react";
import {
  publishAgentVersionAction,
  publishPendingAgentVersionAction,
  saveAgentDraftAction,
  rollbackAgentVersionAction,
  setDefaultOrchestratorAction,
} from "@/app/app/agents/actions";
import { useConfirm } from "@/context/ConfirmContext";
import {
  getVersionStatus,
  normalizeAgentAreas,
  normalizeAgentPapel,
  type AgentData,
  type AgentPapel,
  type AgentVersion,
} from "@/lib/agents/types";
import {
  DEFAULT_CONVERSATION_POLICY,
  exportConversationPolicyJson,
  normalizeConversationPolicyInput,
  resolveAgentConversationPolicy,
  type AgentConversationPolicy,
} from "@/lib/agents/conversation-policy";
import { AREA_META, SERVICE_AREAS, type ServiceArea } from "@/lib/crm/areas";

interface KnowledgeBaseItem {
  id: string;
  name: string;
  category: string;
  description: string | null;
  docsCount: number;
}

interface CalendarItem {
  id: string;
  provider: string;
  account_email: string;
}

export function AgentEditor({
  agent,
  knowledgeBases,
  calendars,
  isCompanyAdmin = false,
}: {
  agent: AgentData;
  knowledgeBases: KnowledgeBaseItem[];
  calendars: CalendarItem[];
  isCompanyAdmin?: boolean;
}) {
  const confirmDialog = useConfirm();
  const router = useRouter();
  const [tab, setTab] = useState<"edit" | "history">("edit");
  const [isPending, startTransition] = useTransition();

  const isDefaultOrchestrator = Boolean(agent.is_default_orchestrator);
  const versions: AgentVersion[] = Array.isArray(agent.guardrails?.versions)
    ? agent.guardrails.versions
    : [
        {
          version: 1,
          name: agent.name,
          role: agent.role,
          target_audience: agent.target_audience,
          tone_of_voice: agent.tone_of_voice || "consultative",
          primary_objective: agent.primary_objective || "hybrid",
          objective_description: agent.objective_description,
          instructions: agent.instructions || "",
          knowledge_base_ids: agent.knowledge_base_ids || [],
          channels: agent.channels || ["instagram", "whatsapp"],
          calendar_connection_id: agent.calendar_connection_id,
          areas: normalizeAgentAreas(agent.areas, agent.area, agent.guardrails?.area),
          papel: normalizeAgentPapel(agent.papel),
          guardrails: agent.guardrails,
          change_summary: "Versão inicial",
          published_at: agent.created_at,
          created_at: agent.created_at,
          status: "active",
          is_active: true,
        },
      ];

  const activeVersion =
    versions.find((v) => v.is_active) || versions[versions.length - 1];
  const pendingVersions = versions.filter((v) => getVersionStatus(v) === "pending");
  const draft = agent.guardrails?.draft;

  // Estado dos campos do formulário (inicia com o rascunho se houver, ou a versão ativa)
  const initialSource = draft || activeVersion;

  const [name, setName] = useState(initialSource.name || agent.name);
  const [role, setRole] = useState(initialSource.role || agent.role || "");
  const [targetAudience, setTargetAudience] = useState(
    initialSource.target_audience || agent.target_audience || ""
  );
  const [toneOfVoice, setToneOfVoice] = useState(
    initialSource.tone_of_voice || agent.tone_of_voice || "consultative"
  );
  const [areas, setAreas] = useState<ServiceArea[]>(
    normalizeAgentAreas(
      initialSource.areas ?? (initialSource.guardrails?.areas as unknown) ?? agent.areas,
      (initialSource.guardrails?.area as string) || agent.area,
      agent.guardrails?.area,
    ),
  );
  const [papel, setPapel] = useState<AgentPapel>(
    isDefaultOrchestrator
      ? "orquestrador"
      : normalizeAgentPapel(initialSource.papel ?? agent.papel),
  );
  const [primaryObjective, setPrimaryObjective] = useState(
    initialSource.primary_objective || agent.primary_objective || "hybrid"
  );
  const [objectiveDescription, setObjectiveDescription] = useState(
    initialSource.objective_description || agent.objective_description || ""
  );
  const [instructions, setInstructions] = useState(
    initialSource.instructions || agent.instructions || ""
  );
  const [selectedBases, setSelectedBases] = useState<string[]>(
    initialSource.knowledge_base_ids || agent.knowledge_base_ids || []
  );
  const [channels, setChannels] = useState<string[]>(
    initialSource.channels || agent.channels || ["instagram", "whatsapp"]
  );
  const [calendarId, setCalendarId] = useState<string>(
    initialSource.calendar_connection_id || agent.calendar_connection_id || ""
  );
  const [handoffKeywords, setHandoffKeywords] = useState<string>(
    (
      ((initialSource.guardrails?.handoff_keywords as string[] | undefined) ??
        (agent.guardrails?.handoff_keywords as string[] | undefined) ?? [
          "falar com humano",
          "especialista",
        ])
    ).join(", ")
  );

  // Política de Conversação, Qualificação e Palavras-chave (padrão editável)
  const initialPolicy = resolveAgentConversationPolicy(
    (initialSource.guardrails as Record<string, unknown> | undefined) ??
      (agent.guardrails as Record<string, unknown> | undefined),
  );
  const [policyEnabled, setPolicyEnabled] = useState(initialPolicy.enabled);
  const [requireNameOnFirstTurn, setRequireNameOnFirstTurn] = useState(
    initialPolicy.requireNameOnFirstTurn,
  );
  const [alwaysAddressByName, setAlwaysAddressByName] = useState(
    initialPolicy.alwaysAddressByName,
  );
  const [requireCompanySegmentAndEmail, setRequireCompanySegmentAndEmail] = useState(
    initialPolicy.requireCompanySegmentAndEmail,
  );
  const [gatedTopicKeywords, setGatedTopicKeywords] = useState(
    initialPolicy.gatedTopicKeywords.join(", "),
  );
  const [defaultMaxChars, setDefaultMaxChars] = useState(initialPolicy.defaultMaxChars);
  const [detailedMaxChars, setDetailedMaxChars] = useState(initialPolicy.detailedMaxChars);
  const [conciseMaxChars, setConciseMaxChars] = useState(initialPolicy.conciseMaxChars);
  const [detailedKeywords, setDetailedKeywords] = useState(
    initialPolicy.detailedKeywords.join(", "),
  );
  const [conciseKeywords, setConciseKeywords] = useState(
    initialPolicy.conciseKeywords.join(", "),
  );
  const [alwaysEndWithQuestion, setAlwaysEndWithQuestion] = useState(
    initialPolicy.alwaysEndWithQuestion,
  );
  const [closingKeywords, setClosingKeywords] = useState(
    initialPolicy.closingKeywords.join(", "),
  );
  const [requestRatingOnClose, setRequestRatingOnClose] = useState(
    initialPolicy.requestRatingOnClose,
  );
  const [greetingPrompt, setGreetingPrompt] = useState(initialPolicy.greetingPrompt);
  const [qualificationPrompt, setQualificationPrompt] = useState(initialPolicy.qualificationPrompt);
  const [closingRatingPrompt, setClosingRatingPrompt] = useState(
    initialPolicy.closingRatingPrompt,
  );
  const [ratingThanks, setRatingThanks] = useState(initialPolicy.ratingThanks);
  const [suggestMeetingOnFinancial, setSuggestMeetingOnFinancial] = useState(
    initialPolicy.suggestMeetingOnFinancial,
  );
  const [financialKeywords, setFinancialKeywords] = useState(
    initialPolicy.financialKeywords.join(", "),
  );
  const [financialMeetingSuggestion, setFinancialMeetingSuggestion] = useState(
    initialPolicy.financialMeetingSuggestion,
  );
  const [highlightKeywords, setHighlightKeywords] = useState(
    initialPolicy.highlightKeywords.join(", "),
  );
  const [kbRequireLookup, setKbRequireLookup] = useState(
    initialPolicy.knowledgeBase.requireReferenceLookup,
  );
  const [kbStrictGrounding, setKbStrictGrounding] = useState(
    initialPolicy.knowledgeBase.strictGrounding,
  );
  const [kbFallbackWhenMissing, setKbFallbackWhenMissing] = useState(
    initialPolicy.knowledgeBase.fallbackWhenMissing,
  );
  const [stripRawMarkdown, setStripRawMarkdown] = useState(
    initialPolicy.formatting.stripRawMarkdownSymbols,
  );
  const [boldClientName, setBoldClientName] = useState(initialPolicy.formatting.boldClientName);
  const [autoBulletOptions, setAutoBulletOptions] = useState(
    initialPolicy.formatting.autoBulletMultipleOptions,
  );
  const [highlightKeywordsColor, setHighlightKeywordsColor] = useState(
    initialPolicy.formatting.highlightKeywordsColor,
  );
  const [showPolicyJsonEditor, setShowPolicyJsonEditor] = useState(false);
  const [policyJsonDraft, setPolicyJsonDraft] = useState("");
  const [policyJsonError, setPolicyJsonError] = useState<string | null>(null);

  function parseCsvKeywords(raw: string): string[] {
    return Array.from(
      new Set(
        raw
          .split(",")
          .map((k) => k.trim())
          .filter(Boolean),
      ),
    );
  }

  function applyPolicyToState(p: AgentConversationPolicy) {
    setPolicyEnabled(p.enabled);
    setRequireNameOnFirstTurn(p.requireNameOnFirstTurn);
    setAlwaysAddressByName(p.alwaysAddressByName);
    setRequireCompanySegmentAndEmail(p.requireCompanySegmentAndEmail);
    setGatedTopicKeywords(p.gatedTopicKeywords.join(", "));
    setDefaultMaxChars(p.defaultMaxChars);
    setDetailedMaxChars(p.detailedMaxChars);
    setConciseMaxChars(p.conciseMaxChars);
    setDetailedKeywords(p.detailedKeywords.join(", "));
    setConciseKeywords(p.conciseKeywords.join(", "));
    setAlwaysEndWithQuestion(p.alwaysEndWithQuestion);
    setClosingKeywords(p.closingKeywords.join(", "));
    setRequestRatingOnClose(p.requestRatingOnClose);
    setGreetingPrompt(p.greetingPrompt);
    setQualificationPrompt(p.qualificationPrompt);
    setClosingRatingPrompt(p.closingRatingPrompt);
    setRatingThanks(p.ratingThanks);
    setSuggestMeetingOnFinancial(p.suggestMeetingOnFinancial);
    setFinancialKeywords(p.financialKeywords.join(", "));
    setFinancialMeetingSuggestion(p.financialMeetingSuggestion);
    setHighlightKeywords(p.highlightKeywords.join(", "));
    setKbRequireLookup(p.knowledgeBase.requireReferenceLookup);
    setKbStrictGrounding(p.knowledgeBase.strictGrounding);
    setKbFallbackWhenMissing(p.knowledgeBase.fallbackWhenMissing);
    setStripRawMarkdown(p.formatting.stripRawMarkdownSymbols);
    setBoldClientName(p.formatting.boldClientName);
    setAutoBulletOptions(p.formatting.autoBulletMultipleOptions);
    setHighlightKeywordsColor(p.formatting.highlightKeywordsColor);
  }

  function buildConversationPolicyPayload(): AgentConversationPolicy {
    return {
      enabled: policyEnabled,
      requireNameOnFirstTurn,
      alwaysAddressByName,
      requireCompanySegmentAndEmail,
      gatedTopicKeywords: parseCsvKeywords(gatedTopicKeywords),
      defaultMaxChars: Math.min(1500, Math.max(200, Number(defaultMaxChars) || 600)),
      detailedMaxChars: Math.min(2400, Math.max(400, Number(detailedMaxChars) || 1200)),
      conciseMaxChars: Math.min(800, Math.max(150, Number(conciseMaxChars) || 400)),
      detailedKeywords: parseCsvKeywords(detailedKeywords),
      conciseKeywords: parseCsvKeywords(conciseKeywords),
      alwaysEndWithQuestion,
      closingKeywords: parseCsvKeywords(closingKeywords),
      requestRatingOnClose,
      greetingPrompt: greetingPrompt.trim() || DEFAULT_CONVERSATION_POLICY.greetingPrompt,
      qualificationPrompt: qualificationPrompt.trim() || DEFAULT_CONVERSATION_POLICY.qualificationPrompt,
      closingRatingPrompt: closingRatingPrompt.trim() || DEFAULT_CONVERSATION_POLICY.closingRatingPrompt,
      ratingThanks: ratingThanks.trim() || DEFAULT_CONVERSATION_POLICY.ratingThanks,
      suggestMeetingOnFinancial,
      financialKeywords: parseCsvKeywords(financialKeywords),
      financialMeetingSuggestion:
        financialMeetingSuggestion.trim() || DEFAULT_CONVERSATION_POLICY.financialMeetingSuggestion,
      highlightKeywords: parseCsvKeywords(highlightKeywords),
      knowledgeBase: {
        requireReferenceLookup: kbRequireLookup,
        strictGrounding: kbStrictGrounding,
        fallbackWhenMissing:
          kbFallbackWhenMissing.trim() || DEFAULT_CONVERSATION_POLICY.knowledgeBase.fallbackWhenMissing,
      },
      formatting: {
        stripRawMarkdownSymbols: stripRawMarkdown,
        boldClientName,
        autoBulletMultipleOptions: autoBulletOptions,
        highlightKeywordsColor: /^#[0-9a-fA-F]{6}$/.test(highlightKeywordsColor)
          ? highlightKeywordsColor
          : DEFAULT_CONVERSATION_POLICY.formatting.highlightKeywordsColor,
      },
    };
  }

  function handleResetConversationPolicyDefaults() {
    applyPolicyToState(DEFAULT_CONVERSATION_POLICY);
    showToast("Padrões de conversação restaurados (salve ou publique para aplicar).");
  }

  function handleOpenPolicyJsonEditor() {
    setPolicyJsonError(null);
    setPolicyJsonDraft(JSON.stringify(exportConversationPolicyJson(buildConversationPolicyPayload()), null, 2));
    setShowPolicyJsonEditor((prev) => !prev);
  }

  function handleApplyPolicyJson() {
    try {
      const parsed = JSON.parse(policyJsonDraft) as unknown;
      const normalized = normalizeConversationPolicyInput(parsed);
      applyPolicyToState(normalized);
      setPolicyJsonError(null);
      setShowPolicyJsonEditor(false);
      showToast("Configuração JSON aplicada aos campos (salve ou publique para gravar no agente).");
    } catch {
      setPolicyJsonError("JSON inválido. Verifique aspas, vírgulas e chaves antes de aplicar.");
    }
  }

  // Modal de Publicação
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [changeSummary, setChangeSummary] = useState("");
  const [toastMsg, setToastMsg] = useState<{ text: string; ok: boolean } | null>(
    null
  );

  // Modal de Inspeção de Versão Antiga
  const [inspectingVersion, setInspectingVersion] = useState<AgentVersion | null>(
    null
  );

  function showToast(text: string, ok: boolean = true) {
    setToastMsg({ text, ok });
    setTimeout(() => setToastMsg(null), 3500);
  }

  const toggleBase = (id: string) => {
    setSelectedBases((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleChannel = (ch: string) => {
    setChannels((prev) =>
      prev.includes(ch)
        ? prev.length > 1
          ? prev.filter((x) => x !== ch)
          : prev
        : [...prev, ch]
    );
  };

  const toggleArea = (ak: ServiceArea) => {
    setAreas((prev) =>
      prev.includes(ak)
        ? prev.length > 1
          ? prev.filter((x) => x !== ak)
          : prev
        : [...prev, ak],
    );
  };

  // Salvar Rascunho
  function handleSaveDraft() {
    startTransition(async () => {
      const draftData = {
        name,
        role,
        target_audience: targetAudience,
        tone_of_voice: toneOfVoice,
        primary_objective: primaryObjective,
        objective_description: objectiveDescription,
        instructions,
        knowledge_base_ids: selectedBases,
        channels,
        calendar_connection_id: calendarId || null,
        areas,
        papel: isDefaultOrchestrator ? "orquestrador" : papel,
        guardrails: {
          ...(agent.guardrails || {}),
          area: areas[0],
          areas,
          handoff_keywords: parseCsvKeywords(handoffKeywords),
          conversation_policy: buildConversationPolicyPayload(),
        },
      };

      const res = await saveAgentDraftAction(agent.id, draftData);
      if (res.ok) {
        showToast("Rascunho salvo com sucesso! (Não afeta o atendimento ao vivo)");
      } else {
        showToast("Erro ao salvar rascunho", false);
      }
    });
  }

  // Salvar / Publicar Nova Versão
  function handlePublish() {
    startTransition(async () => {
      const keywordsArray = handoffKeywords
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);

      const res = await publishAgentVersionAction(agent.id, {
        name,
        role,
        targetAudience,
        toneOfVoice,
        primaryObjective,
        objectiveDescription,
        instructions,
        knowledgeBaseIds: selectedBases,
        channels,
        calendarConnectionId: calendarId || null,
        areas,
        papel: isDefaultOrchestrator ? "orquestrador" : papel,
        guardrails: {
          ...agent.guardrails,
          area: areas[0],
          areas,
          handoff_keywords: keywordsArray,
          conversation_policy: buildConversationPolicyPayload(),
        },
        changeSummary:
          changeSummary.trim() || `Atualização de instruções e configurações`,
      });

      setShowPublishModal(false);
      setChangeSummary("");

      if (res.ok) {
        if ("pendingApproval" in res && res.pendingApproval) {
          showToast(
            `Versão v${res.version} criada como aguardando publicação! Publique-a no Histórico de Versões.`,
          );
          setTab("history");
        } else {
          showToast(`Versão ${res.version} publicada e ativa em produção!`);
        }
        router.refresh();
      } else {
        showToast(res.error || "Erro ao salvar versão", false);
      }
    });
  }

  // Publicar explicitamente uma versão pendente (Administrador da empresa)
  async function handlePublishPending(verNum: number) {
    const ok = await confirmDialog({
      title: `Publicar Versão v${verNum} em produção`,
      description: `A Versão v${verNum} passará a responder em produção imediatamente. A versão anterior continuará preservada no histórico.`,
      confirmLabel: "Publicar em produção",
      danger: false,
    });
    if (!ok) return;

    startTransition(async () => {
      const res = await publishPendingAgentVersionAction(agent.id, verNum);
      if (res.ok) {
        showToast(`Versão v${verNum} publicada em produção com sucesso!`);
        router.refresh();
      } else {
        showToast(res.error || "Erro ao publicar versão", false);
      }
    });
  }

  // Promover este orquestrador a Orquestrador Padrão
  async function handlePromoteDefaultOrchestrator() {
    const ok = await confirmDialog({
      title: "Definir como Orquestrador Padrão",
      description: `Tornar "${name}" o único Agente Orquestrador Padrão da empresa? O orquestrador padrão atual perderá a marca de padrão (sem ser excluído) e este agente passará a ficar sempre ativo e obrigatório.`,
      confirmLabel: "Definir como padrão",
      danger: false,
    });
    if (!ok) return;

    startTransition(async () => {
      const res = await setDefaultOrchestratorAction(agent.id);
      if (res.ok) {
        showToast("Agente definido como Orquestrador Padrão da empresa!");
        router.refresh();
      } else {
        showToast(res.error || "Erro ao definir orquestrador padrão", false);
      }
    });
  }

  // Restaurar Versão Antiga (Rollback)
  async function handleRollback(verNum: number) {
    const ok = await confirmDialog({
      title: `Restaurar Versão ${verNum}`,
      description: `Tem certeza que deseja restaurar a Versão ${verNum}?\nUma nova versão ativa será gerada e entrará em vigor imediatamente.`,
      confirmLabel: "Restaurar versão",
      danger: false,
    });
    if (!ok) return;

    startTransition(async () => {
      const res = await rollbackAgentVersionAction(agent.id, verNum);
      if (res.ok) {
        showToast(
          `Versão ${verNum} restaurada com sucesso como Versão ${res.version}!`
        );
        router.refresh();
      } else {
        showToast(res.error || "Erro ao restaurar versão", false);
      }
    });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
      {/* Top Header */}
      <div>
        <Link
          href="/app/agents"
          className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-800 mb-3 transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar para Agentes
        </Link>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-indigo-700 text-white shadow-md shadow-brand-500/20">
              <Bot className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold text-zinc-900">{name}</h1>
                {isDefaultOrchestrator && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-bold text-indigo-800">
                    <Crown className="h-3 w-3" /> Orquestrador Padrão
                  </span>
                )}
                <span className="rounded-full bg-brand-50 border border-brand-200 px-2.5 py-0.5 text-xs font-bold text-brand-700">
                  v{activeVersion?.version || 1} Ativa
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    agent.status === "active"
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-zinc-100 text-zinc-500"
                  }`}
                >
                  ● {agent.status === "active" ? "Em Produção" : "Pausado"}
                </span>
              </div>
              <p className="text-xs text-zinc-500 mt-0.5">
                {role || "Assistente Virtual de Atendimento"} •{" "}
                {versions.length} {versions.length === 1 ? "versão" : "versões"} registradas
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isDefaultOrchestrator && papel === "orquestrador" && isCompanyAdmin && (
              <button
                type="button"
                onClick={handlePromoteDefaultOrchestrator}
                disabled={isPending}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 transition"
              >
                <Crown className="h-3.5 w-3.5" />
                Definir como Orquestrador Padrão
              </button>
            )}

            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={isPending}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 shadow-sm transition"
            >
              <Save className="h-3.5 w-3.5" />
              Salvar Rascunho
            </button>

            <button
              type="button"
              onClick={() => setShowPublishModal(true)}
              disabled={isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-brand-500/20 hover:bg-brand-500 transition"
            >
              <Rocket className="h-4 w-4" />
              {isDefaultOrchestrator ? "Gerar Nova Versão (Pendente)" : "Publicar Nova Versão"}
            </button>
          </div>
        </div>
      </div>

      {toastMsg && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs font-semibold text-white shadow-md transition ${
            toastMsg.ok ? "bg-emerald-600" : "bg-red-600"
          }`}
        >
          {toastMsg.text}
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-zinc-200 text-sm font-semibold">
        <button
          type="button"
          onClick={() => setTab("edit")}
          className={`pb-3 px-4 border-b-2 transition ${
            tab === "edit"
              ? "border-brand-600 text-brand-700"
              : "border-transparent text-zinc-500 hover:text-zinc-800"
          }`}
        >
          ⚙️ Configurações & Prompt do Agente
        </button>
        <button
          type="button"
          onClick={() => setTab("history")}
          className={`pb-3 px-4 border-b-2 flex items-center gap-1.5 transition ${
            tab === "history"
              ? "border-brand-600 text-brand-700"
              : "border-transparent text-zinc-500 hover:text-zinc-800"
          }`}
        >
          <History className="h-4 w-4" />
          Histórico de Versões ({versions.length})
          {pendingVersions.length > 0 && (
            <span className="rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-800">
              {pendingVersions.length} aguardando publicação
            </span>
          )}
        </button>
      </div>

      {/* CONTEÚDO DA ABA DE EDIÇÃO */}
      {tab === "edit" && (
        <div className="space-y-6">
          {/* Alerta de Publicação / Governança */}
          {isDefaultOrchestrator ? (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-950 flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-indigo-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <span className="font-bold block">
                  Governança do Agente Orquestrador Padrão (obrigatório)
                </span>
                <p className="text-indigo-900/90 leading-relaxed">
                  Este é o único <strong>Orquestrador Padrão</strong> da empresa: ele <strong>nunca pode ser pausado ou excluído</strong> e é selecionado automaticamente em canais com mais de uma área de atendimento. A cada atualização salva, uma <strong>nova versão</strong> é registrada sem sobrescrever a anterior e <strong>não é publicada automaticamente</strong> — o Administrador da empresa deve publicá-la manualmente na aba <strong>Histórico de Versões</strong>.
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-4 text-xs text-brand-900 flex items-start gap-3">
              <Sparkles className="h-5 w-5 text-brand-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold block">Como funciona a edição e publicação de versões:</span>
                <p className="text-zinc-600 mt-0.5 leading-relaxed">
                  Você pode fazer todas as alterações necessárias com tranquilidade. Seu agente em produção continuará utilizando a versão anterior até que você clique em <strong>Publicar Nova Versão</strong>. Cada publicação cria uma nova versão histórica, mantendo o histórico completo e permitindo reverter para qualquer versão passada a qualquer momento.
                </p>
              </div>
            </div>
          )}

          {/* Dados Gerais */}
          <div className="card p-6 space-y-4">
            <h2 className="text-sm font-bold text-zinc-900 border-b border-zinc-100 pb-2">
              1. Identidade e Papel do Agente
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Nome do Agente *</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="input w-full text-sm"
                  placeholder="Ex: Sofia - Assistente Virtual"
                />
              </div>
              <div>
                <label className="label">Papel / Especialidade</label>
                <input
                  type="text"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="input w-full text-sm"
                  placeholder="Ex: Especialista em Atendimento e Vendas"
                />
              </div>
              <div>
                <label className="label">Público-Alvo</label>
                <input
                  type="text"
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  className="input w-full text-sm"
                  placeholder="Ex: Leads qualificados, clientes da clínica"
                />
              </div>
              <div>
                <label className="label">Tom de Voz</label>
                <select
                  value={toneOfVoice}
                  onChange={(e) => setToneOfVoice(e.target.value)}
                  className="input w-full text-sm font-medium"
                >
                  <option value="consultative">Consultivo e Profissional</option>
                  <option value="friendly">Amigável, Empático e Descontraído</option>
                  <option value="direct">Objetivo, Rápido e Direto</option>
                  <option value="formal">Corporativo e Formal</option>
                  <option value="persuasive">Vendedor e Persuasivo</option>
                </select>
              </div>
              <div>
                <label className="label">Tipo do Agente</label>
                <select
                  value={papel}
                  disabled={isDefaultOrchestrator}
                  onChange={(e) => setPapel(e.target.value as AgentPapel)}
                  className="input w-full text-sm font-medium disabled:bg-zinc-100 disabled:text-zinc-600"
                >
                  <option value="especialista_intencao">Especialista / Atendimento por Área</option>
                  <option value="atendimento_unidade">Atendimento por Unidade / Empreendimento</option>
                  <option value="orquestrador">Orquestrador (Triagem e Roteamento)</option>
                </select>
                <p className="mt-1 text-[11px] text-zinc-500">
                  {isDefaultOrchestrator
                    ? "Travado como Orquestrador por ser o Orquestrador Padrão da empresa."
                    : "Você pode criar vários agentes do tipo Orquestrador, mas apenas um será o Orquestrador Padrão da empresa."}
                </p>
              </div>

              <div className="sm:col-span-2">
                <label className="label">
                  Áreas de Atuação ({areas.length} {areas.length === 1 ? "selecionada" : "selecionadas"})
                </label>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {SERVICE_AREAS.map((ak) => {
                    const selected = areas.includes(ak);
                    return (
                      <button
                        key={ak}
                        type="button"
                        onClick={() => toggleArea(ak)}
                        className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                          selected
                            ? `${AREA_META[ak].badgeClass} border-current shadow-xs`
                            : "border-zinc-200 bg-white text-zinc-500 hover:bg-zinc-50"
                        }`}
                      >
                        <span className={`h-2 w-2 rounded-full ${AREA_META[ak].dotClass}`} />
                        {AREA_META[ak].label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-zinc-500">
                  Selecione uma ou várias áreas que este agente pode atender. Em canais multi-área, o Orquestrador Padrão consulta automaticamente os agentes ativos compatíveis com as áreas configuradas no canal.
                </p>
              </div>
            </div>
          </div>

          {/* Instruções do Agente */}
          <div className="card p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
              <h2 className="text-sm font-bold text-zinc-900">
                2. Instruções, Persona e Regras do Agente (Prompt)
              </h2>
              <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                <span>Modelos:</span>
                <button
                  type="button"
                  onClick={() =>
                    setInstructions(
                      `1. PAPEL E IDENTIDADE:\nVocê é o consultor oficial de vendas da nossa empresa. Seja simpático, didático e seguro.\n\n2. OBJETIVO:\nTirar dúvidas sobre serviços, preços e planos utilizando nossa Base de Conhecimento, e convidar para o próximo passo.\n\n3. REGRAS:\n- Baseie-se apenas nos fatos dos documentos cadastrados.\n- Faça uma pergunta por vez para manter a conversa fluida.`
                    )
                  }
                  className="text-brand-600 hover:underline font-medium"
                >
                  Vendas & FAQ
                </button>
                •
                <button
                  type="button"
                  onClick={() =>
                    setInstructions(
                      `1. PAPEL:\nVocê é o atendente de qualificação de leads.\n\n2. OBJETIVO:\nFazer perguntas estratégicas para entender as necessidades, tamanho da empresa e orçamento do cliente antes de transferir para a equipe comercial.`
                    )
                  }
                  className="text-brand-600 hover:underline font-medium"
                >
                  Qualificação
                </button>
                •
                <button
                  type="button"
                  onClick={() =>
                    setInstructions(
                      `1. PAPEL:\nVocê é o assistente executivo responsável pelo agendamento de reuniões.\n\n2. OBJETIVO:\nApresentar os horários disponíveis e enviar o link de agendamento online para confirmação imediata.`
                    )
                  }
                  className="text-brand-600 hover:underline font-medium"
                >
                  Agendamento
                </button>
              </div>
            </div>

            <textarea
              rows={8}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="input w-full text-xs font-mono leading-relaxed"
              placeholder="Digite aqui as regras de comportamento do agente..."
            />
          </div>

          {/* Bases de Conhecimento Conectadas */}
          <div className="card p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
              <h2 className="text-sm font-bold text-zinc-900 flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-brand-600" />
                3. Bases de Conhecimento Conectadas ao Agente
              </h2>
              <a
                href="/app/knowledge"
                target="_blank"
                className="text-xs text-brand-600 hover:underline font-medium"
              >
                + Gerenciar Bases de Conhecimento
              </a>
            </div>

            {knowledgeBases.length === 0 ? (
              <p className="text-xs text-zinc-500">
                Nenhuma base criada. Crie bases no menu lateral para fornecer dados ao agente.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {knowledgeBases.map((kb) => {
                  const isChecked = selectedBases.includes(kb.id);
                  return (
                    <div
                      key={kb.id}
                      onClick={() => toggleBase(kb.id)}
                      className={`cursor-pointer rounded-xl border p-3 flex items-start gap-3 transition ${
                        isChecked
                          ? "border-brand-500 bg-brand-50/40 ring-1 ring-brand-500"
                          : "border-zinc-200 hover:border-zinc-300"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {}}
                        className="mt-0.5 h-4 w-4 rounded text-brand-600 focus:ring-brand-500"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-zinc-900 truncate">
                            {kb.name}
                          </span>
                          <span className="rounded bg-zinc-100 px-1.5 py-0.2 text-[9px] font-semibold text-zinc-600">
                            {kb.category}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-500 mt-0.5">
                          {kb.docsCount} {kb.docsCount === 1 ? "documento indexado" : "documentos indexados"}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Canais e Calendário */}
          <div className="card p-6 space-y-4">
            <h2 className="text-sm font-bold text-zinc-900 border-b border-zinc-100 pb-2">
              4. Canais de Atendimento & Agendamento
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Canais Ativos</label>
                <div className="flex gap-4 mt-2">
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-zinc-800">
                    <input
                      type="checkbox"
                      checked={channels.includes("instagram")}
                      onChange={() => toggleChannel("instagram")}
                      className="rounded text-brand-600 focus:ring-brand-500"
                    />
                    Instagram Direct
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-zinc-800">
                    <input
                      type="checkbox"
                      checked={channels.includes("whatsapp")}
                      onChange={() => toggleChannel("whatsapp")}
                      className="rounded text-brand-600 focus:ring-brand-500"
                    />
                    WhatsApp
                  </label>
                </div>
              </div>

              <div>
                <label className="label">Calendário para Agendamentos</label>
                <select
                  value={calendarId}
                  onChange={(e) => setCalendarId(e.target.value)}
                  className="input w-full text-xs font-medium"
                >
                  <option value="">Sem agendamento automático</option>
                  {calendars.map((cal) => (
                    <option key={cal.id} value={cal.id}>
                      {cal.provider.toUpperCase()} - {cal.account_email}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="label">Palavras-chave para Transferência para Humano (Handoff)</label>
                <input
                  type="text"
                  value={handoffKeywords}
                  onChange={(e) => setHandoffKeywords(e.target.value)}
                  className="input w-full text-xs"
                  placeholder="falar com atendente, humano, especialista, suporte"
                />
                <span className="text-[11px] text-zinc-400 mt-1 block">
                  Separe as palavras por vírgula. Quando o usuário digitar qualquer uma delas, a IA pausa e transfere o atendimento.
                </span>
              </div>
            </div>
          </div>

          {/* 5. Política de Conversação, Qualificação e Palavras-chave */}
          <div className="card p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-brand-600" />
                <div>
                  <h2 className="text-sm font-bold text-zinc-900">
                    5. Política de Conversação, Qualificação &amp; Palavras-chave
                  </h2>
                  <p className="text-[11px] text-zinc-500">
                    Padrões ativos de identificação do lead, tamanho objetivo das mensagens, encerramento com avaliação e sugestão de reunião.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenPolicyJsonEditor}
                  className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-brand-50/70 px-2.5 py-1.5 text-[11px] font-medium text-brand-700 hover:bg-brand-100"
                >
                  <FileText className="h-3 w-3" /> {showPolicyJsonEditor ? "Fechar JSON" : "Importar / Exportar JSON"}
                </button>
                <button
                  type="button"
                  onClick={handleResetConversationPolicyDefaults}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
                >
                  <RotateCcw className="h-3 w-3" /> Restaurar padrões
                </button>
              </div>
            </div>

            {showPolicyJsonEditor && (
              <div className="space-y-2.5 rounded-xl border border-brand-200 bg-brand-50/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-brand-900">
                    Configuração em JSON (knowledgeBase + conversationPolicy)
                  </p>
                  <span className="text-[11px] text-zinc-500">
                    Cole um JSON de configuração para aplicar nos campos abaixo ou copie o JSON atual.
                  </span>
                </div>
                <textarea
                  rows={10}
                  value={policyJsonDraft}
                  onChange={(e) => setPolicyJsonDraft(e.target.value)}
                  className="input w-full font-mono text-[11px] leading-relaxed bg-white"
                  spellCheck={false}
                />
                {policyJsonError && (
                  <p className="text-xs font-medium text-red-600">{policyJsonError}</p>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(policyJsonDraft);
                      showToast("JSON copiado para a área de transferência.");
                    }}
                    className="btn-secondary text-xs"
                  >
                    Copiar JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyPolicyJson}
                    className="btn-primary text-xs"
                  >
                    Aplicar JSON no editor
                  </button>
                </div>
              </div>
            )}

            {/* Base de Conhecimento & Anti-Alucinação */}
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
              <p className="text-xs font-bold text-zinc-800">Base de Conhecimento &amp; Anti-Alucinação (Grounding)</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="flex items-start gap-2 text-xs text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={kbRequireLookup}
                    onChange={(e) => setKbRequireLookup(e.target.checked)}
                    className="mt-0.5 rounded border-zinc-300 text-brand-600"
                  />
                  <span>
                    <strong className="block text-zinc-900">Consultar Base de Conhecimento antes de responder</strong>
                    <span className="text-[11px] text-zinc-500">Garante busca ativa nas bases vinculadas em todas as intenções no escopo.</span>
                  </span>
                </label>

                <label className="flex items-start gap-2 text-xs text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={kbStrictGrounding}
                    onChange={(e) => setKbStrictGrounding(e.target.checked)}
                    className="mt-0.5 rounded border-zinc-300 text-brand-600"
                  />
                  <span>
                    <strong className="block text-zinc-900">Modo anti-alucinação rigoroso (KB_EMPTY)</strong>
                    <span className="text-[11px] text-zinc-500">Quando a base retornar vazia, bloqueia respostas inventadas e usa o fallback oficial.</span>
                  </span>
                </label>
              </div>
              <div>
                <label className="label text-xs">Mensagem padrão quando a informação não constar na base</label>
                <input
                  type="text"
                  value={kbFallbackWhenMissing}
                  onChange={(e) => setKbFallbackWhenMissing(e.target.value)}
                  className="input w-full text-xs"
                />
              </div>
            </div>

            {/* Identificação e Qualificação do Lead */}
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
              <p className="text-xs font-bold text-zinc-800">Identificação e Qualificação do Lead</p>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <label className="flex items-start gap-2 text-xs text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requireNameOnFirstTurn}
                    onChange={(e) => setRequireNameOnFirstTurn(e.target.checked)}
                    className="mt-0.5 rounded border-zinc-300 text-brand-600"
                  />
                  <span>
                    <strong className="block text-zinc-900">Perguntar o nome na 1ª interação</strong>
                    <span className="text-[11px] text-zinc-500">Cumprimenta cordialmente e solicita o nome do cliente/lead.</span>
                  </span>
                </label>

                <label className="flex items-start gap-2 text-xs text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alwaysAddressByName}
                    onChange={(e) => setAlwaysAddressByName(e.target.checked)}
                    className="mt-0.5 rounded border-zinc-300 text-brand-600"
                  />
                  <span>
                    <strong className="block text-zinc-900">Usar o nome do cliente nas respostas</strong>
                    <span className="text-[11px] text-zinc-500">Exibe o nome sempre em negrito no chat e atualiza o contato no Inbox.</span>
                  </span>
                </label>

                <label className="flex items-start gap-2 text-xs text-zinc-700 cursor-pointer sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={requireCompanySegmentAndEmail}
                    onChange={(e) => setRequireCompanySegmentAndEmail(e.target.checked)}
                    className="mt-0.5 rounded border-zinc-300 text-brand-600"
                  />
                  <span>
                    <strong className="block text-zinc-900">Exigir empresa/segmento e e-mail antes de detalhar lojas/unidades</strong>
                    <span className="text-[11px] text-zinc-500">Salva empresa/segmento e e-mail automaticamente no cadastro do lead e no Inbox.</span>
                  </span>
                </label>
              </div>

              <div>
                <label className="label text-xs">Palavras-chave de tópicos que exigem empresa/segmento + e-mail</label>
                <textarea
                  rows={2}
                  value={gatedTopicKeywords}
                  onChange={(e) => setGatedTopicKeywords(e.target.value)}
                  className="input w-full text-xs"
                  placeholder="loja, lojas, unidade, suc, quiosque, locação, disponíveis, espaço comercial..."
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label text-xs">Mensagem de referência — Saudação &amp; pedido de nome (1ª interação)</label>
                  <textarea
                    rows={2}
                    value={greetingPrompt}
                    onChange={(e) => setGreetingPrompt(e.target.value)}
                    className="input w-full text-xs"
                  />
                </div>
                <div>
                  <label className="label text-xs">Mensagem de referência — Qualificação antes de lojas</label>
                  <textarea
                    rows={2}
                    value={qualificationPrompt}
                    onChange={(e) => setQualificationPrompt(e.target.value)}
                    className="input w-full text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Tamanho e Ritmo da Resposta */}
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
              <p className="text-xs font-bold text-zinc-800">Tamanho das Mensagens &amp; Continuidade</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="label text-xs">Limite padrão (caracteres)</label>
                  <input
                    type="number"
                    min={200}
                    max={1500}
                    value={defaultMaxChars}
                    onChange={(e) => setDefaultMaxChars(Number(e.target.value))}
                    className="input w-full text-xs"
                  />
                  <span className="text-[10px] text-zinc-500">Padrão: 600 caracteres</span>
                </div>
                <div>
                  <label className="label text-xs">Modo detalhado (caracteres)</label>
                  <input
                    type="number"
                    min={400}
                    max={2400}
                    value={detailedMaxChars}
                    onChange={(e) => setDetailedMaxChars(Number(e.target.value))}
                    className="input w-full text-xs"
                  />
                  <span className="text-[10px] text-zinc-500">Padrão: 1200 caracteres</span>
                </div>
                <div>
                  <label className="label text-xs">Modo sucinto (caracteres)</label>
                  <input
                    type="number"
                    min={150}
                    max={800}
                    value={conciseMaxChars}
                    onChange={(e) => setConciseMaxChars(Number(e.target.value))}
                    className="input w-full text-xs"
                  />
                  <span className="text-[10px] text-zinc-500">Padrão: 400 caracteres</span>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label text-xs">Palavras-chave para resposta detalhada</label>
                  <textarea
                    rows={2}
                    value={detailedKeywords}
                    onChange={(e) => setDetailedKeywords(e.target.value)}
                    className="input w-full text-xs"
                    placeholder="me dê mais detalhes, mais detalhes, me fale mais, detalhada..."
                  />
                </div>
                <div>
                  <label className="label text-xs">Palavras-chave para resposta sucinta</label>
                  <textarea
                    rows={2}
                    value={conciseKeywords}
                    onChange={(e) => setConciseKeywords(e.target.value)}
                    className="input w-full text-xs"
                    placeholder="seja sucinto, sucinto, resumo, curto, direto ao ponto..."
                  />
                </div>
              </div>

              <label className="flex items-start gap-2 text-xs text-zinc-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alwaysEndWithQuestion}
                  onChange={(e) => setAlwaysEndWithQuestion(e.target.checked)}
                  className="mt-0.5 rounded border-zinc-300 text-brand-600"
                />
                <span>
                  <strong className="text-zinc-900">Sempre encerrar a mensagem com uma pergunta</strong> para incentivar o cliente a continuar a conversa (exceto quando ele encerrar).
                </span>
              </label>
            </div>

            {/* Encerramento & Avaliação */}
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-zinc-800">Encerramento Cordial &amp; Avaliação do Atendimento</p>
                <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requestRatingOnClose}
                    onChange={(e) => setRequestRatingOnClose(e.target.checked)}
                    className="rounded border-zinc-300 text-brand-600"
                  />
                  Solicitar avaliação ao encerrar
                </label>
              </div>

              <div>
                <label className="label text-xs">Palavras/frases que encerram a conversa (separadas por vírgula)</label>
                <textarea
                  rows={2}
                  value={closingKeywords}
                  onChange={(e) => setClosingKeywords(e.target.value)}
                  className="input w-full text-xs"
                  placeholder="ok, era somente isso, era só isso, obrigado, tudo certo, tchau..."
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label text-xs">Mensagem orientadora de pedido de avaliação</label>
                  <textarea
                    rows={2}
                    value={closingRatingPrompt}
                    onChange={(e) => setClosingRatingPrompt(e.target.value)}
                    className="input w-full text-xs"
                  />
                </div>
                <div>
                  <label className="label text-xs">Mensagem de agradecimento após receber a avaliação</label>
                  <textarea
                    rows={2}
                    value={ratingThanks}
                    onChange={(e) => setRatingThanks(e.target.value)}
                    className="input w-full text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Financeiro & Negociação -> Sugestão de Reunião */}
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-zinc-800">Preços, Condições &amp; Estratégia Comercial → Reunião</p>
                <label className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={suggestMeetingOnFinancial}
                    onChange={(e) => setSuggestMeetingOnFinancial(e.target.checked)}
                    className="rounded border-zinc-300 text-brand-600"
                  />
                  Sugerir reunião automaticamente
                </label>
              </div>

              <div>
                <label className="label text-xs">Palavras-chave financeiras / condições / negociação</label>
                <textarea
                  rows={2}
                  value={financialKeywords}
                  onChange={(e) => setFinancialKeywords(e.target.value)}
                  className="input w-full text-xs"
                  placeholder="preço, valor, aluguel, condições, financeiro, investimento, negociação, proposta..."
                />
              </div>

              <div>
                <label className="label text-xs">Texto de referência para sugestão de reunião</label>
                <textarea
                  rows={2}
                  value={financialMeetingSuggestion}
                  onChange={(e) => setFinancialMeetingSuggestion(e.target.value)}
                  className="input w-full text-xs"
                />
              </div>

              <div>
                <label className="label text-xs">Palavras-chave extras com destaque em azul no chat (opcional)</label>
                <input
                  type="text"
                  value={highlightKeywords}
                  onChange={(e) => setHighlightKeywords(e.target.value)}
                  className="input w-full text-xs"
                  placeholder="Ex.: inauguração, estacionamento, praça de alimentação, comercialização"
                />
                <span className="text-[10px] text-zinc-500 mt-0.5 block">
                  Além dos destaques automáticos da IA, qualquer termo listado aqui será destacado em azul no chat.
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONTEÚDO DA ABA DE HISTÓRICO DE VERSÕES */}
      {tab === "history" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-zinc-900">
                Histórico Completo de Versões
              </h2>
              <p className="text-xs text-zinc-500">
                Todas as alterações publicadas são arquivadas. Você pode restaurar qualquer versão anterior com 1 clique.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {[...versions].reverse().map((v) => {
              const vStatus = getVersionStatus(v);
              const isCurrent = vStatus === "active";
              const isPendingApproval = vStatus === "pending";
              return (
                <div
                  key={v.version}
                  className={`card p-5 transition ${
                    isCurrent
                      ? "border-2 border-emerald-500 bg-emerald-50/20 shadow-md"
                      : isPendingApproval
                        ? "border-2 border-amber-300 bg-amber-50/30"
                        : "hover:border-zinc-300"
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-zinc-900">
                          Versão {v.version}
                        </span>
                        {isCurrent ? (
                          <span className="rounded-full bg-emerald-100 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800 flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> ATIVA EM PRODUÇÃO
                          </span>
                        ) : isPendingApproval ? (
                          <span className="rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-800 flex items-center gap-1">
                            <Clock className="h-3 w-3" /> AGUARDANDO PUBLICAÇÃO
                          </span>
                        ) : (
                          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600">
                            Versão Anterior (Arquivada)
                          </span>
                        )}
                        <span className="text-xs text-zinc-400">
                          {new Date(v.published_at || v.created_at).toLocaleString("pt-BR")}
                        </span>
                      </div>

                      <p className="text-xs font-medium text-zinc-700">
                        {v.change_summary || "Alterações de configuração e prompt"}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 pt-1">
                        <span>Tom: <strong>{v.tone_of_voice}</strong></span>
                        <span>•</span>
                        <span>{v.knowledge_base_ids?.length || 0} bases conectadas</span>
                        <span>•</span>
                        <span>Canais: {(v.channels || []).join(", ")}</span>
                        {v.areas && v.areas.length > 0 && (
                          <>
                            <span>•</span>
                            <span>Áreas: {v.areas.map((a) => AREA_META[a]?.shortLabel ?? a).join(", ")}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => setInspectingVersion(v)}
                        className="btn-secondary text-xs py-1.5 px-3 flex items-center gap-1"
                      >
                        <Eye className="h-3.5 w-3.5" /> Ver Detalhes
                      </button>

                      {isPendingApproval && (
                        isCompanyAdmin ? (
                          <button
                            type="button"
                            onClick={() => handlePublishPending(v.version)}
                            disabled={isPending}
                            className="btn-primary text-xs py-1.5 px-3 bg-emerald-600 hover:bg-emerald-500 flex items-center gap-1"
                          >
                            <Rocket className="h-3.5 w-3.5" /> Publicar em Produção
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">
                            <Lock className="h-3 w-3" /> Publicação restrita ao Administrador
                          </span>
                        )
                      )}

                      {!isCurrent && !isPendingApproval && (!isDefaultOrchestrator || isCompanyAdmin) && (
                        <button
                          type="button"
                          onClick={() => handleRollback(v.version)}
                          disabled={isPending}
                          className="btn-primary text-xs py-1.5 px-3 bg-indigo-600 hover:bg-indigo-500 flex items-center gap-1"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Restaurar Versão
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* MODAL DE PUBLICAÇÃO DE NOVA VERSÃO */}
      {showPublishModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <Rocket className="h-5 w-5 text-brand-600" />
                <h3 className="text-base font-bold text-zinc-900">
                  {isDefaultOrchestrator
                    ? "Gerar Nova Versão do Orquestrador Padrão"
                    : "Publicar Nova Versão do Agente"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPublishModal(false)}
                className="text-zinc-400 hover:text-zinc-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isDefaultOrchestrator ? (
              <p className="text-xs text-zinc-600 leading-relaxed">
                Uma nova versão (<strong>Versão {Math.max(...versions.map((v) => v.version), 0) + 1}</strong>) será criada <strong>sem substituir a versão atual</strong> e <strong>sem publicar automaticamente</strong>. Ela ficará com status <em>Aguardando publicação</em> até que o Administrador da empresa a publique em produção.
              </p>
            ) : (
              <p className="text-xs text-zinc-600 leading-relaxed">
                Ao publicar, uma nova versão será gerada (<strong>Versão {Math.max(...versions.map((v) => v.version), 0) + 1}</strong>) e se tornará a única versão ativa no WhatsApp e Instagram. As versões anteriores continuam salvas no histórico.
              </p>
            )}

            <div>
              <label className="label">O que mudou nesta versão? (Opcional)</label>
              <textarea
                rows={3}
                value={changeSummary}
                onChange={(e) => setChangeSummary(e.target.value)}
                placeholder="Ex: Ajustei o tom de voz para mais acolhedor e adicionei a base de produtos..."
                className="input w-full text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowPublishModal(false)}
                className="btn-secondary text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handlePublish}
                disabled={isPending}
                className="btn-primary text-xs flex items-center gap-1.5"
              >
                <Rocket className="h-4 w-4" />
                {isPending
                  ? "Salvando..."
                  : isDefaultOrchestrator
                    ? "Criar Versão Pendente"
                    : "Confirmar & Publicar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE INSPEÇÃO DE VERSÃO HISTÓRICA */}
      {inspectingVersion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-white p-6 shadow-2xl space-y-4 overflow-hidden">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-zinc-900 flex items-center gap-2">
                  Detalhes da Versão {inspectingVersion.version}
                  {inspectingVersion.is_active && (
                    <span className="rounded-full bg-emerald-100 text-emerald-800 text-[10px] px-2 py-0.5 font-bold">
                      Ativa
                    </span>
                  )}
                </h3>
                <span className="text-xs text-zinc-400">
                  {inspectingVersion.published_at
                    ? `Publicada em ${new Date(inspectingVersion.published_at).toLocaleString("pt-BR")}`
                    : `Criada em ${new Date(inspectingVersion.created_at).toLocaleString("pt-BR")} (aguardando publicação)`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setInspectingVersion(null)}
                className="text-zinc-400 hover:text-zinc-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 text-xs pr-1">
              <div>
                <span className="font-bold text-zinc-800 block mb-1">Resumo das Alterações:</span>
                <p className="bg-zinc-50 p-2.5 rounded-lg text-zinc-700 border border-zinc-200">
                  {inspectingVersion.change_summary || "Sem descrição"}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="font-bold text-zinc-800 block">Nome do Agente:</span>
                  <span className="text-zinc-600">{inspectingVersion.name}</span>
                </div>
                <div>
                  <span className="font-bold text-zinc-800 block">Cargo / Papel:</span>
                  <span className="text-zinc-600">{inspectingVersion.role || "-"}</span>
                </div>
                <div>
                  <span className="font-bold text-zinc-800 block">Tom de Voz:</span>
                  <span className="text-zinc-600">{inspectingVersion.tone_of_voice}</span>
                </div>
                <div>
                  <span className="font-bold text-zinc-800 block">Bases Vinculadas:</span>
                  <span className="text-zinc-600">
                    {inspectingVersion.knowledge_base_ids?.length || 0} bases
                  </span>
                </div>
              </div>

              <div>
                <span className="font-bold text-zinc-800 block mb-1">Instruções / Prompt:</span>
                <pre className="bg-zinc-900 text-zinc-100 p-3 rounded-lg text-[11px] font-mono whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
                  {inspectingVersion.instructions}
                </pre>
              </div>
            </div>

            <div className="flex justify-between items-center border-t border-zinc-100 pt-3">
              <button
                type="button"
                onClick={() => setInspectingVersion(null)}
                className="btn-secondary text-xs"
              >
                Fechar
              </button>

              {!inspectingVersion.is_active && (
                <button
                  type="button"
                  onClick={() => {
                    const ver = inspectingVersion.version;
                    setInspectingVersion(null);
                    handleRollback(ver);
                  }}
                  className="btn-primary text-xs bg-indigo-600 hover:bg-indigo-500 flex items-center gap-1.5"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Restaurar esta Versão para Produção
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

