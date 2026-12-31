"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { confirmInviteAndSetPasswordAction } from "@/app/app/company/invite-actions";
import { NexusCRMLogo } from "@/components/brand/NexusCRMLogo";

export function InviteConfirmClient({
  status,
  uid,
  token,
  email,
  fullName,
  jobTitle,
  companyName,
  logoUrl,
  primaryColor,
  loginHref,
}: {
  status: "valid" | "invalid" | "expired" | "used";
  uid: string;
  token: string;
  email: string;
  fullName: string;
  jobTitle: string | null;
  companyName: string;
  logoUrl: string | null;
  primaryColor: string | null;
  loginHref: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const brandHex = primaryColor && /^#[0-9a-fA-F]{6}$/.test(primaryColor) ? primaryColor : "#0B3B8C";

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 6) {
      setError("A senha deve ter pelo menos 6 caracteres.");
      return;
    }
    if (password !== confirmPassword) {
      setError("A confirmação da senha não confere.");
      return;
    }

    start(async () => {
      const res = await confirmInviteAndSetPasswordAction({
        uid,
        token,
        password,
        confirmPassword,
      });
      if (!res.ok) {
        setError(res.error || "Não foi possível confirmar o cadastro.");
        return;
      }
      setDone(true);
      const dest = res.data?.loginPath || loginHref;
      setTimeout(() => {
        router.replace(dest);
      }, 1500);
    });
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div
          className="px-7 py-6 text-white"
          style={{ backgroundColor: brandHex }}
        >
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt={companyName}
              className="mb-3 max-h-14 w-auto max-w-[220px] rounded-lg bg-white/95 object-contain p-1.5"
            />
          ) : /^nexus(crm|reply)$/i.test(companyName.trim()) ? (
            <NexusCRMLogo variant="horizontal" tone="white" className="mb-3 h-8 w-auto" />
          ) : (
            <div className="mb-2 text-lg font-extrabold tracking-tight">{companyName}</div>
          )}
          <h1 className="text-lg font-bold">Confirmação de Cadastro</h1>
          <p className="mt-0.5 text-xs text-white/85">
            {companyName} · Defina sua senha de acesso
          </p>
        </div>

        <div className="p-7">
          {done ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">Cadastro confirmado!</h2>
                <p className="mt-1 text-xs text-slate-600">
                  Sua senha foi definida com sucesso. Redirecionando para a página de login de <strong>{companyName}</strong>…
                </p>
              </div>
              <Link
                href={`${loginHref}?confirmado=1`}
                className="inline-flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold text-white"
                style={{ backgroundColor: brandHex }}
              >
                Ir para o login agora
              </Link>
            </div>
          ) : status !== "valid" ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                <AlertCircle className="h-7 w-7" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {status === "used"
                    ? "Link já utilizado"
                    : status === "expired"
                      ? "Link expirado"
                      : "Link inválido"}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {status === "used"
                    ? "Este convite já foi confirmado anteriormente. Caso já tenha definido sua senha, acesse diretamente a página de login."
                    : status === "expired"
                      ? "O prazo deste link expirou. Solicite um novo convite ao administrador da empresa."
                      : "Não foi possível validar este link de confirmação. Verifique se copiou o endereço completo do e-mail."}
                </p>
              </div>
              <Link
                href={loginHref}
                className="inline-flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold text-white"
                style={{ backgroundColor: brandHex }}
              >
                Ir para o login de {companyName}
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  {fullName}
                </div>
                <div>{email}</div>
                {jobTitle && <div className="text-slate-500">Cargo: {jobTitle}</div>}
              </div>

              <div>
                <label className="label flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-slate-500" />
                  Criar senha de acesso
                </label>
                <div className="relative">
                  <input
                    type={showPwd ? "text" : "password"}
                    className="input w-full pr-10"
                    placeholder="Mínimo 6 caracteres"
                    minLength={6}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700"
                    aria-label="Mostrar ou ocultar senha"
                  >
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="label flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-slate-500" />
                  Confirmar senha
                </label>
                <input
                  type={showPwd ? "text" : "password"}
                  className="input w-full"
                  placeholder="Repita a senha criada"
                  minLength={6}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>

              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={pending}
                className="w-full rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
                style={{ backgroundColor: brandHex }}
              >
                {pending ? "Confirmando…" : "Confirmar cadastro e salvar senha"}
              </button>

              <p className="text-center text-[11px] text-slate-500">
                Após salvar sua senha, você será direcionado(a) para{" "}
                <Link href={loginHref} className="font-semibold underline">
                  {loginHref}
                </Link>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
