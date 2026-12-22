"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Crop, KeyRound, Lock, Save, ShieldCheck, Upload, UserCircle, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { saveUserProfileAction } from "@/app/app/company/multi-company-actions";
import { MfaSetupCard } from "@/components/company/MfaSetupCard";
import { LogoCropModal } from "@/components/company/LogoCropModal";
import { RichTextBioEditor } from "@/components/company/RichTextBioEditor";
import { AddressCepFields, type ProfileAddressState } from "@/components/company/AddressCepFields";
import { formatCpf, isValidCpf } from "@/lib/company/profile-fields";
import type { AccessibleCompany, UserProfileRecord } from "@/lib/company/rules";
import { Field } from "@/components/ui/Modal";
import { CenteredModalPortal } from "./CenteredModalPortal";

export { CenteredModalPortal };

export interface CompanyRoleMemberOption {
  user_id: string;
  display_name: string | null;
  email: string | null;
  job_title: string | null;
  access_profile: string;
  status: string;
}

const ROLE_HIERARCHY: Array<{ label: string; level: number }> = [
  { label: "Administrador Global", level: 7 },
  { label: "CEO / Presidente", level: 7 },
  { label: "Diretor", level: 6 },
  { label: "Gerente", level: 5 },
  { label: "Coordenador", level: 4 },
  { label: "Supervisor", level: 3 },
  { label: "Especialista / Analista", level: 2 },
  { label: "Atendente / Assistente", level: 1 },
];

export function getRoleLevel(jobTitle?: string | null, accessProfile?: string | null): number {
  const title = (jobTitle || "").toLowerCase();
  if (/administrador global|ceo|presidente|sócio|socio/.test(title)) return 7;
  if (/diretor/.test(title)) return 6;
  if (/gerente/.test(title)) return 5;
  if (/coordenador/.test(title)) return 4;
  if (/supervisor|líder|lider/.test(title)) return 3;
  if (/analista|especialista|consultor/.test(title)) return 2;
  if (/atendente|assistente|estagi/.test(title)) return 1;

  const p = (accessProfile || "").toLowerCase();
  if (p === "administrador") return 6;
  if (p === "diretor") return 6;
  if (p === "gerente") return 5;
  return 1;
}

export function UserProfileModal({
  open,
  onClose,
  profile,
  departments,
  members,
  currentUserId,
  accessibleCompanies = [],
  isWorkspaceAdmin = false,
}: {
  open: boolean;
  onClose: () => void;
  profile: UserProfileRecord;
  departments: string[];
  members: CompanyRoleMemberOption[];
  currentUserId: string;
  accessibleCompanies?: AccessibleCompany[];
  isWorkspaceAdmin?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cropState, setCropState] = useState<{ src: string; naturalSize?: { w: number; h: number } | null } | null>(null);
  const [form, setForm] = useState({
    full_name: profile.full_name || "",
    email: profile.email || "",
    company_name: profile.company_name || "",
    job_title: profile.job_title || "",
    department: profile.department || "",
    avatar_url: profile.avatar_url || "",
    bio: profile.bio || "",
    phone: profile.phone || "",
    cpf: profile.cpf || "",
    manager_user_id: profile.manager_user_id || "",
    default_entry_mode: profile.default_entry_mode || "",
  });
  const [address, setAddress] = useState<ProfileAddressState>({
    address_cep: profile.address_cep || "",
    address_street: profile.address_street || "",
    address_number: profile.address_number || "",
    address_complement: profile.address_complement || "",
    address_neighborhood: profile.address_neighborhood || "",
    address_city: profile.address_city || "",
    address_state: profile.address_state || "",
  });

  useEffect(() => {
    if (open) {
      setMsg(null);
      setForm({
        full_name: profile.full_name || "",
        email: profile.email || "",
        company_name: profile.company_name || "",
        job_title: profile.job_title || "",
        department: profile.department || "",
        avatar_url: profile.avatar_url || "",
        bio: profile.bio || "",
        phone: profile.phone || "",
        cpf: profile.cpf || "",
        manager_user_id: profile.manager_user_id || "",
        default_entry_mode: profile.default_entry_mode || "",
      });
      setAddress({
        address_cep: profile.address_cep || "",
        address_street: profile.address_street || "",
        address_number: profile.address_number || "",
        address_complement: profile.address_complement || "",
        address_neighborhood: profile.address_neighborhood || "",
        address_city: profile.address_city || "",
        address_state: profile.address_state || "",
      });
    }
  }, [open, profile]);

  const roleOptions = Array.from(
    new Set([
      ...ROLE_HIERARCHY.map((r) => r.label),
      ...members.map((m) => m.job_title).filter((v): v is string => !!v?.trim()),
      ...(form.job_title ? [form.job_title] : []),
    ]),
  );

  const deptOptions = Array.from(
    new Set([
      ...departments.filter((d) => !!d?.trim()),
      ...(form.department ? [form.department] : []),
    ]),
  );

  const myLevel = getRoleLevel(form.job_title, null);
  const eligibleManagers = members.filter((m) => {
    if (m.user_id === currentUserId || m.status === "removed") return false;
    return getRoleLevel(m.job_title, m.access_profile) > myLevel;
  });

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
      img.onerror = () => {
        setMsg({ ok: false, text: "Não foi possível ler a imagem selecionada." });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }

  function handleSave() {
    setMsg(null);
    if (form.cpf.trim() && !isValidCpf(form.cpf)) {
      setMsg({ ok: false, text: "CPF inválido. Confira os dígitos ou deixe em branco (opcional)." });
      return;
    }
    start(async () => {
      const res = await saveUserProfileAction({
        ...form,
        ...address,
        manager_user_id: form.manager_user_id || null,
        default_entry_mode: form.default_entry_mode || null,
      });
      if (!res.ok) {
        setMsg({ ok: false, text: res.error || "Não foi possível salvar." });
        return;
      }
      setMsg({ ok: true, text: "Perfil atualizado com sucesso." });
      router.refresh();
    });
  }

  return (
    <CenteredModalPortal open={open} onClose={onClose} maxWidthClass="max-w-2xl">
      <div className="flex items-start justify-between border-b border-cyan-electric/25 bg-navy-900 px-6 py-4 text-white">
        <div className="flex items-center gap-3">
          {form.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={form.avatar_url} alt={form.full_name} className="h-10 w-10 rounded-xl border border-white/20 object-cover" />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-cyan-electric ring-1 ring-cyan-electric/30">
              <UserCircle className="h-6 w-6" />
            </div>
          )}
          <div>
            <h2 className="text-base font-bold text-white">Meu Perfil Profissional</h2>
            <p className="text-xs text-gray-300">Informações pessoais e vínculo organizacional</p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white" aria-label="Fechar perfil">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4 p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome completo *">
            <input className="input w-full" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          </Field>
          <Field label="E-mail *">
            <input type="email" className="input w-full" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Telefone / WhatsApp">
            <input className="input w-full" placeholder="(13) 99999-9999" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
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
          <div className="sm:col-span-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                {form.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={form.avatar_url}
                    alt={form.full_name}
                    className="h-12 w-12 shrink-0 rounded-xl border border-zinc-200 bg-white object-cover"
                  />
                ) : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-brand-600">
                    <UserCircle className="h-6 w-6" />
                  </div>
                )}
                <div>
                  <p className="text-xs font-semibold text-zinc-800">Foto do Profissional (1:1)</p>
                  <p className="text-[11px] text-zinc-500">Envie uma imagem ou cole um link e ajuste o recorte quadrado.</p>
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
          <div className="sm:col-span-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-sky-950">
            <p>
              <strong>Cargo</strong> é o papel exercido pelo profissional dentro da empresa, vinculado ao seu departamento (ex.: Diretor, Gerente, Analista).
            </p>
            <p className="mt-1">
              <strong>Perfil de Acesso</strong> define o nível de acesso e permissão às informações e módulos da plataforma — configurado exclusivamente pelo Administrador da Empresa em <em>Pessoas &amp; RBAC</em>.
            </p>
          </div>
          <Field label="Departamento" hint="Área/equipe à qual o cargo está vinculado.">
            <select className="input w-full" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
              <option value="">Selecionar departamento</option>
              {deptOptions.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </Field>
          <Field label="Cargo (papel na empresa)" hint="Função profissional ligada ao departamento.">
            <select className="input w-full" value={form.job_title} onChange={(e) => setForm({ ...form, job_title: e.target.value })}>
              <option value="">Selecionar cargo</option>
              {roleOptions.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Gestor do profissional (cargos acima na hierarquia)">
              <select
                className="input w-full"
                value={form.manager_user_id}
                onChange={(e) => setForm({ ...form, manager_user_id: e.target.value })}
              >
                <option value="">Sem gestor atribuído</option>
                {eligibleManagers.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.display_name || m.email || m.user_id} {m.job_title ? `— ${m.job_title}` : ""}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label="Modo de entrada padrão ao fazer login" hint="Define qual visão abre automaticamente ao acessar a plataforma.">
              <select
                className="input w-full"
                value={form.default_entry_mode}
                onChange={(e) => setForm({ ...form, default_entry_mode: e.target.value })}
              >
                <option value="">Última seleção utilizada</option>
                {isWorkspaceAdmin && (
                  <option value="workspace">Modo Workspace (Todas as empresas agrupadas)</option>
                )}
                {accessibleCompanies.map((c) => (
                  <option key={c.workspaceId} value={c.workspaceId}>
                    Empresa: {c.tradeName || c.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <AddressCepFields value={address} onChange={setAddress} />
          <div className="sm:col-span-2">
            <Field label="Apresentação profissional — Biografia" hint="Use a barra de ferramentas para formatar texto, escolher fontes, tamanhos, cores, listas e alinhamento.">
              <RichTextBioEditor
                value={form.bio}
                onChange={(html) => setForm((prev) => ({ ...prev, bio: html }))}
              />
            </Field>
          </div>
        </div>

        {msg && (
          <div className={`rounded-lg border px-3 py-2 text-xs font-medium ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}>
            {msg.text}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3">
          <button type="button" onClick={onClose} className="btn-secondary text-xs">
            Fechar
          </button>
          <button type="button" disabled={pending} onClick={handleSave} className="btn-primary text-xs">
            <Save className="h-3.5 w-3.5" /> Salvar Perfil
          </button>
        </div>
      </div>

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

export function UserSecurityModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function updatePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwdMsg(null);
    if (newPassword.length < 6) {
      setPwdMsg({ ok: false, text: "A nova senha deve ter pelo menos 6 caracteres." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdMsg({ ok: false, text: "A confirmação da senha não confere." });
      return;
    }
    setSavingPwd(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setPwdMsg({ ok: false, text: error.message });
      } else {
        setPwdMsg({ ok: true, text: "Senha atualizada com sucesso." });
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch {
      setPwdMsg({ ok: false, text: "Erro ao atualizar senha." });
    } finally {
      setSavingPwd(false);
    }
  }

  return (
    <CenteredModalPortal open={open} onClose={onClose} maxWidthClass="max-w-2xl">
      <div className="flex items-start justify-between border-b border-cyan-electric/25 bg-navy-900 px-6 py-4 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-cyan-electric ring-1 ring-cyan-electric/30">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Segurança da Conta</h2>
            <p className="text-xs text-gray-300">Alteração de senha e métodos de autenticação</p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white" aria-label="Fechar segurança">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-5 p-5">
        <form onSubmit={updatePassword} className="card space-y-3 p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-900">
            <KeyRound className="h-4 w-4 text-brand-600" />
            Alterar Senha de Acesso
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nova senha">
              <input
                type="password"
                minLength={6}
                className="input w-full"
                placeholder="Mínimo 6 caracteres"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </Field>
            <Field label="Confirmar nova senha">
              <input
                type="password"
                minLength={6}
                className="input w-full"
                placeholder="Repita a nova senha"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </Field>
          </div>
          {pwdMsg && (
            <div className={`rounded-lg border px-3 py-2 text-xs font-medium ${pwdMsg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}>
              {pwdMsg.text}
            </div>
          )}
          <button type="submit" disabled={savingPwd} className="btn-primary text-xs">
            <Lock className="h-3.5 w-3.5" /> {savingPwd ? "Atualizando…" : "Atualizar Senha"}
          </button>
        </form>

        <MfaSetupCard />
      </div>
    </CenteredModalPortal>
  );
}
