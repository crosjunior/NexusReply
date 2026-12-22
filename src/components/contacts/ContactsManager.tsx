"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  Plus,
  Upload,
  Eye,
  Pencil,
  Trash2,
  Archive,
  ArchiveRestore,
  ArrowRightLeft,
  Send,
  Camera,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Search,
  MapPin,
  FileText,
  UserRound,
  Globe,
  MoreHorizontal,
} from "lucide-react";
import {
  LEAD_SOURCES,
  CONTACT_INTERESTS,
  parseContactsImport,
  applyTemplateVariables,
  type ContactAddress,
  type ContactSocialLinks,
  type ParsedContactRow,
} from "@/lib/contacts/constants";
import { useConfirm } from "@/context/ConfirmContext";
import { TagEditor } from "@/components/TagEditor";
import { CompanyOwnershipField } from "@/components/company/CompanyOwnershipField";
import type { DomainOwnershipOptions } from "@/lib/company/rules";
import { WhatsAppIcon, InstagramIcon } from "@/components/icons/ChannelIcons";
import { OriginBadge } from "@/components/crm/OriginBadge";
import { resolveContactOrigin } from "@/lib/crm/contact-origin";
import { toTenantHref } from "@/lib/company/slug";
import { RevokeWhatsappAccessButton } from "@/components/contacts/RevokeWhatsappAccessButton";
import {
  type ActiveWaSender,
  type CrmContact,
  archiveContactAction,
  deleteContactAction,
  fetchContactAvatarAction,
  importContactsAction,
  saveContactAction,
  sendDirectWhatsAppToContactAction,
  transferContactAction,
} from "@/app/app/contacts/actions";

export interface TeamMemberOption {
  user_id: string;
  display_name: string | null;
  email: string | null;
  job_title?: string | null;
}

function isContactArchived(c: CrmContact) {
  return Boolean(c.deleted_at) || c.lead_status === "archived";
}
import type { MessageTemplateRow } from "@/app/app/templates/actions";

function formatPhone(raw?: string | null) {
  const d = (raw ?? "").replace(/\D/g, "");
  if (d.length === 13 && d.startsWith("55")) return `+55 (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12 && d.startsWith("55")) return `+55 (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return d ? `+${d}` : "—";
}

export function ContactsManager({
  initialContacts,
  templates,
  waSenders,
  defaultResponsible,
  currentUserId = "",
  isAdmin = false,
  teamMembers = [],
  ownershipOptions,
  isWorkspaceMode = false,
  companyNameById = {},
  activeSlug = null,
}: {
  initialContacts: CrmContact[];
  templates: MessageTemplateRow[];
  waSenders: ActiveWaSender[];
  defaultResponsible: string;
  currentUserId?: string;
  isAdmin?: boolean;
  teamMembers?: TeamMemberOption[];
  ownershipOptions?: DomainOwnershipOptions;
  isWorkspaceMode?: boolean;
  companyNameById?: Record<string, string>;
  activeSlug?: string | null;
}) {
  const confirmDialog = useConfirm();
  const [contacts, setContacts] = useState<CrmContact[]>(initialContacts);
  const [search, setSearch] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState<"all" | "whatsapp" | "instagram" | "manual">("all");
  const [statusFilter, setStatusFilter] = useState<"active" | "archived">("active");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Modal Transferir Contato
  const [transferContact, setTransferContact] = useState<CrmContact | null>(null);
  const [transferTargetId, setTransferTargetId] = useState("");
  const [transferring, setTransferring] = useState(false);

  // Modal Detalhes
  const [viewContact, setViewContact] = useState<CrmContact | null>(null);

  // Modal Criar / Editar Contato
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [targetWorkspaceId, setTargetWorkspaceId] = useState(ownershipOptions?.activeWorkspaceId ?? "");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [username, setUsername] = useState("");
  const [company, setCompany] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [address, setAddress] = useState<ContactAddress>({});
  const [cepLoading, setCepLoading] = useState(false);
  const [leadSource, setLeadSource] = useState("");
  const [interest, setInterest] = useState("");
  const [responsible, setResponsible] = useState(defaultResponsible);
  const [social, setSocial] = useState<ContactSocialLinks>({});
  const [notes, setNotes] = useState("");
  const [profilePic, setProfilePic] = useState("");
  const [igsidForPhoto, setIgsidForPhoto] = useState<string | null>(null);
  const [fetchingPhoto, setFetchingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Modal Importar CSV / Markdown
  const [importOpen, setImportOpen] = useState(false);
  const [importRaw, setImportRaw] = useState("");
  const [parsedPreview, setParsedPreview] = useState<ParsedContactRow[]>([]);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Modal Enviar WhatsApp Direto
  const [waModalContact, setWaModalContact] = useState<CrmContact | null>(null);
  const [waPhone, setWaPhone] = useState("");
  const [waMsg, setWaMsg] = useState("");
  const [waSenderId, setWaSenderId] = useState(waSenders[0]?.id ?? "");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [sendingWa, setSendingWa] = useState(false);
  const [waResult, setWaResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const archivedCount = contacts.filter(
    (c) => isContactArchived(c) && (isAdmin || !c.owner_user_id || c.owner_user_id === currentUserId),
  ).length;

  const filtered = contacts.filter((c) => {
    const archived = isContactArchived(c);
    if (statusFilter === "active" && archived) return false;
    if (statusFilter === "archived") {
      if (!archived) return false;
      if (!isAdmin && c.owner_user_id && c.owner_user_id !== currentUserId) return false;
    }
    if (channelFilter !== "all" && (c.channel || "instagram") !== channelFilter) return false;
    if (tagFilter.trim()) {
      const t = tagFilter.trim().toLowerCase();
      if (!(c.tags ?? []).some((x) => x.toLowerCase().includes(t))) return false;
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = [c.name, c.email, c.phone_number, c.username, c.company]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  function openNew() {
    setEditingId(undefined);
    setTargetWorkspaceId(ownershipOptions?.activeWorkspaceId ?? "");
    setName("");
    setEmail("");
    setPhone("");
    setUsername("");
    setCompany("");
    setBirthDate("");
    setAddress({});
    setLeadSource("");
    setInterest("");
    setResponsible(defaultResponsible);
    setSocial({});
    setNotes("");
    setProfilePic("");
    setIgsidForPhoto(null);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(c: CrmContact) {
    setEditingId(c.id);
    setTargetWorkspaceId(c.workspace_id || ownershipOptions?.activeWorkspaceId || "");
    setName(c.name ?? "");
    setEmail(c.email ?? "");
    setPhone(c.phone_number ?? "");
    setUsername(c.username ?? "");
    setCompany(c.company ?? "");
    setBirthDate(c.birth_date ?? "");
    setAddress(c.address ?? {});
    setLeadSource(c.lead_source ?? "");
    setInterest(c.interest ?? "");
    setResponsible(c.responsible ?? defaultResponsible);
    setSocial(c.social_links ?? {});
    setNotes(c.notes ?? "");
    setProfilePic(c.profile_pic ?? "");
    setIgsidForPhoto(c.igsid ?? null);
    setFormError(null);
    setFormOpen(true);
  }

  async function handleCepChange(raw: string) {
    const clean = raw.replace(/\D/g, "").slice(0, 8);
    setAddress((prev) => ({ ...prev, cep: clean }));
    if (clean.length === 8) {
      setCepLoading(true);
      try {
        const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`);
        const data = await res.json();
        if (!data.erro) {
          setAddress((prev) => ({
            ...prev,
            cep: clean,
            street: data.logradouro || prev.street,
            neighborhood: data.bairro || prev.neighborhood,
            city: data.localidade || prev.city,
            state: data.uf || prev.state,
          }));
        }
      } catch {
        // ignore network lookup error
      } finally {
        setCepLoading(false);
      }
    }
  }

  async function handleRecoverPhoto() {
    setFetchingPhoto(true);
    setFormError(null);
    const res = await fetchContactAvatarAction({
      contactId: editingId,
      phoneNumber: phone || null,
      igsid: igsidForPhoto,
    });
    setFetchingPhoto(false);
    if (res.ok && res.profilePic) {
      setProfilePic(res.profilePic);
      if (editingId) {
        setContacts((prev) => prev.map((c) => (c.id === editingId ? { ...c, profile_pic: res.profilePic! } : c)));
      }
    } else {
      setFormError(res.error || "Não foi possível recuperar a foto.");
    }
  }

  async function handleSaveContact(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    const res = await saveContactAction({
      id: editingId,
      target_workspace_id: targetWorkspaceId || undefined,
      name,
      email,
      phone_number: phone,
      username,
      company,
      birth_date: birthDate,
      address,
      lead_source: leadSource,
      social_links: social,
      interest,
      responsible,
      notes,
      profile_pic: profilePic,
    });
    setSaving(false);

    if (!res.ok || !res.contact) {
      setFormError(res.error || "Falha ao salvar contato.");
      return;
    }

    const saved = res.contact;
    const activeWs = ownershipOptions?.activeWorkspaceId;
    if (activeWs && saved.workspace_id !== activeWs) {
      setContacts((prev) => prev.filter((c) => c.id !== saved.id));
      const companyLabel = ownershipOptions?.companyNamesById[saved.workspace_id] || "outra empresa";
      setFeedback({
        type: "success",
        text: `Contato "${saved.name || saved.phone_number || saved.email}" salvo na empresa ${companyLabel}!`,
      });
    } else {
      setContacts((prev) => (editingId ? prev.map((c) => (c.id === saved.id ? saved : c)) : [saved, ...prev]));
      setFeedback({ type: "success", text: `Contato "${saved.name || saved.phone_number || saved.email}" salvo!` });
    }
    setFormOpen(false);
  }

  function handleArchive(c: CrmContact, archived: boolean) {
    startTransition(async () => {
      const res = await archiveContactAction(c.id, archived);
      if (res.ok && res.contact) {
        setContacts((prev) => prev.map((x) => (x.id === c.id ? res.contact! : x)));
        setFeedback({
          type: "success",
          text: archived ? "Contato arquivado com sucesso." : "Contato restaurado para ativos.",
        });
      } else {
        setFeedback({ type: "error", text: res.error || "Erro ao arquivar contato." });
      }
    });
  }

  async function handleTransferSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!transferContact || !transferTargetId) return;
    setTransferring(true);
    const res = await transferContactAction(transferContact.id, transferTargetId);
    setTransferring(false);
    if (res.ok && res.contact) {
      setContacts((prev) => prev.map((x) => (x.id === transferContact.id ? res.contact! : x)));
      setTransferContact(null);
      setFeedback({ type: "success", text: `Contato transferido para ${res.contact.responsible || "outro profissional"}.` });
    } else {
      setFeedback({ type: "error", text: res.error || "Erro ao transferir contato." });
    }
  }

  async function handleDelete(c: CrmContact) {
    if (!isAdmin) return;
    const ok = await confirmDialog({
      title: "Excluir contato permanentemente",
      description: `Excluir permanentemente o contato "${c.name || c.username || c.phone_number}"?\nEsta ação não pode ser desfeita.`,
      confirmLabel: "Excluir contato",
      danger: true,
    });
    if (!ok) return;
    startTransition(async () => {
      const res = await deleteContactAction(c.id);
      if (res.ok) {
        setContacts((prev) => prev.filter((x) => x.id !== c.id));
        setFeedback({ type: "success", text: "Contato excluído." });
      } else {
        setFeedback({ type: "error", text: res.error || "Erro ao excluir." });
      }
    });
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      setImportRaw(text);
      setParsedPreview(parseContactsImport(text));
    };
    reader.readAsText(file, "utf-8");
  }

  async function handleConfirmImport() {
    if (parsedPreview.length === 0) return;
    setImporting(true);
    setImportError(null);
    const res = await importContactsAction(parsedPreview);
    setImporting(false);
    if (!res.ok || !res.contacts) {
      setImportError(res.error || "Falha na importação.");
      return;
    }
    setContacts((prev) => [...res.contacts!, ...prev]);
    setImportOpen(false);
    setImportRaw("");
    setParsedPreview([]);
    setFeedback({ type: "success", text: `${res.count} contatos importados com sucesso!` });
  }

  function openWaModal(c: CrmContact) {
    setWaModalContact(c);
    setWaPhone(c.phone_number ?? "");
    setWaMsg("");
    setSelectedTemplateId("");
    setWaResult(null);
    setWaSenderId(waSenders[0]?.id ?? "");
  }

  async function handleSendDirectWa(e: React.FormEvent) {
    e.preventDefault();
    if (!waModalContact) return;
    setSendingWa(true);
    setWaResult(null);
    try {
      const res = await sendDirectWhatsAppToContactAction({
        contactId: waModalContact.id,
        phone: waPhone,
        message: waMsg,
        senderId: waSenderId,
      });
      setWaResult({ ok: Boolean(res.ok), text: res.message || res.error || "" });
      if (res.ok) {
        const cleanP = waPhone.replace(/\D/g, "");
        setContacts((prev) =>
          prev.map((c) =>
            c.id === waModalContact.id ? { ...c, phone_number: c.phone_number || cleanP } : c,
          ),
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isStaleAction = /Server Action|UnrecognizedActionError|409/i.test(msg);
      setWaResult({
        ok: false,
        text: isStaleAction
          ? "Esta aba está desatualizada após uma atualização do sistema. Recarregue a página (F5) e tente enviar novamente."
          : `Falha ao enviar mensagem: ${msg}`,
      });
    } finally {
      setSendingWa(false);
    }
  }

  const waTemplates = templates.filter((t) => t.channel === "all" || t.channel === "whatsapp");

  return (
    <div className="app-container space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Contatos</h1>
          <p className="text-sm text-zinc-500">{filtered.length} contatos exibidos (total: {contacts.length})</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setImportError(null);
              setImportRaw("");
              setParsedPreview([]);
              setImportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
          >
            <Upload className="h-4 w-4" />
            Importar CSV / MD
          </button>

          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" />
            Novo Contato
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span>{feedback.text}</span>
          <button onClick={() => setFeedback(null)} className="font-bold opacity-60 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="input w-full pl-9 text-sm"
            placeholder="Buscar por nome, e-mail, telefone, empresa ou @usuário"
          />
        </div>
        <input
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          className="input sm:w-44 text-sm"
          placeholder="Filtrar por tag"
        />
        <select
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value as "all" | "whatsapp" | "instagram" | "manual")}
          className="input sm:w-40 text-sm"
        >
          <option value="all">Todos os canais</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="instagram">Instagram</option>
          <option value="manual">Cadastro manual</option>
        </select>
        <div className="flex rounded-lg border border-zinc-200 bg-zinc-100 p-1">
          <button
            type="button"
            onClick={() => setStatusFilter("active")}
            className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
              statusFilter === "active" ? "bg-white text-zinc-900 shadow-xs" : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            Ativos
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("archived")}
            className={`flex items-center gap-1 rounded-md px-3 py-1 text-xs font-semibold transition ${
              statusFilter === "archived" ? "bg-white text-amber-800 shadow-xs" : "text-zinc-600 hover:text-zinc-900"
            }`}
          >
            <Archive className="h-3.5 w-3.5" /> Arquivados ({archivedCount})
          </button>
        </div>
      </div>

      {/* Lista de Contatos */}
      <div className="card overflow-x-auto">
        {filtered.length === 0 ? (
          <p className="p-8 text-center text-sm text-zinc-500">
            Nenhum contato encontrado. Cadastre manualmente, importe via CSV/Markdown ou aguarde interações no WhatsApp/Instagram.
          </p>
        ) : (
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="whitespace-nowrap px-5 py-3.5">Contato</th>
                <th className="whitespace-nowrap px-5 py-3.5">E-mail</th>
                <th className="whitespace-nowrap px-5 py-3.5">Telefone</th>
                <th className="whitespace-nowrap px-5 py-3.5">Origem / Tags</th>
                <th className="whitespace-nowrap px-5 py-3.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filtered.map((c) => {
                const resolvedOrigin = resolveContactOrigin({
                  origin: c.origin,
                  channel: c.channel,
                  igsid: c.igsid,
                  phone_number: c.phone_number,
                });
                const isWa = c.channel === "whatsapp" || resolvedOrigin === "whatsapp";
                const isIg = c.channel === "instagram" || Boolean(c.igsid) || resolvedOrigin === "instagram";
                const isSite = resolvedOrigin === "site" || c.channel === "webchat";
                const label = c.name || (c.username ? `@${c.username}` : formatPhone(c.phone_number));
                const archived = isContactArchived(c);
                const canManage = isAdmin || !c.owner_user_id || c.owner_user_id === currentUserId;
                const actionIconBtn =
                  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition";
                return (
                  <tr key={c.id} className="hover:bg-zinc-50/80">
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="relative shrink-0">
                          {c.profile_pic ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={c.profile_pic} alt="" className="h-9 w-9 rounded-full object-cover" />
                          ) : (
                            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                              {(label || "?").slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          {(isWa || isIg) && (
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-white ${
                                isWa
                                  ? "bg-emerald-500 text-white"
                                  : "bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600 text-white"
                              }`}
                            >
                              {isWa ? <WhatsAppIcon className="h-2.5 w-2.5" /> : <InstagramIcon className="h-2.5 w-2.5" />}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div
                            className="max-w-[260px] truncate whitespace-nowrap font-semibold text-zinc-900"
                            title={label}
                          >
                            {label}
                          </div>
                          <div
                            className="max-w-[260px] truncate whitespace-nowrap text-xs text-zinc-500"
                            title={[c.company, c.username ? `@${c.username}` : null].filter(Boolean).join(" · ") || undefined}
                          >
                            {[c.company, c.username ? `@${c.username}` : null].filter(Boolean).join(" · ") || "—"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-xs text-zinc-600">{c.email || "—"}</td>
                    <td className="whitespace-nowrap px-5 py-3.5 font-mono text-xs tabular-nums text-zinc-700">
                      {formatPhone(c.phone_number)}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <OriginBadge
                            origin={c.origin}
                            channel={c.channel}
                            igsid={c.igsid}
                            phoneNumber={c.phone_number}
                          />
                          {isWorkspaceMode && c.workspace_id && (companyNameById[c.workspace_id] || ownershipOptions?.companyNamesById?.[c.workspace_id]) && (
                            <span className="inline-block whitespace-nowrap rounded bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                              {companyNameById[c.workspace_id] || ownershipOptions?.companyNamesById?.[c.workspace_id]}
                            </span>
                          )}
                          {c.lead_source && (
                            <span className="inline-block whitespace-nowrap rounded bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700">
                              {c.lead_source}
                            </span>
                          )}
                        </div>
                        <TagEditor id={c.id} tags={c.tags ?? []} />
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right">
                      <div className="relative inline-flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => setOpenMenuId((cur) => (cur === c.id ? null : c.id))}
                          title="Ações do contato"
                          aria-label="Ações do contato"
                          aria-expanded={openMenuId === c.id}
                          className={`${actionIconBtn} border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100`}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                        {openMenuId === c.id && (
                          <>
                            <div
                              className="fixed inset-0 z-40"
                              onClick={() => setOpenMenuId(null)}
                              aria-hidden="true"
                            />
                            <div
                              role="menu"
                              className="absolute right-0 top-full z-50 mt-1 w-56 rounded-xl border border-zinc-200 bg-white py-1.5 text-left text-xs shadow-lg"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  openWaModal(c);
                                }}
                                className="flex w-full items-center gap-2.5 px-3 py-2 text-zinc-700 hover:bg-emerald-50 hover:text-emerald-700"
                              >
                                <WhatsAppIcon className="h-4 w-4 text-emerald-600" />
                                Enviar WhatsApp
                              </button>
                              {isIg && (
                                <Link
                                  role="menuitem"
                                  href={toTenantHref("/app/inbox?channel=instagram", activeSlug)}
                                  onClick={() => setOpenMenuId(null)}
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-zinc-700 hover:bg-pink-50 hover:text-pink-700"
                                >
                                  <InstagramIcon className="h-4 w-4 text-pink-600" />
                                  Conversa no Instagram
                                </Link>
                              )}
                              {isSite && !isWa && !isIg && (
                                <Link
                                  role="menuitem"
                                  href={toTenantHref("/app/inbox?channel=webchat", activeSlug)}
                                  onClick={() => setOpenMenuId(null)}
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-zinc-700 hover:bg-violet-50 hover:text-violet-700"
                                >
                                  <Globe className="h-4 w-4 text-violet-600" />
                                  Atendimento do Site
                                </Link>
                              )}
                              <Link
                                role="menuitem"
                                href={toTenantHref(`/app/contacts/${c.id}`, activeSlug)}
                                onClick={() => setOpenMenuId(null)}
                                className="flex w-full items-center gap-2.5 px-3 py-2 text-zinc-700 hover:bg-zinc-50"
                              >
                                <UserRound className="h-4 w-4 text-brand-600" />
                                Visão 360° do cliente
                              </Link>
                              {canManage && !archived && (
                                <>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      openEdit(c);
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3 py-2 text-zinc-700 hover:bg-zinc-50"
                                  >
                                    <Eye className="h-4 w-4 text-zinc-600" />
                                    Editar contato
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setTransferContact(c);
                                      setTransferTargetId(teamMembers.find((m) => m.user_id !== c.owner_user_id)?.user_id ?? teamMembers[0]?.user_id ?? "");
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3 py-2 text-zinc-700 hover:bg-zinc-50"
                                  >
                                    <ArrowRightLeft className="h-4 w-4 text-zinc-600" />
                                    Transferir contato
                                  </button>
                                  <div className="my-1 border-t border-zinc-100" />
                                  <div className="px-3 py-1">
                                    <RevokeWhatsappAccessButton
                                      contactId={c.id}
                                      contactName={c.name}
                                      waTrustedUntil={c.wa_trusted_until}
                                      waRevokedAt={c.wa_revoked_at}
                                      onRevoked={(revokedAt) => {
                                        setOpenMenuId(null);
                                        setContacts((prev) =>
                                          prev.map((item) =>
                                            item.id === c.id ? { ...item, wa_trusted_until: null, wa_revoked_at: revokedAt } : item,
                                          ),
                                        );
                                        setFeedback({ type: "success", text: `Acesso WhatsApp de ${c.name || "contato"} revogado.` });
                                      }}
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={isPending}
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      handleArchive(c, true);
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3 py-2 text-amber-700 hover:bg-amber-50 disabled:opacity-50"
                                  >
                                    <Archive className="h-4 w-4" />
                                    Arquivar contato
                                  </button>
                                </>
                              )}
                              {!canManage && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setViewContact(c);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-zinc-700 hover:bg-zinc-50"
                                >
                                  <Eye className="h-4 w-4 text-zinc-600" />
                                  Visualizar detalhes
                                </button>
                              )}
                              {canManage && archived && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={isPending}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    handleArchive(c, false);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                                >
                                  <ArchiveRestore className="h-4 w-4" />
                                  Restaurar contato
                                </button>
                              )}
                              {isAdmin && archived && (
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={isPending}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    handleDelete(c);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3 py-2 text-red-600 hover:bg-red-50 disabled:opacity-50"
                                >
                                  <Trash2 className="h-4 w-4" />
                                  Excluir permanentemente
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Modal Visualizar Detalhes */}
      {viewContact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-3">
                {viewContact.profile_pic ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={viewContact.profile_pic} alt="" className="h-12 w-12 rounded-full object-cover" />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-base font-bold text-brand-700">
                    {(viewContact.name || viewContact.username || "?").slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div>
                  <h3 className="font-bold text-zinc-900">{viewContact.name || `@${viewContact.username}` || "Contato"}</h3>
                  <p className="text-xs text-zinc-500">
                    {[viewContact.company, viewContact.username ? `@${viewContact.username}` : null].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </div>
              <button onClick={() => setViewContact(null)} className="text-zinc-400 hover:text-zinc-600 text-sm font-bold">
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <InfoItem label="E-mail" value={viewContact.email} />
              <InfoItem label="Telefone" value={formatPhone(viewContact.phone_number)} />
              <InfoItem label="Empresa" value={viewContact.company} />
              <InfoItem
                label="Aniversário"
                value={viewContact.birth_date ? new Date(viewContact.birth_date + "T12:00:00").toLocaleDateString("pt-BR") : null}
              />
              <InfoItem label="Origem do Lead" value={viewContact.lead_source} />
              <InfoItem label="Interesse" value={viewContact.interest} />
              <InfoItem label="Responsável" value={viewContact.responsible} />
              <InfoItem
                label="Última interação"
                value={viewContact.last_interaction_at ? new Date(viewContact.last_interaction_at).toLocaleString("pt-BR") : null}
              />
            </div>

            {viewContact.address && Object.values(viewContact.address).some(Boolean) && (
              <div className="rounded-xl bg-zinc-50 p-3.5 text-xs border border-zinc-200 space-y-1">
                <div className="font-semibold text-zinc-700 flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-zinc-500" /> Endereço
                </div>
                <p className="text-zinc-600">
                  {[
                    viewContact.address.street,
                    viewContact.address.number,
                    viewContact.address.complement,
                    viewContact.address.neighborhood,
                    viewContact.address.city && viewContact.address.state
                      ? `${viewContact.address.city}/${viewContact.address.state}`
                      : viewContact.address.city,
                    viewContact.address.cep ? `CEP: ${viewContact.address.cep}` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
              </div>
            )}

            {viewContact.social_links && Object.values(viewContact.social_links).some(Boolean) && (
              <div className="rounded-xl bg-zinc-50 p-3.5 text-xs border border-zinc-200 space-y-1">
                <div className="font-semibold text-zinc-700">Redes Sociais</div>
                <div className="flex flex-wrap gap-2 text-zinc-600">
                  {Object.entries(viewContact.social_links).map(
                    ([k, v]) =>
                      v && (
                        <span key={k} className="rounded bg-white px-2 py-0.5 border border-zinc-200">
                          <strong className="capitalize">{k}:</strong> {v}
                        </span>
                      ),
                  )}
                </div>
              </div>
            )}

            {viewContact.notes && (
              <div className="rounded-xl bg-zinc-50 p-3.5 text-xs border border-zinc-200 space-y-1">
                <div className="font-semibold text-zinc-700">Comentários</div>
                <p className="whitespace-pre-wrap text-zinc-600">{viewContact.notes}</p>
              </div>
            )}

            <div className="rounded-xl bg-zinc-50 p-3.5 text-xs border border-zinc-200 space-y-2">
              <div className="font-semibold text-zinc-700">Segurança WhatsApp (Chamados)</div>
              <RevokeWhatsappAccessButton
                contactId={viewContact.id}
                contactName={viewContact.name}
                waTrustedUntil={viewContact.wa_trusted_until}
                waRevokedAt={viewContact.wa_revoked_at}
                onRevoked={(revokedAt) => {
                  setContacts((prev) =>
                    prev.map((item) =>
                      item.id === viewContact.id ? { ...item, wa_trusted_until: null, wa_revoked_at: revokedAt } : item,
                    ),
                  );
                  setViewContact((prev) =>
                    prev ? { ...prev, wa_trusted_until: null, wa_revoked_at: revokedAt } : prev,
                  );
                }}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100">
              <button
                type="button"
                onClick={() => {
                  const target = viewContact;
                  setViewContact(null);
                  openEdit(target);
                }}
                className="rounded-lg border border-zinc-300 px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                Editar
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = viewContact;
                  setViewContact(null);
                  openWaModal(target);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Send className="h-3.5 w-3.5" /> Enviar WhatsApp
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Criar / Editar Contato Completo */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/55 p-3 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label={editingId ? "Editar Contato" : "Novo Contato"}>
          <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-2xl ring-1 ring-black/5">
            <div className="flex items-center justify-between border-b border-zinc-100 bg-gradient-to-r from-brand-50/70 via-white to-white px-6 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">{editingId ? "Editar Contato" : "Novo Contato"}</h3>
                <p className="text-xs text-zinc-500">Dados cadastrais, origem, endereço e redes sociais</p>
              </div>
              <button type="button" onClick={() => setFormOpen(false)} className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700" aria-label="Fechar">
                ✕
              </button>
            </div>

            <form id="contact-edit-form" onSubmit={handleSaveContact} className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
              <CompanyOwnershipField
                options={ownershipOptions}
                allowSharing={false}
                workspaceId={targetWorkspaceId || ownershipOptions?.activeWorkspaceId || ""}
                onChange={(next) => setTargetWorkspaceId(next.workspaceId)}
              />
              {/* Foto + Recuperar do IG/WA (sem expor URL bruta) */}
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-200/80 bg-zinc-50/80 px-3.5 py-2.5">
                <div className="relative shrink-0">
                  {profilePic ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={profilePic} alt="" className="h-11 w-11 rounded-full border border-zinc-200 object-cover" />
                  ) : (
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">
                      {(name || username || "?").slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  {profilePic && /whatsapp|pps\.whatsapp\.net/i.test(profilePic) && (
                    <span
                      title="Foto obtida do WhatsApp"
                      aria-label="Foto obtida do WhatsApp"
                      className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-emerald-500 text-white shadow-xs"
                    >
                      <WhatsAppIcon className="h-3 w-3" />
                    </span>
                  )}
                  {profilePic && !/whatsapp|pps\.whatsapp\.net/i.test(profilePic) && /instagram|cdninstagram|fbcdn/i.test(profilePic) && (
                    <span
                      title="Foto obtida do Instagram"
                      aria-label="Foto obtida do Instagram"
                      className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-pink-500 text-white shadow-xs"
                    >
                      <InstagramIcon className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRecoverPhoto}
                    disabled={fetchingPhoto}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
                  >
                    {fetchingPhoto ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                    Recuperar foto (WA/IG)
                  </button>
                  {profilePic && /whatsapp|pps\.whatsapp\.net/i.test(profilePic) && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700">
                      <WhatsAppIcon className="h-3 w-3" /> Foto do WhatsApp
                    </span>
                  )}
                  {profilePic && !/whatsapp|pps\.whatsapp\.net/i.test(profilePic) && /instagram|cdninstagram|fbcdn/i.test(profilePic) && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-pink-200 bg-pink-50 px-2.5 py-1 text-[11px] font-medium text-pink-700">
                      <InstagramIcon className="h-3 w-3" /> Foto do Instagram
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="label">Nome completo *</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} className="input" required />
                </div>
                <div>
                  <label className="label">E-mail</label>
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
                </div>
                <div>
                  <label className="label">Telefone / WhatsApp</label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="5531999999999"
                    className="input font-mono"
                  />
                </div>
                <div>
                  <label className="label">Empresa</label>
                  <input value={company} onChange={(e) => setCompany(e.target.value)} className="input" />
                </div>
                <div>
                  <label className="label">Data de aniversário</label>
                  <input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} className="input" />
                </div>
                <div>
                  <label className="label">Responsável</label>
                  <input value={responsible} onChange={(e) => setResponsible(e.target.value)} className="input" />
                </div>
                <div>
                  <label className="label">Origem do Lead</label>
                  <select value={leadSource} onChange={(e) => setLeadSource(e.target.value)} className="input">
                    <option value="">Selecione...</option>
                    {LEAD_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">Interesse</label>
                  <select value={interest} onChange={(e) => setInterest(e.target.value)} className="input">
                    <option value="">Selecione...</option>
                    {CONTACT_INTERESTS.map((i) => (
                      <option key={i} value={i}>
                        {i}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Endereço com CEP automático */}
              <div className="space-y-2 rounded-xl border border-zinc-200/80 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">Endereço Completo</span>
                  {cepLoading && <span className="text-[11px] text-brand-600">Buscando CEP...</span>}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
                  <div>
                    <label className="mb-0.5 block text-[11px] font-medium text-zinc-600">CEP</label>
                    <input
                      value={address.cep ?? ""}
                      onChange={(e) => handleCepChange(e.target.value)}
                      placeholder="00000000"
                      maxLength={8}
                      className="input text-xs font-mono"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-3">
                    <label className="mb-0.5 block text-[11px] font-medium text-zinc-600">Logradouro / Rua</label>
                    <input
                      value={address.street ?? ""}
                      onChange={(e) => setAddress((p) => ({ ...p, street: e.target.value }))}
                      className="input text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[11px] font-medium text-zinc-600">Número</label>
                    <input
                      value={address.number ?? ""}
                      onChange={(e) => setAddress((p) => ({ ...p, number: e.target.value }))}
                      className="input text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[11px] font-medium text-zinc-600">Complemento</label>
                    <input
                      value={address.complement ?? ""}
                      onChange={(e) => setAddress((p) => ({ ...p, complement: e.target.value }))}
                      className="input text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-0.5 block text-[11px] font-medium text-zinc-600">Bairro</label>
                    <input
                      value={address.neighborhood ?? ""}
                      onChange={(e) => setAddress((p) => ({ ...p, neighborhood: e.target.value }))}
                      className="input text-xs"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-0.5 block text-[11px] font-medium text-zinc-600">Cidade</label>
                    <input
                      value={address.city ?? ""}
                      onChange={(e) => setAddress((p) => ({ ...p, city: e.target.value }))}
                      className="input text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[11px] font-medium text-zinc-600">UF</label>
                    <input
                      value={address.state ?? ""}
                      onChange={(e) => setAddress((p) => ({ ...p, state: e.target.value.toUpperCase().slice(0, 2) }))}
                      maxLength={2}
                      className="input text-xs uppercase"
                    />
                  </div>
                </div>
              </div>

              {/* Redes Sociais + Comentários */}
              <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-zinc-200/80 p-3">
                  <span className="block text-[11px] font-bold uppercase tracking-wide text-zinc-500">Redes Sociais</span>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={social.instagram ?? (username ? `@${username}` : "")}
                      onChange={(e) => {
                        const v = e.target.value;
                        setSocial((p) => ({ ...p, instagram: v }));
                        if (!username) setUsername(v.replace(/^@/, ""));
                      }}
                      placeholder="Instagram (@usuario)"
                      className="input text-xs"
                    />
                    <input
                      value={social.linkedin ?? ""}
                      onChange={(e) => setSocial((p) => ({ ...p, linkedin: e.target.value }))}
                      placeholder="LinkedIn (URL ou usuário)"
                      className="input text-xs"
                    />
                    <input
                      value={social.facebook ?? ""}
                      onChange={(e) => setSocial((p) => ({ ...p, facebook: e.target.value }))}
                      placeholder="Facebook"
                      className="input text-xs"
                    />
                    <input
                      value={social.website ?? ""}
                      onChange={(e) => setSocial((p) => ({ ...p, website: e.target.value }))}
                      placeholder="Site / Portfolio"
                      className="input text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1.5 rounded-xl border border-zinc-200/80 p-3">
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-zinc-500">Comentários sobre o contato</label>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Observações importantes, contexto da negociação, preferências..."
                    className="input text-xs"
                  />
                </div>
              </div>

              {formError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">{formError}</div>
              )}
            </form>

            <div className="flex justify-end gap-2 border-t border-zinc-100 bg-zinc-50/80 px-6 py-3">
              <button type="button" onClick={() => setFormOpen(false)} className="btn-secondary text-xs">
                Cancelar
              </button>
              <button type="submit" form="contact-edit-form" disabled={saving} className="btn-primary text-xs">
                {saving ? "Salvando..." : "Salvar Contato"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Importar CSV / Markdown */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/55 p-4 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="Importar Contatos">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-2xl ring-1 ring-black/5">
            <div className="flex items-center justify-between border-b border-zinc-100 bg-gradient-to-r from-brand-50/70 via-white to-white px-6 py-3.5">
              <h3 className="text-sm font-semibold text-zinc-900">Importar Contatos (CSV ou Markdown)</h3>
              <button onClick={() => setImportOpen(false)} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700">
                ✕
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
              <p className="text-xs text-zinc-500">
                Envie um arquivo <code>.csv</code> ou <code>.md</code> (tabela Markdown ou lista <code>- Nome: ...</code>), ou cole o conteúdo abaixo. Colunas aceitas:{" "}
                <code>nome, email, telefone, empresa, aniversario, cep, origem, interesse, responsavel, comentarios, instagram</code>.
              </p>

              <input
                type="file"
                accept=".csv,.md,.txt"
                onChange={handleImportFile}
                className="block w-full text-xs text-zinc-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-brand-700 hover:file:bg-brand-100"
              />

              <textarea
                rows={5}
                value={importRaw}
                onChange={(e) => {
                  setImportRaw(e.target.value);
                  setParsedPreview(parseContactsImport(e.target.value));
                }}
                placeholder={`nome,email,telefone,empresa,origem,interesse\nMaria Silva,maria@empresa.com,5531999998888,Empresa X,WhatsApp,Orçamento / Proposta`}
                className="input w-full font-mono text-xs"
              />

              {parsedPreview.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-zinc-200">
                  <div className="bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-700">
                    Pré-visualização ({parsedPreview.length} contatos detectados)
                  </div>
                  <div className="max-h-40 overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead className="border-b border-zinc-200 text-zinc-500">
                        <tr>
                          <th className="px-3 py-1.5 text-left">Nome</th>
                          <th className="px-3 py-1.5 text-left">E-mail</th>
                          <th className="px-3 py-1.5 text-left">Telefone</th>
                          <th className="px-3 py-1.5 text-left">Empresa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {parsedPreview.slice(0, 10).map((r, i) => (
                          <tr key={i}>
                            <td className="px-3 py-1.5">{r.name || "—"}</td>
                            <td className="px-3 py-1.5">{r.email || "—"}</td>
                            <td className="px-3 py-1.5 font-mono">{r.phone_number || "—"}</td>
                            <td className="px-3 py-1.5">{r.company || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {importError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{importError}</div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-zinc-100 bg-zinc-50/80 px-6 py-3">
              <button type="button" onClick={() => setImportOpen(false)} className="btn-secondary text-xs">
                Cancelar
              </button>
              <button
                type="button"
                disabled={importing || parsedPreview.length === 0}
                onClick={handleConfirmImport}
                className="btn-primary text-xs"
              >
                {importing ? "Importando..." : `Importar ${parsedPreview.length} contato(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Enviar Mensagem Direta via WhatsApp + Seletor de Templates */}
      {waModalContact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/55 p-4 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="Enviar Mensagem via WhatsApp">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-2xl ring-1 ring-black/5">
            <div className="flex items-center justify-between border-b border-zinc-100 bg-gradient-to-r from-emerald-50/70 via-white to-white px-6 py-3.5">
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-emerald-600" />
                <h3 className="text-sm font-semibold text-zinc-900">Enviar Mensagem via WhatsApp</h3>
              </div>
              <button
                type="button"
                onClick={() => setWaModalContact(null)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                ✕
              </button>
            </div>

            <form id="wa-direct-form" onSubmit={handleSendDirectWa} className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-500">Nome do contato</label>
                  <div className="mt-0.5 text-sm font-bold text-zinc-900">
                    {waModalContact.name || (waModalContact.username ? `@${waModalContact.username}` : "Sem nome")}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-zinc-500">Telefone (DDI + DDD)</label>
                  <input
                    type="text"
                    value={waPhone}
                    onChange={(e) => setWaPhone(e.target.value)}
                    placeholder="5531999999999"
                    className="input w-full font-mono text-xs"
                    required
                  />
                </div>
              </div>

              <div className={`grid gap-3 ${waSenders.length > 1 ? "sm:grid-cols-2" : ""}`}>
                {waSenders.length > 1 && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-700">Enviar pelo número:</label>
                    <select value={waSenderId} onChange={(e) => setWaSenderId(e.target.value)} className="input w-full text-xs">
                      {waSenders.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="flex items-center gap-1 text-xs font-semibold text-zinc-700">
                      <FileText className="h-3.5 w-3.5 text-brand-600" /> Template rápido
                    </label>
                    <a href="/app/templates" className="text-[11px] text-brand-600 hover:underline">
                      Gerenciar
                    </a>
                  </div>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedTemplateId(id);
                      const tpl = waTemplates.find((t) => t.id === id);
                      if (tpl) {
                        setWaMsg(
                          applyTemplateVariables(tpl.content, {
                            ...waModalContact,
                            phone_number: waPhone || waModalContact.phone_number,
                          }),
                        );
                      }
                    }}
                    className="input w-full text-xs"
                  >
                    <option value="">
                      {waTemplates.length > 0 ? "Selecione um template..." : "Nenhum template cadastrado"}
                    </option>
                    {waTemplates.map((t) => (
                      <option key={t.id} value={t.id}>
                        [{t.category}] {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">Mensagem</label>
                <textarea
                  rows={4}
                  value={waMsg}
                  onChange={(e) => setWaMsg(e.target.value)}
                  placeholder="Digite sua mensagem..."
                  className="input w-full text-sm"
                  required
                />
              </div>

              {waResult && (
                <div
                  className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${
                    waResult.ok
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-red-200 bg-red-50 text-red-800"
                  }`}
                >
                  {waResult.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  )}
                  <span>{waResult.text}</span>
                </div>
              )}
            </form>

            <div className="flex justify-end gap-2 border-t border-zinc-100 bg-zinc-50/80 px-6 py-3">
              <button type="button" onClick={() => setWaModalContact(null)} className="btn-secondary text-xs">
                Fechar
              </button>
              <button
                type="submit"
                form="wa-direct-form"
                disabled={sendingWa}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {sendingWa ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Enviando...
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" /> Enviar WhatsApp
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Transferir Contato */}
      {transferContact && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-900">Transferir Contato</h3>
              <button type="button" onClick={() => setTransferContact(null)} className="text-zinc-400 hover:text-zinc-700">
                ✕
              </button>
            </div>
            <p className="text-xs text-zinc-600">
              Selecione o profissional que assumirá a carteira de{" "}
              <span className="font-semibold text-zinc-900">
                {transferContact.name || transferContact.username || formatPhone(transferContact.phone_number)}
              </span>.
            </p>
            <form onSubmit={handleTransferSubmit} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-700">Profissional de destino</label>
                <select
                  value={transferTargetId}
                  onChange={(e) => setTransferTargetId(e.target.value)}
                  required
                  className="input w-full text-sm"
                >
                  <option value="">Selecione um profissional...</option>
                  {teamMembers.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.display_name || m.email || m.user_id}
                      {m.job_title ? ` (${m.job_title})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setTransferContact(null)} className="btn-secondary text-xs">
                  Cancelar
                </button>
                <button type="submit" disabled={transferring || !transferTargetId} className="btn-primary text-xs">
                  {transferring ? "Transferindo..." : "Confirmar transferência"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="rounded-lg bg-zinc-50 px-3 py-2 border border-zinc-100">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">{label}</div>
      <div className="mt-0.5 font-medium text-zinc-800 break-words">{value || "—"}</div>
    </div>
  );
}
