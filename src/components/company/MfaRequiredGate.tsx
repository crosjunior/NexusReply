"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldAlert, ArrowRight } from "lucide-react";

/**
 * Exibido somente quando a empresa exige MFA (`mfa_required_roles`) e o usuário
 * ainda não ativou um fator TOTP verificado. Libera `/app/company` para ativação sem loop.
 */
export function MfaRequiredGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const isOnCompanyPage = pathname === "/app/company" || pathname.startsWith("/app/company/");

  if (isOnCompanyPage) {
    return (
      <>
        <div
          role="alert"
          className="border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950"
        >
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Esta empresa exige autenticação em duas etapas (MFA). Ative seu autenticador abaixo na aba{" "}
                <strong>Meu Perfil</strong> para liberar os demais módulos.
              </span>
            </div>
            <Link
              href="/app/company?aba=user_profile&mfa_enroll=1"
              className="font-semibold text-amber-900 underline hover:text-amber-700"
            >
              Ir para Meu Perfil
            </Link>
          </div>
        </div>
        {children}
      </>
    );
  }

  return (
    <div className="mx-auto flex max-w-lg flex-col items-center justify-center px-4 py-16 text-center">
      <div className="card w-full space-y-4 p-8 shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold text-zinc-900">Ativação de MFA obrigatória</h1>
        <p className="text-sm text-zinc-600">
          O administrador desta empresa exigiu autenticação em duas etapas (TOTP) para todos os membros. Configure um
          aplicativo autenticador no seu perfil para continuar usando a plataforma.
        </p>
        <Link
          href="/app/company?aba=user_profile&mfa_enroll=1"
          className="btn-primary inline-flex w-full justify-center text-sm"
        >
          Ativar MFA no Meu Perfil
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
