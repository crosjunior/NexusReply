"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldAlert, ArrowLeft } from "lucide-react";
import { stripTenantPrefix, toTenantHref } from "@/lib/company/slug";
import { isRouteAllowedForProfile } from "@/lib/crm/profile-access";

export function ProfileRouteGuard({
  allowed,
  profileLabel,
  activeSlug,
  isSuperAdmin,
  children,
}: {
  allowed: string[];
  profileLabel: string;
  activeSlug?: string | null;
  isSuperAdmin?: boolean;
  children: React.ReactNode;
}) {
  const rawPath = usePathname();
  const path = stripTenantPrefix(rawPath, activeSlug);

  if (!isRouteAllowedForProfile(path, allowed, isSuperAdmin)) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
        <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-8 shadow-theme-sm dark:border-gray-800 dark:bg-charcoal-900">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-warning-50 text-warning-600 dark:bg-warning-500/15 dark:text-warning-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-navy-900 dark:text-white">
            Acesso restrito ao seu perfil
          </h2>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
            Seu perfil <span className="font-semibold text-navy-900 dark:text-white">{profileLabel}</span>{" "}
            não possui permissão para abrir esta página.
          </p>
          <div className="mt-6">
            <Link
              href={toTenantHref("/app", activeSlug)}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-600"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar ao meu painel
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
