"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  CalendarPlus,
  FileDown,
  LayoutDashboard,
  Radio,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Badge, PageHeader } from "@/components/ui/page";
import {
  DASHBOARD_ROLES,
  DASHBOARD_ROLE_META,
  type DashboardRole,
} from "@/lib/dashboard/roles";
import type { ChatDrawerTarget, ProfileDashboardData } from "@/lib/dashboard/types";
import { useDashboardRealtime } from "./useDashboardRealtime";
import { DirectorDashboard } from "./DirectorDashboard";
import { ManagerDashboard } from "./ManagerDashboard";
import { ExecutiveDashboard } from "./ExecutiveDashboard";
import { AnalystDashboard } from "./AnalystDashboard";
import { OmnichannelChatDrawer } from "./OmnichannelChatDrawer";
import { MeetingConfirmForm } from "./MeetingConfirmModal";

export function ProfileDashboardOrchestrator({
  initialData,
  activeRole,
  previewRole,
  canSwitchRolePreview,
  isReadOnly,
  workspaceId,
  workspaceIds,
  workspaceName,
  isWorkspaceMode,
  workspaceGroupName,
  userName,
  inboxHref,
}: {
  initialData: ProfileDashboardData;
  activeRole: DashboardRole;
  previewRole: DashboardRole | null;
  canSwitchRolePreview: boolean;
  isReadOnly: boolean;
  workspaceId: string;
  workspaceIds: string[];
  workspaceName: string;
  isWorkspaceMode: boolean;
  workspaceGroupName: string;
  userName: string;
  inboxHref: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const { data, status, lastSyncedAt, refreshNow } = useDashboardRealtime({
    initialData,
    workspaceIds,
    activeRole,
    previewRole,
  });

  const [chatTarget, setChatTarget] = useState<ChatDrawerTarget | null>(null);
  const [meetingModalOpen, setMeetingModalOpen] = useState(false);

  const meta = DASHBOARD_ROLE_META[activeRole];

  const handleSwitchPreviewRole = (nextRole: DashboardRole) => {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    params.set("perfil", nextRole);
    router.push(`${pathname}?${params.toString()}`);
  };

  const exportPdfHref = previewRole
    ? `/api/v1/dashboard/export-pdf?previewRole=${encodeURIComponent(previewRole)}`
    : "/api/v1/dashboard/export-pdf";

  const syncedTimeLabel = (() => {
    try {
      return new Date(lastSyncedAt).toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      return "";
    }
  })();

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <PageHeader
        icon={LayoutDashboard}
        title={`Painel · ${meta.label}`}
        description={
          isWorkspaceMode
            ? `${workspaceGroupName || "Workspace"} (${workspaceIds.length} empresa(s)) · ${meta.description}`
            : `${workspaceName} · ${meta.description}`
        }
        breadcrumb={[
          { label: "NexusCRM" },
          { label: "Dashboard" },
          { label: meta.shortLabel },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Indicador de atualização em Tempo Real */}
            <button
              type="button"
              onClick={() => void refreshNow()}
              title="Clique para sincronizar imediatamente"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
            >
              {status === "syncing" ? (
                <RefreshCw className="h-3 w-3 animate-spin" />
              ) : (
                <Radio className="h-3 w-3 animate-pulse" />
              )}
              <span>
                {status === "syncing" ? "Sincronizando..." : `Tempo real · ${syncedTimeLabel}`}
              </span>
            </button>

            {isWorkspaceMode && (
              <Badge color="cyan" variant="light">
                <Building2 className="h-3.5 w-3.5" />
                {workspaceIds.length} empresa(s)
              </Badge>
            )}

            {/* Formulário de Confirmação de Reunião (Seção 5) */}
            {!isReadOnly && (
              <button
                type="button"
                onClick={() => setMeetingModalOpen(true)}
                className="btn-secondary text-xs"
              >
                <CalendarPlus className="h-3.5 w-3.5 text-brand-500 dark:text-cyan-electric" />
                Confirmar Reunião
              </button>
            )}

            {/* Exportar PDF — Matriz Seção 2: apenas Diretoria e Gerente Comercial */}
            {meta.canExportPdf && (
              <a
                href={exportPdfHref}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-navy text-xs"
              >
                <FileDown className="h-3.5 w-3.5 text-cyan-electric" />
                Exportar Relatório (PDF)
              </a>
            )}
          </div>
        }
      />

      {/* Seletor de Perfil exclusivo para Administrador / Super Admin */}
      {canSwitchRolePreview && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white/80 px-4 py-2.5 dark:border-gray-800 dark:bg-charcoal-900/70">
          <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
            <ShieldCheck className="h-4 w-4 text-brand-500 dark:text-cyan-electric" />
            <span className="font-semibold text-navy-900 dark:text-white">Visão por Perfil:</span>
            <span className="hidden sm:inline text-gray-500 dark:text-gray-400">
              {meta.scopeSummary}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {DASHBOARD_ROLES.map((r) => {
              const active = r === activeRole;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => handleSwitchPreviewRole(r)}
                  className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-navy-900 text-white shadow-xs dark:bg-brand-600"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-white/5 dark:text-gray-300 dark:hover:bg-white/10"
                  }`}
                >
                  {DASHBOARD_ROLE_META[r].label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Orquestração Condicional Estrita por Perfil */}
      {activeRole === "director" && (
        <DirectorDashboard
          data={data}
          isReadOnly={isReadOnly}
          onOpenChat={(target) => setChatTarget(target)}
          onMutated={() => void refreshNow()}
        />
      )}

      {activeRole === "commercial_manager" && (
        <ManagerDashboard
          data={data}
          isReadOnly={isReadOnly}
          onOpenChat={(target) => setChatTarget(target)}
          onMutated={() => void refreshNow()}
        />
      )}

      {activeRole === "commercial_executive" && (
        <ExecutiveDashboard
          data={data}
          userName={userName}
          isReadOnly={isReadOnly}
          onOpenChat={(target) => setChatTarget(target)}
          onMutated={() => void refreshNow()}
        />
      )}

      {activeRole === "commercial_analyst" && (
        <AnalystDashboard
          data={data}
          isReadOnly={isReadOnly}
          onOpenChat={(target) => setChatTarget(target)}
          onMutated={() => void refreshNow()}
        />
      )}

      {/* Drawer Lateral de Chat Omnichannel Compartilhado (Seção 4) */}
      <OmnichannelChatDrawer
        target={chatTarget}
        readOnly={isReadOnly || !meta.canUseChatInteractive}
        quickTemplates={data.quick_templates}
        inboxHref={inboxHref}
        onClose={() => setChatTarget(null)}
        onMessageSent={() => void refreshNow()}
      />

      {/* Modal do Formulário de Confirmação de Reunião (Seção 5) */}
      {meetingModalOpen && (
        <MeetingConfirmForm
          workspaceId={workspaceId}
          initialBrands={data.brand_assignments.map((b) => b.brand_name)}
          onSuccess={() => void refreshNow()}
          onClose={() => setMeetingModalOpen(false)}
        />
      )}
    </div>
  );
}
