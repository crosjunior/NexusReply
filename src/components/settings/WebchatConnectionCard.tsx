"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Globe, Save } from "lucide-react";
import {
  loadWebchatAdminAction,
  saveWebchatSettingsAction,
} from "@/app/app/connections/webchat-actions";
import { Feedback } from "@/components/ui/Modal";

export function WebchatConnectionCard({ appUrl }: { appUrl: string }) {
  const router = useRouter();
  const [loaded, setLoaded] = useState(false);
  const [schemaReady, setSchemaReady] = useState(true);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [isEnabled, setIsEnabled] = useState(false);
  const [title, setTitle] = useState("Atendimento Online");
  const [greeting, setGreeting] = useState("Olá! Como podemos ajudar você hoje?");
  const [primaryColor, setPrimaryColor] = useState("#4f46e5");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [position, setPosition] = useState<"left" | "right">("right");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [whatsappBridgeEnabled, setWhatsappBridgeEnabled] = useState(true);
  const [originsText, setOriginsText] = useState("");
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let active = true;
    loadWebchatAdminAction()
      .then((res) => {
        if (!active) return;
        if (res.ok && res.data) {
          setPublicKey(res.data.publicKey);
          setIsEnabled(res.data.isEnabled);
          setTitle(res.data.title);
          setGreeting(res.data.greeting);
          setPrimaryColor(res.data.primaryColor);
          setAvatarUrl(res.data.avatarUrl);
          setPosition(res.data.position);
          setWhatsappNumber(res.data.whatsappNumber);
          setWhatsappBridgeEnabled(res.data.whatsappBridgeEnabled);
          setOriginsText(res.data.allowedOrigins.join("\n"));
          setSchemaReady(res.data.schemaReady);
        }
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const cleanAppUrl = appUrl.replace(/\/+$/, "");
  const snippet = publicKey
    ? `<script src="${cleanAppUrl}/widget.js" data-workspace="${publicKey}" async></script>`
    : "";

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const allowedOrigins = originsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    startTransition(async () => {
      const res = await saveWebchatSettingsAction({
        isEnabled,
        title,
        greeting,
        primaryColor,
        avatarUrl,
        position,
        whatsappNumber,
        whatsappBridgeEnabled,
        allowedOrigins,
      });
      if (!res.ok || !res.data) {
        setFeedback({ ok: false, text: res.ok ? "Falha ao salvar." : res.error });
        return;
      }
      setPublicKey(res.data.publicKey);
      setFeedback({ ok: true, text: "Configurações do Chatbot do Site e API de Leads salvas." });
      router.refresh();
    });
  }

  function handleCopy() {
    if (!snippet) return;
    navigator.clipboard?.writeText(snippet).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  if (!loaded) return null;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-600 text-white shadow-xs">
            <Globe className="h-4 w-4" />
          </span>
          Chatbot do Site, Ponte WhatsApp e API de Leads (P12)
        </h2>
        <p className="mt-1 text-xs text-zinc-500">
          Configure o balão de chat incorporável no seu site, a ponte para continuar no WhatsApp e os domínios permitidos na API pública de leads.
        </p>
      </div>

      {!schemaReady ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          Aplique a migration 0036 para habilitar o Chatbot do Site e a API pública de leads.
        </div>
      ) : (
        <form onSubmit={handleSave} className="card space-y-4 p-5">
          <Feedback message={feedback} onClose={() => setFeedback(null)} />

          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-800">
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(e) => setIsEnabled(e.target.checked)}
                disabled={pending}
              />
              Habilitar balão de chat no site
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-800">
              <input
                type="checkbox"
                checked={whatsappBridgeEnabled}
                onChange={(e) => setWhatsappBridgeEnabled(e.target.checked)}
                disabled={pending}
              />
              Exibir botão &ldquo;Continuar no WhatsApp&rdquo; (ponte com histórico)
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700">Título do chat</label>
              <input className="input mt-1 text-xs" value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Cor principal</label>
              <input type="color" className="mt-1 h-9 w-full rounded-lg border border-zinc-200" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Posição do balão</label>
              <select className="input mt-1 text-xs" value={position} onChange={(e) => setPosition(e.target.value === "left" ? "left" : "right")}>
                <option value="right">Inferior direito</option>
                <option value="left">Inferior esquerdo</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-700">Mensagem de saudação</label>
              <input className="input mt-1 text-xs" value={greeting} onChange={(e) => setGreeting(e.target.value)} required />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Número WhatsApp da ponte (somente dígitos, com DDI)</label>
              <input className="input mt-1 text-xs" placeholder="5511999999999" value={whatsappNumber} onChange={(e) => setWhatsappNumber(e.target.value)} />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-zinc-700">URL do avatar (opcional)</label>
              <input className="input mt-1 text-xs" placeholder="https://..." value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700">Domínios autorizados (CORS — 1 por linha)</label>
              <textarea rows={2} className="input mt-1 text-xs" placeholder="https://seusite.com.br" value={originsText} onChange={(e) => setOriginsText(e.target.value)} />
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={pending} className="btn-primary text-xs">
              <Save className="h-3.5 w-3.5" />
              {pending ? "Salvando..." : "Salvar e gerar chave"}
            </button>
          </div>

          {publicKey && (
            <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-800">Snippet de instalação (cole antes de &lt;/body&gt;)</span>
                <button type="button" onClick={handleCopy} className="btn-secondary text-[11px]">
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copiado" : "Copiar"}
                </button>
              </div>
              <code className="block break-all rounded-lg bg-white p-2.5 text-[11px] text-zinc-800 border border-zinc-200">
                {snippet}
              </code>
              <p className="text-[11px] text-zinc-500">
                Chave pública da API de leads (<code>POST {cleanAppUrl}/api/public/leads</code>, header <code>X-Workspace-Key</code>):{" "}
                <code className="font-mono text-zinc-800">{publicKey}</code>
              </p>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
