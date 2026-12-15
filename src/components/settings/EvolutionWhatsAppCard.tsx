"use client";

import { useState, useEffect, useTransition } from "react";
import { useConfirm } from "@/context/ConfirmContext";
import {
  QrCode,
  Smartphone,
  RefreshCw,
  ExternalLink,
  Power,
  Copy,
  Check,
  Radio,
  AlertTriangle,
  Zap,
  Plus,
  Send,
  Trash2,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import {
  type EvolutionState,
  getEvolutionStatus,
  createEvolutionConnectionAction,
  deleteEvolutionConnectionAction,
  fetchQrCode,
  fetchPairingCode,
  configureWebhook,
  disconnectInstance,
  testEvolutionMessageAction,
} from "@/app/app/settings/evolution-actions";

function formatBrPhone(raw: string) {
  const d = raw.replace(/\D/g, "");
  if (d.length === 13 && d.startsWith("55")) {
    return `+55 (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  }
  if (d.length === 12 && d.startsWith("55")) {
    return `+55 (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  }
  return d ? `+${d}` : "Não conectado";
}

export function EvolutionWhatsAppCard({
  initialConnections,
}: {
  initialConnections: EvolutionState[];
}) {
  const confirmDialog = useConfirm();
  const [connections, setConnections] = useState<EvolutionState[]>(initialConnections);
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Modal Criar Nova Instância
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Modal QR Code (por instância)
  const [qrTarget, setQrTarget] = useState<string | null>(null);
  const [qrBase64, setQrBase64] = useState<string | null>(null);
  const [qrCountdown, setQrCountdown] = useState(25);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);

  // Modal Código de Pareamento (por instância)
  const [pairingTarget, setPairingTarget] = useState<string | null>(null);
  const [pairingPhone, setPairingPhone] = useState("");
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [pairingLoading, setPairingLoading] = useState(false);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Modal Testar Mensagem Real (por instância)
  const [testTarget, setTestTarget] = useState<EvolutionState | null>(null);
  const [testPhone, setTestPhone] = useState("");
  const [testMsg, setTestMsg] = useState("Olá! Este é um teste de conexão do WhatsApp via NexusReply ✅");
  const [testingMsg, setTestingMsg] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Atualiza status automaticamente enquanto modal de QR ou Pareamento estiver aberto
  const activePollTarget = qrTarget || pairingTarget;
  useEffect(() => {
    if (!activePollTarget) return;
    const poll = setInterval(async () => {
      const next = await getEvolutionStatus(activePollTarget);
      setConnections((prev) =>
        prev.map((c) => (c.instanceName === activePollTarget ? { ...c, ...next, displayName: c.displayName } : c)),
      );
      if (next.status === "open") {
        setQrTarget(null);
        setPairingTarget(null);
        setFeedback({
          type: "success",
          message: `WhatsApp (${activePollTarget}) conectado com sucesso!`,
        });
      }
    }, 3000);
    return () => clearInterval(poll);
  }, [activePollTarget]);

  // Auto-refresh do QR Code a cada 25s
  useEffect(() => {
    if (!qrTarget) return;
    const interval = setInterval(() => {
      setQrCountdown((prev) => {
        if (prev <= 1) {
          void loadQr(qrTarget);
          return 25;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [qrTarget]);

  async function loadQr(instanceName: string) {
    setQrLoading(true);
    setQrError(null);
    const res = await fetchQrCode(instanceName);
    setQrLoading(false);
    if (res.ok && res.base64) {
      setQrBase64(res.base64);
      setQrCountdown(25);
    } else {
      setQrBase64(null);
      setQrError(res.error || "Não foi possível carregar o QR Code da Evolution API.");
    }
  }

  function handleOpenQr(instanceName: string) {
    setQrError(null);
    setQrBase64(null);
    setQrTarget(instanceName);
    void loadQr(instanceName);
  }

  function handleOpenPairing(conn: EvolutionState) {
    setPairingError(null);
    setPairingCode(null);
    setPairingPhone(conn.phoneNumber || "");
    setPairingTarget(conn.instanceName);
  }

  async function handleCreateConnection(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    const res = await createEvolutionConnectionAction(newName);
    setCreating(false);
    if (!res.ok || !res.connection) {
      setCreateError(res.error || "Falha ao criar instância.");
      return;
    }
    const created = res.connection;
    setConnections((prev) => [...prev, created]);
    setCreateOpen(false);
    setNewName("");
    setFeedback({
      type: "success",
      message: `Instância "${created.displayName}" (${created.instanceName}) criada automaticamente! Leia o QR Code ou use o código de pareamento.`,
    });
    handleOpenQr(created.instanceName);
  }

  async function handleGeneratePairingCode(e: React.FormEvent) {
    e.preventDefault();
    if (!pairingTarget) return;
    setPairingLoading(true);
    setPairingCode(null);
    setPairingError(null);
    const res = await fetchPairingCode(pairingPhone, pairingTarget);
    setPairingLoading(false);
    if (res.ok && res.code) {
      setPairingCode(res.code);
    } else {
      setPairingError(res.error || "Falha ao solicitar código de pareamento no celular.");
    }
  }

  function copyCode() {
    if (!pairingCode) return;
    navigator.clipboard.writeText(pairingCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleSyncWebhook(instanceName: string) {
    startTransition(async () => {
      const res = await configureWebhook(instanceName);
      setFeedback({
        type: res.ok ? "success" : "error",
        message: res.message || res.error || "",
      });
    });
  }

  async function handleDisconnect(instanceName: string) {
    const ok = await confirmDialog({
      title: "Desconectar sessão do WhatsApp",
      description: `Deseja desconectar a sessão do WhatsApp na instância ${instanceName}?`,
      confirmLabel: "Desconectar",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await disconnectInstance(instanceName);
      if (res.ok) {
        setConnections((prev) =>
          prev.map((c) => (c.instanceName === instanceName ? { ...c, status: "close" } : c)),
        );
      }
      setFeedback({
        type: res.ok ? "success" : "error",
        message: res.message || res.error || "",
      });
    });
  }

  async function handleDelete(conn: EvolutionState) {
    const ok = await confirmDialog({
      title: "Excluir conexão WhatsApp",
      description: `Excluir a conexão "${conn.displayName}" (${conn.instanceName})?\n\nA instância será removida da Evolution API e você poderá criar outra conexão com um novo número. O histórico de conversas no Inbox será preservado.`,
      confirmLabel: "Excluir conexão",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await deleteEvolutionConnectionAction(conn.instanceName);
      if (res.ok) {
        setConnections((prev) => prev.filter((c) => c.instanceName !== conn.instanceName));
      }
      setFeedback({
        type: res.ok ? "success" : "error",
        message: res.message || res.error || "",
      });
    });
  }

  async function handleSendTestMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!testTarget) return;
    setTestingMsg(true);
    setTestResult(null);
    const res = await testEvolutionMessageAction(testTarget.instanceName, testPhone, testMsg);
    setTestingMsg(false);
    setTestResult({
      ok: Boolean(res.ok),
      message: res.message || res.error || "Erro ao enviar mensagem.",
    });
  }

  const pairingConn = pairingTarget ? connections.find((c) => c.instanceName === pairingTarget) : null;

  return (
    <div className="space-y-4">
      {/* Cabeçalho da Seção Evolution */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white shadow-xs">
            <Radio className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-zinc-900">WhatsApp (Evolution API)</h2>
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 border border-emerald-200">
                Multi-números · Baileys
              </span>
            </div>
            <p className="text-xs text-zinc-500">
              Conecte um ou mais números de WhatsApp via QR Code ou Código de Pareamento. Novas instâncias são criadas automaticamente.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setCreateError(null);
            setNewName("");
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 transition self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          Adicionar Novo WhatsApp
        </button>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl p-3 text-xs ${
            feedback.type === "success"
              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
              : "bg-red-50 text-red-800 border border-red-200"
          }`}
        >
          <span>{feedback.message}</span>
          <button onClick={() => setFeedback(null)} className="text-xs font-bold opacity-60 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {connections.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-8 text-center space-y-3">
          <p className="text-sm font-medium text-zinc-700">Nenhuma conexão WhatsApp (Evolution) configurada.</p>
          <p className="text-xs text-zinc-500">
            Clique abaixo para criar automaticamente uma nova instância e conectar seu telefone.
          </p>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" /> Criar Conexão WhatsApp
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {connections.map((state) => {
            const isConnected = state.status === "open";
            const isConnecting = state.status === "connecting";

            return (
              <div
                key={state.instanceName}
                className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 shadow-xs space-y-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-100 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold text-zinc-900">{state.displayName}</span>
                      <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-600 border border-zinc-200">
                        {state.instanceName}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {isConnected ? (
                      <div className="flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200">
                        <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                        Conectado e Ativo
                      </div>
                    ) : isConnecting ? (
                      <div className="flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 border border-amber-200">
                        <span className="h-2 w-2 rounded-full bg-amber-500 animate-ping" />
                        Conectando...
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 rounded-full bg-zinc-100 px-3 py-1 text-xs font-semibold text-zinc-700 border border-zinc-200">
                        <span className="h-2 w-2 rounded-full bg-amber-500" />
                        Aguardando Pareamento / QR
                      </div>
                    )}
                  </div>
                </div>

                {/* Info da Instância */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 rounded-xl bg-zinc-50 p-4 border border-zinc-200/80">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Instância
                    </span>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="text-sm font-bold text-zinc-900">{state.instanceName}</span>
                      <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700">
                        {state.channel}
                      </span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Número Conectado
                    </span>
                    <div className="mt-1 text-sm font-bold text-zinc-900 font-mono">
                      {formatBrPhone(state.phoneNumber)}
                    </div>
                  </div>

                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Servidor Evolution
                    </span>
                    <div className="mt-1 text-xs font-mono text-zinc-600 truncate">{state.serverUrl}</div>
                  </div>
                </div>

                {/* Botões de Ação */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenQr(state.instanceName)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 transition"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    Conectar via QR Code
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenPairing(state)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-xs hover:bg-zinc-50 transition"
                  >
                    <Smartphone className="h-3.5 w-3.5 text-emerald-600" />
                    Código de Pareamento
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTestResult(null);
                      setTestTarget(state);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700 shadow-xs hover:bg-brand-100 transition"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Testar Mensagem
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSyncWebhook(state.instanceName)}
                    disabled={isPending}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-xs hover:bg-zinc-50 transition"
                  >
                    <Zap className="h-3.5 w-3.5 text-amber-500" />
                    Sincronizar Webhook
                  </button>

                  <a
                    href={state.managerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-xs hover:bg-zinc-50 transition"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-blue-500" />
                    Manager
                  </a>

                  <div className="ml-auto flex items-center gap-2">
                    {isConnected && (
                      <button
                        type="button"
                        onClick={() => handleDisconnect(state.instanceName)}
                        disabled={isPending}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition"
                      >
                        <Power className="h-3.5 w-3.5" />
                        Desconectar
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDelete(state)}
                      disabled={isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Excluir
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Criar Nova Instância Evolution */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <Plus className="h-5 w-5 text-emerald-600" />
                <h3 className="font-bold text-zinc-900">Adicionar Novo WhatsApp (Evolution)</h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-zinc-400 hover:text-zinc-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-zinc-500">
              Uma nova instância será criada automaticamente na Evolution API com o webhook já configurado para o seu workspace.
            </p>

            {createError && (
              <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-800">
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateConnection} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Nome identificador da conexão
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ex: Comercial, Suporte, Filial Centro"
                  className="input w-full text-sm"
                  required
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {creating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Criando instância...
                    </>
                  ) : (
                    "Criar e Conectar"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal QR Code */}
      {qrTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <QrCode className="h-5 w-5 text-emerald-600" />
                <h3 className="font-bold text-zinc-900">QR Code — {qrTarget}</h3>
              </div>
              <button
                type="button"
                onClick={() => setQrTarget(null)}
                className="text-zinc-400 hover:text-zinc-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-col items-center justify-center rounded-xl bg-zinc-50 p-6 border border-zinc-200">
              {qrLoading ? (
                <div className="flex h-64 flex-col items-center justify-center gap-3">
                  <RefreshCw className="h-8 w-8 animate-spin text-emerald-600" />
                  <span className="text-xs text-zinc-500">Gerando QR Code...</span>
                </div>
              ) : qrBase64 ? (
                <div className="flex flex-col items-center space-y-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrBase64.startsWith("data:") ? qrBase64 : `data:image/png;base64,${qrBase64}`}
                    alt="QR Code WhatsApp"
                    className="h-64 w-64 rounded-lg bg-white p-2 shadow-sm border border-zinc-200"
                  />
                  <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                    <RefreshCw className="h-3.5 w-3.5 text-zinc-400" />
                    <span>
                      Atualiza em <strong>{qrCountdown}s</strong>
                    </span>
                  </div>
                </div>
              ) : (
                <div className="text-center py-10 space-y-3">
                  <AlertTriangle className="h-8 w-8 text-amber-500 mx-auto" />
                  <p className="text-xs text-zinc-600">{qrError || "Não foi possível carregar a imagem do QR."}</p>
                  <button type="button" onClick={() => loadQr(qrTarget)} className="btn-secondary text-xs">
                    Tentar Novamente
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-xl bg-emerald-50/60 p-3.5 text-xs text-emerald-900 space-y-1 border border-emerald-100">
              <span className="font-bold block">Como conectar:</span>
              <p>1. Abra o WhatsApp no celular desejado.</p>
              <p>
                2. Toque em <strong>Configurações &gt; Aparelhos conectados</strong>.
              </p>
              <p>
                3. Toque em <strong>Conectar um aparelho</strong> e aponte para a tela.
              </p>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setQrTarget(null)}
                className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Código de Pareamento */}
      {pairingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <Smartphone className="h-5 w-5 text-emerald-600" />
                <h3 className="font-bold text-zinc-900">Pareamento sem Câmera — {pairingTarget}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPairingTarget(null)}
                className="text-zinc-400 hover:text-zinc-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {pairingConn?.status === "open" && (
              <div className="rounded-xl bg-amber-50 p-3.5 text-xs text-amber-900 border border-amber-200 flex items-center justify-between gap-3">
                <span>Esta instância já está conectada. Desconecte antes de parear outro aparelho.</span>
                <button
                  type="button"
                  onClick={() => handleDisconnect(pairingTarget)}
                  disabled={isPending}
                  className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
                >
                  Desconectar
                </button>
              </div>
            )}

            {pairingError && (
              <div className="rounded-xl bg-red-50 p-3 text-xs text-red-800 border border-red-200">{pairingError}</div>
            )}

            <form onSubmit={handleGeneratePairingCode} className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-zinc-700">Número de telefone com DDI e DDD:</label>
                <div className="mt-1 flex gap-2">
                  <input
                    type="text"
                    value={pairingPhone}
                    onChange={(e) => setPairingPhone(e.target.value)}
                    placeholder="5534953309898"
                    className="input flex-1 text-sm font-mono"
                    required
                  />
                  <button
                    type="submit"
                    disabled={pairingLoading}
                    className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {pairingLoading ? "Gerando..." : "Gerar Código"}
                  </button>
                </div>
              </div>
            </form>

            {pairingCode && (
              <div className="flex flex-col items-center justify-center rounded-xl bg-zinc-900 p-6 text-white space-y-3">
                <span className="text-xs text-zinc-400">Digite este código no seu WhatsApp:</span>
                <div className="font-mono text-3xl font-bold tracking-widest text-emerald-400 select-all">
                  {pairingCode}
                </div>
                <button
                  type="button"
                  onClick={copyCode}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-3 py-1.5 text-xs font-medium hover:bg-white/20 transition"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" /> Copiado!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" /> Copiar Código
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="rounded-xl bg-zinc-50 p-3.5 text-xs text-zinc-600 space-y-1 border border-zinc-200">
              <span className="font-bold text-zinc-800 block">Instruções no celular:</span>
              <p>
                1. No WhatsApp, vá em <strong>Aparelhos conectados &gt; Conectar um aparelho</strong>.
              </p>
              <p>
                2. Toque em <strong>Conectar com número de telefone</strong> abaixo da câmera.
              </p>
              <p>3. Digite o código de 8 caracteres exibido acima.</p>
            </div>
          </div>
        </div>
      )}

      {/* Modal Testar Mensagem Real no WhatsApp */}
      {testTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <Send className="h-5 w-5 text-brand-600" />
                <h3 className="font-bold text-zinc-900">Testar WhatsApp — {testTarget.displayName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setTestTarget(null)}
                className="text-zinc-400 hover:text-zinc-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-zinc-500">
              Envia uma mensagem real pela instância <code>{testTarget.instanceName}</code> para confirmar que o envio está funcionando.
            </p>

            <form onSubmit={handleSendTestMessage} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Número de destino (com DDI + DDD):
                </label>
                <input
                  type="text"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="Ex: 5531999999999"
                  className="input w-full text-sm font-mono"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Mensagem:</label>
                <textarea
                  rows={3}
                  value={testMsg}
                  onChange={(e) => setTestMsg(e.target.value)}
                  className="input w-full text-sm"
                  required
                />
              </div>

              {testResult && (
                <div
                  className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                    testResult.ok
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : "bg-red-50 border-red-200 text-red-800"
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTestTarget(null)}
                  className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  disabled={testingMsg}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {testingMsg ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Enviando...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" /> Enviar Mensagem Real
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
