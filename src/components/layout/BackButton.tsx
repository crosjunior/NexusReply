"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

/**
 * Decide se há histórico anterior seguro para voltar via `router.back()`.
 * Caso o usuário tenha aberto a página diretamente em uma nova aba sem histórico,
 * retorna false para permitir redirecionamento seguro ao `fallbackHref`.
 */
export function hasSafeBackHistory(input: {
  historyLength: number;
  referrer: string;
  currentOrigin: string;
  navDepth?: number;
}): boolean {
  if ((input.navDepth ?? 0) > 1) return true;
  if (input.historyLength <= 1) return false;
  if (!input.referrer) return input.historyLength > 1;
  try {
    return new URL(input.referrer).origin === input.currentOrigin;
  } catch {
    return false;
  }
}

export function BackButton({
  fallbackHref = "/app",
  navDepth = 0,
  className = "",
}: {
  fallbackHref?: string;
  navDepth?: number;
  className?: string;
}) {
  const router = useRouter();

  function handleBack() {
    if (
      typeof window !== "undefined" &&
      hasSafeBackHistory({
        historyLength: window.history.length,
        referrer: document.referrer,
        currentOrigin: window.location.origin,
        navDepth,
      })
    ) {
      router.back();
      return;
    }
    router.push(fallbackHref);
  }

  return (
    <button
      type="button"
      onClick={handleBack}
      title="Voltar para a página anterior"
      aria-label="Voltar para a página anterior"
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-600 shadow-theme-xs transition hover:border-brand-300 hover:bg-brand-50/70 hover:text-brand-700 dark:border-gray-800 dark:bg-charcoal-900 dark:text-gray-300 dark:hover:border-cyan-electric/40 dark:hover:bg-white/5 dark:hover:text-white ${className}`}
    >
      <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
      <span className="hidden sm:inline">Voltar</span>
    </button>
  );
}
