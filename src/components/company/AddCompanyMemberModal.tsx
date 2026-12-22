"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Copy,
  Crop,
  Mail,
  ShieldCheck,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import { CenteredModalPortal } from "@/components/layout/CenteredModalPortal";
import { Field } from "@/components/ui/Modal";
import { LogoCropModal } from "@/components/company/LogoCropModal";
import { RichTextBioEditor } from "@/components/company/RichTextBioEditor";
import { AddressCepFields, type ProfileAddressState } from "@/components/company/AddressCepFields";
import { inviteCompanyMemberAction } from "@/app/app/company/invite-actions";
import { formatCpf, isValidCpf } from "@/lib/company/profile-fields";
import { PROFILES, type AccessProfile } from "@/lib/crm/rbac";
import type { AccessibleCompany } from "@/lib/company/rules";

const DEFAULT_ROLE_OPTIONS = [
  "Administrador Global",
  "CEO / Presidente",
  "Diretor",
  "Gerente",
  "Coordenador",
  "Supervisor",
  "Analista Comercial",
  "Especialista / Analista",
  "Atendente / Assistente",
];

export interface AddMemberOption {
  user_id: string;
  display_name: string | null;
  email: string | null;
  job_title: string | null;
  access_profile: string;
  status: string;
}

export interface AddTeamOption {
  id: string;
  name: string;
}

export function AddCompanyMemberModal({
  open,
  onClose,
  companyWorkspaceId,
  companyName,
  companySlug,
  teams,
  members,
  accessibleCompanies = [],
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  companyWorkspaceId: string;
  companyName: string;
  companySlug?: string | null;
  teams: AddTeamOption[];
  members: AddMemberOption[];
  accessibleCompanies?: AccessibleCompany[];
  onCreated?: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [createdInfo, setCreatedInfo] = useState<{
    emailSent: boolean;
    emailError?: string;
    confirmUrl: string;
    loginUrl: string;
    email: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [cropState, setCropState] = useState<{
    src: string;
    naturalSize?: { w: number; h: number } | null;
  } | null>(null);

  const [form, setForm] = useState({
    full_name: "",
    email: "",
    phone: "",
    cpf: "",
    avatar_url: "",
    department: "",
    job_title: "",
    manager_user_id: "",
    default_entry_mode: companyWorkspaceId,
    bio: "",
    access_profile: "analista" as AccessProfile,
    team_id: "",
  });

  const [address, setAddress] = useState<ProfileAddressState>({
    address_cep: "",
    address_street: "",
    address_number: "",
    address_complement: "",
    address_neighborhood: "",
    address_city: "",
    address_state: "",
  });

  const roleSuggestions = Array.from(
    new Set([
      ...DEFAULT_ROLE_OPTIONS,
      ...members.map((m) => m.job_title).filter((v): v is string => !!v?.trim()),
    ]),
  );

  const deptOptions = Array.from(
    new Set(teams.map((t) => t.name).filter((v) => !!v?.trim())),
  );

  function resetForm() {
    setForm({
      full_name: "",
      email: "",
      phone: "",
      cpf: "",
      avatar_url: "",
      department: "",
      job_title: "",
      manager_user_id: "",
      default_entry_mode: companyWorkspaceId,
      bio: "",
      access_profile: "analista",
      team_id: "",
    });
    setAddress({
      address_cep: "",
      address_street: "",
      address_number: "",
      address_complement: "",
      address_neighborhood: "",
      address_city: "",
      address_state: "",
    });
    setMsg(null);
    setCreatedInfo(null);
    setCopied(false);
  }

  function handleClose() {
    resetForm();
    onClose();
  }

  function handleAvatarFile(file?: File) {
    if (!file) return;
    setMsg(null);
    if (file.size > 5 * 1024 * 1024) {
      setMsg({ ok: false, text: "A imagem deve ter no máximo 5 MB." });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      if (!dataUrl) return;
      const img = new Image();
      img.onload = () => {
        setCropState({ src: dataUrl, naturalSize: { w: img.naturalWidth, h: img.naturalHeight } });
      };
      img.onerror = () => setMsg({ ok: false, text: "Não foi possível ler a imagem selecionada." });
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);

    if (!form.full_name.trim()) {
      setMsg({ ok: false, text: "Informe o nome completo do profissional." });
      return;
    }
    if (!form.email.trim() || !form.email.includes("@")) {
      setMsg({ ok: false, text: "Informe um e-mail válido." });
      return;
    }
    if (form.cpf.trim() && !isValidCpf(form.cpf)) {
      setMsg({ ok: false, text: "CPF inválido. Confira os dígitos ou deixe em branco (opcional)." });
      return;
    }

    start(async () => {
      const res = await inviteCompanyMemberAction({
        full_name: form.full_name,
        email: form.email,
        phone: form.phone,
        cpf: form.cpf,
        avatar_url: form.avatar_url,
        department: form.department,
        job_title: form.job_title,
        manager_user_id: form.manager_user_id || null,
        default_entry_mode: form.default_entry_mode || companyWorkspaceId,
        bio: form.bio,
        ...address,
        access_profile: form.access_profile,
        team_id: form.team_id || null,
      });

      if (!res.ok) {
        setMsg({ ok: false, text: res.error || "Não foi possível cadastrar o profissional." });
        return;
      }
      if (!res.data) {
        setMsg({ ok: false, text: "Não foi possível cadastrar o profissional." });
        return;
      }

      setCreatedInfo({
        emailSent: res.data.emailSent,
        emailError: res.data.emailError,
        confirmUrl: res.data.confirmUrl,
        loginUrl: res.data.loginUrl,
        email: form.email.trim().toLowerCase(),
      });
      setMsg({
        ok: true,
        text: res.data.emailSent
          ? `Profissional cadastrado! E-mail de confirmação enviado para ${form.email.trim().toLowerCase()}.`
          : "Profissional cadastrado! Porém não foi possível enviar o e-mail automaticamente — copie o link abaixo.",
      });
      router.refresh();
      onCreated?.();
    });
  }

  return (
    <CenteredModalPortal open={open} onClose={handleClose} maxWidthClass="max-w-3xl">
      <div className="flex items-start justify-between border-b border-cyan-electric/25 bg-navy-900 px-6 py-4 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-cyan-electric ring-1 ring-cyan-electric/30">
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Adicionar Profissional</h2>
            <p className="text-xs text-gray-300">
              Novo usuário para <strong>{companyName}</strong>
              {companySlug ? ` (/${companySlug})` : ""}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleClose}
          className="rounded-lg p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white"
          aria-label="Fechar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {createdInfo ? (
        <div className="space-y-4 p-6">
          <div
            className={`flex items-start gap-3 rounded-xl border p-4 text-xs ${
              createdInfo.emailSent
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            {createdInfo.emailSent ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            ) : (
              <Mail className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            )}
            <div className="space-y-1">
              <p className="font-bold">
                {createdInfo.emailSent
                  ? "Convite enviado com sucesso!"
                  : "Usuário criado — e-mail pendente de envio"}
              </p>
              <p>
                {createdInfo.emailSent
                  ? `Enviamos o link de confirmação e definição de senha para ${createdInfo.email}.`
                  : createdInfo.emailError || "Verifique as configurações de SMTP/Resend."}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 space-y-2 text-xs">
            <p className="font-semibold text-zinc-800">Link de confirmação de conta e cadastro de senha:</p>
            <div className="flex items-center gap-2">
              <input
                readOnly
                className="input flex-1 bg-white text-[11px] font-mono"
                value={createdInfo.confirmUrl}
              />
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(createdInfo.confirmUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="btn-secondary shrink-0 text-xs"
              >
                <Copy className="h-3.5 w-3.5" /> {copied ? "Copiado!" : "Copiar"}
              </button>
            </div>
            <p className="pt-1 text-[11px] text-zinc-500">
              Após confirmar e definir a senha, o profissional será direcionado para:{" "}
              <strong className="text-zinc-700">{createdInfo.loginUrl}</strong>
            </p>
          </div>

          <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3">
            <button type="button" onClick={resetForm} className="btn-secondary text-xs">
              Cadastrar outro
            </button>
            <button type="button" onClick={handleClose} className="btn-primary text-xs">
              Concluir
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome completo *">
              <input
                required
                className="input w-full"
                placeholder="Ex.: Laila Pereira"
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              />
            </Field>
            <Field label="E-mail *">
              <input
                required
                type="email"
                className="input w-full"
                placeholder="nome@empresa.com.br"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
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
            <Field label="CPF (opcional)">
              <input
                className="input w-full"
                placeholder="000.000.000-00"
                maxLength={14}
                value={form.cpf}
                onChange={(e) => setForm({ ...form, cpf: formatCpf(e.target.value) })}
              />
            </Field>

            {/* Foto 1:1 */}
            <div className="sm:col-span-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  {form.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={form.avatar_url}
                      alt={form.full_name || "Foto"}
                      className="h-12 w-12 shrink-0 rounded-xl border border-zinc-200 bg-white object-cover"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-brand-600">
                      <UserPlus className="h-5 w-5" />
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-semibold text-zinc-800">Foto do Profissional (1:1)</p>
                    <p className="text-[11px] text-zinc-500">Envie uma imagem ou informe uma URL.</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {form.avatar_url && (
                    <button
                      type="button"
                      onClick={() => setCropState({ src: form.avatar_url, naturalSize: null })}
                      className="btn-secondary text-xs"
                    >
                      <Crop className="h-3.5 w-3.5" /> Ajustar / Cortar
                    </button>
                  )}
                  <label className="btn-secondary cursor-pointer text-xs">
                    <Upload className="h-3.5 w-3.5" /> Enviar foto
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        handleAvatarFile(e.target.files?.[0]);
                        e.currentTarget.value = "";
                      }}
                    />
                  </label>
                </div>
              </div>
              <Field label="Ou informe a URL da foto">
                <input
                  className="input w-full bg-white text-xs"
                  placeholder="https://..."
                  value={form.avatar_url}
                  onChange={(e) => setForm({ ...form, avatar_url: e.target.value })}
                />
              </Field>
            </div>

            {/* Perfil de Acesso (RBAC) & Equipe */}
            <div className="sm:col-span-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-sky-950">
                <ShieldCheck className="h-4 w-4 text-sky-700" />
                Permissão na Plataforma (RBAC)
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Perfil de Acesso *" hint="Define o nível de permissão nos módulos da plataforma.">
                  <select
                    required
                    className="input w-full bg-white"
                    value={form.access_profile}
                    onChange={(e) => setForm({ ...form, access_profile: e.target.value as AccessProfile })}
                  >
                    {PROFILES.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.name} — {p.description}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Equipe / Fila principal" hint="Vínculo operacional opcional.">
                  <select
                    className="input w-full bg-white"
                    value={form.team_id}
                    onChange={(e) => setForm({ ...form, team_id: e.target.value })}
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
            </div>

            <Field label="Departamento" hint="Área à qual o cargo está vinculado.">
              <select
                className="input w-full"
                value={form.department}
                onChange={(e) => setForm({ ...form, department: e.target.value })}
              >
                <option value="">Selecionar departamento</option>
                {deptOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Cargo (papel na empresa)" hint="Ex.: Analista Comercial, Gerente, Diretor.">
              <input
                list="nx-job-title-suggestions"
                className="input w-full"
                placeholder="Selecione ou digite o cargo"
                value={form.job_title}
                onChange={(e) => setForm({ ...form, job_title: e.target.value })}
              />
              <datalist id="nx-job-title-suggestions">
                {roleSuggestions.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </Field>

            <div className="sm:col-span-2">
              <Field label="Gestor do profissional (cargos acima na hierarquia)">
                <select
                  className="input w-full"
                  value={form.manager_user_id}
                  onChange={(e) => setForm({ ...form, manager_user_id: e.target.value })}
                >
                  <option value="">Sem gestor atribuído</option>
                  {members
                    .filter((m) => m.status !== "removed")
                    .map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {m.display_name || m.email || m.user_id} {m.job_title ? `— ${m.job_title}` : ""}
                      </option>
                    ))}
                </select>
              </Field>
            </div>

            <div className="sm:col-span-2">
              <Field
                label="Modo de entrada padrão ao fazer login"
                hint="Define qual visão abre automaticamente ao acessar a plataforma."
              >
                <select
                  className="input w-full"
                  value={form.default_entry_mode}
                  onChange={(e) => setForm({ ...form, default_entry_mode: e.target.value })}
                >
                  <option value={companyWorkspaceId}>Empresa: {companyName}</option>
                  {accessibleCompanies
                    .filter((c) => c.workspaceId !== companyWorkspaceId)
                    .map((c) => (
                      <option key={c.workspaceId} value={c.workspaceId}>
                        Empresa: {c.tradeName || c.name}
                      </option>
                    ))}
                </select>
              </Field>
            </div>

            {/* Endereço completo com CEP */}
            <AddressCepFields value={address} onChange={setAddress} />

            {/* Biografia rica */}
            <div className="sm:col-span-2">
              <Field
                label="Apresentação profissional — Biografia"
                hint="Use a barra de ferramentas para formatar texto, escolher fontes, tamanhos, cores, listas e alinhamento."
              >
                <RichTextBioEditor
                  value={form.bio}
                  onChange={(html) => setForm((prev) => ({ ...prev, bio: html }))}
                />
              </Field>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-[11px] leading-relaxed text-zinc-600">
            Ao cadastrar, enviaremos automaticamente um e-mail para o profissional com o link de confirmação de conta e cadastro de senha. Após confirmar, ele será direcionado para a página personalizada de login de <strong>{companyName}</strong>.
          </div>

          {msg && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                msg.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-red-200 bg-red-50 text-red-700"
              }`}
            >
              {msg.text}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3">
            <button type="button" onClick={handleClose} className="btn-secondary text-xs">
              Cancelar
            </button>
            <button type="submit" disabled={pending} className="btn-primary text-xs">
              <UserPlus className="h-3.5 w-3.5" />
              {pending ? "Cadastrando e enviando convite…" : "Cadastrar e enviar convite"}
            </button>
          </div>
        </form>
      )}

      {cropState && (
        <LogoCropModal
          src={cropState.src}
          initialFormat="square"
          naturalSize={cropState.naturalSize}
          onCancel={() => setCropState(null)}
          onConfirm={(dataUrl) => {
            setForm((prev) => ({ ...prev, avatar_url: dataUrl }));
            setCropState(null);
          }}
        />
      )}
    </CenteredModalPortal>
  );
}
