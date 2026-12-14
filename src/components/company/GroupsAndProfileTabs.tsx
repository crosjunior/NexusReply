"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Building2,
  Check,
  Copy,
  ExternalLink,
  FolderKanban,
  MailPlus,
  Pencil,
  Plus,
  Power,
  Save,
  ShieldAlert,
  UserCheck,
  UserCircle,
  X,
  XCircle,
} from "lucide-react";
import { MfaSetupCard } from "@/components/company/MfaSetupCard";
import { UserCalendarConnectCard } from "@/components/company/UserCalendarConnectCard";
import {
  createCompanyWorkspaceAction,
  createWorkspaceGroupAction,
  inviteCompanyByCnpjAction,
  requestJoinGroupAction,
  respondGroupLinkAction,
  saveUserProfileAction,
  switchActiveCompanyAction,
  toggleCompanyActiveStatusAction,
  updateWorkspaceCompanySummaryAction,
  updateWorkspaceGroupAction,
} from "@/app/app/company/multi-company-actions";
import {
  accessLevelLabel,
  type AccessibleCompany,
  type CompanyAccessLevel,
  type GroupAccessMode,
  type GroupLinkStatus,
  type PendingGroupRequest,
  type UserProfileRecord,
  type WorkspaceGroupOverview,
  type WorkspaceGroupType,
} from "@/lib/company/rules";
import { Field } from "@/components/ui/Modal";

export interface CompanyGroupsData {
  groups: WorkspaceGroupOverview[];
  companyGroups: Array<{
    linkId: string;
    groupId: string;
    groupName: string;
    status: GroupLinkStatus;
    accessMode: GroupAccessMode;
  }>;
  pendingForCompany: PendingGroupRequest[];
  pendingForGroups: PendingGroupRequest[];
}

export function CompanySwitcherBanner({
  activeWorkspaceId,
  activeCompanyName,
  accessibleCompanies,
  companyAccessLevel,
  isReadOnlyGroupViewer,
  onFeedback,
}: {
  activeWorkspaceId: string;
  activeCompanyName: string;
  accessibleCompanies: AccessibleCompany[];
  companyAccessLevel: CompanyAccessLevel;
  isReadOnlyGroupViewer: boolean;
  onFeedback: (msg: { ok: boolean; text: string } | null) => void;
}) {
  const router = useRouter();
  const [switching, startSwitch] = useTransition();

  function handleSelect(nextId: string) {
    if (!nextId || nextId === activeWorkspaceId) return;
    onFeedback(null);
    startSwitch(async () => {
      const res = await switchActiveCompanyAction(nextId);
      if (!res.ok) {
        onFeedback({ ok: false, text: res.error });
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-center justify-between gap-3 border-brand-200/80 bg-brand-50/30 p-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Empresa selecionada
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  isReadOnlyGroupViewer
                    ? "bg-amber-100 text-amber-800"
                    : "bg-emerald-100 text-emerald-800"
                }`}
              >
                {accessLevelLabel(companyAccessLevel)}
              </span>
            </div>
            <p className="truncate text-sm font-bold text-zinc-900">{activeCompanyName}</p>
          </div>
        </div>

        {accessibleCompanies.length > 1 && (
          <div className="flex items-center gap-2">
            <label htmlFor="company-admin-selector" className="text-xs font-medium text-zinc-600">
              Alternar empresa do grupo:
            </label>
            <select
              id="company-admin-selector"
              disabled={switching}
              value={activeWorkspaceId}
              onChange={(e) => handleSelect(e.target.value)}
              className="input min-w-56 text-xs font-medium bg-white"
            >
              {accessibleCompanies.map((c) => (
                <option key={c.workspaceId} value={c.workspaceId}>
                  {(c.tradeName || c.name)} — {accessLevelLabel(c.accessLevel)}
                  {c.groupNames.length > 0 ? ` (${c.groupNames[0]})` : ""}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {isReadOnlyGroupViewer && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div>
            <span className="font-bold">Visualização de Grupo em modo somente leitura:</span> você pode consultar todas as empresas vinculadas ao seu Workspace (Grupo), mas apenas os administradores cadastrados nesta empresa podem editar informações, marca, equipes ou usuários.
          </div>
        </div>
      )}
    </div>
  );
}

export function UserProfileTab({
  profile,
  onFeedback,
  autoHighlightMfa = false,
}: {
  profile: UserProfileRecord;
  onFeedback: (msg: { ok: boolean; text: string } | null) => void;
  autoHighlightMfa?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [form, setForm] = useState({
    full_name: profile.full_name || "",
    email: profile.email || "",
    company_name: profile.company_name || "",
    job_title: profile.job_title || "",
    department: profile.department || "",
    phone: profile.phone || "",
    avatar_url: profile.avatar_url || "",
    bio: profile.bio || "",
  });

  function handleSave() {
    onFeedback(null);
    start(async () => {
      const res = await saveUserProfileAction(form);
      if (!res.ok) {
        onFeedback({ ok: false, text: res.error });
        return;
      }
      onFeedback({ ok: true, text: "Seu perfil de usuário foi atualizado." });
      router.refresh();
    });
  }

  return (
    <div className="card space-y-5 p-6">
      <div className="flex flex-wrap items-center gap-4 border-b border-zinc-100 pb-4">
        {form.avatar_url ? (
          <img
            src={form.avatar_url}
            alt={form.full_name}
            className="h-14 w-14 rounded-full border border-zinc-200 object-cover"
          />
        ) : (
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-700">
            <UserCircle className="h-8 w-8" />
          </div>
        )}
        <div>
          <h2 className="text-base font-bold text-zinc-900">Cadastro Completo do Usuário</h2>
          <p className="text-xs text-zinc-500">
            Estes dados identificam você em todas as empresas e grupos que você administra.
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome completo *">
          <input
            className="input w-full"
            value={form.full_name}
            onChange={(e) => setForm({ ...form, full_name: e.target.value })}
          />
        </Field>
        <Field label="E-mail *">
          <input
            type="email"
            className="input w-full"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </Field>
        <Field label="Empresa principal">
          <input
            className="input w-full"
            placeholder="Ex.: Grupo Mendes"
            value={form.company_name}
            onChange={(e) => setForm({ ...form, company_name: e.target.value })}
          />
        </Field>
        <Field label="Telefone / WhatsApp">
          <input
            className="input w-full"
            placeholder="(13) 99999-9999"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </Field>
        <Field label="Cargo">
          <input
            className="input w-full"
            placeholder="Ex.: Diretor Comercial"
            value={form.job_title}
            onChange={(e) => setForm({ ...form, job_title: e.target.value })}
          />
        </Field>
        <Field label="Departamento">
          <input
            className="input w-full"
            placeholder="Ex.: Expansão & Varejo"
            value={form.department}
            onChange={(e) => setForm({ ...form, department: e.target.value })}
          />
        </Field>
        <Field label="URL da foto (avatar)">
          <input
            className="input w-full"
            placeholder="https://..."
            value={form.avatar_url}
            onChange={(e) => setForm({ ...form, avatar_url: e.target.value })}
          />
        </Field>
        <Field label="Mini bio / observações">
          <textarea
            rows={2}
            className="input w-full"
            placeholder="Breve descrição da atuação e responsabilidades"
            value={form.bio}
            onChange={(e) => setForm({ ...form, bio: e.target.value })}
          />
        </Field>
      </div>

      <button type="button" disabled={pending} onClick={handleSave} className="btn-primary text-xs">
        <Save className="h-3.5 w-3.5" /> Salvar Perfil do Usuário
      </button>

      <MfaSetupCard autoHighlight={autoHighlightMfa} />
      <UserCalendarConnectCard />
    </div>
  );
}

export function CompanyGroupsTab({
  activeWorkspaceId,
  activeCompanyName,
  isCompanyAdmin,
  groupsData,
  onFeedback,
}: {
  activeWorkspaceId: string;
  activeCompanyName: string;
  isCompanyAdmin: boolean;
  groupsData: CompanyGroupsData;
  onFeedback: (msg: { ok: boolean; text: string } | null) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  // Controle de abertura dos formulários de cadastro (ocultos por padrão)
  const [showNewCompanyForm, setShowNewCompanyForm] = useState(false);
  const [showNewGroupForm, setShowNewGroupForm] = useState(false);

  // Nova empresa
  const [newComp, setNewComp] = useState({
    name: "",
    trade_name: "",
    legal_name: "",
    cnpj: "",
    segment: "",
    phone: "",
    contact_email: "",
    website: "",
    groupId: groupsData.groups[0]?.id || "",
  });

  // Novo grupo (workspace)
  const emptyGroupForm = {
    name: "",
    description: "",
    group_type: "empresa_grupo" as WorkspaceGroupType,
    legal_name: "",
    cnpj: "",
    segment: "",
    website: "",
    phone: "",
    contact_email: "",
    address: "",
  };
  const [newGroup, setNewGroup] = useState(emptyGroupForm);
  const [showNewGroupDetails, setShowNewGroupDetails] = useState(false);

  // Edição inline de grupo existente
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGroupForm, setEditGroupForm] = useState(emptyGroupForm);

  // Edição inline de empresa vinculada ao workspace
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);
  const [editCompanyForm, setEditCompanyForm] = useState({
    trade_name: "",
    legal_name: "",
    cnpj: "",
    segment: "",
    website: "",
  });

  function startEditingCompany(c: WorkspaceGroupOverview["companies"][number]) {
    setEditingCompanyId(c.workspaceId);
    setEditCompanyForm({
      trade_name: c.tradeName || c.name || "",
      legal_name: c.legalName || "",
      cnpj: c.cnpj || "",
      segment: c.segment || "",
      website: c.website || "",
    });
  }

  function startEditingGroup(g: WorkspaceGroupOverview) {
    setEditingGroupId(g.id);
    setEditGroupForm({
      name: g.name,
      description: g.description || "",
      group_type: g.groupType,
      legal_name: g.legalName || "",
      cnpj: g.cnpj || "",
      segment: g.segment || "",
      website: g.website || "",
      phone: g.phone || "",
      contact_email: g.contactEmail || "",
      address: g.address || "",
    });
  }

  // Convidar empresa por CNPJ + e-mail do admin
  const [invite, setInvite] = useState({
    groupId: groupsData.groups[0]?.id || "",
    cnpj: "",
    adminEmail: "",
  });

  // Solicitar entrada da empresa atual em um grupo
  const [joinGroupId, setJoinGroupId] = useState("");

  // Escolha de acesso ao aceitar convite recebido
  const [acceptModes, setAcceptModes] = useState<Record<string, GroupAccessMode>>({});

  function runAction(
    fn: () => Promise<{ ok: boolean; error?: string; message?: string }>,
    defaultOkText: string,
    onDone?: () => void,
  ) {
    onFeedback(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) {
        onFeedback({ ok: false, text: res.error || "Não foi possível concluir a operação." });
        return;
      }
      onDone?.();
      onFeedback({ ok: true, text: res.message || defaultOkText });
      router.refresh();
    });
  }

  function copyId(val: string) {
    navigator.clipboard?.writeText(val).catch(() => {});
    onFeedback({ ok: true, text: "ID do Workspace (Grupo) copiado para a área de transferência." });
  }

  return (
    <div className="space-y-6">
      {/* Convites / Solicitações Pendentes */}
      {(groupsData.pendingForCompany.length > 0 || groupsData.pendingForGroups.length > 0) && (
        <div className="card space-y-4 border-amber-200 bg-amber-50/40 p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
            <UserCheck className="h-4 w-4 text-amber-600" />
            Solicitações Pendentes de Aprovação
          </h3>

          {groupsData.pendingForCompany.map((req) => {
            const mode = acceptModes[req.linkId] ?? "read_only";
            return (
              <div key={req.linkId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 text-xs">
                <div>
                  <p className="font-bold text-zinc-900">
                    Convite para integrar o Workspace (Grupo) &ldquo;{req.groupName}&rdquo;
                  </p>
                  <p className="text-zinc-500">
                    Enviado por {req.requestedByEmail || "administrador do grupo"} para {req.companyName}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Nível de acesso do grupo"
                    className="input text-xs"
                    value={mode}
                    onChange={(e) => setAcceptModes({ ...acceptModes, [req.linkId]: e.target.value as GroupAccessMode })}
                  >
                    <option value="read_only">Somente leitura (padrão seguro)</option>
                    <option value="full_admin">Gestão completa (permitir editar)</option>
                  </select>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      runAction(
                        () => respondGroupLinkAction({ linkId: req.linkId, decision: "accept", accessMode: mode }),
                        `Empresa vinculada ao grupo "${req.groupName}".`,
                      )
                    }
                    className="btn-primary text-xs"
                  >
                    <Check className="h-3.5 w-3.5" /> Aceitar
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      runAction(
                        () => respondGroupLinkAction({ linkId: req.linkId, decision: "reject" }),
                        "Convite recusado.",
                      )
                    }
                    className="btn-secondary text-xs text-red-600"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Recusar
                  </button>
                </div>
              </div>
            );
          })}

          {groupsData.pendingForGroups.map((req) => (
            <div key={req.linkId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 text-xs">
              <div>
                <p className="font-bold text-zinc-900">
                  {req.companyName} solicitou entrada no Grupo &ldquo;{req.groupName}&rdquo;
                </p>
                <p className="text-zinc-500">
                  Solicitado por {req.requestedByEmail || "admin da empresa"} {req.companyCnpj ? `· CNPJ ${req.companyCnpj}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    runAction(
                      () => respondGroupLinkAction({ linkId: req.linkId, decision: "accept", accessMode: "read_only" }),
                      `Solicitação de ${req.companyName} aceita em modo leitura.`,
                    )
                  }
                  className="btn-primary text-xs"
                >
                  <Check className="h-3.5 w-3.5" /> Aceitar (Leitura)
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    runAction(
                      () => respondGroupLinkAction({ linkId: req.linkId, decision: "reject" }),
                      "Solicitação recusada.",
                    )
                  }
                  className="btn-secondary text-xs text-red-600"
                >
                  <XCircle className="h-3.5 w-3.5" /> Recusar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Cabeçalho e botões de ação (Nova Empresa / Novo Workspace) */}
      <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-zinc-900">
            <FolderKanban className="h-4 w-4 text-brand-600" />
            Workspaces & Empresas Vinculadas
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            Visualize e edite os dados do seu Workspace (Grupo) e das empresas que fazem parte dele.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/app/workspaces"
            className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-brand-50/70 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100/70"
          >
            Visão consolidada →
          </Link>
          <button
            type="button"
            onClick={() => setShowNewCompanyForm((v) => !v)}
            className={showNewCompanyForm ? "btn-secondary text-xs" : "btn-primary text-xs"}
          >
            {showNewCompanyForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            Nova Empresa
          </button>
          {isCompanyAdmin && (
            <button
              type="button"
              onClick={() => setShowNewGroupForm((v) => !v)}
              className="btn-secondary text-xs"
            >
              {showNewGroupForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              Novo Workspace
            </button>
          )}
        </div>
      </div>

      {/* Formulário sob demanda: Cadastrar Nova Empresa */}
      {showNewCompanyForm && (
        <div className="card space-y-4 border-brand-200 p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <Building2 className="h-4 w-4 text-brand-600" />
                Cadastrar Nova Empresa
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                Você se torna automaticamente Administrador desta nova empresa. Se escolher um Workspace (Grupo), ela já entra vinculada.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewCompanyForm(false)}
              className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              aria-label="Fechar formulário de nova empresa"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome Fantasia *">
              <input
                className="input w-full"
                placeholder="Ex.: Shopping Villamar"
                value={newComp.trade_name}
                onChange={(e) => setNewComp({ ...newComp, trade_name: e.target.value, name: e.target.value })}
              />
            </Field>
            <Field label="Razão Social">
              <input
                className="input w-full"
                value={newComp.legal_name}
                onChange={(e) => setNewComp({ ...newComp, legal_name: e.target.value })}
              />
            </Field>
            <Field label="CNPJ">
              <input
                className="input w-full"
                placeholder="00.000.000/0001-00"
                value={newComp.cnpj}
                onChange={(e) => setNewComp({ ...newComp, cnpj: e.target.value })}
              />
            </Field>
            <Field label="Segmento">
              <input
                className="input w-full"
                placeholder="Ex.: Shopping Center"
                value={newComp.segment}
                onChange={(e) => setNewComp({ ...newComp, segment: e.target.value })}
              />
            </Field>
            <Field label="E-mail institucional">
              <input
                className="input w-full"
                value={newComp.contact_email}
                onChange={(e) => setNewComp({ ...newComp, contact_email: e.target.value })}
              />
            </Field>
            <Field label="Telefone">
              <input
                className="input w-full"
                value={newComp.phone}
                onChange={(e) => setNewComp({ ...newComp, phone: e.target.value })}
              />
            </Field>
          </div>
          {groupsData.groups.length > 0 && (
            <Field label="Vincular automaticamente ao Workspace (Grupo)">
              <select
                className="input w-full text-xs"
                value={newComp.groupId}
                onChange={(e) => setNewComp({ ...newComp, groupId: e.target.value })}
              >
                <option value="">Empresa independente (sem grupo por enquanto)</option>
                {groupsData.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pending || !(newComp.trade_name || newComp.name).trim()}
              onClick={() =>
                runAction(
                  () => createCompanyWorkspaceAction(newComp),
                  "Nova empresa cadastrada e ativada com sucesso!",
                  () => {
                    setNewComp({
                      name: "",
                      trade_name: "",
                      legal_name: "",
                      cnpj: "",
                      segment: "",
                      phone: "",
                      contact_email: "",
                      website: "",
                      groupId: groupsData.groups[0]?.id || "",
                    });
                    setShowNewCompanyForm(false);
                  },
                )
              }
              className="btn-primary text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Cadastrar Empresa e Assumir Admin
            </button>
            <button type="button" onClick={() => setShowNewCompanyForm(false)} className="btn-secondary text-xs">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Formulário sob demanda: Criar Novo Workspace */}
      {isCompanyAdmin && showNewGroupForm && (
        <div className="card space-y-3 border-brand-200 p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <FolderKanban className="h-4 w-4 text-brand-600" />
                Criar Novo Workspace (Grupo de Empresas)
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                Crie um grupo para consolidar a visão de várias empresas. Você vira Admin do Workspace mantendo isolamento de edição nas empresas externas.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewGroupForm(false)}
              className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              aria-label="Fechar formulário de novo workspace"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 items-end">
            <Field label="Nome do Grupo / Workspace *">
              <input
                className="input w-full"
                placeholder="Ex.: Grupo Mendes"
                value={newGroup.name}
                onChange={(e) => setNewGroup({ ...newGroup, name: e.target.value })}
              />
            </Field>
            <Field label="Perfil do Workspace">
              <select
                className="input w-full text-xs"
                value={newGroup.group_type}
                onChange={(e) =>
                  setNewGroup({ ...newGroup, group_type: e.target.value as WorkspaceGroupType })
                }
              >
                <option value="empresa_grupo">Empresa / Grupo Empresarial (Holding)</option>
                <option value="integrador">Integrador (Multi-empresas)</option>
              </select>
            </Field>
          </div>

          <div className="grid gap-2 sm:grid-cols-[1fr_auto] items-end">
            <Field label="Descrição">
              <input
                className="input w-full"
                placeholder="Resumo das operações ou propósito integrador"
                value={newGroup.description}
                onChange={(e) => setNewGroup({ ...newGroup, description: e.target.value })}
              />
            </Field>
            <button
              type="button"
              onClick={() => setShowNewGroupDetails((v) => !v)}
              className="btn-secondary h-10 text-xs"
            >
              {showNewGroupDetails ? "Ocultar dados completos" : "Dados institucionais"}
            </button>
          </div>

          {showNewGroupDetails && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Razão Social">
                <input
                  className="input w-full"
                  placeholder="Ex.: GMendes Participações Ltda."
                  value={newGroup.legal_name}
                  onChange={(e) => setNewGroup({ ...newGroup, legal_name: e.target.value })}
                />
              </Field>
              <Field label="CNPJ">
                <input
                  className="input w-full"
                  placeholder="00.000.000/0001-00"
                  value={newGroup.cnpj}
                  onChange={(e) => setNewGroup({ ...newGroup, cnpj: e.target.value })}
                />
              </Field>
              <Field label="Segmento / Setores">
                <input
                  className="input w-full"
                  placeholder="Malls, Incorporações, Serviços..."
                  value={newGroup.segment}
                  onChange={(e) => setNewGroup({ ...newGroup, segment: e.target.value })}
                />
              </Field>
              <Field label="Site Oficial">
                <input
                  className="input w-full"
                  placeholder="https://..."
                  value={newGroup.website}
                  onChange={(e) => setNewGroup({ ...newGroup, website: e.target.value })}
                />
              </Field>
              <Field label="Telefone">
                <input
                  className="input w-full"
                  placeholder="(13) 3228-7500"
                  value={newGroup.phone}
                  onChange={(e) => setNewGroup({ ...newGroup, phone: e.target.value })}
                />
              </Field>
              <Field label="E-mail de contato">
                <input
                  className="input w-full"
                  placeholder="contato@grupo.com.br"
                  value={newGroup.contact_email}
                  onChange={(e) => setNewGroup({ ...newGroup, contact_email: e.target.value })}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Endereço sede">
                  <input
                    className="input w-full"
                    placeholder="Rua / Av., número, cidade - UF"
                    value={newGroup.address}
                    onChange={(e) => setNewGroup({ ...newGroup, address: e.target.value })}
                  />
                </Field>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pending || !newGroup.name.trim()}
              onClick={() =>
                runAction(
                  () => createWorkspaceGroupAction(newGroup),
                  "Workspace (Grupo) criado!",
                  () => {
                    setNewGroup(emptyGroupForm);
                    setShowNewGroupDetails(false);
                    setShowNewGroupForm(false);
                  },
                )
              }
              className="btn-primary h-9 text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Criar Workspace (Grupo)
            </button>
            <button type="button" onClick={() => setShowNewGroupForm(false)} className="btn-secondary h-9 text-xs">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Lista de Workspaces e suas Empresas */}
      <div className="space-y-6">
        <div className="card space-y-4 p-5">
          {groupsData.groups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50/70 p-6 text-center text-xs text-zinc-500">
              Nenhum Workspace (Grupo) cadastrado ainda. Clique em <strong>Novo Workspace</strong> ou <strong>Nova Empresa</strong> acima para começar.
            </div>
          ) : (
            <div className="space-y-4">
              {groupsData.groups.map((g) => {
                const isEditing = editingGroupId === g.id;
                return (
                  <div key={g.id} className="rounded-xl border border-zinc-200 p-4 text-xs space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-bold text-zinc-900 text-sm">{g.name}</p>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                g.groupType === "integrador"
                                  ? "bg-slate-100 text-slate-700"
                                  : "bg-indigo-50 text-indigo-700"
                              }`}
                            >
                              {g.groupType === "integrador" ? "Integrador" : "Empresa / Grupo"}
                            </span>
                          </div>
                          {g.description && <p className="text-zinc-500">{g.description}</p>}
                          {(g.legalName || g.cnpj || g.segment || g.address || g.website || g.phone || g.contactEmail) && (
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5 text-[11px] text-zinc-500">
                              {g.legalName && <span>{g.legalName}</span>}
                              {g.cnpj && <span>CNPJ {g.cnpj}</span>}
                              {g.segment && <span>· {g.segment}</span>}
                              {g.phone && <span>· {g.phone}</span>}
                              {g.contactEmail && <span>· {g.contactEmail}</span>}
                              {g.address && <span className="w-full text-zinc-400">{g.address}</span>}
                              {g.website && (
                                <a
                                  href={g.website}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-brand-700 hover:underline"
                                >
                                  {g.website} <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => (isEditing ? setEditingGroupId(null) : startEditingGroup(g))}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-[11px] text-zinc-700 hover:bg-zinc-50"
                          >
                            {isEditing ? <X className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                            {isEditing ? "Fechar" : "Editar"}
                          </button>
                          <button
                            type="button"
                            onClick={() => copyId(g.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-[11px] font-mono text-zinc-600 hover:bg-zinc-50"
                            title="Copiar ID do Grupo para outras empresas solicitarem entrada"
                          >
                            <Copy className="h-3 w-3" /> ID: {g.id.slice(0, 8)}…
                          </button>
                        </div>
                      </div>

                      {isEditing && (
                        <div className="space-y-3 rounded-lg border border-indigo-100 bg-indigo-50/30 p-3">
                          <div className="grid gap-2 sm:grid-cols-2">
                            <Field label="Nome do Grupo *">
                              <input
                                className="input w-full"
                                value={editGroupForm.name}
                                onChange={(e) => setEditGroupForm({ ...editGroupForm, name: e.target.value })}
                              />
                            </Field>
                            <Field label="Tipo do Workspace">
                              <select
                                className="input w-full text-xs"
                                value={editGroupForm.group_type}
                                onChange={(e) =>
                                  setEditGroupForm({
                                    ...editGroupForm,
                                    group_type: e.target.value as WorkspaceGroupType,
                                  })
                                }
                              >
                                <option value="empresa_grupo">Empresa / Grupo Empresarial</option>
                                <option value="integrador">Integrador (Multi-empresas)</option>
                              </select>
                            </Field>
                            <Field label="Razão Social">
                              <input
                                className="input w-full"
                                value={editGroupForm.legal_name}
                                onChange={(e) => setEditGroupForm({ ...editGroupForm, legal_name: e.target.value })}
                              />
                            </Field>
                            <Field label="CNPJ">
                              <input
                                className="input w-full"
                                value={editGroupForm.cnpj}
                                onChange={(e) => setEditGroupForm({ ...editGroupForm, cnpj: e.target.value })}
                              />
                            </Field>
                            <Field label="Segmento">
                              <input
                                className="input w-full"
                                value={editGroupForm.segment}
                                onChange={(e) => setEditGroupForm({ ...editGroupForm, segment: e.target.value })}
                              />
                            </Field>
                            <Field label="Site Oficial">
                              <input
                                className="input w-full"
                                value={editGroupForm.website}
                                onChange={(e) => setEditGroupForm({ ...editGroupForm, website: e.target.value })}
                              />
                            </Field>
                            <Field label="Telefone">
                              <input
                                className="input w-full"
                                value={editGroupForm.phone}
                                onChange={(e) => setEditGroupForm({ ...editGroupForm, phone: e.target.value })}
                              />
                            </Field>
                            <Field label="E-mail">
                              <input
                                className="input w-full"
                                value={editGroupForm.contact_email}
                                onChange={(e) => setEditGroupForm({ ...editGroupForm, contact_email: e.target.value })}
                              />
                            </Field>
                            <div className="sm:col-span-2">
                              <Field label="Endereço">
                                <input
                                  className="input w-full"
                                  value={editGroupForm.address}
                                  onChange={(e) => setEditGroupForm({ ...editGroupForm, address: e.target.value })}
                                />
                              </Field>
                            </div>
                            <div className="sm:col-span-2">
                              <Field label="Descrição">
                                <textarea
                                  rows={2}
                                  className="input w-full"
                                  value={editGroupForm.description}
                                  onChange={(e) => setEditGroupForm({ ...editGroupForm, description: e.target.value })}
                                />
                              </Field>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={pending || !editGroupForm.name.trim()}
                              onClick={() =>
                                runAction(
                                  () => updateWorkspaceGroupAction({ groupId: g.id, ...editGroupForm }),
                                  "Dados do Workspace (Grupo) salvos!",
                                  () => setEditingGroupId(null),
                                )
                              }
                              className="btn-primary text-xs"
                            >
                              <Save className="h-3.5 w-3.5" /> Salvar alterações
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingGroupId(null)}
                              className="btn-secondary text-xs"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="space-y-2 pt-2 border-t border-zinc-100">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                          Empresas do Workspace ({g.companies.length})
                        </p>
                        {g.companies.map((c) => {
                          const isEditingComp = editingCompanyId === c.workspaceId;
                          const canEditComp = isCompanyAdmin || c.accessMode === "full_admin";
                          return (
                            <div
                              key={c.linkId}
                              className={`rounded-lg border border-zinc-200/70 px-3 py-2.5 space-y-2 ${
                                c.isActive ? "bg-zinc-50/80" : "bg-zinc-100/80 opacity-85"
                              }`}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-zinc-900">{c.tradeName || c.name}</span>
                                    {c.cnpj && <span className="text-zinc-500">CNPJ {c.cnpj}</span>}
                                  </div>
                                  {(c.legalName || c.segment || c.website) && (
                                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-zinc-500">
                                      {c.legalName && <span>{c.legalName}</span>}
                                      {c.segment && <span>· {c.segment}</span>}
                                      {c.website && (
                                        <a
                                          href={c.website}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-1 text-brand-700 hover:underline"
                                        >
                                          {c.website} <ExternalLink className="h-3 w-3" />
                                        </a>
                                      )}
                                    </div>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      c.isActive
                                        ? "bg-emerald-100 text-emerald-800"
                                        : "bg-zinc-200 text-zinc-700"
                                    }`}
                                  >
                                    {c.isActive ? "Ativa" : "Desativada (oculta na app)"}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                      c.status === "accepted"
                                        ? "bg-blue-50 text-blue-700"
                                        : c.status === "pending"
                                          ? "bg-amber-100 text-amber-800"
                                          : "bg-zinc-200 text-zinc-600"
                                    }`}
                                  >
                                    {c.status === "accepted"
                                      ? c.accessMode === "full_admin"
                                        ? "Gestão completa"
                                        : "Somente leitura"
                                      : c.status === "pending"
                                        ? "Pendente"
                                        : c.status}
                                  </span>
                                  {canEditComp && (
                                    <button
                                      type="button"
                                      onClick={() => (isEditingComp ? setEditingCompanyId(null) : startEditingCompany(c))}
                                      className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-0.5 text-[11px] text-zinc-700 hover:bg-zinc-50"
                                    >
                                      {isEditingComp ? <X className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                                      {isEditingComp ? "Fechar" : "Editar"}
                                    </button>
                                  )}
                                  {c.isActive && c.status === "accepted" && c.workspaceId !== activeWorkspaceId && (
                                    <button
                                      type="button"
                                      disabled={pending}
                                      onClick={() =>
                                        runAction(
                                          () => switchActiveCompanyAction(c.workspaceId),
                                          `Alternado para "${c.tradeName || c.name}".`,
                                        )
                                      }
                                      className="text-[11px] font-medium text-brand-700 hover:underline"
                                    >
                                      Acessar
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={pending}
                                    onClick={() =>
                                      runAction(
                                        () =>
                                          toggleCompanyActiveStatusAction({
                                            workspaceId: c.workspaceId,
                                            isActive: !c.isActive,
                                          }),
                                        c.isActive
                                          ? `"${c.tradeName || c.name}" desativada e oculta do restante da aplicação.`
                                          : `"${c.tradeName || c.name}" ativada e visível na aplicação!`,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-700 hover:underline"
                                    title={
                                      c.isActive
                                        ? "Ocultar empresa fora da administração do Workspace"
                                        : "Reativar empresa para aparecer na aplicação"
                                    }
                                  >
                                    <Power className="h-3 w-3" />
                                    {c.isActive ? "Desativar" : "Ativar"}
                                  </button>
                                  {c.workspaceId !== activeWorkspaceId && (c.status === "accepted" || c.status === "pending") && (
                                    <button
                                      type="button"
                                      disabled={pending}
                                      onClick={() =>
                                        runAction(
                                          () => respondGroupLinkAction({ linkId: c.linkId, decision: "revoke" }),
                                          "Vínculo removido.",
                                        )
                                      }
                                      className="text-[11px] font-medium text-red-600 hover:underline"
                                    >
                                      Desvincular
                                    </button>
                                  )}
                                </div>
                              </div>

                              {isEditingComp && (
                                <div className="space-y-2.5 rounded-lg border border-brand-200 bg-white p-3">
                                  <div className="grid gap-2 sm:grid-cols-2">
                                    <Field label="Nome Fantasia *">
                                      <input
                                        className="input w-full"
                                        value={editCompanyForm.trade_name}
                                        onChange={(e) => setEditCompanyForm({ ...editCompanyForm, trade_name: e.target.value })}
                                      />
                                    </Field>
                                    <Field label="Razão Social">
                                      <input
                                        className="input w-full"
                                        value={editCompanyForm.legal_name}
                                        onChange={(e) => setEditCompanyForm({ ...editCompanyForm, legal_name: e.target.value })}
                                      />
                                    </Field>
                                    <Field label="CNPJ">
                                      <input
                                        className="input w-full"
                                        value={editCompanyForm.cnpj}
                                        onChange={(e) => setEditCompanyForm({ ...editCompanyForm, cnpj: e.target.value })}
                                      />
                                    </Field>
                                    <Field label="Segmento">
                                      <input
                                        className="input w-full"
                                        value={editCompanyForm.segment}
                                        onChange={(e) => setEditCompanyForm({ ...editCompanyForm, segment: e.target.value })}
                                      />
                                    </Field>
                                    <div className="sm:col-span-2">
                                      <Field label="Site Oficial">
                                        <input
                                          className="input w-full"
                                          value={editCompanyForm.website}
                                          onChange={(e) => setEditCompanyForm({ ...editCompanyForm, website: e.target.value })}
                                        />
                                      </Field>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={pending || !editCompanyForm.trade_name.trim()}
                                      onClick={() =>
                                        runAction(
                                          () =>
                                            updateWorkspaceCompanySummaryAction({
                                              workspaceId: c.workspaceId,
                                              ...editCompanyForm,
                                            }),
                                          `Dados de "${editCompanyForm.trade_name}" salvos!`,
                                          () => setEditingCompanyId(null),
                                        )
                                      }
                                      className="btn-primary text-xs"
                                    >
                                      <Save className="h-3.5 w-3.5" /> Salvar empresa
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingCompanyId(null)}
                                      className="btn-secondary text-xs"
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
          )}
        </div>

          {groupsData.groups.length > 0 && (
            <div className="card space-y-3 p-5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <MailPlus className="h-4 w-4 text-brand-600" />
                Adicionar Empresa Existente por CNPJ + E-mail do Admin
              </h3>
              <p className="text-xs text-zinc-500">
                Informe o CNPJ da empresa e o e-mail do administrador dela. Enviaremos um pedido de aprovação; ao aceitar, você passa a enxergá-la no grupo.
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Workspace (Grupo)">
                  <select
                    className="input w-full text-xs"
                    value={invite.groupId}
                    onChange={(e) => setInvite({ ...invite, groupId: e.target.value })}
                  >
                    {groupsData.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="CNPJ da empresa">
                  <input
                    className="input w-full"
                    placeholder="00.000.000/0001-00"
                    value={invite.cnpj}
                    onChange={(e) => setInvite({ ...invite, cnpj: e.target.value })}
                  />
                </Field>
                <Field label="E-mail do Administrador">
                  <input
                    type="email"
                    className="input w-full"
                    placeholder="admin@empresa.com.br"
                    value={invite.adminEmail}
                    onChange={(e) => setInvite({ ...invite, adminEmail: e.target.value })}
                  />
                </Field>
              </div>
              <button
                type="button"
                disabled={pending || !invite.groupId || !invite.cnpj.trim() || !invite.adminEmail.trim()}
                onClick={() =>
                  runAction(
                    () => inviteCompanyByCnpjAction(invite),
                    "Solicitação enviada.",
                    () => setInvite({ ...invite, cnpj: "", adminEmail: "" }),
                  )
                }
                className="btn-secondary text-xs"
              >
                <MailPlus className="h-3.5 w-3.5" /> Enviar Pedido de Vínculo
              </button>
            </div>
          )}

          {isCompanyAdmin && (
            <div className="card space-y-3 p-5">
              <h3 className="text-sm font-bold text-zinc-900">
                Solicitar Inclusão de &ldquo;{activeCompanyName}&rdquo; em um Grupo
              </h3>
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-56">
                  <Field label="ID do Workspace (Grupo)">
                    <input
                      className="input w-full font-mono text-xs"
                      placeholder="Cole aqui o UUID do Grupo"
                      value={joinGroupId}
                      onChange={(e) => setJoinGroupId(e.target.value)}
                    />
                  </Field>
                </div>
                <button
                  type="button"
                  disabled={pending || !joinGroupId.trim()}
                  onClick={() =>
                    runAction(
                      () => requestJoinGroupAction({ groupId: joinGroupId }),
                      "Solicitação enviada ao grupo.",
                      () => setJoinGroupId(""),
                    )
                  }
                  className="btn-secondary h-10 text-xs"
                >
                  Solicitar entrada
                </button>
              </div>
            </div>
          )}
      </div>
    </div>
  );
}
