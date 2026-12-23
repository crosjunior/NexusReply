"use client";

import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, Pencil, Plus, Trash2, Users, Building2, X } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { MultiSelectMembersDropdown, type MemberOptionItem } from "@/components/ui/MultiSelectMembersDropdown";
import { CenteredModalPortal } from "@/components/layout/CenteredModalPortal";
import { Field } from "@/components/ui/Modal";
import { useConfirm } from "@/context/ConfirmContext";
import {
  deleteTeam,
  saveCompanyDepartmentRecordsAction,
  saveTeam,
  toggleTeamArchive,
  type DepartmentRecordInput,
} from "@/app/app/company/actions";

export type DepartmentLevel = "executivo" | "estrategico" | "tatico" | "operacional";

export interface DepartmentRecord {
  id: string;
  name: string;
  description: string;
  manager_user_id: string | null;
  level: DepartmentLevel;
  member_user_ids: string[];
  archived?: boolean;
}

export interface TeamAdminRow {
  id: string;
  name: string;
  kind: string;
  description: string | null;
  capacity: number;
  manager_user_id?: string | null;
  business_hours?: {
    member_user_ids?: string[];
    archived?: boolean;
  } | null;
}

export interface MemberAdminRow {
  user_id: string;
  email: string | null;
  display_name: string | null;
  job_title: string | null;
  access_profile: string;
  status: string;
  team_id: string | null;
  capacity: number;
}

const LEVEL_META: Record<DepartmentLevel, { label: string; badgeClass: string }> = {
  executivo: {
    label: "Executivo",
    badgeClass: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-800",
  },
  estrategico: {
    label: "Estratégico",
    badgeClass: "bg-brand-50 text-brand-700 border-brand-200 dark:bg-brand-500/15 dark:text-brand-300 dark:border-brand-800",
  },
  tatico: {
    label: "Tático",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-800",
  },
  operacional: {
    label: "Operacional",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-800",
  },
};

function memberLabel(m?: MemberAdminRow | null) {
  if (!m) return "—";
  return m.display_name || m.email || m.user_id.slice(0, 8);
}

export function DepartmentsAndTeamsTab({
  departments,
  onDepartmentsChange,
  teams,
  members,
  canManage,
  pending,
  run,
}: {
  departments: DepartmentRecord[];
  onDepartmentsChange: (next: DepartmentRecord[]) => void;
  teams: TeamAdminRow[];
  members: MemberAdminRow[];
  canManage: boolean;
  pending: boolean;
  run: (fn: () => Promise<{ ok: boolean; error?: string }>, okText: string) => void;
}) {
  const confirmDialog = useConfirm();
  const [showArchivedDepts, setShowArchivedDepts] = useState(false);
  const [showArchivedTeams, setShowArchivedTeams] = useState(false);

  // Departamento modal state
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [deptForm, setDeptForm] = useState<{
    id?: string;
    name: string;
    description: string;
    manager_user_id: string;
    level: DepartmentLevel;
    member_user_ids: string[];
    archived: boolean;
  }>({
    name: "",
    description: "",
    manager_user_id: "",
    level: "operacional",
    member_user_ids: [],
    archived: false,
  });

  // Equipe modal state
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [teamForm, setTeamForm] = useState<{
    id?: string;
    name: string;
    kind: string;
    description: string;
    capacity: number;
    manager_user_id: string;
    member_user_ids: string[];
    archived: boolean;
  }>({
    name: "",
    kind: "comercial",
    description: "",
    capacity: 5,
    manager_user_id: "",
    member_user_ids: [],
    archived: false,
  });

  const memberById = useMemo(() => {
    const map = new Map<string, MemberAdminRow>();
    for (const m of members) map.set(m.user_id, m);
    return map;
  }, [members]);

  // Map each member to their department names for context in Team multi-select
  const memberDeptNames = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const d of departments) {
      if (d.archived) continue;
      for (const uid of d.member_user_ids) {
        const list = map.get(uid) ?? [];
        list.push(d.name);
        map.set(uid, list);
      }
    }
    return map;
  }, [departments]);

  const memberOptionsForDept = useMemo<MemberOptionItem[]>(
    () =>
      members.map((m) => ({
        user_id: m.user_id,
        display_name: m.display_name,
        email: m.email,
        job_title: m.job_title,
      })),
    [members],
  );

  const memberOptionsForTeam = useMemo<MemberOptionItem[]>(
    () =>
      members.map((m) => {
        const depts = memberDeptNames.get(m.user_id);
        return {
          user_id: m.user_id,
          display_name: m.display_name,
          email: m.email,
          job_title: m.job_title,
          subtitle: depts?.length ? `Dept: ${depts.join(", ")}` : undefined,
        };
      }),
    [members, memberDeptNames],
  );

  const visibleDepartments = useMemo(
    () => (showArchivedDepts ? departments : departments.filter((d) => !d.archived)),
    [departments, showArchivedDepts],
  );

  const visibleTeams = useMemo(
    () => (showArchivedTeams ? teams : teams.filter((t) => !t.business_hours?.archived)),
    [teams, showArchivedTeams],
  );

  function openNewDepartment() {
    setDeptForm({
      name: "",
      description: "",
      manager_user_id: "",
      level: "operacional",
      member_user_ids: [],
      archived: false,
    });
    setDeptModalOpen(true);
  }

  function openEditDepartment(d: DepartmentRecord) {
    setDeptForm({
      id: d.id,
      name: d.name,
      description: d.description,
      manager_user_id: d.manager_user_id || "",
      level: d.level || "operacional",
      member_user_ids: d.member_user_ids || [],
      archived: Boolean(d.archived),
    });
    setDeptModalOpen(true);
  }

  function saveDepartment() {
    const cleanName = deptForm.name.trim();
    if (cleanName.length < 2) return;
    const isEdit = Boolean(deptForm.id);
    const updatedRecord: DepartmentRecord = {
      id: deptForm.id || `dept_${Date.now().toString(36)}`,
      name: cleanName,
      description: deptForm.description.trim(),
      manager_user_id: deptForm.manager_user_id || null,
      level: deptForm.level,
      member_user_ids: deptForm.member_user_ids,
      archived: deptForm.archived,
    };
    const next = isEdit
      ? departments.map((d) => (d.id === deptForm.id ? updatedRecord : d))
      : [...departments, updatedRecord];
    onDepartmentsChange(next);
    setDeptModalOpen(false);
    run(
      () => saveCompanyDepartmentRecordsAction(next as DepartmentRecordInput[]),
      isEdit ? "Departamento atualizado." : "Departamento cadastrado.",
    );
  }

  function toggleArchiveDepartment(d: DepartmentRecord) {
    const nextArchived = !d.archived;
    const next = departments.map((item) =>
      item.id === d.id ? { ...item, archived: nextArchived } : item,
    );
    onDepartmentsChange(next);
    run(
      () => saveCompanyDepartmentRecordsAction(next as DepartmentRecordInput[]),
      nextArchived ? "Departamento arquivado." : "Departamento reativado.",
    );
  }

  async function removeDepartment(d: DepartmentRecord) {
    const ok = await confirmDialog({
      title: "Excluir departamento",
      description: `Tem certeza que deseja excluir o departamento "${d.name}"?`,
      confirmLabel: "Excluir",
      danger: true,
    });
    if (!ok) return;
    const next = departments.filter((item) => item.id !== d.id);
    onDepartmentsChange(next);
    run(() => saveCompanyDepartmentRecordsAction(next as DepartmentRecordInput[]), "Departamento removido.");
  }

  function openNewTeam() {
    setTeamForm({
      name: "",
      kind: "comercial",
      description: "",
      capacity: 5,
      manager_user_id: "",
      member_user_ids: [],
      archived: false,
    });
    setTeamModalOpen(true);
  }

  function openEditTeam(t: TeamAdminRow) {
    const legacyMembers = members.filter((m) => m.team_id === t.id).map((m) => m.user_id);
    const savedMembers = Array.isArray(t.business_hours?.member_user_ids)
      ? t.business_hours!.member_user_ids!
      : legacyMembers;
    setTeamForm({
      id: t.id,
      name: t.name,
      kind: t.kind,
      description: t.description ?? "",
      capacity: t.capacity,
      manager_user_id: t.manager_user_id || "",
      member_user_ids: savedMembers,
      archived: Boolean(t.business_hours?.archived),
    });
    setTeamModalOpen(true);
  }

  function handleSaveTeam() {
    if (!teamForm.name.trim()) return;
    const wasEdit = Boolean(teamForm.id);
    run(async () => {
      const res = await saveTeam({
        id: teamForm.id,
        name: teamForm.name,
        kind: teamForm.kind,
        description: teamForm.description,
        capacity: teamForm.capacity,
        manager_user_id: teamForm.manager_user_id || null,
        member_user_ids: teamForm.member_user_ids,
        archived: teamForm.archived,
      });
      if (res.ok) setTeamModalOpen(false);
      return res;
    }, wasEdit ? "Equipe atualizada." : "Equipe criada.");
  }

  const departmentColumns: DataTableColumn<DepartmentRecord>[] = [
    {
      key: "name",
      header: "Departamento",
      sortable: true,
      sortValue: (d) => d.name,
      render: (d) => (
        <div className="min-w-[140px]">
          <div className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-white/90">
            <span>{d.name}</span>
            {d.archived && (
              <span className="rounded border border-gray-200 bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">
                Arquivado
              </span>
            )}
          </div>
          {d.description && (
            <div className="mt-0.5 line-clamp-1 text-[11px] text-gray-500 dark:text-gray-400">
              {d.description}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "level",
      header: "Nível",
      sortable: true,
      sortValue: (d) => d.level,
      render: (d) => {
        const meta = LEVEL_META[d.level] ?? LEVEL_META.operacional;
        return (
          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
            {meta.label}
          </span>
        );
      },
    },
    {
      key: "manager",
      header: "Gerente",
      sortable: true,
      sortValue: (d) => (d.manager_user_id ? memberLabel(memberById.get(d.manager_user_id)) : ""),
      render: (d) => (
        <span className="text-gray-700 dark:text-gray-300">
          {d.manager_user_id ? memberLabel(memberById.get(d.manager_user_id)) : "Não definido"}
        </span>
      ),
    },
    {
      key: "members",
      header: "Pessoas",
      sortable: true,
      sortValue: (d) => d.member_user_ids?.length ?? 0,
      align: "center",
      render: (d) => (
        <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700 dark:bg-white/10 dark:text-gray-200">
          {d.member_user_ids?.length ?? 0}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Ações",
      align: "center",
      headerClassName: "w-28",
      render: (d) =>
        canManage ? (
          <div className="flex items-center justify-center gap-1">
            <button
              type="button"
              title="Editar departamento"
              onClick={() => openEditDepartment(d)}
              className="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={d.archived ? "Reativar departamento" : "Arquivar departamento"}
              onClick={() => toggleArchiveDepartment(d)}
              className="rounded-lg p-1.5 text-gray-500 transition hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-500/15 dark:hover:text-amber-300"
            >
              {d.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              title="Excluir departamento"
              onClick={() => removeDepartment(d)}
              className="rounded-lg p-1.5 text-gray-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <span className="text-gray-300">—</span>
        ),
    },
  ];

  const teamColumns: DataTableColumn<TeamAdminRow>[] = [
    {
      key: "name",
      header: "Equipe",
      sortable: true,
      sortValue: (t) => t.name,
      render: (t) => (
        <div className="min-w-[140px]">
          <div className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-white/90">
            <span>{t.name}</span>
            {t.business_hours?.archived && (
              <span className="rounded border border-gray-200 bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500">
                Arquivada
              </span>
            )}
          </div>
          {t.description && (
            <div className="mt-0.5 line-clamp-1 text-[11px] text-gray-500 dark:text-gray-400">
              {t.description}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "manager",
      header: "Gerente",
      sortable: true,
      sortValue: (t) => (t.manager_user_id ? memberLabel(memberById.get(t.manager_user_id)) : ""),
      render: (t) => (
        <span className="text-gray-700 dark:text-gray-300">
          {t.manager_user_id ? memberLabel(memberById.get(t.manager_user_id)) : "Não definido"}
        </span>
      ),
    },
    {
      key: "members",
      header: "Profissionais",
      sortable: true,
      sortValue: (t) => {
        const saved = t.business_hours?.member_user_ids;
        return Array.isArray(saved) ? saved.length : members.filter((m) => m.team_id === t.id).length;
      },
      align: "center",
      render: (t) => {
        const saved = t.business_hours?.member_user_ids;
        const count = Array.isArray(saved) ? saved.length : members.filter((m) => m.team_id === t.id).length;
        return (
          <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
            {count}
          </span>
        );
      },
    },
    {
      key: "capacity",
      header: "Cap.",
      sortable: true,
      sortValue: (t) => t.capacity,
      align: "center",
      render: (t) => <span className="font-medium text-gray-600 dark:text-gray-300">{t.capacity}</span>,
    },
    {
      key: "actions",
      header: "Ações",
      align: "center",
      headerClassName: "w-28",
      render: (t) =>
        canManage ? (
          <div className="flex items-center justify-center gap-1">
            <button
              type="button"
              title="Editar equipe"
              onClick={() => openEditTeam(t)}
              className="rounded-lg p-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t.business_hours?.archived ? "Reativar equipe" : "Arquivar equipe"}
              onClick={() =>
                run(
                  () => toggleTeamArchive(t.id, !t.business_hours?.archived),
                  t.business_hours?.archived ? "Equipe reativada." : "Equipe arquivada.",
                )
              }
              className="rounded-lg p-1.5 text-gray-500 transition hover:bg-amber-50 hover:text-amber-700 dark:hover:bg-amber-500/15 dark:hover:text-amber-300"
            >
              {t.business_hours?.archived ? (
                <ArchiveRestore className="h-3.5 w-3.5" />
              ) : (
                <Archive className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              title="Excluir equipe"
              onClick={async () => {
                const ok = await confirmDialog({
                  title: "Excluir equipe",
                  description: `Tem certeza que deseja excluir a equipe "${t.name}"? Esta ação não pode ser desfeita.`,
                  confirmLabel: "Excluir equipe",
                  danger: true,
                });
                if (!ok) return;
                run(() => deleteTeam(t.id), "Equipe removida.");
              }}
              className="rounded-lg p-1.5 text-gray-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <span className="text-gray-300">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-6 xl:grid-cols-2">
        {/* Lado esquerdo: Departamentos */}
        <DataTable
          data={visibleDepartments}
          columns={departmentColumns}
          rowKey={(d) => d.id}
          compact
          defaultPageSize={10}
          defaultSortKey="name"
          headerTitle={`Departamentos (${visibleDepartments.length})`}
          headerSubtitle="Estrutura organizacional por nível e gerente. Também alimenta o campo Departamento do perfil."
          searchPlaceholder="Pesquisar departamento..."
          searchFilter={(d, q) => {
            const mgr = d.manager_user_id ? memberLabel(memberById.get(d.manager_user_id)) : "";
            const lvl = LEVEL_META[d.level]?.label ?? d.level;
            return `${d.name} ${d.description} ${mgr} ${lvl}`.toLowerCase().includes(q);
          }}
          toolbarExtra={
            <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-gray-500">
              <input
                type="checkbox"
                checked={showArchivedDepts}
                onChange={(e) => setShowArchivedDepts(e.target.checked)}
                className="accent-brand-500"
              />
              Arquivados
            </label>
          }
          headerActions={
            canManage ? (
              <button type="button" onClick={openNewDepartment} className="btn-primary text-xs">
                <Plus className="h-3.5 w-3.5" /> Novo Departamento
              </button>
            ) : undefined
          }
          emptyTitle="Nenhum departamento cadastrado"
          emptyDescription="Clique em 'Novo Departamento' para criar o primeiro departamento da empresa."
        />

        {/* Lado direito: Equipes */}
        <DataTable
          data={visibleTeams}
          columns={teamColumns}
          rowKey={(t) => t.id}
          compact
          defaultPageSize={10}
          defaultSortKey="name"
          headerTitle={`Equipes (${visibleTeams.length})`}
          headerSubtitle="Equipes formadas por profissionais de um ou vários departamentos."
          searchPlaceholder="Pesquisar equipe..."
          searchFilter={(t, q) => {
            const mgr = t.manager_user_id ? memberLabel(memberById.get(t.manager_user_id)) : "";
            return `${t.name} ${t.description ?? ""} ${t.kind} ${mgr}`.toLowerCase().includes(q);
          }}
          toolbarExtra={
            <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-gray-500">
              <input
                type="checkbox"
                checked={showArchivedTeams}
                onChange={(e) => setShowArchivedTeams(e.target.checked)}
                className="accent-brand-500"
              />
              Arquivadas
            </label>
          }
          headerActions={
            canManage ? (
              <button type="button" onClick={openNewTeam} className="btn-primary text-xs">
                <Plus className="h-3.5 w-3.5" /> Nova Equipe
              </button>
            ) : undefined
          }
          emptyTitle="Nenhuma equipe cadastrada"
          emptyDescription="Clique em 'Nova Equipe' para formar uma equipe multidisciplinar ou dedicada."
        />
      </div>

      {/* Modal Criar / Editar Departamento */}
      <CenteredModalPortal open={deptModalOpen} onClose={() => setDeptModalOpen(false)} maxWidthClass="max-w-lg">
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-6 py-4 dark:border-gray-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                {deptForm.id ? "Editar Departamento" : "Novo Departamento"}
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Defina nível hierárquico, gerente, descrição e os profissionais vinculados.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDeptModalOpen(false)}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome do departamento *">
              <input
                className="input text-xs"
                placeholder="Ex.: Comercial, Marketing, TI"
                value={deptForm.name}
                onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
              />
            </Field>
            <Field label="Nível do departamento *">
              <select
                className="input text-xs"
                value={deptForm.level}
                onChange={(e) => setDeptForm({ ...deptForm, level: e.target.value as DepartmentLevel })}
              >
                <option value="executivo">Executivo</option>
                <option value="estrategico">Estratégico</option>
                <option value="tatico">Tático</option>
                <option value="operacional">Operacional</option>
              </select>
            </Field>
          </div>

          <Field label="Gerente do departamento">
            <select
              className="input text-xs"
              value={deptForm.manager_user_id}
              onChange={(e) => setDeptForm({ ...deptForm, manager_user_id: e.target.value })}
            >
              <option value="">Selecione um gerente (opcional)</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {memberLabel(m)}{m.job_title ? ` — ${m.job_title}` : ""}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Descrição do departamento">
            <textarea
              rows={2}
              className="input text-xs"
              placeholder="Descreva as responsabilidades e escopo do departamento..."
              value={deptForm.description}
              onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
            />
          </Field>

          <Field label="Profissionais do departamento">
            <MultiSelectMembersDropdown
              options={memberOptionsForDept}
              selectedIds={deptForm.member_user_ids}
              onChange={(ids) => setDeptForm({ ...deptForm, member_user_ids: ids })}
              placeholder="Selecionar um ou mais profissionais..."
              searchPlaceholder="Pesquisar por nome, e-mail ou cargo..."
            />
          </Field>

          <div className="flex items-center justify-end gap-2 border-t border-gray-100 pt-4 dark:border-gray-800">
            <button type="button" onClick={() => setDeptModalOpen(false)} className="btn-secondary text-xs">
              Cancelar
            </button>
            <button
              type="button"
              disabled={pending || deptForm.name.trim().length < 2}
              onClick={saveDepartment}
              className="btn-primary text-xs"
            >
              {deptForm.id ? "Salvar alterações" : "Criar departamento"}
            </button>
          </div>
        </div>
      </CenteredModalPortal>

      {/* Modal Criar / Editar Equipe */}
      <CenteredModalPortal open={teamModalOpen} onClose={() => setTeamModalOpen(false)} maxWidthClass="max-w-lg">
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-6 py-4 dark:border-gray-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-400">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                {teamForm.id ? "Editar Equipe" : "Nova Equipe"}
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Reúna profissionais de um ou mais departamentos em uma mesma equipe.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTeamModalOpen(false)}
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Nome da equipe *" className="sm:col-span-2">
              <input
                className="input text-xs"
                placeholder="Ex.: Força-Tarefa Expansão"
                value={teamForm.name}
                onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })}
              />
            </Field>
            <Field label="Capacidade">
              <input
                type="number"
                min={1}
                className="input text-xs"
                value={teamForm.capacity}
                onChange={(e) => setTeamForm({ ...teamForm, capacity: Math.max(1, Number(e.target.value) || 5) })}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Gerente da equipe *">
              <select
                className="input text-xs"
                value={teamForm.manager_user_id}
                onChange={(e) => setTeamForm({ ...teamForm, manager_user_id: e.target.value })}
              >
                <option value="">Selecione um gerente</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {memberLabel(m)}{m.job_title ? ` — ${m.job_title}` : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Área / Tipo">
              <select
                className="input text-xs"
                value={teamForm.kind}
                onChange={(e) => setTeamForm({ ...teamForm, kind: e.target.value })}
              >
                <option value="comercial">Comercial</option>
                <option value="relacionamento">Relacionamento B2B</option>
                <option value="visitantes">Visitantes</option>
                <option value="operacional">Operacional</option>
                <option value="atendimento">Atendimento / Suporte</option>
                <option value="implantacao">Implantação / CS</option>
                <option value="financeiro">Financeiro</option>
              </select>
            </Field>
          </div>

          <Field label="Descrição">
            <textarea
              rows={2}
              className="input text-xs"
              placeholder="Descreva o objetivo e atuação desta equipe..."
              value={teamForm.description}
              onChange={(e) => setTeamForm({ ...teamForm, description: e.target.value })}
            />
          </Field>

          <Field label="Profissionais da equipe (pesquise e selecione um ou vários)">
            <MultiSelectMembersDropdown
              options={memberOptionsForTeam}
              selectedIds={teamForm.member_user_ids}
              onChange={(ids) => setTeamForm({ ...teamForm, member_user_ids: ids })}
              placeholder="Pesquisar e selecionar profissionais..."
              searchPlaceholder="Pesquisar por nome, e-mail, cargo ou departamento..."
            />
          </Field>

          <div className="flex items-center justify-end gap-2 border-t border-gray-100 pt-4 dark:border-gray-800">
            <button type="button" onClick={() => setTeamModalOpen(false)} className="btn-secondary text-xs">
              Cancelar
            </button>
            <button
              type="button"
              disabled={pending || !teamForm.name.trim()}
              onClick={handleSaveTeam}
              className="btn-primary text-xs"
            >
              {teamForm.id ? "Salvar alterações" : "Criar equipe"}
            </button>
          </div>
        </div>
      </CenteredModalPortal>
    </div>
  );
}
