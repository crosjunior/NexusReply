"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, Globe, Layout, Lock, Save } from "lucide-react";
import {
  loadWebchatAdminAction,
  saveWebchatSettingsAction,
  type WebchatLandingPageOption,
} from "@/app/app/connections/webchat-actions";
import { Feedback } from "@/components/ui/Modal";

export interface ConnectedWhatsappNumberOption {
  label: string;
  number: string;
}

export function WebchatConnectionCard({
  appUrl,
  connectedWhatsappNumbers = [],
  compactHeader = false,
}: {
  appUrl: string;
  connectedWhatsappNumbers?: ConnectedWhatsappNumberOption[];
  compactHeader?: boolean;
}) {
  const router = useRouter();
  const [loaded, setLoaded] = useState(false);
  const [schemaReady, setSchemaReady] = useState(true);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [isEnabled, setIsEnabled] = useState(false);
  const [showOnLandingPages, setShowOnLandingPages] = useState(false);
  const [landingPageSlugs, setLandingPageSlugs] = useState<string[]>([]);
  const [landingPages, setLandingPages] = useState<WebchatLandingPageOption[]>([]);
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
          setShowOnLandingPages(res.data.showOnLandingPages);
          setLandingPageSlugs(res.data.landingPageSlugs);
          setLandingPages(res.data.landingPages);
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

  function toggleLandingPageSlug(slug: string) {
    setLandingPageSlugs((cur) =>
      cur.includes(slug) ? cur.filter((s) => s !== slug) : [...cur, slug],
    );
  }

  function handleToggleShowOnLps(checked: boolean) {
    setShowOnLandingPages(checked);
    if (checked && landingPages.length === 1) {
      setLandingPageSlugs([landingPages[0].slug]);
    } else if (checked && landingPages.length > 1 && landingPageSlugs.length === 0) {
      setLandingPageSlugs([landingPages[0].slug]);
    }
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const allowedOrigins = originsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    const effectiveSlugs = !isEnabled || !showOnLandingPages
      ? []
      : landingPages.length === 1
        ? [landingPages[0].slug]
        : landingPageSlugs;

    startTransition(async () => {
      const res = await saveWebchatSettingsAction({
        isEnabled,
        showOnLandingPages: isEnabled && showOnLandingPages,
        landingPageSlugs: effectiveSlugs,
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
      setLandingPageSlugs(res.data.landingPageSlugs);
      const lpMsg =
        isEnabled && showOnLandingPages && res.data.landingPageSlugs.length > 0
          ? ` Script do chat ativado automaticamente em ${res.data.landingPageSlugs.map((s) => `/lp/${s}`).join(", ")}.`
          : "";
      setFeedback({
        ok: true,
        text: `Configurações do Chatbot do Site salvas.${lpMsg}`,
      });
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

  if (!loaded) {
    return (
      <div className="card p-5 text-xs text-zinc-400">
        Carregando configurações do Chatbot do Site...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!compactHeader && (
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-zinc-900">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-600 text-white shadow-xs">
              <Globe className="h-4 w-4" />
            </span>
            Aparência, Landing Pages, Ponte WhatsApp &amp; API de Leads
          </h2>
          <p className="mt-1 text-xs text-zinc-500">
            Ative o balão de chat nas Landing Pages da empresa, personalize aparência/saudação, configure a ponte para WhatsApp e gerencie a chave da API de leads.
          </p>
        </div>
      )}

      {!schemaReady ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          Aplique a migration 0036 para habilitar o Chatbot do Site e a API pública de leads.
        </div>
      ) : (
        <form onSubmit={handleSave} className="card space-y-5 p-5">
          <Feedback message={feedback} onClose={() => setFeedback(null)} />

          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-800">
              <input
                type="checkbox"
                checked={isEnabled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setIsEnabled(next);
                  if (!next) setShowOnLandingPages(false);
                }}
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

          {/* Bloco dedicado: Exibir chatbot na Landing Page da empresa */}
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-indigo-950">
                <input
                  type="checkbox"
                  checked={isEnabled && showOnLandingPages}
                  disabled={pending || !isEnabled || landingPages.length === 0}
                  onChange={(e) => handleToggleShowOnLps(e.target.checked)}
                />
                <Layout className="h-4 w-4 text-indigo-600" />
                <span>Exibir chatbot na Landing Page da empresa</span>
              </label>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-indigo-700 border border-indigo-200">
                Injeção automática do script ao salvar
              </span>
            </div>

            {!isEnabled && (
              <p className="text-[11px] text-zinc-500">
                Marque primeiro <strong>&ldquo;Habilitar balão de chat no site&rdquo;</strong> para ativar a exibição automática nas Landing Pages da empresa.
              </p>
            )}

            {landingPages.length === 0 && (
              <p className="text-[11px] text-amber-800">
                Nenhuma Landing Page vinculada a esta empresa ainda. Crie ou publique uma página em{" "}
                <Link href="/app/cms" className="font-semibold underline hover:text-amber-900">
                  CMS &amp; Landing Pages →
                </Link>
              </p>
            )}

            {isEnabled && showOnLandingPages && landingPages.length === 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-200 bg-white px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                    <span className="text-xs font-bold text-zinc-900">{landingPages[0].name}</span>
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                      Única Landing Page da empresa
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    Ao salvar, o script do chat é inserido automaticamente em{" "}
                    <code className="font-mono text-zinc-700">{landingPages[0].url}</code>. Quando a empresa tiver mais de uma Landing Page, você poderá selecionar quais exibem o chat.
                  </p>
                </div>
                <a
                  href={landingPages[0].url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100"
                >
                  Abrir página <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}

            {isEnabled && showOnLandingPages && landingPages.length > 1 && (
              <div className="space-y-2">
                <p className="text-[11px] text-indigo-900">
                  Selecione em quais Landing Pages da empresa o script do chatbot será exibido automaticamente:
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {landingPages.map((lp) => {
                    const checked = landingPageSlugs.includes(lp.slug);
                    return (
                      <label
                        key={lp.slug}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition cursor-pointer ${
                          checked
                            ? "border-indigo-300 bg-white shadow-2xs"
                            : "border-zinc-200 bg-white/60 hover:bg-white"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={pending}
                            onChange={() => toggleLandingPageSlug(lp.slug)}
                          />
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-zinc-900">{lp.name}</span>
                            <span className="block truncate font-mono text-[10px] text-zinc-500">{lp.url}</span>
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            lp.published
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-zinc-100 text-zinc-500"
                          }`}
                        >
                          {lp.published ? "Publicada" : "Rascunho"}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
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
              {connectedWhatsappNumbers.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-zinc-400">Conexões disponíveis:</span>
                  {connectedWhatsappNumbers.map((item) => (
                    <button
                      key={item.number}
                      type="button"
                      onClick={() => setWhatsappNumber(item.number)}
                      className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
                    >
                      {item.label} ({item.number})
                    </button>
                  ))}
                </div>
              )}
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
              {pending ? "Salvando..." : "Salvar configurações do Chatbot"}
            </button>
          </div>

          {publicKey && (
            <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-800">
                  Snippet para sites externos (opcional — nas Landing Pages da empresa a injeção é automática)
                </span>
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
