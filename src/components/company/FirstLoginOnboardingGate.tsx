"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ShieldCheck, CheckCircle2, UserCircle, ArrowRight, Loader2 } from "lucide-react";
import { acceptFirstLoginTermsAction } from "@/app/app/company/multi-company-actions";
import { CURRENT_TERMS_VERSION } from "@/lib/company/rules";
import { toTenantHref, stripTenantPrefix } from "@/lib/company/slug";

interface FirstLoginOnboardingGateProps {
  termsAcceptedAt?: string | null;
  profileCompletedAt?: string | null;
  userEmail: string;
  userName: string;
  activeSlug?: string | null;
  children: React.ReactNode;
}

/**
 * Gate de primeiro acesso:
 * 1) Se não aceitou os termos (`terms_accepted_at` nulo), exibe a tela de aceite
 *    (Termos de Uso + Privacidade + consentimento opcional de exibição pública).
 *    Após aceitar, redireciona diretamente para `/app/profile?onboarding=1`.
 * 2) Se já aceitou os termos mas ainda não completou o perfil, exibe um alerta
 *    orientativo para finalizar o cadastro em `/app/profile`.
 */
export function FirstLoginOnboardingGate({
  termsAcceptedAt,
  profileCompletedAt,
  userEmail,
  userName,
  activeSlug,
  children,
}: FirstLoginOnboardingGateProps) {
  const router = useRouter();
  const rawPathname = usePathname() ?? "";
  const pathname = stripTenantPrefix(rawPathname, activeSlug);
  const profileHref = toTenantHref("/app/profile?onboarding=1", activeSlug);
  const isOnProfilePage = pathname === "/app/profile" || pathname.startsWith("/app/profile/");

  const [acceptedLocally, setAcceptedLocally] = useState(Boolean(termsAcceptedAt));
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [publicConsent, setPublicConsent] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!acceptedLocally && !isOnProfilePage) {
    const handleConfirm = () => {
      if (!agreeTerms) {
        setError("Marque o aceite dos Termos de Uso e da Política de Privacidade para continuar.");
        return;
      }
      setError(null);
      startTransition(async () => {
        const res = await acceptFirstLoginTermsAction({
          termsVersion: CURRENT_TERMS_VERSION,
          publicProfileConsent: publicConsent,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        setAcceptedLocally(true);
        router.push(profileHref);
        router.refresh();
      });
    };

    return (
      <div className="mx-auto flex min-h-[70vh] max-w-2xl flex-col items-center justify-center px-4 py-10">
        <div className="w-full overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-theme-lg dark:border-gray-800 dark:bg-charcoal-900">
          <div className="flex items-center gap-3 border-b border-cyan-electric/25 bg-navy-900 px-6 py-5 text-white">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-cyan-electric ring-1 ring-cyan-electric/30">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-electric">
                Primeiro acesso · Governança e LGPD
              </p>
              <h1 className="text-lg font-bold text-white">Bem-vindo(a), {userName}!</h1>
            </div>
          </div>

          <div className="space-y-5 p-6 text-sm text-gray-700 dark:text-gray-200">
            <p className="leading-relaxed">
              Antes de iniciar na plataforma <strong>NexusCRM</strong> com a conta{" "}
              <span className="font-semibold text-navy-900 dark:text-white">{userEmail}</span>, confirme o
              aceite dos termos de uso e revise suas preferências de privacidade. Em seguida, vamos
              direcioná-lo(a) para completar seu <strong>Perfil Profissional</strong>.
            </p>

            <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-4 text-xs dark:border-gray-700 dark:bg-charcoal-950">
              <div className="font-semibold text-navy-900 dark:text-white">
                Resumo dos compromissos (versão {CURRENT_TERMS_VERSION}):
              </div>
              <ul className="space-y-1.5 text-gray-600 dark:text-gray-300">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success-600" />
                  <span>
                    Tratamento confidencial de leads, contatos, conversas e documentos comerciais conforme a LGPD.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success-600" />
                  <span>
                    Registro de auditoria em ações críticas (transferências de carteira, acessos e alterações cadastrais).
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success-600" />
                  <span>
                    Você poderá revogar a autorização de exibição pública da sua foto e dados de contato a qualquer momento em <strong>Meu Perfil</strong>.
                  </span>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-gray-200 p-3.5 transition hover:border-brand-300 dark:border-gray-700">
                <input
                  type="checkbox"
                  checked={agreeTerms}
                  onChange={(e) => setAgreeTerms(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                />
                <span className="text-xs leading-relaxed">
                  <strong>Obrigatório:</strong> Li e aceito os <strong>Termos de Uso</strong> e a{" "}
                  <strong>Política de Privacidade e Segurança da Informação</strong> da plataforma.
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-brand-200 bg-brand-50/50 p-3.5 transition hover:border-brand-300 dark:border-brand-500/30 dark:bg-brand-500/10">
                <input
                  type="checkbox"
                  checked={publicConsent}
                  onChange={(e) => setPublicConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                />
                <span className="text-xs leading-relaxed">
                  <strong>Autorização LGPD (recomendado):</strong> Autorizo exibir meu nome, foto profissional,
                  cargo, mini-bio e contato corporativo para clientes que agendarem reuniões comigo.
                </span>
              </label>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-error-200 bg-error-50 px-3 py-2 text-xs font-medium text-error-700 dark:border-error-500/30 dark:bg-error-500/15 dark:text-error-300"
              >
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleConfirm}
              disabled={pending || !agreeTerms}
              className="btn-primary inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm disabled:opacity-60"
            >
              {pending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Registrando aceite...
                </>
              ) : (
                <>
                  Aceitar e completar meu perfil
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!profileCompletedAt && !isOnProfilePage) {
    return (
      <>
        <div
          role="status"
          className="border-b border-brand-200 bg-brand-50 px-4 py-2.5 text-xs text-navy-900 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-white"
        >
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium">
              <UserCircle className="h-4 w-4 shrink-0 text-brand-600 dark:text-cyan-electric" />
              <span>
                Complete seu <strong>Perfil Profissional</strong> (cargo, WhatsApp corporativo, foto e mini-bio) para melhorar o atendimento e os agendamentos.
              </span>
            </div>
            <Link
              href={profileHref}
              className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1 font-semibold text-white transition hover:bg-brand-700"
            >
              Completar perfil
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
        {children}
      </>
    );
  }

  return <>{children}</>;
}
