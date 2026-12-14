"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  BookOpen,
  Bot,
  Building2,
  Check,
  Copy,
  ExternalLink,
  FolderKanban,
  Globe,
  HelpCircle,
  Mail,
  MailPlus,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Power,
  Save,
  Ticket,
  UserCheck,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  createCompanyWorkspaceAction,
  createWorkspaceGroupAction,
  inviteCompanyByCnpjAction,
  respondGroupLinkAction,
  switchActiveCompanyAction,
  toggleCompanyActiveStatusAction,
  updateWorkspaceGroupAction,
} from "@/app/app/company/multi-company-actions";
import type {
  GroupAccessMode,
  PendingGroupRequest,
  WorkspaceCompanyStats,
  WorkspaceGroupOverview,
  WorkspaceGroupType,
} from "@/lib/company/rules";
import { Field } from "@/components/ui/Modal";
import { CenteredModalPortal } from "@/components/layout/UserMenuModals";

interface GroupFormState {
  name: string;
  description: string;
  group_type: WorkspaceGroupType;
  legal_name: string;
  cnpj: string;
  segment: string;
  website: string;
  phone: string;
  contact_email: string;
  address: string;
}

const EMPTY_GROUP_FORM: GroupFormState = {
  name: "",
  description: "",
  group_type: "empresa_grupo",
  legal_name: "",
  cnpj: "",
  segment: "",
  website: "",
  phone: "",
  contact_email: "",
  address: "",
};

function formFromGroup(g: WorkspaceGroupOverview): GroupFormState {
  return {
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
  };
}

function GroupFormFields({
  value,
  onChange,
}: {
  value: GroupFormState;
  onChange: (next: GroupFormState) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Nome do Workspace / Grupo *">
        <input
          className="input w-full"
          placeholder="Ex.: Grupo Mendes"
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
      </Field>
      <Field label="Perfil do Workspace">
        <select
          className="input w-full text-xs"
          value={value.group_type}
          onChange={(e) => onChange({ ...value, group_type: e.target.value as WorkspaceGroupType })}
        >
          <option value="empresa_grupo">Empresa / Grupo Empresarial (Holding)</option>
          <option value="integrador">Integrador (Multi-empresas)</option>
        </select>
      </Field>
      <Field label="Razão Social">
        <input
          className="input w-full"
          placeholder="Ex.: GMendes Participações Ltda."
          value={value.legal_name}
          onChange={(e) => onChange({ ...value, legal_name: e.target.value })}
        />
      </Field>
      <Field label="CNPJ">
        <input
          className="input w-full"
          placeholder="00.000.000/0001-00"
          value={value.cnpj}
          onChange={(e) => onChange({ ...value, cnpj: e.target.value })}
        />
      </Field>
      <Field label="Segmento / Setores">
        <input
          className="input w-full"
          placeholder="Malls, Incorporações, Serviços, Energia..."
          value={value.segment}
          onChange={(e) => onChange({ ...value, segment: e.target.value })}
        />
      </Field>
      <Field label="Site oficial">
        <input
          className="input w-full"
          placeholder="https://grupomendes.com.br/"
          value={value.website}
          onChange={(e) => onChange({ ...value, website: e.target.value })}
        />
      </Field>
      <Field label="Telefone">
        <input
          className="input w-full"
          placeholder="(13) 3228-7500"
          value={value.phone}
          onChange={(e) => onChange({ ...value, phone: e.target.value })}
        />
      </Field>
      <Field label="E-mail de contato">
        <input
          type="email"
          className="input w-full"
          placeholder="contato@grupomendes.com.br"
          value={value.contact_email}
          onChange={(e) => onChange({ ...value, contact_email: e.target.value })}
        />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Endereço sede">
          <input
            className="input w-full"
            placeholder="Rua / Avenida, número, cidade - UF, CEP"
            value={value.address}
            onChange={(e) => onChange({ ...value, address: e.target.value })}
          />
        </Field>
      </div>
      <div className="sm:col-span-2">
        <Field label="Descrição institucional">
          <textarea
            rows={2}
            className="input w-full"
            placeholder="Resumo das operações do grupo ou propósito integrador"
            value={value.description}
            onChange={(e) => onChange({ ...value, description: e.target.value })}
          />
        </Field>
      </div>
    </div>
  );
}

export function WorkspaceHubClient({
  activeWorkspaceId,
  isCompanyAdmin,
  groups,
  pendingForCompany,
  pendingForGroups,
  statsByWorkspaceId,
}: {
  activeWorkspaceId: string;
  isCompanyAdmin: boolean;
  groups: WorkspaceGroupOverview[];
  pendingForCompany: PendingGroupRequest[];
  pendingForGroups: PendingGroupRequest[];
  statsByWorkspaceId: Record<string, WorkspaceCompanyStats>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [helpOpen, setHelpOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [selectedGroupId, setSelectedGroupId] = useState<string>(groups[0]?.id || "");
  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? groups[0] ?? null,
    [groups, selectedGroupId],
  );

  const [editingWorkspace, setEditingWorkspace] = useState(false);
  const [editForm, setEditForm] = useState<GroupFormState>(
    selectedGroup ? formFromGroup(selectedGroup) : EMPTY_GROUP_FORM,
  );

  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [createGroupForm, setCreateGroupForm] = useState<GroupFormState>(EMPTY_GROUP_FORM);

  const [showNewCompany, setShowNewCompany] = useState(false);
  const [newComp, setNewComp] = useState({
    name: "",
    trade_name: "",
    legal_name: "",
    cnpj: "",
    segment: "",
    phone: "",
    contact_email: "",
    website: "",
  });

  const [invite, setInvite] = useState({ cnpj: "", adminEmail: "" });
  const [acceptModes, setAcceptModes] = useState<Record<string, GroupAccessMode>>({});
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");

  function runAction(
    fn: () => Promise<{ ok: boolean; error?: string; message?: string }>,
    okText: string,
    onSuccess?: () => void,
  ) {
    setFeedback(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error || "Não foi possível concluir a operação." });
        return;
      }
      onSuccess?.();
      setFeedback({ ok: true, text: res.message || okText });
      router.refresh();
    });
  }

  function selectGroup(g: WorkspaceGroupOverview) {
    setSelectedGroupId(g.id);
    setEditingWorkspace(false);
    setEditForm(formFromGroup(g));
  }

  const consolidated = useMemo(() => {
    const companies = selectedGroup?.companies ?? [];
    let activeCount = 0;
    let inactiveCount = 0;
    let contacts = 0;
    let openTickets = 0;
    let agents = 0;
    let knowledgeBases = 0;

    for (const c of companies) {
      if (c.isActive) activeCount++;
      else inactiveCount++;
      const s = statsByWorkspaceId[c.workspaceId];
      if (s) {
        contacts += s.contacts;
        openTickets += s.openTickets;
        agents += s.agents;
        knowledgeBases += s.knowledgeBases;
      }
    }
    return {
      totalCompanies: companies.length,
      activeCount,
      inactiveCount,
      contacts,
      openTickets,
      agents,
      knowledgeBases,
    };
  }, [selectedGroup, statsByWorkspaceId]);

  const filteredCompanies = useMemo(() => {
    const list = selectedGroup?.companies ?? [];
    if (statusFilter === "active") return list.filter((c) => c.isActive);
    if (statusFilter === "inactive") return list.filter((c) => !c.isActive);
    return list;
  }, [selectedGroup, statusFilter]);

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-700"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Barra de seleção de Workspace + botão Novo Workspace */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-zinc-500">Workspaces administrados:</span>
          {groups.length > 0 ? (
            groups.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => selectGroup(g)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  selectedGroup?.id === g.id
                    ? "bg-brand-600 text-white shadow-sm"
                    : "border border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                }`}
              >
                {g.name} ({g.companies.length})
              </button>
            ))
          ) : (
            <span className="text-xs text-zinc-500">Nenhum Workspace cadastrado ainda</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isCompanyAdmin && (
            <button
              type="button"
              onClick={() => setShowCreateGroup((v) => !v)}
              className="btn-primary text-xs"
            >
              {showCreateGroup ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {showCreateGroup ? "Fechar" : "Novo Workspace (Grupo)"}
            </button>
          )}
          <Link href="/app/company" className="btn-secondary text-xs">
            Configurações da Empresa Ativa
          </Link>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs font-semibold text-zinc-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
          >
            <HelpCircle className="h-3.5 w-3.5 text-brand-600" />
            Ajuda
          </button>
        </div>
      </div>

      <CenteredModalPortal open={helpOpen} onClose={() => setHelpOpen(false)} maxWidthClass="max-w-lg">
        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                <HelpCircle className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-zinc-900">Workspace & Grupo — Guia Rápido</h3>
                <p className="text-[11px] text-zinc-500">Visão consolidada multiempresa</p>
              </div>
            </div>
            <button type="button" onClick={() => setHelpOpen(false)} className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100" aria-label="Fechar ajuda">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-3 text-xs text-zinc-700">
            <div>
              <p className="font-semibold text-zinc-900 mb-1">O que esta página faz:</p>
              <p className="leading-relaxed text-zinc-600">
                Consolida todas as empresas vinculadas ao seu Workspace (Grupo), exibe indicadores agregados (contatos, chamados, agentes e bases), permite alternar entre empresas, ativar/desativar empresas e criar novos Workspaces ou empresas.
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200/80 bg-zinc-50 p-3">
              <p className="font-semibold text-zinc-900 mb-1.5">Informações necessárias:</p>
              <ul className="list-disc pl-4 space-y-1 text-zinc-600">
                <li>Para criar um Workspace: Nome do Grupo e perfil (Holding ou Integrador).</li>
                <li>Para vincular empresa existente: CNPJ da empresa e e-mail do administrador dela.</li>
              </ul>
            </div>
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={() => setHelpOpen(false)} className="btn-primary text-xs">
              Entendi
            </button>
          </div>
        </div>
      </CenteredModalPortal>

      {/* Formulário: Criar Novo Workspace */}
      {showCreateGroup && isCompanyAdmin && (
        <div className="card space-y-4 border-brand-200 p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-zinc-900">Criar Novo Workspace (Grupo Empresarial ou Integrador)</h2>
              <p className="text-xs text-zinc-500">
                Preencha os dados institucionais do grupo ou mantenha apenas nome e descrição caso atue como integrador.
              </p>
            </div>
          </div>
          <GroupFormFields value={createGroupForm} onChange={setCreateGroupForm} />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pending || !createGroupForm.name.trim()}
              onClick={() =>
                runAction(
                  () => createWorkspaceGroupAction(createGroupForm),
                  "Novo Workspace criado!",
                  () => {
                    setCreateGroupForm(EMPTY_GROUP_FORM);
                    setShowCreateGroup(false);
                  },
                )
              }
              className="btn-primary text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> Criar Workspace
            </button>
            <button type="button" onClick={() => setShowCreateGroup(false)} className="btn-secondary text-xs">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Solicitações Pendentes */}
      {(pendingForCompany.length > 0 || pendingForGroups.length > 0) && (
        <div className="card space-y-3 border-amber-200 bg-amber-50/40 p-5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
            <UserCheck className="h-4 w-4 text-amber-600" />
            Solicitações Pendentes de Vínculo
          </h3>
          {pendingForCompany.map((req) => {
            const mode = acceptModes[req.linkId] ?? "read_only";
            return (
              <div key={req.linkId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 text-xs">
                <div>
                  <p className="font-bold text-zinc-900">Convite do Workspace &ldquo;{req.groupName}&rdquo;</p>
                  <p className="text-zinc-500">
                    Para: {req.companyName} · Enviado por {req.requestedByEmail || "admin"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    className="input text-xs"
                    value={mode}
                    onChange={(e) => setAcceptModes({ ...acceptModes, [req.linkId]: e.target.value as GroupAccessMode })}
                  >
                    <option value="read_only">Somente leitura</option>
                    <option value="full_admin">Gestão completa</option>
                  </select>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      runAction(
                        () => respondGroupLinkAction({ linkId: req.linkId, decision: "accept", accessMode: mode }),
                        `Vínculo com "${req.groupName}" aceito.`,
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
          {pendingForGroups.map((req) => (
            <div key={req.linkId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 text-xs">
              <div>
                <p className="font-bold text-zinc-900">
                  {req.companyName} solicitou entrada em &ldquo;{req.groupName}&rdquo;
                </p>
                <p className="text-zinc-500">Solicitado por {req.requestedByEmail || "admin da empresa"}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    runAction(
                      () => respondGroupLinkAction({ linkId: req.linkId, decision: "accept", accessMode: "read_only" }),
                      `Solicitação de ${req.companyName} aceita.`,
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

      {!selectedGroup ? (
        <div className="card space-y-3 p-8 text-center">
          <FolderKanban className="mx-auto h-10 w-10 text-zinc-400" />
          <h2 className="text-base font-bold text-zinc-900">Nenhum Workspace (Grupo) cadastrado</h2>
          <p className="mx-auto max-w-lg text-xs text-zinc-500">
            Crie um Workspace para consolidar informações, métricas e gestão de múltiplas empresas — seja como Holding/Grupo Empresarial ou Integrador.
          </p>
        </div>
      ) : (
        <>
          {/* Cartão Institucional Completo do Workspace */}
          <div className="card space-y-5 p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-100 pb-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-lg font-bold text-zinc-900">{selectedGroup.name}</h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      selectedGroup.groupType === "integrador"
                        ? "bg-slate-100 text-slate-700"
                        : "bg-indigo-50 text-indigo-700"
                    }`}
                  >
                    {selectedGroup.groupType === "integrador" ? "Integrador" : "Empresa / Grupo Empresarial"}
                  </span>
                  <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-600">
                    Seu papel: {selectedGroup.role === "owner" ? "Proprietário" : "Admin do Workspace"}
                  </span>
                </div>
                {selectedGroup.description && (
                  <p className="max-w-3xl text-xs leading-relaxed text-zinc-600">{selectedGroup.description}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!editingWorkspace) setEditForm(formFromGroup(selectedGroup));
                    setEditingWorkspace((v) => !v);
                  }}
                  className="btn-secondary text-xs"
                >
                  {editingWorkspace ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                  {editingWorkspace ? "Cancelar edição" : "Editar informações do Workspace"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(selectedGroup.id).catch(() => {});
                    setFeedback({ ok: true, text: "ID do Workspace copiado para a área de transferência." });
                  }}
                  className="btn-secondary font-mono text-xs"
                  title="Copiar ID do Workspace para solicitações de vínculo"
                >
                  <Copy className="h-3.5 w-3.5" /> ID: {selectedGroup.id.slice(0, 8)}…
                </button>
              </div>
            </div>

            {editingWorkspace ? (
              <div className="space-y-4 rounded-xl border border-indigo-100 bg-indigo-50/30 p-4">
                <GroupFormFields value={editForm} onChange={setEditForm} />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pending || !editForm.name.trim()}
                    onClick={() =>
                      runAction(
                        () => updateWorkspaceGroupAction({ groupId: selectedGroup.id, ...editForm }),
                        "Informações do Workspace atualizadas!",
                        () => setEditingWorkspace(false),
                      )
                    }
                    className="btn-primary text-xs"
                  >
                    <Save className="h-3.5 w-3.5" /> Salvar alterações
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingWorkspace(false)}
                    className="btn-secondary text-xs"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-lg bg-zinc-50 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Razão Social & CNPJ</p>
                  <p className="mt-1 font-semibold text-zinc-800">{selectedGroup.legalName || "Não informada"}</p>
                  <p className="text-zinc-500">{selectedGroup.cnpj ? `CNPJ: ${selectedGroup.cnpj}` : "CNPJ não informado"}</p>
                </div>
                <div className="rounded-lg bg-zinc-50 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Segmento & Canais</p>
                  <p className="mt-1 font-semibold text-zinc-800">{selectedGroup.segment || "Multissetorial"}</p>
                  {selectedGroup.website && (
                    <a
                      href={selectedGroup.website}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-0.5 inline-flex items-center gap-1 text-brand-700 hover:underline"
                    >
                      <Globe className="h-3 w-3" /> {selectedGroup.website} <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <div className="rounded-lg bg-zinc-50 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Contato & Sede</p>
                  <div className="mt-1 space-y-0.5 text-zinc-700">
                    {selectedGroup.phone && (
                      <p className="flex items-center gap-1.5">
                        <Phone className="h-3 w-3 text-zinc-400" /> {selectedGroup.phone}
                      </p>
                    )}
                    {selectedGroup.contactEmail && (
                      <p className="flex items-center gap-1.5">
                        <Mail className="h-3 w-3 text-zinc-400" /> {selectedGroup.contactEmail}
                      </p>
                    )}
                    {selectedGroup.address && (
                      <p className="flex items-start gap-1.5 text-zinc-500">
                        <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-zinc-400" /> {selectedGroup.address}
                      </p>
                    )}
                    {!selectedGroup.phone && !selectedGroup.contactEmail && !selectedGroup.address && (
                      <p className="text-zinc-400">Sem dados de contato cadastrados</p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* KPIs Consolidados do Workspace */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="card p-4">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Empresas no Grupo</span>
                <Building2 className="h-4 w-4 text-brand-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-zinc-900">{consolidated.totalCompanies}</p>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                {consolidated.activeCount} ativa(s) · {consolidated.inactiveCount} desativada(s)
              </p>
            </div>
            <div className="card p-4">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Contatos consolidados</span>
                <Users className="h-4 w-4 text-indigo-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-zinc-900">{consolidated.contacts.toLocaleString("pt-BR")}</p>
              <p className="mt-0.5 text-[11px] text-zinc-500">Base CRM somada</p>
            </div>
            <div className="card p-4">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Chamados em aberto</span>
                <Ticket className="h-4 w-4 text-amber-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-zinc-900">{consolidated.openTickets.toLocaleString("pt-BR")}</p>
              <p className="mt-0.5 text-[11px] text-zinc-500">Em atendimento ou fila</p>
            </div>
            <div className="card p-4">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Agentes de IA</span>
                <Bot className="h-4 w-4 text-emerald-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-zinc-900">{consolidated.agents}</p>
              <p className="mt-0.5 text-[11px] text-zinc-500">Configurados nas empresas</p>
            </div>
            <div className="card p-4">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Bases de Conhecimento</span>
                <BookOpen className="h-4 w-4 text-sky-600" />
              </div>
              <p className="mt-2 text-2xl font-bold text-zinc-900">{consolidated.knowledgeBases}</p>
              <p className="mt-0.5 text-[11px] text-zinc-500">Fontes indexadas</p>
            </div>
          </div>

          {/* Lista / Grade Completa das Empresas do Workspace */}
          <div className="card space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-zinc-900">Empresas vinculadas a {selectedGroup.name}</h3>
                <p className="text-xs text-zinc-500">
                  Empresas com status <strong>Desativada</strong> permanecem ocultas em toda a aplicação operacional e aparecem apenas aqui para gestão e testes.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
                  {(
                    [
                      ["all", `Todas (${consolidated.totalCompanies})`],
                      ["active", `Ativas (${consolidated.activeCount})`],
                      ["inactive", `Desativadas (${consolidated.inactiveCount})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStatusFilter(key)}
                      className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                        statusFilter === key ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewCompany((v) => !v)}
                  className="btn-primary text-xs"
                >
                  <Plus className="h-3.5 w-3.5" /> Cadastrar Empresa no Workspace
                </button>
              </div>
            </div>

            {showNewCompany && (
              <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
                <p className="text-xs font-bold text-zinc-900">
                  Nova empresa vinculada a &ldquo;{selectedGroup.name}&rdquo;
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Nome Fantasia *">
                    <input
                      className="input w-full"
                      placeholder="Ex.: Praiamar Shopping"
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
                      placeholder="Shopping Center"
                      value={newComp.segment}
                      onChange={(e) => setNewComp({ ...newComp, segment: e.target.value })}
                    />
                  </Field>
                  <Field label="Site">
                    <input
                      className="input w-full"
                      placeholder="https://..."
                      value={newComp.website}
                      onChange={(e) => setNewComp({ ...newComp, website: e.target.value })}
                    />
                  </Field>
                  <Field label="E-mail">
                    <input
                      className="input w-full"
                      value={newComp.contact_email}
                      onChange={(e) => setNewComp({ ...newComp, contact_email: e.target.value })}
                    />
                  </Field>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pending || !(newComp.trade_name || newComp.name).trim()}
                    onClick={() =>
                      runAction(
                        () => createCompanyWorkspaceAction({ ...newComp, groupId: selectedGroup.id }),
                        "Empresa cadastrada e vinculada ao Workspace!",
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
                          });
                          setShowNewCompany(false);
                        },
                      )
                    }
                    className="btn-primary text-xs"
                  >
                    <Save className="h-3.5 w-3.5" /> Salvar e Vincular
                  </button>
                  <button type="button" onClick={() => setShowNewCompany(false)} className="btn-secondary text-xs">
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              {filteredCompanies.map((c) => {
                const stats = statsByWorkspaceId[c.workspaceId];
                const isCurrent = c.workspaceId === activeWorkspaceId;
                return (
                  <div
                    key={c.linkId}
                    className={`flex flex-col justify-between gap-4 rounded-xl border p-4 text-xs transition-colors ${
                      c.isActive
                        ? isCurrent
                          ? "border-brand-300 bg-brand-50/20"
                          : "border-zinc-200 bg-white"
                        : "border-dashed border-zinc-300 bg-zinc-50/90 opacity-90"
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-bold text-zinc-900">{c.tradeName || c.name}</h4>
                            {isCurrent && c.isActive && (
                              <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                                Em uso agora
                              </span>
                            )}
                          </div>
                          {c.legalName && c.legalName !== (c.tradeName || c.name) && (
                            <p className="text-[11px] text-zinc-500">{c.legalName}</p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              c.isActive ? "bg-emerald-100 text-emerald-800" : "bg-zinc-200 text-zinc-700"
                            }`}
                          >
                            {c.isActive ? "Ativa" : "Desativada (oculta)"}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              c.status === "accepted"
                                ? "bg-blue-50 text-blue-700"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {c.status === "accepted"
                              ? c.accessMode === "full_admin"
                                ? "Gestão completa"
                                : "Somente leitura"
                              : "Pendente"}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                        {c.segment && <span>{c.segment}</span>}
                        {c.cnpj && <span>CNPJ: {c.cnpj}</span>}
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

                      <div className="grid grid-cols-4 gap-2 rounded-lg bg-zinc-100/70 p-2 text-center">
                        <div>
                          <p className="text-[10px] text-zinc-500">Contatos</p>
                          <p className="font-bold text-zinc-900">{stats?.contacts ?? 0}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-zinc-500">Chamados</p>
                          <p className="font-bold text-zinc-900">{stats?.openTickets ?? 0}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-zinc-500">Agentes IA</p>
                          <p className="font-bold text-zinc-900">{stats?.agents ?? 0}</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-zinc-500">Conhecimento</p>
                          <p className="font-bold text-zinc-900">{stats?.knowledgeBases ?? 0}</p>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {c.isActive && c.status === "accepted" && (
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => {
                              if (isCurrent) {
                                router.push("/app/company");
                                return;
                              }
                              runAction(
                                () => switchActiveCompanyAction(c.workspaceId),
                                `Alternado para "${c.tradeName || c.name}".`,
                                () => router.push("/app/company"),
                              );
                            }}
                            className="btn-secondary py-1 text-[11px]"
                          >
                            {isCurrent ? "Administrar empresa" : "Acessar empresa"}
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
                          className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
                        >
                          <Power className="h-3 w-3" />
                          {c.isActive ? "Desativar" : "Ativar para testes"}
                        </button>
                      </div>

                      {!isCurrent && (c.status === "accepted" || c.status === "pending") && (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() =>
                            runAction(
                              () => respondGroupLinkAction({ linkId: c.linkId, decision: "revoke" }),
                              `Empresa "${c.tradeName || c.name}" desvinculada do grupo.`,
                            )
                          }
                          className="text-[11px] font-medium text-red-600 hover:underline"
                        >
                          Desvincular
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredCompanies.length === 0 && (
              <p className="py-6 text-center text-xs text-zinc-500">
                Nenhuma empresa encontrada neste filtro.
              </p>
            )}
          </div>

          {/* Convidar empresa existente por CNPJ + E-mail */}
          <div className="card space-y-3 p-5">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
                <MailPlus className="h-4 w-4 text-brand-600" />
                Convidar empresa existente para &ldquo;{selectedGroup.name}&rdquo;
              </h3>
              <p className="text-xs text-zinc-500">
                Informe o CNPJ cadastrado na plataforma e o e-mail do administrador da empresa convidada.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] items-end">
              <Field label="CNPJ da empresa *">
                <input
                  className="input w-full"
                  placeholder="00.000.000/0001-00"
                  value={invite.cnpj}
                  onChange={(e) => setInvite({ ...invite, cnpj: e.target.value })}
                />
              </Field>
              <Field label="E-mail do administrador *">
                <input
                  type="email"
                  className="input w-full"
                  placeholder="admin@empresa.com.br"
                  value={invite.adminEmail}
                  onChange={(e) => setInvite({ ...invite, adminEmail: e.target.value })}
                />
              </Field>
              <button
                type="button"
                disabled={pending || !invite.cnpj.trim() || !invite.adminEmail.trim()}
                onClick={() =>
                  runAction(
                    () =>
                      inviteCompanyByCnpjAction({
                        groupId: selectedGroup.id,
                        cnpj: invite.cnpj,
                        adminEmail: invite.adminEmail,
                      }),
                    "Convite enviado para aprovação do administrador da empresa!",
                    () => setInvite({ cnpj: "", adminEmail: "" }),
                  )
                }
                className="btn-primary h-10 text-xs"
              >
                <MailPlus className="h-3.5 w-3.5" /> Enviar Convite
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
