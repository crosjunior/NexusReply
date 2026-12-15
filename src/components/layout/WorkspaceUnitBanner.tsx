"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Building2, ExternalLink } from "lucide-react";
import { switchActiveCompanyAction } from "@/app/app/company/multi-company-actions";
import type { AccessibleCompany, WorkspaceViewMode } from "@/lib/company/rules";
import { stripTenantPrefix, toTenantHref } from "@/lib/company/slug";

const UNIT_SCOPED_PREFIXES = [
  "/app/deals",
  "/app/settings",
  "/app/connections",
  "/app/agents",
  "/app/flows",
  "/app/knowledge",
  "/app/automations",
  "/app/cms",
  "/app/maps",
  "/app/site-builder",
  "/app/company",
  "/app/wizard",
  "/app/queues",
  "/app/templates",
  "/app/imports",
  "/app/crm/products",
];

/**
 * Em Modo Workspace, telas estruturais exclusivas por unidade (Kanban, WhatsApp/IG,
 * Agentes, Fluxos, CNPJ) exibem uma barra discreta permitindo alternar a unidade-alvo.
 */
export function WorkspaceUnitBanner({
  viewMode,
  activeWorkspaceId,
  activeCompanyName,
  accessibleCompanies,
  activeSlug,
}: {
  viewMode: WorkspaceViewMode;
  activeWorkspaceId: string;
  activeCompanyName: string;
  accessibleCompanies: AccessibleCompany[];
  activeSlug?: string | null;
}) {
  const rawPathname = usePathname() ?? "/app";
  const pathname = stripTenantPrefix(rawPathname, activeSlug);
  const searchParams = useSearchParams();
  const router = useRouter();
  const [pending, start] = useTransition();

  if (viewMode !== "workspace" || accessibleCompanies.length <= 1) return null;
  const isUnitRoute = UNIT_SCOPED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (!isUnitRoute) return null;

  function onSwitchUnit(nextId: string, stayInWorkspace: boolean) {
    if (!nextId) return;
    start(async () => {
      if (stayInWorkspace) {
        // Atualiza empresa-âncora mantendo viewMode=workspace via switch + restore ou cookie server action
        const { setWorkspaceViewScopeAction } = await import("@/app/app/company/multi-company-actions");
        const res = await setWorkspaceViewScopeAction({
          mode: "workspace",
          selectedWorkspaceIds: [
            nextId,
            ...accessibleCompanies.map((c) => c.workspaceId).filter((id) => id !== nextId),
          ],
        });
        if (res.ok) router.refresh();
      } else {
        const res = await switchActiveCompanyAction(nextId);
        if (res.ok) {
          const qs = searchParams?.toString();
          const target = res.data?.slug ? toTenantHref(pathname, res.data.slug) : pathname;
          router.replace(qs ? `${target}?${qs}` : target);
          router.refresh();
        }
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-200/70 bg-brand-50/70 px-4 py-2 text-xs text-navy-900 sm:px-6 dark:border-brand-500/25 dark:bg-brand-500/10 dark:text-white/90">
      <div className="flex flex-wrap items-center gap-2">
        <Building2 className="h-4 w-4 shrink-0 text-brand-500 dark:text-cyan-electric" />
        <span>
          <strong>Modo Workspace:</strong> esta página exibe a estrutura/configuração individual da unidade
        </span>
        <select
          aria-label="Trocar unidade exibida nesta tela"
          disabled={pending}
          value={activeWorkspaceId}
          onChange={(e) => onSwitchUnit(e.target.value, false)}
          className="rounded-lg border border-brand-300 bg-white px-2.5 py-1 text-xs font-semibold text-navy-900 outline-none focus:border-brand-500 dark:border-gray-700 dark:bg-charcoal-900 dark:text-white"
        >
          {accessibleCompanies.map((c) => (
            <option key={c.workspaceId} value={c.workspaceId}>
              {c.tradeName || c.name}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        disabled={pending}
        onClick={() => onSwitchUnit(activeWorkspaceId, false)}
        className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-navy-900 hover:bg-gray-50 dark:border-gray-700 dark:bg-charcoal-800 dark:text-white"
      >
        <ExternalLink className="h-3 w-3" />
        Entrar em {activeCompanyName}
      </button>
    </div>
  );
}
