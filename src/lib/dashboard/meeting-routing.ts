import { normalizeBrandName } from "./roles";

export interface BrandRuleMatch {
  id: string;
  brand_name: string;
  normalized_name: string;
  executive_user_id: string;
  is_active: boolean;
}

export interface MeetingRoutingInput {
  hasBrand: boolean;
  brandName?: string | null;
  lookingForFranchise?: boolean | null;
  brandRules: BrandRuleMatch[];
  now?: Date;
}

export interface MeetingRoutingDecision {
  route: "matched_executive" | "manager_distribution_box";
  status: "confirmed" | "pending_assignment";
  assignedUserId: string | null;
  normalizedBrand: string | null;
  matchedRuleId: string | null;
  slaAssignDueAt: string | null;
  tagLabel: string;
}

const SLA_ASSIGN_MS = 2 * 60 * 60 * 1000; // 2 horas (Seção 5.2)

/**
 * Árvore de decisão pura do Motor de Roteamento de Reuniões (Seção 5.2):
 * 1. Normaliza brand_name (lower + unaccent + trim).
 * 2. Se hasBrand == true e houver match ativo em crmv2_brand_assignments -> CASO A (agenda do executivo, confirmed).
 * 3. Caso contrário (marca sem executivo ou hasBrand == false) -> CASO B (Caixa de Distribuição do Gerente, SLA 2h).
 */
export function resolveMeetingRoutingDecision(input: MeetingRoutingInput): MeetingRoutingDecision {
  const now = input.now ?? new Date();
  const normalizedBrand = input.brandName ? normalizeBrandName(input.brandName) : "";

  if (input.hasBrand && normalizedBrand) {
    const match = input.brandRules.find(
      (rule) => rule.is_active && normalizeBrandName(rule.normalized_name || rule.brand_name) === normalizedBrand,
    );
    if (match) {
      return {
        route: "matched_executive",
        status: "confirmed",
        assignedUserId: match.executive_user_id,
        normalizedBrand,
        matchedRuleId: match.id,
        slaAssignDueAt: null,
        tagLabel: `Marca atribuída (${match.brand_name})`,
      };
    }
  }

  const slaDue = new Date(now.getTime() + SLA_ASSIGN_MS).toISOString();
  const tagLabel = input.hasBrand
    ? `Marca própria sem executivo (${input.brandName?.trim() || "Não informada"})`
    : input.lookingForFranchise
      ? "Sem marca • Procura franquia"
      : "Sem marca • Novo negócio";

  return {
    route: "manager_distribution_box",
    status: "pending_assignment",
    assignedUserId: null,
    normalizedBrand: normalizedBrand || null,
    matchedRuleId: null,
    slaAssignDueAt: slaDue,
    tagLabel,
  };
}
