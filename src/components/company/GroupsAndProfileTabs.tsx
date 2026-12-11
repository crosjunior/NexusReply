"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Check,
  Copy,
  FolderKanban,
  MailPlus,
  Plus,
  Save,
  ShieldAlert,
  UserCheck,
  UserCircle,
  XCircle,
} from "lucide-react";
import {
  createCompanyWorkspaceAction,
  createWorkspaceGroupAction,
  inviteCompanyByCnpjAction,
  requestJoinGroupAction,
  respondGroupLinkAction,
  saveUserProfileAction,
  switchActiveCompanyAction,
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
}: {
  profile: UserProfileRecord;
  onFeedback: (msg: { ok: boolean; text: string } | null) => void;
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
  const [newGroup, setNewGroup] = useState({ name: "", description: "" });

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

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Cadastrar Nova Empresa */}
        <div className="card space-y-4 p-5">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
              <Building2 className="h-4 w-4 text-brand-600" />
              Cadastrar Nova Empresa
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              Você se torna automaticamente Administrador desta nova empresa. Se escolher um Workspace (Grupo), ela já entra vinculada.
            </p>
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
          <button
            type="button"
            disabled={pending || !(newComp.trade_name || newComp.name).trim()}
            onClick={() =>
              runAction(
                () => createCompanyWorkspaceAction(newComp),
                "Nova empresa cadastrada e ativada com sucesso!",
                () =>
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
                  }),
              )
            }
            className="btn-primary text-xs"
          >
            <Plus className="h-3.5 w-3.5" /> Cadastrar Empresa e Assumir Admin
          </button>
        </div>

        {/* Workspaces (Grupos) + Convidar por CNPJ */}
        <div className="space-y-6">
          <div className="card space-y-4 p-5">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <FolderKanban className="h-4 w-4 text-brand-600" />
                Workspaces (Grupos de Empresas)
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                Crie um grupo para consolidar a visão de várias empresas. Você vira Admin do Workspace mantendo isolamento de edição nas empresas externas.
              </p>
            </div>
            {isCompanyAdmin && (
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] items-end">
                <Field label="Nome do Grupo *">
                  <input
                    className="input w-full"
                    placeholder="Ex.: Grupo Mendes"
                    value={newGroup.name}
                    onChange={(e) => setNewGroup({ ...newGroup, name: e.target.value })}
                  />
                </Field>
                <Field label="Descrição">
                  <input
                    className="input w-full"
                    placeholder="Holding / Rede"
                    value={newGroup.description}
                    onChange={(e) => setNewGroup({ ...newGroup, description: e.target.value })}
                  />
                </Field>
                <button
                  type="button"
                  disabled={pending || !newGroup.name.trim()}
                  onClick={() =>
                    runAction(
                      () => createWorkspaceGroupAction(newGroup),
                      "Workspace (Grupo) criado!",
                      () => setNewGroup({ name: "", description: "" }),
                    )
                  }
                  className="btn-primary h-10 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" /> Criar Grupo
                </button>
              </div>
            )}

            {groupsData.groups.length > 0 && (
              <div className="space-y-3 pt-2">
                {groupsData.groups.map((g) => (
                  <div key={g.id} className="rounded-xl border border-zinc-200 p-3.5 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-zinc-900">{g.name}</p>
                        {g.description && <p className="text-zinc-500">{g.description}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => copyId(g.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2 py-1 text-[11px] font-mono text-zinc-600 hover:bg-zinc-50"
                        title="Copiar ID do Grupo para outras empresas solicitarem entrada"
                      >
                        <Copy className="h-3 w-3" /> ID: {g.id.slice(0, 8)}…
                      </button>
                    </div>
                    <div className="space-y-1.5 pt-1">
                      {g.companies.map((c) => (
                        <div key={c.linkId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zinc-50 px-2.5 py-1.5">
                          <div>
                            <span className="font-semibold text-zinc-800">{c.tradeName || c.name}</span>
                            {c.cnpj && <span className="ml-2 text-zinc-400">{c.cnpj}</span>}
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                c.status === "accepted"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : c.status === "pending"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-zinc-200 text-zinc-600"
                              }`}
                            >
                              {c.status === "accepted"
                                ? c.accessMode === "full_admin"
                                  ? "Ativa (Gestão)"
                                  : "Ativa (Leitura)"
                                : c.status === "pending"
                                  ? "Pendente"
                                  : c.status}
                            </span>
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
                      ))}
                    </div>
                  </div>
                ))}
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
    </div>
  );
}
