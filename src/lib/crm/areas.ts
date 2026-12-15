export type ServiceArea = "commercial" | "relationship" | "public";

export interface AreaMeta {
  key: ServiceArea;
  label: string;
  shortLabel: string;
  tagLabel: string;
  description: string;
  badgeClass: string;
  dotClass: string;
  activeTabClass: string;
}

export const SERVICE_AREAS: ServiceArea[] = ["commercial", "relationship", "public"];

export const AREA_META: Record<ServiceArea, AreaMeta> = {
  commercial: {
    key: "commercial",
    label: "Comercial",
    shortLabel: "Comercial",
    tagLabel: "Lead",
    description: "Captação de leads, qualificação, funil de vendas e negociações.",
    badgeClass: "border-amber-200 bg-amber-100 text-amber-800",
    dotClass: "bg-amber-500",
    activeTabClass: "bg-amber-50 text-amber-900 border-amber-300",
  },
  relationship: {
    key: "relationship",
    label: "Relacionamento B2B",
    shortLabel: "Relacionamento",
    tagLabel: "Cliente B2B",
    description: "Pós-venda, suporte a clientes, parceiros B2B e chamados operacionais.",
    badgeClass: "border-rose-200 bg-rose-100 text-rose-800",
    dotClass: "bg-rose-500",
    activeTabClass: "bg-rose-50 text-rose-900 border-rose-300",
  },
  public: {
    key: "public",
    label: "Visitantes",
    shortLabel: "Visitantes",
    tagLabel: "Dúvida Geral",
    description: "Público geral: horários, localização, eventos, promoções e informações.",
    badgeClass: "border-sky-200 bg-sky-100 text-sky-800",
    dotClass: "bg-sky-500",
    activeTabClass: "bg-sky-50 text-sky-900 border-sky-300",
  },
};

export function normalizeArea(raw?: string | null): ServiceArea {
  if (raw === "relationship" || raw === "public" || raw === "commercial") return raw;
  return "commercial";
}

export function isValidAreaFilter(raw?: string | null): raw is ServiceArea | "all" {
  return raw === "all" || raw === "commercial" || raw === "relationship" || raw === "public";
}

const AREA_TAG_PREFIX = "area:";

/**
 * Resolve a área da conversa com compatibilidade progressiva:
 * 1) Coluna nativa `conversations.area` (quando migration 0013 estiver aplicada e preenchida)
 * 2) Tag `area:<commercial|relationship|public>` em `conv_tags`
 * 3) Padrão `"commercial"`
 */
export function resolveConversationArea(row: {
  area?: string | null;
  conv_tags?: string[] | null;
}): ServiceArea {
  const tags = Array.isArray(row.conv_tags) ? row.conv_tags : [];
  const tagArea = tags.find((t) => typeof t === "string" && t.startsWith(AREA_TAG_PREFIX));
  if (row.area === "relationship" || row.area === "public") return row.area;
  if (tagArea) {
    const candidate = tagArea.slice(AREA_TAG_PREFIX.length);
    if (candidate === "relationship" || candidate === "public" || candidate === "commercial") {
      return candidate;
    }
  }
  if (row.area === "commercial") return "commercial";
  return "commercial";
}

export function applyAreaTag(tags: string[] | null | undefined, area: ServiceArea): string[] {
  const clean = (Array.isArray(tags) ? tags : []).filter(
    (t) => typeof t === "string" && !t.startsWith(AREA_TAG_PREFIX),
  );
  return [...clean, `${AREA_TAG_PREFIX}${area}`];
}

export function stripAreaTags(tags: string[] | null | undefined): string[] {
  return (Array.isArray(tags) ? tags : []).filter(
    (t) => typeof t === "string" && !t.startsWith(AREA_TAG_PREFIX),
  );
}

export interface ChannelRoutingRule {
  area: ServiceArea;
  areas: ServiceArea[];
  queue_id?: string | null;
  agent_id?: string | null;
  empreendimento_id?: string | null;
}

/**
 * Resolve roteamento de canal a partir das colunas nativas (migration 0013/0014) ou
 * fallback em `workspaces.settings.channel_routing[key]`.
 */
export function resolveChannelRouting(
  account: {
    id?: string;
    default_area?: string | null;
    default_areas?: string[] | null;
    default_queue_id?: string | null;
    default_agent_id?: string | null;
    default_empreendimento_id?: string | null;
  } | null | undefined,
  workspaceSettings?: Record<string, unknown> | null,
  accountKey?: string,
): ChannelRoutingRule {
  const routingMap = (workspaceSettings?.channel_routing as Record<string, Partial<ChannelRoutingRule>> | undefined) ?? {};
  const fromSettings = accountKey ? routingMap[accountKey] : account?.id ? routingMap[account.id] : undefined;

  const rawAreas = account?.default_areas ?? fromSettings?.areas;
  const areasList: ServiceArea[] =
    Array.isArray(rawAreas) && rawAreas.length > 0
      ? Array.from(new Set(rawAreas.map((a) => normalizeArea(a))))
      : [normalizeArea(account?.default_area ?? fromSettings?.area)];

  const area = areasList[0] ?? "commercial";
  const queue_id = account?.default_queue_id ?? fromSettings?.queue_id ?? null;
  const agent_id = account?.default_agent_id ?? fromSettings?.agent_id ?? null;
  const empreendimento_id = account?.default_empreendimento_id ?? fromSettings?.empreendimento_id ?? null;
  return empreendimento_id
    ? { area, areas: areasList, queue_id, agent_id, empreendimento_id }
    : { area, areas: areasList, queue_id, agent_id };
}

export interface OperationalPreset {
  name: string;
  area: ServiceArea;
  teamKind: string;
  description: string;
}

/**
 * Presets de equipes e filas operacionais (aplicáveis por segmento ou operação).
 * Podem ser aplicados com 1 clique em Administração da Empresa -> Equipes & Filas.
 */
export const OPERATIONAL_QUEUE_PRESETS: OperationalPreset[] = [
  {
    name: "Comercial & Locação",
    area: "commercial",
    teamKind: "comercial",
    description: "Leads de locação, vendas, prospecção e agendamento de visitas.",
  },
  {
    name: "Relacionamento Clientes (B2B)",
    area: "relationship",
    teamKind: "relacionamento",
    description: "Atendimento pós-venda, contratos, boletos e demandas de clientes B2B e parceiros.",
  },
  {
    name: "Visitantes & Público Geral",
    area: "public",
    teamKind: "visitantes",
    description: "Dúvidas gerais, horários, localização, eventos, promoções e novidades.",
  },
  {
    name: "Bombeiros & Segurança",
    area: "relationship",
    teamKind: "operacional",
    description: "Ocorrências de brigada, segurança patrimonial, emergências e alvarás.",
  },
  {
    name: "Elétrica",
    area: "relationship",
    teamKind: "operacional",
    description: "Manutenção elétrica, quadros de energia, iluminação e carga.",
  },
  {
    name: "Hidráulica & Encanamento",
    area: "relationship",
    teamKind: "operacional",
    description: "Vazamentos, tubulações, caixa d'água e rede hidráulica.",
  },
  {
    name: "Manutenção Predial",
    area: "relationship",
    teamKind: "operacional",
    description: "Reparos civis, ar-condicionado, elevadores e infraestrutura.",
  },
  {
    name: "Logística & Docas",
    area: "relationship",
    teamKind: "operacional",
    description: "Carga e descarga, agendamento de docas, entregas e acesso de fornecedores.",
  },
];
