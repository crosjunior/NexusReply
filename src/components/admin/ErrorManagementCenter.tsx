"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  AlertTriangle,
  BookMarked,
  Camera,
  CheckCircle2,
  Clipboard,
  ExternalLink,
  Image as ImageIcon,
  Mail,
  Plus,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  createErrorTicketAction,
  deleteErrorCatalogAction,
  escalateErrorTicketAction,
  updateErrorTicketAction,
  upsertErrorCatalogAction,
} from "@/app/app/admin/errors/actions";
import {
  ERROR_CHANNELS,
  ERROR_SEVERITIES,
  ERROR_SEVERITY_META,
  ERROR_TICKET_STATUSES,
  ERROR_TICKET_STATUS_META,
  getChannelLabel,
  type ErrorCatalogEntry,
  type ErrorSeverity,
  type ErrorTicketRow,
  type ErrorTicketStatus,
} from "@/lib/errors/types";

interface WorkspaceOption {
  id: string;
  name: string;
}

interface Props {
  scope: "platform" | "company";
  currentWorkspaceId: string;
  currentWorkspaceName: string;
  platformAppName: string;
  supportEmail: string;
  workspaces: WorkspaceOption[];
  initialTickets: ErrorTicketRow[];
  initialCatalog: ErrorCatalogEntry[];
  initialSelectedTicketId: string | null;
  initialTab: "tickets" | "catalog";
  migrationPending: boolean;
}

function formatBrDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Comprime print de tela no navegador para WebP leve (máx 1440px) antes de subir ao Storage. */
async function compressScreenshotFile(file: File): Promise<File> {
  if (file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1440;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/webp", 0.82),
    );
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `print-${Date.now()}.webp`, { type: "image/webp" });
  } catch {
    return file;
  }
}

/** Captura 1 frame da tela do navegador nativamente (zero dependências externas). */
async function captureScreenFrame(): Promise<File> {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new Error("Seu navegador não suporta captura direta de tela. Use Upload ou Ctrl+V.");
  }
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 1 },
    audio: false,
  });
  try {
    const video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    await new Promise((r) => setTimeout(r, 150));

    const maxDim = 1440;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas indisponível.");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/webp", 0.85),
    );
    if (!blob) throw new Error("Falha ao capturar imagem da tela.");
    return new File([blob], `captura-${Date.now()}.webp`, { type: "image/webp" });
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

function buildSupportMailtoHref(opts: {
  recipient: string;
  subject: string;
  ticket: ErrorTicketRow;
  ticketUrl: string;
  extraMessage?: string;
}) {
  const bodyLines = [
    `Protocolo: ${opts.ticket.protocolo}`,
    `Código do Erro: ${opts.ticket.codigo}`,
    `Descrição: ${opts.ticket.descricao}`,
    `Empresa: ${opts.ticket.workspace_name} (${opts.ticket.workspace_id})`,
    `Canal: ${getChannelLabel(opts.ticket.canal)}`,
    `Origem: ${opts.ticket.origem || "Não informada"}`,
    `Data/Hora: ${formatBrDateTime(opts.ticket.ocorrencia_at)}`,
    `Status: ${ERROR_TICKET_STATUS_META[opts.ticket.status]?.label ?? opts.ticket.status}`,
    opts.ticket.relatorio ? `\nRelatório:\n${opts.ticket.relatorio}` : null,
    opts.extraMessage ? `\nObservação:\n${opts.extraMessage}` : null,
    opts.ticket.imagem_url ? `\nPrint: ${opts.ticket.imagem_url}` : null,
    `\nLink do chamado: ${opts.ticketUrl}`,
  ].filter(Boolean);

  const params = new URLSearchParams({
    subject: opts.subject,
    body: bodyLines.join("\n"),
  });
  return `mailto:${opts.recipient}?${params.toString()}`;
}

export function ErrorManagementCenter({
  scope,
  currentWorkspaceId,
  currentWorkspaceName,
  platformAppName,
  supportEmail,
  workspaces,
  initialTickets,
  initialCatalog,
  initialSelectedTicketId,
  initialTab,
  migrationPending,
}: Props) {
  const [tab, setTab] = useState<"tickets" | "catalog">(initialTab);
  const [tickets, setTickets] = useState<ErrorTicketRow[]>(initialTickets);
  const [catalog, setCatalog] = useState<ErrorCatalogEntry[]>(initialCatalog);

  // Filtros de chamados
  const [statusFilter, setStatusFilter] = useState<ErrorTicketStatus | "all">("all");
  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [workspaceFilter, setWorkspaceFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  // Detalhe de chamado selecionado
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(initialSelectedTicketId);
  const selectedTicket = useMemo(
    () => tickets.find((t) => t.id === selectedTicketId) ?? null,
    [tickets, selectedTicketId],
  );

  // Edição do chamado selecionado
  const [editStatus, setEditStatus] = useState<ErrorTicketStatus>("em_aberto");
  const [editSeverity, setEditSeverity] = useState<ErrorSeverity>("high");
  const [editReport, setEditReport] = useState("");
  const [editNewNote, setEditNewNote] = useState("");
  const [editImageUrl, setEditImageUrl] = useState<string | null>(null);
  const [escalateMsg, setEscalateMsg] = useState("");
  const [detailFeedback, setDetailFeedback] = useState<{
    type: "ok" | "warn" | "err";
    text: string;
    mailtoHref?: string;
  } | null>(null);

  // Modal de Novo Erro
  const [showNewModal, setShowNewModal] = useState(false);
  const [newWsId, setNewWsId] = useState(currentWorkspaceId);
  const [newCode, setNewCode] = useState("[MILLA:C3H3A3T]");
  const [newDesc, setNewDesc] = useState("");
  const [newOrigin, setNewOrigin] = useState("");
  const [newChannel, setNewChannel] = useState("webchat");
  const [newSeverity, setNewSeverity] = useState<ErrorSeverity>("high");
  const [newReport, setNewReport] = useState("");
  const [newImageUrl, setNewImageUrl] = useState<string | null>(null);
  const [newFeedback, setNewFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Modal de Catálogo de Códigos
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [catEditId, setCatEditId] = useState<string | undefined>(undefined);
  const [catCode, setCatCode] = useState("");
  const [catTitle, setCatTitle] = useState("");
  const [catDesc, setCatDesc] = useState("");
  const [catChannel, setCatChannel] = useState("webchat");
  const [catSeverity, setCatSeverity] = useState<ErrorSeverity>("high");
  const [catAction, setCatAction] = useState("");
  const [catSearch, setCatSearch] = useState("");
  const [catFeedback, setCatFeedback] = useState<string | null>(null);
  const [deleteCatalogTarget, setDeleteCatalogTarget] = useState<ErrorCatalogEntry | null>(null);

  const [uploadingPrint, setUploadingPrint] = useState(false);
  const [isPending, startTransition] = useTransition();
  const detailFileRef = useRef<HTMLInputElement>(null);
  const newFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!selectedTicket) return;
    setEditStatus(selectedTicket.status);
    setEditSeverity(selectedTicket.severidade);
    setEditReport(selectedTicket.relatorio ?? "");
    setEditImageUrl(selectedTicket.imagem_url ?? null);
    setEditNewNote("");
    setEscalateMsg("");
    setDetailFeedback(null);
  }, [selectedTicket]);

  // Suporte a colar print (Ctrl+V) dentro do modal aberto
  useEffect(() => {
    if (!showNewModal && !selectedTicket) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void handleUploadScreenshot(file, showNewModal ? "new" : "detail");
          }
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showNewModal, selectedTicket?.id, newWsId]);

  const counts = useMemo(() => {
    const acc: Record<ErrorTicketStatus, number> & { total: number } = {
      total: tickets.length,
      em_aberto: 0,
      pendente: 0,
      em_andamento: 0,
      concluido: 0,
      cancelado: 0,
    };
    for (const t of tickets) {
      if (t.status in acc) acc[t.status] += 1;
    }
    return acc;
  }, [tickets]);

  const filteredTickets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (channelFilter !== "all" && t.canal !== channelFilter) return false;
      if (scope === "platform" && workspaceFilter !== "all" && t.workspace_id !== workspaceFilter) return false;
      if (!q) return true;
      return (
        t.codigo.toLowerCase().includes(q) ||
        t.protocolo.toLowerCase().includes(q) ||
        t.descricao.toLowerCase().includes(q) ||
        (t.origem ?? "").toLowerCase().includes(q) ||
        t.workspace_name.toLowerCase().includes(q)
      );
    });
  }, [tickets, statusFilter, channelFilter, workspaceFilter, search, scope]);

  const filteredCatalog = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (c) =>
        c.codigo.toLowerCase().includes(q) ||
        c.titulo.toLowerCase().includes(q) ||
        c.descricao.toLowerCase().includes(q) ||
        c.canal_padrao.toLowerCase().includes(q),
    );
  }, [catalog, catSearch]);

  async function handleUploadScreenshot(rawFile: File, target: "new" | "detail") {
    setUploadingPrint(true);
    try {
      const compressed = await compressScreenshotFile(rawFile);
      const fd = new FormData();
      fd.append("file", compressed);
      fd.append(
        "workspaceId",
        target === "new" ? newWsId : selectedTicket?.workspace_id || currentWorkspaceId,
      );
      const res = await fetch("/api/admin/errors/screenshot", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string; error?: string };
      if (!res.ok || !json.url) {
        const msg = json.error || "Falha ao enviar o print.";
        if (target === "new") setNewFeedback({ type: "err", text: msg });
        else setDetailFeedback({ type: "err", text: msg });
        return;
      }

      if (target === "new") {
        setNewImageUrl(json.url);
        setNewFeedback({ type: "ok", text: "Print anexado com sucesso (otimizado em WebP)." });
      } else {
        setEditImageUrl(json.url);
        setDetailFeedback({ type: "ok", text: "Print carregado! Clique em Salvar alterações para gravar no chamado." });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao processar print.";
      if (target === "new") setNewFeedback({ type: "err", text: msg });
      else setDetailFeedback({ type: "err", text: msg });
    } finally {
      setUploadingPrint(false);
    }
  }

  async function handleCaptureScreen(target: "new" | "detail") {
    try {
      const file = await captureScreenFrame();
      await handleUploadScreenshot(file, target);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Captura cancelada.";
      if (target === "new") setNewFeedback({ type: "err", text: msg });
      else setDetailFeedback({ type: "err", text: msg });
    }
  }

  function applyCatalogPreset(codigo: string) {
    setNewCode(codigo);
    const match = catalog.find((c) => c.codigo === codigo);
    if (match) {
      setNewDesc(match.descricao);
      setNewChannel(match.canal_padrao);
      setNewSeverity(match.severidade);
    }
  }

  function openNewTicketModal() {
    const firstCat = catalog[0];
    setNewWsId(currentWorkspaceId);
    setNewCode(firstCat?.codigo || "[MILLA:C3H3A3T]");
    setNewDesc(firstCat?.descricao || "");
    setNewOrigin(typeof window !== "undefined" ? window.location.origin : "");
    setNewChannel(firstCat?.canal_padrao || "webchat");
    setNewSeverity(firstCat?.severidade || "high");
    setNewReport("");
    setNewImageUrl(null);
    setNewFeedback(null);
    setShowNewModal(true);
  }

  function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    setNewFeedback(null);
    startTransition(async () => {
      const res = await createErrorTicketAction({
        workspaceId: newWsId,
        codigo: newCode,
        descricao: newDesc,
        origem: newOrigin,
        canal: newChannel,
        severidade: newSeverity,
        relatorio: newReport,
        imagemUrl: newImageUrl || "",
      });
      if (!res.ok || !res.ticket) {
        setNewFeedback({ type: "err", text: res.error || "Não foi possível registrar o erro." });
        return;
      }
      setTickets((prev) => [res.ticket!, ...prev]);
      setShowNewModal(false);
      setSelectedTicketId(res.ticket.id);
      if (res.emailed) {
        setDetailFeedback({
          type: "ok",
          text: `Chamado ${res.ticket.protocolo} criado e alerta enviado por e-mail para ${res.recipient || supportEmail}.`,
        });
      } else {
        const subject = res.subject || `[${platformAppName}] ${res.ticket.workspace_name} — Erro ${res.ticket.codigo}`;
        const ticketUrl = res.ticketUrl || `${window.location.origin}/app/admin/errors?id=${res.ticket.id}`;
        setDetailFeedback({
          type: "warn",
          text: `Chamado ${res.ticket.protocolo} registrado! ${res.emailError || "SMTP não configurado no servidor."}`,
          mailtoHref: buildSupportMailtoHref({
            recipient: res.recipient || supportEmail,
            subject,
            ticket: res.ticket,
            ticketUrl,
          }),
        });
      }
    });
  }

  function handleSaveTicketUpdates(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTicket) return;
    setDetailFeedback(null);
    startTransition(async () => {
      const res = await updateErrorTicketAction({
        ticketId: selectedTicket.id,
        status: editStatus,
        severidade: editSeverity,
        relatorio: editReport,
        imagemUrl: editImageUrl,
        novaNota: editNewNote.trim() || null,
      });
      if (!res.ok || !res.ticket) {
        setDetailFeedback({ type: "err", text: res.error || "Erro ao atualizar chamado." });
        return;
      }
      setTickets((prev) => prev.map((t) => (t.id === res.ticket!.id ? res.ticket! : t)));
      setEditNewNote("");
      setDetailFeedback({ type: "ok", text: "Chamado atualizado com sucesso." });
    });
  }

  function handleEscalateSupport() {
    if (!selectedTicket) return;
    setDetailFeedback(null);
    startTransition(async () => {
      const res = await escalateErrorTicketAction({
        ticketId: selectedTicket.id,
        extraMessage: escalateMsg.trim() || undefined,
      });
      if (!res.ok || !res.ticket) {
        setDetailFeedback({ type: "err", text: res.error || "Não foi possível acionar o suporte." });
        return;
      }
      setTickets((prev) => prev.map((t) => (t.id === res.ticket!.id ? res.ticket! : t)));
      const extra = escalateMsg.trim();
      setEscalateMsg("");
      if (res.emailed) {
        setDetailFeedback({
          type: "ok",
          text: `Suporte técnico acionado com sucesso em ${res.recipient || supportEmail}!`,
        });
      } else {
        const subject = res.subject || `[${platformAppName}] ${res.ticket.workspace_name} — Erro ${res.ticket.codigo}`;
        const ticketUrl = res.ticketUrl || `${window.location.origin}/app/admin/errors?id=${res.ticket.id}`;
        setDetailFeedback({
          type: "warn",
          text: `Acionamento registrado no histórico. ${res.emailError || "Envie também clicando abaixo:"}`,
          mailtoHref: buildSupportMailtoHref({
            recipient: res.recipient || supportEmail,
            subject,
            ticket: res.ticket,
            ticketUrl,
            extraMessage: extra,
          }),
        });
      }
    });
  }

  function openCatalogModal(entry?: ErrorCatalogEntry) {
    setCatEditId(entry?.id);
    setCatCode(entry?.codigo ?? "");
    setCatTitle(entry?.titulo ?? "");
    setCatDesc(entry?.descricao ?? "");
    setCatChannel(entry?.canal_padrao ?? "webchat");
    setCatSeverity(entry?.severidade ?? "high");
    setCatAction(entry?.acao_recomendada ?? "");
    setCatFeedback(null);
    setShowCatalogModal(true);
  }

  function handleSaveCatalog(e: React.FormEvent) {
    e.preventDefault();
    setCatFeedback(null);
    startTransition(async () => {
      const res = await upsertErrorCatalogAction({
        id: catEditId,
        codigo: catCode,
        titulo: catTitle,
        descricao: catDesc,
        canal_padrao: catChannel,
        severidade: catSeverity,
        acao_recomendada: catAction,
      });
      if (!res.ok || !res.entry) {
        setCatFeedback(res.error || "Falha ao salvar código.");
        return;
      }
      setCatalog((prev) => {
        const exists = prev.some((c) => c.id === res.entry!.id);
        return exists
          ? prev.map((c) => (c.id === res.entry!.id ? res.entry! : c))
          : [...prev, res.entry!].sort((a, b) => a.codigo.localeCompare(b.codigo));
      });
      setShowCatalogModal(false);
    });
  }

  function handleDeleteCatalog(id: string) {
    const entry = catalog.find((c) => c.id === id) ?? null;
    setDeleteCatalogTarget(entry);
  }

  function confirmDeleteCatalog() {
    if (!deleteCatalogTarget) return;
    const targetId = deleteCatalogTarget.id;
    startTransition(async () => {
      const res = await deleteErrorCatalogAction(targetId);
      if (res.ok) {
        setCatalog((prev) => prev.filter((c) => c.id !== targetId));
        setDeleteCatalogTarget(null);
      }
    });
  }

  if (migrationPending) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        <p className="font-semibold">Migration pendente: 0053_platform_error_management.sql</p>
        <p className="mt-1 text-xs">
          Aplique a migration no banco de dados para ativar a Central de Gestão de Erros e Catálogo de Códigos.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Abas principais */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("tickets")}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === "tickets"
                ? "bg-zinc-900 text-white"
                : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
            }`}
          >
            <AlertTriangle className="h-4 w-4" />
            Chamados de Erros ({counts.total})
          </button>
          <button
            type="button"
            onClick={() => setTab("catalog")}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === "catalog"
                ? "bg-zinc-900 text-white"
                : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
            }`}
          >
            <BookMarked className="h-4 w-4" />
            Coleção de Códigos de Erro ({catalog.length})
          </button>
        </div>

        {tab === "tickets" ? (
          <button type="button" onClick={openNewTicketModal} className="btn-primary text-xs">
            <Plus className="h-4 w-4" />
            Registrar Novo Erro / Acionar Suporte
          </button>
        ) : (
          <button type="button" onClick={() => openCatalogModal()} className="btn-primary text-xs">
            <Plus className="h-4 w-4" />
            Novo Código de Erro
          </button>
        )}
      </div>

      {tab === "tickets" ? (
        <div className="space-y-5">
          {/* KPIs clicáveis por status */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={`card p-3.5 text-left transition ${statusFilter === "all" ? "ring-2 ring-zinc-900" : "hover:bg-zinc-50"}`}
            >
              <div className="text-[11px] font-semibold text-zinc-500">Total</div>
              <div className="mt-1 text-2xl font-bold text-zinc-900">{counts.total}</div>
            </button>
            {ERROR_TICKET_STATUSES.map((st) => {
              const meta = ERROR_TICKET_STATUS_META[st];
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === st ? "all" : st)}
                  className={`card p-3.5 text-left transition ${statusFilter === st ? "ring-2 ring-zinc-900" : "hover:bg-zinc-50"}`}
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-600">
                    <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                    {meta.label}
                  </div>
                  <div className="mt-1 text-2xl font-bold text-zinc-900">{counts[st]}</div>
                </button>
              );
            })}
          </div>

          {/* Barra de filtros */}
          <div className="card flex flex-wrap items-center gap-3 p-3.5">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por código ([MILLA:C3H3A3T]), protocolo, descrição ou URL..."
                className="input w-full pl-9 text-xs"
              />
            </div>

            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="input text-xs"
              aria-label="Filtrar por canal"
            >
              <option value="all">Todos os canais</option>
              {ERROR_CHANNELS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>

            {scope === "platform" && (
              <select
                value={workspaceFilter}
                onChange={(e) => setWorkspaceFilter(e.target.value)}
                className="input text-xs"
                aria-label="Filtrar por empresa"
              >
                <option value="all">Todas as empresas</option>
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Lista de erros */}
          <div className="card overflow-hidden">
            {filteredTickets.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-500">
                Nenhum erro registrado com os filtros atuais.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] uppercase text-zinc-500">
                    <tr>
                      <th className="px-4 py-3">Código / Protocolo</th>
                      <th className="px-4 py-3">Descrição & Origem</th>
                      <th className="px-4 py-3">Empresa</th>
                      <th className="px-4 py-3">Canal</th>
                      <th className="px-4 py-3">Data / Hora</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filteredTickets.map((t) => {
                      const stMeta = ERROR_TICKET_STATUS_META[t.status] ?? ERROR_TICKET_STATUS_META.em_aberto;
                      const sevMeta = ERROR_SEVERITY_META[t.severidade] ?? ERROR_SEVERITY_META.high;
                      return (
                        <tr
                          key={t.id}
                          onClick={() => setSelectedTicketId(t.id)}
                          className="cursor-pointer transition hover:bg-zinc-50"
                        >
                          <td className="px-4 py-3 align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-red-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-red-700 ring-1 ring-red-200">
                                {t.codigo}
                              </span>
                              {t.ocorrencias_count > 1 && (
                                <span
                                  title="Ocorrências agrupadas automaticamente (deduplicação)"
                                  className="rounded-full bg-zinc-900 px-1.5 py-0.5 text-[10px] font-bold text-white"
                                >
                                  ×{t.ocorrencias_count}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 font-mono text-[10px] text-zinc-400">{t.protocolo}</div>
                          </td>
                          <td className="max-w-sm px-4 py-3 align-top">
                            <div className="font-semibold text-zinc-900">{t.descricao}</div>
                            {t.origem && (
                              <div className="mt-0.5 truncate text-[11px] text-zinc-500" title={t.origem}>
                                {t.origem}
                              </div>
                            )}
                            <div className="mt-1 flex items-center gap-2">
                              <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-medium ${sevMeta.badgeClass}`}>
                                {sevMeta.label}
                              </span>
                              {t.imagem_url && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-600">
                                  <ImageIcon className="h-3 w-3" /> Print anexado
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 align-top">
                            <div className="font-medium text-zinc-800">{t.workspace_name || "Empresa"}</div>
                            <div className="font-mono text-[10px] text-zinc-400">{t.workspace_id.slice(0, 8)}…</div>
                          </td>
                          <td className="px-4 py-3 align-top text-zinc-700">{getChannelLabel(t.canal)}</td>
                          <td className="px-4 py-3 align-top text-zinc-600 whitespace-nowrap">
                            <div>{formatBrDateTime(t.ocorrencia_at)}</div>
                            {t.ocorrencias_count > 1 && (
                              <div className="text-[10px] text-zinc-400">
                                Última: {formatBrDateTime(t.ultima_ocorrencia_at)}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 align-top">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${stMeta.badgeClass}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${stMeta.dotClass}`} />
                              {stMeta.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top text-right">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedTicketId(t.id);
                              }}
                              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100"
                            >
                              Gerenciar
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Aba 2: Coleção de Códigos de Erro */
        <div className="space-y-4">
          <div className="card flex flex-wrap items-center gap-3 p-3.5">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={catSearch}
                onChange={(e) => setCatSearch(e.target.value)}
                placeholder="Pesquisar código, título ou descrição do erro..."
                className="input w-full pl-9 text-xs"
              />
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {filteredCatalog.map((entry) => {
              const sev = ERROR_SEVERITY_META[entry.severidade] ?? ERROR_SEVERITY_META.high;
              return (
                <div key={entry.id} className="card flex flex-col justify-between gap-3 p-4">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-red-50 px-2 py-0.5 font-mono text-xs font-bold text-red-700 ring-1 ring-red-200">
                          {entry.codigo}
                        </span>
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${sev.badgeClass}`}>
                          {sev.label}
                        </span>
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
                          {getChannelLabel(entry.canal_padrao)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openCatalogModal(entry)}
                          className="rounded px-2 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100"
                        >
                          Editar
                        </button>
                        {scope === "platform" && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCatalog(entry.id)}
                            className="rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                            title="Remover código"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <h3 className="text-sm font-bold text-zinc-900">{entry.titulo}</h3>
                    <p className="text-xs text-zinc-600">{entry.descricao}</p>

                    {entry.acao_recomendada && (
                      <div className="rounded-lg bg-zinc-50 p-2.5 text-[11px] text-zinc-700">
                        <span className="font-semibold text-zinc-900">Ação recomendada: </span>
                        {entry.acao_recomendada}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal de Detalhes / Gestão do Chamado */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-red-50 px-2 py-0.5 font-mono text-xs font-bold text-red-700 ring-1 ring-red-200">
                    {selectedTicket.codigo}
                  </span>
                  <span className="font-mono text-xs text-zinc-500">{selectedTicket.protocolo}</span>
                  {selectedTicket.ocorrencias_count > 1 && (
                    <span className="rounded-full bg-zinc-900 px-2 py-0.5 text-[10px] font-bold text-white">
                      {selectedTicket.ocorrencias_count} ocorrências
                    </span>
                  )}
                </div>
                <h2 className="mt-1.5 text-base font-bold text-zinc-900">{selectedTicket.descricao}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTicketId(null)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
              {detailFeedback && (
                <div
                  className={`rounded-xl border p-3 ${
                    detailFeedback.type === "ok"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : detailFeedback.type === "warn"
                        ? "border-amber-200 bg-amber-50 text-amber-900"
                        : "border-red-200 bg-red-50 text-red-800"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="space-y-1.5">
                      <p className="font-medium">{detailFeedback.text}</p>
                      {detailFeedback.mailtoHref && (
                        <a
                          href={detailFeedback.mailtoHref}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100/60"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          Abrir e-mail pronto para {supportEmail}
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Metadados */}
              <div className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 sm:grid-cols-2">
                <div>
                  <span className="text-[10px] font-semibold uppercase text-zinc-500">Empresa (IDEMPRESA)</span>
                  <div className="font-semibold text-zinc-900">{selectedTicket.workspace_name}</div>
                  <div className="font-mono text-[10px] text-zinc-500">{selectedTicket.workspace_id}</div>
                </div>
                <div>
                  <span className="text-[10px] font-semibold uppercase text-zinc-500">Canal & Data/Hora</span>
                  <div className="font-semibold text-zinc-900">{getChannelLabel(selectedTicket.canal)}</div>
                  <div className="text-[11px] text-zinc-600">
                    Gerado: {formatBrDateTime(selectedTicket.ocorrencia_at)}
                    {selectedTicket.ocorrencias_count > 1 && ` • Última: ${formatBrDateTime(selectedTicket.ultima_ocorrencia_at)}`}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-[10px] font-semibold uppercase text-zinc-500">Origem (Endereço da página)</span>
                  <div className="mt-0.5 flex items-center gap-1.5 break-all font-medium text-zinc-800">
                    {selectedTicket.origem ? (
                      <>
                        <span>{selectedTicket.origem}</span>
                        {/^https?:\/\//i.test(selectedTicket.origem) && (
                          <a
                            href={selectedTicket.origem}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 hover:underline"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </>
                    ) : (
                      <span className="text-zinc-400">Não informada</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Formulário de Status, Relatório e Print */}
              <form onSubmit={handleSaveTicketUpdates} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-zinc-700">Status do Chamado</label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as ErrorTicketStatus)}
                      className="input w-full text-xs"
                    >
                      {ERROR_TICKET_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {ERROR_TICKET_STATUS_META[st].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-zinc-700">Severidade</label>
                    <select
                      value={editSeverity}
                      onChange={(e) => setEditSeverity(e.target.value as ErrorSeverity)}
                      className="input w-full text-xs"
                    >
                      {ERROR_SEVERITIES.map((sev) => (
                        <option key={sev} value={sev}>
                          {ERROR_SEVERITY_META[sev].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-zinc-700">
                    Relatório / Informações detalhadas sobre o erro
                  </label>
                  <textarea
                    rows={3}
                    value={editReport}
                    onChange={(e) => setEditReport(e.target.value)}
                    placeholder="Descreva passos para reproduzir, impacto ou detalhes observados..."
                    className="input w-full text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-zinc-700">
                    Adicionar atualização ao histórico (opcional)
                  </label>
                  <input
                    type="text"
                    value={editNewNote}
                    onChange={(e) => setEditNewNote(e.target.value)}
                    placeholder="Ex.: Testado novamente após recarga de créditos..."
                    className="input w-full text-xs"
                  />
                </div>

                {/* Print da Tela */}
                <div className="space-y-2 rounded-xl border border-zinc-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-zinc-700">
                      Print da tela (envie, cole com Ctrl+V ou capture agora)
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        ref={detailFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadScreenshot(f, "detail");
                          e.target.value = "";
                        }}
                      />
                      <button
                        type="button"
                        disabled={uploadingPrint}
                        onClick={() => detailFileRef.current?.click()}
                        className="btn-secondary text-[11px]"
                      >
                        <Upload className="h-3.5 w-3.5" /> Enviar imagem
                      </button>
                      <button
                        type="button"
                        disabled={uploadingPrint}
                        onClick={() => void handleCaptureScreen("detail")}
                        className="btn-secondary text-[11px]"
                      >
                        <Camera className="h-3.5 w-3.5" /> Capturar tela
                      </button>
                      {editImageUrl && (
                        <button
                          type="button"
                          onClick={() => setEditImageUrl(null)}
                          className="rounded-lg border border-red-200 px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50"
                        >
                          Remover
                        </button>
                      )}
                    </div>
                  </div>
                  {uploadingPrint && <p className="text-[11px] text-zinc-500">Comprimindo e enviando print…</p>}
                  {editImageUrl ? (
                    <a href={editImageUrl} target="_blank" rel="noopener noreferrer" className="block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={editImageUrl}
                        alt="Print do erro"
                        className="max-h-56 w-auto rounded-lg border border-zinc-200 object-contain"
                      />
                    </a>
                  ) : (
                    <p className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <Clipboard className="h-3.5 w-3.5" /> Nenhum print anexado. Você pode pressionar Ctrl+V para colar uma captura aqui.
                    </p>
                  )}
                </div>

                <div className="flex justify-end">
                  <button type="submit" disabled={isPending} className="btn-primary text-xs">
                    {isPending ? "Salvando..." : "Salvar alterações"}
                  </button>
                </div>
              </form>

              {/* Card Acionar Suporte Técnico */}
              <div className="space-y-2.5 rounded-xl border border-blue-200 bg-blue-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-blue-950">
                      Acionar Suporte de Tecnologia ({supportEmail})
                    </h3>
                    <p className="text-[11px] text-blue-800">
                      Envia e-mail com nome da aplicação ({platformAppName}), empresa, código {selectedTicket.codigo}, print e link direto para este chamado.
                    </p>
                  </div>
                  {selectedTicket.suporte_acionado_em && (
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-blue-700 ring-1 ring-blue-200">
                      Acionado {selectedTicket.suporte_acionamentos_count}× • Último: {formatBrDateTime(selectedTicket.suporte_acionado_em)}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={escalateMsg}
                    onChange={(e) => setEscalateMsg(e.target.value)}
                    placeholder="Mensagem adicional opcional para o time de tecnologia..."
                    className="input flex-1 bg-white text-xs"
                  />
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={handleEscalateSupport}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Acionar suporte por e-mail
                  </button>
                </div>
              </div>

              {/* Histórico */}
              {selectedTicket.historico_notas.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                    Histórico do chamado
                  </h3>
                  <div className="space-y-1.5">
                    {[...selectedTicket.historico_notas].reverse().map((note, idx) => (
                      <div key={idx} className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px]">
                        <div className="flex items-center justify-between text-[10px] text-zinc-500">
                          <span className="font-semibold text-zinc-700">{note.author}</span>
                          <span>{formatBrDateTime(note.at)}</span>
                        </div>
                        <p className="mt-0.5 whitespace-pre-wrap text-zinc-800">{note.text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Registrar Novo Erro */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-zinc-900">Registrar Novo Erro / Chamado Técnico</h2>
                <p className="text-[11px] text-zinc-500">
                  Ao registrar, o suporte de tecnologia ({supportEmail}) é notificado automaticamente com o link deste chamado.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="flex-1 space-y-3.5 overflow-y-auto p-5 text-xs">
              {catalog.length > 0 && (
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-zinc-700">
                    Selecionar da Coleção de Códigos (preenche automaticamente)
                  </label>
                  <select
                    value={catalog.some((c) => c.codigo === newCode) ? newCode : ""}
                    onChange={(e) => {
                      if (e.target.value) applyCatalogPreset(e.target.value);
                    }}
                    className="input w-full text-xs"
                  >
                    <option value="">— Escolher código pré-cadastrado ou digitar abaixo —</option>
                    {catalog.map((c) => (
                      <option key={c.id} value={c.codigo}>
                        {c.codigo} — {c.titulo}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-zinc-700">Código do Erro *</label>
                  <input
                    type="text"
                    required
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="[MILLA:C3H3A3T]"
                    className="input w-full font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-zinc-700">Empresa</label>
                  {scope === "platform" ? (
                    <select
                      value={newWsId}
                      onChange={(e) => setNewWsId(e.target.value)}
                      className="input w-full text-xs"
                    >
                      {workspaces.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input type="text" disabled value={currentWorkspaceName} className="input w-full bg-zinc-50 text-xs" />
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-zinc-700">Descrição do Erro *</label>
                <input
                  type="text"
                  required
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Ex.: Chatbot da Landing Page Indisponível"
                  className="input w-full text-xs"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1 sm:col-span-1">
                  <label className="text-[11px] font-semibold text-zinc-700">Canal *</label>
                  <select
                    value={newChannel}
                    onChange={(e) => setNewChannel(e.target.value)}
                    className="input w-full text-xs"
                  >
                    {ERROR_CHANNELS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1 sm:col-span-1">
                  <label className="text-[11px] font-semibold text-zinc-700">Severidade</label>
                  <select
                    value={newSeverity}
                    onChange={(e) => setNewSeverity(e.target.value as ErrorSeverity)}
                    className="input w-full text-xs"
                  >
                    {ERROR_SEVERITIES.map((sev) => (
                      <option key={sev} value={sev}>
                        {ERROR_SEVERITY_META[sev].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1 sm:col-span-1">
                  <label className="text-[11px] font-semibold text-zinc-700">Origem (URL da página)</label>
                  <input
                    type="text"
                    value={newOrigin}
                    onChange={(e) => setNewOrigin(e.target.value)}
                    placeholder="https://app.nexusia.work/lp/sua-pagina"
                    className="input w-full text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-zinc-700">Relatório / Mais detalhes</label>
                <textarea
                  rows={3}
                  value={newReport}
                  onChange={(e) => setNewReport(e.target.value)}
                  placeholder="Informe o que aconteceu, passos realizados ou comportamento esperado..."
                  className="input w-full text-xs"
                />
              </div>

              {/* Print */}
              <div className="space-y-2 rounded-xl border border-zinc-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-zinc-700">Print da Tela (Upload, Ctrl+V ou Captura)</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={newFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadScreenshot(f, "new");
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingPrint}
                      onClick={() => newFileRef.current?.click()}
                      className="btn-secondary text-[11px]"
                    >
                      <Upload className="h-3.5 w-3.5" /> Anexar
                    </button>
                    <button
                      type="button"
                      disabled={uploadingPrint}
                      onClick={() => void handleCaptureScreen("new")}
                      className="btn-secondary text-[11px]"
                    >
                      <Camera className="h-3.5 w-3.5" /> Capturar tela
                    </button>
                  </div>
                </div>
                {newImageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={newImageUrl}
                    alt="Prévia do print"
                    className="max-h-40 rounded-lg border border-zinc-200 object-contain"
                  />
                )}
              </div>

              {newFeedback && (
                <p className={`text-xs font-medium ${newFeedback.type === "err" ? "text-red-600" : "text-emerald-700"}`}>
                  {newFeedback.text}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowNewModal(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={isPending || uploadingPrint} className="btn-primary text-xs">
                  {isPending ? "Registrando..." : "Registrar Erro e Notificar Suporte"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Criar / Editar Código no Catálogo */}
      {showCatalogModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
              <h2 className="text-base font-bold text-zinc-900">
                {catEditId ? "Editar Código de Erro" : "Novo Código na Coleção de Erros"}
              </h2>
              <button
                type="button"
                onClick={() => setShowCatalogModal(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCatalog} className="space-y-3 p-5 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-zinc-700">Código *</label>
                  <input
                    type="text"
                    required
                    value={catCode}
                    onChange={(e) => setCatCode(e.target.value)}
                    placeholder="[MILLA:C3H3A3T]"
                    className="input w-full font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-zinc-700">Severidade</label>
                  <select
                    value={catSeverity}
                    onChange={(e) => setCatSeverity(e.target.value as ErrorSeverity)}
                    className="input w-full text-xs"
                  >
                    {ERROR_SEVERITIES.map((sev) => (
                      <option key={sev} value={sev}>
                        {ERROR_SEVERITY_META[sev].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-zinc-700">Título curto *</label>
                <input
                  type="text"
                  required
                  value={catTitle}
                  onChange={(e) => setCatTitle(e.target.value)}
                  placeholder="Chatbot da Landing Page Indisponível"
                  className="input w-full text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-zinc-700">Descrição completa *</label>
                <textarea
                  rows={2}
                  required
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  className="input w-full text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-zinc-700">Canal padrão</label>
                <select
                  value={catChannel}
                  onChange={(e) => setCatChannel(e.target.value)}
                  className="input w-full text-xs"
                >
                  {ERROR_CHANNELS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-zinc-700">Ação recomendada para resolução</label>
                <textarea
                  rows={2}
                  value={catAction}
                  onChange={(e) => setCatAction(e.target.value)}
                  placeholder="Ex.: Verificar créditos da IA no Console Global ou reconectar instância WhatsApp."
                  className="input w-full text-xs"
                />
              </div>
              {catFeedback && <p className="font-medium text-red-600">{catFeedback}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCatalogModal(false)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={isPending} className="btn-primary text-xs">
                  {isPending ? "Salvando..." : "Salvar código"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteCatalogTarget)}
        title="Remover código da coleção"
        subtitle={deleteCatalogTarget?.codigo}
        confirmLabel="Remover código"
        danger
        pending={isPending}
        onConfirm={confirmDeleteCatalog}
        onClose={() => setDeleteCatalogTarget(null)}
      >
        <p className="text-xs text-zinc-600">
          Deseja remover o código{" "}
          <span className="font-mono font-semibold text-zinc-900">{deleteCatalogTarget?.codigo}</span>{" "}
          ({deleteCatalogTarget?.titulo}) da coleção de erros? Chamados já abertos permanecem preservados.
        </p>
      </ConfirmDialog>
    </div>
  );
}
