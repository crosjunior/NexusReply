"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  UserCircle,
  User,
  Briefcase,
  Building2,
  Phone,
  FileText,
  Camera,
  ShieldCheck,
  Lock,
  Loader2,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  type LucideIcon,
} from "lucide-react";
import { saveUserProfileAction } from "@/app/app/company/multi-company-actions";
import { RichTextBioEditor } from "@/components/company/RichTextBioEditor";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { computeProfileCompleteness, type UserProfileRecord } from "@/lib/company/rules";
import { toTenantHref } from "@/lib/company/slug";

interface ProfilePageClientProps {
  profile: UserProfileRecord;
  departments: string[];
  jobTitles: string[];
  accessProfileLabel: string;
  accessProfileDescription?: string | null;
  activeSlug?: string | null;
  isOnboarding?: boolean;
}

const STEP_ICON_MAP: Record<string, LucideIcon> = {
  full_name: User,
  job_title: Briefcase,
  department: Building2,
  phone: Phone,
  avatar_url: Camera,
  bio: FileText,
};

export function ProfilePageClient({
  profile,
  departments,
  jobTitles,
  accessProfileLabel,
  accessProfileDescription,
  activeSlug,
  isOnboarding = false,
}: ProfilePageClientProps) {
  const router = useRouter();
  const [fullName, setFullName] = useState(profile.full_name || "");
  const [email] = useState(profile.email || "");
  const [jobTitle, setJobTitle] = useState(profile.job_title || "");
  const [department, setDepartment] = useState(profile.department || "");
  const [phone, setPhone] = useState(profile.phone || "");
  const [avatarUrl, setAvatarUrl] = useState(profile.avatar_url || "");
  const [bio, setBio] = useState(profile.bio || "");
  const [publicConsent, setPublicConsent] = useState(Boolean(profile.public_profile_consent));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const completeness = useMemo(
    () =>
      computeProfileCompleteness({
        full_name: fullName,
        job_title: jobTitle,
        department,
        phone,
        avatar_url: avatarUrl,
        bio,
      }),
    [fullName, jobTitle, department, phone, avatarUrl, bio],
  );

  const initials = (fullName || email || "U")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  const handleAvatarUpload = (file?: File) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setMsg({ ok: false, text: "A imagem deve ter no máximo 2 MB." });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setAvatarUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = (goToDashboard = false) => {
    setMsg(null);
    if (!fullName.trim()) {
      setMsg({ ok: false, text: "Informe seu nome completo." });
      return;
    }
    if (!jobTitle.trim()) {
      setMsg({ ok: false, text: "Selecione seu cargo/função na lista oficial da empresa." });
      return;
    }
    startTransition(async () => {
      const res = await saveUserProfileAction({
        full_name: fullName.trim(),
        email,
        company_name: profile.company_name ?? undefined,
        job_title: jobTitle.trim(),
        department: department.trim(),
        phone: phone.trim(),
        avatar_url: avatarUrl.trim(),
        bio,
        manager_user_id: profile.manager_user_id ?? null,
        default_entry_mode: profile.default_entry_mode ?? null,
        public_profile_consent: publicConsent,
        mark_profile_completed: true,
      });
      if (!res.ok) {
        setMsg({ ok: false, text: res.error });
        return;
      }
      setMsg({ ok: true, text: "Perfil profissional salvo com sucesso!" });
      router.refresh();
      if (goToDashboard) {
        router.push(toTenantHref("/app", activeSlug));
      }
    });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-8">
      {isOnboarding && (
        <div className="flex items-start gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-4 text-sm text-navy-900 dark:border-brand-500/30 dark:bg-brand-500/15 dark:text-white">
          <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-brand-600 dark:text-cyan-electric" />
          <div>
            <p className="font-bold">Quase pronto! Complete seu perfil profissional</p>
            <p className="mt-0.5 text-xs text-gray-700 dark:text-gray-300">
              Preencha seu cargo, departamento, telefone/WhatsApp corporativo, foto e mini-bio. Esses dados identificam você para a equipe e nas confirmações de reunião com clientes.
            </p>
          </div>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 bg-navy-900 px-6 py-5 text-white dark:border-gray-800">
          <div className="flex items-center gap-4">
            <div className="relative h-16 w-16 shrink-0">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={fullName || "Foto de perfil"}
                  className="h-16 w-16 rounded-2xl border-2 border-cyan-electric/40 object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-white/20 bg-white/10 text-xl font-bold text-white">
                  {initials || <UserCircle className="h-8 w-8" />}
                </div>
              )}
              <label
                title="Alterar foto"
                className="absolute -bottom-1 -right-1 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-brand-500 text-white shadow-sm transition hover:bg-brand-600"
              >
                <Camera className="h-3.5 w-3.5" />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => handleAvatarUpload(e.target.files?.[0])}
                />
              </label>
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">Meu Perfil Profissional</h1>
              <p className="text-xs text-white/75">{email}</p>
            </div>
          </div>

          <div className="min-w-[180px] text-right">
            <div className="flex items-center justify-end gap-2 text-xs font-semibold text-cyan-electric">
              <span>Completude do perfil</span>
              <span className="tabular-nums text-sm text-white">{completeness.percent}%</span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-cyan-electric transition-all duration-300"
                style={{ width: `${completeness.percent}%` }}
              />
            </div>
          </div>
        </div>

        <div className="space-y-6 p-6">
          {/* Tags de passos com ícones (mobile: somente ícone; telas maiores: ícone + nome) */}
          <div className="flex flex-wrap gap-2">
            {completeness.items.map((item) => {
              const Icon = STEP_ICON_MAP[item.key] ?? CheckCircle2;
              return (
                <span
                  key={item.key}
                  title={`${item.label}${item.done ? " (concluído)" : " (pendente)"}`}
                  aria-label={`${item.label}${item.done ? " (concluído)" : " (pendente)"}`}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium transition sm:py-1 ${
                    item.done
                      ? "bg-success-50 text-success-700 ring-1 ring-success-200 dark:bg-success-500/15 dark:text-success-300 dark:ring-success-500/30"
                      : "bg-gray-100 text-gray-600 ring-1 ring-gray-200 dark:bg-charcoal-800 dark:text-gray-400 dark:ring-gray-700"
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      item.done ? "text-success-600 dark:text-success-400" : "text-gray-400"
                    }`}
                  />
                  <span className="hidden sm:inline">{item.label}</span>
                  {item.done && (
                    <CheckCircle2 className="hidden h-3 w-3 text-success-600 sm:inline dark:text-success-400" />
                  )}
                </span>
              );
            })}
          </div>

          {/* Perfil de acesso (somente leitura) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-xs dark:border-gray-700 dark:bg-charcoal-950">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-cyan-electric">
                <Lock className="h-4 w-4" />
              </span>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500">
                  Perfil de acesso (somente leitura)
                </div>
                <div className="text-sm font-bold text-navy-900 dark:text-white">
                  {accessProfileLabel}
                </div>
                <p className="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                  {accessProfileDescription ? `${accessProfileDescription} ` : ""}
                  Alterável exclusivamente pelo Administrador da Empresa ou Admin Global da Plataforma.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-gray-600 ring-1 ring-gray-200 dark:bg-charcoal-800 dark:text-gray-300 dark:ring-gray-700">
              <Lock className="h-3 w-3" /> Protegido
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-gray-700 dark:text-gray-200">Nome completo *</span>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="input w-full"
                placeholder="Ex.: Ana Paula Souza"
              />
            </label>

            <div className="space-y-1 text-xs">
              <span className="block font-semibold text-gray-700 dark:text-gray-200">
                Cargo / função *
              </span>
              <SearchableSelect
                value={jobTitle}
                onChange={setJobTitle}
                options={jobTitles}
                placeholder="Selecione um cargo da empresa"
                searchPlaceholder="Digite para buscar um cargo..."
                emptyText="Nenhum cargo encontrado na lista da empresa."
                ariaLabel="Cargo ou função"
              />
            </div>

            <div className="space-y-1 text-xs">
              <span className="block font-semibold text-gray-700 dark:text-gray-200">
                Departamento / equipe
              </span>
              <SearchableSelect
                value={department}
                onChange={setDepartment}
                options={departments}
                placeholder="Selecione um departamento da empresa"
                searchPlaceholder="Digite para buscar um departamento..."
                emptyText="Nenhum departamento encontrado na lista da empresa."
                allowClear
                ariaLabel="Departamento ou equipe"
              />
            </div>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-gray-700 dark:text-gray-200">
                Telefone / WhatsApp corporativo *
              </span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="input w-full"
                placeholder="(13) 99999-9999"
              />
            </label>
          </div>

          <div className="space-y-1.5 text-xs">
            <span className="font-semibold text-gray-700 dark:text-gray-200">
              Mini-bio profissional (apresentação para clientes)
            </span>
            <RichTextBioEditor value={bio} onChange={setBio} />
          </div>

          <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-4 dark:border-brand-500/30 dark:bg-brand-500/10">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={publicConsent}
                onChange={(e) => setPublicConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
              />
              <div className="space-y-1 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-navy-900 dark:text-white">
                  <ShieldCheck className="h-4 w-4 text-brand-600 dark:text-cyan-electric" />
                  Consentimento LGPD — Exibição pública no agendamento
                </div>
                <p className="text-gray-600 dark:text-gray-300">
                  Autorizo exibir minha foto, nome, cargo, mini-bio e contato corporativo no card de apresentação das páginas de confirmação e lembretes de reunião com clientes.
                </p>
                {profile.terms_accepted_at && (
                  <p className="text-[11px] text-gray-500">
                    Termos aceitos (versão {profile.terms_version || "atual"}) em{" "}
                    {new Date(profile.terms_accepted_at).toLocaleString("pt-BR")}.
                  </p>
                )}
              </div>
            </label>
          </div>

          {msg && (
            <div
              role="status"
              className={`rounded-lg px-3 py-2 text-xs font-medium ${
                msg.ok
                  ? "border border-success-200 bg-success-50 text-success-700"
                  : "border border-error-200 bg-error-50 text-error-700"
              }`}
            >
              {msg.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 pt-4 dark:border-gray-800">
            <button
              type="button"
              onClick={() => handleSave(false)}
              disabled={pending}
              className="btn-secondary inline-flex items-center gap-2 text-xs"
            >
              {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Salvar alterações
            </button>
            <button
              type="button"
              onClick={() => handleSave(true)}
              disabled={pending}
              className="btn-primary inline-flex items-center gap-2 text-xs"
            >
              Salvar e ir para o painel
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
