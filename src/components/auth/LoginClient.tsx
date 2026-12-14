"use client";

import { Suspense, useEffect, useState, type CSSProperties } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { shouldChallengeMfa } from "@/lib/crm/mfa";
import { buildBrandCssVars } from "@/lib/brand/theme";
import { ShieldCheck, Mail, Lock, KeyRound } from "lucide-react";

export interface LoginBrandTheme {
  slug: string;
  companyName: string;
  workspaceId?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  logoUrl?: string | null;
  portalTitle?: string | null;
  portalGreeting?: string | null;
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
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <Link href="/login" className="inline-block">
          <div className="text-3xl font-extrabold tracking-tight text-zinc-900">
            <span className="text-brand-600">Nexus</span>Reply
          </div>
        </Link>
        <p className="mt-2 text-sm text-zinc-600">
          Plataforma corporativa de atendimento e automação com IA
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
    <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
      <div className="flex flex-col items-center justify-center">
        {brandTheme.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={brandTheme.logoUrl}
            alt={brandTheme.companyName}
            className="mx-auto h-16 max-w-[240px] object-contain"
          />
        ) : (
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-lg font-extrabold tracking-tight text-white shadow-md">
            {initials || "VR"}
          </div>
        )}
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-zinc-900">
          <span className="text-brand-700">{title}</span>
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          {brandTheme.portalGreeting || `Portal de Acesso • ${brandTheme.companyName}`}
        </p>
      </div>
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
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaLoading, setMfaLoading] = useState(false);

  const defaultNext = brandTheme?.slug ? `/${brandTheme.slug}` : "/app";
  const rawNext = params.get("next") ?? defaultNext;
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

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setLoading(false);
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

    router.replace(safeNext);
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
      router.replace(safeNext);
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

  if (mfaFactorId) {
    return (
      <div
        style={brandVars}
        className="flex min-h-screen flex-col justify-center bg-gradient-to-br from-brand-50/40 via-white to-brand-100/20 px-4 py-12 sm:px-6 lg:px-8"
      >
        <BrandedHeader brandTheme={brandTheme} />

        <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
          <div className="card p-6 sm:p-8 shadow-xl border border-zinc-200/80 space-y-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-zinc-900">Verificação em duas etapas (MFA)</h2>
                <p className="text-xs text-zinc-500">Digite o código de 6 dígitos do seu aplicativo autenticador.</p>
              </div>
            </div>

            <form onSubmit={submitMfa} className="space-y-4">
              <div>
                <label className="label flex items-center gap-1.5" htmlFor="mfa-code-input">
                  <KeyRound className="h-3.5 w-3.5 text-zinc-500" />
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
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
                  {msg.text}
                </div>
              )}

              <button
                type="submit"
                className="btn-primary w-full py-2.5 text-sm font-semibold shadow-md"
                disabled={mfaLoading || mfaCode.length < 6}
              >
                {mfaLoading ? "Verificando…" : "Confirmar e acessar"}
              </button>
            </form>

            <button
              type="button"
              onClick={cancelMfa}
              className="btn-ghost w-full text-xs text-zinc-500"
            >
              Voltar para outro login
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={brandVars}
      className="flex min-h-screen flex-col justify-center bg-gradient-to-br from-brand-50/40 via-white to-brand-100/20 px-4 py-12 sm:px-6 lg:px-8"
    >
      <BrandedHeader brandTheme={brandTheme} />

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="card p-6 sm:p-8 shadow-xl border border-zinc-200/80">
          {/* Botão de Login com o Google */}
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={googleLoading || loading}
            className="flex w-full items-center justify-center gap-3 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 shadow-xs hover:bg-zinc-50 transition-colors disabled:opacity-50"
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

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-zinc-200"></div>
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-2 text-zinc-400">ou com e-mail e senha</span>
            </div>
          </div>

          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 text-zinc-500" />
                E-mail
              </label>
              <input
                className="input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu@email.com"
              />
            </div>

            <div>
              <label className="label flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-zinc-500" />
                Senha
              </label>
              <input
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
                className={`rounded-lg p-3 text-xs font-medium ${
                  msg.type === "error"
                    ? "bg-red-50 text-red-700 border border-red-200"
                    : "bg-brand-50 text-brand-800 border border-brand-200"
                }`}
              >
                {msg.text}
              </div>
            )}

            <button
              type="submit"
              className="btn-primary w-full py-2.5 text-sm font-semibold shadow-md"
              disabled={loading || googleLoading}
            >
              {loading ? "Processando…" : "Acessar Plataforma"}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-zinc-400">
          {isBranded
            ? `Acesso corporativo ${brandTheme.companyName} · Powered by NexusReply`
            : "Acesso corporativo restrito a usuários autorizados · NexusReply."}
        </p>
      </div>
    </div>
  );
}

export function LoginClient({ brandTheme }: { brandTheme?: LoginBrandTheme | null }) {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-sm text-zinc-500">Carregando…</div>}>
      <LoginForm brandTheme={brandTheme} />
    </Suspense>
  );
}
