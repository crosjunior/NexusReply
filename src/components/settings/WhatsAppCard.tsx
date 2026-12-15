"use client";

import { useState, useTransition } from "react";
import { useConfirm } from "@/context/ConfirmContext";
import {
  saveWhatsAppAccount,
  disconnectWhatsAppAccount,
  deleteWhatsAppAccount,
  testMetaWhatsAppMessageAction,
} from "@/app/app/actions";
import {
  ShieldCheck,
  Plus,
  Send,
  Trash2,
  Power,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
} from "lucide-react";

interface WaAccount {
  id: string;
  phone_number_id: string;
  waba_id: string | null;
  display_phone_number: string | null;
  name: string | null;
  status: string;
}

export function WhatsAppCard({
  accounts: initialAccounts,
  webhookUrl,
  verifyToken,
}: {
  accounts: WaAccount[];
  webhookUrl: string;
  verifyToken: string;
}) {
  const confirmDialog = useConfirm();
  const [accounts, setAccounts] = useState<WaAccount[]>(initialAccounts);
  const [showForm, setShowForm] = useState(initialAccounts.length === 0);
  const [loading, setLoading] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Modal de Teste de Mensagem Real (Meta Cloud API)
  const [testAccount, setTestAccount] = useState<WaAccount | null>(null);
  const [testPhone, setTestPhone] = useState("");
  const [testMsg, setTestMsg] = useState("Olá! Este é um teste pela API Oficial da Meta (NexusReply) ✅");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function handleMetaSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);

    const form = e.currentTarget;
    const formData = new FormData(form);
    try {
      const res = await saveWhatsAppAccount(formData);
      if (!res.ok) {
        setError(res.error ?? "Erro ao conectar conta de WhatsApp Oficial.");
      } else {
        setSuccess("WhatsApp Oficial da Meta conectado e validado com sucesso! Recarregando...");
        form.reset();
        setShowForm(false);
        window.location.reload();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro desconhecido");
    } finally {
      setLoading(false);
    }
  }

  async function handleDisconnect(id: string) {
    const ok = await confirmDialog({
      title: "Desconectar WhatsApp Oficial",
      description: "Deseja desconectar esta conta do WhatsApp Oficial? Você poderá reconectá-la posteriormente.",
      confirmLabel: "Desconectar",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      await disconnectWhatsAppAccount(id);
      setAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, status: "disconnected" } : a)));
      setSuccess("Conta desconectada.");
    });
  }

  async function handleDelete(acc: WaAccount) {
    const ok = await confirmDialog({
      title: "Excluir conexão WhatsApp Oficial",
      description: `Excluir a conexão oficial "${acc.name || acc.display_phone_number || acc.phone_number_id}"?\n\nO histórico de conversas será preservado e você poderá cadastrar outro número.`,
      confirmLabel: "Excluir conexão",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await deleteWhatsAppAccount(acc.id);
      if (res.ok) {
        setAccounts((prev) => prev.filter((a) => a.id !== acc.id));
        setSuccess("Conexão excluída com sucesso.");
      } else {
        setError(res.error || "Falha ao excluir conexão.");
      }
    });
  }

  async function handleSendTest(e: React.FormEvent) {
    e.preventDefault();
    if (!testAccount) return;
    setTesting(true);
    setTestResult(null);
    const res = await testMetaWhatsAppMessageAction(testAccount.id, testPhone, testMsg);
    setTesting(false);
    setTestResult({ ok: Boolean(res.ok), message: res.message || res.error || "" });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-indigo-600 to-purple-600 text-white shadow-xs">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-zinc-900">WhatsApp Oficial (Meta Cloud API)</h2>
              <span className="rounded-full bg-purple-50 px-2.5 py-0.5 text-[11px] font-bold text-purple-700 border border-purple-200">
                Opcional · API Oficial
              </span>
            </div>
            <p className="text-xs text-zinc-500">
              Conecte números via API Oficial da Meta. Pode ser usada em conjunto com a Evolution API, desde que em telefones diferentes.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-purple-300 bg-purple-50 px-3.5 py-2 text-xs font-semibold text-purple-700 hover:bg-purple-100 transition self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          {showForm ? "Ocultar formulário" : "Conectar Número Meta"}
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800">{error}</div>
      )}
      {success && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">{success}</div>
      )}

      {/* Lista de números Meta Cloud API conectados */}
      {accounts.length > 0 && (
        <div className="space-y-3">
          {accounts.map((a) => (
            <div
              key={a.id}
              className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-zinc-900">
                    {a.name || a.display_phone_number || "WhatsApp Oficial"}
                  </span>
                  {a.status === "active" ? (
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                      ● Ativo
                    </span>
                  ) : (
                    <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-600 border border-zinc-200">
                      Desconectado
                    </span>
                  )}
                </div>
                <div className="text-xs text-zinc-600 font-mono flex flex-wrap gap-x-4 gap-y-1">
                  {a.display_phone_number && <span>Número: {a.display_phone_number}</span>}
                  <span>Phone ID: {a.phone_number_id}</span>
                  {a.waba_id && <span>WABA: {a.waba_id}</span>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {a.status === "active" && (
                  <button
                    type="button"
                    onClick={() => {
                      setTestResult(null);
                      setTestAccount(a);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100"
                  >
                    <Send className="h-3.5 w-3.5" /> Testar Mensagem
                  </button>
                )}

                {a.status === "active" && (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleDisconnect(a.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    <Power className="h-3.5 w-3.5" /> Desconectar
                  </button>
                )}

                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleDelete(a)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Excluir
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Formulário para conectar novo número via API Oficial da Meta */}
      {showForm && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 shadow-xs space-y-5">
          <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3.5 text-xs space-y-2">
            <div className="font-semibold text-zinc-800">Webhook na Meta (WhatsApp &gt; Configuration):</div>
            <div className="flex items-center justify-between gap-2">
              <code className="break-all text-zinc-700">{webhookUrl}</code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(webhookUrl);
                  setCopiedUrl(true);
                  setTimeout(() => setCopiedUrl(false), 2000);
                }}
                className="shrink-0 inline-flex items-center gap-1 rounded border border-zinc-300 bg-white px-2 py-1 text-[11px] font-medium hover:bg-zinc-100"
              >
                {copiedUrl ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                {copiedUrl ? "Copiado" : "Copiar"}
              </button>
            </div>
            <div className="text-zinc-500">
              Verify Token: <code>{verifyToken ? "WHATSAPP_WEBHOOK_VERIFY_TOKEN / INSTAGRAM_WEBHOOK_VERIFY_TOKEN" : "Configure no .env"}</code>
            </div>
          </div>

          <form onSubmit={handleMetaSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="label">
                  Phone Number ID <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  name="phoneNumberId"
                  required
                  placeholder="Ex: 104829102948291"
                  className="input w-full text-sm"
                />
                <p className="mt-1 text-[11px] text-zinc-400">Meta for Developers &gt; WhatsApp &gt; API Setup.</p>
              </div>

              <div>
                <label className="label">WhatsApp Business Account ID (WABA ID)</label>
                <input
                  type="text"
                  name="wabaId"
                  placeholder="Ex: 948201948201928"
                  className="input w-full text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="label">Número de telefone (com DDI)</label>
                <input
                  type="text"
                  name="displayPhoneNumber"
                  placeholder="+55 11 99999-9999"
                  className="input w-full text-sm"
                />
                <p className="mt-1 text-[11px] text-zinc-400">Deve ser diferente dos números já conectados na Evolution.</p>
              </div>

              <div>
                <label className="label">
                  Token de Acesso permanente <span className="text-red-500">*</span>
                </label>
                <input
                  type="password"
                  name="accessToken"
                  required
                  placeholder="EAA..."
                  className="input w-full text-sm font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-purple-700 disabled:opacity-50"
              >
                {loading ? "Validando com a Meta..." : "Validar e Conectar WhatsApp Oficial"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Testar Mensagem Real pela Meta Cloud API */}
      {testAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <Send className="h-5 w-5 text-purple-600" />
                <h3 className="font-bold text-zinc-900">
                  Testar Meta Cloud API — {testAccount.display_phone_number || testAccount.phone_number_id}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTestAccount(null)}
                className="text-zinc-400 hover:text-zinc-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSendTest} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Número de destino (DDI + DDD):
                </label>
                <input
                  type="text"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="5531999999999"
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
                  onClick={() => setTestAccount(null)}
                  className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  disabled={testing}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-700 disabled:opacity-50"
                >
                  {testing ? (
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
