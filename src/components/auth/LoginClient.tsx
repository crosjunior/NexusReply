"use client";

import { Suspense, useEffect, useState, type CSSProperties } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { shouldChallengeMfa } from "@/lib/crm/mfa";
import { buildBrandCssVars } from "@/lib/brand/theme";
import { applyPostLoginEntryModeAction } from "@/app/app/company/multi-company-actions";
import { ThemeToggleButton } from "@/components/ui/ThemeToggleButton";
import { NexusCRMLogo } from "@/components/brand/NexusCRMLogo";
import { ShieldCheck, Mail, Lock, KeyRound, Sparkles } from "lucide-react";

export interface LoginBrandTheme {
  slug: string;
  companyName: string;
  workspaceId?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  logoUrl?: string | null;
  logoFormat?: "square" | "rect" | null;
  portalTitle?: string | null;
  portalGreeting?: string | null;
  loginBgUrl?: string | null;
  loginBgOverlay?: number | null;
  loginShowRightLogo?: boolean | null;
  loginBadgeText?: string | null;
  loginHeadline?: string | null;
  loginDescription?: string | null;
}

function fireAuthAudit(payload: { event: string; email?: string; reason?: string }) {
  fetch("/api/auth/audit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

function BrandedHeader({ brandTheme }: { brandTheme?: LoginBrandTheme | null }) {
  if (!brandTheme) {
    return (
      <div className="mb-8">
        <Link href="/login" className="inline-flex items-center">
          <NexusCRMLogo variant="horizontal" tone="auto" className="h-9 w-auto" />
        </Link>
        <h1 className="mt-5 text-2xl font-bold tracking-tight text-navy-900 dark:text-white">
          Acessar plataforma
        </h1>
        <p className="mt-1.5 text-sm text-gray-500 dark:text-gray-400">
          Entre com sua conta corporativa para gerenciar atendimentos, CRM e automações.
        </p>
      </div>
    );
  }

  const title = brandTheme.portalTitle || brandTheme.companyName;
  const initials = brandTheme.companyName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="mb-8">
      <div className="flex items-center">
        {brandTheme.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={brandTheme.logoUrl}
            alt={brandTheme.companyName}
            className="h-24 w-auto max-w-[260px] object-contain drop-shadow-xs sm:h-32 sm:max-w-[340px] md:h-36 md:max-w-[400px]"
          />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-navy-900 text-2xl font-extrabold tracking-tight text-white shadow-theme-md ring-1 ring-cyan-electric/35 sm:h-24 sm:w-24 dark:bg-brand-500">
            {initials || "NR"}
          </div>
        )}
      </div>
      <h1 className="mt-5 text-2xl font-bold tracking-tight text-navy-900 dark:text-white">
        {title}
      </h1>
      <p className="mt-1.5 text-sm text-gray-500 dark:text-gray-400">
        {brandTheme.portalGreeting || `Portal de Acesso • ${brandTheme.companyName}`}
      </p>
    </div>
  );
}

function AuthShowcasePanel({ brandTheme }: { brandTheme?: LoginBrandTheme | null }) {
  const initials = brandTheme?.companyName
    ?.split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  const hasCustomBg = !!brandTheme?.loginBgUrl?.trim();
  const overlayPct =
    typeof brandTheme?.loginBgOverlay === "number"
      ? Math.max(0, Math.min(85, brandTheme.loginBgOverlay))
      : 55;
  const showRightLogo = brandTheme ? brandTheme.loginShowRightLogo !== false : true;

  const badgeText = brandTheme
    ? brandTheme.loginBadgeText?.trim() || null
    : "Arquitetura Multiempresa · IA & CRM";

  const headlineText = brandTheme
    ? brandTheme.loginHeadline !== undefined && brandTheme.loginHeadline !== null
      ? brandTheme.loginHeadline.trim()
      : brandTheme.portalTitle || brandTheme.companyName
    : "Atendimento inteligente, funis e resultados em tempo real";

  const descriptionText = brandTheme
    ? brandTheme.loginDescription !== undefined && brandTheme.loginDescription !== null
      ? brandTheme.loginDescription.trim()
      : brandTheme.portalGreeting || ""
    : "Centralize WhatsApp, Instagram, Webchat, qualificação comercial por IA e gestão completa de relacionamento em um único ambiente seguro.";

  return (
    <div className="relative hidden w-full overflow-hidden bg-navy-900 lg:flex lg:w-1/2 lg:flex-col lg:items-center lg:justify-center lg:p-12">
      {hasCustomBg ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={brandTheme!.loginBgUrl!}
            alt={brandTheme?.companyName || "Background"}
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{ backgroundColor: `rgba(6, 18, 36, ${overlayPct / 100})` }}
          />
        </>
      ) : (
        <>
          {/* Grade geométrica TailAdmin GridShape + Glow Electric Cyan */}
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.09]"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <defs>
              <pattern id="nx-auth-grid" width="44" height="44" patternUnits="userSpaceOnUse">
                <path d="M 44 0 L 0 0 0 44" fill="none" stroke="#00D4FF" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#nx-auth-grid)" />
          </svg>

          <div
            className="pointer-events-none absolute -top-24 -end-24 h-96 w-96 rounded-full opacity-25 blur-3xl"
            style={{ background: "radial-gradient(circle, #00D4FF 0%, transparent 70%)" }}
          />
          <div
            className="pointer-events-none absolute -bottom-28 -start-20 h-96 w-96 rounded-full opacity-20 blur-3xl"
            style={{ background: "radial-gradient(circle, #3B82F6 0%, transparent 70%)" }}
          />
        </>
      )}

      {(showRightLogo || badgeText || headlineText || descriptionText) && (
        <div className="relative z-10 max-w-lg text-center">
          {showRightLogo && (
            <div className="mx-auto mb-6 flex justify-center">
              {brandTheme?.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={brandTheme.logoUrl}
                  alt={brandTheme.companyName}
                  className="max-h-28 w-auto max-w-[260px] rounded-2xl bg-white/95 object-contain p-3 shadow-theme-xl lg:max-h-36 lg:max-w-[340px] xl:max-h-44 xl:max-w-[400px]"
                />
              ) : !brandTheme ? (
                <div className="inline-flex items-center justify-center rounded-2xl border border-cyan-electric/25 bg-navy-950/55 px-7 py-5 shadow-cyan-glow backdrop-blur-xs">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/brand/nexuscrm-slogan-escuro.svg"
                    alt="NexusCRM — Cada cliente por perto"
                    className="h-14 w-auto sm:h-16"
                  />
                </div>
              ) : (
                <div className="inline-flex items-center gap-3 rounded-2xl border border-cyan-electric/30 bg-white/10 px-6 py-4 shadow-cyan-glow backdrop-blur-xs">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-500 text-lg font-black text-white">
                    {initials || "N"}
                  </div>
                  <span className="text-2xl font-extrabold tracking-tight text-white">
                    {brandTheme.companyName}
                  </span>
                </div>
              )}
            </div>
          )}

          {badgeText && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-cyan-electric/35 bg-navy-950/60 px-3.5 py-1 text-xs font-semibold text-cyan-electric backdrop-blur-xs">
              <Sparkles className="h-3.5 w-3.5" />
              {badgeText}
            </div>
          )}

          {headlineText && (
            <h2 className="mt-4 text-2xl font-bold tracking-tight text-white drop-shadow-xs">
              {headlineText}
            </h2>
          )}

          {descriptionText && (
            <p className="mt-3 text-sm leading-relaxed text-slate-200 drop-shadow-xs">
              {descriptionText}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function LoginForm({ brandTheme }: { brandTheme?: LoginBrandTheme | null }) {
  const params = useSearchParams();
  const router = useRouter();
  const isBranded = !!brandTheme;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [msg, setMsg] = useState<{ type: "error" | "info"; text: string } | null>(null);

  useEffect(() => {
    if (params.get("confirmado") === "1") {
      setMsg({
        type: "info",
        text: "Cadastro confirmado e senha definida com sucesso! Informe seu e-mail e senha abaixo para acessar a plataforma.",
      });
    }
  }, [params]);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaLoading, setMfaLoading] = useState(false);

  const defaultNext = brandTheme?.slug ? `/${brandTheme.slug}` : "/app";
  const explicitNextParam = params.get("next");
  const rawNext = explicitNextParam ?? defaultNext;
  const safeNext = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : defaultNext;

  const brandVars = buildBrandCssVars(
    brandTheme?.primaryColor,
    brandTheme?.secondaryColor,
  ) as CSSProperties;

  useEffect(() => {
    if (params.get("mfa") !== "1") return;
    let active = true;
    (async () => {
      try {
        const supabase = createClient();
        const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (!shouldChallengeMfa(aal)) return;
        const { data: factors } = await supabase.auth.mfa.listFactors();
        const totpId = factors?.totp?.[0]?.id;
        if (active && totpId) {
          setMfaFactorId(totpId);
        }
      } catch {
        // Ignora erro de verificação inicial
      }
    })();
    return () => {
      active = false;
    };
  }, [params]);

  async function handleGoogleLogin() {
    setGoogleLoading(true);
    setMsg(null);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`,
        queryParams: {
          access_type: "offline",
          prompt: "consent",
        },
      },
    });
    if (error) {
      setMsg({ type: "error", text: error.message });
      setGoogleLoading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setMsg(null);
    const supabase = createClient();

    let signInError: { message?: string; name?: string } | null = null;
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      signInError = error;
    } catch {
      setLoading(false);
      return setMsg({
        type: "error",
        text: "Identificamos uma instabilidade temporária de conexão. Feche e abra a página ou tente novamente em outro momento. Nosso suporte já foi notificado.",
      });
    }
    if (signInError) {
      setLoading(false);
      const isNetworkOrOffline =
        (typeof navigator !== "undefined" && navigator.onLine === false) ||
        signInError.name === "AuthRetryableFetchError" ||
        /failed to fetch|networkerror|fetch failed|load failed/i.test(signInError.message || "");
      if (isNetworkOrOffline) {
        return setMsg({
          type: "error",
          text: "Identificamos uma instabilidade temporária de conexão. Feche e abra a página ou tente novamente em outro momento. Nosso suporte já foi notificado.",
        });
      }
      fireAuthAudit({ event: "login_failed", email, reason: "invalid_credentials" });
      return setMsg({ type: "error", text: "E-mail ou senha incorretos." });
    }

    try {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (shouldChallengeMfa(aal)) {
        const { data: factors } = await supabase.auth.mfa.listFactors();
        const totpId = factors?.totp?.[0]?.id;
        if (totpId) {
          setLoading(false);
          setMfaFactorId(totpId);
          return;
        }
      }
    } catch {
      // Fallback seguro: nunca bloqueia login se consulta AAL falhar sem fator ativo
    }

    setLoading(false);
    fireAuthAudit({ event: "login_success", email });

    let dest = safeNext;
    if (!explicitNextParam) {
      try {
        const entry = await applyPostLoginEntryModeAction({ fromBrandedSlug: brandTheme?.slug ?? null });
        if (entry.ok && entry.data?.redirectPath) {
          dest = entry.data.redirectPath;
        }
      } catch {
        // fallback para safeNext
      }
    }

    router.replace(dest);
    router.refresh();
  }

  async function submitMfa(e: React.FormEvent) {
    e.preventDefault();
    if (!mfaFactorId) return;
    const code = mfaCode.replace(/\s+/g, "").trim();
    if (!code) return;
    setMfaLoading(true);
    setMsg(null);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: mfaFactorId,
        code,
      });
      setMfaLoading(false);
      if (error) {
        fireAuthAudit({ event: "mfa_failed", email });
        setMsg({ type: "error", text: "Código inválido ou expirado. Confira seu autenticador e tente novamente." });
        return;
      }

      fireAuthAudit({ event: "mfa_verified", email });
      fireAuthAudit({ event: "login_success", email });
      let dest = safeNext;
      if (!explicitNextParam) {
        try {
          const entry = await applyPostLoginEntryModeAction({ fromBrandedSlug: brandTheme?.slug ?? null });
          if (entry.ok && entry.data?.redirectPath) {
            dest = entry.data.redirectPath;
          }
        } catch {
          // fallback para safeNext
        }
      }
      router.replace(dest);
      router.refresh();
    } catch {
      setMfaLoading(false);
      setMsg({ type: "error", text: "Não foi possível validar o código agora. Tente novamente." });
    }
  }

  async function cancelMfa() {
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
    setMfaFactorId(null);
    setMfaCode("");
    setMsg(null);
  }

  return (
    <div style={brandVars} className="relative flex min-h-screen w-full flex-col bg-white lg:flex-row dark:bg-charcoal-950">
      {/* Coluna esquerda: Formulário TailAdmin */}
      <div className="flex flex-1 flex-col justify-center px-6 py-12 sm:px-10 lg:w-1/2 lg:px-14">
        <div className="mx-auto w-full max-w-md">
          <BrandedHeader brandTheme={brandTheme} />

          {mfaFactorId ? (
            <div className="card space-y-5 p-6 shadow-theme-lg">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-cyan-electric">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-navy-900 dark:text-white">Verificação em duas etapas (MFA)</h2>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Digite o código de 6 dígitos do seu aplicativo autenticador.
                  </p>
                </div>
              </div>

              <form onSubmit={submitMfa} className="space-y-4">
                <div>
                  <label className="label flex items-center gap-1.5" htmlFor="mfa-code-input">
                    <KeyRound className="h-3.5 w-3.5 text-gray-500" />
                    Código do autenticador
                  </label>
                  <input
                    id="mfa-code-input"
                    className="input text-center font-mono text-lg tracking-widest"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    autoFocus
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="000000"
                  />
                </div>

                {msg && (
                  <div className="rounded-xl border border-error-200 bg-error-50 p-3 text-xs font-medium text-error-700 dark:border-error-500/30 dark:bg-error-500/15 dark:text-error-300">
                    {msg.text}
                  </div>
                )}

                <button
                  type="submit"
                  className="btn-navy w-full py-2.5 text-sm font-semibold"
                  disabled={mfaLoading || mfaCode.length < 6}
                >
                  {mfaLoading ? "Verificando…" : "Confirmar e acessar"}
                </button>
              </form>

              <button
                type="button"
                onClick={cancelMfa}
                className="btn-ghost w-full text-xs"
              >
                Voltar para outro login
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Botão de Login com o Google */}
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={googleLoading || loading}
                className="flex w-full items-center justify-center gap-3 rounded-xl border border-gray-300 bg-gray-50/70 px-4 py-2.5 text-sm font-semibold text-navy-900 shadow-theme-xs transition-colors hover:bg-gray-100 disabled:opacity-50 dark:border-gray-700 dark:bg-charcoal-900 dark:text-white dark:hover:bg-white/5"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
                {googleLoading ? "Conectando ao Google…" : "Continuar com o Google"}
              </button>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-gray-200 dark:border-gray-800" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-white px-3 text-gray-600 dark:bg-charcoal-950 dark:text-gray-300">
                    ou com e-mail e senha
                  </span>
                </div>
              </div>

              <form onSubmit={submit} className="space-y-4">
                <div>
                  <label htmlFor="login-email" className="label flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-gray-500 dark:text-gray-400" />
                    E-mail
                  </label>
                  <input
                    id="login-email"
                    name="email"
                    className="input"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="seu@email.com"
                  />
                </div>

                <div>
                  <label htmlFor="login-password" className="label flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-gray-500 dark:text-gray-400" />
                    Senha
                  </label>
                  <input
                    id="login-password"
                    name="password"
                    className="input"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo de 6 caracteres"
                  />
                </div>

                {msg && (
                  <div
                    role="alert"
                    className={`rounded-xl border p-3 text-xs font-medium ${
                      msg.type === "error"
                        ? "border-error-200 bg-error-50 text-error-700 dark:border-error-500/30 dark:bg-error-500/15 dark:text-error-300"
                        : "border-brand-200 bg-brand-50 text-brand-800 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-brand-300"
                    }`}
                  >
                    {msg.text}
                  </div>
                )}

                <button
                  type="submit"
                  className="btn-primary w-full py-2.5 text-sm font-semibold shadow-theme-sm"
                  disabled={loading || googleLoading}
                >
                  {loading ? "Processando…" : "Acessar Plataforma"}
                </button>
              </form>
            </div>
          )}

          <p className="mt-8 text-center text-xs text-gray-600 dark:text-gray-300">
            {isBranded
              ? `Acesso corporativo ${brandTheme.companyName} · Powered by NexusCRM`
              : "Acesso corporativo restrito a usuários autorizados · NexusCRM."}
          </p>
        </div>
      </div>

      {/* Coluna direita: Painel institucional customizável pela empresa */}
      <AuthShowcasePanel brandTheme={brandTheme} />

      <div className="fixed end-5 bottom-5 z-40">
        <ThemeToggleButton />
      </div>
    </div>
  );
}

export function LoginClient({ brandTheme }: { brandTheme?: LoginBrandTheme | null }) {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm text-gray-500">Carregando…</div>}>
      <LoginForm brandTheme={brandTheme} />
    </Suspense>
  );
}
