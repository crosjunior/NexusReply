"use client";

import { useEffect, useState, useTransition } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Compass, ArrowRight, ArrowLeft, X, Sparkles } from "lucide-react";
import { completeOnboardingTourAction } from "@/app/app/company/multi-company-actions";
import { toTenantHref } from "@/lib/company/slug";
import { isRouteAllowedForProfile } from "@/lib/crm/profile-access";

const TOUR_STEPS = [
  {
    title: "Bem-vindo(a) ao NexusCRM",
    description:
      "Este tour rápido (5 passos) mostra onde ficam seus contatos, empreendimentos/lojas, relatórios de performance e central de ajuda.",
    href: "/app",
  },
  {
    title: "Contatos, Filtro 'Em andamento' e Transferências",
    description:
      "Acompanhe leads sem contrato assinado no filtro 'Em andamento'. Admin, Diretor e Gerente podem transferir leads com justificativa e histórico completo.",
    href: "/app/contacts",
  },
  {
    title: "Empreendimentos & Subprodutos (Lojas)",
    description:
      "No menu Produtos e serviços, cada Empreendimento agrupa suas lojas/salas, detalhes técnicos, mix por segmento × piso e conciliação de ABL (m²).",
    href: "/app/crm/products",
  },
  {
    title: "Ranking de Executivos & Evolução do Funil",
    description:
      "Em Relatórios, acompanhe contratos assinados, prospecções, conversão e tempo mediano entre etapas — sempre respeitando o escopo do seu perfil.",
    href: "/app/reports",
  },
  {
    title: "Central de Ajuda & Cartilhas PDF",
    description:
      "Precisa revisar algum processo? Acesse a Central de Ajuda para consultar cartilhas por perfil, micro-vídeos e refazer este tour quando quiser.",
    href: "/app/ajuda",
  },
];

const LOCAL_STORAGE_KEY = "nexuscrm_onboarding_tour_done_v1";

export function OnboardingTour({
  tourCompletedAt,
  profileCompletedAt,
  activeSlug,
  allowedRoutes = [],
  isSuperAdmin = false,
}: {
  tourCompletedAt?: string | null;
  profileCompletedAt?: string | null;
  activeSlug?: string | null;
  allowedRoutes?: string[];
  isSuperAdmin?: boolean;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const forceOpen = searchParams?.get("tour") === "1";

  const visibleSteps = TOUR_STEPS.filter(
    (s) => s.href === "/app" || s.href === "/app/ajuda" || isRouteAllowedForProfile(s.href, allowedRoutes, isSuperAdmin),
  );
  const steps = visibleSteps.length > 0 ? visibleSteps : [TOUR_STEPS[0]];

  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (forceOpen) {
      setStep(0);
      setOpen(true);
      return;
    }
    if (!profileCompletedAt || tourCompletedAt) return;
    try {
      if (window.localStorage.getItem(LOCAL_STORAGE_KEY) === "1") return;
    } catch {
      // ignora bloqueio de storage
    }
    const timer = window.setTimeout(() => setOpen(true), 800);
    return () => window.clearTimeout(timer);
  }, [forceOpen, profileCompletedAt, tourCompletedAt]);

  if (!open) return null;

  const safeIdx = Math.min(step, steps.length - 1);
  const current = steps[safeIdx];
  const isLast = safeIdx === steps.length - 1;

  function finish() {
    setOpen(false);
    try {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, "1");
    } catch {
      // ignora
    }
    startTransition(async () => {
      await completeOnboardingTourAction();
    });
    if (forceOpen) {
      router.replace(toTenantHref("/app/ajuda", activeSlug));
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tour guiado NexusCRM"
      className="fixed bottom-4 right-4 z-50 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-brand-200 bg-white shadow-2xl dark:border-gray-700 dark:bg-charcoal-900 print:hidden"
    >
      <div className="flex items-center justify-between border-b border-cyan-electric/25 bg-navy-900 px-4 py-3 text-white">
        <div className="flex items-center gap-2 text-xs font-bold">
          <Compass className="h-4 w-4 text-cyan-electric" />
          <span>
            Tour Guiado · Passo {safeIdx + 1} de {steps.length}
          </span>
        </div>
        <button
          type="button"
          onClick={finish}
          aria-label="Fechar tour"
          className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-3 p-4 text-xs">
        <div className="flex items-center gap-1.5 font-bold text-navy-900 dark:text-white text-sm">
          <Sparkles className="h-4 w-4 text-brand-500" />
          {current.title}
        </div>
        <p className="leading-relaxed text-gray-600 dark:text-gray-300">{current.description}</p>
        <div className="flex gap-1 pt-1">
          {steps.map((_, idx) => (
            <span
              key={idx}
              className={`h-1.5 flex-1 rounded-full ${
                idx <= safeIdx ? "bg-brand-500" : "bg-gray-200 dark:bg-charcoal-700"
              }`}
            />
          ))}
        </div>
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            disabled={safeIdx === 0}
            className="inline-flex items-center gap-1 text-gray-500 hover:text-gray-800 disabled:opacity-40"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Anterior
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                router.push(toTenantHref(current.href, activeSlug));
              }}
              className="btn-secondary px-2.5 py-1 text-[11px]"
            >
              Abrir tela
            </button>
            {isLast ? (
              <button
                type="button"
                onClick={finish}
                className="btn-primary px-3 py-1 text-[11px]"
              >
                Concluir
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
                className="btn-primary inline-flex items-center gap-1 px-3 py-1 text-[11px]"
              >
                Próximo <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
