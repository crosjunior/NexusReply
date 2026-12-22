import { admin } from "@/lib/supabase/admin";
import { getTrackedLinksStats, type TrackedLinkStats30d } from "@/lib/cms/links";

export type DashboardPeriod = "7d" | "30d" | "mes_anterior" | "personalizado";

export type TipoAtendimentoCusto =
  | "sac_visitante"
  | "comercial_vendas"
  | "manutencao_operacoes";

export interface CostConfigItem {
  id?: string;
  empreendimento_id: string | null;
  cargo: string;
  tipo_atendimento: TipoAtendimentoCusto;
  custo_hora: number;
  minutos_poupados: number;
  ativo: boolean;
}

export const DEFAULT_ATENDIMENTO_COSTS: Record<TipoAtendimentoCusto, Omit<CostConfigItem, "id" | "empreendimento_id">> = {
  sac_visitante: {
    cargo: "Atendente SAC / Visitante",
    tipo_atendimento: "sac_visitante",
    custo_hora: 25,
    minutos_poupados: 4,
    ativo: true,
  },
  comercial_vendas: {
    cargo: "Analista Comercial / Vendas",
    tipo_atendimento: "comercial_vendas",
    custo_hora: 45,
    minutos_poupados: 8,
    ativo: true,
  },
  manutencao_operacoes: {
    cargo: "Assistente de Manutenção / Operações",
    tipo_atendimento: "manutencao_operacoes",
    custo_hora: 35,
    minutos_poupados: 6,
    ativo: true,
  },
};

export interface DashboardDateRange {
  period: DashboardPeriod;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  startIso: string;
  endIso: string;
  label: string;
}

function formatDateYmd(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function isValidYmd(s?: string | null): s is string {
  return Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));
}

export function resolveDashboardDateRange(
  period: DashboardPeriod = "30d",
  customStart?: string | null,
  customEnd?: string | null,
  now = new Date(),
): DashboardDateRange {
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  if (period === "7d") {
    const start = new Date(todayUtc.getTime() - 6 * 86_400_000);
    const startDate = formatDateYmd(start);
    const endDate = formatDateYmd(todayUtc);
    return {
      period,
      startDate,
      endDate,
      startIso: `${startDate}T00:00:00.000Z`,
      endIso: `${endDate}T23:59:59.999Z`,
      label: "Últimos 7 dias",
    };
  }

  if (period === "mes_anterior") {
    const firstPrev = new Date(Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth() - 1, 1));
    const lastPrev = new Date(Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), 0));
    const startDate = formatDateYmd(firstPrev);
    const endDate = formatDateYmd(lastPrev);
    return {
      period,
      startDate,
      endDate,
      startIso: `${startDate}T00:00:00.000Z`,
      endIso: `${endDate}T23:59:59.999Z`,
      label: "Mês anterior",
    };
  }

  if (period === "personalizado" && isValidYmd(customStart) && isValidYmd(customEnd)) {
    const [startDate, endDate] = customStart <= customEnd ? [customStart, customEnd] : [customEnd, customStart];
    return {
      period,
      startDate,
      endDate,
      startIso: `${startDate}T00:00:00.000Z`,
      endIso: `${endDate}T23:59:59.999Z`,
      label: `${startDate.split("-").reverse().join("/")} a ${endDate.split("-").reverse().join("/")}`,
    };
  }

  // Default: 30d
  const start = new Date(todayUtc.getTime() - 29 * 86_400_000);
  const startDate = formatDateYmd(start);
  const endDate = formatDateYmd(todayUtc);
  return {
    period: "30d",
    startDate,
    endDate,
    startIso: `${startDate}T00:00:00.000Z`,
    endIso: `${endDate}T23:59:59.999Z`,
    label: "Últimos 30 dias",
  };
}

export interface EconomiaBreakdownRow {
  tipo_atendimento: TipoAtendimentoCusto;
  cargo: string;
  atendimentos: number;
  custo_hora: number;
  minutos_poupados: number;
  horas_poupadas: number;
  valor_economizado: number;
}

export interface EconomiaAtendimentoKpi {
  totalAtendimentosIa: number;
  horasPoupadas: number;
  valorEconomizadoBrl: number;
  breakdown: EconomiaBreakdownRow[];
}

/**
 * Calcula Economia de Atendimento (R$ e Horas poupadas) dinamicamente a partir
 * dos custos/hora e minutos poupados configurados em `config_custos_atendimento`.
 */
export function calculateEconomiaAtendimento(
  countsByTipo: Partial<Record<TipoAtendimentoCusto, number>>,
  custosConfig: CostConfigItem[],
): EconomiaAtendimentoKpi {
  const tipos: TipoAtendimentoCusto[] = ["sac_visitante", "comercial_vendas", "manutencao_operacoes"];

  // Se houver múltiplas entradas para o mesmo tipo (ex: visão "Todos do Grupo"), faz média ponderada simples
  const configByTipo = new Map<TipoAtendimentoCusto, { cargo: string; custo_hora: number; minutos_poupados: number }>();

  for (const tipo of tipos) {
    const matching = custosConfig.filter((c) => c.tipo_atendimento === tipo && c.ativo !== false);
    if (matching.length > 0) {
      const avgCusto = matching.reduce((s, c) => s + Number(c.custo_hora || 0), 0) / matching.length;
      const avgMin = matching.reduce((s, c) => s + Number(c.minutos_poupados || 0), 0) / matching.length;
      configByTipo.set(tipo, {
        cargo: matching[0].cargo || DEFAULT_ATENDIMENTO_COSTS[tipo].cargo,
        custo_hora: Math.round(avgCusto * 100) / 100,
        minutos_poupados: Math.round(avgMin * 100) / 100,
      });
    } else {
      const def = DEFAULT_ATENDIMENTO_COSTS[tipo];
      configByTipo.set(tipo, {
        cargo: def.cargo,
        custo_hora: def.custo_hora,
        minutos_poupados: def.minutos_poupados,
      });
    }
  }

  let totalAtendimentosIa = 0;
  let totalHoras = 0;
  let totalValor = 0;

  const breakdown: EconomiaBreakdownRow[] = tipos.map((tipo) => {
    const cfg = configByTipo.get(tipo)!;
    const atendimentos = Math.max(0, Number(countsByTipo[tipo] ?? 0));
    const horas = (atendimentos * cfg.minutos_poupados) / 60;
    const valor = horas * cfg.custo_hora;

    totalAtendimentosIa += atendimentos;
    totalHoras += horas;
    totalValor += valor;

    return {
      tipo_atendimento: tipo,
      cargo: cfg.cargo,
      atendimentos,
      custo_hora: cfg.custo_hora,
      minutos_poupados: cfg.minutos_poupados,
      horas_poupadas: Math.round(horas * 100) / 100,
      valor_economizado: Math.round(valor * 100) / 100,
    };
  });

  return {
    totalAtendimentosIa,
    horasPoupadas: Math.round(totalHoras * 100) / 100,
    valorEconomizadoBrl: Math.round(totalValor * 100) / 100,
    breakdown,
  };
}

export function classifyConversationTipo(topic?: string | null): TipoAtendimentoCusto {
  const norm = (topic ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (/\b(?:comercial|venda|locac|sala|quiosque|reuniao|lead|proposta|invest|espaco)\b/.test(norm)) {
    return "comercial_vendas";
  }
  if (
    /\b(?:manutenc|chamado|ticket|suporte|eletric|hidraulic|vazamento|ar.condicionado|climatiz|emergenc|lojista|operac|doca|elevador|predial)\b/.test(
      norm,
    )
  ) {
    return "manutencao_operacoes";
  }
  return "sac_visitante";
}

export interface TicketSlaInput {
  created_at: string;
  resolved_at?: string | null;
  first_response_at?: string | null;
  resolution_due_at?: string | null;
  sla_breached?: boolean | null;
  prazo_sla_horas?: number | null;
}

export function calculateTicketsWithinSlaPercent(tickets: TicketSlaInput[], nowMs = Date.now()): number {
  if (tickets.length === 0) return 100;
  let within = 0;

  for (const t of tickets) {
    if (t.sla_breached === true) continue;

    const createdMs = Date.parse(t.created_at);
    const refMs = t.resolved_at
      ? Date.parse(t.resolved_at)
      : t.first_response_at
        ? Date.parse(t.first_response_at)
        : nowMs;

    if (t.prazo_sla_horas != null && Number(t.prazo_sla_horas) > 0 && Number.isFinite(createdMs) && Number.isFinite(refMs)) {
      const elapsedHours = Math.max(0, (refMs - createdMs) / 3_600_000);
      if (elapsedHours <= Number(t.prazo_sla_horas)) {
        within++;
      }
      continue;
    }

    if (t.resolution_due_at) {
      const dueMs = Date.parse(t.resolution_due_at);
      if (Number.isFinite(dueMs) && Number.isFinite(refMs)) {
        if (refMs <= dueMs) within++;
        continue;
      }
    }

    within++;
  }

  return Math.round((within / tickets.length) * 1000) / 10;
}

export interface AllowedEmpreendimentoItem {
  id: string;
  slug: string;
  nome: string;
  ativo?: boolean;
  modulo_relacionamento?: boolean;
}

export interface AllowedEmpreendimentosContext {
  isFullAccess: boolean;
  empreendimentos: AllowedEmpreendimentoItem[];
  allowedIds: string[];
}

export interface CompanyScopeDescriptor {
  workspaceId?: string;
  slug?: string | null;
  name?: string | null;
  tradeName?: string | null;
  isActive?: boolean;
  relationshipEnabled?: boolean;
}

function normalizeMatchTokens(raw?: string | null): string[] {
  const clean = (raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!clean) return [];
  return clean.split(/\s+/).filter(Boolean);
}

function compactKey(raw?: string | null): string {
  return (raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function stripGenericWords(tokens: string[]): string[] {
  const generic = new Set(["shopping", "center", "mall", "grupo", "unidade", "empresa"]);
  const filtered = tokens.filter((t) => !generic.has(t));
  return filtered.length > 0 ? filtered : tokens;
}

function stripGenericCompact(raw?: string | null): string {
  const c = compactKey(raw);
  if (!c) return "";
  const stripped = c.replace(/(?:shopping|center|mall|grupo|unidade|empresa)/g, "");
  return stripped || c;
}

/**
 * Faz o vínculo determinístico entre a empresa selecionada no perfil do usuário
 * e o registro correspondente na tabela `empreendimentos`, tolerando inversões
 * de palavras genéricas (ex: "Alpha Shopping" <-> "Shopping Alpha") sem confundir
 * unidades distintas com prefixo semelhante (ex: "Beta Shopping" vs "Beta Corporate").
 */
export function matchEmpreendimentoToCompany<T extends { id: string; slug: string; nome: string }>(
  empreendimentos: T[],
  company?: CompanyScopeDescriptor | null,
): T | null {
  if (!company || empreendimentos.length === 0) return null;

  const companyLabels = [company.tradeName, company.name, company.slug].filter(
    (v): v is string => Boolean(v && v.trim()),
  );
  if (companyLabels.length === 0) return null;

  const companyLabelData = companyLabels.map((label) => {
    const tokens = normalizeMatchTokens(label);
    const coreTokens = stripGenericWords(tokens);
    return {
      compact: compactKey(label),
      strippedCompact: stripGenericCompact(label),
      coreSet: new Set(coreTokens),
    };
  });

  let best: { item: T; score: number } | null = null;

  for (const emp of empreendimentos) {
    const empLabels = [emp.nome, emp.slug].filter(Boolean);
    const empLabelData = empLabels.map((label) => {
      const tokens = normalizeMatchTokens(label);
      const coreTokens = stripGenericWords(tokens);
      return {
        compact: compactKey(label),
        strippedCompact: stripGenericCompact(label),
        coreSet: new Set(coreTokens),
      };
    });

    let score = 0;

    for (const c of companyLabelData) {
      for (const e of empLabelData) {
        let pairScore = 0;

        // 1. Match exato por slug/nome compactado
        if (c.compact && e.compact && c.compact === e.compact) {
          pairScore += 100;
        }

        // 2. Match exato dos tokens essenciais (descartando palavras genéricas)
        if (
          c.coreSet.size > 0 &&
          e.coreSet.size > 0 &&
          c.coreSet.size === e.coreSet.size &&
          Array.from(c.coreSet).every((t) => e.coreSet.has(t))
        ) {
          pairScore += 80;
        } else if (
          c.strippedCompact.length >= 4 &&
          e.strippedCompact.length >= 4 &&
          c.strippedCompact === e.strippedCompact
        ) {
          // 3. Match exato compacto sem palavras genéricas (ex: slug sem espaço vs nome invertido)
          pairScore += 75;
        }

        if (pairScore > score) score = pairScore;
      }
    }

    if (score > 0 && (!best || score > best.score)) {
      best = { item: emp, score };
    }
  }

  return best && best.score >= 50 ? best.item : null;
}

/**
 * Filtra os empreendimentos visíveis no dropdown em Modo Workspace apenas para
 * empresas ATIVAS no workspace do usuário.
 */
export function filterEmpreendimentosByActiveCompanies<
  T extends { id: string; slug: string; nome: string; ativo?: boolean },
>(empreendimentos: T[], activeCompanies: CompanyScopeDescriptor[]): T[] {
  const onlyActiveEmps = empreendimentos.filter((e) => e.ativo !== false);
  const activeList = activeCompanies.filter((c) => c.isActive !== false);
  if (activeList.length === 0) return [];

  const matchedIds = new Set<string>();
  for (const company of activeList) {
    const match = matchEmpreendimentoToCompany(onlyActiveEmps, company);
    if (match) matchedIds.add(match.id);
  }

  return onlyActiveEmps.filter((e) => matchedIds.has(e.id));
}

export async function resolveCmsAllowedEmpreendimentos(auth: {
  userId: string;
  workspaceId: string;
  isOwner: boolean;
}): Promise<AllowedEmpreendimentosContext> {
  const db = admin();

  const [memberRes, empsRes] = await Promise.all([
    db
      .from("workspace_members")
      .select("cms_papel, empreendimentos_permitidos")
      .eq("workspace_id", auth.workspaceId)
      .eq("user_id", auth.userId)
      .maybeSingle(),
    db
      .from("empreendimentos")
      .select("id, slug, nome, ativo, modulo_relacionamento")
      .eq("workspace_id", auth.workspaceId)
      .order("nome", { ascending: true })
      .then(async (res) => {
        if (!res.error) return res;
        // Fallback caso a migration 0064 ainda não tenha criado `modulo_relacionamento`
        return db
          .from("empreendimentos")
          .select("id, slug, nome, ativo")
          .eq("workspace_id", auth.workspaceId)
          .order("nome", { ascending: true });
      }),
  ]);

  const allEmps: AllowedEmpreendimentoItem[] = (
    (empsRes.data ?? []) as Array<Record<string, unknown>>
  ).map((e) => ({
    id: String(e.id),
    slug: String(e.slug ?? ""),
    nome: String(e.nome ?? ""),
    ativo: e.ativo !== false,
    modulo_relacionamento:
      typeof e.modulo_relacionamento === "boolean" ? e.modulo_relacionamento : undefined,
  }));

  const cmsPapel = memberRes.data?.cms_papel as string | null | undefined;
  const rawPermitidos = Array.isArray(memberRes.data?.empreendimentos_permitidos)
    ? (memberRes.data?.empreendimentos_permitidos as unknown[]).map(String)
    : [];

  const isFullAccess = auth.isOwner || cmsPapel === "admin_geral" || rawPermitidos.length === 0;
  const empreendimentos = isFullAccess
    ? allEmps
    : allEmps.filter((e) => rawPermitidos.includes(e.id));

  return {
    isFullAccess,
    empreendimentos,
    allowedIds: empreendimentos.map((e) => e.id),
  };
}

export interface RecurrenceDashboardData {
  range: DashboardDateRange;
  viewMode: "company" | "workspace";
  showGroupSelector: boolean;
  relationshipEnabled: boolean;
  empreendimentoId: string | "todos";
  empreendimentoNome: string;
  empreendimentos: Array<{ id: string; slug: string; nome: string; modulo_relacionamento?: boolean }>;
  kpi1Cliques: TrackedLinkStats30d;
  kpi2Chamados: {
    total: number;
    dentroSlaPercent: number;
    byCategory: Array<{ category: string; count: number }>;
  };
  kpi3Reunioes: {
    totalReunioes: number;
    reunioesSolicitadas: number;
    reunioesConfirmadas: number;
    totalLeads: number;
    conversaoPercent: number;
  };
  kpi4RadarDemandas: {
    totalFallbacks: number;
    openQuestionsCount: number;
    topDemands: Array<{
      id: string;
      question: string;
      occurrences: number;
      channel: string;
      empreendimento_id: string | null;
      last_asked_at: string;
    }>;
  };
  kpi5Economia: EconomiaAtendimentoKpi;
  custosConfig: CostConfigItem[];
}

export async function computeRecurrenceDashboard(params: {
  workspaceId: string;
  empreendimentoId?: string | "todos";
  allowedContext: AllowedEmpreendimentosContext;
  period?: DashboardPeriod;
  startDate?: string | null;
  endDate?: string | null;
  viewMode?: "company" | "workspace";
  activeCompany?: CompanyScopeDescriptor | null;
  activeCompanies?: CompanyScopeDescriptor[];
  relationshipEnabled?: boolean;
}): Promise<RecurrenceDashboardData> {
  const db = admin();
  const range = resolveDashboardDateRange(params.period ?? "30d", params.startDate, params.endDate);
  const { allowedContext } = params;
  const viewMode: "company" | "workspace" = params.viewMode === "workspace" ? "workspace" : "company";
  const showGroupSelector = viewMode === "workspace";

  // Escopo de empreendimentos conforme modo da visão do usuário (Empresa individual vs Modo Workspace)
  let visibleEmpreendimentos = allowedContext.empreendimentos;
  let selectedEmpId: string | "todos" = "todos";
  let selectedEmpNome = params.activeCompany?.tradeName || params.activeCompany?.name || "Todos do Grupo";

  if (viewMode === "company") {
    const matched = matchEmpreendimentoToCompany(allowedContext.empreendimentos, params.activeCompany);
    if (matched) {
      visibleEmpreendimentos = [matched];
      selectedEmpId = matched.id;
      selectedEmpNome = params.activeCompany?.tradeName || params.activeCompany?.name || matched.nome;
    } else if (allowedContext.empreendimentos.length === 1) {
      visibleEmpreendimentos = [allowedContext.empreendimentos[0]];
      selectedEmpId = allowedContext.empreendimentos[0].id;
      selectedEmpNome =
        params.activeCompany?.tradeName ||
        params.activeCompany?.name ||
        allowedContext.empreendimentos[0].nome;
    } else {
      visibleEmpreendimentos = [];
      selectedEmpId = "todos";
      selectedEmpNome = params.activeCompany?.tradeName || params.activeCompany?.name || "Empresa";
    }
  } else {
    // Modo Workspace: exibe apenas empresas ativas dentro do workspace
    if (Array.isArray(params.activeCompanies) && params.activeCompanies.length > 0) {
      visibleEmpreendimentos = filterEmpreendimentosByActiveCompanies(
        allowedContext.empreendimentos,
        params.activeCompanies,
      );
    } else {
      visibleEmpreendimentos = allowedContext.empreendimentos.filter((e) => e.ativo !== false);
    }
    selectedEmpNome = "Todas as empresas ativas";
    if (params.empreendimentoId && params.empreendimentoId !== "todos") {
      const found = visibleEmpreendimentos.find((e) => e.id === params.empreendimentoId);
      if (found) {
        selectedEmpId = found.id;
        selectedEmpNome = found.nome;
      }
    }
  }

  // Resolve se o módulo de Relacionamento está ativo para o escopo selecionado
  let relationshipEnabled = Boolean(params.relationshipEnabled);
  if (viewMode === "workspace" && selectedEmpId !== "todos") {
    const selectedEmp = visibleEmpreendimentos.find((e) => e.id === selectedEmpId);
    const matchedCompany = (params.activeCompanies ?? []).find((c) => {
      const m = selectedEmp ? matchEmpreendimentoToCompany([selectedEmp], c) : null;
      return Boolean(m);
    });
    if (typeof matchedCompany?.relationshipEnabled === "boolean") {
      relationshipEnabled = matchedCompany.relationshipEnabled;
    } else if (typeof selectedEmp?.modulo_relacionamento === "boolean") {
      relationshipEnabled = selectedEmp.modulo_relacionamento;
    }
  }

  const scopedEmpIds =
    selectedEmpId !== "todos"
      ? [selectedEmpId]
      : visibleEmpreendimentos.length > 0
        ? visibleEmpreendimentos.map((e) => e.id)
        : allowedContext.isFullAccess
          ? null
          : allowedContext.allowedIds;

  // Helper para aplicar filtro de empreendimento de forma segura
  const applyEmpFilter = <T extends { eq: (c: string, v: string) => T; in: (c: string, v: string[]) => T }>(
    q: T,
  ): T => {
    if (selectedEmpId !== "todos") return q.eq("empreendimento_id", selectedEmpId);
    if (scopedEmpIds && scopedEmpIds.length > 0) return q.in("empreendimento_id", scopedEmpIds);
    return q;
  };

  // Queries em paralelo para os 5 KPIs
  let ticketsQ = db
    .from("tickets")
    .select("id, category, created_at, resolved_at, first_response_at, resolution_due_at, sla_breached, prazo_sla_horas, origem_ia, channel, sla_regra_id")
    .eq("workspace_id", params.workspaceId)
    .is("deleted_at", null)
    .gte("created_at", range.startIso)
    .lte("created_at", range.endIso)
    .limit(2000);
  ticketsQ = applyEmpFilter(ticketsQ);

  let agendamentosQ = db
    .from("agendamentos_comerciais")
    .select("id, status, criado_em")
    .eq("workspace_id", params.workspaceId)
    .gte("criado_em", range.startIso)
    .lte("criado_em", range.endIso)
    .limit(2000);
  agendamentosQ = applyEmpFilter(agendamentosQ);

  const appointmentsQ = db
    .from("appointments")
    .select("id, status, created_at")
    .eq("workspace_id", params.workspaceId)
    .gte("created_at", range.startIso)
    .lte("created_at", range.endIso)
    .limit(2000);

  let leadsQ = db
    .from("leads_publicos")
    .select("id, criado_em")
    .eq("workspace_id", params.workspaceId)
    .gte("criado_em", range.startIso)
    .lte("criado_em", range.endIso)
    .limit(2000);
  leadsQ = applyEmpFilter(leadsQ);

  let demandsQ = db
    .from("unanswered_demands")
    .select("id, question, occurrences, channel, empreendimento_id, last_asked_at, status")
    .eq("workspace_id", params.workspaceId)
    .eq("status", "open")
    .gte("last_asked_at", range.startIso)
    .lte("last_asked_at", range.endIso)
    .order("occurrences", { ascending: false })
    .order("last_asked_at", { ascending: false })
    .limit(100);
  demandsQ = applyEmpFilter(demandsQ);

  let costsQ = db
    .from("config_custos_atendimento")
    .select("id, empreendimento_id, cargo, tipo_atendimento, custo_hora, minutos_poupados, ativo")
    .eq("workspace_id", params.workspaceId)
    .eq("ativo", true);
  costsQ = applyEmpFilter(costsQ);

  let convsQ = db
    .from("conversations")
    .select("id, topic, status, human_handoff, empreendimento_id, created_at, last_message_at")
    .eq("workspace_id", params.workspaceId)
    .gte("last_message_at", range.startIso)
    .lte("last_message_at", range.endIso)
    .limit(5000);
  convsQ = applyEmpFilter(convsQ);

  const [kpi1Cliques, ticketsRes, agendRes, apptRes, leadsRes, demandsRes, costsRes, convsRes] = await Promise.all([
    getTrackedLinksStats({
      workspaceId: params.workspaceId,
      empreendimentoId: selectedEmpId,
      allowedEmpreendimentoIds: scopedEmpIds,
      startDate: range.startDate,
      endDate: range.endDate,
      topLimit: 3,
    }),
    ticketsQ,
    agendamentosQ,
    appointmentsQ,
    leadsQ,
    demandsQ,
    costsQ,
    convsQ,
  ]);

  // --- KPI 2: Chamados Abertos via IA ---
  const allTickets = ticketsRes.data ?? [];
  const aiTickets = allTickets.filter(
    (t) =>
      t.origem_ia === true ||
      ["ai", "whatsapp", "instagram", "webchat"].includes(String(t.channel ?? "").toLowerCase()),
  );
  const catCounts = new Map<string, number>();
  for (const t of aiTickets) {
    const cat = String(t.category || "Geral").trim() || "Geral";
    catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1);
  }
  const byCategory = Array.from(catCounts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);

  const dentroSlaPercent = calculateTicketsWithinSlaPercent(
    aiTickets.map((t) => ({
      created_at: String(t.created_at),
      resolved_at: t.resolved_at ? String(t.resolved_at) : null,
      first_response_at: t.first_response_at ? String(t.first_response_at) : null,
      resolution_due_at: t.resolution_due_at ? String(t.resolution_due_at) : null,
      sla_breached: Boolean(t.sla_breached),
      prazo_sla_horas: t.prazo_sla_horas != null ? Number(t.prazo_sla_horas) : null,
    })),
  );

  // --- KPI 3: Reuniões Agendadas & Leads ---
  const agendRows = agendRes.data ?? [];
  const apptRows = selectedEmpId === "todos" ? (apptRes.data ?? []) : [];
  const reunioesSolicitadas = agendRows.filter((a) => a.status === "solicitada").length;
  const reunioesConfirmadas =
    agendRows.filter((a) => a.status === "confirmada" || a.status === "realizada").length +
    apptRows.filter((a) => a.status === "scheduled" || a.status === "rescheduled").length;
  const totalReunioes = reunioesSolicitadas + reunioesConfirmadas;

  const publicLeadsCount = (leadsRes.data ?? []).length;
  const convRows = convsRes.data ?? [];
  const chatLeadsCount = convRows.filter((c) => classifyConversationTipo(c.topic as string | null) === "comercial_vendas").length;
  const totalLeads = Math.max(publicLeadsCount + chatLeadsCount, totalReunioes);
  const conversaoPercent = totalLeads > 0 ? Math.round((totalReunioes / totalLeads) * 1000) / 10 : 0;

  // --- KPI 4: Perguntas Sem Resposta (Radar de Demandas) ---
  const demandRows = demandsRes.data ?? [];
  const totalFallbacks = demandRows.reduce((s, d) => s + Number(d.occurrences ?? 1), 0);
  const topDemands = demandRows.slice(0, 5).map((d) => ({
    id: String(d.id),
    question: String(d.question ?? ""),
    occurrences: Number(d.occurrences ?? 1),
    channel: String(d.channel ?? "whatsapp"),
    empreendimento_id: d.empreendimento_id ? String(d.empreendimento_id) : null,
    last_asked_at: String(d.last_asked_at),
  }));

  // --- KPI 5: Economia de Atendimento ---
  const custosConfig: CostConfigItem[] = (costsRes.data ?? []).map((c) => ({
    id: String(c.id),
    empreendimento_id: c.empreendimento_id ? String(c.empreendimento_id) : null,
    cargo: String(c.cargo ?? ""),
    tipo_atendimento: c.tipo_atendimento as TipoAtendimentoCusto,
    custo_hora: Number(c.custo_hora ?? 0),
    minutos_poupados: Number(c.minutos_poupados ?? 0),
    ativo: Boolean(c.ativo),
  }));

  // Conta conversas resolvidas 100% por IA (sem handoff humano)
  const countsByTipo: Record<TipoAtendimentoCusto, number> = {
    sac_visitante: 0,
    comercial_vendas: 0,
    manutencao_operacoes: 0,
  };

  for (const conv of convRows) {
    const isHuman = conv.human_handoff === true || conv.status === "human";
    if (isHuman) continue;
    const tipo = classifyConversationTipo(conv.topic as string | null);
    countsByTipo[tipo]++;
  }

  // Também inclui chamados abertos 100% pela IA caso não estejam contabilizados em conversations
  if (countsByTipo.manutencao_operacoes < aiTickets.length) {
    countsByTipo.manutencao_operacoes = aiTickets.length;
  }

  const kpi5Economia = calculateEconomiaAtendimento(countsByTipo, custosConfig);

  // Retorna custos normalizados (sempre os 3 tipos para edição na modal)
  const normalizedCosts: CostConfigItem[] = (
    ["sac_visitante", "comercial_vendas", "manutencao_operacoes"] as TipoAtendimentoCusto[]
  ).map((tipo) => {
    const existing = custosConfig.find(
      (c) =>
        c.tipo_atendimento === tipo &&
        (selectedEmpId === "todos" ? true : c.empreendimento_id === selectedEmpId),
    );
    if (existing) return existing;
    const def = DEFAULT_ATENDIMENTO_COSTS[tipo];
    return {
      empreendimento_id: selectedEmpId === "todos" ? null : selectedEmpId,
      cargo: def.cargo,
      tipo_atendimento: tipo,
      custo_hora: def.custo_hora,
      minutos_poupados: def.minutos_poupados,
      ativo: true,
    };
  });

  return {
    range,
    viewMode,
    showGroupSelector,
    relationshipEnabled,
    empreendimentoId: selectedEmpId,
    empreendimentoNome: selectedEmpNome,
    empreendimentos: visibleEmpreendimentos,
    kpi1Cliques,
    kpi2Chamados: {
      total: aiTickets.length,
      dentroSlaPercent,
      byCategory,
    },
    kpi3Reunioes: {
      totalReunioes,
      reunioesSolicitadas,
      reunioesConfirmadas,
      totalLeads,
      conversaoPercent,
    },
    kpi4RadarDemandas: {
      totalFallbacks,
      openQuestionsCount: demandRows.length,
      topDemands,
    },
    kpi5Economia,
    custosConfig: normalizedCosts,
  };
}
