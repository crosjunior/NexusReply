"use client";

import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, Mail, Pencil, UserPlus, X } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { CenteredModalPortal } from "@/components/layout/CenteredModalPortal";
import { Field } from "@/components/ui/Modal";
import { PROFILES, type AccessProfile } from "@/lib/crm/rbac";
import { useConfirm } from "@/context/ConfirmContext";
import type { MemberAdminRow, TeamAdminRow } from "@/components/company/DepartmentsAndTeamsTab";

function profileName(key: string) {
  return PROFILES.find((p) => p.key === key)?.name ?? key;
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  active: {
    label: "Ativo",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
  pending: {
    label: "Pendente",
    cls: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  },
  suspended: {
    label: "Arquivado",
    cls: "border-gray-200 bg-gray-100 text-gray-600 dark:border-gray-700 dark:bg-white/10 dark:text-gray-300",
  },
};

export function RbacMembersTable({
  members,
  teams,
  canEdit,
  isCompanyAdmin,
  pending,
  onAddMember,
  onSaveMember,
  onResendInvite,
}: {
  members: MemberAdminRow[];
  teams: TeamAdminRow[];
  canEdit: boolean;
  isCompanyAdmin: boolean;
  pending: boolean;
  onAddMember: () => void;
  onSaveMember: (patch: {
    targetUserId: string;
    access_profile: AccessProfile;
    status: string;
    team_id: string | null;
    display_name?: string;
    job_title?: string;
    capacity?: number;
  }) => void;
  onResendInvite: (member: MemberAdminRow) => void;
}) {
  const confirmDialog = useConfirm();
  const [showArchived, setShowArchived] = useState(true);
  const [editing, setEditing] = useState<MemberAdminRow | null>(null);
  const [editForm, setEditForm] = useState({
    display_name: "",
    job_title: "",
    access_profile: "analista" as AccessProfile,
    team_id: "",
    status: "active",
    capacity: 5,
  });

  const teamNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of teams) map.set(t.id, t.name);
    return map;
  }, [teams]);

  const visibleMembers = useMemo(
    () => (showArchived ? members : members.filter((m) => m.status !== "suspended")),
    [members, showArchived],
  );

  function openEdit(m: MemberAdminRow) {
    setEditing(m);
    setEditForm({
      display_name: m.display_name ?? "",
      job_title: m.job_title ?? "",
      access_profile: (m.access_profile as AccessProfile) || "analista",
      team_id: m.team_id ?? "",
      status: m.status || "active",
      capacity: m.capacity || 5,
    });
  }

  async function toggleArchive(m: MemberAdminRow) {
    const isArchived = m.status === "suspended";
    const ok = await confirmDialog({
      title: isArchived ? "Reativar profissional" : "Arquivar profissional",
      description: isArchived
        ? `Deseja reativar o acesso de "${m.display_name || m.email || m.user_id}"?`
        : `Deseja arquivar (suspender) o acesso de "${m.display_name || m.email || m.user_id}"?`,
      confirmLabel: isArchived ? "Reativar" : "Arquivar",
      danger: !isArchived,
    });
    if (!ok) return;
    onSaveMember({
      targetUserId: m.user_id,
      access_profile: (m.access_profile as AccessProfile) || "analista",
      status: isArchived ? "active" : "suspended",
      team_id: m.team_id,
      display_name: m.display_name ?? undefined,
      job_title: m.job_title ?? undefined,
      capacity: m.capacity,
    });
  }

  const columns: DataTableColumn<MemberAdminRow>[] = [
    {
      key: "name",
      header: "Profissional",
      sortable: true,
      sortValue: (m) => m.display_name || m.email || "",
      render: (m) => (
        <div className="min-w-[180px]">
          <div className="font-semibold text-gray-900 dark:text-white/90">
            {m.display_name || m.email || m.user_id.slice(0, 8)}
          </div>
          <div className="text-[11px] text-gray-500 dark:text-gray-400">
            {m.email || "Sem e-mail"}
          </div>
        </div>
      ),
    },
    {
      key: "job_title",
      header: "Cargo",
      sortable: true,
      sortValue: (m) => m.job_title || "",
      render: (m) => <span>{m.job_title || "—"}</span>,
    },
    {
      key: "access_profile",
      header: "Perfil de Acesso",
      sortable: true,
      sortValue: (m) => profileName(m.access_profile),
      render: (m) => (
        <span className="inline-flex rounded-md border border-brand-200 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700 dark:border-brand-800 dark:bg-brand-500/15 dark:text-brand-300">
          {profileName(m.access_profile)}
        </span>
      ),
    },
    {
      key: "team",
      header: "Equipe",
      sortable: true,
      sortValue: (m) => (m.team_id ? teamNameById.get(m.team_id) ?? "" : ""),
      render: (m) => (
        <span className="text-gray-700 dark:text-gray-300">
          {m.team_id ? teamNameById.get(m.team_id) ?? "—" : "Sem equipe"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      sortValue: (m) => m.status,
      align: "center",
      render: (m) => {
        const meta = STATUS_META[m.status] ?? {
          label: m.status,
          cls: "border-gray-200 bg-gray-50 text-gray-600",
        };
        return (
          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.cls}`}>
            {meta.label}
          </span>
        );
      },
    },
    {
      key: "actions",
      header: "Ações",
      align: "center",
      headerClassName: "w-32",
      render: (m) => (
        <div className="flex items-center justify-center gap-1">
          {isCompanyAdmin && m.status === "pending" && (
            <button
              type="button"
              disabled={pending}
              title="Reenviar e-mail de confirmação"
              onClick={() => onResendInvite(m)}
              className="rounded-lg p-1.5 text-sky-600 transition hover:bg-sky-50 dark:text-sky-400 dark:hover:bg-sky-500/15"
            >
              <Mail className="h-3.5 w-3.5" />
            </button>
          )}
          {canEdit && (
            <>
              <button
                type="button"
                disabled={pending}
                title="Editar profissional e permissões"
                onClick={() => openEdit(m)}
                className="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={pending}
                title={m.status === "suspended" ? "Reativar profissional" : "Arquivar profissional"}
                onClick={() => toggleArchive(m)}
                className="rounded-lg p-1.5 text-gray-500 transition hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-500/15 dark:hover:text-amber-300"
              >
                {m.status === "suspended" ? (
                  <ArchiveRestore className="h-3.5 w-3.5" />
                ) : (
                  <Archive className="h-3.5 w-3.5" />
                )}
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <DataTable
        data={visibleMembers}
        columns={columns}
        rowKey={(m) => m.user_id}
        defaultPageSize={10}
        defaultSortKey="name"
        headerTitle={`Pessoas e Perfis de Acesso (${visibleMembers.length})`}
        headerSubtitle="Perfis representam nível de permissão às informações da plataforma (não cargo). O sistema impede remover ou rebaixar o último Administrador ativo."
        searchPlaceholder="Pesquisar profissional..."
        searchFilter={(m, q) =>
          `${m.display_name ?? ""} ${m.email ?? ""} ${m.job_title ?? ""} ${profileName(m.access_profile)}`
            .toLowerCase()
            .includes(q)
        }
        toolbarExtra={
          <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-gray-500">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="accent-brand-500"
            />
            Mostrar arquivados
          </label>
        }
        headerActions={
          isCompanyAdmin ? (
            <button type="button" onClick={onAddMember} className="btn-primary text-xs">
              <UserPlus className="h-3.5 w-3.5" /> Cadastrar Profissional
            </button>
          ) : undefined
        }
        emptyTitle="Nenhum profissional encontrado"
        emptyDescription="Clique em 'Cadastrar Profissional' para adicionar um novo membro à empresa."
      />

      {/* Modal Editar Profissional */}
      <CenteredModalPortal open={Boolean(editing)} onClose={() => setEditing(null)} maxWidthClass="max-w-lg">
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-6 py-4 dark:border-gray-800">
          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">Editar Profissional & RBAC</h3>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              {editing?.email || editing?.display_name}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditing(null)}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome de exibição">
              <input
                className="input text-xs"
                value={editForm.display_name}
                onChange={(e) => setEditForm({ ...editForm, display_name: e.target.value })}
              />
            </Field>
            <Field label="Cargo">
              <input
                className="input text-xs"
                value={editForm.job_title}
                onChange={(e) => setEditForm({ ...editForm, job_title: e.target.value })}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Perfil de Acesso (RBAC)">
              <select
                className="input text-xs"
                value={editForm.access_profile}
                onChange={(e) => setEditForm({ ...editForm, access_profile: e.target.value as AccessProfile })}
              >
                {PROFILES.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Equipe principal">
              <select
                className="input text-xs"
                value={editForm.team_id}
                onChange={(e) => setEditForm({ ...editForm, team_id: e.target.value })}
              >
                <option value="">Sem equipe</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Status">
              <select
                className="input text-xs"
                value={editForm.status}
                onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
              >
                <option value="active">Ativo</option>
                <option value="pending">Pendente</option>
                <option value="suspended">Arquivado (Suspenso)</option>
              </select>
            </Field>
            <Field label="Capacidade simultânea">
              <input
                type="number"
                min={1}
                className="input text-xs"
                value={editForm.capacity}
                onChange={(e) => setEditForm({ ...editForm, capacity: Math.max(1, Number(e.target.value) || 5) })}
              />
            </Field>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-gray-100 pt-4 dark:border-gray-800">
            <button type="button" onClick={() => setEditing(null)} className="btn-secondary text-xs">
              Cancelar
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (!editing) return;
                onSaveMember({
                  targetUserId: editing.user_id,
                  access_profile: editForm.access_profile,
                  status: editForm.status,
                  team_id: editForm.team_id || null,
                  display_name: editForm.display_name,
                  job_title: editForm.job_title,
                  capacity: editForm.capacity,
                });
                setEditing(null);
              }}
              className="btn-primary text-xs"
            >
              Salvar alterações
            </button>
          </div>
        </div>
      </CenteredModalPortal>
    </>
  );
}
