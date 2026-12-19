"use client";

import React, { useCallback, useEffect, useState } from "react";
import StoreLandingEditor, {
  type StoreEditorSavePayload,
} from "@/components/portal/StoreLandingEditor";
import { Btn, Card, inputCls, Label, Spinner } from "@/components/cms-v2/ui";
import type { Item } from "@/lib/cms-v2/types";

interface MerchantPortalState {
  merchant: {
    id: string;
    email: string;
    name: string | null;
    storeItemId: string;
    siteSlug: string;
  };
  site: {
    slug: string;
    name: string;
    url: string;
  };
  store: Item;
}

export default function MerchantPortalClient() {
  const [loading, setLoading] = useState(true);
  const [sessionData, setSessionData] = useState<MerchantPortalState | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState("");

  const [notice, setNotice] = useState<{ msg: string; type: "ok" | "error" } | null>(null);

  const showNotice = useCallback((msg: string, type: "ok" | "error" = "ok") => {
    setNotice({ msg, type });
    setTimeout(() => {
      setNotice((prev) => (prev?.msg === msg ? null : prev));
    }, 4500);
  }, []);

  const loadSession = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/merchant/store", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as MerchantPortalState;
        setSessionData(json);
      } else {
        setSessionData(null);
      }
    } catch {
      setSessionData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    if (!email.trim() || !password) {
      setLoginError("Informe seu e-mail e senha.");
      return;
    }
    setLoginBusy(true);
    try {
      const res = await fetch("/api/merchant/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setLoginError(json?.error || "E-mail ou senha inválidos.");
        return;
      }
      setPassword("");
      await loadSession();
    } catch {
      setLoginError("Não foi possível conectar ao servidor. Tente novamente.");
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/merchant/auth/logout", { method: "POST" }).catch(() => {});
    setSessionData(null);
    showNotice("Sessão encerrada com segurança.", "ok");
  };

  const uploadMerchantImage = async (file: File): Promise<string> => {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/merchant/media", { method: "POST", body: fd });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error || "Falha no envio da imagem.");
    return String(json.url);
  };

  const saveMerchantStore = async (payload: StoreEditorSavePayload): Promise<Item> => {
    const res = await fetch("/api/merchant/store", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: payload.title,
        data: payload.data,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error || "Erro ao salvar alterações.");
    setSessionData((prev) => (prev ? { ...prev, store: json.store } : prev));
    return json.store as Item;
  };

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Spinner />
      </div>
    );
  }

  if (!sessionData) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-br from-[#0f1a4e] via-[#202e65] to-[#0a5ea8] px-4 py-12">
        <div className="w-full max-w-md rounded-3xl bg-white p-7 sm:p-9 shadow-2xl dark:bg-gray-900">
          <div className="mb-6 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#eef7fc] text-2xl">
              🏪
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#102042] dark:text-white">
              Portal do Lojista
            </h1>
            <p className="mt-1.5 text-sm text-gray-500 dark:text-gray-400">
              Acesse com seu e-mail e senha para gerenciar a Landing Page, ofertas e cupons da sua loja.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <Label htmlFor="m-email">E-mail</Label>
              <input
                id="m-email"
                type="email"
                className={inputCls}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seuemail@loja.com.br"
                autoComplete="email"
                required
              />
            </div>

            <div>
              <Label htmlFor="m-pass">Senha</Label>
              <div className="relative">
                <input
                  id="m-pass"
                  type={showPass ? "text" : "password"}
                  className={inputCls}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-xs font-semibold text-gray-500 hover:text-gray-800 dark:text-gray-400"
                >
                  {showPass ? "Ocultar" : "Mostrar"}
                </button>
              </div>
            </div>

            {loginError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loginBusy}
              className="w-full cursor-pointer rounded-xl bg-[#202e65] py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#16224e] disabled:opacity-60"
            >
              {loginBusy ? "Entrando…" : "Entrar no Portal do Lojista"}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-gray-400">
            Esqueceu sua senha ou ainda não tem acesso? Solicite à administração do shopping.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-gray-50 dark:bg-gray-950">
      {/* Cabeçalho do Portal do Lojista */}
      <header className="sticky top-0 z-30 border-b border-gray-200 bg-white/95 backdrop-blur dark:border-gray-800 dark:bg-gray-900/95">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#202e65] text-lg text-white">
              🏪
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold text-gray-900 dark:text-white">
                {sessionData.store.title}
              </p>
              <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                Portal do Lojista · {sessionData.site.name} · {sessionData.merchant.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={`/lp/${encodeURIComponent(sessionData.site.slug)}/lojas`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center rounded-lg border border-gray-200 px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200"
            >
              Diretório de Lojas ↗
            </a>
            <Btn size="sm" variant="outline" onClick={handleLogout}>
              Sair
            </Btn>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
        {notice && (
          <div
            className={`mb-5 rounded-xl px-4 py-3 text-sm font-medium shadow-sm ${
              notice.type === "error"
                ? "border border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                : "border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
            }`}
          >
            {notice.msg}
          </div>
        )}

        <Card className="mb-6 bg-gradient-to-r from-[#202e65] to-[#0a5ea8] text-white border-0">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-lg sm:text-xl font-extrabold">
                Administre a Landing Page da sua loja
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-blue-100">
                Atualize banner, logo, descrição, localização, canais de contato e até 8 ofertas/cupons (1080×1080). Você decide quando ativar ou pausar sua página.
              </p>
            </div>
          </div>
        </Card>

        <StoreLandingEditor
          mode="merchant"
          store={sessionData.store}
          siteSlug={sessionData.site.slug}
          siteName={sessionData.site.name}
          uploadImage={uploadMerchantImage}
          onSave={saveMerchantStore}
          onNotice={showNotice}
        />
      </main>
    </div>
  );
}
