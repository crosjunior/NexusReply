"use client";

import { useState } from "react";
import { Send, Loader2, CheckCircle2, AlertTriangle, PlugZap } from "lucide-react";
import { testInstagramMessageAction, verifyInstagramConnectionAction } from "@/app/app/actions";

export interface IgTestContact {
  id: string;
  igsid: string;
  username: string | null;
  name: string | null;
  window_expires_at: string | null;
}

export function InstagramTestControls({
  accountId,
  username,
  contacts,
}: {
  accountId: string;
  username: string;
  contacts: IgTestContact[];
}) {
  const [checkingApi, setCheckingApi] = useState(false);
  const [apiStatus, setApiStatus] = useState<{ ok: boolean; message: string } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedIgsid, setSelectedIgsid] = useState(contacts[0]?.igsid ?? "");
  const [manualIgsid, setManualIgsid] = useState(contacts.length === 0);
  const [msg, setMsg] = useState("Olá! Este é um teste do Instagram Direct via NexusReply ✅");
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function handleCheckApi() {
    setCheckingApi(true);
    setApiStatus(null);
    const res = await verifyInstagramConnectionAction(accountId);
    setCheckingApi(false);
    setApiStatus({ ok: Boolean(res.ok), message: res.message || res.error || "" });
  }

  async function handleSendTest(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setSendResult(null);
    const res = await testInstagramMessageAction(accountId, selectedIgsid, msg);
    setSending(false);
    setSendResult({ ok: Boolean(res.ok), message: res.message || res.error || "" });
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setSendResult(null);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-100 transition"
        >
          <Send className="h-3.5 w-3.5" />
          Testar Mensagem Direct
        </button>

        <button
          type="button"
          onClick={handleCheckApi}
          disabled={checkingApi}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 transition"
        >
          {checkingApi ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5 text-emerald-600" />}
          Validar Token API
        </button>
      </div>

      {apiStatus && (
        <div
          className={`mt-2 flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
            apiStatus.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          {apiStatus.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
          )}
          <span>{apiStatus.message}</span>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <Send className="h-5 w-5 text-pink-600" />
                <h3 className="font-bold text-zinc-900">Testar Mensagem Instagram (@{username})</h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-600 text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-zinc-500">
              Pelas regras da Meta, só é possível enviar DM para quem enviou mensagem para @{username} nas últimas 24 horas.
            </p>

            <form onSubmit={handleSendTest} className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-zinc-700">Destinatário</label>
                  {contacts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setManualIgsid((v) => !v)}
                      className="text-[11px] font-medium text-brand-600 hover:underline"
                    >
                      {manualIgsid ? "Escolher contato" : "Informar IGSID manual"}
                    </button>
                  )}
                </div>

                {manualIgsid || contacts.length === 0 ? (
                  <input
                    type="text"
                    value={selectedIgsid}
                    onChange={(e) => setSelectedIgsid(e.target.value)}
                    placeholder="IGSID do contato (ex: 178414...)"
                    className="input w-full font-mono text-xs"
                    required
                  />
                ) : (
                  <select
                    value={selectedIgsid}
                    onChange={(e) => setSelectedIgsid(e.target.value)}
                    className="input w-full text-xs"
                    required
                  >
                    {contacts.map((c) => {
                      const open = c.window_expires_at && new Date(c.window_expires_at) > new Date();
                      return (
                        <option key={c.id} value={c.igsid}>
                          {c.username ? `@${c.username}` : c.name || c.igsid} ({open ? "janela 24h aberta" : "janela expirada"})
                        </option>
                      );
                    })}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">Mensagem Direct:</label>
                <textarea
                  rows={3}
                  value={msg}
                  onChange={(e) => setMsg(e.target.value)}
                  className="input w-full text-sm"
                  required
                />
              </div>

              {sendResult && (
                <div
                  className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                    sendResult.ok
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : "bg-red-50 border-red-200 text-red-800"
                  }`}
                >
                  {sendResult.ok ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
                  )}
                  <span>{sendResult.message}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-zinc-300 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-pink-600 px-4 py-2 text-xs font-semibold text-white hover:bg-pink-700 disabled:opacity-50"
                >
                  {sending ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Enviando...
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" /> Enviar DM de Teste
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
