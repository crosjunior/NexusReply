"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import {
  Building,
  CheckCircle2,
  Clock,
  Crop,
  ExternalLink,
  Globe,
  HelpCircle,
  KeyRound,
  Lock,
  Mail,
  Palette,
  Pencil,
  Plus,
  Save,
  Scale,
  ShieldCheck,
  Sliders,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Users,
  UserPlus,
  FolderKanban,
  X,
} from "lucide-react";
import { resendMemberInviteAction } from "@/app/app/company/invite-actions";
import { AddCompanyMemberModal } from "@/components/company/AddCompanyMemberModal";
import { useConfirm } from "@/context/ConfirmContext";
import {
  CompanySwitcherBanner,
  type CompanyGroupsData,
} from "@/components/company/GroupsAndProfileTabs";
import type {
  AccessibleCompany,
  CompanyAccessLevel,
  UserProfileRecord,
} from "@/lib/company/rules";
import {
  createPrivacyRequest,
  deleteCustomField,
  deleteQueue,
  deleteTeam,
  extractBrandFromWebsiteAction,
  saveCustomField,
  saveCompanyDepartmentsAction,
  saveCompanyLgpdAction,
  saveQueue,
  saveRoleSwitcherProfilesAction,
  saveSlaPolicy,
  saveTeam,
  seedOperationalPresets,
  updateBusinessHours,
  updateCompanyBrand,
  updateCompanyProfile,
  updateMemberAccess,
  updatePrivacyStatus,
} from "@/app/app/company/actions";
import type { TicketCategoryRow } from "@/app/app/tickets/category-actions";
import type { LogoFormat } from "@/components/company/LogoCropModal";
import { isFeatureEnabled } from "@/lib/workspace/feature-keys";
import { MAX_COMPANY_SLUG_LENGTH, normalizeCompanySlug } from "@/lib/company/slug";
import {
  ACTIONS,
  PROFILES,
  RESOURCE_LABELS,
  explain,
  type AccessProfile,
  type Action,
  type Resource,
} from "@/lib/crm/rbac";
import { fmtDateTime } from "@/lib/crm/format";
import { Badge, EmptyState, StatCard } from "@/components/ui/page";
import { Feedback, Field } from "@/components/ui/Modal";
import { CenteredModalPortal } from "@/components/layout/CenteredModalPortal";

const CompanyGroupsTab = dynamic(
  () => import("@/components/company/GroupsAndProfileTabs").then((m) => m.CompanyGroupsTab),
  { ssr: false },
);
const LogoCropModal = dynamic(
  () => import("@/components/company/LogoCropModal").then((m) => m.LogoCropModal),
  { ssr: false },
);
const WorkspaceFeaturesTab = dynamic(
  () => import("@/components/company/WorkspaceFeaturesTab").then((m) => m.WorkspaceFeaturesTab),
  { ssr: false },
);
const QualificationConfigCard = dynamic(
  () => import("@/components/company/QualificationConfigCard").then((m) => m.QualificationConfigCard),
  { ssr: false },
);
const MfaAdminCard = dynamic(
  () => import("@/components/company/MfaAdminCard").then((m) => m.MfaAdminCard),
  { ssr: false },
);
const AuditLogsPanel = dynamic(
  () => import("@/components/company/AuditLogsPanel").then((m) => m.AuditLogsPanel),
  { ssr: false },
);
const TicketCategoriesAdminTab = dynamic(
  () => import("@/components/company/TicketCategoriesAdminTab").then((m) => m.TicketCategoriesAdminTab),
  { ssr: false },
);
const WorkspaceSmtpCard = dynamic(
  () => import("@/components/settings/WorkspaceSmtpCard").then((m) => m.WorkspaceSmtpCard),
  { ssr: false },
);
const GovernanceTermsCard = dynamic(
  () => import("@/components/company/GovernanceTermsCard").then((m) => m.GovernanceTermsCard),
  { ssr: false },
);

export interface CompanyWorkspace {
  id: string;
  name: string;
  slug?: string | null;
  legal_name: string | null;
  trade_name: string | null;
  cnpj: string | null;
  segment: string | null;
  company_size: string | null;
  service_nature: string | null;
  website: string | null;
  phone: string | null;
  contact_email: string | null;
  dpo_name: string | null;
  dpo_email: string | null;
  privacy_policy_url: string | null;
  terms_url: string | null;
  timezone: string;
  brand: {
    primary_color?: string;
    secondary_color?: string;
    logo_url?: string;
    logo_format?: "square" | "rect";
    font_family?: string;
    portal_title?: string;
    portal_greeting?: string;
    support_email?: string;
    slogan?: string;
    login_bg_url?: string;
    login_bg_overlay?: number;
    login_show_right_logo?: boolean;
    login_badge_text?: string;
    login_headline?: string;
    login_description?: string;
  } | null;
  settings: ({
    business_hours?: {
      days?: number[];
      start?: string;
      end?: string;
      holidays?: string[];
    };
  } & Record<string, unknown>) | null;
}

export interface TeamRow {
  id: string;
  name: string;
  kind: string;
  description: string | null;
  capacity: number;
}

export interface QueueRow {
  id: string;
  name: string;
  description: string | null;
  channels: string[];
  is_default: boolean;
}

export interface MemberRow {
  user_id: string;
  email: string | null;
  display_name: string | null;
  job_title: string | null;
  access_profile: string;
  status: string;
  team_id: string | null;
  capacity: number;
}

export interface SlaRow {
  id: string;
  name: string;
  priority: "P1" | "P2" | "P3" | "P4";
  first_response_minutes: number;
  resolution_minutes: number;
}

export interface CustomFieldRow {
  id: string;
  object: string;
  key: string;
  label: string;
  field_type: string;
  required: boolean;
  sensitive: boolean;
  options: string[];
}

export interface PrivacyRow {
  id: string;
  requester_name: string;
  requester_email: string | null;
  type: string;
  status: string;
  due_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface AuditRow {
  id: string;
  actor_email: string | null;
  action: string;
  entity: string;
  summary: string | null;
  severity: string;
  created_at: string;
}

type AdminTab =
  | "overview"
  | "groups"
  | "profile"
  | "brand"
  | "teams"
  | "categories"
  | "rbac"
  | "sla"
  | "fields"
  | "security"
  | "governance"
  | "governanca"
  | "email"
  | "features";

const VALID_ADMIN_TABS: readonly AdminTab[] = [
  "profile",
  "groups",
  "brand",
  "teams",
  "categories",
  "rbac",
  "sla",
  "fields",
  "security",
  "governance",
  "governanca",
  "email",
  "features",
];

function resolveInitialTab(raw?: string): AdminTab {
  if (raw === "workspace") return "groups";
  if (raw === "overview") return "profile";
  if (raw && (VALID_ADMIN_TABS as readonly string[]).includes(raw)) {
    return raw as AdminTab;
  }
  return "profile";
}

const ADMIN_TAB_HELP: Record<
  AdminTab,
  { title: string; whatItDoes: string; requiredInfo: string[] }
> = {
  overview: {
    title: "Visão Geral da Empresa",
    whatItDoes:
      "Mostra o resumo de governança, status das configurações obrigatórias, link do Portal Público de Chamados e atalhos para o Wizard de implantação e Funis Comerciais.",
    requiredInfo: [
      "Confira o checklist de governança (CNPJ, DPO, Equipes/Filas e SLA) para garantir que a operação esteja pronta.",
    ],
  },
  profile: {
    title: "Informações da Empresa",
    whatItDoes:
      "Armazena o cadastro institucional completo da empresa, o endereço personalizado de acesso (/slug), subtítulo/slogan exibido no cabeçalho e fuso horário.",
    requiredInfo: [
      "Nome da conta no Nexus e endereço personalizado (slug até 25 caracteres minúsculos, sem espaços ou símbolos).",
      "Recomendado: Razão Social, Nome Fantasia, Subtítulo/Slogan, CNPJ, Site, Telefone e E-mail institucional.",
    ],
  },
  brand: {
    title: "Marca & Portal White-Label",
    whatItDoes:
      "Personaliza as cores primária e secundária, logotipo ampliado, textos do portal e o painel direito da página de login (/slug), incluindo imagem de fundo, exibição do logo e textos.",
    requiredInfo: [
      "Cor primária e secundária (hexadecimal ou escolha de paleta).",
      "Logotipo (upload com recorte ou URL pública) e título do portal.",
      "Para a página de login exclusiva: imagem de fundo opcional, visibilidade do logo no lado direito e textos de boas-vindas.",
    ],
  },
  teams: {
    title: "Equipes & Filas",
    whatItDoes:
      "Define as equipes internas de atendimento/comercial e as filas de roteamento por canal (WhatsApp, Instagram, Portal).",
    requiredInfo: [
      "Nome da equipe, área/tipo e capacidade simultânea por atendente.",
      "Nome da fila e canais vinculados (ou use o botão de presets iniciais).",
    ],
  },
  categories: {
    title: "Categorias de Chamados",
    whatItDoes:
      "Mantém a lista pré-cadastrada de categorias disponíveis na abertura e classificação de chamados, com cor de identificação, descrição e fila sugerida.",
    requiredInfo: [
      "Nome único da categoria (ex.: Financeiro, Manutenção, Suporte Técnico) e descrição de uso.",
      "Opcionalmente vincule uma fila sugerida e desative categorias antigas sem perder o histórico.",
    ],
  },
  rbac: {
    title: "Pessoas & RBAC",
    whatItDoes:
      "Controla os usuários da empresa, seus perfis de acesso (Administrador, Diretor, Gerente, Atendente, Visualizador), equipe vinculada e status.",
    requiredInfo: [
      "Selecione o perfil de acesso adequado e a equipe de cada colaborador.",
      "Mantenha pelo menos 1 Administrador ativo na empresa.",
    ],
  },
  sla: {
    title: "Expediente & SLA",
    whatItDoes:
      "Configura os dias úteis, horário de funcionamento, feriados e metas de tempo de primeira resposta e resolução por prioridade.",
    requiredInfo: [
      "Dias da semana, horário de início/fim e lista de feriados (AAAA-MM-DD).",
      "Políticas de SLA com minutos para primeira resposta e resolução.",
    ],
  },
  fields: {
    title: "Campos Customizados",
    whatItDoes:
      "Permite criar campos extras no CRM (Contatos, Clientes B2B, Negócios ou Chamados) adaptados à operação da empresa.",
    requiredInfo: [
      "Objeto de destino, chave técnica (sem espaços), rótulo visível e tipo do campo.",
      "Para listas/seleção, informe as opções separadas por vírgula.",
    ],
  },
  security: {
    title: "Segurança & Acesso",
    whatItDoes:
      "Define a política de autenticação (MFA obrigatório e reset de fatores) especificamente para a empresa atualmente selecionada e administrada por você.",
    requiredInfo: [
      "Para exigir MFA de todos os colaboradores, ative primeiro o seu próprio autenticador no menu do usuário (canto superior direito → Segurança).",
    ],
  },
  governance: {
    title: "LGPD & Auditoria",
    whatItDoes:
      "Centraliza o Encarregado de Dados (DPO), links legais (Privacidade e Termos), solicitações de titulares de dados e trilha de auditoria da empresa.",
    requiredInfo: [
      "Informe nome e e-mail do DPO e as URLs de Política de Privacidade e Termos de Uso.",
      "Para registrar pedidos LGPD: nome, e-mail do solicitante e tipo de pedido.",
    ],
  },
  governanca: {
    title: "Governança & Termos",
    whatItDoes:
      "Gerencia por canal (Webchat, WhatsApp, Instagram e Padrão) o aceite obrigatório na 1ª mensagem, os Termos de Privacidade e Isenção de IA, o rodapé jurídico das transcrições por e-mail e a coleção auditável de aceites e envios.",
    requiredInfo: [
      "Escolha o canal desejado, personalize versão, título, conteúdo legal e rodapé de e-mail, ou restaure o modelo jurídico padrão LGPD.",
      "Acompanhe em tempo real todos os aceites de termos e transcrições enviadas por e-mail na tabela inferior.",
    ],
  },
  email: {
    title: "E-mail Corporativo & SMTP",
    whatItDoes:
      "Configura o servidor SMTP próprio desta empresa para disparar convites de reunião (.ics), links de aprovação de acesso e formulários do chatbot com o domínio da empresa.",
    requiredInfo: [
      "Servidor SMTP (host), porta (587 STARTTLS ou 465 SSL/TLS), usuário, senha (armazenada criptografada) e remetente padrão.",
      "Use o botão 'Enviar e-mail de teste' para validar o disparo imediatamente.",
    ],
  },
  features: {
    title: "Recursos e IA",
    whatItDoes:
      "Habilita ou desabilita funcionalidades avançadas de IA, automação, roteamento e políticas de recursos para esta empresa.",
    requiredInfo: [
      "Ative apenas os recursos contratados/desejados e salve as preferências.",
    ],
  },
  groups: {
    title: "Workspace & Empresas",
    whatItDoes:
      "Centraliza a gestão dos Workspaces (Grupos), exibe e permite editar todas as empresas vinculadas, além de cadastrar novas empresas ou novos workspaces.",
    requiredInfo: [
      "Para editar: clique em Editar no Workspace ou em qualquer empresa listada.",
      "Para cadastrar: use os botões 'Nova Empresa' ou 'Novo Workspace' no topo da aba.",
    ],
  },
};

const WEEK_DAYS = [
  { n: 1, label: "Seg" },
  { n: 2, label: "Ter" },
  { n: 3, label: "Qua" },
  { n: 4, label: "Qui" },
  { n: 5, label: "Sex" },
  { n: 6, label: "Sáb" },
  { n: 0, label: "Dom" },
];

function compressBackgroundImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Falha ao ler a imagem."));
    reader.onload = () => {
      const dataUrl = String(reader.result ?? "");
      const img = new Image();
      img.onerror = () => reject(new Error("Arquivo de imagem inválido."));
      img.onload = () => {
        const maxDim = 1600;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
        const targetH = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx2d = canvas.getContext("2d");
        if (!ctx2d) return resolve(dataUrl);
        ctx2d.drawImage(img, 0, 0, targetW, targetH);
        const webp = canvas.toDataURL("image/webp", 0.82);
        if (webp.startsWith("data:image/webp")) {
          resolve(webp);
        } else {
          resolve(canvas.toDataURL("image/jpeg", 0.84));
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function CompanyAdminManager({
  workspace,
  teams,
  queues,
  members,
  slas,
  customFields,
  ticketCategories = [],
  privacyRequests,
  auditLogs,
  canManageCompany,
  canManageUsers,
  accessibleCompanies = [],
  companyAccessLevel = "admin",
  isReadOnlyGroupViewer = false,
  isCompanyAdmin = true,
  userProfile,
  groupsData,
  initialTab,
  autoHighlightMfa = false,
  currentUserId = "",
  canViewAudit = true,
}: {
  workspace: CompanyWorkspace;
  teams: TeamRow[];
  queues: QueueRow[];
  members: MemberRow[];
  slas: SlaRow[];
  customFields: CustomFieldRow[];
  ticketCategories?: TicketCategoryRow[];
  privacyRequests: PrivacyRow[];
  auditLogs: AuditRow[];
  canManageCompany: boolean;
  canManageUsers: boolean;
  accessibleCompanies?: AccessibleCompany[];
  companyAccessLevel?: CompanyAccessLevel;
  isReadOnlyGroupViewer?: boolean;
  isCompanyAdmin?: boolean;
  userProfile: UserProfileRecord;
  groupsData: CompanyGroupsData;
  initialTab?: string;
  autoHighlightMfa?: boolean;
  currentUserId?: string;
  canViewAudit?: boolean;
}) {
  const confirmDialog = useConfirm();
  const [tab, setTab] = useState<AdminTab>(() => resolveInitialTab(initialTab));
  const [helpOpen, setHelpOpen] = useState(false);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  useEffect(() => {
    if (initialTab === "workspace") {
      setTab("groups");
    } else if (initialTab && (VALID_ADMIN_TABS as readonly string[]).includes(initialTab)) {
      setTab(initialTab as AdminTab);
    }
  }, [initialTab]);
  const [pending, start] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Cadastro institucional (aba Informações)
  const initialAddr = ((workspace.settings as Record<string, unknown> | null)?.company_address ?? {}) as {
    cep?: string;
    street?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
  };
  const [prof, setProf] = useState({
    name: workspace.name || "",
    slug: workspace.slug || normalizeCompanySlug(workspace.trade_name || workspace.name),
    slogan: workspace.brand?.slogan || "",
    legal_name: workspace.legal_name || "",
    trade_name: workspace.trade_name || "",
    cnpj: workspace.cnpj || "",
    segment: workspace.segment || "",
    company_size: workspace.company_size || "",
    service_nature: workspace.service_nature || "Misto (Comercial + Suporte)",
    website: workspace.website || "",
    phone: workspace.phone || "",
    contact_email: workspace.contact_email || "",
    timezone: workspace.timezone || "America/Sao_Paulo",
    address: {
      cep: initialAddr.cep || "",
      street: initialAddr.street || "",
      number: initialAddr.number || "",
      complement: initialAddr.complement || "",
      neighborhood: initialAddr.neighborhood || "",
      city: initialAddr.city || "",
      state: initialAddr.state || "",
    },
  });
  const [cepLoading, setCepLoading] = useState(false);

  // Departamentos da empresa (aba Equipes & Filas)
  const initialDepartments: string[] = Array.isArray(
    (workspace.settings as Record<string, unknown> | null)?.departments,
  )
    ? ((workspace.settings as Record<string, unknown>).departments as unknown[])
        .map((d) => String(d).trim())
        .filter(Boolean)
    : [];
  const [departments, setDepartments] = useState<string[]>(initialDepartments);
  const [deptDraft, setDeptDraft] = useState("");
  const [editingDeptIdx, setEditingDeptIdx] = useState<number | null>(null);

  async function lookupCep(rawCep: string) {
    const digits = rawCep.replace(/\D/g, "").slice(0, 8);
    if (digits.length !== 8) return;
    setCepLoading(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const data = (await res.json()) as {
        erro?: boolean;
        logradouro?: string;
        complemento?: string;
        bairro?: string;
        localidade?: string;
        uf?: string;
      };
      if (data.erro) {
        setFeedback({ ok: false, text: "CEP não encontrado. Verifique os dígitos informados." });
        return;
      }
      setProf((cur) => ({
        ...cur,
        address: {
          ...cur.address,
          cep: digits,
          street: data.logradouro || cur.address.street,
          complement: data.complemento || cur.address.complement,
          neighborhood: data.bairro || cur.address.neighborhood,
          city: data.localidade || cur.address.city,
          state: data.uf || cur.address.state,
        },
      }));
      setFeedback({ ok: true, text: "Endereço preenchido automaticamente pelo CEP." });
    } catch {
      setFeedback({ ok: false, text: "Não foi possível consultar o CEP no momento." });
    } finally {
      setCepLoading(false);
    }
  }

  // Dados LGPD & DPO (aba LGPD & Auditoria)
  const [lgpdLegal, setLgpdLegal] = useState({
    dpo_name: workspace.dpo_name || "",
    dpo_email: workspace.dpo_email || "",
    privacy_policy_url: workspace.privacy_policy_url || "",
    terms_url: workspace.terms_url || "",
  });

  // Marca / White-label
  const [brand, setBrand] = useState({
    primary_color: workspace.brand?.primary_color || "#3B82F6",
    secondary_color: workspace.brand?.secondary_color || "#0284c7",
    logo_url: workspace.brand?.logo_url || "",
    logo_format: (workspace.brand?.logo_format || "square") as LogoFormat,
    font_family: workspace.brand?.font_family || "",
    portal_title: workspace.brand?.portal_title || `Central de Atendimento — ${workspace.trade_name || workspace.name}`,
    portal_greeting: workspace.brand?.portal_greeting || "Abra um chamado ou acompanhe o andamento pelo código de protocolo.",
    support_email: workspace.brand?.support_email || workspace.contact_email || "",
    login_bg_url: workspace.brand?.login_bg_url || "",
    login_bg_overlay: typeof workspace.brand?.login_bg_overlay === "number" ? workspace.brand.login_bg_overlay : 55,
    login_show_right_logo: workspace.brand?.login_show_right_logo !== false,
    login_badge_text: workspace.brand?.login_badge_text ?? "",
    login_headline: workspace.brand?.login_headline ?? (workspace.trade_name || workspace.name || ""),
    login_description: workspace.brand?.login_description ?? (workspace.brand?.portal_greeting || ""),
  });
  const [siteForBrand, setSiteForBrand] = useState(workspace.website || "");
  const [extractingBrand, setExtractingBrand] = useState(false);
  const [cropState, setCropState] = useState<{
    src: string;
    format: LogoFormat;
    naturalSize: { w: number; h: number } | null;
  } | null>(null);

  // Equipes & Filas
  const [teamForm, setTeamForm] = useState<{
    id?: string;
    name: string;
    kind: string;
    description: string;
    capacity: number;
  }>({ name: "", kind: "comercial", description: "", capacity: 5 });
  const [queueForm, setQueueForm] = useState<{
    id?: string;
    name: string;
    description: string;
    channels?: string[];
    is_default?: boolean;
  }>({ name: "", description: "" });

  // Horário comercial
  const bh = workspace.settings?.business_hours;
  const [days, setDays] = useState<number[]>(bh?.days?.length ? bh.days : [1, 2, 3, 4, 5]);
  const [bhStart, setBhStart] = useState(bh?.start || "09:00");
  const [bhEnd, setBhEnd] = useState(bh?.end || "18:00");
  const [holidaysRaw, setHolidaysRaw] = useState((bh?.holidays ?? []).join("\n"));

  // Simulador RBAC
  const [simProfile, setSimProfile] = useState<AccessProfile>("gestor");
  const [simResource, setSimResource] = useState<Resource>("deals");
  const [simAction, setSimAction] = useState<Action>("U");
  const simResult = useMemo(() => explain(simProfile, simResource, simAction), [simProfile, simResource, simAction]);

  // Perfis autorizados a ver a barra "Visão por Perfil" no Dashboard
  const initialSwitcherProfiles: AccessProfile[] = (() => {
    const raw = (workspace.settings as Record<string, unknown> | undefined)?.dashboard_role_switcher_profiles;
    if (Array.isArray(raw)) return raw.map((x) => String(x) as AccessProfile);
    return ["administrador", "diretor", "gestor"];
  })();
  const [roleSwitcherProfiles, setRoleSwitcherProfiles] = useState<AccessProfile[]>(initialSwitcherProfiles);

  // Campo customizado
  const [cfForm, setCfForm] = useState({
    object: "contact" as "contact" | "company" | "deal" | "ticket" | "product",
    key: "",
    label: "",
    field_type: "text",
    required: false,
    sensitive: false,
    optionsRaw: "",
  });

  // LGPD
  const [lgpdForm, setLgpdForm] = useState({
    requester_name: "",
    requester_email: "",
    type: "access" as "access" | "correction" | "deletion" | "portability" | "anonymization" | "revoke_consent" | "information",
    notes: "",
  });

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, okText: string) {
    setFeedback(null);
    start(async () => {
      const res = await fn();
      if (!res.ok) return setFeedback({ ok: false, text: res.error ?? "Erro ao salvar." });
      setFeedback({ ok: true, text: okText });
    });
  }

  return (
    <div className="space-y-6">
      <CompanySwitcherBanner
        activeWorkspaceId={workspace.id}
        activeCompanyName={workspace.trade_name || workspace.name}
        accessibleCompanies={accessibleCompanies}
        companyAccessLevel={companyAccessLevel}
        isReadOnlyGroupViewer={isReadOnlyGroupViewer}
        onFeedback={setFeedback}
      />

      <div className="grid gap-4 sm:grid-cols-4">
        <StatCard icon={Building} label="Empresa" value={workspace.trade_name || workspace.name} hint={workspace.cnpj || "CNPJ não informado"} tone="brand" />
        <StatCard icon={Users} label="Membros e equipes" value={`${members.length} usuários`} hint={`${teams.length} equipes · ${queues.length} filas`} tone="sky" />
        <StatCard icon={Clock} label="Políticas de SLA" value={slas.length} hint={`Expediente ${bhStart}–${bhEnd}`} tone="emerald" />
        <StatCard
          icon={ShieldCheck}
          label="Solicitações LGPD"
          value={privacyRequests.filter((p) => p.status === "open").length}
          hint={`${auditLogs.length} eventos recentes de auditoria`}
          tone="amber"
        />
      </div>

      <Feedback message={feedback} onClose={() => setFeedback(null)} />

      <div className="flex flex-wrap gap-1 rounded-xl border border-zinc-200 bg-white p-1">
        {[
          { id: "profile" as const, label: "Informações", icon: Globe },
          { id: "brand" as const, label: "Marca & Portal", icon: Palette },
          { id: "teams" as const, label: "Equipes & Filas", icon: Users },
          { id: "categories" as const, label: "Categorias", icon: Tag },
          { id: "rbac" as const, label: "Pessoas & RBAC", icon: Lock },
          { id: "sla" as const, label: "Expediente & SLA", icon: Clock },
          { id: "fields" as const, label: "Campos Customizados", icon: Sliders },
          { id: "security" as const, label: "Segurança & Acesso", icon: KeyRound },
          { id: "governance" as const, label: "LGPD & Auditoria", icon: ShieldCheck },
          { id: "governanca" as const, label: "Governança & Termos", icon: Scale },
          { id: "email" as const, label: "E-mail / SMTP", icon: Mail },
          { id: "features" as const, label: "Recursos e IA", icon: Sparkles },
          { id: "groups" as const, label: "Workspace", icon: FolderKanban },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === t.id ? "bg-brand-600 text-white" : "text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Barra contextual da seção selecionada com botão de Ajuda */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="text-xs text-zinc-500">
          Seção selecionada: <strong className="text-zinc-800">{ADMIN_TAB_HELP[tab].title}</strong>
        </div>
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 shadow-2xs hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700"
          title="Ajuda sobre esta seção"
        >
          <HelpCircle className="h-3.5 w-3.5 text-brand-600" />
          Ajuda desta seção
        </button>
      </div>

      <CenteredModalPortal open={helpOpen} onClose={() => setHelpOpen(false)} maxWidthClass="max-w-lg">
        <div className="flex items-start justify-between gap-3 border-b border-cyan-electric/25 bg-navy-900 px-6 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-cyan-electric ring-1 ring-cyan-electric/30">
              <HelpCircle className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">{ADMIN_TAB_HELP[tab].title}</h3>
              <p className="text-[11px] text-slate-300">Guia rápido da administração</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setHelpOpen(false)}
            className="rounded-lg p-1.5 text-white/70 transition hover:bg-white/10 hover:text-white"
            aria-label="Fechar ajuda"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-4 p-6 text-xs text-gray-700 dark:text-gray-200">
          <div>
            <p className="mb-1 font-semibold text-navy-900 dark:text-white">O que esta página faz:</p>
            <p className="leading-relaxed text-gray-600 dark:text-gray-300">{ADMIN_TAB_HELP[tab].whatItDoes}</p>
          </div>
          <div className="rounded-xl border border-gray-200/80 bg-gray-50 p-3.5 dark:border-gray-800 dark:bg-white/[0.03]">
            <p className="mb-1.5 font-semibold text-navy-900 dark:text-white">Informações necessárias / recomendadas:</p>
            <ul className="list-disc space-y-1 pl-4 text-gray-600 dark:text-gray-300">
              {ADMIN_TAB_HELP[tab].requiredInfo.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </div>
          <div className="flex justify-end pt-1">
            <button type="button" onClick={() => setHelpOpen(false)} className="btn-primary text-xs">
              Entendi
            </button>
          </div>
        </div>
      </CenteredModalPortal>

      {tab === "groups" && (
        <CompanyGroupsTab
          activeWorkspaceId={workspace.id}
          activeCompanyName={workspace.trade_name || workspace.name}
          isCompanyAdmin={isCompanyAdmin}
          groupsData={groupsData}
          onFeedback={setFeedback}
        />
      )}

      {tab === "categories" && (
        <TicketCategoriesAdminTab
          initialCategories={ticketCategories}
          queues={queues.map((q) => ({ id: q.id, name: q.name }))}
          canManage={isCompanyAdmin}
          onFeedback={setFeedback}
        />
      )}

      {tab === "governanca" && (
        <div className="space-y-6">
          <div className="card space-y-3 p-5">
            <h2 className="text-base font-bold text-zinc-900">Checklist de Governança da Empresa</h2>
            <ul className="space-y-2 text-xs">
              {[
                { ok: !!workspace.cnpj, text: "CNPJ e Razão Social cadastrados" },
                { ok: !!(brand.logo_url || brand.login_bg_url), text: "Identidade visual e página de login personalizada configuradas" },
                { ok: !!workspace.dpo_email, text: "Encarregado de Dados (DPO) e política de privacidade informados" },
                { ok: teams.length > 0 && queues.length > 0, text: "Equipes e filas de atendimento configuradas" },
                { ok: slas.length > 0, text: "Políticas de SLA e horário comercial definidos" },
              ].map((item, i) => (
                <li key={i} className="flex items-center gap-2">
                  <CheckCircle2 className={`h-4 w-4 ${item.ok ? "text-emerald-600" : "text-zinc-300"}`} />
                  <span className={item.ok ? "text-zinc-800" : "text-zinc-500"}>{item.text}</span>
                </li>
              ))}
            </ul>
          </div>
          <GovernanceTermsCard />
        </div>
      )}

      {tab === "email" && (
        <div className="space-y-6">
          <WorkspaceSmtpCard />
        </div>
      )}

      {tab === "features" && (
        <div className="space-y-6">
          <WorkspaceFeaturesTab
            initialSettings={workspace.settings}
            canEdit={canManageCompany}
            isAdmin={isCompanyAdmin}
          />
          <QualificationConfigCard canEdit={canManageCompany} />
        </div>
      )}

      {tab === "profile" && (
        <div className="card space-y-5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-zinc-900">Informações Institucionais da Empresa</h2>
            <div className="flex flex-wrap gap-2">
              <Link href="/app/wizard" className="btn-primary text-xs">
                Abrir Wizard de Implantação (12 passos)
              </Link>
              {isCompanyAdmin && (
                <Link href="/app/deals/pipelines" className="btn-secondary text-xs">
                  Configurar Funis Comerciais
                </Link>
              )}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Nome da conta no Nexus" required>
              <input className="input text-sm" value={prof.name} onChange={(e) => setProf({ ...prof, name: e.target.value })} disabled={!canManageCompany} />
            </Field>
            <Field label="Endereço personalizado (slug)" required>
              <div className="space-y-1">
                <div className="flex items-center overflow-hidden rounded-lg border border-zinc-300/90 bg-white focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100">
                  <span className="shrink-0 border-r border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-500">
                    /
                  </span>
                  <input
                    className="w-full px-2.5 py-1.5 text-sm font-mono outline-none disabled:bg-zinc-50"
                    value={prof.slug}
                    maxLength={MAX_COMPANY_SLUG_LENGTH}
                    onChange={(e) => setProf({ ...prof, slug: normalizeCompanySlug(e.target.value) })}
                    disabled={!canManageCompany}
                    placeholder="minhaempresa"
                  />
                  {prof.slug && (
                    <a
                      href={`/${prof.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 px-2.5 text-xs font-medium text-brand-600 hover:text-brand-700"
                      title="Abrir endereço personalizado"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
                <p className="text-[11px] text-zinc-500">
                  Apenas letras minúsculas e números, até {MAX_COMPANY_SLUG_LENGTH} caracteres. Ex.:{" "}
                  <span className="font-mono text-zinc-700">/{prof.slug || "sua-empresa"}</span>
                </p>
              </div>
            </Field>
            <Field label="Razão Social">
              <input className="input text-sm" value={prof.legal_name} onChange={(e) => setProf({ ...prof, legal_name: e.target.value })} disabled={!canManageCompany} />
            </Field>
            <Field label="Nome Fantasia">
              <input className="input text-sm" value={prof.trade_name} onChange={(e) => setProf({ ...prof, trade_name: e.target.value })} disabled={!canManageCompany} />
            </Field>
            <Field label="CNPJ">
              <input className="input text-sm" value={prof.cnpj} onChange={(e) => setProf({ ...prof, cnpj: e.target.value })} disabled={!canManageCompany} placeholder="00.000.000/0001-00" />
            </Field>
            <Field label="Segmento">
              <input className="input text-sm" value={prof.segment} onChange={(e) => setProf({ ...prof, segment: e.target.value })} disabled={!canManageCompany} placeholder="Ex.: Imobiliário, Saúde, SaaS" />
            </Field>
            <Field label="Porte">
              <select className="input text-sm" value={prof.company_size} onChange={(e) => setProf({ ...prof, company_size: e.target.value })} disabled={!canManageCompany}>
                <option value="">Selecionar</option>
                <option value="MEI">MEI</option>
                <option value="Pequena">Pequena</option>
                <option value="Média">Média</option>
                <option value="Grande">Grande</option>
              </select>
            </Field>
            <Field label="Natureza da operação">
              <input className="input text-sm" value={prof.service_nature} onChange={(e) => setProf({ ...prof, service_nature: e.target.value })} disabled={!canManageCompany} />
            </Field>
            <Field label="Site oficial">
              <input className="input text-sm" value={prof.website} onChange={(e) => setProf({ ...prof, website: e.target.value })} disabled={!canManageCompany} />
            </Field>
            <Field label="Telefone institucional">
              <input className="input text-sm" value={prof.phone} onChange={(e) => setProf({ ...prof, phone: e.target.value })} disabled={!canManageCompany} />
            </Field>
            <Field label="E-mail de contato">
              <input className="input text-sm" value={prof.contact_email} onChange={(e) => setProf({ ...prof, contact_email: e.target.value })} disabled={!canManageCompany} />
            </Field>
            <Field label="Subtítulo / Slogan (exibido no cabeçalho)">
              <input className="input text-sm" value={prof.slogan} onChange={(e) => setProf({ ...prof, slogan: e.target.value })} disabled={!canManageCompany} placeholder="Ex.: Excelência em atendimento e inovação" />
            </Field>
            <Field label="Fuso horário">
              <input className="input text-sm" value={prof.timezone} onChange={(e) => setProf({ ...prof, timezone: e.target.value })} disabled={!canManageCompany} />
            </Field>
          </div>

          <div className="space-y-3 border-t border-zinc-100 pt-4">
            <h3 className="text-sm font-bold text-zinc-900">Endereço da Empresa (Busca automática por CEP)</h3>
            <div className="grid gap-3 sm:grid-cols-6">
              <div className="sm:col-span-2">
                <Field label="CEP">
                  <div className="flex gap-2">
                    <input
                      className="input text-sm font-mono"
                      placeholder="00000-000"
                      value={prof.address.cep}
                      disabled={!canManageCompany}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/\D/g, "").slice(0, 8);
                        const formatted = raw.length > 5 ? `${raw.slice(0, 5)}-${raw.slice(5)}` : raw;
                        setProf({ ...prof, address: { ...prof.address, cep: formatted } });
                        if (raw.length === 8) void lookupCep(raw);
                      }}
                    />
                    <button
                      type="button"
                      disabled={!canManageCompany || cepLoading}
                      onClick={() => void lookupCep(prof.address.cep)}
                      className="btn-secondary shrink-0 text-xs"
                    >
                      {cepLoading ? "Buscando..." : "Buscar"}
                    </button>
                  </div>
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Logradouro / Rua">
                  <input
                    className="input text-sm"
                    value={prof.address.street}
                    onChange={(e) => setProf({ ...prof, address: { ...prof.address, street: e.target.value } })}
                    disabled={!canManageCompany}
                  />
                </Field>
              </div>
              <div className="sm:col-span-1">
                <Field label="Número">
                  <input
                    className="input text-sm"
                    value={prof.address.number}
                    onChange={(e) => setProf({ ...prof, address: { ...prof.address, number: e.target.value } })}
                    disabled={!canManageCompany}
                  />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Complemento">
                  <input
                    className="input text-sm"
                    value={prof.address.complement}
                    onChange={(e) => setProf({ ...prof, address: { ...prof.address, complement: e.target.value } })}
                    disabled={!canManageCompany}
                  />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Bairro">
                  <input
                    className="input text-sm"
                    value={prof.address.neighborhood}
                    onChange={(e) => setProf({ ...prof, address: { ...prof.address, neighborhood: e.target.value } })}
                    disabled={!canManageCompany}
                  />
                </Field>
              </div>
              <div className="sm:col-span-1">
                <Field label="Cidade">
                  <input
                    className="input text-sm"
                    value={prof.address.city}
                    onChange={(e) => setProf({ ...prof, address: { ...prof.address, city: e.target.value } })}
                    disabled={!canManageCompany}
                  />
                </Field>
              </div>
              <div className="sm:col-span-1">
                <Field label="UF">
                  <input
                    className="input text-sm uppercase"
                    maxLength={2}
                    value={prof.address.state}
                    onChange={(e) => setProf({ ...prof, address: { ...prof.address, state: e.target.value.toUpperCase() } })}
                    disabled={!canManageCompany}
                  />
                </Field>
              </div>
            </div>
          </div>

          {canManageCompany && (
            <button onClick={() => run(() => updateCompanyProfile(prof), "Informações da empresa atualizadas.")} disabled={pending} className="btn-primary text-xs">
              <Save className="h-4 w-4" /> Salvar informações
            </button>
          )}
        </div>
      )}

      {tab === "brand" && (
        <div className="space-y-6">
          <div className="card space-y-4 p-5">
            <h2 className="text-base font-bold text-zinc-900">Portal Público & Login Exclusivo (White-Label)</h2>
            <p className="text-xs text-zinc-500">
              Compartilhe o portal de chamados com clientes ou a página de login personalizada com a identidade visual da sua empresa.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Portal de Chamados</div>
                <code className="truncate text-xs text-zinc-700">/portal/{workspace.id}</code>
              </div>
              <Link href={`/portal/${workspace.id}`} target="_blank" className="btn-secondary text-xs">
                <ExternalLink className="h-3.5 w-3.5" /> Abrir Portal
              </Link>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">Página de Login Exclusiva</div>
                <code className="truncate text-xs text-zinc-700">/{prof.slug || workspace.slug || "definir-slug"}</code>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(prof.slug || workspace.slug) && (
                  <Link href={`/${prof.slug || workspace.slug}`} target="_blank" className="btn-secondary text-xs">
                    <ExternalLink className="h-3.5 w-3.5" /> Abrir Login
                  </Link>
                )}
              </div>
            </div>
          </div>

          <div className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-zinc-900">Identidade Visual & Portal White-Label</h2>
              <p className="text-xs text-zinc-500">As cores salvas aqui personalizam botões, menus ativos, modais e o portal do cliente.</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: "Dynamic Blue & Cyan (Oficial)", p: "#3B82F6", s: "#00D4FF" },
                { label: "Deep Navy Executivo", p: "#0B1F3A", s: "#00D4FF" },
                { label: "Azul Oceano", p: "#0c4a6e", s: "#0284c7" },
                { label: "Esmeralda", p: "#047857", s: "#10b981" },
                { label: "Grafite & Ouro", p: "#1e293b", s: "#d97706" },
              ].map((pal) => (
                <button
                  key={pal.label}
                  type="button"
                  disabled={!canManageCompany}
                  onClick={() => setBrand({ ...brand, primary_color: pal.p, secondary_color: pal.s })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50"
                >
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: pal.p }} />
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: pal.s }} />
                  {pal.label}
                </button>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-3.5 space-y-2">
            <div className="text-xs font-bold text-zinc-800 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-brand-600" /> Extrair identidade automaticamente do site da empresa
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                className="input bg-white text-xs flex-1"
                value={siteForBrand}
                onChange={(e) => setSiteForBrand(e.target.value)}
                disabled={!canManageCompany}
                placeholder="https://www.suaempresa.com.br"
              />
              <button
                type="button"
                disabled={!canManageCompany || extractingBrand || !siteForBrand.trim()}
                onClick={async () => {
                  setExtractingBrand(true);
                  setFeedback(null);
                  const res = await extractBrandFromWebsiteAction(siteForBrand);
                  setExtractingBrand(false);
                  if (!res.ok || !res.data) {
                    setFeedback({ ok: false, text: res.ok ? "Não foi possível extrair dados." : res.error });
                    return;
                  }
                  const d = res.data;
                  setBrand((prev) => ({
                    ...prev,
                    primary_color: d.primary_color || prev.primary_color,
                    secondary_color: d.secondary_color || prev.secondary_color,
                    font_family: d.font_family || prev.font_family,
                    logo_url: d.logo_url || prev.logo_url,
                    portal_title: d.site_name ? `Central de Atendimento — ${d.site_name}` : prev.portal_title,
                  }));
                  setFeedback({
                    ok: true,
                    text: "Identidade extraída do site! Revise as cores, fonte e logotipo e clique em Salvar.",
                  });
                }}
                className="btn-primary shrink-0 text-xs"
              >
                <Globe className="h-3.5 w-3.5" />
                {extractingBrand ? "Extraindo..." : "Extrair do site"}
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Cor primária da marca">
              <div className="flex items-center gap-2">
                <input type="color" value={brand.primary_color} onChange={(e) => setBrand({ ...brand, primary_color: e.target.value })} disabled={!canManageCompany} className="h-9 w-12 rounded border border-zinc-200" />
                <input className="input text-sm font-mono" value={brand.primary_color} onChange={(e) => setBrand({ ...brand, primary_color: e.target.value })} disabled={!canManageCompany} />
              </div>
            </Field>
            <Field label="Cor secundária / destaque">
              <div className="flex items-center gap-2">
                <input type="color" value={brand.secondary_color} onChange={(e) => setBrand({ ...brand, secondary_color: e.target.value })} disabled={!canManageCompany} className="h-9 w-12 rounded border border-zinc-200" />
                <input className="input text-sm font-mono" value={brand.secondary_color} onChange={(e) => setBrand({ ...brand, secondary_color: e.target.value })} disabled={!canManageCompany} />
              </div>
            </Field>
            <Field label="Fonte da marca (CSS / Google Fonts)">
              <input
                className="input text-sm"
                value={brand.font_family}
                onChange={(e) => setBrand({ ...brand, font_family: e.target.value })}
                disabled={!canManageCompany}
                placeholder="Ex.: Inter, Poppins, Montserrat"
              />
            </Field>
          </div>

          {/* Logotipo da empresa: link ou upload + detecção de proporção e corte */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-zinc-800">Logotipo da Empresa</div>
                <p className="text-[11px] text-zinc-500">
                  Formatos aceitos: Quadrado/Redondo (1:1 · máx. 500×500px) ou Retangular Horizontal (16:9 · máx. 500px altura).
                </p>
              </div>
              {brand.logo_url && (
                <div className="flex flex-wrap items-center gap-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={brand.logo_url}
                    alt="Logotipo atual"
                    className="h-20 w-auto max-w-[260px] rounded-xl border border-zinc-200 bg-white object-contain p-2 sm:h-24"
                  />
                  <button
                    type="button"
                    disabled={!canManageCompany}
                    onClick={() => {
                      const img = new Image();
                      img.crossOrigin = "anonymous";
                      img.onload = () => {
                        const detected: LogoFormat = img.naturalWidth / Math.max(1, img.naturalHeight) > 1.35 ? "rect" : "square";
                        setCropState({ src: brand.logo_url, format: detected, naturalSize: { w: img.naturalWidth, h: img.naturalHeight } });
                      };
                      img.onerror = () => setCropState({ src: brand.logo_url, format: brand.logo_format, naturalSize: null });
                      img.src = brand.logo_url;
                    }}
                    className="btn-secondary text-[11px]"
                  >
                    <Crop className="h-3.5 w-3.5" /> Ajustar / Cortar
                  </button>
                  <button
                    type="button"
                    disabled={!canManageCompany}
                    onClick={() => setBrand((prev) => ({ ...prev, logo_url: "" }))}
                    className="btn-danger text-[11px]"
                  >
                    Remover logo
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                className="input bg-white text-sm flex-1"
                value={brand.logo_url}
                onChange={(e) => setBrand({ ...brand, logo_url: e.target.value })}
                disabled={!canManageCompany}
                placeholder="Cole o link da imagem (https://...) ou faça upload ao lado"
              />
              <label
                className={`btn-secondary cursor-pointer shrink-0 text-xs ${!canManageCompany ? "pointer-events-none opacity-50" : ""}`}
              >
                <Upload className="h-3.5 w-3.5" /> Enviar arquivo
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={!canManageCompany}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const dataUrl = String(reader.result ?? "");
                      const img = new Image();
                      img.onload = () => {
                        const w = img.naturalWidth;
                        const h = img.naturalHeight;
                        const detected: LogoFormat = w / Math.max(1, h) > 1.35 ? "rect" : "square";
                        const needsCrop =
                          h > 500 ||
                          (detected === "square" && (w > 500 || Math.abs(w - h) > 8)) ||
                          (detected === "rect" && w > 889);
                        if (needsCrop) {
                          setCropState({ src: dataUrl, format: detected, naturalSize: { w, h } });
                        } else {
                          setBrand((prev) => ({ ...prev, logo_url: dataUrl, logo_format: detected }));
                        }
                      };
                      img.src = dataUrl;
                    };
                    reader.readAsDataURL(file);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Título do Portal de Chamados" className="sm:col-span-2">
              <input className="input text-sm" value={brand.portal_title} onChange={(e) => setBrand({ ...brand, portal_title: e.target.value })} disabled={!canManageCompany} />
            </Field>
            <Field label="E-mail de suporte exibido ao cliente">
              <input className="input text-sm" value={brand.support_email} onChange={(e) => setBrand({ ...brand, support_email: e.target.value })} disabled={!canManageCompany} />
            </Field>
          </div>
          <Field label="Mensagem de boas-vindas do Portal">
            <textarea rows={2} className="input text-sm" value={brand.portal_greeting} onChange={(e) => setBrand({ ...brand, portal_greeting: e.target.value })} disabled={!canManageCompany} />
          </Field>

          {/* Personalização do Painel Direito da Página de Login Exclusiva (/{slug}) */}
          <div className="space-y-4 rounded-2xl border border-zinc-200 bg-zinc-50/70 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-zinc-900">
                  Página de Login Exclusiva ({prof.slug || workspace.slug ? `/${prof.slug || workspace.slug}` : "/slug"})
                </h3>
                <p className="text-xs text-zinc-500">
                  Configure a imagem de fundo do lado direito, se o logotipo aparece à direita e os textos institucionais exibidos no login.
                </p>
              </div>
              {(prof.slug || workspace.slug) && (
                <Link
                  href={`/${prof.slug || workspace.slug}`}
                  target="_blank"
                  className="btn-secondary text-xs"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Visualizar página de login
                </Link>
              )}
            </div>

            <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-zinc-800">Imagem de Background (Lado Direito)</div>
                  <p className="text-[11px] text-zinc-500">
                    Envie uma foto da empresa/empreendimento (otimizada automaticamente) ou informe uma URL pública. Se vazio, usa o painel Deep Navy padrão.
                  </p>
                </div>
                {brand.login_bg_url && (
                  <button
                    type="button"
                    disabled={!canManageCompany}
                    onClick={() => setBrand((prev) => ({ ...prev, login_bg_url: "" }))}
                    className="btn-danger text-[11px]"
                  >
                    Remover fundo
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  className="input flex-1 text-sm"
                  value={brand.login_bg_url}
                  onChange={(e) => setBrand({ ...brand, login_bg_url: e.target.value })}
                  disabled={!canManageCompany}
                  placeholder="Cole a URL da imagem de fundo (https://...) ou envie ao lado"
                />
                <label
                  className={`btn-secondary shrink-0 cursor-pointer text-xs ${!canManageCompany ? "pointer-events-none opacity-50" : ""}`}
                >
                  <Upload className="h-3.5 w-3.5" /> Enviar imagem de fundo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={!canManageCompany}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      try {
                        const compressed = await compressBackgroundImage(file);
                        setBrand((prev) => ({ ...prev, login_bg_url: compressed }));
                      } catch (err) {
                        setFeedback({
                          ok: false,
                          text: err instanceof Error ? err.message : "Não foi possível processar a imagem de fundo.",
                        });
                      }
                    }}
                  />
                </label>
              </div>

              <div className="grid gap-3 pt-1 sm:grid-cols-2 sm:items-center">
                <Field label={`Escurecimento sobre a imagem (contraste do texto): ${brand.login_bg_overlay}%`}>
                  <input
                    type="range"
                    min={0}
                    max={85}
                    step={5}
                    value={brand.login_bg_overlay}
                    onChange={(e) => setBrand({ ...brand, login_bg_overlay: Number(e.target.value) })}
                    disabled={!canManageCompany}
                    className="w-full accent-brand-500"
                  />
                </Field>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs font-medium text-zinc-800">
                  <input
                    type="checkbox"
                    checked={brand.login_show_right_logo}
                    onChange={(e) => setBrand({ ...brand, login_show_right_logo: e.target.checked })}
                    disabled={!canManageCompany}
                    className="h-4 w-4 rounded border-zinc-300 accent-brand-500"
                  />
                  <span>Exibir logotipo da empresa no painel direito</span>
                </label>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Selo / Destaque superior do lado direito (opcional)" hint="Deixe em branco para ocultar o selo">
                <input
                  className="input text-sm"
                  value={brand.login_badge_text}
                  onChange={(e) => setBrand({ ...brand, login_badge_text: e.target.value })}
                  disabled={!canManageCompany}
                  placeholder="Ex.: Portal Corporativo · Atendimento Digital"
                />
              </Field>
              <Field label="Título de destaque do lado direito" hint="Deixe vazio caso queira exibir apenas a foto">
                <input
                  className="input text-sm"
                  value={brand.login_headline}
                  onChange={(e) => setBrand({ ...brand, login_headline: e.target.value })}
                  disabled={!canManageCompany}
                  placeholder="Ex.: Bem-vindo à nossa central digital"
                />
              </Field>
              <Field label="Texto / Mensagem do lado direito" className="sm:col-span-2">
                <textarea
                  rows={2}
                  className="input text-sm"
                  value={brand.login_description}
                  onChange={(e) => setBrand({ ...brand, login_description: e.target.value })}
                  disabled={!canManageCompany}
                  placeholder="Descreva a mensagem exibida sobre o painel direito da página de login..."
                />
              </Field>
            </div>

            {/* Pré-visualização em tempo real do Split-Screen */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-zinc-700">Pré-visualização em tempo real</div>
              <div className="grid overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-theme-sm lg:grid-cols-2">
                {/* Lado esquerdo da prévia */}
                <div className="flex flex-col justify-center bg-white p-6">
                  <div className="mx-auto w-full max-w-xs space-y-3">
                    {brand.logo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={brand.logo_url}
                        alt="Logo na tela de login"
                        className="h-16 w-auto max-w-[200px] object-contain sm:h-20"
                      />
                    ) : (
                      <div
                        className="flex h-14 w-14 items-center justify-center rounded-xl text-base font-extrabold text-white"
                        style={{ backgroundColor: brand.primary_color || "#0B1F3A" }}
                      >
                        {(workspace.trade_name || workspace.name || "NR").slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <div className="text-sm font-bold text-navy-900">{brand.portal_title || workspace.trade_name || workspace.name}</div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] text-zinc-500">{brand.portal_greeting}</p>
                    </div>
                    <div className="space-y-1.5 pt-1">
                      <div className="h-7 rounded-lg border border-zinc-200 bg-zinc-50" />
                      <div className="h-7 rounded-lg border border-zinc-200 bg-zinc-50" />
                      <div
                        className="flex h-8 items-center justify-center rounded-lg text-[11px] font-semibold text-white"
                        style={{ backgroundColor: brand.primary_color || "#3B82F6" }}
                      >
                        Acessar Plataforma
                      </div>
                    </div>
                  </div>
                </div>

                {/* Lado direito da prévia */}
                <div className="relative flex min-h-56 flex-col items-center justify-center overflow-hidden bg-navy-900 p-6 text-center">
                  {brand.login_bg_url ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={brand.login_bg_url}
                        alt="Prévia background"
                        className="absolute inset-0 h-full w-full object-cover object-center"
                      />
                      <div
                        className="pointer-events-none absolute inset-0"
                        style={{ backgroundColor: `rgba(6, 18, 36, ${brand.login_bg_overlay / 100})` }}
                      />
                    </>
                  ) : (
                    <div
                      className="pointer-events-none absolute inset-0 opacity-20"
                      style={{ background: "radial-gradient(circle at top right, #00D4FF 0%, transparent 55%)" }}
                    />
                  )}
                  <div className="relative z-10 max-w-xs space-y-2">
                    {brand.login_show_right_logo && (
                      <div className="mx-auto flex justify-center">
                        {brand.logo_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={brand.logo_url}
                            alt="Logo direito"
                            className="max-h-20 w-auto max-w-[190px] rounded-xl bg-white/95 object-contain p-2 shadow-md"
                          />
                        ) : (
                          <div className="inline-flex items-center gap-2 rounded-xl border border-cyan-electric/30 bg-white/10 px-3 py-1.5 text-xs font-bold text-white">
                            {workspace.trade_name || workspace.name}
                          </div>
                        )}
                      </div>
                    )}
                    {brand.login_badge_text.trim() && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-cyan-electric/35 bg-navy-950/60 px-2.5 py-0.5 text-[10px] font-semibold text-cyan-electric">
                        <Sparkles className="h-3 w-3" />
                        {brand.login_badge_text}
                      </span>
                    )}
                    {brand.login_headline.trim() && (
                      <div className="text-sm font-bold text-white">{brand.login_headline}</div>
                    )}
                    {brand.login_description.trim() && (
                      <p className="line-clamp-3 text-[11px] text-slate-200">{brand.login_description}</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {canManageCompany && (
            <button onClick={() => run(() => updateCompanyBrand(brand), "Identidade visual atualizada.")} disabled={pending} className="btn-primary text-xs">
              <Save className="h-4 w-4" /> Salvar marca e portal
            </button>
          )}
          </div>
        </div>
      )}

      {tab === "teams" && (
        <div className="space-y-6">
          <div className="card space-y-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-zinc-900">Departamentos da Empresa ({departments.length})</h2>
                <p className="text-xs text-zinc-500">
                  Os departamentos cadastrados aqui ficam disponíveis no campo <strong>Departamento</strong> do modal <em>Meu Perfil Profissional</em> (onde cada profissional vincula seu Cargo).
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {departments.length === 0 ? (
                <p className="text-xs text-zinc-400">Nenhum departamento cadastrado ainda.</p>
              ) : (
                departments.map((dept, idx) => (
                  <div
                    key={`${dept}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-800"
                  >
                    <span>{dept}</span>
                    {canManageCompany && (
                      <>
                        <button
                          type="button"
                          title="Editar departamento"
                          onClick={() => {
                            setEditingDeptIdx(idx);
                            setDeptDraft(dept);
                          }}
                          className="rounded p-0.5 text-zinc-400 hover:text-zinc-900"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Remover departamento"
                          onClick={() => {
                            const next = departments.filter((_, i) => i !== idx);
                            setDepartments(next);
                            run(() => saveCompanyDepartmentsAction(next), "Departamento removido.");
                          }}
                          className="rounded p-0.5 text-zinc-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                ))
              )}
            </div>
            {canManageCompany && (
              <div className="flex flex-wrap gap-2">
                <input
                  className="input max-w-sm text-xs"
                  placeholder="Nome do departamento (ex.: Comercial, Marketing, Financeiro)"
                  value={deptDraft}
                  onChange={(e) => setDeptDraft(e.target.value)}
                />
                <button
                  type="button"
                  disabled={pending || deptDraft.trim().length < 2}
                  onClick={() => {
                    const cleanName = deptDraft.trim();
                    if (cleanName.length < 2) return;
                    const next =
                      editingDeptIdx !== null
                        ? departments.map((d, i) => (i === editingDeptIdx ? cleanName : d))
                        : Array.from(new Set([...departments, cleanName]));
                    setDepartments(next);
                    setDeptDraft("");
                    setEditingDeptIdx(null);
                    run(
                      () => saveCompanyDepartmentsAction(next),
                      editingDeptIdx !== null ? "Departamento atualizado." : "Departamento adicionado.",
                    );
                  }}
                  className="btn-primary text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {editingDeptIdx !== null ? "Salvar departamento" : "Adicionar departamento"}
                </button>
                {editingDeptIdx !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDeptIdx(null);
                      setDeptDraft("");
                    }}
                    className="btn-secondary text-xs"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
          <div className="card space-y-4 p-5">
            <h2 className="text-sm font-bold text-zinc-900">Equipes internas ({teams.length})</h2>
            <div className="space-y-2">
              {teams.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 p-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-zinc-900">{t.name}</div>
                    <div className="text-zinc-500">
                      {t.kind} · capacidade {t.capacity} {t.description ? `· ${t.description}` : ""}
                    </div>
                  </div>
                  {canManageCompany && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        title="Editar equipe"
                        onClick={() =>
                          setTeamForm({
                            id: t.id,
                            name: t.name,
                            kind: t.kind,
                            description: t.description ?? "",
                            capacity: t.capacity,
                          })
                        }
                        className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                      >
                        <Pencil className="h-3.5 w-3.5" />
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
                        className="rounded p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {teams.length === 0 && <EmptyState title="Nenhuma equipe criada" />}
            </div>
            {canManageCompany && (
              <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-zinc-700">{teamForm.id ? "Editar equipe" : "Nova equipe"}</div>
                  {teamForm.id && (
                    <button
                      type="button"
                      onClick={() => setTeamForm({ name: "", kind: "comercial", description: "", capacity: 5 })}
                      className="text-[11px] text-zinc-500 hover:text-zinc-900"
                    >
                      Cancelar edição
                    </button>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <input className="input bg-white text-xs sm:col-span-1" placeholder="Nome da equipe" value={teamForm.name} onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })} />
                  <select className="input bg-white text-xs" value={teamForm.kind} onChange={(e) => setTeamForm({ ...teamForm, kind: e.target.value })}>
                    <option value="comercial">Comercial</option>
                    <option value="relacionamento">Relacionamento B2B</option>
                    <option value="visitantes">Visitantes</option>
                    <option value="operacional">Operacional</option>
                    <option value="atendimento">Atendimento / Suporte</option>
                    <option value="implantacao">Implantação / CS</option>
                    <option value="financeiro">Financeiro</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    className="input bg-white text-xs"
                    placeholder="Capacidade"
                    value={teamForm.capacity}
                    onChange={(e) => setTeamForm({ ...teamForm, capacity: Math.max(1, Number(e.target.value) || 5) })}
                  />
                </div>
                <div className="flex gap-2">
                  <input className="input bg-white text-xs" placeholder="Descrição breve" value={teamForm.description} onChange={(e) => setTeamForm({ ...teamForm, description: e.target.value })} />
                  <button
                    onClick={() =>
                      run(async () => {
                        const wasEdit = Boolean(teamForm.id);
                        const res = await saveTeam(teamForm);
                        if (res.ok) setTeamForm({ name: "", kind: "comercial", description: "", capacity: 5 });
                        return res.ok ? { ...res, message: wasEdit ? "Equipe atualizada." : "Equipe criada." } : res;
                      }, teamForm.id ? "Equipe atualizada." : "Equipe criada.")
                    }
                    disabled={pending}
                    className="btn-primary shrink-0 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" /> {teamForm.id ? "Salvar" : "Criar"}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-zinc-900">Filas de Atendimento ({queues.length})</h2>
              {canManageCompany && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => seedOperationalPresets(),
                      "Equipes e filas operacionais (Comercial, B2B, Visitantes, Bombeiros, Elétrica, Hidráulica, Manutenção, Logística) aplicadas!",
                    )
                  }
                  className="btn-secondary text-[11px]"
                >
                  <Plus className="h-3 w-3" /> Aplicar modelo operacional
                </button>
              )}
            </div>
            <div className="space-y-2">
              {queues.map((q) => (
                <div key={q.id} className="flex items-start justify-between gap-2 rounded-xl border border-zinc-200 p-3 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-zinc-900">{q.name}</span>
                      {q.is_default && <Badge className="bg-brand-50 text-brand-700">Padrão</Badge>}
                    </div>
                    <div className="text-zinc-500">{q.description || "Fila operacional"} · Canais: {q.channels?.join(", ")}</div>
                  </div>
                  {canManageCompany && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        title="Editar fila"
                        onClick={() =>
                          setQueueForm({
                            id: q.id,
                            name: q.name,
                            description: q.description ?? "",
                            channels: q.channels,
                            is_default: q.is_default,
                          })
                        }
                        className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Excluir fila"
                        onClick={async () => {
                          const ok = await confirmDialog({
                            title: "Excluir fila de atendimento",
                            description: `Tem certeza que deseja excluir a fila "${q.name}"? Esta ação não pode ser desfeita.`,
                            confirmLabel: "Excluir fila",
                            danger: true,
                          });
                          if (!ok) return;
                          run(() => deleteQueue(q.id), "Fila removida.");
                        }}
                        className="rounded p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {canManageCompany && (
              <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-zinc-700">{queueForm.id ? "Editar fila" : "Nova fila"}</div>
                  {queueForm.id && (
                    <button
                      type="button"
                      onClick={() => setQueueForm({ name: "", description: "" })}
                      className="text-[11px] text-zinc-500 hover:text-zinc-900"
                    >
                      Cancelar edição
                    </button>
                  )}
                </div>
                <input className="input bg-white text-xs" placeholder="Nome da fila (ex.: Suporte N2)" value={queueForm.name} onChange={(e) => setQueueForm({ ...queueForm, name: e.target.value })} />
                <div className="flex gap-2">
                  <input className="input bg-white text-xs" placeholder="Descrição" value={queueForm.description} onChange={(e) => setQueueForm({ ...queueForm, description: e.target.value })} />
                  <button
                    onClick={() =>
                      run(async () => {
                        const res = await saveQueue({
                          id: queueForm.id,
                          name: queueForm.name,
                          description: queueForm.description,
                          channels: queueForm.channels ?? ["whatsapp", "instagram", "portal", "manual"],
                          is_default: queueForm.is_default,
                        });
                        if (res.ok) setQueueForm({ name: "", description: "" });
                        return res;
                      }, queueForm.id ? "Fila atualizada." : "Fila criada.")
                    }
                    disabled={pending}
                    className="btn-primary shrink-0 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" /> {queueForm.id ? "Salvar fila" : "Criar fila"}
                  </button>
                </div>
              </div>
            )}
          </div>
          </div>
        </div>
      )}

      {tab === "rbac" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-xs leading-relaxed text-sky-950">
            <strong>Diferença entre Cargo e Perfil de Acesso:</strong>{" "}
            <span>
              <strong>Cargo</strong> é o papel executado pelo profissional dentro da empresa, vinculado a um departamento.{" "}
              <strong>Perfil de Acesso</strong> define o nível de acesso e permissão às informações da plataforma.
            </span>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="card space-y-3 p-5 lg:col-span-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-zinc-900">Pessoas e Perfis de Acesso ({members.length})</h2>
                  <p className="text-xs text-zinc-500">
                    Perfis representam nível de permissão às informações da plataforma (não cargo). O sistema impede remover ou rebaixar o último Administrador ativo.
                  </p>
                </div>
                {isCompanyAdmin && (
                  <button
                    type="button"
                    onClick={() => setAddMemberOpen(true)}
                    className="btn-primary text-xs shrink-0"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Adicionar Profissional
                  </button>
                )}
              </div>
              <div className="space-y-2.5">
                {members.map((m) => (
                  <MemberRowEditor
                    key={m.user_id}
                    member={m}
                    teams={teams}
                    canEdit={canManageUsers}
                    canResendInvite={isCompanyAdmin}
                    pending={pending}
                    onSave={(patch) => run(() => updateMemberAccess(patch), "Permissões do membro atualizadas.")}
                    onResendInvite={() =>
                      run(async () => {
                        const r = await resendMemberInviteAction(m.user_id);
                        if (!r.ok) return { ok: false, error: r.error };
                        if (!r.data?.emailSent) {
                          return { ok: false, error: r.data?.emailError || "Falha ao enviar e-mail." };
                        }
                        return { ok: true };
                      }, `E-mail de confirmação reenviado para ${m.email || "o profissional"}.`)
                    }
                  />
                ))}
              </div>
              <AddCompanyMemberModal
                open={addMemberOpen}
                onClose={() => setAddMemberOpen(false)}
                companyWorkspaceId={workspace.id}
                companyName={workspace.trade_name || workspace.name}
                companySlug={workspace.slug}
                teams={teams.map((t) => ({ id: t.id, name: t.name }))}
                members={members.map((m) => ({
                  user_id: m.user_id,
                  display_name: m.display_name,
                  email: m.email,
                  job_title: m.job_title,
                  access_profile: m.access_profile,
                  status: m.status,
                }))}
                accessibleCompanies={accessibleCompanies}
              />
            </div>

            <div className="card space-y-3 p-5">
              <h2 className="text-sm font-bold text-zinc-900">Simulador de Permissões (RBAC)</h2>
              <p className="text-xs text-zinc-500">Teste por que um perfil pode ou não executar determinada ação em qualquer módulo.</p>
              <Field label="Perfil">
                <select className="input text-xs" value={simProfile} onChange={(e) => setSimProfile(e.target.value as AccessProfile)}>
                  {PROFILES.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Módulo / Recurso">
                <select className="input text-xs" value={simResource} onChange={(e) => setSimResource(e.target.value as Resource)}>
                  {(Object.keys(RESOURCE_LABELS) as Resource[]).map((r) => (
                    <option key={r} value={r}>
                      {RESOURCE_LABELS[r].label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Ação">
                <select className="input text-xs" value={simAction} onChange={(e) => setSimAction(e.target.value as Action)}>
                  {ACTIONS.map((a) => (
                    <option key={a.key} value={a.key}>
                      {a.key} — {a.label}
                    </option>
                  ))}
                </select>
              </Field>
              <div className={`rounded-xl border p-3 text-xs ${simResult.allowed ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-900"}`}>
                <div className="font-bold">{simResult.allowed ? "Acesso PERMITIDO" : "Acesso NEGADO"}</div>
                <p className="mt-1">{simResult.reason}</p>
              </div>
            </div>
          </div>

          <div className="card space-y-3 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-zinc-900">
                  Barra de Seleção &ldquo;Visão por Perfil&rdquo; no Dashboard
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Escolha quais Perfis de Acesso podem alternar a visão de outros painéis no topo do Dashboard.
                  Para todos os demais perfis, será exibida somente a página correspondente ao próprio perfil do usuário logado.
                  (O <strong>Administrador Global</strong> sempre mantém acesso.)
                </p>
              </div>
              {canManageUsers && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => saveRoleSwitcherProfilesAction(roleSwitcherProfiles),
                      "Permissão da barra de Visão por Perfil atualizada.",
                    )
                  }
                  className="btn-primary text-xs shrink-0"
                >
                  <Save className="h-3.5 w-3.5" /> Salvar configuração
                </button>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {PROFILES.map((p) => {
                const checked = roleSwitcherProfiles.includes(p.key);
                return (
                  <label
                    key={p.key}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs transition ${
                      checked
                        ? "border-brand-300 bg-brand-50/60 font-semibold text-navy-900"
                        : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                    } ${!canManageUsers ? "opacity-60 cursor-not-allowed" : ""}`}
                  >
                    <input
                      type="checkbox"
                      disabled={!canManageUsers}
                      checked={checked}
                      onChange={(e) => {
                        setRoleSwitcherProfiles((prev) =>
                          e.target.checked
                            ? Array.from(new Set([...prev, p.key]))
                            : prev.filter((item) => item !== p.key),
                        );
                      }}
                      className="accent-brand-600"
                    />
                    <span className="truncate">{p.name}</span>
                  </label>
                );
              })}
            </div>
            {!canManageUsers && (
              <p className="text-[11px] text-zinc-400">
                Somente o Administrador da Empresa pode alterar esta configuração.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === "sla" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="card space-y-4 p-5">
            <h2 className="text-sm font-bold text-zinc-900">Expediente e Feriados (cálculo de SLA)</h2>
            <div className="flex flex-wrap gap-2">
              {WEEK_DAYS.map((d) => {
                const active = days.includes(d.n);
                return (
                  <button
                    key={d.n}
                    type="button"
                    onClick={() => setDays((prev) => (active ? prev.filter((x) => x !== d.n) : [...prev, d.n].sort()))}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${active ? "bg-brand-600 text-white" : "bg-zinc-100 text-zinc-600"}`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Início do expediente">
                <input type="time" className="input text-sm" value={bhStart} onChange={(e) => setBhStart(e.target.value)} />
              </Field>
              <Field label="Fim do expediente">
                <input type="time" className="input text-sm" value={bhEnd} onChange={(e) => setBhEnd(e.target.value)} />
              </Field>
            </div>
            <Field label="Feriados (um por linha no formato AAAA-MM-DD)">
              <textarea rows={4} className="input font-mono text-xs" value={holidaysRaw} onChange={(e) => setHolidaysRaw(e.target.value)} placeholder="2026-12-25" />
            </Field>
            {canManageCompany && (
              <button
                onClick={() =>
                  run(
                    () =>
                      updateBusinessHours({
                        days,
                        start: bhStart,
                        end: bhEnd,
                        holidays: holidaysRaw
                          .split(/\r?\n/)
                          .map((s) => s.trim())
                          .filter(Boolean),
                      }),
                    "Horário comercial e feriados salvos.",
                  )
                }
                disabled={pending}
                className="btn-primary text-xs"
              >
                <Save className="h-4 w-4" /> Salvar expediente
              </button>
            )}
          </div>

          <div className="card space-y-3 p-5">
            <h2 className="text-sm font-bold text-zinc-900">Políticas de SLA por Prioridade</h2>
            <div className="space-y-3">
              {slas.map((s) => (
                <SlaPolicyEditor
                  key={s.id}
                  policy={s}
                  canEdit={canManageCompany}
                  pending={pending}
                  onSave={(patch) => run(() => saveSlaPolicy(patch), `SLA (${patch.priority}) atualizado.`)}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "fields" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="card space-y-3 p-5 lg:col-span-2">
            <h2 className="text-sm font-bold text-zinc-900">Campos Customizados ({customFields.length})</h2>
            {customFields.length === 0 ? (
              <EmptyState title="Nenhum campo customizado criado ainda" />
            ) : (
              <div className="divide-y divide-zinc-100">
                {customFields.map((cf) => (
                  <div key={cf.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-zinc-900">{cf.label}</span>
                        <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px]">{cf.object}.{cf.key}</code>
                        <Badge className="bg-zinc-100 text-zinc-600">{cf.field_type}</Badge>
                        {cf.required && <Badge className="bg-amber-50 text-amber-700">Obrigatório</Badge>}
                        {cf.sensitive && <Badge className="bg-red-50 text-red-700">Sensível (LGPD)</Badge>}
                      </div>
                    </div>
                    {canManageCompany && (
                      <button
                        type="button"
                        title="Excluir campo customizado"
                        onClick={async () => {
                          const ok = await confirmDialog({
                            title: "Excluir campo customizado",
                            description: `Tem certeza que deseja excluir o campo "${cf.label}" (${cf.object}.${cf.key})? Esta ação não pode ser desfeita.`,
                            confirmLabel: "Excluir campo",
                            danger: true,
                          });
                          if (!ok) return;
                          run(() => deleteCustomField(cf.id), "Campo removido.");
                        }}
                        className="rounded p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="card space-y-3 p-5">
            <h3 className="text-sm font-bold text-zinc-900">Novo campo no-code</h3>
            <Field label="Objeto">
              <select className="input text-xs" value={cfForm.object} onChange={(e) => setCfForm({ ...cfForm, object: e.target.value as typeof cfForm.object })}>
                <option value="contact">Contato</option>
                <option value="company">Empresa</option>
                <option value="deal">Negócio</option>
                <option value="ticket">Chamado</option>
                <option value="product">Produto/Serviço</option>
              </select>
            </Field>
            <Field label="Rótulo visível">
              <input className="input text-xs" value={cfForm.label} onChange={(e) => setCfForm({ ...cfForm, label: e.target.value })} placeholder="Ex.: Unidade de interesse" />
            </Field>
            <Field label="Chave interna (snake_case)">
              <input className="input text-xs font-mono" value={cfForm.key} onChange={(e) => setCfForm({ ...cfForm, key: e.target.value })} placeholder="unidade_interesse" />
            </Field>
            <Field label="Tipo">
              <select className="input text-xs" value={cfForm.field_type} onChange={(e) => setCfForm({ ...cfForm, field_type: e.target.value })}>
                <option value="text">Texto</option>
                <option value="number">Número</option>
                <option value="date">Data</option>
                <option value="select">Lista de opções</option>
                <option value="boolean">Sim / Não</option>
              </select>
            </Field>
            {cfForm.field_type === "select" && (
              <Field label="Opções (separadas por vírgula)">
                <input className="input text-xs" value={cfForm.optionsRaw} onChange={(e) => setCfForm({ ...cfForm, optionsRaw: e.target.value })} />
              </Field>
            )}
            <label className="flex items-center gap-2 text-xs text-zinc-700">
              <input type="checkbox" checked={cfForm.required} onChange={(e) => setCfForm({ ...cfForm, required: e.target.checked })} />
              Campo obrigatório
            </label>
            <label className="flex items-center gap-2 text-xs text-zinc-700">
              <input type="checkbox" checked={cfForm.sensitive} onChange={(e) => setCfForm({ ...cfForm, sensitive: e.target.checked })} />
              Dado sensível (oculto para scoring comercial)
            </label>
            {canManageCompany && (
              <button
                onClick={() =>
                  run(async () => {
                    const res = await saveCustomField({
                      object: cfForm.object,
                      key: cfForm.key,
                      label: cfForm.label,
                      field_type: cfForm.field_type,
                      required: cfForm.required,
                      sensitive: cfForm.sensitive,
                      options: cfForm.optionsRaw.split(",").map((s) => s.trim()).filter(Boolean),
                    });
                    if (res.ok) setCfForm({ ...cfForm, key: "", label: "", optionsRaw: "" });
                    return res;
                  }, "Campo customizado criado.")
                }
                disabled={pending}
                className="btn-primary w-full text-xs"
              >
                <Plus className="h-4 w-4" /> Adicionar campo
              </button>
            )}
          </div>
        </div>
      )}

      {tab === "security" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-brand-200/80 bg-brand-50/40 px-4 py-3 text-xs text-zinc-700">
            As configurações abaixo aplicam-se exclusivamente à forma de autenticação e acesso da empresa logada:{" "}
            <strong className="text-zinc-900">{workspace.trade_name || workspace.name}</strong>.
          </div>
          <MfaAdminCard
            initialEnabled={isFeatureEnabled(workspace.settings, "mfa_required_roles")}
            isCompanyAdmin={isCompanyAdmin}
            currentUserId={currentUserId}
            members={members}
            onFeedback={setFeedback}
          />
        </div>
      )}

      {tab === "governance" && (
        <div className="space-y-6">
          <div className="card space-y-4 p-5">
            <h2 className="text-sm font-bold text-zinc-900">Encarregado de Dados (DPO) & Documentos LGPD</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nome do DPO (Encarregado LGPD)">
                <input className="input text-sm" value={lgpdLegal.dpo_name} onChange={(e) => setLgpdLegal({ ...lgpdLegal, dpo_name: e.target.value })} disabled={!canManageCompany} />
              </Field>
              <Field label="E-mail do DPO">
                <input className="input text-sm" value={lgpdLegal.dpo_email} onChange={(e) => setLgpdLegal({ ...lgpdLegal, dpo_email: e.target.value })} disabled={!canManageCompany} />
              </Field>
              <Field label="URL Política de Privacidade">
                <input className="input text-sm" value={lgpdLegal.privacy_policy_url} onChange={(e) => setLgpdLegal({ ...lgpdLegal, privacy_policy_url: e.target.value })} disabled={!canManageCompany} />
              </Field>
              <Field label="URL Termos de Uso">
                <input className="input text-sm" value={lgpdLegal.terms_url} onChange={(e) => setLgpdLegal({ ...lgpdLegal, terms_url: e.target.value })} disabled={!canManageCompany} />
              </Field>
            </div>
            {canManageCompany && (
              <button onClick={() => run(() => saveCompanyLgpdAction(lgpdLegal), "Dados de DPO e LGPD atualizados.")} disabled={pending} className="btn-primary text-xs">
                <Save className="h-4 w-4" /> Salvar dados LGPD
              </button>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="card space-y-4 p-5">
            <h2 className="text-sm font-bold text-zinc-900">Solicitações de Titulares (LGPD)</h2>
            <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <input className="input bg-white text-xs" placeholder="Nome do titular" value={lgpdForm.requester_name} onChange={(e) => setLgpdForm({ ...lgpdForm, requester_name: e.target.value })} />
                <input className="input bg-white text-xs" placeholder="E-mail do titular" value={lgpdForm.requester_email} onChange={(e) => setLgpdForm({ ...lgpdForm, requester_email: e.target.value })} />
              </div>
              <div className="flex gap-2">
                <select className="input bg-white text-xs" value={lgpdForm.type} onChange={(e) => setLgpdForm({ ...lgpdForm, type: e.target.value as typeof lgpdForm.type })}>
                  <option value="access">Acesso aos dados</option>
                  <option value="correction">Correção</option>
                  <option value="deletion">Exclusão</option>
                  <option value="anonymization">Anonimização</option>
                  <option value="portability">Portabilidade</option>
                  <option value="revoke_consent">Revogar consentimento</option>
                </select>
                <button
                  onClick={() =>
                    run(async () => {
                      const res = await createPrivacyRequest(lgpdForm);
                      if (res.ok) setLgpdForm({ requester_name: "", requester_email: "", type: "access", notes: "" });
                      return res;
                    }, "Protocolo LGPD registrado.")
                  }
                  disabled={pending}
                  className="btn-primary shrink-0 text-xs"
                >
                  Registrar
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {privacyRequests.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 p-3 text-xs">
                  <div>
                    <div className="font-bold text-zinc-900">{p.requester_name}</div>
                    <div className="text-zinc-500">
                      {p.type} · {p.requester_email || "sem e-mail"} · Prazo: {p.due_at ? new Date(p.due_at).toLocaleDateString("pt-BR") : "—"}
                    </div>
                  </div>
                  <select
                    className="input w-36 text-xs"
                    value={p.status}
                    disabled={pending}
                    onChange={(e) => run(() => updatePrivacyStatus(p.id, e.target.value as "open" | "in_progress" | "done" | "rejected"), "Status LGPD atualizado.")}
                  >
                    <option value="open">Aberto</option>
                    <option value="in_progress">Em análise</option>
                    <option value="done">Concluído</option>
                    <option value="rejected">Indeferido</option>
                  </select>
                </div>
              ))}
              {privacyRequests.length === 0 && <EmptyState title="Nenhuma solicitação LGPD registrada" />}
            </div>
          </div>

            <AuditLogsPanel initialLogs={auditLogs} canViewAudit={canViewAudit} />
          </div>
        </div>
      )}

      {cropState && (
        <LogoCropModal
          src={cropState.src}
          initialFormat={cropState.format}
          naturalSize={cropState.naturalSize}
          onCancel={() => setCropState(null)}
          onConfirm={(dataUrl, format) => {
            setBrand((prev) => ({ ...prev, logo_url: dataUrl, logo_format: format }));
            setCropState(null);
            setFeedback({
              ok: true,
              text: `Logotipo ajustado (${format === "square" ? "1:1 até 500×500px" : "16:9 até 500px altura"}). Clique em "Salvar marca e portal" para aplicar.`,
            });
          }}
        />
      )}
    </div>
  );
}

function MemberRowEditor({
  member,
  teams,
  canEdit,
  canResendInvite = false,
  pending,
  onSave,
  onResendInvite,
}: {
  member: MemberRow;
  teams: TeamRow[];
  canEdit: boolean;
  canResendInvite?: boolean;
  pending: boolean;
  onSave: (patch: {
    targetUserId: string;
    access_profile: AccessProfile;
    status: string;
    team_id: string | null;
    display_name?: string;
    job_title?: string;
    capacity?: number;
  }) => void;
  onResendInvite?: () => void;
}) {
  const [profile, setProfile] = useState<AccessProfile>((member.access_profile as AccessProfile) || "administrador");
  const [status, setStatus] = useState(member.status || "active");
  const [teamId, setTeamId] = useState(member.team_id || "");

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 p-3 text-xs">
      <div>
        <div className="flex items-center gap-2 font-bold text-zinc-900">
          <span>{member.display_name || member.email || member.user_id.slice(0, 8)}</span>
          {member.status === "pending" && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
              Aguardando confirmação
            </span>
          )}
        </div>
        <div className="text-zinc-500">
          {member.email || "Membro da equipe"}
          {member.job_title ? ` · ${member.job_title}` : ""}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className="input text-xs" value={profile} disabled={!canEdit} onChange={(e) => setProfile(e.target.value as AccessProfile)}>
          {PROFILES.map((p) => (
            <option key={p.key} value={p.key}>
              {p.name}
            </option>
          ))}
        </select>
        <select className="input text-xs" value={teamId} disabled={!canEdit} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">Sem equipe</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select className="input text-xs" value={status} disabled={!canEdit} onChange={(e) => setStatus(e.target.value)}>
          <option value="active">Ativo</option>
          <option value="pending">Pendente</option>
          <option value="suspended">Suspenso</option>
        </select>
        {canResendInvite && member.status === "pending" && onResendInvite && (
          <button
            type="button"
            disabled={pending}
            onClick={onResendInvite}
            className="btn-secondary text-xs"
            title="Reenviar e-mail de confirmação"
          >
            <Mail className="h-3.5 w-3.5" /> Reenviar
          </button>
        )}
        {canEdit && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              onSave({
                targetUserId: member.user_id,
                access_profile: profile,
                status,
                team_id: teamId || null,
                display_name: member.display_name ?? undefined,
                job_title: member.job_title ?? undefined,
                capacity: member.capacity,
              })
            }
            className="btn-secondary text-xs"
          >
            Salvar
          </button>
        )}
      </div>
    </div>
  );
}

function SlaPolicyEditor({
  policy,
  canEdit,
  pending,
  onSave,
}: {
  policy: SlaRow;
  canEdit: boolean;
  pending: boolean;
  onSave: (patch: { id: string; name: string; priority: SlaRow["priority"]; first_response_minutes: number; resolution_minutes: number }) => void;
}) {
  const [firstMin, setFirstMin] = useState(policy.first_response_minutes);
  const [resMin, setResMin] = useState(policy.resolution_minutes);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 p-3 text-xs">
      <div>
        <div className="font-bold text-zinc-900">{policy.name}</div>
        <div className="uppercase text-zinc-500">Prioridade: {policy.priority}</div>
      </div>
      <div className="flex items-center gap-2">
        <label className="text-[11px] text-zinc-500">
          1ª resp. (min)
          <input type="number" className="input mt-0.5 w-20 text-xs" value={firstMin} disabled={!canEdit} onChange={(e) => setFirstMin(Number(e.target.value) || 15)} />
        </label>
        <label className="text-[11px] text-zinc-500">
          Resolução (min)
          <input type="number" className="input mt-0.5 w-20 text-xs" value={resMin} disabled={!canEdit} onChange={(e) => setResMin(Number(e.target.value) || 60)} />
        </label>
        {canEdit && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              onSave({
                id: policy.id,
                name: policy.name,
                priority: policy.priority,
                first_response_minutes: firstMin,
                resolution_minutes: resMin,
              })
            }
            className="btn-secondary mt-4 text-xs"
          >
            Salvar
          </button>
        )}
      </div>
    </div>
  );
}
