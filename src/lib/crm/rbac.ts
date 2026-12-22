/**
 * RBAC por perfil de acesso (PRD §2.6). Os perfis são templates de permissão,
 * não cargos. Ações: A (administrar), C (criar), R (consultar), U (editar),
 * D (desativar/excluir), P (publicar/aprovar), E (exportar).
 * Escopos: ALL (empresa), T (equipe/fila), O (próprios), CT (condicionado).
 */

export type AccessProfile =
  | "administrador"
  | "diretor"
  | "gestor"
  | "supervisor"
  | "coordenador"
  | "analista"
  | "atendente"
  | "visualizador";

export type Action = "A" | "C" | "R" | "U" | "D" | "P" | "E";
export type Scope = "ALL" | "T" | "O" | "CT" | "NONE";

export const PROFILES: { key: AccessProfile; name: string; description: string; scope: string }[] = [
  { key: "administrador", name: "Administrador", description: "Administração integral da empresa", scope: "Toda a empresa (exceto segredos em texto puro)" },
  { key: "diretor", name: "Diretor", description: "Governança, visão executiva, aprovações e indicadores", scope: "Toda a empresa em leitura; aprovações estratégicas" },
  { key: "gestor", name: "Gestor", description: "Gestão de área, metas, equipes e configurações operacionais", scope: "Unidades, áreas e equipes sob responsabilidade" },
  { key: "supervisor", name: "Supervisor", description: "Supervisão operacional, filas, qualidade e escalonamento", scope: "Equipes e filas supervisionadas" },
  { key: "coordenador", name: "Coordenador", description: "Coordenação de rotinas, distribuição e validações", scope: "Equipes, carteiras ou processos coordenados" },
  { key: "analista", name: "Analista", description: "Execução técnica/analítica, cadastro e relatórios", scope: "Registros próprios, compartilhados e da equipe" },
  { key: "atendente", name: "Atendente", description: "Atendimento e atualização das demandas recebidas", scope: "Conversas, contatos e chamados próprios ou da fila" },
  { key: "visualizador", name: "Visualizador", description: "Consulta somente leitura aos módulos operacionais, sem edição ou exportação", scope: "Leitura geral (sem segredos, auditoria ou alterações)" },
];

export type Resource =
  | "company_profile"
  | "brand"
  | "teams"
  | "users"
  | "profiles"
  | "plan"
  | "security"
  | "privacy"
  | "audit"
  | "contacts"
  | "companies"
  | "deals"
  | "pipelines"
  | "products"
  | "activities"
  | "imports"
  | "exports"
  | "channels"
  | "conversations"
  | "tickets"
  | "sla"
  | "knowledge"
  | "flows"
  | "agents"
  | "automations"
  | "lead_intelligence"
  | "custom_fields"
  | "reports"
  | "cms";

export const RESOURCE_LABELS: Record<Resource, { label: string; group: string }> = {
  company_profile: { label: "Dados cadastrais da empresa", group: "Administração da empresa" },
  brand: { label: "Marca, tema e white-label", group: "Administração da empresa" },
  teams: { label: "Equipes e skills", group: "Administração da empresa" },
  users: { label: "Usuários internos e convites", group: "Administração da empresa" },
  profiles: { label: "Perfis e permissões", group: "Administração da empresa" },
  plan: { label: "Plano, cotas e consumo", group: "Administração da empresa" },
  security: { label: "Segurança, SSO e MFA", group: "Administração da empresa" },
  privacy: { label: "Retenção, privacidade e LGPD", group: "Administração da empresa" },
  audit: { label: "Auditoria", group: "Administração da empresa" },
  contacts: { label: "Contatos", group: "CRM e gestão comercial" },
  companies: { label: "Empresas/contas", group: "CRM e gestão comercial" },
  deals: { label: "Negócios/oportunidades", group: "CRM e gestão comercial" },
  pipelines: { label: "Funis e etapas", group: "CRM e gestão comercial" },
  products: { label: "Produtos e serviços", group: "CRM e gestão comercial" },
  activities: { label: "Atividades e tarefas", group: "CRM e gestão comercial" },
  imports: { label: "Importações", group: "CRM e gestão comercial" },
  exports: { label: "Exportações", group: "CRM e gestão comercial" },
  channels: { label: "Contas de canal", group: "Atendimento, canais e chamados" },
  conversations: { label: "Conversas", group: "Atendimento, canais e chamados" },
  tickets: { label: "Chamados", group: "Atendimento, canais e chamados" },
  sla: { label: "SLA e escalonamento", group: "Atendimento, canais e chamados" },
  knowledge: { label: "Bases de conhecimento", group: "Conhecimento, chatbot, IA e automação" },
  flows: { label: "Chatbots de fluxo", group: "Conhecimento, chatbot, IA e automação" },
  agents: { label: "Agentes de IA", group: "Conhecimento, chatbot, IA e automação" },
  automations: { label: "Automações", group: "Conhecimento, chatbot, IA e automação" },
  lead_intelligence: { label: "Lead Intelligence (scoring)", group: "Conhecimento, chatbot, IA e automação" },
  custom_fields: { label: "Campos customizados", group: "Integrações, dados e governança" },
  reports: { label: "Relatórios e dashboards", group: "Integrações, dados e governança" },
  cms: { label: "CMS & Landing Pages", group: "Conhecimento, chatbot, IA e automação" },
};

/** Grant compacto: "ACRUDE:ALL" → ações + escopo. Vazio = não permitido. */
type Grant = string;

const M: Record<Resource, Record<AccessProfile, Grant>> = {
  company_profile: { administrador: "ACRU:ALL", diretor: "R:ALL", gestor: "R:T", supervisor: "R:T", coordenador: "R:T", analista: "R:O", atendente: "R:O", visualizador: "R:ALL" },
  brand: { administrador: "ACRUP:ALL", diretor: "RP:CT", gestor: "R:CT", supervisor: "R:ALL", coordenador: "R:ALL", analista: "R:ALL", atendente: "", visualizador: "" },
  teams: { administrador: "ACRUD:ALL", diretor: "R:ALL", gestor: "ACRU:T", supervisor: "CRU:T", coordenador: "CRU:T", analista: "R:T", atendente: "R:O", visualizador: "R:ALL" },
  users: { administrador: "ACRUD:ALL", diretor: "R:ALL", gestor: "CRU:CT", supervisor: "RU:T", coordenador: "RU:T", analista: "R:O", atendente: "R:O", visualizador: "" },
  profiles: { administrador: "ACRUDP:CT", diretor: "R:ALL", gestor: "R:T", supervisor: "R:ALL", coordenador: "R:ALL", analista: "R:O", atendente: "", visualizador: "" },
  plan: { administrador: "AR:ALL", diretor: "R:ALL", gestor: "R:CT", supervisor: "R:CT", coordenador: "R:CT", analista: "R:CT", atendente: "", visualizador: "" },
  security: { administrador: "ACRUP:CT", diretor: "RP:CT", gestor: "R:CT", supervisor: "", coordenador: "", analista: "R:O", atendente: "R:O", visualizador: "" },
  privacy: { administrador: "ACRUP:CT", diretor: "RP:CT", gestor: "R:T", supervisor: "R:ALL", coordenador: "R:ALL", analista: "R:CT", atendente: "", visualizador: "" },
  audit: { administrador: "RE:CT", diretor: "RE:CT", gestor: "RE:CT", supervisor: "R:CT", coordenador: "R:CT", analista: "R:CT", atendente: "", visualizador: "" },
  contacts: { administrador: "ACRUDE:ALL", diretor: "RE:ALL", gestor: "ACRUE:T", supervisor: "CRU:T", coordenador: "CRU:T", analista: "CRU:T", atendente: "CRU:O", visualizador: "R:ALL" },
  companies: { administrador: "ACRUDE:ALL", diretor: "RE:ALL", gestor: "ACRUE:T", supervisor: "CRU:T", coordenador: "CRU:T", analista: "CRU:T", atendente: "RU:O", visualizador: "R:ALL" },
  deals: { administrador: "ACRUDE:ALL", diretor: "REP:ALL", gestor: "ACRUE:T", supervisor: "CRU:T", coordenador: "CRU:T", analista: "CRU:T", atendente: "RU:CT", visualizador: "R:ALL" },
  pipelines: { administrador: "ACRUDP:ALL", diretor: "RP:CT", gestor: "ACRUP:T", supervisor: "RU:T", coordenador: "RU:T", analista: "R:ALL", atendente: "R:ALL", visualizador: "R:ALL" },
  products: { administrador: "ACRUDE:ALL", diretor: "RE:ALL", gestor: "ACRUE:T", supervisor: "RU:T", coordenador: "RU:T", analista: "RU:T", atendente: "R:ALL", visualizador: "R:ALL" },
  activities: { administrador: "ACRUDE:ALL", diretor: "RE:ALL", gestor: "ACRUE:T", supervisor: "CRU:T", coordenador: "CRU:T", analista: "CRU:T", atendente: "CRU:O", visualizador: "R:ALL" },
  imports: { administrador: "ACRUE:CT", diretor: "RE:CT", gestor: "CRUE:CT", supervisor: "CRU:CT", coordenador: "CRU:CT", analista: "CRU:CT", atendente: "", visualizador: "R:ALL" },
  exports: { administrador: "ACRE:CT", diretor: "REP:CT", gestor: "CRE:CT", supervisor: "E:CT", coordenador: "E:CT", analista: "E:CT", atendente: "", visualizador: "" },
  channels: { administrador: "ACRUDP:CT", diretor: "R:ALL", gestor: "ACRU:CT", supervisor: "RU:T", coordenador: "RU:T", analista: "R:T", atendente: "R:ALL", visualizador: "R:ALL" },
  conversations: { administrador: "ACRUDE:ALL", diretor: "RE:CT", gestor: "ARUE:T", supervisor: "ARU:T", coordenador: "ARU:T", analista: "RU:T", atendente: "RU:T", visualizador: "R:ALL" },
  tickets: { administrador: "ACRUDE:CT", diretor: "RE:CT", gestor: "ACRUE:T", supervisor: "ACRU:T", coordenador: "ACRU:T", analista: "CRU:T", atendente: "CRU:T", visualizador: "R:ALL" },
  sla: { administrador: "ACRUDP:ALL", diretor: "RP:CT", gestor: "ACRUDP:T", supervisor: "RU:T", coordenador: "RU:T", analista: "R:T", atendente: "R:T", visualizador: "R:ALL" },
  knowledge: { administrador: "ACRUDP:ALL", diretor: "RP:CT", gestor: "ACRUP:T", supervisor: "CRU:T", coordenador: "CRU:T", analista: "CRU:T", atendente: "R:T", visualizador: "R:ALL" },
  flows: { administrador: "ACRUDP:CT", diretor: "RP:CT", gestor: "ACRUP:CT", supervisor: "CRU:T", coordenador: "CRU:T", analista: "CRU:T", atendente: "R:ALL", visualizador: "R:ALL" },
  agents: { administrador: "ACRUDP:CT", diretor: "RP:CT", gestor: "ACRUP:CT", supervisor: "CRU:T", coordenador: "CRU:T", analista: "CRU:T", atendente: "R:ALL", visualizador: "R:ALL" },
  automations: { administrador: "ACRUDP:CT", diretor: "RP:CT", gestor: "ACRUP:T", supervisor: "CRU:T", coordenador: "CRU:T", analista: "CRU:T", atendente: "R:O", visualizador: "R:ALL" },
  lead_intelligence: { administrador: "ACRUDP:CT", diretor: "RP:CT", gestor: "ACRUP:T", supervisor: "R:T", coordenador: "R:T", analista: "RU:T", atendente: "R:O", visualizador: "R:ALL" },
  custom_fields: { administrador: "ACRUDP:ALL", diretor: "RP:CT", gestor: "ACRUP:T", supervisor: "RU:T", coordenador: "RU:T", analista: "RU:T", atendente: "R:ALL", visualizador: "R:ALL" },
  reports: { administrador: "ACRUDE:ALL", diretor: "RE:ALL", gestor: "ACRUE:T", supervisor: "CRUE:T", coordenador: "CRUE:T", analista: "CRUE:T", atendente: "R:O", visualizador: "R:ALL" },
  cms: { administrador: "ACRUDP:ALL", diretor: "RP:ALL", gestor: "ACRUP:T", supervisor: "CRU:T", coordenador: "CRU:T", analista: "CRU:T", atendente: "R:T", visualizador: "R:ALL" },
};

export const ALL_RESOURCES = Object.keys(M) as Resource[];
export const ACTIONS: { key: Action; label: string }[] = [
  { key: "A", label: "Administrar" },
  { key: "C", label: "Criar" },
  { key: "R", label: "Consultar" },
  { key: "U", label: "Editar" },
  { key: "D", label: "Excluir" },
  { key: "P", label: "Publicar" },
  { key: "E", label: "Exportar" },
];

export function normalizeProfile(raw?: string | null, role?: string | null): AccessProfile {
  const p = String(raw ?? "").toLowerCase().trim();
  if (PROFILES.some((x) => x.key === p)) return p as AccessProfile;
  // mapeamento dos slugs canônicos dos Painéis por Perfil
  if (p === "director") return "diretor";
  if (p === "commercial_manager") return "gestor";
  if (p === "commercial_executive") return "atendente";
  if (p === "commercial_analyst") return "analista";
  // compatibilidade com papéis antigos (owner/admin/agent)
  if (role === "agent") return "atendente";
  return "administrador";
}

export function parseGrant(g: Grant): { actions: Action[]; scope: Scope } {
  if (!g) return { actions: [], scope: "NONE" };
  const [acts, scope] = g.split(":");
  return { actions: acts.split("") as Action[], scope: (scope as Scope) || "ALL" };
}

export function grantFor(profile: AccessProfile, resource: Resource, overrides?: Partial<Record<Resource, Grant>>) {
  const raw = overrides?.[resource] ?? M[resource]?.[profile] ?? "";
  return parseGrant(raw);
}

export function can(
  profile: AccessProfile,
  resource: Resource,
  action: Action,
  overrides?: Partial<Record<Resource, Grant>>,
): boolean {
  const { actions } = grantFor(profile, resource, overrides);
  // Apenas Administrador pode excluir registros ("D")
  if (action === "D" && profile !== "administrador") return false;
  // "A" (administrar) implica ações operacionais C, R, U (e D para administrador)
  if (actions.includes(action)) return true;
  if (actions.includes("A") && ["C", "R", "U", "D"].includes(action)) return true;
  return false;
}

/** Explicação para o simulador de permissões (PRD §2.7.6). */
export function explain(profile: AccessProfile, resource: Resource, action: Action) {
  const { actions, scope } = grantFor(profile, resource);
  const allowed = can(profile, resource, action);
  const profileName = PROFILES.find((p) => p.key === profile)?.name ?? profile;
  const actionLabel = ACTIONS.find((a) => a.key === action)?.label ?? action;
  const scopeLabel: Record<Scope, string> = {
    ALL: "toda a empresa",
    T: "registros da equipe/fila/carteira",
    O: "somente registros próprios ou atribuídos",
    CT: "condicionado a política, MFA, aprovação ou escopo",
    NONE: "sem acesso",
  };
  return {
    allowed,
    profile: profileName,
    resource: RESOURCE_LABELS[resource].label,
    action: actionLabel,
    scope: scopeLabel[scope],
    grantedActions: actions,
    reason: allowed
      ? `Permitido: o perfil ${profileName} possui "${actionLabel}" em ${RESOURCE_LABELS[resource].label} com escopo de ${scopeLabel[scope]}.`
      : actions.length === 0
        ? `Negado: o perfil ${profileName} não possui acesso a ${RESOURCE_LABELS[resource].label} por padrão.`
        : `Negado: o perfil ${profileName} possui apenas [${actions.join(", ")}] em ${RESOURCE_LABELS[resource].label}; a ação "${actionLabel}" não está concedida.`,
  };
}

/** Impede remover/rebaixar o último administrador ativo (PRD §2.6.9). */
export function wouldRemoveLastAdmin(
  members: { user_id: string; access_profile: string; status: string; role?: string }[],
  targetUserId: string,
  next: { access_profile?: string; status?: string; removing?: boolean },
): boolean {
  const activeAdmins = members.filter(
    (m) => normalizeProfile(m.access_profile, m.role) === "administrador" && m.status !== "suspended" && m.status !== "removed",
  );
  const target = activeAdmins.find((m) => m.user_id === targetUserId);
  if (!target) return false;
  if (activeAdmins.length > 1) return false;
  if (next.removing) return true;
  if (next.status && next.status !== "active") return true;
  if (next.access_profile && normalizeProfile(next.access_profile) !== "administrador") return true;
  return false;
}
